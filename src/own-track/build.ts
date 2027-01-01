/**
 * Bryły toru z generatora, których nie ma na zwykłych torach: boksy według samej alei, także daleko od toru, padok,
 * mosty, dopracowane fasady kamienic i własne modele. Tylko obraz: nic stąd nie wpływa na wyścig.
 */
import * as THREE from 'three';
import { TEAMS } from '../render/teams.ts';
import { along, type PitLane } from '../sim/pit/lane.ts';
import { PIT } from '../sim/pit/params.ts';
import type { SurfaceKind } from './ground.ts';
import type { ReadyModel } from './models.ts';
import type { PitObject, Ring, TrackPack } from './pack.ts';
import { signals } from './signals.ts';
import { streets } from './streets.ts';

type P3 = readonly [number, number, number];
/** Zbieracz brył z src/render/scene/city/core.js. */
interface Geo {
  readonly p: number[];
  quad(a: P3, b: P3, c: P3, d: P3, color: string, uv?: readonly number[]): void;
  box(
    x: number,
    y: number,
    z: number,
    length: number,
    height: number,
    width: number,
    angle: number,
    color: string,
    top?: string,
  ): void;
  tube(a: P3, b: P3, r: number, color: string, segments?: number, r2?: number): void;
  add(g: THREE.BufferGeometry, color: string | THREE.Color | null, m?: THREE.Matrix4): void;
  build(): THREE.BufferGeometry;
}
interface Path {
  readonly N: number;
  readonly ds: number;
  readonly len: number;
  readonly X: ArrayLike<number>;
  readonly Y: ArrayLike<number>;
  readonly Z: ArrayLike<number>;
  readonly TX: ArrayLike<number>;
  readonly TZ: ArrayLike<number>;
  readonly HW: ArrayLike<number>;
  readonly BD: readonly [ArrayLike<number>, ArrayLike<number>];
  readonly deck: ArrayLike<number>;
  readonly boxFloor: (x: number, z: number) => number;
}
export interface BuildTools {
  readonly P: Path;
  readonly Geo: new () => Geo;
  readonly solid: Geo;
  readonly lit: Geo;
  readonly roofs: Geo;
  readonly add: (g: THREE.BufferGeometry, m: THREE.Material, o?: object) => THREE.Mesh;
  readonly vm: (o?: object, i?: object) => THREE.Material;
  readonly inject: (m: THREE.MeshStandardMaterial, body: string, o?: object) => THREE.Material;
  /** Grupa z całym otoczeniem. */
  readonly scene: THREE.Group;
  readonly surf: (x: number, z: number) => number;
  readonly hB: (x: number, z: number) => number;
  readonly near: (x: number, z: number, r?: number, noDeck?: boolean) => [number, number];
  readonly inLane: (x: number, z: number, m: number) => boolean;
  readonly lane: PitLane | null;
  readonly laneW: number;
  readonly night: boolean;
  readonly rain: boolean;
  readonly detail: number;
}

const ring = (r: Ring): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < r.length; i += 2) {
    x += r[i]!;
    z += r[i + 1]!;
    out.push([x / 10, z / 10]);
  }
  return out;
};
const random = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export function build(c: BuildTools, pack: TrackPack, models: readonly ReadyModel[], surface: SurfaceKind): void {
  if (c.lane && pack.pit) {
    garages(c, c.lane);
    laneWalls(c, c.lane);
  }
  for (const o of pack.swiat.obiekty) pitObject(c, o);
  bridges(c, pack);
  sideBridges(c, pack);
  streets(c, pack, surface);
  if (c.detail > 0) facades(c, pack);
  for (const m of models) place(c, m);
}

/** Punkt przy alei: u metrów wzdłuż niej, w metrów od osi w stronę garaży. */
const spot = (c: BuildTools, lane: PitLane, u: number, w: number): { x: number; z: number; y: number; a: number } => {
  const [tx, tz] = [along(lane, lane.tx, u), along(lane, lane.tz, u)];
  const x = along(lane, lane.x, u) - tz * w * lane.garages;
  const z = along(lane, lane.z, u) + tx * w * lane.garages;
  return { x, z, y: c.P.boxFloor(x, z), a: Math.atan2(-tz, tx) };
};

