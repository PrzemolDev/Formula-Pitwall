/**
 * Dłuższa prognoza walki: kierowca przejeżdża w głowie dwa najbliższe zakręty razem z autami, które widzi. Każde auto ma
 * plan torów jazdy na kolejne odcinki. Auta nie przenikają się: kto jest z tyłu na tym samym śladzie, nie pojedzie
 * szybciej niż ten z przodu, a kto jedzie obok na zewnątrz łuku, ma mniej przyczepności. Liczy tymi samymi osiągami co
 * wyścig, tylko rzadszym krokiem, i niczego nie zmienia.
 */
import { BATTLE, CAR, type TempoParams } from '../params.ts';
import { lessDrag, limits } from '../motion.ts';
import { gripProfile, profileSpeed, type SpeedProfile } from '../profile.ts';
import { sample, type Lane, type LaneId, type Track } from '../track.ts';
import { arcsOf } from './arcs.ts';
import { outsideGrip } from './foresee.ts';

/** Tor jazdy obowiązujący do podanego miejsca (m od auta, które liczy prognozę). */
export interface Leg {
  readonly until: number;
  readonly lane: LaneId;
}

export interface Actor {
  /** Metry od auta, które liczy prognozę. */
  readonly at: number;
  readonly speed: number;
  readonly lateral: number;
  readonly tempo: TempoParams;
  readonly pace: number;
  readonly grip: number;
  readonly legs: readonly Leg[];
  readonly drs: boolean;
  /** O tyle metrów wcześniej hamuje przed pierwszym zakrętem, żeby zostawić sobie miejsce. */
  readonly early?: number;
  /** Część zwykłej prędkości przez pierwsze sekundy: rywal, który właśnie popełnił błąd. */
  readonly slow?: { readonly share: number; readonly time: number };
  /** Do tego miejsca kierowca rezygnuje z wyprzedzania: zostaje za autem z przodu, także gdy jedzie innym śladem. */
  readonly behind?: number;
}

/** Stan w jednym z miejsc pomiaru: o ile metrów pierwsze auto jest przed każdym z pozostałych i jak szybko jedzie. */
export interface Mark {
  readonly time: number;
  readonly speed: number;
  readonly leads: readonly number[];
}
export interface Outcome {
  readonly marks: readonly Mark[];
  /** Najciaśniejszy moment jazdy obok (m między bokami aut) i czy pierwsze auto musiało się przez kogoś cofnąć. */
  readonly tight: number;
  readonly blocked: boolean;
}

/** Krok do podanego miejsca, zwykle do wyjścia z pierwszego zakrętu, i dalej, gdzie wystarcza zgrubna ocena (s). */
const FINE = 0.1;
const COARSE = 0.2;
const LONGEST = 260;
/** Bliżej niż tyle metrów wzdłuż toru auta jadą obok siebie. */
const BESIDE = CAR.length + BATTLE.besideMargin;
/** Tak daleko za autem z przodu (m) ten, kto chce je minąć, jest już całkiem z boku. */
const PASSING = 25;
/** Odległość środków aut obok siebie i miejsce, które zostaje do krawędzi. */
const SIDE = CAR.width + BATTLE.sideGap;
const EDGE = 1.35;
/** Tak szybko (m/s) auto przechodzi z jednego toru na drugi. */
const ACROSS = 3.4;

interface State {
  x: number;
  v: number;
  /** Odchylenie od bieżącego toru jazdy. */
  off: number;
  leg: number;
  lat: number;
  /** Położenie w bok, do którego auto teraz zjeżdża. */
  goal: number;
  /** Tor, który auto właśnie trzyma: z planu albo, gdy ktoś jedzie obok, połowa jezdni po wolnej stronie. */
  lane: Lane;
  profile: SpeedProfile;
}

/** Tory na całą szerokość jezdni: z autem obok nie da się nimi jechać. */
const WHOLE: ReadonlySet<number> = new Set([0, 5, 7, 10]);

/**
 * marks: miejsca (m przed pierwszym autem), w których liczy się wynik, w kolejności jazdy. Pomiar zapada, gdy minie je
 * pierwsze z aut.
 */
