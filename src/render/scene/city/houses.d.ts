/** Ściany budynków toru jako odcinki [x, z, x, z] (m). Tor bez danych o budynkach daje pustą listę. */
export function houseWalls(id: string): ReadonlyArray<readonly [number, number, number, number]>;
/** Dokłada obrysy domów toru spoza gry: kolejne x, z w decymetrach. Woła to tylko generator torów. */
export function addHouses(id: string, rings: ReadonlyArray<readonly number[]>): void;
