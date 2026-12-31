/**
 * Dodatkowe trasy do walki, liczone z gotowych torów jazdy i stref hamowania. Różnią się od nich tylko przy zakrętach,
 * w których mają sens, a wszędzie indziej są tym samym torem.
 *
 *  ±3 nurkowanie: wejście po wewnętrznej jak ±1, a od szczytu cała szerokość jezdni na wyjściu,
 *  ±4 drugi łuk szykany: pierwszy łuk oddany szerokim wejściem po zewnętrznej, która w drugim staje się wewnętrzną,
 *  ±5 środek: na prostej środek jezdni z lekkim przesunięciem do wewnętrznej, a zakręt jak na linii wyścigowej,
 *  ±7 późny szczyt: szerokie wejście i ścięcie do krawędzi dopiero za plecami auta, które wjechało po wewnętrznej,
 *  ±8 długi łuk po zewnętrznej: cały zakręt na zewnętrznej połowie, z miejscem dla auta po wewnętrznej,
 *  ±9 wczesne odsunięcie: jeszcze przed hamowaniem na wolną, wewnętrzną stronę, żeby nie utknąć za kolejką,
 *  ±10 proste wyjście: trochę późniejszy szczyt niż na linii wyścigowej i wcześniejszy gaz, żeby atakować na prostej.
 *
 * Znak to strona, po której auto wjeżdża w zakręt.
 */
import { brakingZones, type BrakingZone } from './corners.ts';
import { kerbRoom } from './kerbs.ts';
import { bendLine, measure, mod, sample, smoothLoop, type Lane, type LaneId, type Track } from './track.ts';

/** Ile metrów za zakrętem nurkowanie wraca na tor, z którego powstało. */
const RUN_OUT = 150;
/** Środek: o tyle metrów bliżej wewnętrznej, z taką tolerancją, na tylu metrach prostej i do tylu metrów przed skrętem. */
const MIDDLE = 1;
const MIDDLE_WIDTH = 0.4;
const MIDDLE_LENGTH = 1300;
const MIDDLE_END = 60;
/** Na takiej drodze trasa odchodzi od toru, z którego powstała, i do niego wraca. */
const BLEND = 60;
/** Od takiej krzywizny (1/m) skręt w drugą stronę robi z zakrętu szykanę. */
const TURNS_BACK = 0.0035;

/** Trasy, które wjeżdżają w zakręt od zewnętrznej. */
const OUTER: ReadonlySet<FightLane> = new Set<FightLane>([4, 7, 8, 10]);
/** Trasy, które na suchym mogą najechać na niską część tarki, żeby skrócić drogę albo otworzyć wyjście. */
export const KERBED: ReadonlySet<number> = new Set<FightLane>([4, 7, 10]);
/** Tyle metrów od środka jezdni zostaje dla auta po wewnętrznej, gdy ta trasa jedzie obok niego. */
const GIVEN = 1.3;
/** Późny szczyt: o tyle metrów dalej od wewnętrznej niż linia wyścigowa na zwykłym szczycie i na takiej drodze za nim. */
const LATE = 2.4;
const LATE_RUN = 90;
/** Wczesne odsunięcie: tyle metrów do wewnętrznej, zanim zacznie się hamowanie, na tylu metrach prostej. */
const EARLY = 2.4;
const EARLY_LENGTH = 700;

/** Granice obowiązujące do podanego miejsca, liczone w stronę wewnętrznej: dodatnie leżą po wewnętrznej. */
type Bound = readonly [until: number, low: number, high: number];
interface Part {
  readonly from: number;
  readonly to: number;
  readonly inside: -1 | 1;
  readonly bounds: readonly Bound[];
}

/** Czy zakręt skręca potem w drugą stronę, więc zewnętrzna z wejścia staje się wewnętrzną na wyjściu. */
export function turnsBack(track: Track, z: BrakingZone): boolean {
  const { signed } = track.lanes[0];
  for (let i = Math.floor(z.apex / track.ds); i * track.ds < z.exit; i++)
    if (signed[mod(i, track.n)]! * z.inside < -TURNS_BACK) return true;
  return false;
}

/** Trasa jak base, a w podanych odcinkach ułożona od nowa we własnych granicach. */
function route(
  track: Track,
  id: LaneId,
  base: Lane,
  parts: readonly Part[],
  room: readonly [Float64Array, Float64Array] | null,
): Lane {
  if (!parts.length) return { ...base, id };
  const { n, ds } = track;
  const low = Float64Array.from(base.lat);
  const high = Float64Array.from(base.lat);
  const share = new Float64Array(n);
  const steps = Math.round(BLEND / ds);
  const edge = track.halfWidth - 1.5;
  for (const { from, to, inside, bounds } of parts) {
    const [first, last] = [Math.ceil(from / ds), Math.floor(to / ds)];
    for (let i = first; i <= last; i++) {
      const k = mod(i, n);
      const [, a, b] = bounds.find(([until]) => i * ds <= until)!;
      low[k] = inside > 0 ? a : -b;
      high[k] = inside > 0 ? b : -a;
      if (track.halves) {
        // na torze o zmiennej szerokości krawędź jest tam, gdzie asfalt, a pozostałe granice muszą się na nim zmieścić
        const e = track.halves[k]! - 1.5;
        low[k] = low[k] === -edge ? -e : Math.min(Math.max(low[k]!, -e), e);
        high[k] = high[k] === edge ? e : Math.min(Math.max(high[k]!, -e), e);
        if (high[k]! - low[k]! < 0.1) [low[k], high[k]] = [high[k]! - 0.05, high[k]! + 0.05];
      }
      // przy samej krawędzi jest jeszcze niska tarka
      if (room && low[k] === -edge) low[k] = -edge - room[0][k]!;
      if (room && high[k] === edge) high[k] = edge + room[1][k]!;
      // łagodny początek i koniec przejścia: przy zwykłej prostej auto szarpałoby w bok na jego granicach
      const t = Math.min(1, (i - first) / steps, (last - i) / steps);
      share[k] = t * t * (3 - 2 * t);
    }
  }
  const active = [...share.keys()].filter((i) => share[i]! > 0);
  const free = bendLine(track, base.lat, smoothLoop(low, 20, ds), smoothLoop(high, 20, ds), ds, active);
  const lat = base.lat.map((v, i) => v + (free[i]! - v) * share[i]!);
  return { id, lat, ...measure(track, lat, ds) };
}

