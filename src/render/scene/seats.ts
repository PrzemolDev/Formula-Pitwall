/**
 * Rzędy siedzisk na narysowanych trybunach. Same dane, bez grafiki: kibice siadają dokładnie na tym, co widać.
 * Budowanie otoczenia wpisuje gotową listę do `path.stands`.
 */
import { mod } from '../../sim/track.ts';

export type Vec3 = readonly [x: number, y: number, z: number];

/** Jeden rząd: odcinek na wysokości siedziska. */
export interface SeatRow {
  readonly a: Vec3;
  readonly b: Vec3;
  /** Przejścia i schody: miejsca środków wzdłuż rzędu (0..1). Pusta lista: przejść w tym rzędzie nie narysowano. */
  readonly aisles: readonly number[];
}

export interface CrowdStand {
  /** Stała nazwa, na przykład "trybuna-parabolica" albo "trybuna-1290L". Nie zależy od kolejności rysowania. */
  readonly id: string;
  readonly side: -1 | 1;
  /** Odcinek toru, przy którym stoi (m od linii startu). Przez linię startu początek jest większy od końca. */
  readonly s: readonly [number, number];
  readonly rows: readonly SeatRow[];
  /** Poziomy kierunek patrzenia widzów, długości 1. */
  readonly face: readonly [number, number];
  readonly roof: boolean;
}

/** Nazwa trybuny, która nie ma własnej w danych: metry jej środka i strona toru, tak jak na mapach posterunków. */
export const standId = (from: number, to: number, side: -1 | 1, length: number): string => {
  const middle = mod(from + mod(to - from, length) / 2, length);
  return `trybuna-${String(Math.round(middle)).padStart(4, '0')}${side < 0 ? 'L' : 'P'}`;
};

/** Dwie trybuny jedna za drugą dostałyby tę samą nazwę: dalsze mają dopisek -2, -3 w kolejności od toru. */
export function uniqueIds<T extends { readonly id: string }>(list: readonly T[], away: (item: T) => number): T[] {
  const order = [...list].sort((a, b) => away(a) - away(b));
  const count = new Map<string, number>();
  const names = new Map<T, string>();
  for (const item of order) {
    const n = (count.get(item.id) ?? 0) + 1;
    count.set(item.id, n);
    names.set(item, n > 1 ? `${item.id}-${n}` : item.id);
  }
  return list.map((item) => ({ ...item, id: names.get(item)! }));
}

/** Róg pochyłej widowni: miejsce, metry w głąb od pierwszego rzędu i metry wzdłuż rzędów. */
export interface Corner {
  readonly at: Vec3;
  readonly depth: number;
  readonly along: number;
}

/**
 * Rzędy na pochyłej powierzchni złożonej z trójkątów. pitch: odstęp rzędów w głąb. aisle: co tyle metrów wzdłuż rzędu
 * jest przejście i taką ma szerokość; bez niego przejść nie ma.
 */
export function rowsOnSlope(
  corners: readonly Corner[],
  triangles: ReadonlyArray<readonly number[]>,
  pitch: number,
  aisle: { readonly every: number; readonly width: number } | null,
): SeatRow[] {
  type Cut = { readonly at: Vec3; readonly along: number };
  const last = Math.max(...corners.map((c) => c.depth));
  const rows: SeatRow[] = [];
  for (let k = 0; (k + 0.5) * pitch < last; k++) {
    const depth = (k + 0.5) * pitch;
    const pieces: Array<[Cut, Cut]> = [];
    for (const triangle of triangles) {
      const cuts: Cut[] = [];
      for (let e = 0; e < 3; e++) {
        const p = corners[triangle[e]!]!;
        const q = corners[triangle[(e + 1) % 3]!]!;
        if (p.depth > depth === q.depth > depth) continue;
        const t = (depth - p.depth) / (q.depth - p.depth);
        const mix = (i: 0 | 1 | 2): number => p.at[i] + (q.at[i] - p.at[i]) * t;
        cuts.push({ at: [mix(0), mix(1), mix(2)], along: p.along + (q.along - p.along) * t });
      }
      if (cuts.length === 2)
        pieces.push(cuts[0]!.along <= cuts[1]!.along ? [cuts[0]!, cuts[1]!] : [cuts[1]!, cuts[0]!]);
    }
    pieces.sort((a, b) => a[0].along - b[0].along);
    const joined: Array<[Cut, Cut]> = [];
    for (const piece of pieces) {
      const before = joined.at(-1);
      if (before && touching(before[1].at, piece[0].at) && straight(before, piece)) before[1] = piece[1];
      else joined.push([...piece]);
    }
    for (const [a, b] of joined) {
      const length = b.along - a.along;
      if (Math.hypot(b.at[0] - a.at[0], b.at[2] - a.at[2]) < 1) continue;
      const aisles: number[] = [];
      if (aisle)
        for (let m = Math.ceil(a.along / aisle.every); m * aisle.every + aisle.width / 2 < b.along; m++)
          aisles.push((m * aisle.every + aisle.width / 2 - a.along) / length);
      rows.push({ a: a.at, b: b.at, aisles });
    }
  }
  return rows;
}

const touching = (a: Vec3, b: Vec3): boolean => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.05;
/** Czy dwa kawałki rzędu leżą na jednej prostej (odchyłka do 2 stopni). */
function straight([p, q]: readonly [{ at: Vec3 }, { at: Vec3 }], [r, t]: readonly [{ at: Vec3 }, { at: Vec3 }]) {
  const [ax, az, bx, bz] = [q.at[0] - p.at[0], q.at[2] - p.at[2], t.at[0] - r.at[0], t.at[2] - r.at[2]];
  const size = Math.hypot(ax, az) * Math.hypot(bx, bz);
  return size < 1e-6 || (ax * bx + az * bz) / size > 0.9994;
}
