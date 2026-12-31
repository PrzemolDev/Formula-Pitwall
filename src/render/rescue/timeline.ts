/**
 * Przebieg pracy służb przy rozbitym aucie. Czysta funkcja czasu wyścigu: chwila, w której auto stanęło, i chwila, w
 * której dyrekcja uzna miejsce za czyste, przychodzą z symulacji. Dlatego obraz kończy się dokładnie razem z nią, u
 * każdego gracza jest taki sam, a powtórkę można przewijać w obie strony. Ustawienia grafiki niczego tu nie zmieniają.
 */
export interface RescueClock {
  /** Sekundy od chwili, w której dyrekcja zobaczyła stojące auto. */
  readonly since: number;
  /** Sekundy do chwili, w której auta już nie ma. Null: służby czekają za bandą na zebranie stawki. */
  readonly left: number | null;
  /** Sekundy od zabrania auta albo null, dopóki stoi. */
  readonly gone: number | null;
}

/** Wóz i porządkowi dojeżdżają za bandą w tyle sekund. */
export const ARRIVE = [0.4, 5.2] as const;
/** Praca przy aucie zaczyna się tyle sekund przed jego zabraniem. */
export const WORK = 12;
/** Wóz odjeżdża, a ludzie wracają na posterunek w tyle sekund od zabrania auta. */
export const LEAVE = 9;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const ramp = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Wszystkie wartości od 0 do 1. */
export interface RescueStage {
  /** Droga wozu i ludzi za bandą: 0 daleko, 1 naprzeciw auta. */
  readonly arrive: number;
  /** Przejście przez bandę: 0 za nią, 1 przy aucie. */
  readonly cross: number;
  /** Ramię dźwigu: 0 złożone, 1 nad autem. */
  readonly reach: number;
  /** Hak: 0 pod ramieniem, 1 przy aucie. */
  readonly hook: number;
  readonly lift: number;
  /** Obrót z autem nad platformę wozu. */
  readonly swing: number;
  readonly lower: number;
  /** Plandeka nad platformą: 1 zasłania auto w całości, więc wtedy może zniknąć. */
  readonly cover: number;
  /** Ramię wraca na wóz. */
  readonly stow: number;
  /** Zbieranie odłamków. */
  readonly sweep: number;
  readonly leave: number;
  /** Osłona w ciasnym miejscu: ściany parawanu i jego dach. */
  readonly walls: number;
  readonly roof: number;
  /** Auto jest w całości zasłonięte i nie ma go już na jezdni. */
  readonly hidden: boolean;
}

export function rescueStage({ since, left, gone }: RescueClock): RescueStage {
  // t biegnie przez zero w chwili zabrania auta
  const t = gone ?? (left === null ? -Infinity : -left);
  const between = (from: number, to: number): number => ramp(from, to, t);
  return {
    arrive: ramp(ARRIVE[0], ARRIVE[1], since),
    cross: Math.min(between(-12, -10), 1 - between(-3, -0.6)),
    reach: between(-11.8, -9.6),
    hook: Math.min(between(-10, -8.8), 1 - between(-1.3, -0.7)),
    lift: between(-8.2, -5.8),
    swing: between(-6, -3),
    lower: between(-3.1, -1.4),
    cover: between(-1.2, 0),
    stow: between(0, 2.4),
    sweep: between(-8, -3.4),
    leave: between(1.4, LEAVE),
    walls: Math.min(between(-10, -8.4), 1 - between(-2.4, -0.8)),
    roof: Math.min(between(-8.4, -6.8), 1 - between(-4, -2.4)),
    hidden: t >= -5.4,
  };
}
/** Po tylu sekundach od zabrania auta przy torze nie ma już nikogo. */
export const isOver = ({ gone }: RescueClock): boolean => gone !== null && gone >= LEAVE;

/** Porządkowi są już przy aucie i wyłączyli w nim prąd, więc tylne lampy nie świecą. */
export const isSwitchedOff = ({ left, gone }: RescueClock): boolean =>
  gone !== null || (left !== null && left < WORK - 3);
