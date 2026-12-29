/**
 * Kiedy wolno użyć Boosta. Czysta funkcja na faktach z symulacji: ta sama dla gracza, dla rywala prowadzonego przez
 * grę i dla podpowiedzi na ekranie. To zasady gry, a nie artykuły FIA.
 */
import { allow, forbid, resolve, type Verdict } from './types.ts';

export interface BoostFacts {
  /** Światła jeszcze nie zgasły. */
  readonly waiting: boolean;
  /**
   * Start: auto nie wyszło jeszcze z pierwszego zakrętu. Bez tego zakazu prowadzący zawsze tracił miejsce, zanim
   * zdążył coś zrobić: impulsów starcza każdemu, a cień na długiej prostej pomaga tylko tym z tyłu.
   */
  readonly opening: boolean;
  /** Auto minęło metę albo jest wycofane. */
  readonly done: boolean;
  readonly inPits: boolean;
  readonly burst: boolean;
  /** Wyjazd poza tor albo obrót. */
  readonly loose: boolean;
  /** VSC albo Safety Car. */
  readonly neutral: boolean;
  /** Żółta flaga w tym miejscu. */
  readonly yellow: boolean;
  /** Kierowca hamuje albo zaraz zacznie. */
  readonly braking: boolean;
  /** Jest już w skręcie i jeszcze z niego nie wyszedł. */
  readonly turning: boolean;
}

/** Warunki, przy których impuls może trwać. Złamanie któregokolwiek go przerywa. */
export function boostAllowed(f: BoostFacts): Verdict {
  return resolve([
    allow('ERS-02'),
    f.waiting ? forbid('ERS-02', 'czekaj na start') : allow('ERS-02'),
    f.opening ? forbid('ERS-02', 'po 1. zakręcie') : allow('ERS-02'),
    f.done ? forbid('ERS-02', 'koniec jazdy') : allow('ERS-02'),
    f.inPits ? forbid('ERS-02', 'nie w alei') : allow('ERS-02'),
    f.burst ? forbid('ERS-02', 'pęknięta opona') : allow('ERS-02'),
    f.loose ? forbid('ERS-02', 'ratuję auto') : allow('ERS-02'),
    f.neutral ? forbid('ERS-03', 'neutralizacja') : allow('ERS-03'),
    f.yellow ? forbid('ERS-03', 'żółta flaga') : allow('ERS-03'),
    f.turning ? forbid('ERS-02', 'najpierw zakręt') : allow('ERS-02'),
    f.braking ? forbid('ERS-02', 'zaraz hamowanie') : allow('ERS-02'),
  ]);
}

/** Nowy impuls: warunki jazdy, a potem zapas na cały impuls. */
export function boostVerdict(f: BoostFacts & { readonly enough: boolean }): Verdict {
  const now = boostAllowed(f);
  return now.allowed && !f.enough ? forbid('ERS-01', 'za mało energii') : now;
}
