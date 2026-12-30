/**
 * Flagi na masztach za trybunami i tkaninowe banery na ich przodzie. Położenia wynikają z rzędów trybun, więc każdy
 * nowy tor dostaje je sam. Wzory są dwubarwne i mają znaki z gry: żaden nie wygląda jak sygnał dla kierowców.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import type { ScenePath } from '../scene/path.ts';
import type { CrowdStand } from '../scene/seats.ts';
import { FONT } from '../trackside/kit.ts';
import { visualRandom } from './fans.ts';
import { sway } from './wind.ts';

/** Co tyle metrów maszt i najwyżej tyle banerów na trybunę. */
const EVERY = 19;
const BANNERS = 7;
const FLAG = { long: 3.1, high: 1.75 } as const;
const BANNER = { long: 4.6, high: 1.05 } as const;

const CELLS = { across: 4, down: 4 } as const;
/** Wzory flag: tło, drugi kolor i znak. Bez jednolitej żółci, czerwieni, zieleni i błękitu, które znaczą coś na torze. */
const FLAGS: ReadonlyArray<readonly [string, string, 'comet' | 'chevron' | 'waves' | 'ring' | 'stripe' | 'split']> = [
  ['#6d49c9', '#efeaf9', 'ring'],
  ['#0d5f5c', '#f3ead8', 'waves'],
  ['#1d1e22', '#d98b4c', 'stripe'],
  ['#153a63', '#dfeaf2', 'chevron'],
  ['#5b2347', '#f3ead8', 'comet'],
  ['#e58aad', '#24476f', 'split'],
  ['#f3ead8', '#0d5f5c', 'chevron'],
  ['#cbb08c', '#3a2413', 'ring'],
];
const TEXTS: ReadonlyArray<readonly [string, string, string]> = [
  ['PITWALL', '#1d1e22', '#f3ead8'],
  ['ORBITA', '#6d49c9', '#efeaf9'],
  ['HALCYON', '#0d5f5c', '#f3ead8'],
  ['OBSIDIAN', '#f3ead8', '#1d1e22'],
  ['MISTRAL', '#24476f', '#f3c1d3'],
  ['NORDVIK', '#dfeaf2', '#153a63'],
  ['JESTEŚMY Z WAMI', '#5b2347', '#f3ead8'],
  ['PEŁNY GAZ', '#d98b4c', '#1d1e22'],
];

type P3 = readonly [number, number, number];

export class Flags {
  readonly group = new THREE.Group();
  private readonly picture: THREE.CanvasTexture;
  private readonly parts: THREE.Mesh[] = [];

  constructor(path: ScenePath, night: boolean) {
    this.picture = paint();
    const cloth = new Sheets();
    const poles: number[] = [];
    for (const stand of path.stands ?? []) this.dress(path, stand, cloth, poles);
    if (cloth.empty) return;
    const material = new THREE.MeshStandardMaterial({
      map: this.picture,
      roughness: 0.85,
      side: THREE.DoubleSide,
      emissive: '#ffffff',
      emissiveMap: this.picture,
      emissiveIntensity: night ? 0.16 : 0,
    });
    sway(material, 'flag');
    // rzeźba fali jest w wierzchołkach, a wzór ma własne współrzędne, bo uv.x mówi, jak daleko jest do masztu
    material.map!.channel = 1;
    this.add(cloth.build(), material, true);
    const steel = new THREE.BufferGeometry();
    steel.setAttribute('position', new THREE.Float32BufferAttribute(poles, 3));
    steel.computeVertexNormals();
    this.add(steel, new THREE.MeshStandardMaterial({ color: '#dfe1e0', roughness: 0.5, side: THREE.DoubleSide }), true);
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, shadow: boolean): void {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.parts.push(mesh);
    this.group.add(mesh);
  }

