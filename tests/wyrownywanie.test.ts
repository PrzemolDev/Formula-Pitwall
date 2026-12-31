/** Etap 16.5: osiągi bolidów, wyrównywanie rywalizacji i pogoń, która nie niszczy opon. */
import { describe, expect, it } from 'vitest';
import { helpedBy, longTow, type Helped } from '../src/sim/battle/help.ts';
import { rivalTempo, timeAhead } from '../src/sim/battle/rivals.ts';
import { slipstream } from '../src/sim/motion.ts';
import { BATTLE, HELP, TYRES } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, HELP_CHOICES, setupConfig, setupOf, withPlayers, type RaceSetup } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import { ageTyres } from '../src/sim/tyres.ts';
import { inMotion } from '../tools/poscig.ts';

const track = getTrack('monza');
const paces = (carPace: RaceSetup['carPace']): number[] =>
  setupConfig({ ...DEFAULT_SETUP, carPace }).grid.map((g) => g.pace);

describe('osiągi bolidów', () => {
  it('nowy wyścig ma równe bolidy i żadnej pomocy, a oba wybory są w ustawieniach wyścigu', () => {
    expect(DEFAULT_SETUP).toMatchObject({ carPace: 'equal', help: 'off' });
    expect(new Set(paces('equal'))).toEqual(new Set([1]));
    const chosen = setupOf({ ...DEFAULT_SETUP, carPace: 'near', help: 'friendly' });
    expect(chosen).toMatchObject({ carPace: 'near', help: 'friendly' });
    expect(setupConfig(chosen)).toMatchObject({ carPace: 'near', help: 'friendly' });
    // lekkie wyrównywanie nic mierzalnie nie zmieniało, więc menu i pokój go nie proponują
    expect(HELP_CHOICES).toEqual(['off', 'friendly']);
  });

  it('zbliżone to dokładnie połowa pełnych różnic', () => {
    const [near, varied] = [paces('near'), paces('varied')];
    expect(new Set(varied).size).toBeGreaterThan(1);
    near.forEach((pace, i) => expect(pace - 1).toBeCloseTo((varied[i]! - 1) / 2, 12));
  });
});

describe('wyrównywanie rywalizacji', () => {
  const straight = track.length + 500;
  const car = (driverId: string, behind: number, more: Partial<Helped> = {}): Helped => ({
    ...{ driverId, distance: straight - behind, speed: 80, penalty: 0, pits: [], pit: null, out: null },
    finishTime: null,
    ...more,
  });

  it('z bliska daje dokładnie zwykły cień, dalej słaby, i nigdy nie nagradza zostania bardziej z tyłu', () => {
    for (const kind of ['light', 'friendly'] as const) {
      for (let gap = 1; gap < 200; gap++) {
        const long = longTow(gap, 0, kind);
        expect(long).toBeLessThanOrEqual(longTow(gap - 0.5, 0, kind));
        expect(long).toBeGreaterThanOrEqual(slipstream(gap, 0));
        if (long > slipstream(gap, 0)) expect(long).toBeLessThanOrEqual(HELP[kind].part);
      }
      expect(longTow(20, 0, kind)).toBe(slipstream(20, 0));
      expect(longTow(HELP[kind].reach, 0, kind)).toBe(0);
      // auto obok i auto z tyłu nie dają nic
      expect(longTow(70, BATTLE.towAside, kind)).toBe(0);
      expect(longTow(-20, 0, kind)).toBe(0);
    }
  });

  it('przysługuje tylko za najbliższym rywalem na tym samym okrążeniu', () => {
    const find = (cars: Helped[], kind: 'off' | 'light' | 'friendly' = 'friendly') => helpedBy(cars, 0, track, kind);
    expect(find([car('a', 90), car('b', 0)])).toBe('b');
    expect(find([car('a', 90), car('c', -30), car('b', 0)])).toBe('b');
    expect(find([car('a', 90), car('b', 0)], 'off')).toBeNull();
    expect(find([car('a', HELP.friendly.reach + 5), car('b', 0)])).toBeNull();
    // auto dublujące i dublowane
    expect(find([car('a', 90), car('b', track.length)])).toBeNull();
    expect(find([car('a', 90), car('b', -track.length)])).toBeNull();
    // prowadzący nie dostaje nic
    expect(find([car('a', 0), car('b', 90)])).toBeNull();
  });

  it('nie odrabia kary, postoju ani błędu w łuku', () => {
    const find = (me: Partial<Helped>, rival: Partial<Helped> = {}) =>
      helpedBy([car('a', 90, me), car('b', 0, rival)], 0, track, 'friendly');
    expect(find({ penalty: 5 })).toBeNull();
    expect(find({ pits: [1] })).toBeNull();
    expect(find({ pits: [1] }, { pits: [1] })).toBe('b');
    expect(find({}, { pit: {} })).toBeNull();
    expect(find({ speed: 30 })).toBeNull();
    let bends = 0;
    for (let s = 0; s < track.length; s += 10) {
      const there = [car('a', 0, { distance: s }), car('b', 0, { distance: s + 90 })];
      if (helpedBy(there, 0, track, 'friendly') === null) bends++;
    }
    expect(bends).toBeGreaterThan(50);
  });

  const chase = (help: RaceSetup['help'], human: readonly string[] = []): Race => {
    const base = setupConfig({ ...DEFAULT_SETUP, laps: 5, help }, 3);
    const race = new Race(withPlayers({ ...base, grid: base.grid.slice(0, 2) }, new Set(human)));
    const at = race.track.length * 2 - 60;
    const still = { lateral: 0, lateralSpeed: 0, acceleration: 0, speed: 80 };
    const [first, second] = race.cars.map((c) => c.driverId) as [string, string];
    inMotion(
      race,
      new Map([
        [first, { distance: at, ...still }],
        [second, { distance: at - 85, ...still }],
      ]),
    );
    for (let k = 0; k < 60 * 6; k++) race.advance();
    return race;
  };

  it('na prostej zmniejsza stratę o kawałek, a auta z przodu nie spowalnia', () => {
    const gap = (r: Race): number => r.cars[0]!.distance - r.cars[1]!.distance;
    const [off, light, friendly] = [chase('off'), chase('light'), chase('friendly')];
    expect(gap(light)).toBeLessThan(gap(off));
    expect(gap(friendly)).toBeLessThan(gap(light));
    // granica pomocy: przez 6 s najwyżej kilka metrów
    expect(gap(off) - gap(friendly)).toBeLessThan(12);
    for (const r of [light, friendly]) expect(r.cars[0]!.distance).toBe(off.cars[0]!.distance);
  });

  it('działa tak samo dla człowieka i dla gry', () => {
    const bots = chase('friendly');
    const second = bots.cars[1]!.driverId;
    const human = chase('friendly', [second]);
    expect(human.cars[1]!.distance).toBeCloseTo(bots.cars[1]!.distance, 6);
  });

  it('wyścig bez pola help jedzie dokładnie jak z pomocą wyłączoną', () => {
    const base = setupConfig({ ...DEFAULT_SETUP, laps: 1 }, 5);
    const { help: _, carPace: __, ...old } = base;
    const [now, before] = [new Race(base), new Race(old)];
    for (let k = 0; k < 60 * 40; k++) {
      now.advance();
      before.advance();
    }
    expect(now.cars.map((c) => c.distance)).toEqual(before.cars.map((c) => c.distance));
  });
});

