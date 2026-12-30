/**
 * Jazda w kolejce za Safety Carem: dogrzewanie opon łagodnymi skrętami, przerwy i spokojne odbudowanie odstępu.
 *
 * Każdy kierowca sam wybiera chwilę, długość serii i zakres ruchu: z temperatury swoich opon, charakteru i miejsca wokół.
 * Nie ma wspólnego zegara. Ruch jest zwykłą zmianą położenia w bok, więc opony, skręt kół i nadwozie wynikają z tego, co
 * auto naprawdę robi: samo zygzakowanie nie daje żadnej premii.
 */
import { chance } from '../pit/crew.ts';
import { COLUMN } from '../params.ts';
import type { Traits } from './traits.ts';

/** rest: jedzie prosto, gap: odbudowuje odstęp, sway: skręca, back: wraca na swój tor jazdy. */
export type ColumnPhase = 'rest' | 'gap' | 'sway' | 'back';
/** Dlaczego kierowca właśnie nie dogrzewa opon albo przerwał serię. */
export type ColumnReason =
  | 'opony ciepłe'
  | 'zakręt'
  | 'aleja'
  | 'mało miejsca'
  | 'auto obok'
  | 'poprzednik hamuje'
  | 'przeszkoda'
  | 'ulewa'
  | 'koniec kolejki'
  | 'przerwa';

export interface Column {
  readonly phase: ColumnPhase;
  /** Od kiedy trwa ta część i do kiedy. */
  readonly since: number;
  readonly until: number;
  /** Odsunięcie od toru jazdy na początku i na końcu tej części (m). */
  readonly from: number;
  readonly to: number;
  /** Ile skrętów jeszcze zostało w tej serii i ile serii już było. */
  readonly left: number;
  readonly count: number;
}
export const NO_COLUMN: Column = { phase: 'rest', since: -100, until: -100, from: 0, to: 0, left: 0, count: 0 };

/** Odsunięcie w tej chwili: rusza i kończy się łagodnie. */
export function swayAt({ from, to, since, until }: Column, now: number): number {
  if (now >= until) return to;
  if (now <= since) return from;
  const t = (now - since) / (until - since);
  return from + (to - from) * t * t * (3 - 2 * t);
}

/** Zamiar na jedną serię. */
export interface Series {
  readonly wait: number;
  /** Ile sekund po wyjściu na prostą zaczyna. */
  readonly delay: number;
  readonly swings: number;
  readonly reach: number;
  readonly swing: number;
  /** Najpierw tyle sekund odbudowuje odstęp; 0: od razu zaczyna. */
  readonly gap: number;
  readonly side: -1 | 1;
}

/** Każda seria kierowcy jest inna, ale w powtórce wyścigu zawsze taka sama. heat: ile °C ponad dolną granicę okna opon. */
export function series(driverId: string, count: number, heat: number, traits: Traits): Series {
  const r = (what: string): number => chance(`${driverId}:${count}:${what}`);
  const { waitLeast, waitMost, reachLeast, reachMost, swingLeast, swingMost, gapTime, gapOften } = COLUMN;
  // im zimniejsze opony, tym krótsza przerwa i dłuższa seria
  const need = Math.min(1, Math.max(0, (COLUMN.wantBelow - heat) / COLUMN.wantRange));
  const bold = traits.aggression / 2;
  const swings = 2 + Math.round(r('ile') * 0.9 + need * 0.6 + bold * 0.5);
  return {
    wait: (waitLeast + (waitMost - waitLeast) * r('kiedy')) * (1.5 - need) * (1 - bold / 2),
    delay: COLUMN.delay * r('zwłoka'),
    swings: Math.min(COLUMN.swingsMost, Math.max(2, swings)),
    reach: reachLeast + (reachMost - reachLeast) * Math.min(1, Math.max(0, r('zakres') * 0.8 + 0.1 + bold * 0.3)),
    swing: swingLeast + (swingMost - swingLeast) * r('tempo'),
    gap: r('odstęp') < gapOften + traits.racecraft * 0.3 ? gapTime * (0.7 + 0.6 * r('jak długo')) : 0,
    side: r('strona') < 0.5 ? -1 : 1,
  };
}

/** Ile sekund potrwa cała seria razem z powrotem: na tylu metrach droga musi być wolna i prosta. */
export const seriesTime = ({ swings, swing }: Series): number => swings * swing + COLUMN.back;
