/**
 * Wolne miejsce na szybkim okrążeniu: kiedy, po której stronie i o ile wolniej jedzie w treningu i kwalifikacjach auto, które
 * nie walczy teraz o czas, żeby auto na próbie przejechało zakręt swoją linią.
 *
 * To czyste funkcje. Strona wynika z linii wyścigowej i szerokości jezdni, więc nowy tor nie wymaga żadnych danych.
 * Miejsca do przepuszczania to odcinki bez hamowania, na których obok linii mieści się całe auto z zapasem. Wolniejszy
 * wybiera ostatni taki odcinek, przed którym szybszy go jeszcze nie dogoni, zjeżdża z linii i dopiero wtedy odpuszcza gaz.
 * Gdy takiego miejsca nie ma, jedzie przewidywalnie po swojej linii do pierwszego, które się nadaje.
 */
import { CAR, WAY } from './params.ts';
import { secondsBetween, type LapClock } from './pit/clock.ts';
import { halfAt, sample, type Track } from './track.ts';

/** Odcinek z miejscem dla drugiego auta po jednej stronie linii wyścigowej: metry od linii startu, to może być za metą. */
export interface Gate {
  readonly side: -1 | 1;
  readonly from: number;
  readonly to: number;
  /** O ile metrów szybki musi pod koniec odejść od linii, gdy wolny stoi przy samej krawędzi: 0 na szerokim odcinku. */
  readonly shift: number;
  /** To samo na całej drodze mijania przed końcem odcinka: im mniej, tym lepsze miejsce. */
  readonly cost: number;
}

/** Decyzja wolniejszego kierowcy. Należy do stanu sesji, więc przechodzi przez zapis i sieć. */
export interface Way {
  /** Kogo teraz przepuszcza i ile szybkich aut jedzie razem z nim. */
  readonly rivalId: string;
  readonly count: number;
  /** Strona, na którą zjechał; 0: jeszcze czeka na miejsce i trzyma się linii. */
  readonly side: -1 | 0 | 1;
  /** Położenie w poprzek toru, którego się trzyma (m), i koniec odcinka, na którym ma zostać minięty (droga auta, m). */
  readonly lat: number;
  readonly until: number;
  /** Jaką część spokojnej prędkości jedzie: 1, dopóki nie zwolnił linii. */
  readonly ease: number;
  /** Szybki jest blisko, a miejsca jeszcze nie ma: kierowca nie marudzi. */
  readonly hurry: boolean;
}

const gates = new WeakMap<object, readonly Gate[]>();
/** Szerokość, której potrzebują oba auta obok siebie (między środkami), z zapasem na ruch linii. */
const NEED = CAR.width + WAY.gap;
const edgeOf = (track: Track, s: number): number => halfAt(track, s) - CAR.width / 2 - WAY.edge;

/** Wszystkie odcinki na tym torze, po kolei. clock: przejazd szybkiego auta na suchym torze. */
export function gatesOf(track: Track, clock: LapClock): readonly Gate[] {
  const known = gates.get(track.lineLat);
  if (known) return known;
  const { n, ds } = track;
  const { speed } = clock;
  const free = (i: number, side: number, tight: boolean): boolean => {
    const k = i % n;
    const edge = edgeOf(track, k * ds);
    return (
      (tight ? 2 * edge : edge - side * track.lineLat[k]!) >= NEED &&
      track.lineCurvature[k]! < (tight ? WAY.tightBend : WAY.bend) &&
      speed[(k + 3) % n]! > speed[k]! - 0.5
    );
  };
  const found: Gate[] = [];
  for (const [side, tight] of [
    [-1, false],
    [1, false],
    [-1, true],
    [1, true],
  ] as const) {
    // zaczyna od zajętego miejsca, więc odcinek przechodzący przez linię mety zostaje w całości
    let first = 0;
    while (first < n && free(first, side, tight)) first++;
    let from = -1;
    for (let i = first; i <= first + n; i++) {
      const ok = i < first + n && free(i, side, tight);
      if (ok && from < 0) from = i;
      if (ok || from < 0) continue;
      const start = (from % n) * ds;
      const end = start + (i - from) * ds;
      const shiftAt = (s: number): number =>
        tight ? Math.max(NEED - edgeOf(track, s) + side * sample(track, track.lineLat, s), 0.1) : 0;
      const shift = shiftAt(end);
      // szybki musi jeszcze zdążyć wrócić na linię przed hamowaniem
      const to = end - shift * WAY.back;
      let cost = shift;
      for (let s = Math.max(start, to - WAY.passing); s < to; s += 10) cost = Math.max(cost, shiftAt(s));
      if (cost <= WAY.dearest && to - start >= (tight ? 2 : 1) * WAY.shortest)
        found.push({ side, from: start, to, shift, cost });
      from = -1;
    }
  }
  const out = found.sort((a, b) => a.from - b.from || a.side - b.side);
  gates.set(track.lineLat, out);
  return out;
}

