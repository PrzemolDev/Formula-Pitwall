/**
 * Wnioski z treningu: które opony, kiedy zjechać i gdzie kierowca traci czas. Czyste funkcje: czytają okrążenia zapisane
 * przez symulację i niczego nie dopowiadają. Do porównań wchodzą tylko czyste okrążenia, bez błędu, ruchu, flagi i zmiany
 * tempa. Gdy własnych jest za mało, mówią o tym wprost i biorą dane stawki albo zwykły szacunek z prognozy zużycia.
 */
import { wearLap } from '../sim/forecast.ts';
import type { Compound, Tempo } from '../sim/params.ts';
import { compoundName } from '../sim/pit/names.ts';
import type { WearFactors } from '../sim/pit/plan.ts';
import type { Track } from '../sim/track.ts';
import type { AttemptRun } from '../rules/qualifying.ts';

export interface PracticeLap {
  readonly time: number;
  readonly compound: Compound;
  readonly sectors: readonly number[];
  /** Dlaczego czas się nie liczy; pusty tekst oznacza ważne okrążenie. */
  readonly why: string;
  readonly run?: AttemptRun;
}
export interface PracticeRow {
  readonly driverId: string;
  readonly laps: readonly PracticeLap[];
}

/** Skąd jest wniosek: własne okrążenia, okrążenia stawki albo sama prognoza. */
export type Source = 'own' | 'field' | 'estimate';
export interface Finding {
  readonly topic: 'tyres' | 'stop' | 'where';
  readonly text: string;
  readonly source: Source;
  /** Z ilu okrążeń i jak pewny jest wniosek. */
  readonly note: string;
}
/** Wartość z zakresem, w którym mieści się połowa pomiarów. */
export interface Range {
  readonly value: number;
  readonly low: number;
  readonly high: number;
}
/** To, co trening mówi o jednej mieszance na długim przejeździe. */
export interface CompoundStudy {
  readonly compound: Compound;
  readonly source: Exclude<Source, 'estimate'>;
  readonly laps: number;
  /** Typowe czyste okrążenie w tempie Normalnie (s). */
  readonly pace: number;
  /** O ile sekund kolejne okrążenie na tym samym komplecie jest wolniejsze. Null: za mało okrążeń. */
  readonly fade: Range | null;
  /** Ile razy szybciej od wzorca zużywały się opony. */
  readonly wear: Range;
}
export interface Study {
  readonly findings: readonly Finding[];
  readonly compounds: readonly CompoundStudy[];
  /** Własne okrążenia: wszystkie i czyste. */
  readonly laps: number;
  readonly clean: number;
  /** Woda w treningu (0..1): dane z suchego toru niewiele mówią o deszczu. */
  readonly water: number;
}

/** Tyle sekund jazdy tuż za kimś psuje porównanie. */
const HELD = 0.5;
/** Najwięcej różnicy wody (0..1), przy której dwa okrążenia mają jeszcze podobne warunki. */
const ALIKE = 0.04;
/** Od tylu czystych okrążeń na jednej mieszance można mówić o własnych danych i o spadku tempa. */
const ENOUGH = 2;
const TREND = 3;
/** Przy najwyżej tylu okrążeniach wniosek jest niepewny. */
const FEW = 4;
/** Strata w sektorze (s), której nie da się odróżnić od zwykłego rozrzutu. */
const EVEN = 0.05;
/** Poprawka zużycia dalej od wzorca niż tyle to raczej wypadek przy pomiarze. */
const SPAN = [0.8, 1.3] as const;

/** Okrążenie bez błędu, ruchu, flagi, zmiany tempa i skreślonego czasu. */
export const isClean = ({ why, run }: PracticeLap): boolean =>
  !why && !!run && !run.error && !run.flag && !run.mixed && run.held.reduce((sum, s) => sum + s, 0) < HELD;

/** Mediana i środkowa połowa wartości. */
export function rangeOf(values: readonly number[]): Range {
  const v = [...values].sort((a, b) => a - b);
  const at = (part: number): number => {
    const k = (v.length - 1) * part;
    const i = Math.floor(k);
    return v[i]! + (v[Math.min(i + 1, v.length - 1)]! - v[i]!) * (k - i);
  };
  return { value: at(0.5), low: at(0.25), high: at(0.75) };
}
const middle = (values: readonly number[]): number => rangeOf(values).value;

/**
 * Spadek tempa na okrążenie: mediana nachyleń między okrążeniami tego samego kompletu, w kolejności jazdy, w tym samym
 * tempie i przy podobnej wodzie. Każdy kierowca jest porównywany tylko z samym sobą, a najlepsze i najgorsze okrążenie nie
 * mają żadnego specjalnego znaczenia.
 */
