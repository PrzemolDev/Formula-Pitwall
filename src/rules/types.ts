/**
 * Wspólny język przepisów. Symulacja podaje fakty, przepisy oddają werdykt, a kierowca musi się do niego
 * zastosować w następnym kroku. Moduł nie zna grafiki, przeglądarki ani klasy wyścigu.
 */

/** Numer karty z dokumentu REGULATIONS_MATRIX. */
export type RuleId =
  | 'WALKA-01'
  | 'WALKA-02'
  | 'WALKA-03'
  | 'WALKA-05'
  | 'WALKA-06'
  | 'WALKA-07'
  | 'WALKA-09'
  | 'WALKA-11'
  | 'WALKA-14'
  | 'DRS-01'
  | 'DRS-03'
  | 'DRS-04'
  | 'DRS-05'
  | 'DRS-07'
  | 'FLAG-02'
  | 'KWAL-04'
  | 'LIMIT-02'
  | 'LIMIT-03'
  | 'BOX-01'
  | 'BOX-02'
  | 'BOX-03'
  | 'BOX-09'
  | 'ERS-01'
  | 'ERS-02'
  | 'ERS-03'
  | 'KARA-02'
  | 'KARA-03'
  | 'KARA-08'
  | 'KARA-10'
  | 'KARA-11'
  | 'SC-01'
  | 'SC-03'
  | 'SC-06'
  | 'SC-11'
  | 'SC-13'
  | 'SC-14'
  | 'DRS-02'
  | 'VSC-01'
  | 'VSC-03'
  | 'VSC-05';

/** Artykuły FIA, na których opiera się karta. Pełny opis i źródła są w REGULATIONS_MATRIX. */
export const ARTICLES: Readonly<Partial<Record<RuleId, string>>> = {
  'WALKA-09': 'art. 33.3 regulaminu sportowego, wytyczne jazdy F',
  'WALKA-14': 'zał. L rozdz. IV art. 2 d) kodeksu ISC, art. 54.2',
  'FLAG-02': 'art. 26.1 a), zał. H art. 2.5.5 b)',
  'LIMIT-02': 'art. 33.3, wytyczne jazdy D',
  'LIMIT-03': 'art. 33.3, wytyczne kar',
  'KARA-03': 'art. 54.3 c) i d), 54.4',
  'KARA-08': 'art. 33.3, wytyczne kar',
  'KARA-10': 'art. 54.2 a), zał. L rozdz. IV art. 2 d)',
  'KARA-11': 'zał. L rozdz. IV art. 2 b)',
  'DRS-02': 'art. 22.1 c)',
  'SC-01': 'art. 55.3, 55.4',
  'SC-03': 'art. 55.6, 55.9, 55.10',
  'SC-06': 'art. 55.8',
  'SC-11': 'art. 55.15',
  'SC-13': 'art. 55.8, 55.15',
  'SC-14': 'art. 55.16, 55.17',
  'VSC-01': 'art. 56.1, 56.2',
  'VSC-03': 'art. 56.4, 56.6',
  'VSC-05': 'art. 56.7',
};

export interface Verdict {
  readonly allowed: boolean;
  /** Przepis, który rozstrzygnął. */
  readonly rule: RuleId;
  /** Powód zrozumiały dla gracza. */
  readonly reason: string;
}

export const allow = (rule: RuleId, reason = ''): Verdict => ({ allowed: true, rule, reason });
export const forbid = (rule: RuleId, reason: string): Verdict => ({ allowed: false, rule, reason });

/** Zakaz ma pierwszeństwo przed zgodą. Przy kilku zakazach liczy się pierwszy na liście, więc kolejność jest jawna. */
export function resolve(verdicts: readonly [Verdict, ...Verdict[]]): Verdict {
  return verdicts.find((v) => !v.allowed) ?? verdicts[0];
}

/** Zdarzenie wewnątrz jednego kroku symulacji. */
export interface Moment {
  readonly time: number;
  /** Mniejsza liczba ma pierwszeństwo przy tej samej chwili: najpierw zakazy, potem pomiary, na końcu korzyści. */
  readonly priority: number;
  readonly driverId: string;
}

/** Kolejność zdarzeń: chwila, pierwszeństwo, a przy pełnym remisie identyfikator, nigdy miejsce w tablicy. */
export function compareMoments(a: Moment, b: Moment): number {
  if (a.time !== b.time) return a.time - b.time;
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.driverId < b.driverId ? -1 : a.driverId > b.driverId ? 1 : 0;
}
