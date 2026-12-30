/**
 * Umiejętności kierowcy i dziennik jego decyzji. W grze działają zawsze wszystkie umiejętności; pojedyncze wyłącza się
 * tylko w pomiarach i testach, żeby porównać jazdę z nią i bez niej. Dziennik jest narzędziem programisty: wyścig
 * niczego z niego nie czyta, a bez odbiorcy nic nie powstaje.
 */
import type { ColumnPhase, ColumnReason } from './column.ts';
import type { LaneId } from '../track.ts';
import type { Tempo } from '../params.ts';

export const SKILLS = {
  /** 4: ocena dwóch zakrętów naprzód. */
  plan: true,
  /** 5: walka dwóch innych aut jako okazja. */
  pack: true,
  /** 6: obrona wybierana według skutku, z kontrą. */
  guard: true,
  /** 7: chwilowa słabość rywala. */
  weakness: true,
  /** 1: pamięć zachowań rywala. */
  memory: true,
  /** 2: zwód. */
  feint: true,
  /** 3: presja. */
  pressure: true,
  /** 8: sytuacja w wyścigu. */
  situation: true,
  /** 9: woda na torze. */
  rain: true,
  /** Nagłe hamowanie aut na prostej: wczesne zwolnienie i wolna strona. */
  hazard: true,
  /** Za rywalem na innym śladzie: własna linia i wyjście zamiast pozornej jazdy obok. */
  patience: true,
  /** Za Safety Carem: dogrzewanie opon i odbudowanie odstępu. */
  column: true,
  /** Zaczynanie ataku. Bez tego kierowca dalej unika kontaktu, trzyma odstęp i broni się. */
  attack: true,
};

export type Skill = keyof typeof SKILLS;
/** Kierowcy, którym w pomiarze odebrano umiejętność. W grze ta lista jest pusta. */
export const WITHOUT = new Map<Skill, ReadonlySet<string>>();
export const able = (driverId: string, skill: Skill): boolean =>
  SKILLS[skill] && !(WITHOUT.size > 0 && WITHOUT.get(skill)?.has(driverId));

/** Rozważana możliwość: tor, spodziewany wynik i powód odrzucenia, jeśli nie została wybrana. */
export interface Option {
  readonly name: string;
  readonly lane: LaneId;
  /** Spodziewana przewaga nad rywalem przed następnym hamowaniem (m) i szansa, że auto będzie wtedy z przodu. */
  readonly lead: number;
  readonly chance: number;
  readonly out?: string;
}

export interface Decision {
  readonly time: number;
  readonly driverId: string;
  readonly corner: string;
  readonly tempo: Tempo;
  readonly rivalId: string;
  /** Co kierowca widział: odstęp (m), zbliżanie (m/s), tor i hamowanie rywala. */
  readonly seen: { readonly gap: number; readonly closing: number; readonly lane: LaneId; readonly braking: boolean };
  readonly options: readonly Option[];
  readonly choice: string;
  readonly why: string;
}

/**
 * Dlaczego kierowca hamuje w tym kroku:
 *  zakręt      własny plan na zakręt albo granica przyczepności na torze jazdy,
 *  przepis     żółta flaga, neutralizacja, oddanie pozycji, niebieska flaga, zjazd do boksu albo meta,
 *  zagrożenie  decyzja kierowcy: auta z przodu nagle hamują i zwalnia wcześniej, niż musi,
 *  odstęp      zwykła jazda za autem z przodu,
 *  ratunek     ochrona przed zderzeniem: brak miejsca, stojące auto albo hamulec blisko granicy,
 *  opony       wynosi go na zewnątrz i musi oddać prędkość.
 * Szarpnięcie, którego tu nie ma, jest tylko w obrazie, na przykład przez opóźnienie sieci.
 */
export type BrakeCause = 'zakręt' | 'przepis' | 'zagrożenie' | 'odstęp' | 'ratunek' | 'opony';
export interface Braking {
  readonly time: number;
  readonly driverId: string;
  readonly cause: BrakeCause;
  /** Auto, z powodu którego hamuje. */
  readonly rivalId: string | null;
  /** Siła hamowania (m/s²), prędkość (m/s) i ile z hamulca, który dają opony, jest w użyciu. */
  readonly force: number;
  readonly speed: number;
  readonly share: number;
}

/** Odbiorcy dziennika: podgląd w trybie programisty albo skrypt pomiarowy. */
/** Zmiana zachowania w kolejce za Safety Carem. */
export interface ColumnNote {
  readonly time: number;
  readonly driverId: string;
  readonly phase: ColumnPhase;
  readonly why: ColumnReason | '';
}

export const NOTEBOOK: {
  column: ((note: ColumnNote) => void) | null;
  write: ((decision: Decision) => void) | null;
  brakes: ((braking: Braking) => void) | null;
} = { write: null, brakes: null, column: null };
