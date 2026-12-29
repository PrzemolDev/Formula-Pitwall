import { describe, expect, it } from 'vitest';
import { RearSignal, type LightFacts } from '../src/render/scene/rear-lights.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';

const CRUISE: LightFacts = { speed: 60, acceleration: 0, full: false, warned: false, waiting: false };
const BRAKING: LightFacts = { ...CRUISE, acceleration: -35 };

/** Jasność klatka po klatce (60 na sekundę). */
const watch = (car: LightFacts, seconds = 10, calm = false, signal = new RearSignal()): number[] =>
  Array.from({ length: seconds * 60 }, (_, i) => signal.update(car, 1 / 60, i / 60, 0.3, calm));
const flashes = (levels: readonly number[]): number =>
  levels.filter((v, i) => i > 0 && v > 0.7 && levels[i - 1]! <= 0.7).length / (levels.length / 60);

describe('tylne światła jak w Formule 1', () => {
  it('na sucho nie świecą podczas zwykłej jazdy ani po samym odpuszczeniu gazu', () => {
    expect(Math.max(...watch(CRUISE))).toBe(0);
    // same opory przy 300 km/h zwalniają auto, ale bateria nic z tego nie ma
    expect(Math.max(...watch({ ...CRUISE, speed: 83, acceleration: -9 }))).toBe(0);
  });

  it('w ulewie, w alei i podczas neutralizacji mrugają bez przerwy, także przy hamowaniu', () => {
    for (const car of [CRUISE, BRAKING]) {
      const levels = watch({ ...car, warned: true });
      expect(Math.min(...levels)).toBe(0);
      expect(Math.max(...levels)).toBe(1);
      // zwykłe mrugnięcie, mniej niż trzy na sekundę
      expect(flashes(levels)).toBeGreaterThan(2);
      expect(flashes(levels)).toBeLessThan(3);
    }
  });

  it('przy odzyskiwaniu energii mrugają szybciej, a stałego światła hamowania nie ma', () => {
    const levels = watch(BRAKING);
    expect(flashes(levels)).toBeGreaterThan(3.5);
    expect(Math.min(...levels.slice(30))).toBe(0);
    // pierwszy błysk przychodzi od razu
    expect(levels.slice(0, 12).some((v) => v > 0.7)).toBe(true);
    // pełna bateria niczego nie odzyskuje
    expect(Math.max(...watch({ ...BRAKING, full: true }))).toBe(0);
  });

  it('auto wolniejsze niż 20 km/h ostrzega po sekundzie, ale nie na polach startowych i nie przy ruszaniu', () => {
    const slow = { ...CRUISE, speed: 3 };
    const levels = watch(slow, 4);
    expect(Math.max(...levels.slice(0, 55))).toBe(0);
    expect(Math.max(...levels.slice(70))).toBe(1);
    expect(Math.max(...watch({ ...slow, speed: 0, waiting: true }))).toBe(0);
    const signal = new RearSignal();
    const start = Array.from({ length: 180 }, (_, i) =>
      signal.update({ ...CRUISE, speed: (i / 60) * 9, acceleration: 9 }, 1 / 60, i / 60, 0, false),
    );
    expect(Math.max(...start)).toBe(0);
  });

  it('spokojny obraz pulsuje raz na sekundę', () => {
    for (const car of [{ ...CRUISE, warned: true }, BRAKING]) expect(flashes(watch(car, 10, true))).toBeLessThan(1.2);
  });

  it('w prawdziwym wyścigu światło nie migocze co klatkę', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 3 }, 5));
    const signals = race.cars.map(() => new RearSignal());
    const lit = race.cars.map(() => 0);
    const shortest: number[] = [];
    while (!race.over && race.step < 9000) {
      race.advance();
      race.cars.forEach((c, i) => {
        const facts = {
          speed: c.speed,
          acceleration: c.acceleration,
          full: c.energy >= 1,
          warned: false,
          waiting: race.phase === 'countdown',
        };
        const v = signals[i]!.update(facts, 1 / 60, race.time, 0, false);
        if (v > 0.5) lit[i]!++;
        else {
          if (lit[i]) shortest.push(lit[i]!);
          lit[i] = 0;
        }
      });
    }
    expect(shortest.length).toBeGreaterThan(100);
    expect(Math.min(...shortest)).toBeGreaterThanOrEqual(6);
  });
});
