/**
 * Rachunek na płaskich kształtach ulic: odejmowanie wypukłych wielokątów, podział na trójkąty i kratki. Dzięki niemu
 * chodnik kończy się dokładnie tam, gdzie zaczyna się poprzeczna jezdnia, a ulica dokładnie przy bandzie toru.
 */
export type V2 = readonly [number, number];
export type Shape2 = readonly V2[];

const cross = (a: V2, b: V2, p: V2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export const area = (r: Shape2): number => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1];
  return s / 2;
};
/** Część wypukłego kształtu po jednej stronie prostej AB: dodatnia strona dla keep = 1, ujemna dla -1. */
function half(r: Shape2, a: V2, b: V2, keep: 1 | -1): V2[] {
  const out: V2[] = [];
  // punkt bliżej prostej niż tysięczna milimetra leży na niej, inaczej przy cięciu na samym rogu ginie wierzchołek
  const near = 1e-6 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  const off = r.map((p) => {
    const u = cross(a, b, p) * keep;
    return Math.abs(u) < near ? 0 : u;
  });
  for (let i = 0; i < r.length; i++) {
    const k = (i + 1) % r.length;
    const [p, q, u, v] = [r[i]!, r[k]!, off[i]!, off[k]!];
    if (u >= 0) out.push(p);
    if (u * v < 0) {
      const t = u / (u - v);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}
const SPECK = 2e-4;
const solid = (r: Shape2): boolean => r.length > 2 && Math.abs(area(r)) > SPECK;

/** Wspólna część dwóch wypukłych kształtów albo null. */
export function common(r: Shape2, hole: Shape2): Shape2 | null {
  const side = area(hole) > 0 ? 1 : -1;
  let rest: Shape2 = r;
  for (let i = 0; i < hole.length; i++) {
    rest = half(rest, hole[i]!, hole[(i + 1) % hole.length]!, side);
    if (!solid(rest)) return null;
  }
  return rest;
}
/** Wypukły kształt bez drugiego: kawałki, które zostają. */
export function without(r: Shape2, hole: Shape2): Shape2[] {
  if (!common(r, hole)) return [r];
  const side = area(hole) > 0 ? 1 : -1;
  const out: Shape2[] = [];
  let rest: Shape2 = r;
  for (let i = 0; i < hole.length; i++) {
    const [a, b] = [hole[i]!, hole[(i + 1) % hole.length]!];
    const away = half(rest, a, b, side === 1 ? -1 : 1);
    if (solid(away)) out.push(away);
    rest = half(rest, a, b, side);
    if (!solid(rest)) break;
  }
  return out;
}

/** Dowolny wielokąt bez dziur jako trójkąty (obcinanie uszu). */
export function triangles(ring: Shape2): Shape2[] {
  const r = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3;
  });
  const side = area(r) > 0 ? 1 : -1;
  const left = r.map((_, i) => i);
  const out: Shape2[] = [];
  let tries = 0;
  for (let i = 0; left.length > 3 && tries < left.length;) {
    const n = left.length;
    const [a, b, c] = [r[left[i % n]!]!, r[left[(i + 1) % n]!]!, r[left[(i + 2) % n]!]!];
    const bend = cross(a, b, c) * side;
    const inside = (p: V2): boolean =>
      cross(a, b, p) * side > 1e-9 && cross(b, c, p) * side > 1e-9 && cross(c, a, p) * side > 1e-9;
    if (bend < -1e-9 || (bend > 1e-9 && left.some((k) => inside(r[k]!)))) {
      i++;
      tries++;
      continue;
    }
    if (bend > 1e-9) out.push([a, b, c]);
    left.splice((i + 1) % n, 1);
    tries = 0;
  }
  if (left.length === 3) out.push(left.map((k) => r[k]!));
  return out.filter(solid);
}
/** Podział kształtu na oczka siatki, żeby duża płyta układała się na terenie. */
export function gridded(r: Shape2, step: number): Shape2[] {
  const [x0, x1, z0, z1] = bounds(r);
  const out: Shape2[] = [];
  for (let x = Math.floor(x0 / step) * step; x < x1; x += step)
    for (let z = Math.floor(z0 / step) * step; z < z1; z += step) {
      const q = common(r, [
        [x, z],
        [x + step, z],
        [x + step, z + step],
        [x, z + step],
      ]);
      if (q) out.push(q);
    }
  return out;
}
export const bounds = (r: Shape2): [x0: number, x1: number, z0: number, z1: number] => {
  const b: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of r) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.max(b[1], x);
    b[2] = Math.min(b[2], z);
    b[3] = Math.max(b[3], z);
  }
  return b;
};
export const inRing = ([x, z]: V2, r: Shape2): boolean => {
  let on = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = [r[i]!, r[j]!];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) on = !on;
  }
  return on;
};

interface Entry {
  readonly shape: Shape2;
  readonly box: readonly [number, number, number, number];
  readonly order: number;
}
/** Zbiór wypukłych kształtów z kolejnością: odejmuje się tylko te, które są ważniejsze (mniejszy numer). */
export class Cover {
  private readonly cells = new Map<number, Entry[]>();
  private static readonly SIDE = 12;
  private static key(a: number, b: number): number {
    return (a + 32768) * 65536 + (b + 32768);
  }
  add(shape: Shape2, order: number): void {
    if (!solid(shape)) return;
    const box = bounds(shape);
    const e: Entry = { shape, box, order };
    this.each(box, (k) => {
      const c = this.cells.get(k);
      if (c) c.push(e);
      else this.cells.set(k, [e]);
    });
  }
  private each(b: readonly [number, number, number, number], f: (key: number) => void): void {
    const S = Cover.SIDE;
    for (let i = Math.floor(b[0] / S); i <= Math.floor(b[1] / S); i++)
      for (let j = Math.floor(b[2] / S); j <= Math.floor(b[3] / S); j++) f(Cover.key(i, j));
  }
  /** Kawałki kształtu, których nie przykrywa nic ważniejszego niż `order`. */
  cut(r: Shape2, order = Infinity): Shape2[] {
    const box = bounds(r);
    const seen = new Set<Entry>();
    this.each(box, (k) => {
      for (const e of this.cells.get(k) ?? [])
        if (e.order < order && e.box[0] < box[1] && e.box[1] > box[0] && e.box[2] < box[3] && e.box[3] > box[2])
          seen.add(e);
    });
    let out: Shape2[] = [r];
    for (const e of seen) {
      if (!out.length) break;
      out = out.flatMap((q) => without(q, e.shape));
    }
    return out;
  }
  has(p: V2): boolean {
    const k = Cover.key(Math.floor(p[0] / Cover.SIDE), Math.floor(p[1] / Cover.SIDE));
    return (this.cells.get(k) ?? []).some((e) => inRing(p, e.shape));
  }
}