function garages(c: BuildTools, lane: PitLane): void {
  const { solid, lit, night, rain } = c;
  const { stalls } = lane;
  const gap = (stalls.at(-1)! - stalls[0]!) / Math.max(1, stalls.length - 1);
  const front = PIT.garages;
  const g = lane.garages;
  // pasek płyty między aleją a bramami jest równy, więc budynek stoi na jego średniej wysokości
  const level = stalls.reduce((a, u) => a + spot(c, lane, u, front).y, 0) / stalls.length;
  stalls.forEach((u, k) => {
    const t = TEAMS[k % TEAMS.length]!;
    const own = spot(c, lane, u, front).y;
    const base = Math.abs(own - level) < 0.6 ? level : own;
    const box = (
      to: Geo,
      du: number,
      w: number,
      up: number,
      L: number,
      H: number,
      W: number,
      color: string,
      top?: string,
    ): void => {
      const p = spot(c, lane, u + du, w);
      to.box(p.x, base + up, p.z, L, H, W, p.a, color, top);
    };
    const parts = 3;
    for (let h = 0; h < parts; h++) {
      const du = ((h + 0.5) / parts - 0.5) * gap;
      const W = gap / parts;
      box(solid, du, front + 5.9, -2.5, W + 0.02, 7.1, 11.4, '#dcdbd6', '#b9bab8');
      box(lit, du, front + 0.12, 0, W - 0.7, 3.3, 0.24, night ? '#8f8163' : rain ? '#d9ccae' : '#55534e');
      box(solid, du, front + 0.05, 3.4, W - 0.2, 1.1, 0.7, t.c1);
      box(solid, du, front + 7.4, 4.6, W + 0.02, 3.4, 8.4, h % 2 ? '#2c2e33' : '#33363c', '#e2e1db');
      box(lit, du, front + 3.1, 5, W - 0.2, 2.3, 0.2, night ? '#ffd993' : '#8fb0c4');
      box(solid, du, front + 7.8 + (k % 3), 8, 2.4, 1.1, 1.8, '#9da1a5');
    }
    box(solid, 0, front + 5, 8, 4.8, 0.12, 1.4, t.c1);
    // ściana między garażami i numer w barwach zespołu
    box(solid, gap / 2, front - 0.5, 0, 0.35, 4.4, 1.4, '#c9c8c2');
    const q = (l: number, e: number): P3 => {
      const p = spot(c, lane, u + l, PIT.stall + e);
      return [p.x, p.y + 0.1, p.z];
    };
    solid.quad(q(-3.2, -1.7), q(3.2, -1.7), q(3.2, -1.45), q(-3.2, -1.45), t.c1);
    solid.quad(q(-3.2, 1.45), q(3.2, 1.45), q(3.2, 1.7), q(-3.2, 1.7), t.c1);
    solid.quad(q(2.9, -1.7), q(3.2, -1.7), q(3.2, 1.7), q(2.9, 1.7), '#f4f1ea');
    // stanowisko dowodzenia po drugiej stronie alei, za murkiem
    const out = -(c.laneW + 2.4);
    box(solid, 0, out, 0, 5.4, 1.2, 1.4, '#2a2c31');
    box(solid, 0, out, 2.7, 6, 0.18, 2.6, t.c1);
    box(lit, 0, out + 0.2, 1.3, 4.2, 0.7, 0.1, '#7fb8dc');
    for (const e of [-2.6, 2.6]) box(solid, e, out - 0.9, 0, 0.14, 2.7, 0.14, '#b9bcc0');
  });
  void g;
}