describe('pogoń', () => {
  it('równe bolidy przejeżdżają pierwszą szykanę Monzy bez kontaktu, także z ustawień, w których się zderzały', () => {
    // przed poprawką: 1 i 3 to atak bez szans na zrównanie się przed skrętem, a 2 to najechanie na auto, które zwolniło w łuku
    for (const seed of [1, 2, 3]) {
      const base = setupConfig({ ...DEFAULT_SETUP, cars: 5, laps: 3, stops: 'none' }, seed);
      const size = base.grid.length;
      const race = new Race({ ...base, grid: base.grid.map((g, i) => ({ ...g, slot: (i + seed) % size })) });
      while (race.time < 25) race.advance();
      expect(
        race.events.filter((e) => e.kind === 'contact' || e.kind === 'damage'),
        `ziarno ${seed}`,
      ).toEqual([]);
    }
  });

  it('zawirowania grzeją opony w szybkim zakręcie, a w wolnej szykanie prawie wcale', () => {
    const tyres = new Race(setupConfig(DEFAULT_SETUP)).cars[0]!.tyres;
    const extra = (speed: number): number => {
      const warm = (dirty: number): number =>
        ageTyres(tyres, 0.5, 0.5, { speed, dirty }, track, 1).temperature - tyres.temperature;
      return warm(1) - warm(0);
    };
    expect(extra(20)).toBeGreaterThan(0);
    expect(extra(20)).toBeLessThan(extra(70) * 0.15);
    // powyżej pełnego docisku efekt już nie rośnie
    expect(extra(90)).toBeCloseTo(extra(TYRES.dirtyFull), 9);
  });

  it('rywal nie zaczyna planowanego oszczędzania tuż za autem, które goni', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 5 }));
    const me = { ...race.cars[0]!, distance: 3000 };
    const plan = { defends: true, stops: [], tempos: [{ from: 0, tempo: 'save' as const }] };
    const tempo = (gap: number) => rivalTempo(track, 5, plan, me, 'normal', gap);
    expect(tempo(Infinity)).toBe('save');
    expect(tempo(3)).toBe('save');
    expect(tempo(0.8)).toBe('normal');
  });

  it('czas do auta z przodu liczy tylko auta na torze', () => {
    const at = (distance: number, more = {}) => ({ distance, speed: 50, pit: null, out: null, ...more });
    expect(timeAhead([at(100), at(200)], 0, track.length)).toBe(2);
    expect(timeAhead([at(100), at(150, { pit: {} }), at(200)], 0, track.length)).toBe(2);
    expect(timeAhead([at(200), at(100)], 0, 1e9)).toBe(Infinity);
  });
});
