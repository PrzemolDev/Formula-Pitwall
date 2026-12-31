/** Przepisy DRS: kto dostaje zezwolenie na linii pomiaru i kiedy skrzydło wolno otworzyć. Art. 22.1 regulaminu 2025. */
import { FIA } from './fia2025.ts';
import { allow, forbid, resolve, type Verdict } from './types.ts';

export interface DetectionFacts {
  /** Dokładna strata do auta, które przejechało linię pomiaru bezpośrednio przed tym autem, albo null. */
  readonly gap: number | null;
  /** Czy system działa: dyrekcja może go wyłączyć. */
  readonly enabled: boolean;
  readonly why?: string;
  /** VSC albo Safety Car. */
  readonly neutral: boolean;
  /** Żółta flaga w tej strefie. */
  readonly yellow: boolean;
}

/** Zezwolenie na jedną strefę i jeden przejazd. Porównuje dokładny czas, a nie wartość pokazaną na ekranie. */
export function detectionVerdict(f: DetectionFacts): Verdict {
  return resolve([
    allow('DRS-03', 'strata poniżej 1 s'),
    f.enabled ? allow('DRS-07') : forbid('DRS-07', f.why ?? 'wyłączony przez dyrekcję'),
    f.neutral ? forbid('DRS-02', 'neutralizacja') : allow('DRS-02'),
    f.yellow ? forbid('DRS-07', 'żółta flaga w strefie') : allow('DRS-07'),
    f.gap === null ? forbid('DRS-03', 'brak auta z przodu') : allow('DRS-03'),
    f.gap !== null && !(f.gap < FIA.drsGap) ? forbid('DRS-03', 'za daleko') : allow('DRS-03'),
  ]);
}

export interface OpeningFacts {
  /** Okrążenie, na którym jest to auto. */
  readonly lap: number;
  /** Do końca którego okrążenia system jest dla niego zablokowany. */
  readonly locked: number;
  readonly enabled: boolean;
  readonly why?: string;
  readonly neutral: boolean;
  readonly yellow: boolean;
  /** Zezwolenie z linii pomiaru tej strefy, jeszcze niewykorzystane. */
  readonly granted: boolean;
  /** Dlaczego zezwolenia nie ma. */
  readonly denied: string;
  readonly inZone: boolean;
}

export function openingVerdict(f: OpeningFacts): Verdict {
  return resolve([
    allow('DRS-05'),
    f.enabled ? allow('DRS-07') : forbid('DRS-07', f.why ?? 'wyłączony przez dyrekcję'),
    f.lap > f.locked ? allow('DRS-01') : forbid('DRS-01', `od ${f.locked + 1}. okrążenia`),
    f.neutral ? forbid('DRS-02', 'neutralizacja') : allow('DRS-02'),
    f.yellow ? forbid('DRS-07', 'żółta flaga w strefie') : allow('DRS-07'),
    f.granted ? allow('DRS-03') : forbid('DRS-03', f.denied),
    f.inZone ? allow('DRS-04') : forbid('DRS-04', 'poza strefą'),
  ]);
}
