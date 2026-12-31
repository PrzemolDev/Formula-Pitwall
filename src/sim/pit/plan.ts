/**
 * Plan postojów na resztę wyścigu: ile razy zjechać, na końcu których okrążeń i po jakie opony. Porównuje czasy samotnej
 * jazdy z tej samej prognozy zużycia, którą gracz widzi na ekranie, i dolicza za każdy postój jego prawdziwy koszt.
 *
 * Plan zakłada jazdę bez ruchu i bez neutralizacji, dlatego jest propozycją liczoną od nowa po każdym postoju, a nie
 * obietnicą. Korzystają z niego rywale, inżynier i ekran strategii. Same działania + - * /.
 */
import { stintOf, type Stint } from '../forecast.ts';
import { compoundsOn, type Tempo } from '../params.ts';
import { trackInfo, type Track } from '../track.ts';
import { freshTyres } from '../tyres.ts';
import type { BoxOrder, Compound } from './state.ts';
import type { Worn } from './advice.ts';

/** Więcej postojów w suchym wyścigu nigdy się nie opłaca, a plan musi się liczyć szybko. */
const MOST_STOPS = 2;
/** Zapas każdego kompletu: tyle okrążeń i taka część jego życia, bo w walce zużywa się szybciej niż w samotnej jeździe. */
const SPARE_LAPS = 0.4;
const SPARE_PART = 0.04;

export interface StopPlan {
  /** Opony na pierwszy odcinek. */
  readonly first: Compound;
  readonly stops: readonly BoxOrder[];
  /** Szacowany czas do mety (s) z postojami. Służy tylko do porównania planów między sobą. */
  readonly time: number;
  /** Ile okrążeń trzeba przejechać na Oszczędzaj, żeby komplet dotrwał do mety. Tylko w planie bez postoju. */
  readonly saving?: number;
}

const usable = ({ laps }: Stint): number => laps - Math.max(SPARE_LAPS, laps * SPARE_PART);

/** Ile razy szybciej od wzorca zużywają się opony według treningu. */
export type WearFactors = Readonly<Partial<Record<Compound, number>>>;

const lives = new WeakMap<Track, Map<string, Stint>>();
/** Nowy komplet zużywa się zawsze tak samo, więc liczy się raz. worn: poprawka z treningu. */
function fresh(track: Track, compound: Compound, tempo: Tempo, worn: WearFactors = {}): Stint {
  const factor = worn[compound] ?? 1;
  if (factor !== 1) {
    // te same stany opony mijają tyle razy szybciej
    const { laps, time } = fresh(track, compound, tempo);
    return { laps: laps / factor, time: (n) => time(n * factor) / factor };
  }
  let known = lives.get(track);
  if (!known) lives.set(track, (known = new Map()));
  let stint = known.get(compound + tempo);
  if (!stint)
    known.set(compound + tempo, (stint = stintOf(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, tempo)));
  return stint;
}

/**
 * Jazda do mety bez postoju, choć w tempie Normalnie opony by nie dotrwały: część okrążeń na Oszczędzaj. Zużycie rozkłada
 * się na oba tempa po równo, więc wystarczą dwa zasięgi i średnie czasy okrążeń.
 */
function nursed(normal: Stint, save: Stint, toGo: number): { readonly time: number; readonly saving: number } | null {
  const [fast, slow] = [usable(normal), usable(save)];
  if (slow < toGo || slow <= fast || fast <= 0) return null;
  const saving = (toGo / fast - 1) / (1 / fast - 1 / slow);
  return { saving, time: ((toGo - saving) * normal.time(fast)) / fast + (saving * save.time(slow)) / slow };
}

interface Search {
  readonly track: Track;
  readonly laps: number;
  readonly tempo: Tempo;
  readonly most?: number;
  readonly worn?: WearFactors;
}
/** Cały koszt postoju w planie (s). */
const priceOf = ({ id }: Track): number => trackInfo(id).stop + trackInfo(id).traffic;

