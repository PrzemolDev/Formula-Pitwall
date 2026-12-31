/** Położenie auta na ekranie: na torze z nitki toru, a w alei serwisowej z osi alei. */
import { along, type PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import type { PathPoint, ScenePath } from '../scene/path.ts';

/** Auto w alei: metry wzdłuż niej, w bok od osi szybkiego pasa (dodatnie do garaży) i nachylenie toru jazdy. */
export interface LanePlace {
  readonly u: number;
  readonly w: number;
  readonly slope: number;
}

export type Spot = Pick<PathPoint, 'x' | 'y' | 'z' | 'tx' | 'tz'>;

/** Punkt alei u metrów od jej początku i w metrów w bok, w stronę garaży. */
export function inLane(path: ScenePath, lane: PitLane, u: number, w: number): Spot {
  const tx = along(lane, lane.tx, u);
  const tz = along(lane, lane.tz, u);
  const off = w * lane.garages;
  const x = along(lane, lane.x, u) - tz * off;
  const z = along(lane, lane.z, u) + tx * off;
  return { x, y: heightInLane(path, lane, u, w), z, tx, tz };
}

/** Wysokość alei uśrednia się dwa razy na tylu metrach w przód i w tył... */
const EVEN = 2;
/** ...a do wysokości toru dochodzi na tylu metrach od miejsca, w którym auto przechodzi między torem a aleją. */
const JOIN = 15;

/**
 * Wysokość alei co metr: na osi, na stanowiskach i przy garażach. surface to wysokość narysowanej nawierzchni.
 * Nawierzchnia ma drobne progi, na przykład tam, gdzie pas alei odchodzi od jezdni. Prawdziwy bolid przejechałby po nich
 * gładko, a tu podskakiwałby razem z kamerą, więc droga auta jest wygładzona i na obu końcach schodzi się z torem.
 */
export function laneHeights(
  path: ScenePath,
  lane: PitLane,
  surface: (x: number, z: number) => number,
): readonly [Float32Array, Float32Array, Float32Array] {
  // poza garażami obok alei jest już tylko zbocze, więc tam liczy się sama oś
  const garages = (u: number): boolean => u > lane.stalls[0]! - 20 && u < lane.stalls.at(-1)! + 20;
  const end = lane.n - 1;
  const road = (u: number): number => path.at(along(lane, lane.s, u)).y;
  const row = (w: number): Float32Array => {
    const raw = Float64Array.from({ length: lane.n }, (_, u) => {
      const p = inLane(path, lane, u, garages(u) ? w : 0);
      return surface(p.x, p.z);
    });
    // za końcami alei auto jedzie już po torze, więc tam dalej biegnie jego pochylenie
    const beyond = (A: Float64Array, u: number): number => {
      const edge = u < 0 ? 0 : end;
      return A[edge]! + path.at(lane.s[edge]! + u - edge).y - road(edge);
    };
    const smooth = (A: Float64Array): Float64Array =>
      A.map((_, u) => {
        let sum = 0;
        for (let k = u - EVEN; k <= u + EVEN; k++) sum += k < 0 || k > end ? beyond(A, k) : A[k]!;
        return sum / (2 * EVEN + 1);
      });
    const even = smooth(smooth(raw));
    const [first, last] = [lane.enter, lane.leave].map((u) => even[u]! - road(u)) as [number, number];
    const near = (u: number, at: number): number => Math.max(0, 1 - Math.max(0, u - at) / JOIN);
    return Float32Array.from(even, (y, u) => y - first * near(u, lane.enter) - last * near(-u, -lane.leave));
  };
  return [row(0), row(PIT.stall), row(PIT.garages)];
}

/** Na wzniesieniach aleja leży niżej albo wyżej niż tor obok niej, więc liczy się narysowana nawierzchnia. */
function heightInLane(path: ScenePath, lane: PitLane, u: number, w: number): number {
  if (!path.LY) return path.at(along(lane, lane.s, u)).y;
  const [axis, stall, garages] = path.LY.map((row) => mixed(row, u)) as [number, number, number];
  const near = Math.min(1, Math.max(0, w / PIT.stall));
  const far = Math.min(1, Math.max(0, (w - PIT.stall) / (PIT.garages - PIT.stall)));
  return axis + (stall - axis) * near + (garages - stall) * far;
}

function mixed(row: Float32Array, u: number): number {
  const at = Math.min(row.length - 1, Math.max(0, u));
  const i = Math.min(row.length - 2, Math.floor(at));
  return row[i]! + (row[i + 1]! - row[i]!) * (at - i);
}
