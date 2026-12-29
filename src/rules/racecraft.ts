/** Przepisy walki o pozycję: prawo do miejsca w zakręcie i granice obrony. */
import { FIA, GAME } from './fia2025.ts';
import { allow, forbid, resolve, type Verdict } from './types.ts';

/** Fakty o aucie, które jest z tyłu pary, w chwili wejścia w zakręt albo na jego szczycie. */
export interface RoomFacts {
  /** O ile metrów środek tego auta jest przed środkiem rywala; ujemne, gdy jest za nim. */
  readonly lead: number;
  readonly inside: boolean;
  /** Prędkość auta podzielona przez prędkość dozwoloną na jego torze jazdy. */
  readonly speedRatio: number;
  /** Czy auto jedzie swoim torem jazdy i zmieści się w granicach toru. */
  readonly withinTrack: boolean;
  /** Czy auto było już obok pasa rywala, zanim zaczęło się hamowanie. */
  readonly settled: boolean;
  /** Ile aut jedzie obok siebie razem z tym. */
  readonly abreast: number;
  /** Czy rywal ma to auto właśnie zdublować. */
  readonly beingLapped: boolean;
}

/** Oś przy lusterku (po wewnętrznej) albo przed osią rywala (po zewnętrznej). */
export const leadNeeded = (inside: boolean): number => (inside ? GAME.mirror - GAME.frontAxle : 0);

/**
 * Czy autu z tyłu należy się miejsce w zakręcie. Położenie osi jest warunkiem koniecznym, ale nie wystarcza:
 * auto musi też jechać pod kontrolą, zmieścić się w torze i nie wpaść w ostatniej chwili.
 */
export function roomVerdict(f: RoomFacts): Verdict {
  const rule = f.inside ? 'WALKA-01' : 'WALKA-02';
  const need = leadNeeded(f.inside);
  // wytyczne mówią „co najmniej przy lusterku” po wewnętrznej i „przed osią” po zewnętrznej
  const alongside = f.inside ? f.lead >= need : f.lead > need;
  const check = (ok: boolean, reason: string): Verdict => (ok ? allow(rule) : forbid(rule, reason));
  return resolve([
    allow(rule, f.inside ? 'oś przy lusterku rywala' : 'oś przed osią rywala'),
    f.beingLapped ? forbid('WALKA-11', 'przepuszcza auto z przodu') : allow('WALKA-11'),
    f.abreast > GAME.abreastInCorner ? forbid('WALKA-03', 'nie ma miejsca dla trzeciego auta') : allow('WALKA-03'),
    check(alongside, f.inside ? 'za daleko przed zakrętem' : 'rywal był z przodu po wewnętrznej'),
    check(f.settled, 'za późno zaczął manewr'),
    check(f.speedRatio <= GAME.controlledEntry, 'za szybko na wejściu'),
    check(f.withinTrack, 'nie zmieści się w torze'),
  ]);
}

/** Fakty o kierowcy, który chce się bronić. */
export interface DefenceFacts {
  /** Ile razy zmienił już kierunek w obronie na tej prostej. */
  readonly moves: number;
  readonly braking: boolean;
  /** Czy rywal jest już obok tego auta. */
  readonly alongside: boolean;
  /** Czas (s) do najbliższego auta z tyłu albo null, gdy nikogo tam nie ma. */
  readonly gapBehind: number | null;
  readonly beingLapped: boolean;
}

/**
 * Czy wolno włączyć obronę: ktoś musi atakować, nie może to być auto, które dubluje, i musi zostać czas na ruch.
 * Pierwszy zakaz z listy staje się powodem, który widzi gracz.
 */
export function defenceVerdict(f: DefenceFacts): Verdict {
  return resolve([
    allow('WALKA-05'),
    f.beingLapped ? forbid('WALKA-11', 'musisz przepuścić auto, które dubluje') : allow('WALKA-11'),
    f.gapBehind === null || f.gapBehind > GAME.defenceGap
      ? forbid('WALKA-05', 'nikt nie jedzie blisko za Tobą')
      : allow('WALKA-05'),
    f.alongside ? forbid('WALKA-06', 'rywal jest już obok') : allow('WALKA-06'),
    f.braking ? forbid('WALKA-07', 'za późno, już hamujesz') : allow('WALKA-07'),
    f.moves >= FIA.defensiveMoves ? forbid('WALKA-05', 'jeden ruch obronny już był') : allow('WALKA-05'),
  ]);
}

/** Czy broniące się auto może teraz zmienić tor jazdy. */
export function moveVerdict(f: DefenceFacts): Verdict {
  return resolve([
    allow('WALKA-05'),
    f.braking ? forbid('WALKA-07', 'nie wolno zmieniać kierunku podczas hamowania') : allow('WALKA-07'),
    f.alongside ? forbid('WALKA-06', 'rywal jest już obok') : allow('WALKA-06'),
    f.moves >= FIA.defensiveMoves ? forbid('WALKA-05', 'jeden ruch obronny już był') : allow('WALKA-05'),
  ]);
}
