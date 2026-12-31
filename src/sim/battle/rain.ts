/**
 * Jazda w ulewie: gdzie na prostej jest najmniej wody i skąd coś widać. Kierowca patrzy na te same kałuże, które leżą na
 * torze, i na mgłę zza aut, liczoną z ich położenia i prędkości. Nie wie nic o obrazie, kamerze ani jakości grafiki.
 */
import { BATTLE, DYNAMIC, WATER } from '../params.ts';
import { sample, type Lane, type Track } from '../track.ts';
import { puddleGrip, underWheels, wetAt } from '../water.ts';

/** O ile metrów w bok od swojego toru jedzie auto, żeby ominąć wodę, i od kiedy. */
export interface Dodge {
  readonly off: number;
  readonly since: number;
}
export const NO_DODGE: Dodge = { off: 0, since: -100 };

const SHIFTS: readonly number[] = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4];
const EVERY = 4;

/** Ile przyczepności zabierze woda na podanej drodze przy tej prędkości (0..1, średnio), gdy auto jedzie o off w bok od toru. */
export function waterOn(track: Track, lane: Lane, from: number, to: number, off: number, speed: number): number {
  let lost = 0;
  let n = 0;
  for (let s = from; s < to; s += EVERY, n++) {
    const at = sample(track, lane.lat, s) + off;
    lost += 1 - puddleGrip(underWheels(track, s, at), speed);
    // tor schnie nierówno, więc poza linią bywa wyraźnie mniej przyczepności także bez kałuż
    if (track.water) lost += DYNAMIC.damp * wetAt(track, s, at);
  }
  return n ? lost / n : 0;
}

/**
 * Najlepsze przesunięcie na najbliższych sekundach prostej. free: czy w tym miejscu nikogo nie ma i nikomu nie zajedzie
 * się drogi; mist: ile wody w powietrzu tam jest. Zostaje przy obecnym, dopóki inne nie jest wyraźnie lepsze.
 * Zwraca też, czy lepsze miejsce było, ale zajęte: wtedy zostaje spokojny przejazd przez wodę.
 */
export function dodge(
  track: Track,
  lane: Lane,
  distance: number,
  speed: number,
  now: Dodge,
  time: number,
  edge: number,
  free: (off: number) => boolean,
  mist: (off: number) => number,
): { readonly to: Dodge; readonly blocked: boolean } {
  const end = distance + speed * BATTLE.dodgeLook;
  const costOf = (off: number): number => {
    let near = 0;
    for (let s = distance; s < end; s += 3 * EVERY)
      if (Math.abs(sample(track, lane.lat, s) + off) > edge) return Infinity;
    near = waterOn(track, lane, distance + speed * 0.3, end, off, speed) / WATER.loss;
    return near * BATTLE.dodgeWater + mist(off) * BATTLE.dodgeMist + Math.abs(off) * BATTLE.dodgeAway;
  };
  const current = costOf(now.off);
  let best = now.off;
  let least = current;
  let wished = current;
  for (const off of SHIFTS) {
    if (off === now.off) continue;
    const cost = costOf(off);
    if (cost + BATTLE.dodgeBetter < wished) wished = cost;
    if (cost + BATTLE.dodgeBetter < least && free(off)) [best, least] = [off, cost];
  }
  // żadnego slalomu: po każdym przesunięciu przez chwilę jedzie prosto
  if (best !== now.off && time - now.since < BATTLE.dodgeHold) best = now.off;
  return { to: best === now.off ? now : { off: best, since: time }, blocked: wished < least };
}
