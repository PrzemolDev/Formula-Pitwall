/**
 * Pęknięta opona. Przy małej prędkości kierowca utrzymuje auto. Przy dużej auto ustawia się w poślizgu i wyjeżdża z toru:
 * czy skończy na barierze i jak mocno, wynika z prędkości, zakrętu, miejsca do bariery i kąta wyjazdu. Potem kierowca
 * powoli wraca do boksu krawędzią toru, z dala od linii, którą jadą inni.
 */
import { clamp } from './motion.ts';
import { BURST, CAR, DT, TEMPO } from './params.ts';
import { gripProfile, profileSpeed } from './profile.ts';
import type { Move } from './queue.ts';
import { around, type Seen } from './seen.ts';
import { halfAt, sample, type Track } from './track.ts';

export interface Burst {
  /** Czas wyścigu, w którym opona pękła. */
  readonly at: number;
  /** Krawędź toru, której auto się teraz trzyma. */
  readonly side: -1 | 1;
  /** Które koło: lewe przednie, prawe przednie, lewe tylne, prawe tylne. */
  readonly wheel: number;
}

/** Koniec wyścigu dla tego auta. */
export interface Retired {
  readonly at: number;
  readonly corner: string;
  /** Siła uderzenia (m/s). */
  readonly hit: number;
  /** Służby zabrały auto: nie ma go już na torze. */
  readonly cleared: boolean;
  /** Koło urwane przy uderzeniu. Tylko w scenariuszu z wypadkiem. */
  readonly torn?: Torn;
}

/** Które koło odpadło (kolejność jak w Burst), gdzie i przy jakiej prędkości auta. */
export interface Torn {
  readonly wheel: number;
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
}

/** Strona zewnętrzna zakrętu, a na prostej strona z losu. */
function outward(track: Track, s: number, luck: number): -1 | 1 {
  const bend = sample(track, track.curvature, s);
  if (Math.abs(bend) > BURST.straight) return bend > 0 ? -1 : 1;
  return luck < 0.5 ? -1 : 1;
}

/** W zakręcie auto bez przyczepności jedzie prosto, więc ucieka na zewnątrz mocniej: o taką część prędkości. */
export const straightOn = (track: Track, distance: number): number =>
  Math.min(Math.abs(sample(track, track.curvature, distance)) * BURST.bend, BURST.angle[1]);

/**
 * Początek poślizgu: strona i część prędkości, z którą auto ucieka w bok. Null, gdy jechało tak wolno, że kierowca nad nim
 * panuje. luck: dwie liczby od 0 do 1 z ciągu losowego tego auta.
 */
export function slideOf(
  track: Track,
  car: { readonly distance: number; readonly speed: number },
  luck: readonly [number, number],
): { readonly side: -1 | 1; readonly angle: number } | null {
  if (car.speed < BURST.control) return null;
  const angle = BURST.angle[0] + (BURST.angle[1] - BURST.angle[0]) * luck[1] + straightOn(track, car.distance);
  return { side: outward(track, car.distance, luck[0]), angle };
}

/** Średnie położenie linii wyścigowej na najbliższych metrach. */
function lineAhead(track: Track, s: number): number {
  let sum = 0;
  for (let k = 0; k <= 4; k++) sum += sample(track, track.lanes[0].lat, s + (k * BURST.look) / 4);
  return sum / 5;
}

/**
 * Jazda do boksu z pękniętą oponą. toBox: strona alei tuż przed zjazdem albo 0, neutral: wspólna prędkość wszystkich
 * podczas neutralizacji.
 */
