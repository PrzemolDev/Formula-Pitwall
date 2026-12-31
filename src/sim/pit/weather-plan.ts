/**
 * Strategia przy zmiennej pogodzie: kiedy zjechać i po jakie opony, gdy tor moknie albo schnie.
 *
 * Rachunek jest wspólny dla rywali, inżyniera i ekranu strategii, i zna tylko to, co widać: opad, wodę na linii jazdy
 * i prognozę. Dla kilku możliwych przebiegów pogody liczy najszybszy sposób dojazdu do mety, a potem porównuje zjazd
 * teraz z jazdą dalej. Dlatego krótka mżawka nie opłaca zjazdu, a długi deszcz tak, i nie ma jednej granicy dla
 * wszystkich torów. Same działania + - * /.
 */
import { steadyOn } from '../forecast.ts';
import { compoundsOn, DYNAMIC } from '../params.ts';
import { trackInfo, type Track } from '../track.ts';
import { wearGrip } from '../tyres.ts';
import { expectedRain, type Outlook } from '../weather.ts';
import type { Worn } from './advice.ts';
import type { StopPlan } from './plan.ts';
import type { BoxOrder, Compound } from './state.ts';

/** Warunki widoczne dla każdego. */
export interface Conditions {
  /** Czas wyścigu (s). */
  readonly time: number;
  readonly rain: number;
  /** Opad, który naprawdę dotarł nad tor: front przychodzi i odchodzi z opóźnieniem. */
  readonly over: number;
  /** Średnia woda na linii jazdy. */
  readonly water: number;
  readonly outlook: Outlook;
  readonly unit: number;
}

/** Możliwe przebiegi: zmiana wcześniej, w środku przedziału, później albo wcale. */
const SHIFTS = [-1, 0, 1] as const;
/** Stopnie zużycia w rachunku. */
const STEPS = 12;
/** Kara za okrążenie na skończonych oponach (s): taki plan jest możliwy tylko z braku lepszego. */
const BARE = 25;
/** O ile wolniej jedzie auto za każdą część straconej przyczepności. */
const SLOWER = 0.5;

/** Woda na linii jazdy w połowie każdego z następnych okrążeń, jeśli prognoza się sprawdzi (albo zmiany nie będzie). */
export function waterAhead(
  { time, rain, over, water, outlook, unit }: Conditions,
  laps: number,
  lap: number,
  shift: number,
  happens = true,
  from = 0,
): number[] {
  const seen = happens ? outlook.map((a) => ({ ...a, chance: 1 })) : [];
  const { fill, dry, air, lineShare, lineDry } = DYNAMIC;
  // auta wycierają linię, więc schnie szybciej, niż wynika z samego odpływu
  const swept = lineDry * DYNAMIC.sweptBy;
  const out: number[] = [];
  let now = water;
  let local = over;
  const late = (DYNAMIC.lag[0] + DYNAMIC.lag[1]) / 2;
  const step = lap / 6;
  const dt = step / unit;
  // środek k-tego okrążenia liczonego od miejsca, które auto minie za from okrążeń
  const first = Math.round((from + 0.5) * 6);
  for (let k = 1; k <= first + (laps - 1) * 6; k++) {
    const falling = expectedRain(rain, seen, (k - 0.5) * step + time, shift);
    local += (falling - local) * (dt < late ? dt / late : 1);
    const target = local * lineShare;
    now = target > now ? now + (target - now) * dt * fill : now + ((target - now) * dry * swept - air * swept) * dt;
    if (now < 0) now = 0;
    if (k >= first && (k - first) % 6 === 0) out.push(now);
  }
  return out;
}

