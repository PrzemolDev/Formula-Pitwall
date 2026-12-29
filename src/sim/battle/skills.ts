/**
 * Umiejętności kierowcy i dziennik jego decyzji. W grze działają zawsze wszystkie umiejętności; pojedyncze wyłącza się
 * tylko w pomiarach i testach, żeby porównać jazdę z nią i bez niej. Dziennik jest narzędziem programisty: wyścig
 * niczego z niego nie czyta, a bez odbiorcy nic nie powstaje.
 */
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

/** Odbiorca dziennika: podgląd w trybie programisty albo skrypt pomiarowy. */
export const NOTEBOOK: { write: ((decision: Decision) => void) | null } = { write: null };