export function fadeOf(drivers: ReadonlyArray<readonly PracticeLap[]>): Range | null {
  const slopes: number[] = [];
  const used = new Set<PracticeLap>();
  for (const laps of drivers)
    laps.forEach((a, i) => {
      for (const b of laps.slice(i + 1)) {
        const [x, y] = [a.run!, b.run!];
        if (a.compound !== b.compound || x.set !== y.set || x.tempo !== y.tempo || x.order === y.order) continue;
        if (Math.abs(x.water - y.water) > ALIKE) continue;
        slopes.push((b.time - a.time) / (y.order - x.order));
        used.add(a).add(b);
      }
    });
  return used.size >= TREND ? rangeOf(slopes) : null;
}

/** Długie przejazdy na jednej mieszance: czyste okrążenia w tempie Normalnie. */
const long = (laps: readonly PracticeLap[], compound: Compound): readonly PracticeLap[] =>
  laps.filter((l) => l.compound === compound && isClean(l) && l.run!.tempo === 'normal');

function studyOf(track: Track, rows: readonly PracticeRow[], me: string, compound: Compound): CompoundStudy | null {
  const mine = long(rows.find((r) => r.driverId === me)?.laps ?? [], compound);
  const own = mine.length >= ENOUGH;
  // kierowcy mają osobne komplety o tych samych numerach, więc spadek liczy się u każdego osobno
  const groups = own ? [mine] : rows.map((r) => long(r.laps, compound)).filter((l) => l.length > 0);
  const laps = groups.flat();
  if (laps.length < ENOUGH) return null;
  const wears = laps.map(
    ({ run }) => (run!.wear - run!.worn) / wearLap(track, compound, run!.tempo as Tempo, run!.wear, run!.water),
  );
  const wear = rangeOf(wears);
  const fit = (v: number): number => Math.min(SPAN[1], Math.max(SPAN[0], v));
  return {
    ...{ compound, source: own ? 'own' : 'field', laps: laps.length, pace: middle(laps.map((l) => l.time)) },
    fade: fadeOf(groups),
    wear: { value: fit(wear.value), low: fit(wear.low), high: fit(wear.high) },
  };
}

const lower = (c: Compound): string => compoundName(c).toLowerCase();
const say = (s: number, digits = 1): string => s.toFixed(digits).replace('.', ',');
const count = (n: number): string => (n === 1 ? '1 okrążenia' : `${n} okrążeń`);
const trust = (n: number, what: string): string => `${what}${n <= FEW ? ', więc to wstępny wniosek' : ''}`;

/** Które opony są szybsze na długim przejeździe. */
function tyresFinding(all: readonly CompoundStudy[], life: (c: Compound) => number): Finding {
  const [a, b] = [...all].sort((x, y) => x.pace - y.pace);
  if (!a)
    return {
      ...{ topic: 'tyres', source: 'estimate' },
      text: `Nie sprawdziliśmy długiego przejazdu. Z obliczeń: pośrednie wystarczają na około ${Math.round(life('M'))} okr., a twarde na ${Math.round(life('H'))}.`,
      note: 'sama prognoza, bez okrążeń z treningu',
    };
  if (!b)
    return {
      ...{ topic: 'tyres', source: a.source },
      text: `Na długim przejeździe sprawdziliśmy tylko opony ${lower(a.compound)}. ${
        a.fade ? fadeText(a.fade) : 'O spadku tempa jeszcze nic pewnego nie wiemy.'
      }`,
      note: trust(a.laps, `z ${count(a.laps)}`),
    };
  const gap = b.pace - a.pace;
  const source = a.source === 'own' && b.source === 'own' ? 'own' : 'field';
  return {
    ...{ topic: 'tyres', source },
    text:
      gap < EVEN * 2
        ? `${compoundName(a.compound)} i ${lower(b.compound)} mają na długim przejeździe prawie to samo tempo.`
        : `Na długim przejeździe szybsze są ${lower(a.compound)}: o około ${say(gap)} s na okrążeniu od ${genitive(b.compound)}.`,
    note: trust(Math.min(a.laps, b.laps), `z ${count(a.laps + b.laps)}`),
  };
}
const fadeText = ({ value, low, high }: Range): string =>
  value < 0.02
    ? 'Tempo na jednym komplecie prawie nie spadało.'
    : `Każde następne okrążenie było o około ${say(value, 2)} s wolniejsze (od ${say(Math.max(0, low), 2)} do ${say(Math.max(0, high), 2)}).`;
const GENITIVE: Readonly<Record<Compound, string>> = {
  S: 'miękkich',
  M: 'pośrednich',
  H: 'twardych',
  I: 'przejściowych',
  W: 'deszczowych',
};
const genitive = (c: Compound): string => GENITIVE[c];

