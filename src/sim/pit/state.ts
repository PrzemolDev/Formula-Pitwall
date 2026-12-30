/** Stan alei w wyścigu. Same zwykłe obiekty, więc przechodzą przez sieć i zapis bez tłumaczenia. */
import type { Compound } from '../params.ts';
import type { PassKind } from '../../rules/stewards.ts';
import type { Stop } from './crew.ts';

export type { Compound } from '../params.ts';
export type { Tyres } from '../tyres.ts';

/** Wezwanie do boksu: na końcu którego okrążenia i po jakie opony. */
export interface BoxOrder {
  readonly compound: Compound;
  readonly lap: number;
  /** Zjazd tylko po karę: opony zostają te same. */
  readonly penalty?: PassKind;
  /** Nowe przednie skrzydło: wybór gracza. Bez niego decyduje opłacalność w chwili postoju. */
  readonly wing?: boolean;
  /** Przy samym wjeździe drogę zajął rywal. Znika razem z tym zjazdem. */
  readonly blocked?: boolean;
}

/** Odcinek ruchu w bok: łagodne przejście z w0 w miejscu u0 do w1 w miejscu u1. */
export interface Shift {
  readonly u0: number;
  readonly w0: number;
  readonly u1: number;
  readonly w1: number;
}

/**
 * in: jedzie na stanowisko; queue: czeka, aż zwolni je drugie auto zespołu; stop: stoi u mechaników;
 * out: ma za sobą postój albo przejeżdża bez niego.
 */
export type PitPhase = 'in' | 'queue' | 'stop' | 'out';

export interface PitState {
  /** Metry wzdłuż alei i w bok od osi szybkiego pasa, dodatnie w stronę garaży, oraz nachylenie toru jazdy. */
  readonly u: number;
  readonly w: number;
  readonly slope: number;
  readonly phase: PitPhase;
  readonly shift: Shift;
  /** Numer stanowiska zespołu. */
  readonly box: number;
  /** Opony do założenia albo null, gdy auto tylko przejeżdża. */
  readonly compound: Compound | null;
  /** Kara odbywana w tym przejeździe; null przy zwykłym zjeździe po opony. */
  readonly penalty: PassKind | null;
  /** Wybór gracza, czy wymienić przednie skrzydło; null: decyduje opłacalność. */
  readonly wing: boolean | null;
  /** Krok wjazdu i pierwszy krok, w którym auto stanęło w kolejce do stanowiska. */
  readonly entered: number;
  readonly queued: number | null;
  /** Ogranicznik prędkości jest włączony. */
  readonly limiter: boolean;
  /** Bieżący albo zakończony postój. */
  readonly stop: Stop | null;
  /** Postój trwa, ale nadjeżdża to auto. */
  readonly holdFor: string | null;
  /** Miejsce w wyścigu przy wjeździe. */
  readonly place: number;
}

/** Zakończony przejazd przez aleję. Czasy w sekundach. */
export interface PitRecord {
  readonly lap: number;
  readonly compound: Compound | null;
  readonly entered: number;
  readonly left: number;
  /** Praca mechaników, kara, czekanie na wolną drogę, czekanie w kolejce i cały postój od zatrzymania do ruszenia. */
  readonly service: number;
  readonly penalty: number;
  readonly hold: number;
  readonly queue: number;
  readonly standing: number;
  /** Od wjazdu do wyjazdu i o ile dłużej niż przewidywany przejazd torem między tymi samymi miejscami. */
  readonly lane: number;
  readonly loss: number;
  readonly placeBefore: number;
  readonly placeAfter: number;
  readonly retry: boolean;
  readonly pass: PassKind | null;
  /** Założono nowe przednie skrzydło. */
  readonly wing: boolean;
}
