/**
 * Kwalifikacje i pola startowe: czyste przepisy Formula Pitwall. Fakty (czasy, kary) podaje symulacja, a te funkcje
 * mówią, kto awansuje, kto z jakiego pola rusza i dlaczego. Nie znają toru, zegara ani przeglądarki.
 */

/** Jedna próba czasowa. */
export interface Attempt {
  /** Czas okrążenia (s) i trzy sektory. */
  readonly time: number;
  readonly sectors: readonly number[];
  readonly compound: string;
  /** Chwila sesji, w której czas został uzyskany: przy remisie wyżej jest ten, kto był pierwszy. */
  readonly at: number;
  /** Dlaczego czas się nie liczy; pusty tekst oznacza ważne okrążenie. */
  readonly why: string;
  /** Warunki tego okrążenia: do uczciwego porównania w treningu. */
  readonly run?: AttemptRun;
}
export interface AttemptRun {
  readonly tempo: string;
  /** Tempo zmieniło się w trakcie. */
  readonly mixed: boolean;
  /** Numer kompletu, które to okrążenie na nim, i kondycja oraz temperatura opon na początku i na końcu. */
  readonly set: number;
  readonly order: number;
  readonly wear: number;
  readonly worn: number;
  readonly heat: number;
  readonly heated: number;
  readonly water: number;
  /** Sekundy jazdy tuż za kimś w każdym sektorze, błąd kierowcy i żółta flaga. */
  readonly held: readonly number[];
  readonly error: boolean;
  readonly flag: boolean;
}

/** To, co kierowca zrobił w jednej części sesji. */
export interface Effort {
  readonly driverId: string;
  readonly attempts: readonly Attempt[];
  /** Zaczął okrążenie pomiarowe i czy w ogóle wyjechał na tor. */
  readonly began: boolean;
  readonly left: boolean;
  /** Dlaczego przerwane okrążenie i tak by się nie liczyło; pusty tekst, gdy powodu nie ma. */
  readonly bad?: string;
}

export interface PartRow {
  readonly driverId: string;
  /** Miejsce w tej części, od 1. */
  readonly place: number;
  readonly best: Attempt | null;
  /** Dlaczego nie ma czasu; pusty tekst, gdy ma. */
  readonly note: string;
  /** Przechodzi do następnej części. W ostatniej zawsze false. */
  readonly through: boolean;
}

export const bestOf = (attempts: readonly Attempt[]): Attempt | null => {
  let best: Attempt | null = null;
  for (const a of attempts) {
    if (a.why) continue;
    if (!best || a.time < best.time || (a.time === best.time && a.at < best.at)) best = a;
  }
  return best;
};

/** Kto nie ma czasu, jest niżej, a między sobą: najpierw skasowany czas, potem niedokończona próba, sam wyjazd, garaż. */
const NO_TIME = [
  'czas skasowany',
  'nie ukończył okrążenia pomiarowego',
  'nie zdążył rozpocząć pomiaru',
  'nie wyjechał na tor',
] as const;
const without = ({ attempts, began, left }: Effort): number => (attempts.length ? 0 : began ? 1 : left ? 2 : 3);

/**
 * Tabela jednej części. order: kolejność, która rozstrzyga między kierowcami bez czasu z tym samym powodem: lista
 * startowa albo poprzednia część. go: ilu przechodzi dalej.
 */
export function rankPart(efforts: readonly Effort[], order: readonly string[], go: number): PartRow[] {
  const rows = efforts.map((e) => ({ e, best: bestOf(e.attempts), rank: order.indexOf(e.driverId) }));
  rows.sort((a, b) => {
    if (a.best && b.best) return a.best.time - b.best.time || a.best.at - b.best.at || a.rank - b.rank;
    if (a.best || b.best) return a.best ? -1 : 1;
    return without(a.e) - without(b.e) || a.rank - b.rank;
  });
  return rows.map(({ e, best }, i) => ({
    driverId: e.driverId,
    place: i + 1,
    best,
    note: best ? '' : e.attempts.at(-1)?.why || (e.began && e.bad) || NO_TIME[without(e)]!,
    through: i < go,
  }));
}

/** Ilu kierowców przechodzi z Q1 i z Q2. */
export const cutsFor = (cars: number): readonly [afterQ1: number, afterQ2: number] => (cars > 5 ? [8, 5] : [4, 3]);

/** Wynik całych kwalifikacji: kto przeszedł dalej, jest wyżej, a odpadli zachowują kolejność ze swojej części. */
export function classification(parts: ReadonlyArray<readonly PartRow[]>): string[] {
  const out: string[] = [];
  for (const rows of [...parts].reverse())
    for (const { driverId } of rows) if (!out.includes(driverId)) out.push(driverId);
  return out;
}

/** Kara przesunięcia na starcie. */
export interface GridDrop {
  readonly driverId: string;
  readonly places: number;
  readonly reason: string;
}

export interface GridSlot {
  readonly driverId: string;
  /** Miejsce z kwalifikacji i pole startowe, oba od 1. */
  readonly qualified: number;
  readonly slot: number;
  /** Dlaczego pole jest inne niż miejsce z kwalifikacji; pusty tekst, gdy jest takie samo. */
  readonly why: string;
}

const placesWord = (n: number): string => (n === 1 ? 'pole' : n < 5 ? 'pola' : 'pól');

/**
 * Ostateczne pola. Kary jednego kierowcy się sumują. Ukarany cofa się o tyle pól od swojego miejsca, najdalej na
 * ostatnie, a reszta przesuwa się do przodu bez zmiany kolejności. Gdy dwóch ukaranych ma trafić na to samo pole, wyżej
 * staje ten, kto był szybszy w kwalifikacjach. Każde pole dostaje dokładnie jeden kierowca.
 */
export function gridFor(order: readonly string[], drops: readonly GridDrop[]): GridSlot[] {
  const places = (id: string): number => drops.reduce((sum, d) => sum + (d.driverId === id ? d.places : 0), 0);
  const slots: Array<string | null> = order.map(() => null);
  const punished = order
    .map((id, i) => ({ id, i, to: Math.min(order.length - 1, i + places(id)) }))
    .filter((p) => p.to > p.i)
    .sort((a, b) => a.to - b.to || a.i - b.i);
  // od końca: kto był wolniejszy, bierze dalsze z dwóch pól, więc szybszy z ukaranych nigdy nie traci więcej od niego
  for (const p of [...punished].reverse()) {
    let at = p.to;
    while (at > p.i && slots[at] !== null) at--;
    if (slots[at] !== null) at = slots.lastIndexOf(null);
    slots[at] = p.id;
  }
  const moved = new Set(punished.map((p) => p.id));
  for (const id of order) if (!moved.has(id)) slots[slots.indexOf(null)] = id;
  return slots.map((id, i) => {
    const qualified = order.indexOf(id!) + 1;
    const mine = drops.filter((d) => d.driverId === id && d.places > 0);
    const slot = i + 1;
    const list = mine.map((d) => `${d.reason}: ${d.places} ${placesWord(d.places)} w tył`).join(', ');
    const why = mine.length
      ? slot - qualified < places(id!)
        ? `${list}, ale dalej nie ma wolnego pola`
        : list
      : slot < qualified
        ? 'awans dzięki karom rywali'
        : '';
    return { driverId: id!, qualified, slot, why };
  });
}
