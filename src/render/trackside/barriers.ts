/**
 * Szczegóły band: spoiny bloków, ucha do podnoszenia, rzędy opon i brud przy ziemi, a z tyłu słupy z zastrzałami.
 * Same bandy stoją w otoczeniu toru i według nich liczy się uderzenie (src/sim/walls.ts), więc tutaj niczego nie
 * przesuwamy: nakładamy tylko warstwę na ich ściany i dostawiamy słupy za nimi, poza zasięgiem aut.
 *
 * Warstwa leży na całym torze, a z daleka sama się wygładza. Słupy to jedna bryła powielona blisko auta.
 */
import * as THREE from 'three';
import { rng } from '../scene/geo.ts';
import type { Rail, ScenePath } from '../scene/path.ts';
import { Frame, Solids, type V3 } from './kit.ts';

/** Kawałek bandy, po którym obraz się powtarza (m): jeden blok betonu albo sześć opon. */
const TILE = 4;
/** Pasy wspólnej tekstury od góry: mur z góry, opony z góry, przód muru, przód osłony. */
const SIZE = 512;
const BANDS = { top: [0, 96], tyres: [104, 296], face: [304, 400], belt: [408, 504] } as const;
type Band = keyof typeof BANDS;

/** Tak daleko (m) od auta stoją słupy; siatka przelicza się co tyle metrów jazdy. */
const REACH = 130;
const STEP = 12;

const TYRES = 6;
const ROWS = 3;
/** Osłona z opon: najpierw pas gumy, potem trzy rzędy opon (część głębokości). */
const STRAP = 0.17;

