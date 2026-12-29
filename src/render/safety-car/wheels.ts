/**
 * Ruch kół Safety Cara: te same zasady co w bolidach (src/render/wheels.ts), ale z wymiarami tego auta.
 * Czyste obliczenia, bez grafiki. Kąt obrotu wynika z przejechanej drogi, więc koła stają dokładnie razem z autem.
 */
import { mod, sample, type Track } from '../../sim/track.ts';
import { wheelBlur, type WheelInput } from '../wheels.ts';

export const RADIUS = 0.355;
export const WHEELBASE = 2.7;
/** Kolejność jak w bolidach: przód lewy, przód prawy, tył lewy, tył prawy. x i z od środka auta w metrach. */
export const SAFETY_CAR_WHEELS = [
  { side: -1, x: 1.35, z: 0.825 },
  { side: 1, x: 1.35, z: 0.825 },
  { side: -1, x: -1.35, z: 0.838 },
  { side: 1, x: -1.35, z: 0.838 },
] as const;
/** Skręt powiększony, żeby było go widać z wysoka, ale tak, żeby opona nie wychodziła mocno poza błotnik. */
const STEER_GAIN = 2.2;
export const MAX_STEER = 0.34;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export class SafetyCarWheels {
  /** Kąt obrotu każdego koła (rad), zawsze w zakresie 0..2π. */
  readonly angle = [0, 0, 0, 0];
  readonly blur = [0, 0, 0, 0];
  /** Skręt kół przednich, dodatni w prawo. */
  readonly steer = [0, 0];
  private last: number | null = null;

  update(track: Track, car: Pick<WheelInput, 'distance' | 'lateral' | 'speed' | 'slope'>): void {
    const moved = this.last === null ? 0 : car.distance - this.last;
    this.last = car.distance;
    this.roll(moved, car.speed, sample(track, track.curvature, car.distance), car.lateral, car.slope);
  }

  /** To samo bez toru, na przykład w alei serwisowej albo na stronie podglądu. moved: przejechana droga (m). */
  roll(moved: number, speed: number, curvature: number, lateral = 0, slope = 0): void {
    // ujemny ruch to początek nowego wyścigu, a nie jazda do tyłu
    const travel = Math.max(0, moved) * Math.sqrt(1 + slope * slope);
    const drift = Math.atan(clamp(slope, -0.6, 0.6));
    SAFETY_CAR_WHEELS.forEach((w, i) => {
      const z = w.side * w.z;
      // w zakręcie koło wewnętrzne przejeżdża krótszą drogę niż zewnętrzne
      const share = clamp(1 - curvature * (lateral + z), 0.5, 1.5);
      this.angle[i] = mod(this.angle[i]! + (travel * share) / RADIUS, 2 * Math.PI);
      this.blur[i] = wheelBlur((speed * share) / RADIUS);
      if (i > 1) return;
      const own = curvature / clamp(1 - curvature * z, 0.5, 1.5);
      this.steer[i] = clamp(Math.atan(WHEELBASE * own) * STEER_GAIN + drift * 1.2, -MAX_STEER, MAX_STEER);
    });
  }
}
