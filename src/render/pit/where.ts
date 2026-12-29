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