/** Najszybszy podział dla każdej kolejności opon, od najszybszego planu. first: opony, na których auto już jedzie. */
function search(
  { track, laps, tempo, most = MOST_STOPS, worn }: Search,
  first: Compound,
  now: Stint,
  done: number,
  slow: () => Stint,
) {
  const plans: StopPlan[] = [];
  const toGo = laps - done;
  const price = priceOf(track);
  const sets = compoundsOn(track);
  // na końcu tego okrążenia można zjechać najwcześniej: bieżące już trwa
  const from = Math.floor(done) + 1;
  const reach = usable(now);
  if (reach >= toGo) plans.push({ first, stops: [], time: now.time(toGo) });
  else if (tempo !== 'save') {
    const calm = nursed(now, slow(), toGo);
    if (calm) plans.push({ first, stops: [], ...calm });
  }
  for (const second of most > 0 ? sets : []) {
    const b = fresh(track, second, tempo, worn);
    const reachB = usable(b);
    const best = { time: Infinity, lap: 0 };
    for (let x = from; x < laps && x - done <= reach; x++) {
      if (laps - x > reachB) continue;
      const time = now.time(x - done) + b.time(laps - x) + price;
      if (time < best.time) Object.assign(best, { time, lap: x });
    }
    if (best.lap) plans.push({ first, stops: [{ lap: best.lap, compound: second }], time: best.time });
    for (const third of most > 1 ? sets : []) {
      const c = fresh(track, third, tempo, worn);
      const reachC = usable(c);
      const two = { time: Infinity, x: 0, y: 0 };
      for (let x = from; x < laps - 1 && x - done <= reach; x++) {
        const start = now.time(x - done) + 2 * price;
        for (let y = Math.max(x + 1, Math.ceil(laps - reachC)); y < laps && y - x <= reachB; y++) {
          const time = start + b.time(y - x) + c.time(laps - y);
          if (time < two.time) Object.assign(two, { time, x, y });
        }
      }
      if (two.x)
        plans.push({
          ...{ first, time: two.time },
          stops: [
            { lap: two.x, compound: second },
            { lap: two.y, compound: third },
          ],
        });
    }
  }
  return plans;
}

/** Od najszybszego. Przy równym czasie najpierw twardsze opony: dają więcej swobody, gdy wyścig potoczy się inaczej. */
const ORDER: readonly Compound[] = ['H', 'M', 'S', 'I', 'W'];
const EVEN = 0.2;
const sorted = (plans: StopPlan[]): readonly StopPlan[] => {
  const rank = ({ time }: StopPlan): number => Math.round(time / EVEN);
  return plans.sort((a, b) => rank(a) - rank(b) || ORDER.indexOf(a.first) - ORDER.indexOf(b.first) || a.time - b.time);
};

const starts = new WeakMap<Track, Map<string, readonly StopPlan[]>>();
/** Wszystkie plany na tyle okrążeń od nowego kompletu, od najszybszego. Przed startem i przy doborze opon na zmianę. */
export function startPlans(
  track: Track,
  laps: number,
  tempo: Tempo = 'normal',
  most = MOST_STOPS,
  worn: WearFactors | null = null,
): readonly StopPlan[] {
  if (worn) return planned(track, laps, tempo, most, worn);
  let known = starts.get(track);
  if (!known) starts.set(track, (known = new Map()));
  const key = `${laps} ${tempo} ${most}`;
  let plans = known.get(key);
  if (!plans) known.set(key, (plans = planned(track, laps, tempo, most)));
  return plans;
}
const planned = (track: Track, laps: number, tempo: Tempo, most: number, worn: WearFactors = {}): readonly StopPlan[] =>
  sorted(
    compoundsOn(track).flatMap((first) =>
      search({ track, laps, most, tempo, worn }, first, fresh(track, first, tempo, worn), 0, () =>
        fresh(track, first, 'save', worn),
      ),
    ),
  );

/** Plany na resztę wyścigu dla auta na torze, od najszybszego. Pusta lista: opony nie dotrwają żadną drogą. */
export const plansFrom = (
  track: Track,
  laps: number,
  car: Worn,
  tempo: Tempo,
  most = MOST_STOPS,
): readonly StopPlan[] =>
  sorted(
    search(
      { track, laps, tempo, most },
      car.tyres.compound,
      stintOf(track, car, tempo),
      car.distance / track.length,
      () => stintOf(track, car, 'save'),
    ),
  );

/** Czas (s) od miejsca done do mety z podanymi zjazdami albo null, gdy któryś komplet nie dotrwa. */
function timeWith(
  track: Track,
  laps: number,
  now: Stint,
  done: number,
  stops: readonly BoxOrder[],
  worn?: WearFactors,
): number | null {
  let time = 0;
  let from = done;
  let stint = now;
  for (const stop of [...stops, null]) {
    const to = stop?.lap ?? laps;
    if (to <= from || to - from > usable(stint)) return null;
    time += stint.time(to - from) + (stop ? priceOf(track) : 0);
    from = to;
    if (stop) stint = fresh(track, stop.compound, 'normal', worn);
  }
  return time;
}
/** To samo dla całego wyścigu od startu. */
export const timeOf = (
  track: Track,
  laps: number,
  { first, stops }: Pick<StopPlan, 'first' | 'stops'>,
): number | null =>
  stops.length
    ? timeWith(track, laps, fresh(track, first, 'normal'), 0, stops)
    : (startPlans(track, laps).find((p) => p.first === first && !p.stops.length)?.time ?? null);