export interface Car {
  readonly driverId: string;
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
}
export interface Scene {
  readonly track: Track;
  /** Przejazd szybkiego i spokojnego auta w tych warunkach i na suchym torze (z niego wynikają odcinki). */
  readonly fast: LapClock;
  readonly calm: LapClock;
  readonly gates: readonly Gate[];
  /** Jaka część przyczepności suchego toru została. */
  readonly hold: number;
}

/** Odcinek przed autem, w jego drodze: od miejsca, w którym można zacząć zjeżdżać, do końca. */
interface Ahead {
  readonly gate: Gate;
  readonly from: number;
  readonly to: number;
}

function* ahead({ track, gates, hold }: Scene, distance: number): Generator<Ahead> {
  const { length } = track;
  const lap = Math.floor(distance / length) * length;
  // na mokrym hamuje się wcześniej, więc każdy odcinek kończy się przed nowym miejscem hamowania
  const earlier = WAY.braking * (1 / hold - 1);
  const list = [-1, 0, 1].flatMap((k) =>
    gates.map((gate) => ({ gate, from: lap + k * length + gate.from, to: lap + k * length + gate.to - earlier })),
  );
  list.sort((a, b) => a.to - b.to || a.from - b.from);
  for (const a of list) if (a.to > distance + CAR.length && a.from < distance + length) yield a;
}

/** Ile metrów w bok brakuje autu do zwolnienia linii na całym odcinku od from do to i jakie położenie jej nie zajmuje. */
export function clearing(track: Track, side: -1 | 1, from: number, to: number): number {
  let most = -Infinity;
  let edge = edgeOf(track, to);
  for (let s = from; s <= to; s += 15) {
    most = Math.max(most, side * sample(track, track.lineLat, s));
    edge = Math.min(edge, edgeOf(track, s));
  }
  most = Math.max(most, side * sample(track, track.lineLat, to));
  return side * Math.min(most + NEED + WAY.spare, edge);
}
/** Czy auto dotarło już na miejsce, na którym chce zostać miniętym. */
export const settled = (side: -1 | 1, lateral: number, lat: number): boolean => side * (lat - lateral) < WAY.settled;
/** Czy auto w tym położeniu nie zajmuje linii wyścigowej ani teraz, ani przez najbliższe metry. */
export const offLine = (track: Track, side: -1 | 1, distance: number, lateral: number, reach = 0): boolean =>
  [0, reach / 2, reach].every((d) => side * (lateral - sample(track, track.lineLat, distance + d)) >= NEED - WAY.slack);

/**
 * Jak wolno trzeba jechać na odcinku, żeby na jego końcu szybszy był już cały z przodu: 1 bez zwalniania, null, gdy to
 * niemożliwe bez ostrego hamowania. gap: ile metrów za wolnym jest teraz ostatnie z szybkich aut.
 */
function easing(scene: Scene, me: Car, gap: number, way: Ahead, moved: boolean, least: number): number | null {
  const { track, fast, calm } = scene;
  const begin = Math.max(me.distance, way.from);
  const end = way.to - CAR.length - WAY.clear;
  if (end <= begin) return null;
  // auto, które właśnie skończyło próbę, jedzie szybciej od spokojnego: liczy się jego prawdziwa prędkość na początku
  const mine = secondsBetween(track, calm, me.distance, end);
  const his = secondsBetween(track, fast, me.distance - gap, way.to);
  const { side } = way.gate;
  const target = clearing(track, side, begin, way.to);
  const from = begin > me.distance ? sample(track, track.lineLat, begin) : me.lateral;
  const missing = moved ? 0 : Math.max(0, side * (target - from) - WAY.spare);
  const time = secondsBetween(track, calm, begin, end) - (missing > 0 ? missing / WAY.sideways + WAY.start : 0);
  const delay = his - mine;
  if (delay <= 0) return 1;
  if (time <= 0) return null;
  // odpuszczenie gazu działa z opóźnieniem, bo auto najpierw musi wytracić prędkość
  const slowing = moved ? 0 : (0.5 * (1 - WAY.least) * me.speed) / WAY.coast;
  const usable = time - slowing;
  if (usable <= 0) return null;
  const ease = usable / (usable + delay);
  return ease < least ? null : ease;
}