/** Do którego okrążenia dotrwają opony, na których kierowca najpewniej ruszy. */
function stopFinding(all: readonly CompoundStudy[], life: (c: Compound) => number, laps: number): Finding {
  const known = [...all].sort((a, b) => Number(b.source === 'own') - Number(a.source === 'own') || b.laps - a.laps)[0];
  const compound = known?.compound ?? 'M';
  const usual = life(compound);
  // mała próba ma szerszy zakres, bo kilka okrążeń nie pokazuje całego rozrzutu
  const spare = known ? Math.max((known.wear.high - known.wear.low) / 2, known.laps <= FEW ? 0.06 : 0.03) : 0.1;
  const factor = known?.wear.value ?? 1;
  const from = Math.floor(usual / (factor + spare));
  const to = Math.max(from, Math.floor(usual / (factor - spare)));
  const name = compoundName(compound);
  const reach = from === to ? `${from}` : `${from}–${to}`;
  return {
    ...{ topic: 'stop', source: known?.source ?? 'estimate' },
    text:
      from >= laps
        ? `${name} dojadą do mety w tempie Normalnie. Postój nie jest konieczny.`
        : `${name} wystarczą na ${reach} okr. w tempie Normalnie. Najpóźniej po ${from} okr. trzeba zjechać.`,
    note: known ? trust(known.laps, `zużycie z ${count(known.laps)}`) : 'sama prognoza, bez okrążeń z treningu',
  };
}

const SECTOR = ['pierwszym', 'drugim', 'trzecim'];
/** Sektor, w którym kierowca najwięcej traci do stawki na tych samych oponach i w tym samym tempie. */
function whereFinding(rows: readonly PracticeRow[], me: string): Finding {
  const mine = (rows.find((r) => r.driverId === me)?.laps ?? []).filter(isClean);
  const key = ({ compound, run }: PracticeLap): string => `${compound} ${run!.tempo}`;
  const nothing = (text: string, note: string): Finding => ({ topic: 'where', source: 'own', text, note });
  let best: { losses: number[]; own: number; field: number } | null = null;
  for (const k of new Set(mine.map(key))) {
    const own = mine.filter((l) => key(l) === k);
    const water = middle(own.map((l) => l.run!.water));
    const rivals = rows
      .filter((r) => r.driverId !== me)
      .map((r) => r.laps.filter((l) => isClean(l) && key(l) === k && Math.abs(l.run!.water - water) <= ALIKE))
      .filter((l) => l.length > 0);
    if (own.length < ENOUGH || rivals.length < 2 || (best && best.own >= own.length)) continue;
    const losses = [0, 1, 2].map(
      (s) =>
        middle(own.map((l) => l.sectors[s]!)) - middle(rivals.map((laps) => middle(laps.map((l) => l.sectors[s]!)))),
    );
    best = { losses, own: own.length, field: rivals.flat().length };
  }
  if (!best)
    return nothing(
      mine.length
        ? 'Za mało czystych okrążeń, żeby uczciwie porównać sektory ze stawką.'
        : 'Bez własnych czystych okrążeń nie wiemy, gdzie tracisz czas.',
      mine.length ? `czyste okrążenia: ${mine.length}` : 'brak danych',
    );
  const most = Math.max(...best.losses);
  const note = trust(best.own, `z ${count(best.own)} własnych i ${best.field} stawki, te same opony i tempo`);
  return most < EVEN
    ? nothing('W żadnym sektorze nie odstajesz od typowego czasu stawki.', note)
    : nothing(
        `Najwięcej tracisz w ${SECTOR[best.losses.indexOf(most)]} sektorze: około ${say(most, 2)} s do typowego czasu stawki.`,
        note,
      );
}

/** Trzy krótkie wnioski i dane, z których powstały. laps: dystans wyścigu, life: zasięg nowego kompletu w okrążeniach. */
export function studyPractice(
  track: Track,
  rows: readonly PracticeRow[],
  me: string,
  laps: number,
  life: (compound: Compound) => number,
): Study {
  const compounds = [...new Set(rows.flatMap((r) => r.laps.map((l) => l.compound)))].flatMap(
    (c) => studyOf(track, rows, me, c) ?? [],
  );
  const mine = rows.find((r) => r.driverId === me)?.laps ?? [];
  const waters = rows.flatMap((r) => r.laps.flatMap((l) => l.run?.water ?? []));
  return {
    compounds,
    laps: mine.length,
    clean: mine.filter(isClean).length,
    water: waters.length ? middle(waters) : 0,
    findings: [tyresFinding(compounds, life), stopFinding(compounds, life, laps), whereFinding(rows, me)],
  };
}

/** Poprawki zużycia do planu wyścigu. */
export const factorsOf = ({ compounds }: Pick<Study, 'compounds'>): WearFactors =>
  Object.fromEntries(compounds.map((c) => [c.compound, c.wear.value]));

/** Ile wody (0..1) dzieli jeszcze suchy trening od deszczu. */
const DRY = 0.05;
/** Czy dane z treningu niewiele mówią o wyścigu, bo jeden był suchy, a drugi zapowiada się mokry. */
export const mismatched = ({ water, compounds }: Pick<Study, 'water' | 'compounds'>, raceWet: boolean): boolean =>
  compounds.length > 0 && water > DRY !== raceWet;