/** Mury po obu stronach alei: bez przerw przy garażach od strony toru i tylko tam, gdzie nie stoją na jezdni. */
function laneWalls(c: BuildTools, lane: PitLane): void {
  const { solid, P } = c;
  const [from, to] = [lane.stalls[0]! - 14, lane.stalls.at(-1)! + 14];
  // Safety Car czeka w połowie drogi od ostatniego stanowiska do końca ogranicznika: mur robi tam miejsce na zatokę
  const parking = (lane.stalls.at(-1)! + lane.limitTo) / 2;
  const bay = (u: number): number => Math.min(1, Math.max(0, (parking + 11 - u) / 5));
  for (const side of [-1, 1] as const) {
    let last: { x: number; y: number; z: number; nx: number; nz: number } | null = null;
    let n = 0;
    for (let u = 0; u < lane.n; u += 2) {
      const [tx, tz] = [lane.tx[u]!, lane.tz[u]!];
      const off = c.laneW + 0.75 + (side === lane.garages && u > from ? 3 * bay(u) : 0);
      const [x, z] = [lane.x[u]! - tz * off * side, lane.z[u]! + tx * off * side];
      const [d, i] = c.near(x, z, 60, true);
      const right = i >= 0 && (x - P.X[i]!) * -P.TZ[i]! + (z - P.Z[i]!) * P.TX[i]! > 0;
      // na jezdni i tuż przy niej stoi już banda toru
      const onTrack = i >= 0 && d < P.BD[right ? 1 : 0]![i]! + 0.9;
      const open = side === lane.garages && u > from && u < to;
      if (onTrack || open || c.inLane(x, z, 0.45)) {
        last = null;
        continue;
      }
      const q = { x, y: c.surf(x, z), z, nx: -tz * side, nz: tx * side };
      if (last) {
        const v = (p: typeof q, t: number, h: number): P3 => [p.x + p.nx * t, p.y + h, p.z + p.nz * t];
        solid.quad(v(last, 0, -0.5), v(q, 0, -0.5), v(q, 0, 1.1), v(last, 0, 1.1), '#e8e6e0');
        solid.quad(
          v(last, 0, 1.1),
          v(q, 0, 1.1),
          v(q, 0.35, 1.1),
          v(last, 0.35, 1.1),
          (n >> 2) % 7 < 1 ? '#c5402d' : '#cfd1d2',
        );
        solid.quad(v(q, 0.35, -0.5), v(last, 0.35, -0.5), v(last, 0.35, 1.1), v(q, 0.35, 1.1), '#a7aaae');
      }
      last = q;
      n++;
    }
  }
}

function pitObject(c: BuildTools, o: PitObject): void {
  const { solid, lit, night } = c;
  const [ux, uz] = [Math.cos(o.kat), Math.sin(o.kat)];
  const a = Math.atan2(-uz, ux);
  const y = c.surf(o.x, o.z);
  const at = (l: number, w: number): [number, number] => [o.x + ux * l - uz * w, o.z + uz * l + ux * w];
  const box = (
    to: Geo,
    l: number,
    w: number,
    up: number,
    L: number,
    H: number,
    W: number,
    color: string,
    top?: string,
  ): void => {
    const [x, z] = at(l, w);
    to.box(x, y + up, z, L, H, W, a, color, top);
  };
  const glass = night ? '#ffd993' : '#8fb0c4';
  const { dlugosc: L, szerokosc: W, wysokosc: H } = o;
  if (MODULES.has(o.rodzaj)) return module(c, o, box);
  if (o.rodzaj === 'ciezarowki') {
    // rząd naczep: dwie na zespół, a przed nimi ciągniki
    const step = L / TEAMS.length / 1;
    for (let k = 0; k < TEAMS.length - 1; k++) {
      const t = TEAMS[k]!;
      const l = (k + 0.5) * step - L / 2 + step / 2;
      for (const e of [-0.24, 0.24]) {
        const [x, z] = at(l + e * step, 0);
        const g = c.surf(x, z);
        solid.box(x, g, z, 2.6, 3.9, W * 0.8, a, e < 0 ? t.c1 : t.c2, e < 0 ? t.c1 : '#e7e5df');
        const [cx, cz] = at(l + e * step, W * 0.4 + 1.5);
        solid.box(cx, g, cz, 2.5, 3, 2.4, a, t.c1);
      }
    }
    return;
  }
  if (o.rodzaj === 'kontrola') {
    // wieża: podstawa, piętra z oknami dookoła i pokój kontroli na górze
    const floors = Math.max(3, Math.round(H / 4));
    box(solid, 0, 0, -3, L * 0.8, 3 + 0.2, W * 0.8, '#c9c8c2');
    for (let f = 0; f < floors; f++) {
      const wide = f === floors - 1 ? 1.12 : 0.8;
      const up = (f * H) / floors;
      box(solid, 0, 0, up, L * wide, H / floors - 1.9, W * wide, f === floors - 1 ? '#24262b' : '#dcdbd6');
      box(lit, 0, 0, up + H / floors - 1.9, L * wide - 0.3, 1.7, W * wide - 0.3, glass);
      box(solid, 0, 0, up + H / floors - 0.2, L * wide, 0.2, W * wide, '#b9bab8');
    }
    const [x, z] = at(0, 0);
    solid.tube([x, y + H, z], [x, y + H + 7, z], 0.12, '#b9bcc0', 5);
    return;
  }
  if (o.rodzaj === 'podium') {
    box(solid, 0, 0, -2, L, 3.2, W, '#e9e7e1');
    [
      [0, 1.1, '#e0b12f'],
      [-L * 0.24, 0.75, '#c9ccd0'],
      [L * 0.24, 0.5, '#b9804f'],
    ].forEach(([l, h, color]) => box(solid, l as number, 0.4, 1.2, L * 0.2, h as number, W * 0.4, color as string));
    box(solid, 0, -W / 2 + 0.2, 1.2, L, 4.4, 0.3, '#1d2f4a');
    box(solid, 0, 0, 5.6, L + 0.6, 0.2, W, '#f4f1ea');
    for (const l of [-L / 2 + 0.2, L / 2 - 0.2]) box(solid, l, W / 2 - 0.3, 1.2, 0.2, 4.4, 0.2, '#b9bcc0');
    return;
  }
  // strefa VIP i centrum medyczne: pawilon z szybami i płaskim dachem
  const vip = o.rodzaj === 'vip';
  const storeys = Math.max(1, Math.round(H / 4));
  box(solid, 0, 0, -3, L, 3.3, W, '#c9c8c2');
  for (let f = 0; f < storeys; f++) {
    const up = 0.3 + (f * H) / storeys;
    box(vip ? lit : solid, 0, 0, up, L - 0.4, H / storeys - 0.5, W - 0.4, vip ? glass : '#f1efe9');
    box(
      solid,
      0,
      0,
      up + H / storeys - 0.5,
      L + (vip ? 1.6 : 0.3),
      0.3,
      W + (vip ? 1.6 : 0.3),
      vip ? '#f4f1ea' : '#c9ccd0',
    );
  }
  if (vip) for (let l = -L / 2 + 2; l < L / 2; l += 5) box(solid, l, W / 2 + 0.5, 0, 0.18, H, 0.18, '#5b4a7a');
  else {
    const red = '#c0392b';
    box(solid, 0, W / 2 + 0.05, 1.6, 0.6, 2, 0.12, red);
    box(solid, 0, W / 2 + 0.05, 2.3, 2, 0.6, 0.12, red);
  }
}

