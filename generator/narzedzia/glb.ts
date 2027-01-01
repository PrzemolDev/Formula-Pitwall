/** Najmniejszy zapis modelu GLB: jedna siatka z barwami w wierzchołkach. Czyta go gra i każdy program do modeli 3D. */
import { ShapeUtils, Vector2 } from 'three';

export type P3 = readonly [number, number, number];
/** Rzut w metrach: x na wschód, y na północ. */
export type P2 = readonly [number, number];

const srgb = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const barwa = (hex: string): P3 => {
  const n = parseInt(hex.slice(1), 16);
  return [srgb((n >> 16) / 255), srgb(((n >> 8) & 255) / 255), srgb((n & 255) / 255)];
};

/** Prostokąt na ścianie: od-do wzdłuż niej, od-do w górę i odsunięcie na zewnątrz (m). */
export type Plat = (u0: number, u1: number, y0: number, y1: number, przed: number, kolor: string) => void;
export const lewoskretny = (r: readonly P2[]): P2[] =>
  r.reduce((s, [x, y], i) => s + x * r[(i + 1) % r.length]![1] - r[(i + 1) % r.length]![0] * y, 0) < 0
    ? [...r].reverse()
    : [...r];

export class Siatka {
  readonly p: number[] = [];
  readonly n: number[] = [];
  readonly c: number[] = [];

