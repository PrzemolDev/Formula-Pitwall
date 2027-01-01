/**
 * Safety Car na torze: ruch samego auta. Kiedy wyjeżdża i kiedy zjeżdża, decyduje control.ts, a aleję prowadzi PitSystem.
 * Kierowcy widzą go na obrazie toru tak jak inne auta, tylko ze znakiem official.
 */
import { clamp, limits, press } from './motion.ts';
import { CAR, DT, NEUTRAL, SAFETY_CAR, WET } from './params.ts';
import { lapClock, speedAt } from './pit/clock.ts';
import type { PitState } from './pit/state.ts';
import type { Traffic } from './pit/system.ts';
import { profileSpeed, roadTempo, speedProfile, withGrip } from './profile.ts';
import { around, SAFETY_CAR_ID, type Seen, type Trace } from './seen.ts';
import { halfAt, sample, type Track } from './track.ts';
import { canBeWet } from './water.ts';

/** Zwykły obiekt, więc przechodzi przez sieć i zapis tak samo jak auta kierowców. */
export interface SafetyCarState {
  readonly driverId: typeof SAFETY_CAR_ID;
  readonly distance: number;
  readonly lateral: number;
  readonly lateralSpeed: number;
  readonly speed: number;
  readonly acceleration: number;
  readonly lane: 0;
  readonly trouble: null;
  /** Położenie w alei albo null, gdy jedzie torem. Faza stop oznacza postój na swoim miejscu. */
  readonly pit: PitState | null;
  /** Zielone światło: auta między Safety Carem a liderem mają go minąć. */
  readonly waving: boolean;
  readonly trail: readonly Trace[];
}

/** Przeszkoda na torze, którą Safety Car omija: rozbite albo wolno jadące auto. */
export interface Obstacle {
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
}

export interface Drive {
  /** Udział wzorcowej prędkości. */
  readonly pace: number;
  readonly waving: boolean;
  /** Zjazd do alei: strona, po której ona leży, albo 0. */
  readonly pit: -1 | 0 | 1;
  /** Strona, na którą zjeżdża, gdy przepuszcza inne auta. */
  readonly side: -1 | 1;
}

/** Wzorcowa prędkość w tym miejscu toru: samotne auto w tempie Oszczędzaj na nowych oponach. */
export const reference = (track: Track, distance: number): number =>
  speedAt(track, lapClock(track, roadTempo(track, 'save')), distance);

/** Prędkość, z którą jadą wszyscy podczas neutralizacji. */
export const neutralSpeed = (track: Track, distance: number, pace: number): number =>
  Math.min(reference(track, distance) * pace, NEUTRAL.top);

/**
 * Miejsce w poprzek toru, z którego mija się jak najwięcej kolejnych przeszkód (podanych od najbliższej). Z kilku takich
 * miejsc wybiera to, do którego jest najbliżej, więc nie zmienia zdania w trakcie omijania.
 */
export function clearPath(plain: number, lateral: number, obstacles: readonly number[], reach: number): number {
  const room = CAR.width + 0.8;
  let found = plain;
  for (let n = 1; n <= obstacles.length; n++) {
    const now = obstacles.slice(0, n);
    const spots = [plain, ...now.flatMap((o) => [o - room, o + room])].filter(
      (at) => Math.abs(at) <= reach && now.every((o) => Math.abs(at - o) >= room - 1e-6),
    );
    if (!spots.length) {
      // przy pierwszej przeszkodzie zostaje strona, po której jest więcej toru
      if (n === 1) return clamp(now[0]! + (now[0]! > 0 ? -room : room), -reach, reach);
      break;
    }
    if (!spots.includes(plain))
      found = spots.reduce((best, at) => (Math.abs(at - lateral) < Math.abs(best - lateral) ? at : best));
    else found = plain;
  }
  return found;
}

const RAIN_PARAMS = withGrip(SAFETY_CAR.params, 1, WET.hold);

