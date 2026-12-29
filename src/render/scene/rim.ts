/**
 * Felga koła w wersji na zbliżenia: prawdziwe szprychy, piasta, nakrętka i bęben hamulca w głębi. W pozostałych wersjach
 * felga jest tylko narysowana na płaskiej tarczy. Barwy bierze z tego samego obrazu opony, więc rozmycie w ruchu działa
 * bez zmian.
 */
import * as THREE from 'three';
import { TYRE_REACH, TYRE_SPOKES } from './tyre.ts';

/** Do tego promienia (część promienia koła) znika płaska tarcza. */
const CUT = 0.64;
/** Promień na obrazie, na którym jest sama guma. */
const RUBBER = 0.66;
const SEGMENTS = 48;
/** Przekrój szprychy wzdłuż promienia: promień, szerokość, cofnięcie lica od krawędzi felgi (m). */
const SPOKE: ReadonlyArray<readonly [r: number, wide: number, back: number]> = [
  [0.13, 0.11, 0.05],
  [0.24, 0.07, 0.042],
  [0.42, 0.058, 0.026],
  [0.54, 0.074, 0.014],
  [0.595, 0.12, 0.012],
];
const DEEP = 0.022;
const TAU = 2 * Math.PI;

type Point = readonly [x: number, y: number, z: number];
type Ink = readonly [r: number, angle: number | null];

/** Ciemne miejsce obrazu między szprychami. */
const GAP = Math.PI / TYRE_SPOKES;

export interface CloseWheel {
  readonly geometry: THREE.BufferGeometry;
  /** Tyle wierzchołków ma koło bez szprych; szprychy są na końcu, więc przy szybkim obrocie można ich nie rysować. */
  readonly plain: number;
}

