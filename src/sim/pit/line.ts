/** Tor zjazdu do alei: na torze jak linia wyścigowa, a od ostatniego zakrętu przy krawędzi, przy której leży wjazd. */
import { bendLine, halfAt, measure, mod, smoothLoop, type Lane, type Track } from '../track.ts';
import { along, pitLane, uOf } from './lane.ts';

/** Na tylu metrach tor zjazdu odchodzi od linii wyścigowej, a za wjazdem do niej wraca. */
const BLEND = 60;
const AFTER = 160;
/** Tyle metrów przed wjazdem auto jest już w całości po stronie alei. */
const PINNED = 45;

export function pitEntryLanes(track: Track): Readonly<Record<-6 | 6, Lane>> {
  const base = track.lanes[0];
  const lane = pitLane(track);
  const other = (id: -6 | 6): Lane => ({ ...track.lanes[id > 0 ? 1 : -1], id });
  if (!lane) return { [-6]: other(-6), 6: other(6) };
  const { n, ds } = track;
  const { side, entry, hug } = lane;
  const low = Float64Array.from(base.lat);
  const high = Float64Array.from(base.lat);
  const share = new Float64Array(n);
  const [first, last] = [Math.ceil((entry - hug) / ds), Math.floor((entry + AFTER) / ds)];
  const steps = Math.round(BLEND / ds);
  for (let i = first; i <= last; i++) {
    const k = mod(i, n);
    const from = i * ds - entry;
    const half = halfAt(track, k * ds);
    const [edge, most] = [half - 1.5, half - 1.45];
    share[k] = Math.min(1, (i - first) / steps, (last - i) / steps);
    if (from < -PINNED) [low[k], high[k]] = [-edge, edge];
    else {
      // przy samym wjeździe tor zjazdu pokrywa się z osią alei, aż do krawędzi jezdni
      const u = uOf(lane, entry - track.length + from);
      const at = side * Math.min(most, along(lane, lane.lateral, u) * side);
      const wide = from < 0 ? 0.05 + (-from / PINNED) * 1.2 : 0.02;
      [low[k], high[k]] = [at - wide, at + wide];
    }
  }
  const active = [...share.keys()].filter((i) => share[i]! > 0);
  const free = bendLine(track, base.lat, smoothLoop(low, 12, ds), smoothLoop(high, 12, ds), ds, active);
  const lat = base.lat.map((v, i) => v + (free[i]! - v) * share[i]!);
  const id = (6 * side) as -6 | 6;
  const line: Lane = { id, lat, ...measure(track, lat, ds) };
  return id > 0 ? { [-6]: other(-6), 6: line } : { [-6]: line, 6: other(6) };
}
