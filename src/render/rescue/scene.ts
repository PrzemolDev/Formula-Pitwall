/**
 * Gdzie w danej chwili jest wóz, auto na haku i każdy porządkowy. Czyste liczby w metrach wzdłuż i w poprzek toru, więc
 * testy sprawdzają bez grafiki, że nikt nie wchodzi na drogę przejeżdżającym autom.
 */
import type { RescuePlan } from './plan.ts';
import { ARRIVE, WORK, type RescueClock, type RescueStage } from './timeline.ts';

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Wymiary wozu w jego układzie: x do przodu od podstawy dźwigu, y w górę, z w prawo (m). */
export const BED = { from: -6.7, to: -0.75, top: 0.98, middle: -3.75 } as const;
const STOWED = { reach: 2.5, up: 3.15 } as const;
/** Tak wysoko nad platformą albo ziemią wisi auto: nad bandą i nad siatką. */
const LIFT = { wall: 2.2, fence: 4.7 } as const;
/** Punkt zaczepienia haka nad podwoziem i długość liny przy złożonym ramieniu. */
export const HOOK = 1.12;
const SLACK = 0.55;

export interface CraneScene {
  /** Kierunek ramienia (rad od przodu wozu, ku z), zasięg, wysokość i wysokość haka. */
  readonly angle: number;
  readonly reach: number;
  readonly up: number;
  readonly hook: number;
  /** Auto w układzie wozu i jaka część obrotu do osi wozu jest za nim. */
  readonly car: { readonly x: number; readonly y: number; readonly z: number; readonly turn: number };
}

/** car: miejsce rozbitego auta w układzie stojącego wozu. */
export function craneScene(
  { reach, hook, lift, swing, lower, stow }: RescueStage,
  car: { readonly x: number; readonly y: number; readonly z: number },
  high: boolean,
): CraneScene {
  const top = BED.top + (high ? LIFT.fence : LIFT.wall);
  const at = Math.atan2(car.z, car.x);
  const far = Math.hypot(car.x, car.z);
  // ramię obraca się od kabiny nad auto, a potem dalej w tę samą stronę nad platformę
  const bed = car.z < 0 ? -Math.PI : Math.PI;
  const angle = mix(mix(at * reach, bed, swing), 0, stow);
  const r = mix(mix(mix(STOWED.reach, far, reach), -BED.middle, swing), STOWED.reach, stow);
  const up = mix(mix(STOWED.up, top + HOOK + 1.1, reach), STOWED.up, stow);
  const y = mix(mix(car.y, top, lift), BED.top, lower);
  return {
    ...{ angle, reach: r, up },
    hook: mix(up - SLACK, y + HOOK, hook),
    car: {
      x: swing > 0 ? Math.cos(mix(at, bed, swing)) * mix(far, -BED.middle, swing) : car.x,
      y,
      z: swing > 0 ? Math.sin(mix(at, bed, swing)) * mix(far, -BED.middle, swing) : car.z,
      turn: swing,
    },
  };
}

export interface Person {
  /** Metry wzdłuż toru od auta i od osi toru (bez znaku), wysokość nad ziemią. */
  readonly along: number;
  readonly away: number;
  readonly up: number;
  /** Kierunek na mapie względem kierunku toru: 0 patrzy zgodnie z jazdą, pi/2 na zewnątrz. */
  readonly face: number;
  /** Przebyta droga (m): z niej wynika krok. Ujemna wartość nie występuje. */
  readonly walked: number;
  /** Czy idzie i czy pracuje rękami. */
  readonly moving: number;
  readonly busy: number;
  /** Koło urwane przy uderzeniu niesione w rękach. */
  readonly wheel: boolean;
}

/** Miejsca pracy: metry wzdłuż toru od auta i w stronę bandy. Nikt nie stoi bliżej jezdni niż samo auto. */
const PLACES = [
  { along: -3.6, out: 0.35 },
  { along: 3.6, out: 0.35 },
  { along: 0.6, out: 1.75 },
] as const;
const HOP = 1.1;

export interface CrewInput {
  readonly plan: RescuePlan;
  readonly clock: RescueClock;
  readonly stage: RescueStage;
  /** Banda względem auta: jej odległość od osi toru w podanym miejscu wzdłuż toru. */
  readonly wall: (along: number) => number;
  /** Powiększenie aut na obrazie z góry. */
  readonly scale: number;
  readonly count: number;
  /** Urwane koło: metry od auta i od osi toru albo null. */
  readonly wheel: { readonly along: number; readonly away: number } | null;
}

export function crewScene({ plan, clock, stage, wall, scale: k, count, wheel }: CrewInput): Person[] {
  // na poboczu ekipa przyjeżdża wozem i wsiada do niego, zanim ruszy
  const rides = plan.method === 'pobocze';
  if (rides && (clock.since < ARRIVE[1] - 0.2 || (clock.gone ?? 0) > 1.2)) return [];
  const { arrive, cross, leave, sweep } = stage;
  const leaving = clock.gone !== null || (clock.left !== null && clock.left < 6);
  const spare = Math.abs(plan.lateral);
  const jobs = [...PLACES.slice(0, count), ...(wheel ? [null] : [])];
  return jobs.map((job, i): Person => {
    const at = job ? job.along * k : wheel!.along;
    const target = job ? spare + job.out * k : wheel!.away + 0.5;
    const behind = (along: number): number =>
      rides ? spare + (plan.crewAway - spare) * k : wall(along) + (plan.crewAway - wall(0)) * k;
    const come = plan.crewFrom + i * 1.4 * Math.sign(plan.crewFrom || 1);
    const back = clock.gone === null ? arrive : 1 - leave;
    // zbierając odłamki, przechodzi kilka metrów wzdłuż auta
    const stroll = job ? (i === 1 ? 1 : -1) * 2.4 * k * Math.sin(Math.PI * sweep) * (i === 2 ? 0 : 1) : 0;
    const along = mix(come, at, back) + stroll * cross;
    const out = behind(along);
    const away = mix(out, Math.max(spare, Math.min(target, out)), cross);
    const line = rides ? Infinity : wall(along);
    // przez bandę przechodzi górą
    const near = clamp(1 - Math.abs(away - line) / (0.8 * k));
    const long = Math.abs(come - at);
    const deep = Math.abs(out - target);
    const running = back > 0.001 && back < 0.999;
    const crossing = cross > 0.001 && cross < 0.999;
    const strolling = cross >= 0.999 && sweep > 0.001 && sweep < 0.999 && i !== 2;
    const home = Math.sign(come - at) || 1;
    const face = running
      ? (leaving ? home : -home) > 0
        ? 0
        : Math.PI
      : crossing
        ? leaving
          ? Math.PI / 2
          : -Math.PI / 2
        : job && Math.abs(job.along) > 1
          ? job.along > 0
            ? Math.PI
            : 0
          : -Math.PI / 2;
    return {
      ...{ along, away, face },
      up: HOP * k * near * near * (3 - 2 * near) * (cross > 0 ? 1 : 0),
      walked: Math.abs(back * long) + cross * deep + 4.8 * sweep * k,
      moving: running || crossing || strolling ? 1 : 0,
      busy: cross >= 0.999 ? 1 : 0,
      wheel: !job && (leaving || (cross > 0 && (clock.left ?? WORK) < 9)),
    };
  });
}