export type FightLane = 3 | 4 | 5 | 7 | 8 | 9 | 10;
const FIGHT: readonly FightLane[] = [3, 4, 5, 7, 8, 9, 10];
export type FightLanes = Readonly<Record<FightLane | -3 | -4 | -5 | -7 | -8 | -9 | -10, Lane>>;

/** Szczyt pierwszego łuku skręcającego w drugą stronę niż wejście, albo null w pojedynczym zakręcie. */
function secondApex(track: Track, z: BrakingZone): number | null {
  const { signed } = track.lanes[0];
  let best: number | null = null;
  for (let i = Math.floor(z.apex / track.ds); i * track.ds < z.exit; i++) {
    const back = -signed[mod(i, track.n)]! * z.inside;
    if (back > TURNS_BACK && (best === null || back > -signed[mod(best, track.n)]! * z.inside)) best = i;
    else if (best !== null && back < TURNS_BACK) break;
  }
  return best === null ? null : best * track.ds;
}

export function fightLanes(track: Track, overlap: number): FightLanes {
  const { lanes, length } = track;
  const edge = track.halfWidth - 1.5;
  const zones = brakingZones(track);
  const room = [kerbRoom(track, -1), kerbRoom(track, 1)] as const;
  const make = (kind: FightLane, side: -1 | 1): Lane => {
    const parts: Part[] = [];
    zones.forEach((z, k) => {
      // znak trasy to strona wejścia: te trasy, które wjeżdżają od zewnętrznej, należą do zakrętów w drugą stronę
      if (z.inside !== (OUTER.has(kind) ? -side : side)) return;
      const before = k ? zones[k - 1]!.exit : zones.at(-1)!.exit - length;
      const after = k < zones.length - 1 ? zones[k + 1]!.brake : zones[0]!.brake + length;
      const part = (from: number, to: number, bounds: Bound[]): void => {
        // odcinki dwóch zakrętów nie mogą na siebie zachodzić, a na bardzo krótkim trasa nie zdąży się zmienić
        const start = Math.max(from, parts.at(-1)?.to ?? -Infinity);
        if (to - start < 3 * BLEND) return;
        parts.push({ from: start, to, inside: z.inside, bounds: [...bounds, [Infinity, -edge, edge]] });
      };
      const out = Math.min(z.exit + RUN_OUT, after);
      const enter = Math.max(z.turnIn - 100, before);
      const second = secondApex(track, z);
      // ile drogi trasa ma od szczytu do końca łuku: o część tej drogi opóźnia się szczyt
      const run = Math.min((second ?? z.exit) - z.apex, LATE_RUN);
      const line = sample(track, lanes[0].lat, z.apex) * z.inside;
      switch (kind) {
        case 3:
          return part(enter, out, [[z.apex, -overlap, edge]]);
        case 4:
          // za autem, które wjechało po wewnętrznej; w drugim łuku ta sama strona jest już wewnętrzną, także na wyjściu
          if (second !== null)
            part(enter, out, [
              [z.apex + 5, -edge, line - 1],
              [second, -edge, edge],
              [second + 2 * BLEND, -edge, -0.5],
            ]);
          return;
        case 5:
          return part(Math.max(z.turnIn - MIDDLE_LENGTH, before + BLEND), Math.min(z.exit + BLEND, after), [
            [z.turnIn - MIDDLE_END, MIDDLE - MIDDLE_WIDTH, MIDDLE + MIDDLE_WIDTH],
          ]);
        case 7:
          // najpierw szeroko, a do krawędzi dopiero za plecami tego, kto wjechał po wewnętrznej
          return part(enter, out, [[z.apex + run * 0.35, -edge, line - LATE]]);
        case 8:
          return part(enter, out, [[second ?? z.exit, -edge, -GIVEN]]);
        case 9:
          return part(Math.max(z.turnIn - EARLY_LENGTH, before + BLEND), out, [
            [z.brake, EARLY - MIDDLE_WIDTH, EARLY + MIDDLE_WIDTH],
            [z.apex, -overlap, edge],
          ]);
        case 10:
          return part(enter, out, [[z.apex + run * 0.2, -edge, line - LATE / 2]]);
      }
    });
    // to samo przez linię startu: ostatni zakręt okrążenia oddaje miejsce pierwszemu
    const [first, last] = [parts[0], parts.at(-1)];
    if (first && last && first !== last && last.to > first.from + length)
      parts[parts.length - 1] = { ...last, to: first.from + length };
    const id = (kind * side) as LaneId;
    const base = kind === 5 || kind === 7 || kind === 10 ? lanes[0] : lanes[side];
    return route(track, id, base, parts, KERBED.has(kind) ? room : null);
  };
  return Object.fromEntries(
    FIGHT.flatMap((kind) => [-1, 1].map((side) => [kind * side, make(kind, side as -1 | 1)])),
  ) as unknown as FightLanes;
}