type Put = (
  to: Geo,
  l: number,
  w: number,
  up: number,
  L: number,
  H: number,
  W: number,
  color: string,
  top?: string,
) => void;
const MODULES: ReadonlySet<string> = new Set(['bariera', 'ogrodzenie', 'tablica', 'swiatla', 'maszt']);
/** Pojedyncze elementy postawione przez autora toru: tylko widok, bolid ich nie dotyka. */
function module(c: BuildTools, o: PitObject, box: Put): void {
  const { solid, lit, night } = c;
  const { dlugosc: L, wysokosc: H } = o;
  const steel = '#8b9196';
  if (o.rodzaj === 'bariera') {
    const n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < n; k++)
      box(solid, (k + 0.5) * (L / n) - L / 2, 0, -0.2, L / n - 0.04, H + 0.2, 0.6, k % 4 < 2 ? '#cf2f2a' : '#efece2');
  } else if (o.rodzaj === 'ogrodzenie') {
    for (let l = -L / 2; l <= L / 2 + 0.01; l += L / Math.max(1, Math.round(L / 3)))
      box(solid, l, 0, -0.2, 0.08, H + 0.2, 0.08, steel);
    for (let up = 0.25; up < H; up += 0.45) box(solid, 0, 0, up, L, 0.03, 0.03, '#a4aaae');
  } else if (o.rodzaj === 'tablica') {
    // jak tablice hamowania: jeden pasek na każde 50 m do zakrętu, liczba pasków w długości
    for (const l of [-0.5, 0.5]) box(solid, l, 0, -0.2, 0.08, H, 0.08, steel);
    box(solid, 0, 0, H - 1.2, 1.5, 1.2, 0.1, '#f4f2ec');
    const bars = Math.max(1, Math.min(4, Math.round(L)));
    for (let k = 0; k < bars; k++)
      for (const side of [-0.06, 0.06])
        box(solid, (k - (bars - 1) / 2) * 0.32, side, H - 1.1, 0.16, 1, 0.04, '#1b1d20');
  } else if (o.rodzaj === 'swiatla') {
    // brama startowa: dwa słupy, belka i pięć lamp
    for (const l of [-L / 2, L / 2]) box(solid, l, 0, -0.3, 0.4, H + 0.3, 0.4, '#2b2f34');
    box(solid, 0, 0, H - 0.5, L, 0.5, 0.5, '#2b2f34');
    for (let k = -2; k <= 2; k++) {
      box(solid, k * 0.9, 0, H - 1.5, 0.6, 1, 0.4, '#15171a');
      box(lit, k * 0.9, -0.22, H - 1.2, 0.36, 0.36, 0.06, '#d8322a');
    }
  } else {
    box(solid, 0, 0, -0.3, 0.35, H + 0.3, 0.35, steel);
    box(solid, 0, 0, H, 3, 0.9, 0.3, '#3a3f45');
    for (const l of [-1, 0, 1]) box(lit, l, 0.18, H + 0.15, 0.7, 0.6, 0.08, night ? '#fff3d0' : '#dfe6ea');
  }
}

