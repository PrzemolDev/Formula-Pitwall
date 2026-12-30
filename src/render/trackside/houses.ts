/**
 * Jak blisko toru stoją ściany budynków. Znak wiszący na bandzie ma się zmieścić między ścianą a jezdnią, a budka
 * sędziów za bandą nie może stać w czyimś salonie. Same dane, bez grafiki.
 */
import { mod, type Track } from '../../sim/track.ts';
import { houseWalls } from '../scene/city/houses.js';
import type { Side } from './places.ts';

const known = new WeakMap<Track, ReturnType<typeof houseWalls>>();

/**
 * Odległość najbliższej ściany od osi toru (m) na odcinku tylu metrów w obie strony; nieskończoność, gdy po tej
 * stronie nic nie stoi.
 */
export function houseAt(track: Track, s: number, side: Side, along = 2.2): number {
  let walls = known.get(track);
  if (!walls) known.set(track, (walls = houseWalls(track.id)));
  const i = mod(Math.round(s / track.ds), track.n);
  const [x, z, tx, tz] = [track.x[i]!, track.z[i]!, track.tx[i]!, track.tz[i]!];
  let nearest = Infinity;
  for (const [ax, az, bx, bz] of walls) {
    const a = (ax - x) * tx + (az - z) * tz;
    const b = (bx - x) * tx + (bz - z) * tz;
    if (Math.min(a, b) > along || Math.max(a, b) < -along) continue;
    const u = ((az - z) * tx - (ax - x) * tz) * side;
    const v = ((bz - z) * tx - (bx - x) * tz) * side;
    // liczy się tylko ta część ściany, która leży obok znaku
    for (const end of [-along, along]) {
      const t = a === b ? 0 : Math.min(1, Math.max(0, (end - a) / (b - a)));
      const lateral = u + (v - u) * t;
      if (lateral > 0 && lateral < nearest) nearest = lateral;
    }
  }
  return nearest;
}