/** Jeden krok jazdy po torze. */
export function escortMove(
  track: Track,
  me: SafetyCarState,
  drive: Drive,
  obstacles: readonly Obstacle[],
): Pick<SafetyCarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration'> {
  const { top, sideways, sidePush, sideMost, edge } = SAFETY_CAR;
  // przy zmiennej pogodzie jedzie tak, jakby wszędzie mogła stać woda
  const params = canBeWet(track) ? RAIN_PARAMS : SAFETY_CAR.params;
  const line = track.lanes[0];
  const { distance: s, speed: v, lateral } = me;
  const profile = speedProfile(track, params);
  const allowed = (at: number): number =>
    Math.min(profileSpeed(track, profile, at), top, reference(track, at) * drive.pace);
  const ahead = s + v * 0.25;
  const v1 = allowed(ahead);
  const v2 = allowed(ahead + track.ds);
  const slope = (v2 * v2 - v1 * v1) / (2 * track.ds);
  let wanted = (v1 - v) * 3 + (slope < 0 ? slope : 0);

  // w bok: linia wyścigowa, strona alei albo miejsce z dala od przeszkody
  const here = sample(track, line.lat, s);
  const reach = halfAt(track, s) - edge;
  const then = s + v * 0.7;
  let target = drive.pit !== 0 ? drive.pit * reach : drive.waving ? drive.side * reach : sample(track, line.lat, then);
  const plain = target;
  const near = obstacles
    .map((o) => ({ o, gap: around(s, o.distance, track.length) }))
    .filter(({ gap }) => gap >= -CAR.length && gap <= 20 + v * 1.5)
    .sort((a, b) => a.gap - b.gap);
  target = clearPath(
    plain,
    lateral,
    near.map(({ o }) => o.lateral),
    reach,
  );
  for (const { o, gap } of near) {
    const free = gap - CAR.length - 2;
    if (Math.abs(o.lateral - lateral) < CAR.width + 0.3 && gap > 0 && o.speed < v)
      wanted = Math.min(wanted, -((v - o.speed) * (v - o.speed)) / (2 * Math.max(free, 0.5)));
  }
  // obok przeszkody Safety Car nie idzie za linią wyścigową, bo mogłaby go na nią ściągnąć
  const dodging = target !== plain;
  target = clamp(target, -reach, reach);
  const drift = drive.pit === 0 && !drive.waving && !dodging ? sample(track, line.slope, s) * v : 0;
  const error = target - lateral;
  const rate = clamp(error * 1.4, -sideways, sideways) + clamp(drift, -4, 4) * 0.5;
  // z krótkiego wyjazdu z alei wpada na tor szybko w poprzek: skręca wtedy mocniej, żeby nie przelecieć za swoje miejsce
  const rush = Math.abs(me.lateralSpeed) > sideways && me.lateralSpeed * error > 0;
  const push = rush ? clamp(me.lateralSpeed ** 2 / (2 * Math.max(Math.abs(error), 0.3)), sidePush, sideMost) : sidePush;
  const lateralSpeed = v < 0.5 ? 0 : me.lateralSpeed + clamp(rate - me.lateralSpeed, -push * DT, push * DT);

  const bend = sample(track, line.curvature, s);
  const next = press(wanted, v, me.acceleration, limits(v, bend, params));
  const scale = clamp(sample(track, line.scale, s) - sample(track, track.curvature, s) * (lateral - here), 0.6, 1.5);
  return {
    distance: s + (((v + next.speed) / 2) * DT) / scale,
    lateral: lateral + lateralSpeed * DT,
    lateralSpeed,
    ...next,
  };
}

/** Safety Car na obrazie toru. */
export const seenSafetyCar = (sc: SafetyCarState, side: -1 | 1): Seen => ({
  driverId: sc.driverId,
  distance: sc.distance,
  lateral: sc.lateral,
  lateralSpeed: sc.lateralSpeed,
  speed: sc.speed,
  acceleration: sc.acceleration,
  tempo: 'save',
  shown: 'save',
  pace: 1,
  grip: 1,
  lane: 0,
  mode: 'free',
  rivalId: null,
  finished: false,
  loose: sc.waving ? side : 0,
  drs: false,
  lock: 0,
  scrub: 0,
  slip: 0,
  givingBack: false,
  official: true,
  trail: sc.trail,
});

export const asTraffic = (sc: SafetyCarState): Traffic => sc;