/** Płyta mostu z barierami i filarami. Teren pod nim zostaje na swojej wysokości. */
function bridges(c: BuildTools, pack: TrackPack): void {
  const { P, solid } = c;
  for (const [a, b] of pack.swiat.deck) {
    const long = (((b - a) % P.len) + P.len) % P.len;
    const row = (d: number): { side: (e: -1 | 1, h: number, out?: number) => P3; i: number } => {
      const i = Math.round(((((a + d) % P.len) + P.len) % P.len) / P.ds) % P.N;
      return {
        i,
        side: (e, h, out = 0.45) => {
          const w = e * (P.BD[e > 0 ? 1 : 0]![i]! + out);
          return [P.X[i]! - P.TZ[i]! * w, P.Y[i]! + h, P.Z[i]! + P.TX[i]! * w];
        },
      };
    };
    const step = P.ds * 2;
    for (let d = 0; d < long; d += step) {
      const [p, q] = [row(d), row(Math.min(long, d + step))];
      for (const e of [-1, 1] as const) {
        solid.quad(p.side(e, -1.4), q.side(e, -1.4), q.side(e, -0.02), p.side(e, -0.02), '#9d9b94');
        // chodnik między jezdnią a krawędzią płyty
        solid.quad(p.side(e, -0.04), q.side(e, -0.04), q.side(e, -0.04, -9), p.side(e, -0.04, -9), '#8f8f91');
      }
      solid.quad(p.side(-1, -1.4), q.side(-1, -1.4), q.side(1, -1.4), p.side(1, -1.4), '#85837c');
    }
    for (let d = 18; d < long - 10; d += 26) {
      const p = row(d);
      const [x, z] = [P.X[p.i]!, P.Z[p.i]!];
      const ground = c.hB(x, z);
      const top = P.Y[p.i]! - 1.4;
      if (top - ground < 1.2) continue;
      const w = P.BD[0]![p.i]! + P.BD[1]![p.i]!;
      solid.box(x, ground - 1, z, 1.3, top - ground + 1, w * 0.72, Math.atan2(-P.TZ[p.i]!, P.TX[p.i]!), '#aaa89f');
    }
  }
}

