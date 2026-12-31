/** Rysunek okolicy toru: samochody na drodze, lotnisko i dwa samoloty w ruchu. Położenia liczy surroundings.ts. */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { Geo } from '../scene/geo.ts';
import { drivers, landing, points, takeOff, travelled, Way, type Around, type Driver, type Flight, type Taxi, type Vehicle, type XZ } from './surroundings.ts'; // prettier-ignore

type Height = (x: number, z: number) => number;
const random = (seed: number): (() => number) => {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};
const build = (g: Geo): THREE.BufferGeometry => g.build() as THREE.BufferGeometry;

/** Pojazd stoi przodem w stronę +x, środek na ziemi. Biały lakier przyjmuje barwę z listy. */
const SHAPES: Readonly<Record<Vehicle, (g: Geo) => void>> = {
  auto: (g) => {
    g.box(0, 0.28, 0, 4.3, 0.62, 1.78, 0, '#ffffff');
    g.box(-0.25, 0.9, 0, 2.3, 0.52, 1.56, 0, '#1b2128', '#ffffff');
    for (const x of [-1.35, 1.35]) g.box(x, 0, 0, 0.64, 0.4, 1.8, 0, '#17181b');
  },
  van: (g) => {
    g.box(-0.45, 0.35, 0, 4.4, 1.9, 1.95, 0, '#ffffff');
    g.box(2.1, 0.35, 0, 1, 1.05, 1.9, 0, '#ffffff');
    g.box(1.86, 1.35, 0, 0.5, 0.7, 1.8, 0, '#1b2128');
    for (const x of [-1.7, 1.6]) g.box(x, 0, 0, 0.72, 0.46, 1.98, 0, '#17181b');
  },
  tir: (g) => {
    g.box(-1.6, 1.05, 0, 12.6, 2.75, 2.5, 0, '#ffffff');
    g.box(6.2, 0.45, 0, 2.2, 2.7, 2.4, 0, '#c9cdd1');
    g.box(7.1, 1.75, 0, 0.5, 1, 2.2, 0, '#1b2128');
    for (const x of [-6.2, -4.9, -3.6, 3.9, 6.4]) g.box(x, 0, 0, 0.95, 0.95, 2.5, 0, '#17181b');
  },
};
const FRONT: Readonly<Record<Vehicle, number>> = { auto: 2.16, van: 2.62, tir: 7.36 };
const BACK: Readonly<Record<Vehicle, number>> = { auto: -2.16, van: -2.66, tir: -7.91 };
const KINDS = ['auto', 'van', 'tir'] as const;
const PAINT = [
  '#e8eaec',
  '#b9bec3',
  '#8b9096',
  '#2a2d32',
  '#17181b',
  '#a3262a',
  '#27497d',
  '#5d6a55',
  '#d8d3c6',
  '#37556b',
];

interface Fleet {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly list: readonly Driver[];
}

