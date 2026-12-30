import { describe, expect, it } from 'vitest';
import { getTrack } from '../src/sim/track.ts';
import { DT, TEMPOS } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { raceConfig } from '../src/sim/setup.ts';
import type { GridEntry } from '../src/sim/types.ts';
import { clock } from '../src/ui/format.ts';
import { chase, inControl, inMotion } from '../tools/poscig.ts';
import { grid22 } from '../tools/stawka.ts';
import { alone, bodies, finish, freshAlways, fullRace, random } from './helpers.ts';

const L = 5793;
/** Auta na początku prostej startowej, w podanych miejscach i z podaną prędkością. */
function placed(
  cars: ReadonlyArray<{ id: string; at: number; lateral: number; speed: number; entry?: Partial<GridEntry> }>,
): Race {
  const race = new Race({
    trackId: 'monza',
    laps: 9,
    grid: cars.map(({ id, entry }, slot) => ({ driverId: id, slot, pace: 1, tempo: 'normal', ...entry })),
  });
  const still = { lateralSpeed: 0, acceleration: 0 };
  return inMotion(
    race,
    new Map(cars.map(({ id, at, lateral, speed }) => [id, { distance: at, lateral, speed, ...still }])),
  );
}
const place = (race: Race): string[] => race.order().map((c) => c.driverId);

describe('tory jazdy', () => {
  const track = getTrack('monza');

  it('lewy i prawy tor mieszczą dwa auta na całym okrążeniu, a każdy tor mieści się w jezdni', () => {
    for (let i = 0; i < track.n; i++) {
      for (const [left, right] of [
        [-1, 1],
        [-1, 2],
        [-2, 1],
      ] as const)
        expect(track.lanes[right].lat[i]! - track.lanes[left].lat[i]!).toBeGreaterThan(3);
      for (const lane of Object.values(track.lanes)) expect(Math.abs(lane.lat[i]!)).toBeLessThan(track.halfWidth - 1);
    }
  });

  it('samotne auto na świeżych oponach jedzie linią wyścigową tak szybko jak w wersji 0.1.1', () => {
    // czasy drugiego okrążenia z wersji 0.1.1
    const before = { save: 83.104, normal: 81.398, attack: 80.22 };
    for (const tempo of TEMPOS) {
      const race = freshAlways(alone(tempo));
      expect(Math.abs(race.car('prz').lapTimes[1]! - before[tempo])).toBeLessThan(0.12);
      expect(race.events).toHaveLength(0);
    }
  });
});

describe('auta obok siebie', () => {
  it('na prostej nie hamują z powodu auta na innym torze jazdy', () => {
    const race = placed([
      { id: 'a', at: L + 20, lateral: -4.2, speed: 88 },
      { id: 'b', at: L + 19, lateral: 1, speed: 88 },
    ]);
    // trzy sekundy obok siebie, zanim któryś z kierowców zacznie myśleć o hamowaniu
    for (let i = 0; i < 180; i++) {
      race.advance();
      for (const c of race.cars) expect(c.acceleration).toBeGreaterThan(-0.5);
    }
    expect(Math.abs(race.car('a').distance - race.car('b').distance)).toBeLessThan(4);
  });

  it('dwa auta mijają linię mety równocześnie, trzecie chce wjechać między nie: decyduje miejsce, nie szablon', () => {
    const run = (ids: readonly string[], gap: number): Race => {
      const at: Record<string, { at: number; lateral: number; speed: number }> = {
        lewy: { at: 2 * L - 60, lateral: -4.7, speed: 88 },
        prawy: { at: 2 * L - 60, lateral: gap - 4.7, speed: 88 },
        trzeci: { at: 2 * L - 75, lateral: -1.2, speed: 93 },
      };
      const race = placed(ids.map((id) => ({ id, ...at[id]! })));
      while (race.car('lewy').distance < 2 * L + 150) {
        race.advance();
        for (const c of race.cars) {
          // nikt nie hamuje: najwyżej zdejmuje nogę z gazu
          expect(c.acceleration, c.driverId).toBeGreaterThan(-9);
          if (c.driverId !== 'trzeci') expect(c.acceleration, c.driverId).toBeGreaterThan(-0.5);
        }
        expect(bodies(race)).toBeGreaterThan(0.5);
      }
      return race;
    };
    const race = run(['lewy', 'prawy', 'trzeci'], 7.1);
    expect(race.car('lewy').lapTimes).toHaveLength(1);
    // o decyzjach i kolejności nie rozstrzyga miejsce w tablicy
    const other = run(['prawy', 'trzeci', 'lewy'], 7.1);
    expect(place(race)).toEqual(place(other));
    for (const c of race.cars) expect(other.car(c.driverId).distance).toBe(c.distance);
  });

  it('gdy na mecie widać ten sam czas, miejsca wynikają z dokładnego czasu, a nie z kolejności w tablicy', () => {
    const run = (ids: readonly string[]): string => {
      const race = new Race({
        trackId: 'monza',
        laps: 1,
        grid: ids.map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' })),
      });
      const state = (lateral: number, back: number) => ({
        distance: L - 1 - back,
        lateral,
        lateralSpeed: 0,
        speed: 88,
        acceleration: 0,
      });
      inMotion(
        race,
        new Map([
          ['anna', state(-4.5, 0.02)],
          ['zofia', state(2, 0)],
        ]),
      );
      finish(race);
      const [first, second] = [race.car('zofia'), race.car('anna')];
      expect(clock(first.finishTime!)).toBe(clock(second.finishTime!));
      expect(first.finishTime!).toBeLessThan(second.finishTime!);
      return race.cars
        .map((c) => `${c.driverId}${c.finishPlace}`)
        .sort()
        .join();
    };
    expect(run(['anna', 'zofia'])).toBe('anna2,zofia1');
    expect(run(['zofia', 'anna'])).toBe('anna2,zofia1');
  });
});