export function rollout(
  track: Track,
  from: number,
  actors: readonly Actor[],
  marks: readonly number[],
  fine = Infinity,
): Outcome {
  const arcs = arcsOf(track);
  const edge = track.halfWidth - EDGE;
  const profileOf = (a: Actor, lane: Lane): SpeedProfile => gripProfile(track, a.tempo, a.pace, a.grip, lane);
  const cars: State[] = actors.map((a) => {
    const lane = track.lanes[a.legs[0]!.lane];
    return {
      x: a.at,
      v: a.speed,
      off: a.lateral - sample(track, lane.lat, from + a.at),
      leg: 0,
      lat: a.lateral,
      goal: a.lateral,
      lane,
      profile: profileOf(a, lane),
    };
  });
  const found: Mark[] = [];
  let tight = Infinity;
  let blocked = false;
  const n = cars.length;
  const speeds = new Array<number>(n).fill(0);
  let time = 0;
  let lead = 0;
  for (let k = 0; k < LONGEST && found.length < marks.length; k++) {
    const STEP = lead < fine ? FINE : COARSE;
    for (let i = 0; i < n; i++) {
      const a = actors[i]!;
      const c = cars[i]!;
      while (c.leg < a.legs.length - 1 && c.x >= a.legs[c.leg]!.until) c.leg++;
      const planned = a.legs[c.leg]!.lane;
      let id = planned;
      if (WHOLE.has(Math.abs(planned)))
        for (let j = 0; j < n; j++) {
          const o = cars[j]!;
          const gap = o.x - c.x;
          const side = o.lat - c.lat;
          if (j !== i && gap < BESIDE && gap > -BESIDE && (side > 1.5 || side < -1.5)) id = side > 0 ? -1 : 1;
        }
      if (id !== c.lane.id) {
        const old = c.lane;
        c.lane = track.lanes[id];
        c.off += sample(track, old.lat, from + c.x) - sample(track, c.lane.lat, from + c.x);
        c.profile = profileOf(a, c.lane);
      }
      const { lane } = c;
      const at = sample(track, lane.lat, from + c.x);
      // kto jedzie jedną połową jezdni, odsuwa się od auta z przodu i obok tak daleko, żeby się zmieścić
      const side = WHOLE.has(Math.abs(id)) ? 0 : id > 0 ? 1 : -1;
      let aim = at * side;
      if (side !== 0)
        for (let j = 0; j < n; j++) {
          const o = cars[j]!;
          const gap = o.x - c.x;
          const least = Math.min(o.lat * side + SIDE, edge);
          if (j !== i && gap > -BESIDE && gap < PASSING && aim < least && (gap > 0 || c.lat * side > o.lat * side))
            aim = least;
        }
      const goal = side === 0 ? 0 : aim * side - at;
      const move = ACROSS * STEP;
      const off = c.off - goal;
      c.off = goal + (off > move ? off - move : off < -move ? off + move : 0);
      c.lat = at + c.off;
      c.goal = at + goal;
    }
    for (let i = 0; i < n; i++) {
      const a = actors[i]!;
      const c = cars[i]!;
      const { lane } = c;
      const s = from + c.x;
      let tow = 0;
      let outer = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const o = cars[j]!;
        const gap = o.x - c.x;
        const side = o.lat - c.lat;
        const apart = side < 0 ? -side : side;
        if (gap > 0 && gap < BATTLE.towEnd && apart < 2.4) {
          const along = gap < BATTLE.towFull ? 1 : (BATTLE.towEnd - gap) / (BATTLE.towEnd - BATTLE.towFull);
          const cross = apart < 1 ? 1 : (2.4 - apart) / 1.4;
          if (along * cross > tow) tow = along * cross;
        }
        if (gap < BESIDE && gap > -BESIDE && apart > 1.5) outer = side > 0 ? 1 : -1;
      }
      const { accel } = limits(
        c.v,
        sample(track, lane.curvature, s),
        c.profile.params,
        lessDrag(tow * BATTLE.tow, a.drs && c.leg === 0 ? BATTLE.drs : 0),
      );
      const faster = c.v + (accel > 0 ? accel : 0) * STEP;
      const early = a.early && found.length === 0 ? a.early : 0;
      let allowed = profileSpeed(track, c.profile, s + c.v * STEP + early);
      if (outer)
        allowed *= 1 - (1 - outsideGrip(lane.id)) * sample(track, outer > 0 ? arcs.right : arcs.left, s + c.v * STEP);
      if (a.slow && time < a.slow.time) allowed *= a.slow.share;
      speeds[i] = faster < allowed ? faster : allowed;
    }
    // nikt nie przejeżdża przez auto na swoim śladzie: ten z tyłu zostaje za nim
    for (let i = 0; i < n; i++) {
      const c = cars[i]!;
      const stays = c.x < (actors[i]!.behind ?? -Infinity);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const o = cars[j]!;
        const gap = o.x - c.x;
        if (gap < 0 || (gap === 0 && j > i)) continue;
        const apart = stays ? 0 : Math.abs(o.lat - c.lat);
        if (gap < CAR.length + 0.5) {
          if (apart - CAR.width < tight) tight = apart - CAR.width;
          if (apart < CAR.width + 0.6) {
            // auta się nie mieszczą: ten z tyłu odpuszcza
            speeds[i] = Math.min(speeds[i]!, Math.max(c.v - 9 * STEP, speeds[j]! - 3));
            if (i === 0) blocked = true;
          }
        } else if (apart < BATTLE.clearLateral) {
          // kto zjeżdża na bok, żeby minąć auto z przodu, nie trzyma już za nim zwykłego odstępu
          const leaves = !stays && Math.abs(o.lat - c.goal) > BATTLE.clearLateral;
          const delay = speeds[i]! > c.v ? BATTLE.straightHeadway.normal : BATTLE.headway.normal;
          const keep = leaves ? CAR.length + 1 : BATTLE.minDistance + c.v * delay;
          if (gap < keep) {
            speeds[i] = Math.min(speeds[i]!, speeds[j]! - (keep - gap) * 0.5);
            if (i === 0) blocked = true;
          } else speeds[i] = Math.min(speeds[i]!, speeds[j]! + (gap - keep) * 1.2 + 0.5);
        }
      }
    }
    let first = -Infinity;
    for (let i = 0; i < n; i++) {
      const c = cars[i]!;
      const { lane } = c;
      c.v = speeds[i]! > 1 ? speeds[i]! : 1;
      c.x += (c.v * STEP) / sample(track, lane.scale, from + c.x);
      if (c.x > first) first = c.x;
    }
    time += STEP;
    lead = first;
    while (found.length < marks.length && first >= marks[found.length]!)
      found.push({ time, speed: cars[0]!.v, leads: cars.slice(1).map((o) => cars[0]!.x - o.x) });
  }
  const last: Mark = { time, speed: cars[0]!.v, leads: cars.slice(1).map((o) => cars[0]!.x - o.x) };
  while (found.length < marks.length) found.push(last);
  return { marks: found, tight, blocked };
}