type Values = readonly Float64Array[];
/** Najmniejszy czas do mety od początku każdego z okrążeń, dla każdej mieszanki i stopnia zużycia. */
function solve(track: Track, water: readonly number[], price: number, sets: readonly Compound[]): readonly Values[] {
  const laps = water.length;
  const after: Values[] = Array.from({ length: laps + 1 }, () => sets.map(() => new Float64Array(STEPS + 1)));
  for (let lap = laps - 1; lap >= 0; lap--) {
    const next = after[lap + 1]!;
    // od końca tego okrążenia na nowym komplecie, ale po ostatnim już nikt nie zjeżdża
    let changed = Infinity;
    if (lap < laps - 1) for (const v of next) changed = Math.min(changed, v[STEPS]! + price);
    sets.forEach((compound, c) => {
      const { lap: base, life } = steadyOn(track, compound, water[lap]!);
      const used = STEPS / life;
      const row = after[lap]![c]!;
      for (let k = 0; k <= STEPS; k++) {
        const wear = k / STEPS;
        const time = base * (1 + SLOWER * (1 - wearGrip(wear))) + (k < used ? BARE : 0);
        const left = k - used > 0 ? k - used : 0;
        const low = Math.floor(left);
        const stay =
          low >= STEPS ? next[c]![STEPS]! : next[c]![low]! + (next[c]![low + 1]! - next[c]![low]!) * (left - low);
        row[k] = time + (stay < changed ? stay : changed);
      }
    });
  }
  return after;
}
const read = (row: Float64Array, wear: number): number => {
  const at = wear * STEPS;
  const low = Math.floor(at);
  return low >= STEPS ? row[STEPS]! : row[low]! + (row[low + 1]! - row[low]!) * (at - low);
};

export interface WetPlan {
  /** Zjazd na końcu bieżącego okrążenia: najlepsze opony i ile sekund daje względem jazdy dalej (ujemne: strata). */
  readonly compound: Compound;
  readonly gain: number;
  /** Najlepszy plan do mety, jeśli prognoza się sprawdzi. */
  readonly stops: readonly BoxOrder[];
  /** Szacowany czas do mety (s) z tym planem: tylko do porównań. */
  readonly time: number;
  /** Spodziewana woda na linii na kolejnych okrążeniach, od następnego. */
  readonly water: readonly number[];
}

export const priceOf = ({ id }: Track): number => trackInfo(id).stop + trackInfo(id).traffic;

/** Możliwe przebiegi pogody z wagami, od środkowego. */
function scenarios(track: Track, c: Conditions, laps: number, from: number) {
  const { lap } = trackInfo(track.id);
  const length = steadyOn(track, 'I', c.water).lap;
  const ahead = (shift: number, happens = true): number[] =>
    waterAhead(c, laps, length || lap, shift, happens, Math.max(0, from));
  const sure = c.outlook.length ? c.outlook[0]!.chance : 1;
  const all = SHIFTS.map((shift) => ({ water: ahead(shift), weight: (sure * (shift === 0 ? 2 : 1)) / 4 }));
  all.sort((a, b) => b.weight - a.weight);
  return sure < 1 ? [...all, { water: ahead(0, false), weight: 1 - sure }] : all;
}

/**
 * Rada na resztę wyścigu dla auta na torze. priceNow: ile kosztuje zjazd na końcu tego okrążenia, na przykład mniej
 * podczas neutralizacji. Null na ostatnim okrążeniu, bo nie ma już czego planować.
 */
export function wetPlan(
  track: Track,
  laps: number,
  car: Worn,
  c: Conditions,
  priceNow = priceOf(track),
): WetPlan | null {
  const done = Math.max(0, car.distance / track.length);
  const from = Math.max(car.lap, 1);
  const left = laps - from;
  if (left < 1) return null;
  const sets = compoundsOn(track);
  const mine = sets.indexOf(car.tyres.compound);
  const price = priceOf(track);
  const rest = from - done;
  const { life } = steadyOn(track, car.tyres.compound, c.water);
  const wear = Math.max(0, car.tyres.wear - rest / life);
  const pits = sets.map(() => 0);
  let stay = 0;
  let main: { water: number[]; values: readonly Values[] } | null = null;
  for (const { water, weight } of scenarios(track, c, left, rest)) {
    const values = solve(track, water, price, sets);
    main ??= { water, values };
    sets.forEach((_, k) => (pits[k] = pits[k]! + weight * (priceNow + values[0]![k]![STEPS]!)));
    stay += weight * read(values[0]![mine]!, wear);
  }
  let best = 0;
  for (let k = 1; k < sets.length; k++) if (pits[k]! < pits[best]!) best = k;
  const gain = stay - pits[best]!;
  const path = follow(track, main!.water, main!.values, sets, mine, wear, price, from, gain > 0 ? best : null);
  return { compound: sets[best]!, gain, stops: path, time: gain > 0 ? pits[best]! : stay, water: main!.water };
}

