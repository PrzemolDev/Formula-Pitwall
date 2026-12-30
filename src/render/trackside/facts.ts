/** To, co otoczenie toru wie o wyścigu. Zwykłe dane z lokalnego stanu gry: nic nie jest dosyłane przez sieć. */
import { NO_CROWD, type CrowdFacts } from '../life/pulse.ts';
import { NO_FLAGS, type FlagFacts } from './signals.ts';

export interface Entry {
  readonly id: string;
  readonly number: number;
  readonly code: string;
  readonly color: string;
  /** Miejsce na torze (m od linii startu) do kropki na mapie. */
  readonly s: number;
  /** Strata do poprzedzającego auta (s) albo null, gdy nie da się jej podać. */
  readonly gap: number | null;
  readonly pit: boolean;
  readonly finished: boolean;
}

export interface Fight {
  readonly ahead: string;
  readonly behind: string;
  /** Pozycja, o którą walczą. */
  readonly position: number;
  /** Odstęp w sekundach. */
  readonly gap: number;
}

export interface TracksideFacts {
  readonly trackName: string;
  readonly time: number;
  readonly phase: 'countdown' | 'racing' | 'finished';
  /** Liczba zapalonych świateł startowych, 0-5. */
  readonly lights: number;
  readonly lap: number;
  readonly laps: number;
  readonly flags: FlagFacts;
  /** Kolejność w wyścigu, a przed startem ustawienie na polach. */
  readonly order: readonly Entry[];
  readonly fight: Fight | null;
  /** Ostatnia zmiana pozycji po manewrze. */
  readonly swap: { readonly winner: string; readonly loser: string; readonly position: number } | null;
  /** Ostatni komunikat dyrekcji: gdzie i kto. */
  readonly incident: { readonly corner: string; readonly cars: readonly string[]; readonly note: string } | null;
  /** Zwycięzca minął metę. Wyniki są wstępne, dopóki trwa wyścig innych aut albo rozpatrywanie zdarzenia. */
  readonly result: { readonly provisional: boolean } | null;
  readonly exitOpen: boolean;
  /** Dyrekcja nie pozwala teraz używać DRS, na przykład na pierwszych okrążeniach albo w ulewie. */
  readonly drsClosed: boolean;
  /** Potwierdzone zmiany pozycji, meta i czas ciszy po wypadkach, z czasu symulacji. */
  readonly crowd: CrowdFacts;
}

export const NO_FACTS: TracksideFacts = {
  trackName: '',
  time: 0,
  phase: 'countdown',
  lights: 0,
  lap: 0,
  laps: 0,
  flags: NO_FLAGS,
  order: [],
  fight: null,
  swap: null,
  incident: null,
  result: null,
  exitOpen: true,
  drsClosed: false,
  crowd: NO_CROWD,
};