  private dress(path: ScenePath, { id, rows, face, roof }: CrowdStand, cloth: Sheets, poles: number[]): void {
    let seed = 0;
    for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const random = visualRandom(seed);
    const side = [-face[1], face[0]] as const;
    const along = (p: P3): number => p[0] * side[0] + p[2] * side[1];
    const depth = (p: P3): number => -(p[0] * face[0] + p[2] * face[1]);
    const ends = rows.flatMap(({ a, b }) => [a, b]);
    const [near, far] = [Math.min(...ends.map(depth)), Math.max(...ends.map(depth))];
    const back = ends.filter((p) => depth(p) > far - 1.2);
    const front = ends.filter((p) => depth(p) < near + 1.2);
    const point = (s: number, d: number): readonly [number, number] => [
      side[0] * s - face[0] * d,
      side[1] * s - face[1] * d,
    ];

    // maszty stoją za ostatnim rzędem, a pod dachem wystają ponad niego
    const [from, to] = span(back.map(along));
    const top = Math.max(...back.map((p) => p[1])) + (roof ? 8.6 : 4.2);
    const masts = Math.max(1, Math.round((to - from) / EVERY));
    for (let k = 0; k < masts; k++) {
      const [x, z] = point(from + ((k + 0.5) / masts) * (to - from), far + (roof ? 2.2 : 1.3));
      const ground = (path.GY?.(x, z) ?? 0) - 0.3;
      const high = top + random() * 0.5;
      for (const [wx, wz] of [
        [0.06, 0],
        [0, 0.06],
      ] as const)
        poles.push(
          ...[x - wx, ground, z - wz, x + wx, ground, z + wz, x + wx * 0.6, high, z + wz * 0.6],
          ...[x - wx, ground, z - wz, x + wx * 0.6, high, z + wz * 0.6, x - wx * 0.6, high, z - wz * 0.6],
        );
      // płótno układa się z wiatrem
      const [dx, dz] = [0.76, 0.65];
      cloth.hang(
        [x, high - 0.1, z],
        [dx * FLAG.long, 0, dz * FLAG.long],
        FLAG.high,
        [-dz, 0, dx],
        Math.floor(random() * FLAGS.length),
        8,
      );
    }

    // banery wiszą na barierce pierwszego rzędu
    const [a, b] = span(front.map(along));
    const low = Math.min(...front.map((p) => p[1]));
    const count = Math.min(BANNERS, Math.floor((b - a) / 14));
    for (let k = 0; k < count; k++) {
      // napis czyta się od strony toru, więc obraz biegnie w przeciwną stronę niż rzędy
      const s = a + ((k + 0.25 + random() * 0.5) / count) * (b - a) + BANNER.long / 2;
      const [x, z] = point(s, near - 0.78);
      cloth.drape(
        [x, low + 0.1, z],
        [-side[0] * BANNER.long, 0, -side[1] * BANNER.long],
        BANNER.high,
        [face[0], 0, face[1]],
        FLAGS.length + Math.floor(random() * TEXTS.length),
      );
    }
  }

  update(): void {
    this.group.visible = FX.wind.value > 0;
  }

  dispose(): void {
    for (const m of this.parts) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.picture.dispose();
  }
}

const span = (v: readonly number[]): [number, number] => [Math.min(...v), Math.max(...v)];

/** Zbiera płótna w jedną siatkę. uv.x mówi, jak bardzo dany punkt lata na wietrze, a uv1 niesie obraz. */
class Sheets {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly free: number[] = [];
  private readonly image: number[] = [];
  private readonly index: number[] = [];

