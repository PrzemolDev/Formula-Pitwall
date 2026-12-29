/**
 * Chwilowa słabość rywala, którą widać z zewnątrz: dymiące koło, uślizg, szeroki wyjazd, wolne wyjście z zakrętu albo
 * uszkodzenie. Kto zwalnia za kimś innym, niczego nie przeoczył, więc to się nie liczy.
 */
import type { ZoneAhead } from '../corners.ts';
import { lessDrag, limits } from '../motion.ts';
import { CAR, TEMPO } from '../params.ts';
import { profileSpeed, withGrip, gripProfile } from '../profile.ts';
import type { Seen } from '../seen.ts';
import { sample, type Track } from '../track.ts';

export type Weakness = 'blokada' | 'uślizg' | 'szeroko' | 'wolno' | 'uszkodzenie';

/** Od takiej siły (0..1) blokadę koła i uślizg widać z auta z tyłu. */
const SMOKE = 0.35;
/** Tyle metrów od linii wyścigowej w stronę zewnętrzną to już szeroki wyjazd. */
const WIDE = 2.2;
/** Auto, które na otwartej prostej przyspiesza słabiej niż w takiej części, wyszło z zakrętu źle. */
const LAZY = 0.5;
/** Rywal, który ma kogoś przed sobą bliżej niż tyle sekund, dostosowuje się do niego. */
const QUEUE = 0.8;

/**
 * free: nikt nie jedzie tuż przed rywalem ani obok niego.
 * z: strefa widziana z miejsca, w którym jest rywal.
 */
export function weaknessOf(track: Track, car: Seen, z: ZoneAhead, free: boolean): Weakness | null {
  if (car.finished || car.loose !== 0 || car.givingBack || car.official) return null;
  if (car.lock > SMOKE) return 'blokada';
  if (car.slip > SMOKE) return 'uślizg';
  const line = sample(track, track.lineLat, car.distance);
  const out = (line - car.lateral) * z.zone.inside;
  if (free && z.toTurnIn <= 0 && out > WIDE && car.lateralSpeed * z.zone.inside < 0) return 'szeroko';
  // obraz z zewnątrz zna tempo „Oszczędzaj” tylko wtedy, gdy uszkodzenie widać gołym okiem
  if (car.tempo === 'save') return 'uszkodzenie';
  if (!free || z.toBrake < car.speed * 1.2 || car.speed < 25) return null;
  const params = withGrip(TEMPO.normal, car.pace, car.grip);
  const lane = track.lanes[0];
  const top = profileSpeed(track, gripProfile(track, TEMPO.normal, car.pace, car.grip, lane), car.distance);
  if (car.speed > top * 0.96) return null;
  const { accel } = limits(car.speed, sample(track, lane.curvature, car.distance), params, lessDrag(0, 0));
  // jedna chwila bez gazu to za mało: tak samo wolno musiał przyspieszać przez całą chwilę, którą kierowca pamięta
  const lazy = (a: number): boolean => a < accel * LAZY;
  return accel > 1.5 && lazy(car.acceleration) && car.trail.length > 1 && car.trail.every((t) => lazy(t.acceleration))
    ? 'wolno'
    : null;
}

/** Czy odstęp do auta przed rywalem każe mu się do niego dostosować. */
export const queued = (gap: number, speed: number): boolean => gap > 0 && gap < CAR.length + speed * QUEUE;
