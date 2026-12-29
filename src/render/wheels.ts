/**
 * Ruch kół: obrót, skręt, blokowanie i rozmycie. Czyste obliczenia, bez grafiki.
 *
 * Kąt obrotu wynika z przejechanej drogi i promienia opony, więc prędkość obrotowa zawsze zgadza się
 * z prędkością auta, a koło staje dokładnie razem z nim. O zablokowaniu koła decyduje symulacja
 * (src/sim/locks.ts), a tutaj widać tylko jej decyzję, więc każdy gracz zobaczy to samo.
 */
import type { CarState } from '../sim/types.ts';
import { mod, sample, type Track } from '../sim/track.ts';

/**
 * Kolejność kół we wszystkich tablicach: przód lewy, przód prawy, tył lewy, tył prawy.
 * Wymiary zmierzone na modelu bolidu, x i z od środka auta w metrach.
 */
export const WHEELS = [
  { front: true, side: -1, radius: 0.354, x: 1.461, z: 0.775 },
  { front: true, side: 1, radius: 0.354, x: 1.461, z: 0.775 },
  { front: false, side: -1, radius: 0.354, x: -1.941, z: 0.736 },
  { front: false, side: 1, radius: 0.354, x: -1.941, z: 0.736 },
] as const;
const WHEELBASE = 3.403;
/** Skręt kół jest powiększony, żeby było go widać z wysoka. */
const STEER_GAIN = 2.6;
const MAX_STEER = 0.42;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface WheelInput {
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
  readonly slope: number;
  /** Koło zablokowane w symulacji: 0 lewe przednie, 1 prawe przednie, -1 żadne. */
  readonly locked: CarState['locked'];
}

/** Rozmycie obrotu: 0 ostre koło, 1 smugi, 2 jednolite. Zależy od prędkości kątowej (rad/s). */
export const wheelBlur = (omega: number): number => smooth(8, 45, omega) + 0.85 * smooth(80, 200, omega);

export class WheelMotion {
  /** Kąt obrotu każdego koła (rad), zawsze w zakresie 0..2π. */
  readonly angle = [0, 0, 0, 0];
  readonly blur = [0, 0, 0, 0];
  /** Skręt kół przednich, dodatni w prawo. */
  readonly steer = [0, 0];
  /** Zablokowane koło przednie albo -1. */
  locked: CarState['locked'] = -1;
  private last: number | null = null;

  update(track: Track, car: WheelInput): void {
    const curvature = sample(track, track.curvature, car.distance);
    const moved = this.last === null ? 0 : car.distance - this.last;
    this.last = car.distance;
    this.locked = car.locked;
    // ujemny ruch to początek nowego wyścigu, a nie jazda do tyłu
    // droga po torze jazdy jest dłuższa niż po środku toru, gdy auto przecina jezdnię w poprzek
    const travel = (moved > 0 ? moved : 0) * Math.sqrt(1 + car.slope * car.slope);
    WHEELS.forEach((w, i) => {
      // w zakręcie koło wewnętrzne przejeżdża krótszą drogę niż zewnętrzne
      const share = clamp(1 - curvature * (car.lateral + w.side * w.z), 0.5, 1.5);
      const locked = i === this.locked;
      if (!locked) this.angle[i] = mod(this.angle[i]! + (travel * share) / w.radius, 2 * Math.PI);
      this.blur[i] = locked ? 0 : wheelBlur((car.speed * share) / w.radius);
    });
    const drift = Math.atan(clamp(car.slope, -0.6, 0.6));
    for (const i of [0, 1]) {
      const z = WHEELS[i]!.side * WHEELS[i]!.z;
      // koło wewnętrzne skręca mocniej, bo jedzie po ciaśniejszym łuku
      const own = curvature / clamp(1 - curvature * z, 0.5, 1.5);
      this.steer[i] = clamp(Math.atan(WHEELBASE * own) * STEER_GAIN + drift * 1.2, -MAX_STEER, MAX_STEER);
    }
  }
}
