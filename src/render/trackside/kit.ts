/**
 * Wspólny zestaw do budowania obiektów przy torze: układy współrzędnych, bryły i jedna tekstura z napisami.
 * Wszystkie konstrukcje toru trafiają do jednej siatki, a wszystkie znaki do drugiej, więc liczba obiektów
 * nie zwiększa liczby poleceń rysowania.
 */
import * as THREE from 'three';
import { Geo } from '../scene/geo.ts';

export type V3 = readonly [number, number, number];
type Range = readonly [number, number];

const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Miejscowy układ obiektu: r w prawo, u w górę, f w kierunku jazdy. */
export class Frame {
  readonly origin: V3;
  readonly r: V3;
  readonly u: V3;
  readonly f: V3;

  constructor(origin: V3, r: V3, u: V3, f: V3) {
    this.origin = origin;
    this.r = r;
    this.u = u;
    this.f = f;
  }
  /** heading: kierunek na mapie (rad), w którym patrzy oś f. */
  static facing({ x, y, z }: { x: number; y: number; z: number }, heading: number): Frame {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    return new Frame([x, y, z], [-s, 0, c], [0, 1, 0], [c, 0, s]);
  }
  at(r: number, u: number, f: number): V3 {
    return add(add(add(this.origin, this.r, r), this.u, u), this.f, f);
  }
  /** Rogi prostokąta na ścianie tablicy, od lewego dolnego, patrząc na przód. */
  corners([r0, r1]: Range, [u0, u1]: Range, f: number): readonly [V3, V3, V3, V3] {
    return [this.at(r0, u0, f), this.at(r1, u0, f), this.at(r1, u1, f), this.at(r0, u1, f)];
  }
  /** Układ tablicy odchylonej od pionu: u biegnie w górę po tablicy, a -f wychodzi z jej przodu. */
  tilted(r: number, u: number, f: number, tilt: number): Frame {
    const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
    const zero: V3 = [0, 0, 0];
    return new Frame(
      this.at(r, u, f),
      this.r,
      add(add(zero, this.u, c), this.f, s),
      add(add(zero, this.f, c), this.u, -s),
    );
  }
  /** Macierz, która ustawia płaską siatkę 1×1 (x w prawo, y w górę, przód ku nadjeżdżającym). */
  matrix(w: number, h: number, r = 0, u = 0, f = 0): THREE.Matrix4 {
    const [R, U, F] = [this.r, this.u, this.f];
    const p = this.at(r, u, f);
    // prettier-ignore
    return new THREE.Matrix4().set(
      R[0] * w, U[0] * h, -F[0], p[0],
      R[1] * w, U[1] * h, -F[1], p[1],
      R[2] * w, U[2] * h, -F[2], p[2],
      0, 0, 0, 1,
    );
  }
}

/** Bryły o jednym materiale i kolorach w wierzchołkach. */
export class Solids {
  private readonly geo = new Geo();
  private count = 0;

  quad(a: V3, b: V3, c: V3, d: V3, color: string): void {
    this.count++;
    this.geo.quad([...a], [...b], [...c], [...d], color);
  }
  box(at: Frame, [r0, r1]: Range, [u0, u1]: Range, [f0, f1]: Range, color: string, top = color): void {
    const p = (r: number, u: number, f: number): V3 => at.at(r, u, f);
    this.quad(p(r0, u0, f0), p(r1, u0, f0), p(r1, u1, f0), p(r0, u1, f0), color);
    this.quad(p(r1, u0, f1), p(r0, u0, f1), p(r0, u1, f1), p(r1, u1, f1), color);
    this.quad(p(r0, u0, f1), p(r0, u0, f0), p(r0, u1, f0), p(r0, u1, f1), color);
    this.quad(p(r1, u0, f0), p(r1, u0, f1), p(r1, u1, f1), p(r1, u1, f0), color);
    this.quad(p(r0, u1, f0), p(r1, u1, f0), p(r1, u1, f1), p(r0, u1, f1), top);
    this.quad(p(r0, u0, f1), p(r1, u0, f1), p(r1, u0, f0), p(r0, u0, f0), color);
  }
  /** Pręt między dwoma punktami. */
  rod(a: V3, b: V3, radius: number, color: string, sides = 5): void {
    this.count++;
    this.geo.tube([...a], [...b], radius, color, sides);
  }
  /** Kratownica: cztery pasy i skratowanie wzdłuż odcinka a-b, bok przekroju w metrach. */
  truss(at: Frame, a: V3, b: V3, side: number, color: string): void {
    const h = side / 2;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const across = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
    const corner = (t: number, k: number): V3 => {
      const [p, q] = [k & 1 ? h : -h, k & 2 ? h : -h];
      const [r, u, f] = [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as [number, number, number];
      return across ? at.at(r, u + p, f + q) : at.at(r + p, u, f + q);
    };
    for (let k = 0; k < 4; k++) this.rod(corner(0, k), corner(1, k), 0.07, color, 4);
    const n = Math.max(1, Math.round(long / (side * 1.3)));
    for (let i = 0; i < n; i++)
      for (const [k, m] of [
        [0, 1],
        [2, 3],
        [0, 2],
        [1, 3],
      ] as const)
        this.rod(corner(i / n, i % 2 ? k : m), corner((i + 1) / n, i % 2 ? m : k), 0.035, color, 3);
  }
  get empty(): boolean {
    return this.count === 0;
  }
  build(): THREE.BufferGeometry {
    return this.geo.build();
  }
}

interface Cell {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly draw: (x: CanvasRenderingContext2D, w: number, h: number) => void;
  /** Tło komórki, które zostaje, gdy z daleka drobny napis i tak jest nieczytelny. */
  readonly back: string;
}

export const FONT = '"Archivo Variable", Archivo, Arial, sans-serif';
const PAD = 4;

/** Jedna tekstura na wszystkie napisy toru. Komórki dokłada się w trakcie budowania, a obraz powstaje na końcu. */
export class Atlas {
  private readonly cells = new Map<string, Cell>();
  private readonly width = 2048;
  private readonly height = 1024;
  private row = { x: 0, y: 0, h: 0 };

