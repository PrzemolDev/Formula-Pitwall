/** Krótka prezentacja przed startem: cały tor, a potem przejazd wzdłuż pól startowych. Czysta matematyka. */
import { mod } from '../../sim/track.ts';
import type { CameraState } from '../camera.ts';

/** Długości obu części (s). live: rewanż przez sieć, w którym czas wyścigu już płynie, więc zostaje sam krótki przejazd. */
export const INTRO = { track: 3.6, grid: 4.4, live: 2.4 };
export interface IntroStage {
  readonly stage: 'track' | 'grid';
  /** Postęp tej części, 0..1. */
  readonly k: number;
}
/** Co pokazać po tylu sekundach albo null, gdy prezentacja się skończyła. */
export function introAt(t: number, live: boolean): IntroStage | null {
  if (live) return t < INTRO.live ? { stage: 'grid', k: t / INTRO.live } : null;
  if (t < INTRO.track) return { stage: 'track', k: t / INTRO.track };
  const k = (t - INTRO.track) / INTRO.grid;
  return k < 1 ? { stage: 'grid', k } : null;
}

const soft = (k: number): number => k * k * (3 - 2 * k);

/** Śmigłowiec powoli zbliża się do toru. */
export const trackShot = (whole: CameraState, k: number): CameraState => ({
  ...whole,
  dist: whole.dist * (1.06 - 0.16 * k),
  tilt: whole.tilt + 0.12 * k,
  head: whole.head + 0.05 * (k - 0.5),
});

export interface GridShot {
  /** Oko i cel: metry toru, metry w bok i wysokość. */
  readonly eye: readonly [s: number, lateral: number, up: number];
  readonly look: readonly [s: number, lateral: number, up: number];
  readonly fov: number;
  /** Numer auta w kolejności startowej, które jest teraz w środku kadru. */
  readonly car: number;
}
/** cars: metry toru aut od pierwszego pola. Kamera jedzie skrajem jezdni, więc nie ma na drodze ani aut, ani band. */
export function gridShot(cars: readonly number[], halfWidth: number, length: number, k: number): GridShot {
  // tyle metrów za pierwszym autem stoi każde następne, także gdy pola leżą po obu stronach linii startu
  const back = cars.map((s) => mod(cars[0]! - s, length));
  const last = Math.max(...back);
  const at = -9 + (last + 9) * soft(k);
  const s = cars[0]! - at;
  const near = back.reduce((a, b, i) => (Math.abs(b - at - 7) < Math.abs(back[a]! - at - 7) ? i : a), 0);
  return { eye: [s, halfWidth - 0.7, 1.9], look: [s - 8.5, 0.4, 0.55], fov: 40, car: near };
}
