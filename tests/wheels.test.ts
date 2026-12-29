import { describe, expect, it } from 'vitest';
import type { Race } from '../src/sim/race.ts';
import type { Tempo } from '../src/sim/params.ts';
import { wheelBlur, WheelMotion, WHEELS, type WheelInput } from '../src/render/wheels.ts';
import { getTrack, sample } from '../src/sim/track.ts';
import { alone } from './helpers.ts';

const track = getTrack('monza');
const pose = (race: Race, before: number, lateral: number): WheelInput => {
  const c = race.cars[0]!;
  const moved = c.distance - before;
  return { ...c, slope: moved > 0.01 ? (c.lateral - lateral) / moved : 0 };
};
/** Jedzie i oddaje po każdym kroku stan auta oraz kół. */
function drive(
  tempo: Tempo,
  metres: number,
  each: (car: WheelInput & { acceleration: number }, wheels: WheelMotion, moved: number) => void,
) {
  const race = alone(tempo, 10);
  const wheels = new WheelMotion();
  while (race.cars[0]!.distance < metres) {
    const { distance, lateral } = race.cars[0]!;
    race.advance();
    const car = { ...pose(race, distance, lateral), acceleration: race.cars[0]!.acceleration };
    wheels.update(track, car);
    each(car, wheels, car.distance - distance);
  }
}

describe('koła', () => {
  it('prędkość obrotowa wynika z prędkości auta i promienia opony', () => {
    const last = [0, 0, 0, 0];
    drive('normal', 5000, (car, wheels) => {
      WHEELS.forEach((w, i) => {
        const turned = (wheels.angle[i]! - last[i]! + 2 * Math.PI) % (2 * Math.PI);
        last[i] = wheels.angle[i]!;
        if (i === wheels.locked || car.speed < 5) return;
        // koło wewnętrzne i zewnętrzne różnią się w zakręcie, dlatego porównanie dotyczy prostych odcinków
        if (Math.abs(sample(track, track.curvature, car.distance)) > 0.0005) return;
        const full = car.speed / w.radius / 60;
        const expected = full % (2 * Math.PI);
        const gap = Math.abs(turned - expected);
        // 2,5%: linia jazdy bywa odrobinę krótsza lub dłuższa niż środek toru
        expect(Math.min(gap, 2 * Math.PI - gap)).toBeLessThan(0.025 * full);
      });
    });
  });

  it('stojące auto ma nieruchome koła i ostry obraz opon', () => {
    const wheels = new WheelMotion();
    const car: WheelInput = {
      distance: 100,
      lateral: 0,
      speed: 0,
      slope: 0,
      locked: -1,
    };
    for (const distance of [100, 103, 104.5]) wheels.update(track, { ...car, distance, speed: 90 });
    expect(wheels.blur.every((b) => b > 1.5)).toBe(true);
    const stopped = [...wheels.angle];
    for (let i = 0; i < 60; i++) wheels.update(track, { ...car, distance: 104.5 });
    expect(wheels.angle).toEqual(stopped);
    expect(wheels.blur).toEqual([0, 0, 0, 0]);
  });

  it('przednie koła skręcają w stronę zakrętu, wewnętrzne mocniej', () => {
    const seen = { left: 0, right: 0 };
    drive('normal', 5700, (car, wheels) => {
      const k = sample(track, track.curvature, car.distance);
      if (Math.abs(k) < 0.01) return;
      const right = k > 0;
      seen[right ? 'right' : 'left']++;
      const [l, r] = wheels.steer as [number, number];
      if (Math.abs(car.slope) < 0.03) {
        expect(Math.sign(l)).toBe(right ? 1 : -1);
        expect(Math.abs(right ? r : l)).toBeGreaterThanOrEqual(Math.abs(right ? l : r));
      }
    });
    expect(Math.min(seen.left, seen.right)).toBeGreaterThan(20);
  });

  it('blokuje się tylko przednie koło podczas mocnego hamowania i wtedy przestaje się obracać', () => {
    const locks: Record<Tempo, number> = { save: 0, normal: 0, attack: 0 };
    for (const tempo of ['save', 'normal', 'attack'] as const) {
      let before = -1;
      let angle = 0;
      drive(tempo, 5793 * 6, (car, wheels) => {
        const i = wheels.locked;
        if (i >= 0) {
          expect(i).toBeLessThan(2);
          expect(car.acceleration).toBeLessThan(-10);
          expect(wheels.blur[i]).toBe(0);
          if (before === i) expect(wheels.angle[i]).toBe(angle);
          else locks[tempo]++;
          angle = wheels.angle[i]!;
        }
        before = i;
      });
    }
    console.log('blokady na 6 okrążeniach', locks);
    expect(locks.save).toBe(0);
    expect(locks.attack).toBeGreaterThan(locks.normal);
    expect(locks.attack).toBeGreaterThan(3);
  });

  it('koło stoi dokładnie wtedy, gdy zablokowała je symulacja', () => {
    const wheels = new WheelMotion();
    const car: WheelInput = { distance: 0, lateral: 0, speed: 40, slope: 0, locked: -1 };
    for (const [k, locked] of ([-1, 0, 0, 1, -1] as const).entries()) {
      wheels.update(track, { ...car, distance: k * 0.6, locked });
      expect(wheels.locked).toBe(locked);
      expect([0, 1, 2, 3].filter((i) => wheels.blur[i] === 0)).toEqual(locked < 0 ? [] : [locked]);
    }
  });

  it('rozmycie rośnie z prędkością', () => {
    const blur = [0, 10, 30, 60, 100, 150, 260].map(wheelBlur);
    expect(blur).toEqual([...blur].sort((a, b) => a - b));
  });
});
