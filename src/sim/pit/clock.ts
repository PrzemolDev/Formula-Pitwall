/** Przejazd samotnego auta: prędkość i czas w każdym miejscu toru. Wzorzec do liczenia straty w alei i odliczania. */
import { limits } from '../motion.ts';
import { downforce } from '../damage.ts';
import { CORNER, type TempoParams } from '../params.ts';
import { speedProfile } from '../profile.ts';
import { mod, type Track } from '../track.ts';

export interface LapClock {
  /** Czas od linii startu do próbki i; ostatnia wartość to czas okrążenia. */
  readonly time: Float64Array;
  readonly speed: Float64Array;
}

const cache = new WeakMap<Track, Map<string, LapClock>>();

/** fast: o jaką część wolniej auto jedzie w najszybszych łukach, gdy ma uszkodzoną podłogę. */
export function lapClock(track: Track, params: TempoParams, fast = 0): LapClock {
  let known = cache.get(track);
  if (!known) cache.set(track, (known = new Map()));
  const key = `${params.lateral}|${params.brake}|${params.traction}|${params.power}|${fast}`;
  const found = known.get(key);
  if (found) return found;
  const { n, ds } = track;
  const lane = track.lanes[0];
  const top = fast === 0 ? speedProfile(track, params, lane).speed : slower(track, params, fast);
  const speed = new Float64Array(n).fill(20);
  const time = new Float64Array(n + 1);
  // pierwsze okrążenie rozpędza auto, drugie mierzy
  for (let j = 0; j < 2 * n; j++) {
    const i = j % n;
    const b = (i + 1) % n;
    const v = speed[i]!;
    const road = ds * lane.scale[i]!;
    const { accel } = limits(v, lane.curvature[i]!, params);
    const next = Math.min(top[b]!, Math.sqrt(Math.max(1, v * v + 2 * accel * road)));
    speed[b] = next;
    time[i + 1] = time[i]! + (2 * road) / (v + next);
  }
  const clock = { time, speed };
  known.set(key, clock);
  return clock;
}

/** Prędkości graniczne z mniejszym dociskiem: wolniej w szybkich łukach i wcześniejsze hamowanie przed nimi. */
function slower(track: Track, params: TempoParams, fast: number): Float64Array {
  const { n, ds } = track;
  const lane = track.lanes[0];
  const top = Float64Array.from(speedProfile(track, params, lane).speed, (v, i) =>
    lane.curvature[i]! > CORNER ? v * (1 - fast * downforce(v)) : v,
  );
  for (let j = 2 * n - 1; j >= 0; j--) {
    const i = j % n;
    const next = top[(i + 1) % n]!;
    const { brake } = limits(next, lane.curvature[i]!, params, 0, params.brake);
    top[i] = Math.min(top[i]!, Math.sqrt(next * next + 2 * brake * ds * lane.scale[i]!));
  }
  return top;
}

const at = (track: Track, A: Float64Array, s: number): number => {
  const f = s / track.ds;
  const i = Math.min(Math.floor(f), track.n - 1);
  return A[i]! + ((A[i + 1] ?? A[0]!) - A[i]!) * (f - i);
};

/** Ile sekund zajmuje droga od from do to, liczona jak droga auta w wyścigu: także przez linię i kilka okrążeń. */
export function secondsBetween(track: Track, clock: LapClock, from: number, to: number): number {
  const lap = clock.time[track.n]!;
  const whole = (d: number): number => {
    const s = mod(d, track.length);
    return Math.round((d - s) / track.length) * lap + at(track, clock.time, s);
  };
  return whole(to) - whole(from);
}

export const speedAt = (track: Track, clock: LapClock, distance: number): number =>
  at(track, clock.speed, mod(distance, track.length));
