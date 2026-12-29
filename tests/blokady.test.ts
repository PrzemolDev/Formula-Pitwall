/** Zablokowane koło i uślizg tyłu: prawdziwy wpływ na drogę hamowania i linię, jedna konsekwencja jednego błędu. */
import { describe, expect, it } from 'vitest';
import { strategyTip } from '../src/app/tip.ts';
import { pitView } from '../src/app/pit-view.ts';
import { tyreView } from '../src/app/tyres.ts';
import { lockEffect, lockSeed, nextLuck, slipYaw } from '../src/sim/locks.ts';
import { DT, LOCK, SLIP, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import type { CarState } from '../src/sim/types.ts';

const alone = (trackId: string, tempo: Tempo = 'attack', seed = 0): Race =>
  new Race({ trackId, laps: 3, seed, grid: [{ driverId: 'prz', slot: 0, pace: 1, tempo }] });

interface Passed {
  readonly time: number;
  readonly speeds: ReadonlyMap<number, number>;
  readonly sides: ReadonlyMap<number, number>;
  readonly spoiled: number;
}

/**
 * Samotne auto przejeżdża na drugim okrążeniu wybrany zakręt. Na tym hamowaniu koło blokuje się z podaną siłą (0: wcale),
 * a wszystkie inne losowania wypadają szczęśliwie, więc różnica pochodzi tylko z tej jednej blokady.
 */
function corner(trackId: string, index: number, force: number): Passed {
  const race = alone(trackId);
  const car = race.car('prz');
  const { length, corners } = race.track;
  const target = corners.length + index;
  const from = length + corners[index]!.s - 150;
  const to = length + corners[index]!.s + 450;
  const clean = { locked: -1 as const, lockFor: 0, lockForce: 0, lockFade: 0 };
  const speeds = new Map<number, number>();
  const sides = new Map<number, number>();
  let start = 0;
  while (car.distance < to) {
    const before = car.lockCorner;
    race.advance();
    if (car.lockCorner !== before) Object.assign(car, car.lockCorner === target && force > 0 ? wheel(force) : clean);
    if (car.slipFor > 0) Object.assign(car, { slipFor: 0, slipForce: 0 });
    if (!start && car.distance >= from) start = race.time - (car.distance - from) / car.speed;
    if (car.distance >= from) {
      speeds.set(Math.floor(car.distance / 5), car.speed);
      sides.set(Math.floor(car.distance / 5), car.lateral);
    }
  }
  const spoiled = race.events.filter((e) => ['wide', 'spin', 'wall', 'limits'].includes(e.kind)).length;
  return { time: race.time - (car.distance - to) / car.speed - start, speeds, sides, spoiled };
}
const wheel = (force: number): Partial<CarState> => ({
  ...{ locked: 0, lockForce: force, lockFade: lockEffect(force) },
  lockFor: LOCK.shortest + (LOCK.longest - LOCK.shortest) * force,
});

describe('skutek zablokowanego koła', () => {
  const PLACES = [
    ['monza', 'Lesmo 1'],
    ['monza', 'Parabolica'],
    ['monza', 'Variante del Rettifilo'],
    ['monaco', 'Nawrót'],
  ] as const;
  it.each(PLACES)('%s, %s: słaba blokada to sam dym, a mocna naprawdę kosztuje i nie wyrzuca z toru', (id, name) => {
    const index = alone(id).track.corners.findIndex((c) => c.name === name);
    const [clean, light, strong] = [corner(id, index, 0), corner(id, index, LOCK.harmless), corner(id, index, 0.95)];
    expect(light.time).toBeCloseTo(clean.time, 6);
    // strata bierze się z jazdy: dłuższe hamowanie, a potem wolniejszy zakręt
    expect(strong.time - clean.time).toBeGreaterThan(0.05);
    expect(strong.time - clean.time).toBeLessThan(0.6);
    // dłuższe hamowanie widać najpóźniej tuż za szczytem; dalej różnice robi już też bateria
    const { track } = alone(id);
    const apex = (track.length + track.corners[index]!.s + 100) / 5;
    const faster = [...strong.speeds].some(([s, v]) => s < apex && v > (clean.speeds.get(s) ?? Infinity) + 0.25);
    const slower = [...strong.speeds].some(([s, v]) => v < (clean.speeds.get(s) ?? 0) - 0.8);
    // w łukach i w nawrocie koło blokuje się już w skręcie, więc blokada psuje tam skręt, a nie samą drogę hamowania
    expect([faster, slower]).toEqual([name === 'Variante del Rettifilo', true]);
    expect(strong.spoiled).toBe(0);
  });

  it('w długim zakręcie auto wyjeżdża szerzej', () => {
    const index = alone('monza').track.corners.findIndex((c) => c.name === 'Parabolica');
    const [clean, strong] = [corner('monza', index, 0), corner('monza', index, 0.95)];
    const wide = Math.max(...[...strong.sides].map(([s, y]) => Math.abs(y - (clean.sides.get(s) ?? y))));
    expect(wide).toBeGreaterThan(1);
    expect(wide).toBeLessThan(5);
  });

  it('przyczepność wraca stopniowo, a prędkość nigdy nie skacze', () => {
    let locks = 0;
    for (const seed of [1, 2, 3]) {
      const race = alone('monza', 'attack', seed);
      const car = race.car('prz');
      let [speed, fade, locked] = [0, 0, -1];
      while (car.finishTime === null) {
        race.advance();
        if (car.locked >= 0 && locked < 0) locks++;
        else if (!car.trouble) expect(car.lockFade).toBeGreaterThanOrEqual(fade - DT / LOCK.fade - 1e-9);
        expect(Math.abs(car.speed - speed)).toBeLessThan(1.2);
        [speed, fade, locked] = [car.speed, car.lockFade, car.locked];
      }
    }
    expect(locks).toBeGreaterThan(2);
  });

  it('jedno losowanie na hamowanie: ciąg losowy nie zależy od tego, czy koło się zablokowało', () => {
    const race = alone('monza', 'attack', 5);
    const car = race.car('prz');
    let expected = lockSeed(5, 'prz');
    let last = car.lockCorner;
    while (car.finishTime === null) {
      race.advance();
      if (car.lockCorner !== last) expected = nextLuck(expected);
      last = car.lockCorner;
      expect(car.lockLuck).toBe(expected);
    }
  });

  it('auto, które przez blokadę nie zmieściło się w zakręcie, nie dostaje drugiej kary za to samo', () => {
    const race = alone('monza');
    const car = race.car('prz');
    while (!(car.lap === 2 && car.acceleration < -LOCK.braking)) race.advance();
    Object.assign(car, wheel(1));
    const inside = race as unknown as { lose(...a: unknown[]): void };
    inside.lose(0, 'wide', 'late', 1, 7, race.time);
    race.advance();
    expect(car.trouble).not.toBeNull();
    expect([car.locked, car.lockFade, car.lockForce]).toEqual([-1, 0, 0]);
  });
});

describe('uślizg tyłu na wyjściu', () => {
  it('jest krótki, płynny, bez obrotu, a częstszy na zużytych oponach i w tempie Atakuj', () => {
    const count = (tempo: Tempo, wear: number): number => {
      let slips = 0;
      for (const seed of [1, 2]) {
        const race = alone('monaco', tempo, seed);
        const car = race.car('prz');
        let [before, yaw] = [0, 0];
        while (car.finishTime === null) {
          // stała kondycja przez cały wyścig, żeby porównywać opony, a nie to, ile z nich ubyło
          if (race.time > 1) car.tyres = { ...car.tyres, wear };
          race.advance();
          if (car.slipFor > 0 && before === 0) slips++;
          expect(car.slipFor).toBeLessThanOrEqual(SLIP.longest);
          expect(Math.abs(slipYaw(car) - yaw)).toBeLessThan(0.05);
          [before, yaw] = [car.slipFor, slipYaw(car)];
          expect(car.trouble).toBeNull();
        }
      }
      return slips;
    };
    const [calm, normal, attack, worn] = [
      count('save', 1),
      count('normal', 1),
      count('attack', 1),
      count('normal', 0.4),
    ];
    expect(attack).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(calm);
    expect(worn).toBeGreaterThan(normal);
  });
});

describe('zapis i rada', () => {
  it('dogrywanie w środku blokady daje dokładnie ten sam wyścig', () => {
    const [a, b] = [alone('monza', 'attack', 2), alone('monza', 'attack', 2)];
    while (!(a.car('prz').locked >= 0 && a.car('prz').lockFor < 0.2)) a.advance();
    while (b.step < a.step) b.advance();
    expect(stateHash(b)).toBe(stateHash(a));
    b.car('prz').lockFor += DT;
    expect(stateHash(b)).not.toBe(stateHash(a));
  });

  it('inżynier radzi jedno spokojne okrążenie dopiero po powtórzonym błędzie i tylko w tempie Atakuj', () => {
    const race = alone('monza');
    const car = race.car('prz');
    while (race.time < 40) race.advance();
    const tip = () => {
      const tyres = tyreView(race, 'prz', null);
      return strategyTip(race, 'prz', tyres, pitView(race, 'prz', null, tyres))?.id ?? null;
    };
    const lockup = (time: number) => ({
      ...{ step: race.step, time, kind: 'lockup' as const, driverId: 'prz', rivalId: null, corner: 'Roggia' },
      ...{ lap: 1, inside: false, lead: 60, reason: '', rule: null },
    });
    race.events.length = 0;
    race.events.push(lockup(race.time - 20));
    expect(tip()).not.toBe('lockups');
    race.events.push(lockup(race.time - 2));
    expect(tip()).toBe('lockups');
    car.tempo = 'normal';
    expect(tip()).not.toBe('lockups');
  });
});
