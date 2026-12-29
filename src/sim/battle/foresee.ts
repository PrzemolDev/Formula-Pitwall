/**
 * Krótka prognoza pojedynku: kierowca wyobraża sobie, jak auta dojadą do zakrętu swoimi torami jazdy.
 * Używa tych samych osiągów co właściwa symulacja, tylko rzadszego kroku. Rywal może w tym czasie zmienić
 * tempo albo się obronić, więc prognoza bywa błędna i stąd biorą się nieudane ataki.
 */
import { lessDrag, limits } from '../motion.ts';
import { BATTLE, CAR, type TempoParams } from '../params.ts';
import { profileSpeed, type SpeedProfile } from '../profile.ts';
import { sample, type Lane, type LaneId, type Track } from '../track.ts';
import { arcsOf } from './arcs.ts';

export interface Runner {
  readonly distance: number;
  readonly speed: number;
  readonly params: TempoParams;
  readonly profile: SpeedProfile;
  readonly lane: Lane;
  /** Cień, w którym auto jest teraz. Znika, gdy auto wychodzi zza rywala. */
  readonly tow?: number;
  /** O ile mniejszy opór daje otwarte skrzydło; działa do początku hamowania. */
  readonly drs?: number;
}

/** Część prędkości, która zostaje na zewnątrz rywala: długi łuk ma miejsce dla niego już w swoim kształcie, więc traci mniej. */
export const outsideGrip = (lane: LaneId): number =>
  lane === 8 || lane === -8 ? BATTLE.outsideLong : BATTLE.outsideGrip;

const STEP = 0.1;
const LONGEST = 120;
/** Tyle kroków prognozy działa jeszcze cień podczas wychodzenia zza rywala. */
const TOW_STEPS = 6;

/**
 * O ile metrów pierwsze auto będzie przed drugim na skręcie w zakręt i na jego szczycie.
 * side: po której stronie rywala jedzie pierwsze auto, 0 oznacza jazdę za nim. leader: auto przed rywalem, za którym oba muszą się zmieścić.
 */
export function foresee(
  track: Track,
  me: Runner,
  rival: Runner,
  toTurnIn: number,
  toApex: number,
  side: -1 | 0 | 1,
  leader: Runner | null = null,
  /** Auto z przodu zajmuje stronę, po której jedzie pierwsze auto, więc trzeba za nim hamować jak za każdym innym. */
  sameSide = false,
): { turnIn: number; apex: number } {
  const arcs = arcsOf(track);
  // rywal jest po przeciwnej stronie, więc każdemu szkodzi inny łuk
  const [mine, his] = side > 0 ? [arcs.left, arcs.right] : [arcs.right, arcs.left];
  let a = 0;
  let b = rival.distance - me.distance;
  let c = leader ? leader.distance - me.distance : Infinity;
  let va = me.speed;
  let vb = rival.speed;
  let vc = leader?.speed ?? 0;
  let turnIn: number | null = toTurnIn <= 0 ? -b : null;
  for (let k = 0; k < LONGEST; k++) {
    const front = a > b ? a : b;
    if (turnIn === null && front >= toTurnIn) turnIn = a - b;
    if (front >= toApex) break;
    const abreast = side !== 0 && Math.abs(a - b) < CAR.length + BATTLE.besideMargin;
    va = drive(track, me, me.distance + a, va, k < TOW_STEPS ? (me.tow ?? 0) : 0, abreast ? mine : null);
    vb = drive(track, rival, me.distance + b, vb, 0, abreast ? his : null);
    a += (va * STEP) / sample(track, me.lane.scale, me.distance + a);
    b += (vb * STEP) / sample(track, rival.lane.scale, me.distance + b);
    if (!leader) continue;
    vc = drive(track, leader, me.distance + c, vc, 0, null);
    c += (vc * STEP) / sample(track, leader.lane.scale, me.distance + c);
    // za wolniejszym autem nie da się jechać szybciej niż ono, a żadne z dwóch walczących go nie przeskoczy
    const hisPlace = c - BATTLE.minDistance - vb * BATTLE.headway.normal;
    if (b > hisPlace) [b, vb] = [hisPlace, Math.min(vb, vc)];
    const myPlace = c - BATTLE.minDistance - (sameSide ? va * BATTLE.headway.normal : 0);
    if (a > myPlace) [a, va] = [myPlace, Math.min(va, vc)];
  }
  return { turnIn: turnIn ?? a - b, apex: a - b };
}

/** Ile sekund samotne auto jedzie od from do to (m przed nim), zaczynając z prędkością ze swojego profilu. */
export function timeThrough(
  track: Track,
  r: Omit<Runner, 'speed'>,
  from: number,
  to: number,
  /** Od tego miejsca auto jedzie innym torem, na przykład broniący się wraca za szczytem na linię wyścigową. */
  then?: { readonly at: number; readonly lane: Lane; readonly profile: SpeedProfile },
): number {
  let s = r.distance + from;
  const end = r.distance + to;
  let v = profileSpeed(track, r.profile, s);
  let time = 0;
  for (let k = 0; k < 2 * LONGEST && s < end; k++) {
    const now = then && s >= r.distance + then.at ? { ...r, lane: then.lane, profile: then.profile } : r;
    v = drive(track, { ...now, speed: v }, s, v, 0, null);
    s += (v * STEP) / sample(track, now.lane.scale, s);
    time += STEP;
  }
  return time - Math.max(0, s - end) / Math.max(v, 1);
}

function drive(track: Track, r: Runner, s: number, v: number, tow: number, outside: Float64Array | null): number {
  const { accel } = limits(v, sample(track, r.lane.curvature, s), r.params, lessDrag(tow, r.drs ?? 0));
  const faster = v + (accel > 0 ? accel : 0) * STEP;
  let allowed = profileSpeed(track, r.profile, s + v * STEP);
  if (outside) allowed *= 1 - (1 - outsideGrip(r.lane.id)) * sample(track, outside, s + v * STEP);
  return faster < allowed ? faster : allowed;
}
