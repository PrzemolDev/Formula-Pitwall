/** Pęknięta opona: poślizg, bariera, powrót do boksu i to, co widzą inni. */
import { describe, expect, it } from 'vitest';
import { messageFor, nextMessage } from '../src/app/messages.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { BURST, CAR } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import type { GridEntry } from '../src/sim/types.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { exits, slowCar } from '../tools/wyjazd.ts';
import { bodies } from './helpers.ts';

const entry = (driverId: string, slot: number, more: Partial<GridEntry> = {}): GridEntry => ({
  driverId,
  slot,
  pace: 1,
  tempo: 'normal',
  ...more,
});
const solo = (seed = 0, laps = 4, trackId = 'monza'): Race =>
  new Race({ trackId, laps, grid: [entry('prz', 0)], seed });
/** Jedzie do podanego miejsca (okrążenia z ułamkiem) i zabiera oponie resztę kondycji. */
function pop(race: Race, at: number, driverId = 'prz'): void {
  const car = race.car(driverId);
  while (car.distance < at * race.track.length) race.advance();
  car.tyres = { ...car.tyres, wear: 1e-12 };
  while (!car.burst) race.advance();
}
const until = (race: Race, ready: () => boolean, onStep?: () => void): void => {
  while (!ready()) {
    if (race.over || race.time > 1500) throw new Error('Nie doczekano się.');
    race.advance();
    onStep?.();
  }
};