/** Koło wersji wyścigowej z tą samą oponą i nową felgą. */
export function closeWheel(wheel: THREE.BufferGeometry): CloseWheel {
  const from = wheel.index ? wheel.toNonIndexed() : wheel;
  const p = from.attributes['position']!;
  const n = from.attributes['normal']!;
  const uv = from.attributes['uv']!;
  let radius = 0;
  let [left, right, face] = [0, 0, 0];
  for (let i = 0; i < p.count; i++) radius = Math.max(radius, Math.hypot(p.getX(i), p.getY(i)));
  // strony obrazu i strona zewnętrzna wynikają z bryły, więc działa to tak samo dla czterech kół
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i)) / radius;
    if (r < 0.75 || r > 0.9) continue;
    const drawn = Math.hypot(uv.getX(i) - 0.5, uv.getY(i) - 0.5) * 2 * TYRE_REACH;
    if (Math.abs(drawn - r) > 0.01) continue;
    left += (uv.getX(i) - 0.5) * p.getX(i);
    right += (uv.getY(i) - 0.5) * p.getY(i);
  }
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getY(i)) / radius;
    if (r > 0.65 && r < CUT + 0.07 && Math.abs(p.getZ(i)) > Math.abs(face) && n.getZ(i) * p.getZ(i) > 0)
      face = p.getZ(i);
  }
  const [sx, sy, out] = [Math.sign(left), Math.sign(right), Math.sign(face)];
  const rim = Math.abs(face);
  const position: number[] = [];
  const normal: number[] = [];
  const map: number[] = [];

  for (let i = 0; i < p.count; i += 3) {
    const corners = [i, i + 1, i + 2];
    if (corners.some((k) => Math.hypot(p.getX(k), p.getY(k)) < CUT * radius)) continue;
    // wewnętrzna strona koła to goła guma, bez rozciągniętych kawałków napisu
    const bare = corners.some((k) => Math.hypot(uv.getX(k) - 0.5, uv.getY(k) - 0.5) > 0.5);
    for (const k of corners) {
      position.push(p.getX(k), p.getY(k), p.getZ(k));
      normal.push(n.getX(k), n.getY(k), n.getZ(k));
      if (bare) map.push(0.5 + RUBBER / 2 / TYRE_REACH, 0.5);
      else map.push(uv.getX(k), uv.getY(k));
    }
  }

  // punkt w układzie obrazu: promień 1 to brzeg opony, z w metrach na zewnątrz auta
  const put = (at: Point, facing: Point, ink: Ink): void => {
    position.push(at[0] * sx * radius, at[1] * sy * radius, at[2] * out);
    const size = Math.hypot(...facing) || 1;
    normal.push((facing[0] * sx) / size, (facing[1] * sy) / size, (facing[2] * out) / size);
    const angle = ink[1] ?? Math.atan2(at[1], at[0]);
    map.push(0.5 + (Math.cos(angle) * ink[0]) / 2 / TYRE_REACH, 0.5 + (Math.sin(angle) * ink[0]) / 2 / TYRE_REACH);
  };
  // odbicie w lustrze zmienia kierunek trójkątów
  const mirrored = sx * sy * out < 0;
  type Corner = readonly [Point, Point, Ink];
  const four = (a: Corner, b: Corner, c: Corner, d: Corner): void => {
    for (const t of mirrored ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) put(...t);
  };
  const cross = (a: Point, b: Point, c: Point): Point => {
    const [ux, uy, uz] = [(b[0] - a[0]) * radius, (b[1] - a[1]) * radius, b[2] - a[2]];
    const [vx, vy, vz] = [(c[0] - a[0]) * radius, (c[1] - a[1]) * radius, c[2] - a[2]];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  /** Pierścień między dwoma promieniami, z równym cieniowaniem dookoła. */
  const ring = (r0: number, z0: number, r1: number, z1: number, ink: (r: number) => Ink, sides = SEGMENTS): void => {
    const slope = [z1 - z0, (r0 - r1) * radius] as const;
    for (let i = 0; i < sides; i++) {
      const at = (k: number, r: number, z: number): Corner => {
        const a = (k / sides) * TAU;
        const [x, y] = [Math.cos(a), Math.sin(a)];
        const turned = sides === SEGMENTS ? a : ((i + 0.5) / sides) * TAU;
        return [[x * r, y * r, z], [-Math.cos(turned) * slope[0], -Math.sin(turned) * slope[0], slope[1]], ink(r)];
      };
      four(at(i, r0, z0), at(i + 1, r0, z0), at(i + 1, r1, z1), at(i, r1, z1));
    }
  };
  const rubber = (): Ink => [RUBBER, GAP];
  const metal = (): Ink => [0.6, GAP];
  const dark = (r: number): Ink => [Math.min(0.54, Math.max(0.24, r)), GAP];
  const grey = (): Ink => [0.12, GAP];
  const red = (): Ink => [0.045, GAP];
  // rant, ścianka beczki i bęben hamulca
  ring(0.68, rim, 0.645, rim - 0.003, rubber);
  ring(0.645, rim - 0.003, 0.615, rim - 0.006, metal);
  ring(0.615, rim - 0.006, 0.6, rim - 0.03, metal);
  ring(0.6, rim - 0.03, 0.59, rim - 0.075, dark);
  ring(0.59, rim - 0.075, 0.5, rim - 0.075, dark);
  ring(0.5, rim - 0.075, 0.48, rim - 0.062, dark);
  ring(0.48, rim - 0.062, 0.1, rim - 0.062, dark);
  // wnętrze beczki, żeby przez koło w rękach mechanika nie było widać napisów od środka
  ring(0.7, -0.002, 0.685, rim - 0.004, dark);
  // piasta i nakrętka
  ring(0.19, rim - 0.062, 0.165, rim - 0.048, grey);
  ring(0.165, rim - 0.048, 0.1, rim - 0.044, grey);
  ring(0.1, rim - 0.044, 0.092, rim - 0.016, red, 6);
  ring(0.092, rim - 0.016, 0.06, rim - 0.01, red, 6);
  ring(0.06, rim - 0.01, 0, rim - 0.01, red, 6);
  const plain = position.length / 3;

  for (let i = 0; i < TYRE_SPOKES; i++) {
    const a = (i / TYRE_SPOKES) * TAU;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const at = (r: number, side: number, back: number): Point => [
      cos * r - sin * side,
      sin * r + cos * side,
      rim - back,
    ];
    for (let k = 0; k < SPOKE.length - 1; k++) {
      const [r0, w0, b0] = SPOKE[k]!;
      const [r1, w1, b1] = SPOKE[k + 1]!;
      // lico węższe niż podstawa: skośne boki łapią światło
      const strips = [
        [-0.5, DEEP, -0.26, 0],
        [-0.26, 0, 0.26, 0],
        [0.26, 0, 0.5, DEEP],
      ] as const;
      for (const [s0, d0, s1, d1] of strips) {
        const corners = [
          at(r0, s0 * w0, b0 + d0),
          at(r1, s0 * w1, b1 + d0),
          at(r1, s1 * w1, b1 + d1),
          at(r0, s1 * w0, b0 + d1),
        ] as const;
        const facing = cross(corners[0], corners[1], corners[2]);
        const ink = (r: number): Ink => [Math.min(0.55, Math.max(0.2, r)), a];
        four(
          [corners[0], facing, ink(r0)],
          [corners[1], facing, ink(r1)],
          [corners[2], facing, ink(r1)],
          [corners[3], facing, ink(r0)],
        );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(map, 2));
  return { geometry, plain };
}