/** Mosty obok toru: druga jezdnia, tramwaj albo kładka na tej samej wysokości co przyczółki. */
function sideBridges(c: BuildTools, pack: TrackPack): void {
  const { solid } = c;
  for (const [kind, v] of pack.swiat.mosty ?? []) {
    const n = v.length / 5;
    const row = (i: number): { x: number; z: number; y: number; over: number; l: number; r: number } => {
      const [x, z, h, l, r] = [0, 1, 2, 3, 4].map((k) => v[i * 5 + k]! / 10) as [
        number,
        number,
        number,
        number,
        number,
      ];
      // na nasypie droga leży na ziemi, więc nie może schować się pod terenem dopasowanym do toru
      const y = Math.max(h, c.surf(x, z)) + 0.06;
      return { x, z, y, over: h - c.hB(x, z), l, r };
    };
    const rows = Array.from({ length: n }, (_, i) => row(i));
    const turn = rows.map((_, i) => {
      const [a, b] = [rows[Math.max(0, i - 1)]!, rows[Math.min(n - 1, i + 1)]!];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [-(b.z - a.z) / l, (b.x - a.x) / l] as const;
    });
    const at = (i: number, w: number, up: number): P3 => {
      const [p, t] = [rows[i]!, turn[i]!];
      return [p.x + t[0] * w, p.y + up, p.z + t[1] * w];
    };
    let since = 0;
    for (let i = 0; i + 1 < n; i++) {
      const k = i + 1;
      const [p, q] = [rows[i]!, rows[k]!];
      const top = ['#4a4c50', '#a5a39e', '#77756f'][kind]!;
      solid.quad(at(i, -p.l, 0), at(k, -q.l, 0), at(k, q.r, 0), at(i, p.r, 0), top);
      if (kind === 2)
        for (const w of [-0.72, 0.72])
          solid.quad(
            at(i, w - 0.05, 0.03),
            at(k, w - 0.05, 0.03),
            at(k, w + 0.05, 0.03),
            at(i, w + 0.05, 0.03),
            '#8d9094',
          );
      if (p.over < 1 && q.over < 1) continue;
      for (const e of [-1, 1] as const) {
        const [a, b] = [e < 0 ? -p.l : p.r, e < 0 ? -q.l : q.r];
        solid.quad(at(i, a, -1.1), at(k, b, -1.1), at(k, b, 0), at(i, a, 0), '#9d9b94');
        if (kind === 2) continue;
        // balustrada: poręcz, pas pod nią i słupek
        for (const h of [0.45, 1.05])
          solid.quad(at(i, a, h), at(k, b, h), at(k, b, h + 0.07), at(i, a, h + 0.07), '#6f767c');
        const post = at(i, a, 0);
        solid.box(post[0], post[1], post[2], 0.07, 1.1, 0.07, 0, '#6f767c');
      }
      solid.quad(at(i, -p.l, -1.1), at(k, -q.l, -1.1), at(k, q.r, -1.1), at(i, p.r, -1.1), '#85837c');
      since += Math.hypot(q.x - p.x, q.z - p.z);
      if (since < 26 || p.over < 2.4) continue;
      since = 0;
      const [mid, t] = [at(i, (p.r - p.l) / 2, 0), turn[i]!];
      const ground = c.hB(mid[0], mid[2]);
      const high = p.y - 1.1 - ground + 1;
      solid.box(mid[0], ground - 1, mid[2], 1.2, high, (p.l + p.r) * 0.72, Math.atan2(t[0], t[1]), '#aaa89f');
    }
  }
}