/** Tyle sekund gorszy plan to nadal prawie ten sam wynik: o tyle można przesunąć zjazd bez żalu. */
const EQUAL = 2;
export interface Outlook {
  readonly stops: ReadonlyArray<BoxOrder & { readonly from: number; readonly to: number }>;
  /** O ile sekund wolniejszy jest najlepszy plan z inną liczbą postojów. Null: innego nie ma. */
  readonly other: { readonly stops: number; readonly behind: number } | null;
  /** Ile okrążeń na Oszczędzaj wymaga plan bez postoju. Zero: wystarczy Normalnie. */
  readonly saving: number;
  /** Plan zakłada zjazd, który gracz już zamówił albo właśnie rozważa. */
  readonly ordered: boolean;
  /** Plan zależy od zmiennej pogody, więc obowiązuje, jeśli prognoza się sprawdzi. */
  readonly sky?: true;
}
/**
 * Plan dla gracza: następne zjazdy z zakresem okrążeń, w którym wynik jest prawie ten sam. order: zjazd już wybrany, więc
 * plan mówi, co po nim. Null, gdy opony nie dotrwają żadną drogą. Liczony dla tempa Normalnie.
 */
export function outlook(track: Track, laps: number, car: Worn, order: BoxOrder | null = null): Outlook | null {
  const done = car.distance / track.length;
  const now = stintOf(track, car, 'normal');
  let plans: ReadonlyArray<Pick<StopPlan, 'stops' | 'time' | 'saving'>>;
  if (order) {
    const rest = startPlans(track, laps - order.lap, 'normal', 1).filter((p) => p.first === order.compound);
    plans = rest.map(({ stops, time }) => ({
      time,
      stops: [order, ...stops.map((s) => ({ ...s, lap: s.lap + order.lap }))],
    }));
  } else plans = plansFrom(track, laps, car, 'normal');
  const best = plans[0];
  if (!best) return null;
  const other = plans.find((p) => p.stops.length !== best.stops.length);
  const stops = ranged(track, laps, now, done, best.stops, order ? 1 : 0);
  return {
    stops,
    other: other ? { stops: other.stops.length, behind: other.time - best.time } : null,
    saving: best.saving ?? 0,
    ordered: order !== null,
  };
}

/** Zjazdy z zakresem okrążeń, w którym wynik jest prawie ten sam. fixed: tyle pierwszych zjazdów jest już ustalonych. */
function ranged(
  track: Track,
  laps: number,
  now: Stint,
  done: number,
  stops: readonly BoxOrder[],
  fixed = 0,
  worn?: WearFactors,
): Outlook['stops'] {
  const usual = timeWith(track, laps, now, done, stops, worn);
  return stops.map((stop, i) => {
    const reach = (step: -1 | 1): number => {
      let { lap } = stop;
      if (usual === null || i < fixed) return lap;
      for (;;) {
        const moved = stops.map((s, k) => (k === i ? { ...s, lap: lap + step } : s));
        const time = lap + step > done ? timeWith(track, laps, now, done, moved, worn) : null;
        if (time === null || time > usual + EQUAL) return lap;
        lap += step;
      }
    };
    return { ...stop, from: reach(-1), to: reach(1) };
  });
}
/** Okna zjazdów dla planu sprzed startu. */
export const windowsOf = (
  track: Track,
  laps: number,
  { first, stops }: Pick<StopPlan, 'first' | 'stops'>,
  worn?: WearFactors,
): Outlook['stops'] => ranged(track, laps, fresh(track, first, 'normal', worn), 0, stops, 0, worn);

/** Najlepszy czas od zjazdu na końcu tego okrążenia, gdy ten postój kosztuje loss sekund. Razem z oponami, po które zjechać. */
export function stopNow(
  track: Track,
  laps: number,
  car: Worn,
  loss: number,
): { readonly compound: Compound; readonly time: number } | null {
  const lap = Math.max(car.lap, 1);
  const next = lap < laps ? startPlans(track, laps - lap, 'normal', 1)[0] : undefined;
  if (!next) return null;
  const now = stintOf(track, car, 'normal');
  return {
    compound: next.first,
    time: now.time(lap - car.distance / track.length) + loss + trackInfo(track.id).traffic + next.time,
  };
}