export function limp(
  track: Track,
  me: Seen,
  seen: readonly Seen[],
  burst: Burst,
  toBox: -1 | 0 | 1,
  parking: number | null,
  neutral = Infinity,
): { readonly move: Move; readonly side: -1 | 1 } {
  const { speed: v, distance: s, lateral, lateralSpeed } = me;
  const others = seen.filter((o) => o.driverId !== me.driverId);
  // 1. krawędź po drugiej stronie niż linia wyścigowa; zmiana strony tylko wtedy, gdy nikt nie nadjeżdża
  let { side } = burst;
  const line = lineAhead(track, s);
  const wantedSide = toBox || (Math.abs(line) > BURST.change ? (line > 0 ? -1 : 1) : side);
  const clear = others.every((o) => {
    const gap = around(s, o.distance, track.length);
    if (gap > CAR.length + 2) return true;
    if (gap > -CAR.length - 4) return false;
    return o.speed <= v || (-gap - CAR.length) / (o.speed - v) > BURST.crossTime;
  });
  if (wantedSide !== side && clear) side = wantedSide;
  // rozbite auto przy tej samej krawędzi omija od strony toru, zamiast stać za nim, aż zabiorą je służby
  const reach = halfAt(track, s) - BURST.edge;
  let target = side * reach;
  for (const o of others) {
    const gap = around(s, o.distance, track.length);
    if (o.speed > 1 || gap < -CAR.length - 1 || gap > BURST.around) continue;
    const from = o.lateral > 0 ? -1 : 1;
    const inside = o.lateral + from * (CAR.width + 0.7);
    if (from > 0 ? target < inside : target > inside) target = clamp(inside, -reach, reach);
  }
  // auto obok ma pierwszeństwo: dopiero za nim albo przed nim można przejść na krawędź
  for (const o of others) {
    if (Math.abs(around(s, o.distance, track.length)) > CAR.length + 2 || o.speed < 1) continue;
    const room = CAR.width + 0.6;
    if (o.lateral > lateral) target = Math.min(target, o.lateral - room);
    else target = Math.max(target, o.lateral + room);
  }
  const wantedRate = clamp((target - lateral) * 1.2, -BURST.sideways, BURST.sideways);
  const rate = v < 0.5 ? 0 : lateralSpeed + clamp(wantedRate - lateralSpeed, -8 * DT, 8 * DT);

  // 2. wolno, a za jeszcze wolniejszym autem z odstępem
  const profile = gripProfile(track, TEMPO.save, me.pace, me.grip);
  const top = Math.min(BURST.speed, neutral * 0.9, profileSpeed(track, profile, s + v * 0.3) * BURST.pace);
  let wanted = clamp((top - v) * 1.5, -BURST.brake, BURST.accel);
  for (const o of others) {
    const gap = around(s, o.distance, track.length) - CAR.length;
    if (gap < -CAR.length || gap > 60 || Math.abs(o.lateral - lateral) > CAR.width + 0.4 || o.speed > v) continue;
    const need = ((v - o.speed) * (v - o.speed)) / (2 * Math.max(gap - 3, 0.5));
    if (need > BURST.brake * 0.5) wanted = Math.min(wanted, -Math.min(need * 1.2, 12));
  }
  // kolejka za Safety Carem bywa w wolnych zakrętach wolniejsza od tego auta, ale i wtedy nie wolno mu nikogo minąć
  if (neutral < Infinity)
    for (const o of others) {
      const gap = around(s, o.distance, track.length) - CAR.length;
      if (o.loose !== 0 || o.speed < 1 || gap < -CAR.length || gap > 60) continue;
      const room = gap - 4 - v * 0.2;
      const allowed = room > 0 ? Math.sqrt(o.speed * o.speed + 8 * room) : o.speed - 3;
      wanted = Math.min(wanted, clamp((allowed - v) * 2, -12, BURST.accel));
    }
  if (parking !== null && wanted > -parking) wanted = -parking;
  const step = CAR.brakeRate * DT;
  const acceleration = clamp(wanted, me.acceleration - step, me.acceleration + step);
  const next = Math.max(0, v + acceleration * DT);
  const curve = sample(track, track.curvature, s);
  return {
    side,
    move: {
      distance: s + (((v + next) / 2) * DT) / clamp(1 - curve * lateral, 0.6, 1.5),
      lateral: lateral + rate * DT,
      lateralSpeed: rate,
      speed: next,
      acceleration: next === 0 ? 0 : acceleration,
      held: false,
      heldAt: -Infinity,
      bend: Math.abs(curve),
    },
  };
}