describe('pęknięta opona', () => {
  it('przy małej prędkości kierowca utrzymuje auto na torze i spokojnie dojeżdża po nowe opony', () => {
    for (const id of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan']) {
      const race = solo(1, 4, id);
      const car = race.car('prz');
      until(race, () => car.lap === 1 && car.distance > race.track.length * 0.05 && car.speed < BURST.control - 3);
      car.tyres = { ...car.tyres, wear: 1e-12 };
      until(race, () => {
        expect(car.trouble).toBeNull();
        if (!car.pit) expect(Math.abs(car.lateral) + CAR.width / 2).toBeLessThan(race.track.halfWidth + 0.01);
        if (car.burst && !car.pit) expect(car.speed).toBeLessThan(BURST.control);
        return car.pits.length > 0;
      });
      expect(race.events.find((e) => e.kind === 'burst')).toMatchObject({ driverId: 'prz', lead: 0 });
      expect(car.pits[0]).toMatchObject({ lap: 1 });
      expect(car.burst).toBeNull();
      expect(car.tyres.wear).toBeGreaterThan(0.95);
      until(race, () => car.lapTimes.length === 3);
      expect(car.lapTimes[2]!).toBeLessThan(car.lapTimes[0]!);
    }
  });

  it('przy dużej prędkości auto wpada w poślizg, a skutek zależy od sytuacji: rozbicie, lekkie uderzenie albo sam obrót', () => {
    const ends = { out: 0, touched: 0, spun: 0 };
    for (let seed = 0; seed < 24; seed++) {
      const race = solo(seed);
      const car = race.car('prz');
      pop(race, 1.02 + ((seed * 0.6180339) % 1) * 0.9);
      const burst = race.events.find((e) => e.kind === 'burst')!;
      if (!burst.lead) continue;
      expect(car.trouble).toMatchObject({ kind: 'spin', cause: 'burst' });
      until(race, () => !car.trouble || (car.out !== null && car.speed === 0));
      const hit = race.events.some((e) => e.kind === 'wall' && e.time >= burst.time);
      ends[car.out ? 'out' : hit ? 'touched' : 'spun']++;
      if (car.out) continue;
      // kierowca odzyskał kontrolę i jedzie po nowy komplet
      until(race, () => car.pits.length > 0);
      expect(car.burst).toBeNull();
    }
    for (const [end, count] of Object.entries(ends)) expect(count, end).toBeGreaterThan(1);
  });

  it('rozbite auto odpada: żółta flaga, ostatnie miejsce i sprzątnięcie z toru, a reszta kończy wyścig', () => {
    for (let seed = 0; ; seed++) {
      expect(seed).toBeLessThan(40);
      const race = new Race({ ...raceConfig(3), seed });
      const car = race.car('lem');
      pop(race, 1.05 + ((seed * 0.6180339) % 1) * 0.3, 'lem');
      until(race, () => !car.trouble || car.speed === 0);
      if (!car.out) continue;
      expect(race.events.find((e) => e.kind === 'retired')).toMatchObject({
        driverId: 'lem',
        reason: 'pęknięta opona',
      });
      expect(race.officials.yellowAt(car.distance, race.time)).toBe(true);
      expect(race.order().at(-1)!.driverId).toBe('lem');
      const { distance } = car;
      until(race, () => car.out!.cleared);
      expect(car.out!.cleared).toBe(true);
      until(race, () => race.phase === 'finished');
      expect(car).toMatchObject({ distance, finishTime: null });
      expect(race.order().map((c) => c.finishTime !== null)).toEqual([true, true, true, true, false]);
      expect(race.officials.yellowAt(distance, race.time)).toBe(false);
      break;
    }
  });

  it('wolne auto trzyma się krawędzi, więc inni mijają je prawie bez straty czasu, a najgorzej w samej szykanie', () => {
    for (const [trackId, most] of [
      ['monza', 0.5],
      ['monaco', 0.5],
    ] as const) {
      const fast = entry('lem', 130);
      const alone = new Race({ trackId, laps: 2, drs: 'off', grid: [fast] });
      until(alone, () => alone.cars[0]!.finishTime !== null);
      let met = 0;
      const lost: number[] = [];
      for (const at of [0.15, 0.3, 0.45, 0.6]) {
        const race = new Race({ trackId, laps: 2, drs: 'off', grid: [fast, entry('prz', 0)] });
        const slow = race.car('prz');
        const lem = race.car('lem');
        while (slow.distance < at * race.track.length) race.advance();
        slow.burst = { at: race.time, side: 1, wheel: 2 };
        slow.tyres = { ...slow.tyres, wear: 0 };
        until(race, () => {
          expect(bodies(race)).toBeGreaterThan(0);
          if (Math.abs(lem.distance - slow.distance) < 2 && !slow.pit) met++;
          return lem.finishTime !== null;
        });
        expect(
          race.events.filter((e) => e.kind === 'contact'),
          `${trackId} ${at}`,
        ).toEqual([]);
        lost.push(lem.finishTime! - alone.cars[0]!.finishTime!);
      }
      expect(met).toBeGreaterThan(0);
      expect(lost.reduce((x, y) => x + y) / lost.length, trackId).toBeLessThan(most);
      expect(Math.max(...lost), trackId).toBeLessThan(1.6);
    }
  });

  it('na ostatnim okrążeniu nie ma już zjazdu: auto powoli dojeżdża do mety', () => {
    const race = solo(3, 2);
    const car = race.car('prz');
    until(race, () => car.lap === 2 && car.speed < BURST.control - 3);
    car.tyres = { ...car.tyres, wear: 1e-12 };
    until(race, () => race.phase === 'finished');
    expect(car.pits).toHaveLength(0);
    expect(car.finishTime).not.toBeNull();
    until(race, () => race.over);
  });

  it('zapis w poślizgu i podczas powrotu biegnie dalej tak samo, niezależnie od kolejności aut', () => {
    const config = { ...raceConfig(3), seed: 5 };
    const race = new Race(config);
    pop(race, 1.2);
    const copies: Race[] = [];
    for (const wait of [20, 300, 900]) {
      for (let k = 0; k < wait; k++) race.advance();
      copies.push(Race.load(config, unpack(pack(race.save()))));
    }
    const other = new Race({ ...config, grid: [...config.grid].reverse() });
    pop(other, 1.2);
    until(race, () => race.over);
    for (const c of copies) {
      while (c.step < race.step) c.advance();
      expect(stateHash(c)).toBe(stateHash(race));
    }
    while (other.step < race.step) other.advance();
    for (const c of race.cars) expect(other.car(c.driverId)).toEqual(c);
  });

  it('auto dublowane po powrocie z boksu nie zatrzymuje nikogo, także pod żółtą flagą', () => {
    const { config } = randomRace(4, 23, 'monza');
    const race = new Race({ ...config, laps: 5, seed: 23 });
    pop(race, 2.35, race.cars[3]!.driverId);
    let longest = 0;
    let run = 0;
    until(race, () => {
      const crawls = race.cars.some((c) => c.lap > 0 && !c.pit && !c.burst && !c.trouble && !c.out && c.speed < 10);
      run = crawls ? run + 1 : 0;
      longest = Math.max(longest, run);
      return race.phase === 'finished';
    });
    expect(longest).toBeLessThan(120);
    expect(Math.max(...race.cars.flatMap((c) => c.lapTimes.slice(3)))).toBeLessThan(110);
  });

  it('o wypadku dowiadują się wszyscy, a poleceń do rozbitego auta nie ma', () => {
    const race = solo();
    pop(race, 1.1);
    const burst = race.events.find((e) => e.kind === 'burst')!;
    const code = (id: string): string => id.toUpperCase();
    expect(messageFor(burst, 'prz', code, 1)!.text).toMatch(/Pękła opona/);
    expect(messageFor(burst, 'lem', code, 1)!.text).toMatch(/^PRZ: pękła opona/);
    expect(messageFor({ ...burst, kind: 'retired' }, 'lem', code, 1)!.text).toMatch(/^Wypadek! PRZ/);
    // obrót i strata pozycji nie zasłaniają wiadomości o wypadku, ale jego skutek już tak
    const after = (kind: 'burst' | 'spin' | 'retired', wait: number) => ({ ...burst, kind, time: burst.time + wait });
    const shown = messageFor(burst, 'prz', code, 1);
    const next = (e: typeof burst) => nextMessage(shown, e, messageFor(e, 'prz', code, 1))!.text;
    expect(next(after('spin', 0.1))).toMatch(/Pękła opona/);
    expect(next(after('spin', 5))).toMatch(/^Obrót/);
    expect(next(after('retired', 1))).toMatch(/^Auto rozbite/);
  });
});