describe('jazda daleko za rywalem', () => {
  it('auto 1,5 s z tyłu jedzie okrążenie równie szybko jak na pustym torze', () => {
    const lap = (withRival: boolean): number => {
      const me: GridEntry = { driverId: 'prz', slot: 16, pace: 1, tempo: 'normal' };
      const lem: GridEntry = { driverId: 'lem', slot: 0, pace: 1, tempo: 'normal' };
      const race = new Race({ trackId: 'monza', laps: 3, grid: withRival ? [lem, me] : [me] });
      return finish(race).car('prz').lapTimes[1]!;
    };
    expect(Math.abs(lap(true) - lap(false))).toBeLessThan(0.01);
  });
});

describe('atak i obrona', () => {
  it('atak zaczęty z cienia kończy się wyprzedzeniem, a obrona w porę go odpiera', () => {
    const trial = { place: 'Roggia', gap: 0.3, paceMe: 1.004 } as const;
    const attack = chase(trial);
    expect(attack.passed).toBe(true);
    expect(attack.events.map((e) => e.kind)).toContain('attack');
    const defended = chase({ ...trial, defence: 150 });
    expect(defended.events.map((e) => e.kind)).toContain('defend');
    expect(defended.passed).toBe(false);
  });

  it('w małej próbie wszystkich zakrętów obrona zmniejsza liczbę wyprzedzeń, a nadwozia się nie nakładają', () => {
    const places = ['Rettifilo', 'Roggia', 'Ascari', 'Parabolica'] as const;
    const run = (defence?: number): number => {
      let passed = 0;
      for (const place of places)
        for (const gap of [0.2, 0.3, 0.4, 0.5])
          for (const paceMe of [1, 1.006]) {
            const r = chase({ place, gap, paceMe, ...(defence === undefined ? {} : { defence }) });
            expect(r.closest).toBeGreaterThan(0.2);
            // środek auta najwyżej nad białą linią, o ile kierowca się nie przeliczył (od 0.3.0 może wyjechać szeroko)
            expect(r.widest).toBeLessThan(getTrack('monza').halfWidth);
            passed += r.passed ? 1 : 0;
          }
      return passed;
    };
    expect(run(150)).toBeLessThan(run());
  });

  it('rezygnacja z ataku to spokojne odpuszczenie bez ostrego hamowania na prostej', () => {
    const r = chase({ place: 'Rettifilo', gap: 0.3, backOff: true });
    expect(r.passed).toBe(false);
    expect(r.liftOnStraight).toBeLessThan(14);
    expect(r.closest).toBeGreaterThan(1);
  });

  it('kierowca wykonuje najwyżej jeden ruch obronny na prostej i żadnego podczas hamowania', () => {
    const race = fullRace(3, 'attack');
    const lanes = race.cars.map((c) => c.lane);
    const moves = new Map<string, number>();
    finish(race, () =>
      race.cars.forEach((c, i) => {
        if (c.mode === 'defend' && Math.abs(c.lane) === 2 && Math.abs(lanes[i]!) !== 2) {
          const key = `${c.driverId} ${c.lap} ${race.events.findLast((e) => e.kind === 'defend')?.corner}`;
          moves.set(key, (moves.get(key) ?? 0) + 1);
          expect(c.acceleration).toBeGreaterThan(-10);
        }
        lanes[i] = c.lane;
      }),
    );
    expect(Math.max(0, ...moves.values())).toBeLessThanOrEqual(1);
  });

  it('koniec obrony nie wymusza nagłej zmiany toru jazdy', () => {
    const r = chase({ place: 'Roggia', gap: 0.5, me: 'normal', defence: 500 });
    expect(r.events.some((e) => e.kind === 'defend')).toBe(true);
    expect(r.closest).toBeGreaterThan(0.5);
  });
});