/**
 * Decyzja na najbliższą chwilę. fast: szybkie auta z tyłu, od najbliższego, z odległością w metrach (dodatnią); before:
 * poprzednia decyzja; barred: strona zajęta przez inne auto albo zajęta przez drugie wolne po przeciwnej stronie.
 */
export function makeWay(
  scene: Scene,
  me: Car,
  fast: ReadonlyArray<{ readonly driverId: string; readonly gap: number }>,
  before: Way | null,
  barred: (side: -1 | 1, from: number, to: number) => boolean,
): Way | null {
  const { track, hold } = scene;
  const seconds = (gap: number): number => secondsBetween(track, scene.fast, me.distance - gap, me.distance);
  const warn = WAY.warn / hold;
  const near = fast.filter(({ gap }) => seconds(gap) < warn);
  const first = near[0];
  if (!first) return null;
  // auta jadące blisko jedno za drugim przepuszcza się razem
  let count = 1;
  while (near[count] && seconds(near[count]!.gap) - seconds(near[count - 1]!.gap) < WAY.together) count++;
  const base = { rivalId: first.driverId, count, side: 0, lat: 0, until: 0, ease: 1, hurry: false } as const;
  const close = seconds(first.gap) < WAY.close / hold;

  // rozpoczęty zjazd: ta sama strona aż do końca odcinka
  if (before && before.side !== 0) {
    const { side } = before;
    const moved = settled(side, me.lateral, before.lat) || offLine(track, side, me.distance, me.lateral);
    const now = { gate: { side, from: 0, to: 0, shift: 0, cost: 0 }, from: me.distance, to: before.until };
    const left = before.until - me.distance;
    if (left > CAR.length) {
      for (let k = count; k > 0; k--) {
        const ease = easing(scene, me, near[k - 1]!.gap, now, moved, k === 1 ? 0 : WAY.least);
        if (ease === null && k > 1) continue;
        // najpierw zwalnia linię, a dopiero potem odpuszcza gaz
        const wanted = moved ? Math.min(WAY.most, Math.max(WAY.floor, ease ?? WAY.floor)) : 1;
        return { ...base, count: k, side, lat: before.lat, until: before.until, ease: wanted };
      }
    }
    // odcinek się skończył: kto już się zrównał, dostaje miejsce także w zakręcie, a za resztą kierowca wraca na linię
    // kto jest już tuż za nim, przejedzie jeszcze przed zakrętem, dopóki linia biegnie po drugiej stronie
    if (moved && seconds(first.gap) < WAY.late && offLine(track, side, me.distance, me.lateral, WAY.reach))
      return { ...base, side, lat: before.lat, until: me.distance + CAR.length, ease: WAY.floor };
    if (first.gap < CAR.length + WAY.beside)
      return { ...base, side, lat: before.lat, until: before.until, ease: WAY.most };
  }

  // ostatni odcinek, przed którym szybszy jeszcze nie przeszkadza sobie jazdą za wolnym
  let chosen: { way: Ahead; count: number } | null = null;
  let tried = 0;
  for (const way of ahead(scene, me.distance)) {
    const begin = Math.max(me.distance, way.from);
    if (++tried > WAY.choices) break;
    // na wąskim odcinku szybki musi odejść od linii, więc taki wybiera się tylko wtedy, gdy nie ma lepszego
    const [cost, known] = [way.gate.cost, chosen?.way.gate.cost ?? Infinity];
    if (cost > known + (cost > 0 && known > 0 ? 0.5 : 0)) continue;
    const at =
      secondsBetween(track, scene.fast, me.distance - first.gap, begin) -
      secondsBetween(track, scene.calm, me.distance, begin);
    if (chosen && at < WAY.interferes / hold) break;
    const { side } = way.gate;
    if (barred(side, begin, way.to)) continue;
    let k = count;
    while (k > 0 && easing(scene, me, near[k - 1]!.gap, way, false, WAY.least) === null) k--;
    if (k > 0) chosen = { way, count: k };
  }
  if (!chosen || chosen.way.from > me.distance) return { ...base, hurry: close };
  const { gate, to } = chosen.way;
  // linia sama niesie teraz auto na tę stronę: nagła zmiana celu skończyłaby się na krawędzi i ostrym hamowaniem
  const reach = me.speed * WAY.start;
  const [was, now, soon] = [-reach, 0, reach].map((d) => gate.side * sample(track, track.lineLat, me.distance + d)) as [
    number,
    number,
    number,
  ];
  if (Math.max(now - was, soon - now) > WAY.sideways * WAY.start) return { ...base, hurry: close };
  return { ...base, count: chosen.count, side: gate.side, lat: clearing(track, gate.side, me.distance, to), until: to };
}
