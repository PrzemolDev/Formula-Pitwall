/**
 * Trzy filmowe ujęcia postoju: za autem na dojeździe, z boku przed garażem podczas zmiany kół i znowu za autem przy
 * powrocie na tor. Czysta matematyka. Null oznacza zwykły widok z góry.
 */
import type { PitPhase } from '../../sim/pit/state.ts';
import type { PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';

export interface FilmShot {
  readonly name: 'approach' | 'change' | 'exit';
  /** Oko i cel w metrach względem auta albo stanowiska: do przodu, w górę, w stronę garaży. */
  readonly eye: readonly [ahead: number, up: number, side: number];
  readonly look: readonly [ahead: number, up: number, side: number];
  /** Względem czego: jadącego auta albo stojącego stanowiska. */
  readonly on: 'car' | 'stall';
  /** Pionowy kąt widzenia (stopnie). */
  readonly fov: number;
}

export interface FilmInput {
  readonly u: number;
  readonly phase: PitPhase;
  /** Sekundy od zielonego światła albo null przed nim. */
  readonly sinceRelease: number | null;
  /** Rywal najbliżej auta po wyjeździe: o ile metrów z przodu (ujemnie: z tyłu). */
  readonly rival: number | null;
}

/** Kamera wraca na górę po tylu sekundach od końca alei, zanim zacznie się hamowanie do pierwszego zakrętu. */
export const FILM_AFTER = 1;

const BEHIND = { eye: [-9.5, 2.7, 0.5], look: [9, 0.4, 0], on: 'car', fov: 42 } as const;

export function filmShot(lane: PitLane, { u, phase, sinceRelease, rival }: FilmInput, stall: number): FilmShot | null {
  if (phase !== 'out') {
    if (u < lane.enter + 12) return null;
    // zdążyć z cięciem, zanim auto stanie
    if (phase !== 'stop' && stall - u > PIT.turnIn - 5) return { name: 'approach', ...BEHIND };
    return CHANGE;
  }
  if (sinceRelease !== null && sinceRelease < 1.1) return CHANGE;
  // przy powrocie na tor kadr obejmuje rywala: gdy jedzie za autem, kamera stoi przed nim i patrzy wstecz
  if (u > lane.limitTo && rival !== null && rival < -4 && rival > -45)
    return { name: 'exit', eye: [13, 3.6, 1.5], look: [-10, 0.3, -2], on: 'car', fov: 40 };
  if (u > lane.limitTo) return { name: 'exit', ...BEHIND, eye: [-12, 3.8, 1] };
  return { name: 'exit', ...BEHIND };
}
const CHANGE: FilmShot = { name: 'change', eye: [7.6, 3.1, 3.5], look: [0.2, 0.55, -0.2], on: 'stall', fov: 46 };
