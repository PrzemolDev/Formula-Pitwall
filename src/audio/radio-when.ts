/**
 * Wspólne części radia: ważność zdań, warunki, przy których wolno je powiedzieć, i to, czego reguły potrzebują od kolejki.
 * Samą rozmowę prowadzi radio.ts, a reguły są w radio-race.ts (wyścig) i radio-session.ts (trening i kwalifikacje).
 */
import type { LineId, RadioFacts, RadioMode } from './radio.ts';

/**
 * Ważność: uwagi i pogawędki, wiadomości o rywalu, polecenia i decyzje, zagrożenie. Zmiana pozycji jest ważniejsza niż opis
 * samej walki. Uwaga czeka na dłuższą ciszę, więc nowe kwestie nie zagadują jazdy.
 */
export const CHAT = 0.5;
export const RIVAL = 1;
export const PLACE = 1.5;
export const ORDER = 2;
export const DANGER = 3;

export type Valid = (f: RadioFacts) => boolean;
/** Odpowiedź: gotowe zdanie albo wybór w chwili, gdy ma paść, bo sytuacja mogła się już zmienić. */
export type Reply = LineId | ((f: RadioFacts) => LineId | null);

export interface Extra {
  readonly rank?: number;
  /** Ile sekund wyścigu zdanie może czekać. */
  readonly wait?: number;
  readonly valid?: Valid;
  /** Ostrzeżenie o ataku nie czeka, aż radio odpocznie po poprzednim zdaniu. */
  readonly now?: boolean;
  /** Światło na stanowisku nie czeka na koniec zdania: to przerywa każde inne. */
  readonly cut?: boolean;
  readonly reply?: Reply;
  /** Odpowiedź słychać także w trybie standardowym. */
  readonly answered?: boolean;
  /** Zdanie tylko do pełnych rozmów. */
  readonly full?: boolean;
  /** Wolno je powiedzieć na okrążeniu pomiarowym. */
  readonly hot?: boolean;
  /** Temat i czas, przez który nie wraca (s). */
  readonly topic?: string;
  readonly rest?: number;
  readonly tip?: string;
}

/** To, co reguły mogą zrobić z kolejką radia. */
export interface Desk {
  readonly mode: RadioMode;
  add(id: LineId, x?: Extra): void;
  /** Kolejny wariant zdania, żeby to samo nie padało dwa razy z rzędu. */
  next(...ids: readonly [LineId, ...LineId[]]): LineId;
  /** Prawda co n-ty raz: kierowca czasem odpowiada, a czasem milczy. */
  often(what: string, n: number): boolean;
}

export const racing: Valid = (f) => !f.finished;
export const moving: Valid = (f) => !f.finished && !f.trouble;
/** Nic pilniejszego się nie dzieje: przy fladze, neutralizacji i kłopotach nie mówi się o wyprzedzaniu. */
export const clear: Valid = (f) => !f.finished && !f.trouble && !f.yellow && !f.neutral;
/** Spokojna jazda po torze: wtedy wolno rozmawiać o tempie i oponach. */
export const calm: Valid = (f) => clear(f) && !f.inPit && f.toStart === 0;
export const attacking = ({ intent }: RadioFacts, rival: string): boolean =>
  intent?.rivalId === rival && (intent.mode === 'attack' || intent.mode === 'beside');
export const before = (f: RadioFacts, a: string, b: string): boolean => f.order.indexOf(a) < f.order.indexOf(b);

/** Rywal o tyle miejsc przed graczem (na minusie za nim) albo pusty tekst. */
export const near = ({ order, me }: RadioFacts, places: number): string => order[order.indexOf(me) - places] ?? '';
/** Ten sam rywal jest nadal bezpośrednio z przodu albo z tyłu, nie dalej niż tyle sekund. */
export const still =
  (rival: string, places: 1 | -1, most: number): Valid =>
  (f) =>
    calm(f) && near(f, places) === rival && ((places > 0 ? f.ahead : f.behind) ?? 99) < most;