  cell(key: string, w: number, h: number, back: string, draw: Cell['draw']): string {
    if (this.cells.has(key)) return key;
    const { row } = this;
    if (row.x + w + 2 * PAD > this.width) this.row = { x: 0, y: row.y + row.h, h: 0 };
    const { x, y } = this.row;
    if (y + h + 2 * PAD > this.height) throw new Error(`Brak miejsca na znak ${key}`);
    this.cells.set(key, { x: x + PAD, y: y + PAD, w, h, draw, back });
    this.row.x += w + 2 * PAD;
    this.row.h = Math.max(this.row.h, h + 2 * PAD);
    return key;
  }
  /** Tablica z jednym napisem na jednolitym tle. */
  text(text: string, back: string, ink: string, { w = 256, h = 128, size = 0.92, key = '' } = {}): string {
    return this.cell(key || `${text}|${back}|${ink}|${w}`, w, h, back, (x) => {
      x.fillStyle = ink;
      x.font = `900 ${h * size}px ${FONT}`;
      x.fillText(text, w / 2, h * 0.545, w * 0.9);
    });
  }
  uv(key: string): readonly [number, number, number, number] {
    const c = this.cells.get(key)!;
    return [c.x / this.width, 1 - (c.y + c.h) / this.height, (c.x + c.w) / this.width, 1 - c.y / this.height];
  }
  texture(readable = true): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [this.width, this.height];
    const x = canvas.getContext('2d')!;
    for (const c of this.cells.values()) {
      x.save();
      x.fillStyle = c.back;
      // margines w kolorze tła chroni przed przenikaniem sąsiednich komórek w pomniejszonej teksturze
      x.fillRect(c.x - PAD, c.y - PAD, c.w + 2 * PAD, c.h + 2 * PAD);
      x.beginPath();
      x.rect(c.x, c.y, c.w, c.h);
      x.clip();
      x.translate(c.x, c.y);
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      if (readable) c.draw(x, c.w, c.h);
      x.restore();
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
}

/** Czworokąty z obrazem ze wspólnej tekstury. */
export class Decals {
  readonly atlas: Atlas;
  private readonly position: number[] = [];
  private readonly corner: Array<readonly [string, number, number]> = [];
  private readonly index: number[] = [];

  constructor(atlas: Atlas) {
    this.atlas = atlas;
  }
  /** Rogi od lewego dolnego, przeciwnie do ruchu wskazówek zegara, patrząc na przód. */
  quad(a: V3, b: V3, c: V3, d: V3, cell: string): void {
    const k = this.position.length / 3;
    this.position.push(...a, ...b, ...c, ...d);
    this.corner.push([cell, 0, 0], [cell, 1, 0], [cell, 1, 1], [cell, 0, 1]);
    this.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /** Prostokąt na przedniej ścianie tablicy. */
  face(at: Frame, [r0, r1]: Range, [u0, u1]: Range, f: number, cell: string): void {
    this.quad(...at.corners([r0, r1], [u0, u1], f), cell);
  }
  get empty(): boolean {
    return this.index.length === 0;
  }
  /** Wywołaj po dodaniu wszystkich komórek: położenia w teksturze są wtedy ostateczne. */
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    const uv = this.corner.flatMap(([cell, u, v]) => {
      const [u0, v0, u1, v1] = this.atlas.uv(cell);
      return [u ? u1 : u0, v ? v1 : v0];
    });
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}