describe('dublowanie', () => {
  it('auto dublowane nie broni się i zostaje wyprzedzone bez kontaktu', () => {
    const race = placed([
      { id: 'lider', at: 2 * L + 900, lateral: 0, speed: 60, entry: { tempo: 'attack' } },
      { id: 'wolny', at: L + 990, lateral: 0, speed: 60, entry: { pace: 0.97, tempo: 'save' } },
    ]);
    let nearest = Infinity;
    let passed = false;
    while (race.car('lider').distance < 3 * L + 900 && !passed) {
      if (race.step % 120 === 0) race.submit({ type: 'defend', step: race.step, driverId: 'wolny' });
      race.advance();
      nearest = Math.min(nearest, bodies(race));
      expect(race.car('wolny').defendUntil).toBeNull();
      passed = race.car('lider').distance - race.car('wolny').distance > L + 10;
    }
    expect(passed).toBe(true);
    expect(nearest).toBeGreaterThan(0.2);
    expect(race.events.find((e) => e.kind === 'refused')?.rule).toBe('WALKA-11');
  });
});

describe('niezależność od kolejności aut w tablicy', () => {
  it('te same auta w innej kolejności dają te same decyzje, wyniki i zdarzenia', () => {
    const run = (order: readonly number[]): string => {
      const config = raceConfig(3);
      const race = finish(new Race({ ...config, grid: order.map((i) => config.grid[i]!) }));
      const cars = [...race.cars].sort((a, b) => (a.driverId < b.driverId ? -1 : 1));
      return JSON.stringify([
        cars.map((c) => [c.driverId, c.finishTime, c.finishPlace, c.lapTimes, c.distance, c.lateral]),
        race.events,
      ]);
    };
    const expected = run([0, 1, 2, 3]);
    expect(run([3, 2, 1, 0])).toBe(expected);
    expect(run([2, 0, 3, 1])).toBe(expected);
  });
});

describe('losowe wyścigi', () => {
  it('cztery auta z ciasnego startu nigdy się nie nakładają, a kto panuje nad autem, ten nie wyjeżdża poza tor', () => {
    let passes = 0;
    // losowanie 43: trzy auta w rzędzie za broniącym się liderem rozpędzały się w bok aż za krawędź prostej
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 43]) {
      const rnd = random(seed);
      const race = new Race({
        trackId: 'monza',
        laps: 3,
        grid: ['a', 'b', 'c', 'd'].map((driverId, slot) => ({
          driverId,
          slot,
          pace: 0.992 + rnd() * 0.008,
          tempo: 'normal',
          rival: {
            defends: rnd() < 0.5,
            tempos: [2000, 6000, 10000].map((from) => ({
              from: from + rnd() * 3000,
              tempo: TEMPOS[Math.floor(rnd() * 3)]!,
            })),
          },
        })),
      });
      let nearest = Infinity;
      let widest = 0;
      finish(race, () => {
        nearest = Math.min(nearest, bodies(race));
        // od 0.3.0 auto po błędzie albo uderzeniu może wyjechać szeroko; granica dotyczy aut, nad którymi kierowca panuje
        widest = Math.max(widest, inControl(race));
      });
      // od 0.3.0 auta mogą się zetknąć, ale nigdy na siebie nie wjeżdżają
      expect(nearest, `ziarno ${seed}`).toBeGreaterThanOrEqual(-1e-9);
      // co najmniej dwa koła zostają na torze
      expect(widest, `ziarno ${seed}`).toBeLessThan(race.track.halfWidth + 1);
      passes += race.events.filter((e) => e.kind === 'pass').length;
    }
    expect(passes).toBeGreaterThan(12);
  });

  it('22 auta jadą bez grafiki do mety, a krok zostawia zapas do 16,7 ms', () => {
    const race = new Race({ trackId: 'monza', laps: 1, grid: grid22() });
    const costs: number[] = [];
    while (race.phase !== 'finished') {
      const from = performance.now();
      race.advance();
      costs.push(performance.now() - from);
    }
    costs.sort((a, b) => a - b);
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
    // próg celowo luźny, bo komputer testowy bywa zajęty; dokładne liczby podaje npm run stawka22
    expect(costs[Math.floor(costs.length * 0.95)]!).toBeLessThan(1000 * DT * 0.5);
  });
});
