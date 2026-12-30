/**
 * Dojazd do alei. Na części torów wjazd leży zaraz za szczytem ostatniego zakrętu, po jego wewnętrznej, więc auto, które
 * wyniosło choćby o dwa metry, już się w nim nie zmieści. Kierowca z przyjętym zjazdem dba więc o miejsce na torze,
 * a nie o czas okrążenia: wchodzi w zakręt z zapasem i wcześniej wpuszcza przed siebie auto jadące od strony alei.
 */
import { clamp } from '../motion.ts';
import { CAR } from '../params.ts';
import { sample, type Lane, type Track } from '../track.ts';
import { PIT } from './params.ts';

export interface Approach {
  /** Strona toru, po której leży wjazd, i metry do niego (ujemne tuż za nim). */
  readonly side: -1 | 1;
  readonly left: number;
}

/**
 * Największa prędkość w miejscu at, przy której zostaje jeszcze przyczepność na powrót na oś wjazdu. share: część
 * przyczepności bocznej, którą auto ma na tych oponach i w tym tempie, usual: prędkość bez tego zapasu.
 */
export function approachSpeed(
  track: Track,
  lane: Lane,
  car: Place,
  { side, left }: Approach,
  at: number,
  share: number,
  usual: number,
) {
  // auto bliżej alei niż oś wjazdu nie musi niczego nadrabiać
  const missing = Math.max(0, (sample(track, lane.lat, car.distance) - car.lateral) * side);
  const way = Math.max(left, PIT.lineUp);
  // przesunięcie o tyle metrów na tej drodze: połowa na ruszenie w bok, połowa na wyhamowanie tego ruchu
  const bend = sample(track, lane.curvature, at) + (4 * missing) / (way * way);
  const hold = share * PIT.approachGrip;
  const spare = bend - hold * CAR.lateralAero;
  if (spare <= 0) return usual;
  return clamp(Math.sqrt((hold * CAR.lateral) / spare), usual * PIT.approachLeast, usual);
}

interface Place {
  readonly distance: number;
  readonly lateral: number;
}

/** Sąsiad jedzie od strony alei i zajmuje miejsce, przez które trzeba przejechać do wjazdu, albo zaraz je zajmie. */
export function inTheWay(o: Beside, side: -1 | 1): boolean {
  const near = CAR.length + 2 + Math.max(o.closing, 0) * PIT.yieldTime;
  return o.side * side > 1 && Math.abs(o.gap) < near;
}

interface Beside {
  readonly side: number;
  readonly gap: number;
  readonly closing: number;
}
