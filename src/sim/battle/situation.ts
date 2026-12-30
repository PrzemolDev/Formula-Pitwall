/**
 * Sytuacja w wyścigu oczami kierowcy: ile zostało do mety, czy zaraz zjeżdża do boksu i w jakim stanie są jego opony.
 * Zmienia tylko to, jak pewna musi być okazja. Nie rusza tempa gracza, zjazdu ani zasad bezpieczeństwa.
 */
import { BATTLE, type Tempo } from '../params.ts';

export interface Situation {
  /** Metry do mety. */
  readonly toFinish: number;
  /** Metry do zjazdu, który gracz zaplanował na to okrążenie, albo null. */
  readonly toBox: number | null;
  /** Kondycja własnych opon (0..1). */
  readonly wear: number;
  /** O ile °C własne opony są cieplejsze niż dolna granica ich okna; ujemne: są zimne. */
  readonly heat: number;
}

/**
 * O ile metrów pewniejsza musi być okazja; ujemne: kierowca bierze ją wcześniej, bo następnej może nie być.
 * needed: metry do końca najbliższego zakrętu. length: długość okrążenia. chased: ktoś jedzie tuż za nim.
 */
export function caution(s: Situation, tempo: Tempo, needed: number, length: number, chased: boolean): number {
  let more = 0;
  // zaraz zjeżdża: zdobyta pozycja i tak przepadłaby w alei
  if (s.toBox !== null && s.toBox < needed + BATTLE.boxNear) more += BATTLE.boxCaution;
  if (s.wear < BATTLE.wornOut) more += BATTLE.wornCaution;
  if (chased) more += BATTLE.chasedCaution;
  // „Oszczędzaj” nie zmienia się w walkę nawet na ostatnim okrążeniu
  if (tempo === 'save') return more;
  if (s.toFinish < length) more -= BATTLE.lastLap;
  else if (s.toFinish < 2 * length) more -= BATTLE.lastLap / 2;
  return more;
}

/** Ile jest warte czekanie na następny zakręt: nic, gdy meta wypada przed nim. */
export const laterWorth = (s: Situation | null, toNext: number): number =>
  s && (s.toFinish < toNext || (s.toBox !== null && s.toBox < toNext)) ? 0 : BATTLE.waitWorth;
