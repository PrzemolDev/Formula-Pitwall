/*
 * Ściany budynków tuż przy torze: te same obrysy, z których world.js buduje domy. Dzięki nim znak staje przed ścianą,
 * a nie w niej, i widzi to także kontrola działająca bez grafiki. Ten mały plik jest w grze od startu, a całe otoczenie
 * wczytuje się dopiero z torem.
 */
import { WALLS } from './houses.data.js';

/* tor spoza gry: obrysy domów w decymetrach, tak samo zapisane; woła to tylko generator torów */
export const addHouses = (id, rings) => {
  WALLS[id] = rings;
};

export function houseWalls(id) {
  const out = [];
  for (const ring of WALLS[id] ?? []) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      out.push([ring[i] / 10, ring[i + 1] / 10, ring[j] / 10, ring[j + 1] / 10]);
    }
  }
  return out;
}