/** Pasażerski odrzutowiec 38 m, nos w stronę +x, koła na zerze. Malowanie własne, bez znaków prawdziwych linii. */
function airliner(tail: string): THREE.BufferGeometry {
  const g = new Geo();
  const at = (x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Matrix4 =>
    new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
  const white = '#eef0f1';
  g.tube([-10, 3.6, 0], [15, 3.6, 0], 1.95, white, 14);
  g.add(new THREE.SphereGeometry(1, 14, 10), white, at(15, 3.6, 0, 4, 1.95, 1.95));
  g.tube([-10, 3.6, 0], [-19.5, 4.6, 0], 1.95, white, 14, 0.35);
  g.box(17, 4.15, 0, 1.3, 0.55, 2, 0, '#1b2128');
  for (const side of [-1, 1]) {
    const wing = (root: number, tip: number, long: number, z: number, y: number, up: number, thin: number): void => {
      const p = (x: number, w: number, h: number): [number, number, number] => [x, y + (w / z) * up + h, w * side];
      const [a, b, c, d] = [p(root, 1, 0), p(tip, z, 0), p(tip - long * 0.32, z, 0), p(root - long, 1, 0)];
      const lift = ([x, h, w]: [number, number, number]): [number, number, number] => [x, h + thin, w];
      if (side > 0) {
        g.quad(lift(d), lift(c), lift(b), lift(a), '#c9cdd1');
        g.quad(a, b, c, d, '#a9aeb3');
      } else {
        g.quad(lift(a), lift(b), lift(c), lift(d), '#c9cdd1');
        g.quad(d, c, b, a, '#a9aeb3');
      }
      g.quad(a, lift(a), lift(b), b, '#c9cdd1');
      g.quad(b, lift(b), lift(a), a, '#c9cdd1');
    };
    wing(4.5, -4.5, 6.5, 17.5, 2.6, 1.5, 0.35);
    wing(-15.2, -18.2, 3.6, 6.4, 4.7, 0.5, 0.2);
    g.tube([4.6, 1.75, 5.6 * side], [0.6, 1.75, 5.6 * side], 1.05, tail, 10, 0.8);
    g.box(-1, 0, 2.8 * side, 1.1, 2.2, 0.7, 0, '#2a2d32');
    // rząd okien jako jeden ciemny pas
    for (let x = -9; x < 13; x += 1.1) g.box(x, 4.05, 1.86 * side, 0.45, 0.42, 0.16, 0, '#39424c');
  }
  g.box(13.4, 0, 0, 0.8, 2, 0.5, 0, '#2a2d32');
  const fin = (z: number): Array<[number, number, number]> => [
    [-13, 5.2, z],
    [-17.4, 11.4, z],
    [-19.8, 11.4, z],
    [-18.9, 5, z],
  ];
  const [l, r] = [fin(-0.16), fin(0.16)];
  g.quad(r[0]!, r[3]!, r[2]!, r[1]!, tail);
  g.quad(l[0]!, l[1]!, l[2]!, l[3]!, tail);
  g.quad(l[0]!, r[0]!, r[1]!, l[1]!, tail);
  return build(g);
}

/** Pas z danych położony na ziemi: krótkie odcinki, żeby szedł za terenem. */
function ribbon(
  g: Geo,
  way: Way,
  width: number,
  height: Height,
  up: number,
  color: string,
  from = 0,
  to = way.length,
): void {
  const steps = Math.max(1, Math.ceil((to - from) / 24));
  const across = Math.max(1, Math.round(width / 16));
  const at = (k: number, w: number): [number, number, number] => {
    const p = way.point(from + ((to - from) * k) / steps, w);
    return [p.x, height(p.x, p.z) + up, p.z];
  };
  for (let k = 0; k < steps; k++)
    for (let j = 0; j < across; j++) {
      const [a, b] = [-width / 2 + (width * j) / across, -width / 2 + (width * (j + 1)) / across];
      g.quad(at(k, a), at(k, b), at(k + 1, b), at(k + 1, a), color);
    }
}

export class Neighbours {
  readonly group = new THREE.Group();
  private readonly fleets: Fleet[] = [];
  private readonly ways: Way[];
  private lights: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private readonly planes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  /** Pas od wschodu na zachód i dwie drogi kołowania; bez lotniska null. */
  private readonly field: { readonly strip: Way; readonly out: Way; readonly home: Way } | null = null;
  private readonly height: Height;
  private readonly spare: Array<{ dispose(): void }> = [];
  private readonly body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.1 });
  private readonly o = new THREE.Object3D();

  constructor(around: Around, ground: Height, night: boolean) {
    // krótkie łączniki bez ruchu zostają tylko nawierzchnią
    this.ways = around.road.map((r) => new Way(points(r))).filter((w) => w.length > 800);
    this.height = ground;
    this.spare.push(this.body);
    this.traffic(night);
    if (!around.strip[0]) return;
    const strip = new Way(points(around.strip[0]).reverse());
    this.airport(around, strip, night);
    this.field = { strip, out: new Way(points(around.out)), home: new Way(points(around.home)) };
  }

  private traffic(night: boolean): void {
    if (!this.ways.length) return;
    const list = drivers(
      this.ways.map((w) => w.length),
      random(75),
    );
    const paint = new THREE.Color();
    // stałe pudło wokół całej drogi: karta pomija samochody tylko wtedy, gdy nie widać żadnego kawałka drogi
    const all = this.ways.flatMap((w) => Array.from({ length: 20 }, (_, k) => w.point((k / 19) * w.length)));
    const ball = new THREE.Box3()
      .setFromPoints(all.map(({ x, z }) => new THREE.Vector3(x, this.height(x, z), z)))
      .getBoundingSphere(new THREE.Sphere());
    for (const kind of KINDS) {
      const mine = list.filter((d) => d.kind === kind);
      const g = new Geo();
      SHAPES[kind](g);
      const mesh = new THREE.InstancedMesh(build(g), this.body, mine.length);
      mine.forEach((d, i) => mesh.setColorAt(i, paint.set(PAINT[Math.floor(d.color * PAINT.length)]!)));
      mesh.boundingSphere = ball;
      mesh.castShadow = false;
      this.fleets.push({ mesh, list: mine });
      this.group.add(mesh);
    }
    if (!night) return;
    const g = new Geo();
    for (const z of [-0.62, 0.62]) {
      g.quad([0.5, -0.16, z + 0.24], [0.5, -0.16, z - 0.24], [0.5, 0.16, z - 0.24], [0.5, 0.16, z + 0.24], '#fff3d0');
      g.quad(
        [-0.5, -0.14, z - 0.26],
        [-0.5, -0.14, z + 0.26],
        [-0.5, 0.14, z + 0.26],
        [-0.5, 0.14, z - 0.26],
        '#ff2418',
      );
    }
    // plama światła na jezdni przed autem
    g.quad([0.55, -0.55, 0.9], [0.55, -0.55, -0.9], [2.6, -0.55, -1.3], [2.6, -0.55, 1.3], '#2c2920');
    // jaśniejsze niż biel, żeby lampy było widać z toru mimo nocnego przyciemnienia obrazu
    const lamp = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color().setScalar(2.6) });
    this.lights = new THREE.InstancedMesh(build(g), lamp, list.length);
    this.lights.boundingSphere = ball;
    this.group.add(this.lights);
    this.spare.push(lamp);
  }

  /** Pas, drogi kołowania, płyty, terminal i samoloty na stanowiskach w jednej siatce. */
  private airport(around: Around, strip: Way, night: boolean): void {
    const g = new Geo();
    const h = this.height;
    const asphalt = '#5b5d60';
    for (const t of around.taxi) ribbon(g, new Way(points(t)), 21, h, 0.42, '#6b6d70');
    for (const ring of around.apron.map(points)) {
      const y = Math.max(...ring.map(([x, z]) => h(x, z))) + 0.46;
      const flat = THREE.ShapeUtils.triangulateShape(
        ring.map(([x, z]) => new THREE.Vector2(x, z)),
        [],
      );
      for (const [a, b, c] of flat as Array<[number, number, number]>) {
        const [p, q, r] = [ring[a]!, ring[b]!, ring[c]!];
        const turn = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        const [s, t] = turn > 0 ? [r, q] : [q, r];
        const v = (k: XZ): [number, number, number] => [k[0], y, k[1]];
        g.quad(v(p), v(s), v(t), v(t), '#83858a');
      }
    }
    ribbon(g, strip, 50, h, 0.5, asphalt);
    for (const side of [-1, 1]) for (let s = 0; s < strip.length - 24; s += 24) stripe(s, 24, side * 22, 0.9);
    for (let s = 90; s < strip.length - 90; s += 60) stripe(s, 30, 0, 0.9);
    for (const s of [12, strip.length - 42])
      for (let w = -19; w <= 19; w += 3.8) if (Math.abs(w) > 1) stripe(s, 30, w, 1.8);
    for (const s of [300, strip.length - 345]) for (const w of [-9, 9]) stripe(s, 45, w, 6);
    function stripe(s: number, long: number, w: number, wide: number): void {
      const at = (d: number, o: number): [number, number, number] => {
        const p = strip.point(d, w + o);
        return [p.x, h(p.x, p.z) + 0.72, p.z];
      };
      g.quad(at(s, -wide / 2), at(s, wide / 2), at(s + long, wide / 2), at(s + long, -wide / 2), '#e4e5e2');
    }
    around.halls.forEach(([high, dm]) => {
      const ring = points(dm);
      const base = Math.min(...ring.map(([x, z]) => h(x, z))) - 3;
      const top = Math.max(...ring.map(([x, z]) => h(x, z))) + high;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]!;
        const wall = (y0: number, y1: number, color: string): void => {
          g.quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], color);
          g.quad([q[0], y0, q[1]], [p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]], color);
        };
        wall(base, top - high * 0.72, '#b8bcc0');
        wall(top - high * 0.72, top - high * 0.24, '#4d6373');
        wall(top - high * 0.24, top, '#d5d8da');
      });
      const flat = THREE.ShapeUtils.triangulateShape(
        ring.map(([x, z]) => new THREE.Vector2(x, z)),
        [],
      );
      for (const [a, b, c] of flat as Array<[number, number, number]>) {
        const [p, q, r] = [ring[a]!, ring[b]!, ring[c]!];
        const turn = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        const [s, t] = turn > 0 ? [r, q] : [q, r];
        const v = (k: XZ): [number, number, number] => [k[0], top, k[1]];
        g.quad(v(p), v(s), v(t), v(t), '#c3c7ca');
      }
    });
    const tails = ['#27497d', '#a3262a', '#2f6f5a'];
    const models = tails.map(airliner);
    // na co trzecim stanowisku stoi samolot, nosem do terminala
    const gates = points(around.gates).sort((a, b) => a[0] - b[0]);
    let last = -Infinity;
    let k = 0;
    for (const [x, z] of gates) {
      if (x - last < 44) continue;
      last = x;
      if (k++ % 4 === 3) continue;
      const m = new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x, h(x, z - 40) + 0.5, z - 40);
      g.add(models[k % 3]!, null, m);
    }
    const still = new THREE.Mesh(build(g), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    still.receiveShadow = false;
    this.group.add(still);
    this.spare.push(still.material, still.geometry);
    if (night) this.group.add(this.shining(around, strip));
    for (const i of [0, 1]) {
      const plane = new THREE.Mesh(models[i]!, this.body);
      plane.visible = false;
      this.planes.push(plane);
      this.group.add(plane);
    }
    this.spare.push(models[2]!);
  }

  /** Nocą świecą: lampy wzdłuż pasa i pas okien w halach oraz terminalu. */
  private shining(around: Around, strip: Way): THREE.Mesh {
    const g = new Geo();
    for (let s = 0; s <= strip.length; s += 50)
      for (const w of [-26, 26]) {
        const p = strip.point(s, w);
        g.box(p.x, this.height(p.x, p.z) + 0.6, p.z, 1.1, 0.9, 1.1, 0, s < 30 ? '#7dffa0' : '#ffe9b8');
      }
    for (const [high, dm] of around.halls) {
      const ring = points(dm);
      const top = Math.max(...ring.map(([x, z]) => this.height(x, z))) + high;
      const edge = new Way([...ring, ring[0]!]);
      for (let s = 3; s < edge.length - 5; s += 6) {
        const [y0, y1] = [top - high * 0.68, top - high * 0.3];
        // okno lekko przed ścianą, z obu stron, bo kierunek obrysu bywa różny
        for (const w of [-0.12, 0.12]) {
          const [a, b] = [edge.point(s, w), edge.point(s + 3.4, w)];
          if (a.tx * b.tx + a.tz * b.tz < 0.99) continue;
          const [p, q, r, u] = [[a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], [a.x, y1, a.z]] as Array<[number, number, number]>; // prettier-ignore
          if (w < 0) g.quad(q!, p!, u!, r!, '#c9b684');
          else g.quad(p!, q!, r!, u!, '#c9b684');
        }
      }
    }
    const m = new THREE.Mesh(build(g), new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.spare.push(m.material as THREE.Material, m.geometry);
    return m;
  }

  update(time: number, calm: boolean): void {
    this.group.visible = FX.around.value > 0;
    if (!this.group.visible) return;
    const at = calm ? 0 : time;
    const { o } = this;
    let lamp = 0;
    for (const { mesh, list } of this.fleets) {
      list.forEach((d, i) => {
        const way = this.ways[d.road]!;
        const s = travelled(d, way.length, at);
        const p = way.point(s, d.lane);
        o.position.set(p.x, this.height(p.x, p.z) + 0.16, p.z);
        o.rotation.set(0, -Math.atan2(p.tz, p.tx), 0);
        // na brzegu mapy pojazd wyrasta i znika na krótkim odcinku
        o.scale.setScalar(Math.max(0.001, Math.min(1, s / 12, (way.length - s) / 12)));
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        if (!this.lights) return;
        const [front, back] = [FRONT[d.kind], BACK[d.kind]];
        o.translateX((front + back) / 2);
        o.position.y += 0.62;
        o.scale.x *= front - back + 0.06;
        o.updateMatrix();
        this.lights.setMatrixAt(lamp++, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.lights) this.lights.instanceMatrix.needsUpdate = true;
    if (!this.field) return;
    const { out, home } = this.field;
    this.place(this.planes[0]!, landing(at, home.length), home);
    this.place(this.planes[1]!, takeOff(at, out.length), out);
  }

  private place(plane: THREE.Object3D, f: Flight | Taxi | null, way: Way): void {
    plane.visible = f !== null;
    if (!f) return;
    if ('taxi' in f) {
      const p = way.point(f.taxi);
      plane.position.set(p.x, this.height(p.x, p.z) + 0.5, p.z);
      // kieruje się tam, gdzie będzie za chwilę, więc na zakrętach skręca płynnie
      const s = Math.min(f.taxi, way.length - 26);
      const [a, b] = [way.point(Math.max(0, s - 6)), way.point(s + 26)];
      plane.rotation.set(0, -Math.atan2(b.z - a.z, b.x - a.x), 0);
      return;
    }
    const { strip } = this.field!;
    const [a, b] = [strip.point(0), strip.point(strip.length)];
    const [tx, tz] = [(b.x - a.x) / strip.length, (b.z - a.z) / strip.length];
    const on = Math.min(Math.max(f.along, 0), strip.length);
    const ground = this.height(a.x + tx * on, a.z + tz * on);
    plane.position.set(a.x + tx * f.along, ground + 0.6 + f.up, a.z + tz * f.along);
    plane.rotation.set(0, -Math.atan2(tz, tx), f.pitch, 'YXZ');
  }

  dispose(): void {
    for (const { mesh } of this.fleets) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.lights?.geometry.dispose();
    this.lights?.dispose();
    for (const p of this.planes) p.geometry.dispose();
    for (const s of this.spare) s.dispose();
  }
}
