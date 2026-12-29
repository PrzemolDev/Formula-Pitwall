/**
 * Zwód: jeden płynny ruch na wewnętrzną przed mocnym hamowaniem. Kierowca pokazuje się obok i patrzy, co zrobi rywal.
 * Gdy ten zjedzie bronić, zostaje szerokie wejście; gdy nie zareaguje, nadal możliwy jest prawdziwy atak.
 */
import type { ZoneAhead } from '../corners.ts';
import { BATTLE } from '../params.ts';

export interface Feint {
  readonly rivalId: string;
  readonly zone: number;
  /** Położenie rywala w bok, licząc od linii wyścigowej w stronę wewnętrznej, w chwili rozpoczęcia zwodu. */
  readonly from: number;
  readonly since: number;
  /** Rywal zareagował albo kierowca sam wrócił: drugiego zwodu w tej strefie nie będzie. */
  readonly over: boolean;
}

/** Czy to miejsce i chwila na zwód: mocne hamowanie, dość czasu na powrót, odpowiedni odstęp. */
export const feintTime = (z: ZoneAhead, speed: number, slowest: number, gap: number, closing: number): boolean =>
  speed - slowest > BATTLE.feintBraking &&
  z.toBrake > speed * BATTLE.feintLast &&
  z.toBrake < speed * BATTLE.feintFirst &&
  gap > BATTLE.feintNear &&
  gap < BATTLE.feintFar &&
  closing > BATTLE.feintClosing;

/** Czy rywal wyraźnie przesunął się w stronę wewnętrznej od początku zwodu. */
export const answered = (f: Feint, now: number): boolean => now - f.from > BATTLE.feintAnswer;
