/**
 * Jazda gęsiego z wersji 0.1.1: wszyscy jadą linią wyścigową, a auto z tyłu trzyma się za poprzednim.
 * Gra jej już nie używa. Została jako wzorzec: wynik musi być co do bitu taki jak w 0.1.1, więc porównanie
 * z nią pokazuje, że podział kroku na części niczego nie zmienił, i pozwala uczciwie mierzyć skutki walki.
 */
import { clamp, limits, press } from './motion.ts';
import { CAR, DT, FOLLOW, GRID, type TempoParams } from './params.ts';
import { profileSpeed, type SpeedProfile } from './profile.ts';
import type { Seen, Trace } from './seen.ts';
import { mod, sample, type Track } from './track.ts';

export interface Move {
  readonly distance: number;
  readonly lateral: number;
  readonly lateralSpeed: number;
  readonly speed: number;
  readonly acceleration: number;
  readonly held: boolean;
  readonly heldAt: number;
  /** Skręt drogi auta (1/m, bez znaku) i zawirowania za rywalem (0..1): od nich zależy praca opon. */
  readonly bend?: number;
  readonly dirty?: number;
  /** Moc wzięta z baterii i oddana jej przy hamowaniu (W/kg). */
  readonly spent?: number;
  readonly gained?: number;
}

export interface QueueCar {
  readonly params: TempoParams;
  readonly profile: SpeedProfile;
  readonly startDistance: number;
  readonly startLateral: number;
  readonly heldAt: number;
}

/** Jazda gęsiego widzi u innych tylko ruch wzdłuż toru. */
type InLine = Pick<Seen, 'distance' | 'speed' | 'acceleration' | 'trail'>;

export function queueMove(
  track: Track,
  seen: readonly InLine[],
  i: number,
  car: QueueCar,
  now: { time: number; endTime: number; parking: number | null },
): Move {
  const { params, profile, startDistance, startLateral } = car;
  const { speed: v, distance: s, acceleration } = seen[i]!;
  const limit = limits(v, sample(track, track.lineCurvature, s), params);
  let heldAt = car.heldAt;

  // 1. profil toru: kierowca patrzy trochę przed siebie i zna nachylenie profilu
  const ahead = s + v * CAR.lookAhead;
  const v1 = profileSpeed(track, profile, ahead);
  const v2 = profileSpeed(track, profile, ahead + track.ds);
  const slope = (v2 * v2 - v1 * v1) / (2 * track.ds);
  let wanted = (v1 - v) * 8 + (slope < 0 ? slope : 0);
  if (wanted > limit.accel) wanted = limit.accel;
  if (now.parking !== null && wanted > -now.parking) wanted = -now.parking;

  // 2. auto z przodu: nie wolno znaleźć się przed miejscem, w którym rywal był chwilę temu
  const front = leader(track, seen, i);
  if (front) {
    const free = front.gap - FOLLOW.minDistance;
    const closing = free > 0 ? Math.sqrt(2 * FOLLOW.closing * free) : free * 4;
    const reach = free * 2.5;
    const follow = front.acceleration + (front.speed + (closing < reach ? closing : reach) - v) * FOLLOW.gain;
    if (follow < wanted) {
      if (v > 5 && free < FOLLOW.heldMargin + v * FOLLOW.heldTime) heldAt = now.endTime;
      wanted = follow;
    }
  }
  const held =
    !!front && front.gap - FOLLOW.minDistance < 2 + v * FOLLOW.heldRelease && now.endTime - heldAt < FOLLOW.heldHold;
  // 3. pedały
  const next = press(now.time < CAR.reaction ? 0 : wanted, v, acceleration, limit);
  const moved = ((v + next.speed) / 2) * DT;
  const distance = s + moved / sample(track, track.lineScale, s);
  const merge = clamp((distance - startDistance) / GRID.mergeDistance, 0, 1);
  const m = merge * merge * (3 - 2 * merge);
  const lateral = startLateral + (sample(track, track.lineLat, distance) - startLateral) * m;
  return { ...next, distance, lateral, lateralSpeed: 0, held, heldAt };
}

/** Najbliższe auto z przodu, takie, jakie było FOLLOW.headway sekund temu. */
function leader(track: Track, seen: readonly InLine[], i: number): (Trace & { gap: number }) | null {
  const own = seen[i]!.distance;
  let best: (Trace & { gap: number }) | null = null;
  let nearest = 400;
  seen.forEach(({ trail }, j) => {
    if (j === i) return;
    const now = mod(trail[0]!.distance - own, track.length);
    if (now >= nearest) return;
    nearest = now;
    const past = trail[trail.length - 1]!;
    best = { ...past, gap: now - (trail[0]!.distance - past.distance) };
  });
  return best;
}