  /** Trójkąt w kolejności przeciwnej do ruchu wskazówek, patrząc z zewnątrz. */
  trojkat(a: P3, b: P3, c: P3, kolor: string): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (l < 1e-9) return;
    const k = barwa(kolor);
    for (const q of [a, b, c]) {
      this.p.push(...q);
      this.n.push(n[0]! / l, n[1]! / l, n[2]! / l);
      this.c.push(...k);
    }
  }
  /** Płaski wielokąt wypukły. */
  sciana(punkty: readonly P3[], kolor: string): void {
    for (let i = 1; i + 1 < punkty.length; i++) this.trojkat(punkty[0]!, punkty[i]!, punkty[i + 1]!, kolor);
  }
  /** Bryła między dwoma wielokątami o tej samej liczbie rogów; rogi idą przeciwnie do wskazówek, patrząc z góry. */
  bryla(dol: readonly P3[], gora: readonly P3[], kolor: string, wieko: string | null = kolor): void {
    const n = dol.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.sciana([dol[i]!, dol[j]!, gora[j]!, gora[i]!], kolor);
    }
    if (wieko) this.sciana(gora, wieko);
  }

  /** Płaski dach albo taras o dowolnym obrysie, także wklęsłym. */
  taras(obrys: readonly P2[], y: number, kolor: string): void {
    const r = lewoskretny(obrys);
    for (const [a, b, c] of ShapeUtils.triangulateShape(
      r.map(([e, n]) => new Vector2(e, n)),
      [],
    ) as Array<[number, number, number]>)
      this.trojkat([r[a]![0], y, -r[a]![1]], [r[b]![0], y, -r[b]![1]], [r[c]![0], y, -r[c]![1]], kolor);
  }
  /** Bryła o pionowych ścianach. `lico` dorysowuje każdą ścianę: dostaje jej układ, długość i numer. */
  budynek(
    obrys: readonly P2[],
    [y0, y1]: readonly [number, number],
    kolor: string,
    dach: string | null,
    lico?: (plat: Plat, dlugosc: number, nr: number) => void,
  ): void {
    const r = lewoskretny(obrys);
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.05) return;
      const [ux, uy] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const plat: Plat = (u0, u1, v0, v1, przed, barwa) => {
        const q = (u: number, v: number): P3 => [a[0] + ux * u + uy * przed, v, -(a[1] + uy * u - ux * przed)];
        this.sciana([q(u0, v0), q(u1, v0), q(u1, v1), q(u0, v1)], barwa);
      };
      plat(0, L, y0, y1, 0, kolor);
      lico?.(plat, L, i);
    });
    if (dach) this.taras(r, y1, dach);
  }

  /**
   * Zapis do GLB. Takie same wierzchołki są wspólne, a położenia, normalne i barwy mają postać krótkich liczb całkowitych
   * (KHR_mesh_quantization), więc plik jest około czterech razy mniejszy. Dokładność położenia: 1/65535 największego wymiaru.
   */
  glb(nazwa: string): Uint8Array {
    const os = [0, 1, 2];
    const od = os.map((i) => this.p.reduce((m, v, k) => (k % 3 === i ? Math.min(m, v) : m), Infinity));
    const po = os.map((i) => this.p.reduce((m, v, k) => (k % 3 === i ? Math.max(m, v) : m), -Infinity));
    const skala = Math.max(...os.map((i) => po[i]! - od[i]!), 1e-6);
    const znane = new Map<string, number>();
    const wierzcholki: number[][] = [];
    const kolejnosc: number[] = [];
    for (let i = 0; i < this.p.length; i += 3) {
      const w = [
        ...os.map((k) => Math.round(((this.p[i + k]! - od[k]!) / skala) * 65535)),
        ...os.map((k) => Math.round(this.n[i + k]! * 127)),
        ...os.map((k) => Math.round(this.c[i + k]! * 65535)),
      ];
      const klucz = w.join();
      let nr = znane.get(klucz);
      if (nr === undefined) {
        nr = wierzcholki.length;
        znane.set(klucz, nr);
        wierzcholki.push(w);
      }
      kolejnosc.push(nr);
    }
    const ile = wierzcholki.length;
    const duzo = ile > 65535;
    // na wierzchołek 20 bajtów: położenie 3 × 2 + 2, normalna 3 × 1 + 1, barwa 3 × 2 + 2
    const [iP, iN, iC] = [0, ile * 8, ile * 12];
    const iK = ile * 20;
    const dlugoscK = kolejnosc.length * (duzo ? 4 : 2);
    const dane = iK + Math.ceil(dlugoscK / 4) * 4;
    const widok = (byteOffset: number, byteLength: number, byteStride?: number): object => ({
      ...{ buffer: 0, byteOffset, byteLength },
      ...(byteStride ? { byteStride } : {}),
    });
    const opis = {
      asset: { version: '2.0', generator: 'Formula Pitwall' },
      extensionsUsed: ['KHR_mesh_quantization'],
      extensionsRequired: ['KHR_mesh_quantization'],
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: nazwa, translation: od, scale: [skala, skala, skala] }],
      materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 } }],
      meshes: [
        { name: nazwa, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, material: 0 }] },
      ],
      accessors: [
        {
          ...{ bufferView: 0, componentType: 5123, normalized: true, count: ile, type: 'VEC3', min: [0, 0, 0] },
          max: os.map((i) => Math.round(((po[i]! - od[i]!) / skala) * 65535)),
        },
        { bufferView: 1, componentType: 5120, normalized: true, count: ile, type: 'VEC3' },
        { bufferView: 2, componentType: 5123, normalized: true, count: ile, type: 'VEC3' },
        { bufferView: 3, componentType: duzo ? 5125 : 5123, count: kolejnosc.length, type: 'SCALAR' },
      ],
      bufferViews: [widok(iP, ile * 8, 8), widok(iN, ile * 4, 4), widok(iC, ile * 8, 8), widok(iK, dlugoscK)],
      buffers: [{ byteLength: dane }],
    };
    const koduj = (o: object): Uint8Array => {
      const b = new TextEncoder().encode(JSON.stringify(o));
      const z = new Uint8Array(Math.ceil(b.length / 4) * 4).fill(0x20);
      z.set(b);
      return z;
    };
    const json = koduj(opis);
    const wynik = new Uint8Array(12 + 8 + json.length + 8 + dane);
    const w = new DataView(wynik.buffer);
    [0x46546c67, 2, wynik.length, json.length, 0x4e4f534a].forEach((v, i) => w.setUint32(i * 4, v, true));
    wynik.set(json, 20);
    w.setUint32(20 + json.length, dane, true);
    w.setUint32(24 + json.length, 0x004e4942, true);
    const start = 28 + json.length;
    wierzcholki.forEach((q, i) => {
      for (const k of os) {
        w.setUint16(start + iP + i * 8 + k * 2, q[k]!, true);
        w.setInt8(start + iN + i * 4 + k, q[3 + k]!);
        w.setUint16(start + iC + i * 8 + k * 2, q[6 + k]!, true);
      }
    });
    kolejnosc.forEach((q, i) =>
      duzo ? w.setUint32(start + iK + i * 4, q, true) : w.setUint16(start + iK + i * 2, q, true),
    );
    return wynik;
  }
}
