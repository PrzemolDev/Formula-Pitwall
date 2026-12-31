/**
 * Obraz toru z początku kroku. Wszyscy kierowcy decydują na podstawie tego samego obrazu, a nowe położenia
 * zapisujemy dopiero po wszystkich decyzjach. Dlatego kolejność aut w tablicy nie daje nikomu przewagi.
 */
import type { Tempo } from './params.ts';
import type { LaneId } from './track.ts';
import type { Mode } from './types.ts';

/** Safety Car nie ma kierowcy z listy startowej, tylko ten stały znak. */
export const SAFETY_CAR_ID = '#sc';

export interface Seen {
  readonly driverId: string;
  readonly distance: number;
  readonly lateral: number;
  readonly lateralSpeed: number;
  readonly speed: number;
  readonly acceleration: number;
  /** Polecenie gracza. Kierowca zna je tylko we własnym aucie, o rywalu wolno mu wiedzieć tylko to, co w `shown`. */
  readonly tempo: Tempo;
  /** Tempo, jakie widać z zewnątrz: auto z poważną szkodą jedzie ostrożnie, każde inne ocenia się jak Normalnie. */
  readonly shown: Tempo;
  readonly pace: number;
  /** Przyczepność opon: 1 to nowa pośrednia opona we właściwej temperaturze. */
  readonly grip: number;
  /** Najwięcej wody (0..1) na drodze, na której auto może teraz hamować. Tylko przy zmiennej pogodzie. */
  readonly water?: number;
  readonly lane: LaneId;
  readonly mode: Mode;
  readonly rivalId: string | null;
  readonly finished: boolean;
  /** Auto poza kontrolą kierowcy: strona, na którą zjeżdża, albo 0. */
  readonly loose: -1 | 0 | 1;
  readonly drs: boolean;
  /**
   * Skutek zablokowanego koła dla hamulca i dla skrętu oraz uślizgu tyłu (0..1): kierowca czuje je tylko we własnym
   * aucie.
   */
  readonly lock: number;
  readonly scrub: number;
  readonly slip: number;
  /** Zwalnia, żeby oddać pozycję, więc wolno je minąć. */
  readonly givingBack: boolean;
  /** Safety Car: nie jest rywalem, tylko prowadzi stawkę. */
  readonly official?: true;
  /**
   * Trening i kwalifikacje: auto nie walczy teraz o czas (calm), ustępuje na tę stronę (lets) i zostawiło już wolną linię
   * wyścigową (open). W wyścigu tych pól nie ma.
   */
  readonly calm?: true;
  readonly lets?: -1 | 1;
  readonly open?: boolean;
  /** Położenie w poprzek toru, na którym chce zostać minięte (m). */
  readonly place?: number;
  /** Położenie sprzed chwili reakcji kierowcy, najstarsze na końcu. */
  readonly trail: readonly Trace[];
  /**
   * To samo auto oczami innych kierowców: bez polecenia tempa, zamiaru, prawdziwego stanu opon i toru, na który dopiero
   * zamierza zjechać. Kierowca patrzy na rywali tylko przez ten obraz. Bez niego auto nie ma nic do ukrycia (Safety Car).
   */
  readonly outside?: Seen;
}

export interface Trace {
  readonly distance: number;
  readonly speed: number;
  readonly acceleration: number;
}

/** Odległość wzdłuż pętli toru od a do b, od minus pół okrążenia do pół okrążenia. Dodatnia, gdy b jest z przodu. */
export function around(a: number, b: number, length: number): number {
  let d = (b - a) % length;
  if (d > length / 2) d -= length;
  else if (d < -length / 2) d += length;
  return d;
}
