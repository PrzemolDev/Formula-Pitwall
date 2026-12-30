/*
 * Ściany budynków z danych toru: te same obrysy, z których world.js buduje domy. Dzięki nim znak staje przed ścianą,
 * a nie w niej, i widzi to także kontrola działająca bez grafiki.
 */
import { MONACO } from './monaco.data.js';
import { ringOf } from './path.js';
import { SPIELBERG } from './spielberg.data.js';

const HOUSES = { monaco: MONACO.b, spielberg: SPIELBERG.b };
/* niższe murki nie sięgają znaku na bandzie, a to, co zaczyna się wyżej, wisi nad nim */
const LOWEST = 1.3,
  ABOVE = 3.5;

export function houseWalls(id) {
  const out = [];
  for (const [height, from, , ring] of HOUSES[id] ?? []) {
    if (height < LOWEST || from > ABOVE) continue;
    const r = ringOf(ring);
    if (r.length < 3) continue;
    r.forEach(([x, z], k) => out.push([x, z, ...r[(k + 1) % r.length]]));
  }
  return out;
}