/** Co po zjeździe, który gracz już wybrał albo rozważa: ten zjazd i najlepsze następne, jeśli prognoza się sprawdzi. */
export function wetAfter(track: Track, laps: number, car: Worn, c: Conditions, order: BoxOrder): readonly BoxOrder[] {
  const from = Math.max(car.lap, 1);
  if (order.lap >= laps || order.lap < from) return [order];
  const rest = from - Math.max(0, car.distance / track.length);
  const water = scenarios(track, c, laps - from, rest)[0]!.water.slice(order.lap - from);
  const sets = compoundsOn(track);
  const price = priceOf(track);
  const values = solve(track, water, price, sets);
  return [order, ...follow(track, water, values, sets, sets.indexOf(order.compound), 1, price, order.lap, null)];
}

/** Kolejne zjazdy z najlepszego rozwiązania. first: zjazd już na końcu bieżącego okrążenia. */
function follow(
  track: Track,
  water: readonly number[],
  values: readonly Values[],
  sets: readonly Compound[],
  now: number,
  worn: number,
  price: number,
  from: number,
  first: number | null,
): BoxOrder[] {
  const stops: BoxOrder[] = first === null ? [] : [{ lap: from, compound: sets[first]! }];
  let c = first ?? now;
  let wear = first === null ? worn : 1;
  for (let lap = 0; lap < water.length - 1; lap++) {
    const next = values[lap + 1]!;
    wear = Math.max(0, wear - 1 / steadyOn(track, sets[c]!, water[lap]!).life);
    let best = c;
    let least = read(next[c]!, wear);
    next.forEach((row, k) => {
      if (row[STEPS]! + price < least - DYNAMIC.planMargin) [best, least] = [k, row[STEPS]! + price];
    });
    if (least === read(next[c]!, wear) && best === c) continue;
    stops.push({ lap: from + lap + 1, compound: sets[best]! });
    [c, wear] = [best, 1];
  }
  return stops;
}

/** Plany od startu na każdej mieszance, od najszybszego. */
export function wetStarts(track: Track, laps: number, c: Conditions): readonly StopPlan[] {
  const sets = compoundsOn(track);
  const price = priceOf(track);
  const times = sets.map(() => 0);
  let main: { water: number[]; values: readonly Values[] } | null = null;
  for (const { water, weight } of scenarios(track, c, laps, 0)) {
    const values = solve(track, water, price, sets);
    main ??= { water, values };
    sets.forEach((_, k) => (times[k] = times[k]! + weight * values[0]![k]![STEPS]!));
  }
  // nikt nie planuje przed startem zmiany na te same opony na ostatnie okrążenie: to różnica, którą robi oszczędzanie
  const worth = (first: Compound, stops: readonly BoxOrder[]): readonly BoxOrder[] =>
    stops.filter((s, i) => s.lap < laps - 1 || s.compound !== (stops[i - 1]?.compound ?? first));
  return sets
    .map((first, k) => ({
      first,
      time: times[k]!,
      stops: worth(first, follow(track, main!.water, main!.values, sets, k, 1, price, 0, null)),
    }))
    .sort((a, b) => a.time - b.time);
}

/** Przed startem: wszystkie wzorce okrążeń, żeby pierwszy rachunek w wyścigu nie zatrzymał obrazu. */
export function prepareWeather(track: Track): void {
  for (const compound of compoundsOn(track)) for (let k = 0; k <= 20; k++) steadyOn(track, compound, k / 20);
}
