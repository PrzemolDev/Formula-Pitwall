/**
 * Filmowe ujęcia postoju: za autem na dojeździe, z boku od strony toru podczas pracy ekipy i znowu za autem przy powrocie
 * na tor. Gdy postój się wydłuża, kamera pokazuje powód: poprawiane koło, wymianę przodu albo ruch w alei. Czysta
 * matematyka z planu postoju. Null oznacza zwykły widok z góry.
 */
import type { PitPhase } from '../../sim/pit/state.ts';
import type { Stop } from '../../sim/pit/crew.ts';
import type { PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { WHEELS } from '../wheels.ts';

type Point = readonly [ahead: number, up: number, side: number];
export interface FilmShot {
  readonly name: 'approach' | 'change' | 'wheel' | 'nose' | 'hold' | 'exit';
  /** Oko i cel w metrach względem auta albo stanowiska: do przodu, w górę, w stronę garaży. */
  readonly eye: Point;
  readonly look: Point;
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
  /** Bieżący postój, krok wyścigu i czy gotowe auto czeka na przejazd innego. */
  readonly stop?: Stop | null;
  readonly step?: number;
  readonly waiting?: boolean;
}

/** Kamera wraca na górę po tylu sekundach od końca alei, zanim zacznie się hamowanie do pierwszego zakrętu. */
export const FILM_AFTER = 1;
/** Długą aleję ogląda się z góry, a film zaczyna się tyle metrów przed stanowiskiem. */
const APPROACH = 260;
/** Czekające auto: po tylu krokach od gotowości kamera pokazuje, co jedzie aleją. */
const PATIENCE = 24;

const BEHIND = { eye: [-9.5, 2.7, 0.5], look: [9, 0.4, 0], on: 'car', fov: 42 } as const;
/** Od strony toru widać całe auto, wszystkie koła i garaż z tablicą w tle, a kontroler nie zasłania. */
const CHANGE: FilmShot = { name: 'change', eye: [7.4, 3.4, -2.6], look: [0, 0.5, 0.4], on: 'stall', fov: 46 };
const NOSE: FilmShot = { name: 'nose', eye: [6.1, 2.3, -3.1], look: [2.3, 0.5, 0.5], on: 'stall', fov: 46 };
const HOLD: FilmShot = { name: 'hold', eye: [6.6, 2.7, 0.6], look: [-14, 0.4, -3.4], on: 'stall', fov: 46 };

/** Zbliżenie na koło z góry, ponad głowami mechaników. */
function wheelShot(wheel: number, garages: -1 | 1): FilmShot {
  const { x, z, side } = WHEELS[wheel]!;
  const s = side * garages;
  return { name: 'wheel', eye: [x + 1.7, 2.9, s * 2.5], look: [x, 0.4, s * z], on: 'stall', fov: 42 };
}

/** Co pokazać przy stojącym aucie: zwykle całość, a przy dłuższym postoju jego powód. */
function atStall(garages: -1 | 1, { stop, step = 0, waiting, sinceRelease }: FilmInput): FilmShot {
  if (!stop || sinceRelease !== null) return CHANGE;
  if (waiting && step >= stop.ready + PATIENCE) return HOLD;
  const again = stop.wheels.findIndex((w) => w.retry);
  if (again >= 0) {
    // reszta kół jest już gotowa, więc cięcie niczego nie odbiera
    const others = Math.max(...stop.wheels.filter((_, i) => i !== again).map((w) => w.done));
    const { gunOn, done } = stop.wheels[again]!;
    if (step >= Math.max(gunOn[1], others) && step < done) return wheelShot(again, garages);
  }
  if (stop.nose) {
    const wheels = Math.max(...stop.wheels.map((w) => w.done));
    if (step >= wheels + 6 && step < stop.nose.on[1]) return NOSE;
  }
  return CHANGE;
}

export function filmShot(lane: PitLane, input: FilmInput, stall: number): FilmShot | null {
  const { u, phase, sinceRelease, rival } = input;
  if (phase !== 'out') {
    if (u < Math.max(lane.enter + 12, stall - APPROACH)) return null;
    // zdążyć z cięciem, zanim auto stanie
    if (phase !== 'stop' && stall - u > PIT.turnIn - 5) return { name: 'approach', ...BEHIND };
    return atStall(lane.garages, input);
  }
  if (sinceRelease !== null && sinceRelease < 1.1) return CHANGE;
  // przy powrocie na tor kadr obejmuje rywala: gdy jedzie za autem, kamera stoi przed nim i patrzy wstecz
  if (u > lane.limitTo && rival !== null && rival < -4 && rival > -45)
    return { name: 'exit', eye: [13, 3.6, 1.5], look: [-10, 0.3, -2], on: 'car', fov: 40 };
  if (u > lane.limitTo) return { name: 'exit', ...BEHIND, eye: [-12, 3.8, 1] };
  return { name: 'exit', ...BEHIND };
}
