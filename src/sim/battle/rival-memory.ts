/**
 * Pamięć kierowcy o rywalach: co który robił w której strefie hamowania, gdy ten kierowca jechał blisko za nim. Zlicza
 * osobno obrony i pozostawione miejsce, a sytuacji, w której był za daleko, nie zapisuje wcale. Powstaje od nowa w każdym
 * wyścigu i należy do jednego kierowcy: drugi rywal nie dziedziczy cudzej historii.
 */
import { BATTLE } from '../params.ts';
import { clamp } from '../motion.ts';
import type { LaneId } from '../track.ts';

/** Czego kierowca dowiedział się o jednym torze za tym rywalem: o ile sekund wychodzi lepiej albo gorzej niż w prognozie. */
export interface Lesson {
  readonly route: LaneId;
  /** Czy rywal miał wtedy zamkniętą wewnętrzną: to dwie różne sytuacje. */
  readonly shut: boolean;
  readonly bias: number;
  readonly weight: number;
}

export interface Habit {
  readonly rivalId: string;
  readonly zone: number;
  /** Waga obserwacji: zamknął wewnętrzną i zostawił ją wolną. Starsze ważą mniej. */
  readonly closed: number;
  readonly open: number;
  /** O ile metrów przed zwykłym miejscem hamuje i jaką część zwykłej prędkości ma na wyjściu, średnio. */
  readonly brakes: number;
  readonly exit: number;
  /** Próby tego kierowcy, które rywal odparł, i próby udane. */
  readonly foiled: number;
  readonly passed: number;
  readonly time: number;
  /** Przyczepność opon rywala przy ostatniej obserwacji: po postoju dawne dane znaczą mniej. */
  readonly grip: number;
  readonly lessons: readonly Lesson[];
}

export type Habits = readonly Habit[];

const blank = (rivalId: string, zone: number, time: number, grip: number): Habit => ({
  rivalId,
  zone,
  closed: 0,
  open: 0,
  brakes: 0,
  exit: 1,
  foiled: 0,
  passed: 0,
  time,
  grip,
  lessons: [],
});

export const habitOf = (habits: Habits, rivalId: string, zone: number): Habit | undefined =>
  habits.find((h) => h.rivalId === rivalId && h.zone === zone);

/** Ile zostaje z dawnych obserwacji: mniej z każdą minutą, a po wymianie opon najwyżej połowa. */
function faded(h: Habit, time: number, grip: number): Habit {
  const age = Math.max(0, time - h.time);
  const jump = grip - h.grip;
  const keep = (BATTLE.memoryTime / (BATTLE.memoryTime + age)) * (jump > BATTLE.memoryTyres ? 0.5 : 1);
  return {
    ...h,
    closed: h.closed * keep,
    open: h.open * keep,
    foiled: h.foiled * keep,
    passed: h.passed * keep,
    lessons: h.lessons.map((l) => ({ ...l, weight: l.weight * keep })),
    time,
    grip,
  };
}

/** Dopisuje obserwację; kolejność wpisów zależy tylko od kolejności zdarzeń na torze. */
export function recall(
  habits: Habits,
  rivalId: string,
  zone: number,
  time: number,
  grip: number,
  change: (h: Habit) => Partial<Habit>,
): Habits {
  const known = habitOf(habits, rivalId, zone);
  const base = known ? faded(known, time, grip) : blank(rivalId, zone, time, grip);
  const next = { ...base, ...change(base) };
  return known ? habits.map((h) => (h === known ? next : h)) : [...habits, next];
}

/** Waga obserwacji z tej strefy: poniżej jednej to za mało, żeby cokolwiek zakładać. */
export const known = (h: Habit | undefined): number => (h ? h.closed + h.open : 0);

/**
 * Dopisuje, czy rywal zamknął wewnętrzną. Gdy robi coś odwrotnego niż prawie zawsze dotąd, zmienił zwyczaj: dawne
 * obserwacje od razu tracą większość wagi, zamiast blaknąć dopiero z czasem.
 */
export function watchedGuard(h: Habit, closed: boolean, weigh: number): Pick<Habit, 'closed' | 'open'> {
  const [same, other] = closed ? [h.closed, h.open] : [h.open, h.closed];
  const keep = other >= BATTLE.habitSure && same < other * BATTLE.habitRare ? BATTLE.habitBroken : 1;
  return { closed: h.closed * keep + (closed ? weigh : 0), open: h.open * keep + (closed ? 0 : weigh) };
}

/** Jak prawdopodobne jest, że rywal zamknie wewnętrzną. Bez obserwacji: zwykłe założenie. */
export function guardChance(h: Habit | undefined, usual: number): number {
  if (!h) return usual;
  return (usual * BATTLE.memoryPrior + h.closed) / (BATTLE.memoryPrior + h.closed + h.open);
}

/** Średnia, w której nowa obserwacja waży tym mniej, im więcej było poprzednich. */
export const blend = (old: number, value: number, weight: number): number => old + (value - old) / (1 + weight);

/**
 * Dopisuje wynik przejazdu. Gdy wychodzi zupełnie co innego niż dotąd, rywal jedzie już inaczej, więc stare doświadczenie
 * przestaje się liczyć.
 */
export function learned(
  lessons: readonly Lesson[],
  route: LaneId,
  shut: boolean,
  off: number,
  weigh = 1,
): readonly Lesson[] {
  const old = lessons.find((l) => l.route === route && l.shut === shut);
  const value = clamp(off, -BATTLE.lessonMost, BATTLE.lessonMost);
  if (!old) return [...lessons, { route, shut, bias: value, weight: 1 }];
  const changed = Math.abs(value - old.bias) > BATTLE.lessonBroken;
  const weight = changed ? Math.min(old.weight, 0.5) : old.weight;
  const next = {
    ...old,
    bias: blend(old.bias, value, weight / weigh),
    weight: Math.min(weight + 1, BATTLE.lessonKeep),
  };
  return lessons.map((l) => (l === old ? next : l));
}

/** Poprawka do prognozy tego toru (s). Tor jeszcze niepróbowany dziedziczy część tego, co wyszło na pozostałych. */
export function lessonOf(h: Habit | undefined, route: LaneId, shut: boolean): number {
  if (!h) return 0;
  let [sum, all] = [0, 0];
  for (const l of h.lessons) {
    if (l.shut !== shut) continue;
    if (l.route === route) return l.bias * (l.weight / (l.weight + BATTLE.lessonDoubt));
    sum += l.bias * l.weight;
    all += l.weight;
  }
  return all > 0 ? (sum / (all + BATTLE.lessonDoubt)) * BATTLE.lessonShared : 0;
}

/** Liczby do skrótu stanu wyścigu. */
export function* digest(habits: Habits): Generator<number> {
  for (const h of habits) {
    yield h.zone + h.closed * 8 + h.open * 64 + h.brakes + h.exit + h.foiled * 512 + h.passed;
    for (const l of h.lessons) yield l.route * 16 + l.bias + l.weight * 256 + (l.shut ? 4096 : 0);
  }
}