function skin(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const x = canvas.getContext('2d')!;
  const r = rng(11);
  const band = (name: Band, draw: (h: number) => void): void => {
    const [from, to] = BANDS[name];
    x.save();
    x.beginPath();
    x.rect(0, from, SIZE, to - from);
    x.clip();
    x.translate(0, from);
    draw(to - from);
    x.restore();
  };
  const fill = (color: string, a: number, b: number, w: number, h: number): void => {
    x.fillStyle = color;
    x.fillRect(a, b, w, h);
  };
  /** Spoina bloków na szwie obrazu: ciemna szczelina i jaśniejsza krawędź obok. */
  const joint = (h: number): void => {
    for (const at of [0, SIZE]) {
      fill('rgba(20,22,26,.85)', at - 4, 0, 8, h);
      fill('rgba(255,255,255,.35)', at + 4, 0, 4, h);
      fill('rgba(20,22,26,.25)', at - 8, 0, 4, h);
    }
  };
  const stains = (h: number, count: number, up: boolean): void => {
    for (let k = 0; k < count; k++) {
      const a = r() * SIZE;
      const long = h * (0.25 + 0.6 * r());
      fill(`rgba(40,38,34,${0.05 + 0.1 * r()})`, a, up ? h - long : 0, 3 + r() * 12, long);
    }
  };
  band('top', (h) => {
    stains(h, 26, false);
    // odbojnik przy krawędzi od toru i dwa ucha do podnoszenia bloku
    fill('rgba(30,32,36,.55)', 0, h - 9, SIZE, 5);
    for (const u of [0.25, 0.75]) {
      fill('rgba(24,26,30,.8)', u * SIZE - 17, h / 2 - 9, 34, 18);
      fill('rgba(190,194,200,.95)', u * SIZE - 11, h / 2 - 3, 22, 6);
    }
    joint(h);
  });
  band('tyres', (h) => {
    // od dołu obrazu: pas gumy ze śrubami, dalej opony widziane z góry
    const strap = h * STRAP;
    for (let k = 0; k < 8; k++) fill('rgba(18,19,22,.8)', (k + 0.5) * (SIZE / 8) - 4, h - strap / 2 - 4, 8, 8);
    fill('#17181b', 0, 0, SIZE, h - strap);
    const each = (h - strap) / ROWS;
    const wide = SIZE / TYRES;
    const ring = (u: number, v: number, k: number, color: string): void => {
      x.fillStyle = color;
      x.beginPath();
      x.ellipse(u, v, wide * k, each * k, 0, 0, 7);
      x.fill();
    };
    for (let row = 0; row < ROWS; row++)
      for (let k = -1; k <= TYRES; k++) {
        const u = (k + 0.5 + (row % 2) * 0.5) * wide;
        const v = (row + 0.5) * each;
        const light = 44 + ((((k + TYRES) % TYRES) * 7 + row * 5) % 16);
        ring(u, v, 0.49, `rgb(${light},${light + 2},${light + 6})`);
        ring(u, v, 0.4, `rgb(${light + 22},${light + 24},${light + 28})`);
        ring(u, v, 0.3, `rgb(${light - 6},${light - 5},${light - 2})`);
        ring(u, v, 0.24, '#0b0c0e');
      }
  });
  const ground = (h: number): void => {
    const g = x.createLinearGradient(0, h, 0, h * 0.62);
    g.addColorStop(0, 'rgba(46,40,30,.62)');
    g.addColorStop(0.35, 'rgba(46,40,30,.28)');
    g.addColorStop(1, 'rgba(46,40,30,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, SIZE, h);
  };
  band('face', (h) => {
    // reklam nie brudzimy powyżej dolnego pasa, żeby zostały czytelne
    ground(h);
    joint(h);
    fill('rgba(255,255,255,.3)', 0, 0, SIZE, 4);
  });
  band('belt', (h) => {
    ground(h);
    stains(h, 12, true);
    for (const at of [0, 0.5, 1]) {
      fill('rgba(20,20,22,.55)', at * SIZE - 3, 0, 6, h);
      for (const v of [0.14, 0.5, 0.86]) fill('rgba(214,217,221,.9)', at * SIZE + 9, v * h - 3, 6, 6);
    }
    fill('rgba(255,255,255,.22)', 0, 0, SIZE, 4);
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Jeden metr słupów za bandą, wzdłuż osi f: słup z zastrzałem albo słup z dwiema szynami za oponami. */
function posts(corner: boolean): THREE.BufferGeometry {
  const s = new Solids();
  const o = new Frame([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]);
  const [zinc, dark] = ['#a3a8af', '#6f757d'];
  s.box(o, [0.04, 0.2], [-0.4, 1.32], [0, 0.045], zinc);
  if (corner) {
    for (const u of [0.42, 0.95]) {
      s.box(o, [0.02, 0.1], [u - 0.16, u - 0.03], [0, 1], zinc);
      s.box(o, [0.02, 0.1], [u + 0.03, u + 0.16], [0, 1], zinc);
      s.box(o, [0.05, 0.07], [u - 0.03, u + 0.03], [0, 1], dark);
    }
    return s.build();
  }
  s.rod(o.at(0.12, 1.05, 0.022), o.at(0.95, -0.2, 0.022), 0.05, dark, 5);
  s.box(o, [0.7, 1.15], [-0.4, 0.07], [-0.06, 0.1], '#8b8f95');
  s.rod(o.at(0.12, 1.24, 0), o.at(0.12, 1.24, 1), 0.035, zinc, 5);
  return s.build();
}

interface Window {
  readonly mesh: THREE.InstancedMesh;
  /** Środek i macierz każdego odcinka tego rodzaju. */
  readonly at: ReadonlyArray<readonly [number, number]>;
  readonly matrix: readonly THREE.Matrix4[];
}

/** Dłuższy odcinek dostaje kilka słupów, żeby stały co 2-4 m jak przy prawdziwych bandach. */
function matrices({ back, front }: Rail): THREE.Matrix4[] {
  // oś r bryły ma pokazywać od toru, za bandę, więc po lewej stronie toru odcinek biegnie od końca
  const [[sx, , sz], [ex, , ez]] = back;
  const right = (back[0][0] - front[0][0]) * (sz - ez) + (back[0][2] - front[0][2]) * (ex - sx) > 0;
  const [a, b] = right ? back : [back[1], back[0]];
  const long = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (long < 0.8) return [];
  const f = [(b[0] - a[0]) / long, (b[1] - a[1]) / long, (b[2] - a[2]) / long] as const;
  const n = Math.max(1, Math.round(long / 3));
  const each = long / n;
  return Array.from({ length: n }, (_, k) => {
    const t = k / n;
    const p = a.map((v, i) => v + (b[i]! - v) * t);
    // prettier-ignore
    return new THREE.Matrix4().set(
      -f[2], 0, f[0] * each, p[0]!,
      0,     1, f[1] * each, p[1]!,
      f[0],  0, f[2] * each, p[2]!,
      0,     0, 0,           1,
    );
  });
}

export class Barriers {
  readonly group = new THREE.Group();
  private readonly windows: Window[];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly steel = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  private focus: readonly [number, number] = [Infinity, Infinity];

  constructor({ rails = [] }: Pick<ScenePath, 'rails'>) {
    this.material = new THREE.MeshStandardMaterial({
      map: skin(),
      transparent: true,
      depthWrite: false,
      roughness: 0.85,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    });
    const cover = new THREE.Mesh(this.cover(rails), this.material);
    cover.receiveShadow = true;
    cover.renderOrder = 8;
    this.group.add(cover);
    this.windows = [false, true].flatMap((corner) => {
      const matrix = rails.filter((r) => r.corner === corner).flatMap(matrices);
      if (!matrix.length) return [];
      const at = matrix.map(({ elements: e }) => [e[12]!, e[14]!] as const);
      const mesh = new THREE.InstancedMesh(posts(corner), this.steel, most(at));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
      return [{ mesh, at, matrix }];
    });
  }

  /** Warstwa na górnej i przedniej ścianie każdego odcinka. */
  private cover(rails: readonly Rail[]): THREE.BufferGeometry {
    const [position, uv, index]: [number[], number[], number[]] = [[], [], []];
    const quad = (corners: readonly V3[], u: number, v: number, name: Band): void => {
      const k = position.length / 3;
      for (const c of corners) position.push(...c);
      const [top, bottom] = BANDS[name].map((y) => 1 - y / SIZE) as [number, number];
      uv.push(u, bottom, v, bottom, v, top, u, top);
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    let run = 0;
    let last: V3 | null = null;
    for (const { front, back, height, corner } of rails) {
      const [a, b] = front;
      const near = last && Math.hypot(last[0] - a[0], last[2] - a[2]) < 0.05;
      if (!near) run = 0;
      last = b;
      const long = Math.hypot(b[0] - a[0], b[2] - a[2]) / TILE;
      const up = ([x, y, z]: V3, h: number): V3 => [x, y + h, z];
      quad(
        [up(a, height), up(b, height), up(back[1], height), up(back[0], height)],
        run,
        run + long,
        corner ? 'tyres' : 'top',
      );
      quad([a, b, up(b, height), up(a, height)], run, run + long, corner ? 'belt' : 'face');
      run = (run + long) % 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  /** Słupy wokół punktu, na który patrzy kamera; near: z większej wysokości i tak są cieńsze niż piksel. */
  update(x: number, z: number, near: boolean): void {
    for (const { mesh } of this.windows) mesh.visible = near;
    if (!near || Math.hypot(x - this.focus[0], z - this.focus[1]) < STEP) return;
    this.focus = [x, z];
    for (const { mesh, at, matrix } of this.windows) {
      let n = 0;
      at.forEach(([a, b], i) => {
        if (n < mesh.instanceMatrix.count && Math.hypot(a - x, b - z) < REACH) mesh.setMatrixAt(n++, matrix[i]!);
      });
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.windows) mesh.dispose();
    this.material.map?.dispose();
    this.material.dispose();
    this.steel.dispose();
  }
}

/** Ile słupów najwyżej mieści się naraz w zasięgu, z zapasem na punkt między próbkami. */
function most(at: ReadonlyArray<readonly [number, number]>): number {
  let best = 0;
  for (let i = 0; i < at.length; i += 6) {
    const [x, z] = at[i]!;
    let n = 0;
    for (const [a, b] of at) if (Math.hypot(a - x, b - z) < REACH + 20) n++;
    best = Math.max(best, n);
  }
  return Math.min(at.length, best + 8);
}