  get empty(): boolean {
    return !this.index.length;
  }
  /** Flaga: brzeg przy maszcie jest przypięty, przeciwny lata. */
  hang(at: P3, along: P3, high: number, normal: P3, cell: number, cols: number): void {
    this.sheet(at, along, high, normal, cell, cols, 1, (u) => u);
  }
  /** Baner: górny brzeg i rogi są przywiązane, a dół lekko faluje. */
  drape(at: P3, along: P3, high: number, normal: P3, cell: number): void {
    this.sheet(
      at,
      along,
      high,
      normal,
      cell,
      6,
      2,
      (u, v) => 0.42 * v * Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04)),
    );
  }
  private sheet(
    at: P3,
    along: P3,
    high: number,
    normal: P3,
    cell: number,
    cols: number,
    rows: number,
    loose: (u: number, v: number) => number,
  ): void {
    const start = this.position.length / 3;
    const [cx, cy] = [cell % CELLS.across, Math.floor(cell / CELLS.across)];
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c <= cols; c++) {
        const [u, v] = [c / cols, r / rows];
        this.position.push(at[0] + along[0] * u, at[1] - high * v, at[2] + along[2] * u);
        this.normal.push(...normal);
        this.free.push(loose(u, v), v);
        this.image.push((cx + 0.02 + u * 0.96) / CELLS.across, 1 - (cy + 0.03 + v * 0.94) / CELLS.down);
      }
    const w = cols + 1;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const k = start + r * w + c;
        this.index.push(k, k + 1, k + w + 1, k, k + w + 1, k + w);
      }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.free, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(this.image, 2));
    g.setIndex(this.index);
    return g;
  }
}

/** Jeden obraz ze wszystkimi wzorami: osiem flag i osiem banerów. */
function paint(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const [w, h] = [320, 180];
  canvas.width = w * CELLS.across;
  canvas.height = h * CELLS.down;
  const x = canvas.getContext('2d')!;
  FLAGS.forEach(([one, two, sign], k) => {
    x.save();
    x.translate((k % CELLS.across) * w, Math.floor(k / CELLS.across) * h);
    x.beginPath();
    x.rect(0, 0, w, h);
    x.clip();
    x.fillStyle = one;
    x.fillRect(0, 0, w, h);
    x.fillStyle = x.strokeStyle = two;
    x.lineWidth = 26;
    if (sign === 'split') x.fillRect(0, h / 2, w, h / 2);
    else if (sign === 'stripe') for (const y of [0.24, 0.62]) x.fillRect(0, h * y, w, h * 0.16);
    else {
      x.beginPath();
      if (sign === 'ring') x.arc(w / 2, h / 2, 50, 0, 7);
      else if (sign === 'chevron')
        for (const dx of [0.3, 0.52]) {
          x.moveTo(w * dx, h * 0.12);
          x.lineTo(w * (dx + 0.2), h * 0.5);
          x.lineTo(w * dx, h * 0.88);
        }
      else if (sign === 'waves')
        for (const y of [0.35, 0.68]) {
          x.moveTo(-10, h * y);
          x.bezierCurveTo(w * 0.33, h * (y - 0.34), w * 0.66, h * (y + 0.34), w + 10, h * y);
        }
      x.stroke();
      if (sign === 'comet') {
        x.beginPath();
        x.moveTo(20, h * 0.8);
        x.lineTo(w * 0.72, h * 0.3);
        x.lineTo(w * 0.8, h * 0.62);
        x.fill();
        x.beginPath();
        x.arc(w * 0.78, h * 0.44, 36, 0, 7);
        x.fill();
      }
    }
    x.restore();
  });
  TEXTS.forEach(([text, back, ink], i) => {
    const k = FLAGS.length + i;
    x.save();
    x.translate((k % CELLS.across) * w, Math.floor(k / CELLS.across) * h);
    x.fillStyle = back;
    x.fillRect(0, 0, w, h);
    x.fillStyle = ink;
    x.fillRect(0, h * 0.06, w, h * 0.05);
    x.fillRect(0, h * 0.89, w, h * 0.05);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    // baner jest ponad cztery razy dłuższy niż wysoki, a pole obrazu nie, więc litery są w nim ściśnięte
    x.translate(w / 2, h * 0.52);
    let size = 128;
    x.font = `800 ${size}px ${FONT}`;
    const squeeze = 0.41;
    const long = x.measureText(text).width * squeeze;
    if (long > w * 0.9) size *= (w * 0.9) / long;
    x.font = `800 ${size}px ${FONT}`;
    x.scale(squeeze, 1);
    x.fillText(text, 0, 0);
    x.restore();
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
