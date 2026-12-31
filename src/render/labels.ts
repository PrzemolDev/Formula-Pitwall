/**
 * Rozkład podpisów na ekranie: ważniejsze zostają na miejscu, pozostałe odsuwają się,
 * a te, na które nie ma miejsca, znikają do czasu przybliżenia widoku.
 */
import type { Rect } from './camera.ts';

/** Najmniejsza odległość między autami wzdłuż pętli toru: auto zdublowane bywa tuż obok mimo okrążenia różnicy. */
export function nearestAlong(distances: readonly number[], length: number): number {
  let nearest = Infinity;
  distances.forEach((a, i) =>
    distances.slice(i + 1).forEach((b) => {
      const d = Math.abs(a - b) % length;
      nearest = Math.min(nearest, d, length - d);
    }),
  );
  return nearest;
}

/** Auta, które naprawdę stoją albo jadą: bez zabranych przez służby. Tylko one mają bryłę, podpis i pierścień. */
export const stillThere = <T extends { readonly cleared: boolean }>(poses: readonly T[]): T[] =>
  poses.filter((p) => !p.cleared);

export interface LabelBox {
  readonly id: string;
  /** Pożądany środek podpisu. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Podpis nieruchomy (moje auto). */
  readonly fixed?: boolean;
  /** Podpis dodatkowy: zamiast się przesuwać, znika przy braku miejsca. */
  readonly optional?: boolean;
}

export interface PlacedLabel {
  x: number;
  y: number;
  visible: boolean;
}

const PADDING = 3;

const overlap = (a: LabelBox, pa: PlacedLabel, b: LabelBox, pb: PlacedLabel): [number, number] => [
  (a.w + b.w) / 2 + PADDING - Math.abs(pa.x - pb.x),
  (a.h + b.h) / 2 + PADDING - Math.abs(pa.y - pb.y),
];

export function placeLabels(labels: readonly LabelBox[], bounds: Rect): Map<string, PlacedLabel> {
  const placed = new Map<string, PlacedLabel>(labels.map((l) => [l.id, { x: l.x, y: l.y, visible: true }]));
  const moving = labels.filter((l) => !l.optional);
  const inside = (l: LabelBox, p: PlacedLabel): void => {
    p.x = Math.min(bounds.x + bounds.w - l.w / 2, Math.max(bounds.x + l.w / 2, p.x));
    p.y = Math.min(bounds.y + bounds.h - l.h / 2, Math.max(bounds.y + l.h / 2, p.y));
  };
  moving.forEach((l) => l.fixed || inside(l, placed.get(l.id)!));
  let clean = false;
  for (let round = 0; round < 60 && !clean; round++) {
    clean = true;
    for (let i = 0; i < moving.length; i++)
      for (let j = i + 1; j < moving.length; j++) {
        const a = moving[i]!;
        const b = moving[j]!;
        const pa = placed.get(a.id)!;
        const pb = placed.get(b.id)!;
        const [ox, oy] = overlap(a, pa, b, pb);
        if (ox <= 0 || oy <= 0 || (a.fixed && b.fixed)) continue;
        clean = false;
        // rozsuń tam, gdzie jest bliżej; przy pełnym nałożeniu kolejność na liście rozstrzyga kierunek
        const alongX = ox < oy;
        const push = (alongX ? ox : oy) + 0.5;
        const sign = (alongX ? pa.x - pb.x : pa.y - pb.y) >= 0 ? 1 : -1;
        const shareA = a.fixed ? 0 : b.fixed ? 1 : 0.5;
        const axis = alongX ? 'x' : 'y';
        pa[axis] += sign * push * shareA;
        pb[axis] -= sign * push * (1 - shareA);
        if (!a.fixed) inside(a, pa);
        if (!b.fixed) inside(b, pb);
      }
  }
  if (!clean) placeInTurn(moving, placed, bounds);
  const shown = [...moving];
  for (const l of labels) {
    if (!l.optional) continue;
    const p = placed.get(l.id)!;
    const outside =
      p.x - l.w / 2 < bounds.x ||
      p.x + l.w / 2 > bounds.x + bounds.w ||
      p.y - l.h / 2 < bounds.y ||
      p.y + l.h / 2 > bounds.y + bounds.h;
    p.visible = !outside && shown.every((o) => overlap(l, p, o, placed.get(o.id)!).some((v) => v <= 0));
    if (p.visible) shown.push(l);
  }
  return placed;
}

/**
 * Pewna metoda na ciasne układy, w których wzajemne odpychanie nie znajduje rozwiązania:
 * każdy podpis po kolei dostaje najbliższe wolne miejsce przy krawędziach już ustawionych.
 */
function placeInTurn(labels: readonly LabelBox[], placed: Map<string, PlacedLabel>, bounds: Rect): void {
  const done = labels.filter((l) => l.fixed);
  for (const l of labels) {
    if (l.fixed) continue;
    const p = placed.get(l.id)!;
    const xs = [p.x];
    const ys = [p.y];
    for (const o of done) {
      const q = placed.get(o.id)!;
      const dx = (l.w + o.w) / 2 + PADDING + 0.5;
      const dy = (l.h + o.h) / 2 + PADDING + 0.5;
      xs.push(q.x - dx, q.x + dx);
      ys.push(q.y - dy, q.y + dy);
    }
    let best: PlacedLabel | null = null;
    let bestDistance = Infinity;
    for (const x of xs)
      for (const y of ys) {
        const c = { x, y, visible: true };
        const distance = (x - p.x) ** 2 + (y - p.y) ** 2;
        if (distance >= bestDistance) continue;
        if (x - l.w / 2 < bounds.x || x + l.w / 2 > bounds.x + bounds.w) continue;
        if (y - l.h / 2 < bounds.y || y + l.h / 2 > bounds.y + bounds.h) continue;
        if (done.some((o) => overlap(l, c, o, placed.get(o.id)!).every((v) => v > 0))) continue;
        best = c;
        bestDistance = distance;
      }
    if (best) Object.assign(p, best);
    done.push(l);
  }
}