const SHOPS = ['#2f5d4a', '#7a2f2a', '#2b4668', '#c69a3b', '#3a3a3e', '#7d5a8c', '#a4562f', '#d8d2c4'];
const PLASTER = ['#d8c39a', '#c9a27f', '#d9d3c4', '#a65f4a', '#c7cbb8', '#d6b98c', '#b9b3a6', '#cf9f86', '#bcc4c8'];
/** Gzymsy, witryny, szyldy, markizy i lukarny na ścianach kamienic od strony toru. */
function facades(c: BuildTools, pack: TrackPack): void {
  const { solid, lit, night } = c;
  for (const [house, walls] of pack.swiat.fasady) {
    const b = pack.swiat.b[house]!;
    const r = ring(b[3]);
    const height = b[0];
    const R = random(house * 7919 + 17);
    let area = 0;
    r.forEach(([x, z], k) => {
      const [u, v] = r[(k + 1) % r.length]!;
      area += x * v - u * z;
    });
    const out = area > 0 ? 1 : -1;
    const y = r.reduce((s, [x, z]) => s + c.hB(x, z), 0) / r.length;
    const plaster = PLASTER[Math.floor(R() * PLASTER.length)]!;
    for (const k of walls) {
      const [p, q] = [r[k]!, r[(k + 1) % r.length]!];
      if (!p || !q) continue;
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 3) continue;
      const [ux, uz] = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      const [nx, nz] = [uz * out, -ux * out];
      const a = Math.atan2(-uz, ux);
      const box = (to: Geo, l: number, up: number, w: number, h: number, deep: number, color: string, from = 0): void =>
        to.box(
          p[0] + ux * l + nx * (from + deep / 2 - 0.05),
          y + up,
          p[1] + uz * l + nz * (from + deep / 2 - 0.05),
          w,
          h,
          deep,
          a,
          color,
        );
      // jednolity tynk zasłania okna rysowane na każdym zwykłym domu, bo kamienica ma własne, w równych osiach
      if (height > 5.6) box(solid, L / 2, 3.9, L, height - 4.2, 0.06, plaster);
      const stone = ['#e6dcc6', '#d9cdb6', '#efe9da', '#cfc3ae'][Math.floor(R() * 4)]!;
      // cokół, gzyms nad parterem i gzyms wieńczący
      box(solid, L / 2, -1.5, L, 2, 0.14, '#8d877c');
      box(solid, L / 2, 3.75, L, 0.28, 0.3, stone);
      if (height > 8) box(solid, L / 2, height - 0.55, L, 0.55, 0.45, stone);
      if (height > 11) box(solid, L / 2, height * 0.62, L, 0.16, 0.16, stone);
      // pilastry na końcach i co kilka metrów
      const bays = Math.max(1, Math.round(L / 4.2));
      const wide = L / bays;
      for (let j = 0; j <= bays; j++)
        box(solid, Math.min(L - 0.2, Math.max(0.2, j * wide)), 0, 0.4, height > 8 ? height - 0.5 : 3.75, 0.13, stone);
      const shop = SHOPS[Math.floor(R() * SHOPS.length)]!;
      for (let j = 0; j < bays; j++) {
        const l = (j + 0.5) * wide;
        const door = R() < 0.24;
        box(lit, l, door ? 0.1 : 0.65, wide * (door ? 0.36 : 0.72), door ? 2.5 : 2, 0.1, night ? '#e8c98a' : '#2f3a41');
        if (door) box(solid, l, 0.1, wide * 0.17, 2.4, 0.16, '#5a4030');
        const sign = R() < 0.6 ? shop : SHOPS[Math.floor(R() * SHOPS.length)]!;
        box(solid, l, 2.95, wide * 0.82, 0.55, 0.2, sign);
        // markiza nie wystaje dalej niż metr, bo tuż za chodnikiem stoi mur z siatką
        if (R() < 0.3) {
          const [x0, x1] = [l - wide * 0.4, l + wide * 0.4];
          const v = (t: number, d: number, h: number): P3 => [p[0] + ux * t + nx * d, y + h, p[1] + uz * t + nz * d];
          solid.quad(v(x0, 0.1, 2.95), v(x1, 0.1, 2.95), v(x1, 0.85, 2.5), v(x0, 0.85, 2.5), sign);
        }
        // okna pięter w obramowaniach
        for (let f = 4.6; f + 1.9 < height - 0.6; f += 3.3) {
          box(solid, l, f - 0.18, wide * 0.42, 0.16, 0.22, stone);
          box(solid, l, f + 1.75, wide * 0.42, 0.2, 0.2, stone);
          box(solid, l, f, wide * 0.36, 1.75, 0.1, '#e9e6de');
          for (const part of [-1, 1])
            box(
              lit,
              l + part * wide * 0.083,
              f + 0.1,
              wide * 0.14,
              1.55,
              0.13,
              night && R() < 0.4 ? '#ffdf9c' : '#2d363d',
            );
        }
      }
      // lukarny i kominy nad gzymsem
      if (height > 9 && L > 7 && R() < 0.7)
        for (let j = 0; j < bays; j += 2) {
          box(solid, (j + 0.5) * wide, height, 1.5, 1.7, 1.4, stone, -1.8);
          box(lit, (j + 0.5) * wide, height + 0.35, 0.9, 1, 0.1, night ? '#ffdf9c' : '#4d5a62', -0.42);
        }
      if (R() < 0.8) box(solid, L * (0.2 + 0.6 * R()), height, 1.1, 1.9, 0.7, '#8a4a3a', -3.6);
    }
  }
}

/** Model GLB na swoim miejscu. Bryły bez obrazków dostają materiał miasta, więc rozstępują się przed kamerą jak domy. */
function place(c: BuildTools, { at, scene }: ReadyModel): void {
  const y = c.hB(at.x, at.z) + at.uniesienie;
  scene.position.set(at.x, y, at.z);
  scene.rotation.y = (-at.obrot * Math.PI) / 180;
  scene.scale.setScalar(at.skala);
  scene.updateMatrixWorld(true);
  const plain = new c.Geo();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = (Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material) as THREE.MeshStandardMaterial;
    if (!mesh.geometry.getAttribute('normal')) mesh.geometry.computeVertexNormals();
    if (material.map) {
      const copy = c.add(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), material, { cast: true });
      copy.name = at.nazwa;
    } else plain.add(mesh.geometry, mesh.geometry.getAttribute('color') ? null : material.color, mesh.matrixWorld);
  });
  if (plain.p.length) c.add(plain.build(), c.vm(), { cast: true });
  if (c.night && at.sygnaly?.length) c.scene.add(signals(at.sygnaly, scene.matrixWorld, c.hB));
}
