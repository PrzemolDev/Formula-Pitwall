/** Które koła ślizgają się po asfalcie. Tej samej reguły używa obraz na żywo i odtwarzanie śladów w powtórce. */
import type { Slide } from './trackside/skids.ts';
import { WHEELS } from './wheels.ts';

export interface Sliding {
  readonly lateral: number;
  readonly speed: number;
  readonly slope: number;
  readonly yaw: number;
  readonly locked: number;
  readonly slipping: -1 | 0 | 1;
  readonly spinning: boolean;
}
/** Środek śladu za osią koła (m), żeby nie wychodził przed oponę. */
export const BEHIND_WHEEL = 0.3;

/** Dla każdego koła rodzaj poślizgu albo null. Poza jezdnią nie ma czego znaczyć. */
export function slidesOf(car: Sliding, torn: number | null, halfWidth: number, scale: number): Array<Slide | null> {
  const turn = Math.atan(car.slope) + car.yaw;
  const loaded = car.slipping === 0 ? -1 : WHEELS.findIndex((w, i) => i > 1 && w.side === car.slipping);
  return WHEELS.map((w, i) => {
    const at = car.lateral + (w.x * Math.sin(turn) + w.side * w.z * Math.cos(turn)) * scale;
    if (i === torn || Math.abs(at) > halfWidth) return null;
    if (car.spinning && car.speed > 3) return 'spin';
    return i === car.locked ? 'lock' : i === loaded ? 'slip' : null;
  });
}