describe('zjazd wymuszają tylko opony', () => {
  const low = (race: Race, id = 'prz') =>
    race.events.filter((e) => e.kind === 'tyres-low' && e.driverId === id).map((e) => [e.lead, e.reason]);

  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: rada przy 20, ostrzeżenie przy 10, luz przy 5 procentach i pęknięcie przy zerze',
    (track) => {
      const race = solo(2, 10, track);
      // w Monako na 10 okrążeń komplet sięga mety, więc wszystkie tory mają tu opony najkrótszego wyścigu
      (race as { track: unknown }).track = getTrack(track);
      const car = race.car('prz');
      until(race, () => car.burst !== null || car.out !== null);
      expect(low(race)).toEqual([
        [20, 'stop'],
        [10, 'stop'],
        [5, 'stop'],
      ]);
      const [advice, danger] = race.events.filter((e) => e.kind === 'tyres-low');
      // po radzie zostaje czas na jeszcze jedno okrążenie, a po ostrzeżeniu już nie zawsze
      const lap = car.lapTimes.reduce((a, b) => a + b, 0) / car.lapTimes.length;
      const left = (at: number): number => (race.events.find((e) => e.kind === 'burst')!.time - at) / lap;
      expect(left(advice!.time)).toBeGreaterThan(1);
      expect(left(danger!.time)).toBeLessThan(1);
    },
  );

  it('nic nie każe zjeżdżać: kto nie posłucha i dowiezie pękniętą oponę do mety, ma ważny wynik bez kary', () => {
    // opony kończą się na ostatnim okrążeniu, a prędkość w tej chwili jest mała
    const race = new Race({ ...raceConfig(10), seed: 4 });
    const car = race.car('prz');
    until(
      race,
      () => car.lap === 10 && car.speed < BURST.control - 3,
      () => {
        if (car.tyres.wear < 0.03) car.tyres = { ...car.tyres, wear: 0.03 };
      },
    );
    expect(low(race).map(([mark]) => mark)).toEqual([20, 10, 5]);
    expect(car.pits).toHaveLength(0);
    car.tyres = { ...car.tyres, wear: 1e-12 };
    until(race, () => race.over);
    expect(race.events.some((e) => e.kind === 'burst' && e.driverId === 'prz')).toBe(true);
    expect(car).toMatchObject({ penalty: 0, out: null });
    expect(car.finishTime).not.toBeNull();
    expect(race.events.some((e) => e.kind === 'ruling' && e.driverId === 'prz')).toBe(false);
    // miejsce wynika tylko z czasu na mecie
    const times = race.order().map((c) => c.finishTime! + c.penalty);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('gdy opony wystarczą do mety albo zjazd jest już ustalony, nie ma czego radzić', () => {
    const short = solo(2, 5);
    until(short, () => short.over);
    expect(low(short).every(([, reason]) => reason === 'enough')).toBe(true);
    const planned = solo(2, 10);
    const car = planned.car('prz');
    until(planned, () => car.tyres.wear < 0.21);
    planned.submit({ type: 'pit', step: planned.step, driverId: 'prz', compound: 'M', lap: car.lap + 1 });
    until(planned, () => low(planned).length > 0);
    expect(low(planned)[0]).toEqual([20, 'boxed']);
  });
});

describe('grupa przy wyjeździe z alei i przy wolnym aucie', () => {
  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: nikt nie staje, nie dotyka innych i nie traci dużo',
    (track) => {
      for (const r of [...exits(track, 9), ...slowCar(track, 8)]) {
        expect(r.contacts).toBe(0);
        expect(r.gap).toBeGreaterThan(0.5);
        expect(r.still).toBe(0);
        expect(r.worst).toBeLessThan(2);
      }
    },
  );
});
