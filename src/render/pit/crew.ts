/** Rysuje mechaników, luźne koła, klucze, podnośniki i światła. Wszystkie ekipy razem to kilka wywołań rysowania. */
import * as THREE from 'three';
import { driver } from '../../sim/setup.ts';
import { TEAMS } from '../teams.ts';
import { TYRES, tyreMaterial, type TyreMaterial } from '../scene/tyre.ts';
import type { Compound } from '../../sim/pit/state.ts';
import { along, type PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { Geo } from '../scene/geo.ts';
import type { ScenePath } from '../scene/path.ts';
import { LAMP, type CrewScene, type Figure, type V3 } from './moves.ts';
import { inLane } from './where.ts';

/** Najwięcej ekip pracujących naraz i brył na jednego człowieka. */
const CREWS = 11;
const PEOPLE = 17;
const LIMBS = 13;

export interface CrewSpot {
  readonly driverId: string;
  /** Przekształcenie z układu stanowiska do świata. */
  readonly matrix: THREE.Matrix4;
  readonly scene: CrewScene;
  /** Zielone światło: auto wypuszczone. */
  readonly go: boolean;
}

const DARK = new THREE.Color('#1b1c1f');
const BOOT = new THREE.Color('#0f1012');
const METAL = new THREE.Color('#c9ccd0');
const RED = new THREE.Color('#ff2a1c');
const GREEN = new THREE.Color('#2dff7a');
const JACK = new THREE.Color('#e4b32c');

/** Wałek o zaokrąglonych końcach i długości 1, żeby jedna bryła wystarczyła na wszystkie części ciała. */
function limbShape(): THREE.BufferGeometry {
  const outline = [
    [0, -0.54],
    [0.62, -0.5],
    [1, -0.4],
    [1, 0.4],
    [0.62, 0.5],
    [0, 0.54],
  ] as const;
  const g = new THREE.LatheGeometry(
    outline.map(([r, y]) => new THREE.Vector2(r, y)),
    8,
  );
  g.computeVertexNormals();
  return g;
}
/** Kask z ciemną szybą z przodu (+x). */
function helmetShape(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 10);
  const p = g.getAttribute('position');
  const color = new Float32Array(p.count * 3).fill(1);
  for (let i = 0; i < p.count; i++)
    if (p.getX(i) > 0.62 && Math.abs(p.getY(i)) < 0.45) color.fill(0.03, i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);

export interface HeldWheels {
  readonly front: THREE.BufferGeometry;
  readonly rear: THREE.BufferGeometry;
}

export class CrewModels {
  readonly group = new THREE.Group();
  private readonly limbs: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly heads: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly boxes: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly lamps: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private frames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  /** Od środka stanowiska do ściany garaży. */
  readonly garage = PIT.garages - PIT.stall;
  private readonly tyres = new Map<string, THREE.InstancedMesh<THREE.BufferGeometry, TyreMaterial>>();
  private readonly m = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor(wheels: HeldWheels) {
    const cloth = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ roughness: 0.82 });
    const many = <M extends THREE.Material>(
      g: THREE.BufferGeometry,
      m: M,
      n: number,
    ): THREE.InstancedMesh<THREE.BufferGeometry, M> => {
      const mesh = new THREE.InstancedMesh(g, m, n);
      mesh.count = 0;
      mesh.castShadow = true;
      // ekipa stoi zawsze tam, gdzie patrzy kamera, a położenia zmieniają się co klatkę
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.limbs = many(limbShape(), cloth(), CREWS * PEOPLE * LIMBS);
    this.heads = many(
      helmetShape(),
      new THREE.MeshStandardMaterial({ roughness: 0.3, vertexColors: true }),
      CREWS * PEOPLE,
    );
    this.boxes = many(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2 }),
      CREWS * 40,
    );
    this.lamps = many(
      new THREE.SphereGeometry(0.17, 10, 8),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      CREWS * 2,
    );
    this.lamps.castShadow = false;
    // barwy od razu: program dla brył bez nich byłby inny niż ten, którego użyje pierwszy postój
    for (const mesh of [this.limbs, this.heads, this.boxes, this.lamps]) mesh.setColorAt(0, METAL);
    for (const c of ['S', 'M', 'H', 'W'] as const)
      for (const front of [true, false])
        this.tyres.set(c + front, many(front ? wheels.front : wheels.rear, tyreMaterial(TYRES[c]), CREWS * 4));
  }

  /** Koła w rękach mechaników: lekkie z daleka albo dokładne, gdy kamera pokazuje postój z bliska. */
  holdWheels({ front, rear }: HeldWheels): void {
    for (const [key, mesh] of this.tyres) mesh.geometry = key.endsWith('true') ? front : rear;
  }

  /** Ramiona ze światłami stoją przy każdym stanowisku na stałe. */
  setLane(path: ScenePath, lane: PitLane | null): void {
    if (this.frames) {
      this.group.remove(this.frames);
      this.frames.geometry.dispose();
      this.frames.material.dispose();
      this.frames = null;
    }
    if (!lane) return;
    const g = new Geo();
    for (const u of lane.stalls) {
      const at = (w: number, up: number): V3 => {
        const p = inLane(path, lane, u + LAMP.ahead, w);
        return [p.x, p.y + up, p.z];
      };
      const angle = Math.atan2(-along(lane, lane.tz, u), along(lane, lane.tx, u));
      g.tube(at(PIT.garages + 0.2, LAMP.up + 0.45), at(PIT.stall - 0.3, LAMP.up + 0.45), 0.07, '#2a2c31', 6);
      for (const k of [-0.24, 0.24]) {
        const [x, y, z] = at(PIT.stall + k, LAMP.up - 0.22);
        g.box(x, y, z, 0.16, 0.6, 0.42, angle, '#17181b', '#17181b');
      }
    }
    this.frames = new THREE.Mesh(g.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    this.frames.castShadow = true;
    this.group.add(this.frames);
  }

  /** Po jednej sztuce wszystkiego w podanym miejscu: do przygotowania karty graficznej przed wyścigiem. */
  showAll({ x, y, z }: Readonly<Record<'x' | 'y' | 'z', number>>, rain: boolean): void {
    // w ulewie w alei leżą tylko opony W, a na sucho wszystkie poza nimi
    const tyres = [...this.tyres].flatMap(([key, mesh]) => (key.startsWith('W') === rain ? [mesh] : []));
    for (const mesh of [this.limbs, this.heads, this.boxes, this.lamps, ...tyres]) {
      mesh.setMatrixAt(0, this.local.makeTranslation(x, y, z));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = 1;
      mesh.visible = true;
    }
  }

  draw(spots: readonly CrewSpot[]): void {
    this.limbs.count = this.heads.count = this.boxes.count = this.lamps.count = 0;
    for (const t of this.tyres.values()) t.count = 0;
    for (const { driverId, matrix, scene, go } of spots.slice(0, CREWS)) {
      this.m.copy(matrix);
      const { c1, c2 } = TEAMS[driver(driverId).team]!;
      const suit = new THREE.Color(c1);
      const second = new THREE.Color(c2);
      // czerwone z lewej, zielone z prawej: świeci zawsze jedno, więc widać je także bez rozróżniania barw
      this.local.makeTranslation(LAMP.ahead - 0.12, LAMP.up + 0.08, go ? 0.24 : -0.24).premultiply(this.m);
      this.lamps.setColorAt(this.lamps.count, go ? GREEN : RED);
      this.lamps.setMatrixAt(this.lamps.count++, this.local);
      for (const f of scene.figures) this.person(f, suit, second);
      for (const { from, to, kind } of scene.tools) {
        if (kind === 'gun') {
          this.bar(from, to, 0.075, METAL);
          this.bar([to[0], to[1] - 0.17, to[2]], [to[0], to[1] + 0.02, to[2]], 0.06, DARK);
          continue;
        }
        // podnośnik: niska rama z rolkami i długi uchwyt
        const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
        const knee: V3 = [from[0] + dx * 0.45, 0.13, from[2] + dz * 0.45];
        this.bar(from, knee, 0.2, JACK);
        this.bar(knee, to, 0.055, METAL);
        this.bar([to[0], to[1], to[2] - 0.26], [to[0], to[1], to[2] + 0.26], 0.055, DARK);
        this.bar([knee[0], 0.08, knee[2] - 0.24], [knee[0], 0.08, knee[2] + 0.24], 0.14, DARK);
      }
      for (const w of scene.wheels) this.wheel(w.compound, w.front, w.side, w.at);
    }
    for (const mesh of [this.limbs, this.heads, this.boxes, this.lamps, ...this.tyres.values()]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.visible = mesh.count > 0;
    }
  }

  private wheel(compound: Compound, front: boolean, side: -1 | 1, at: V3): void {
    const mesh = this.tyres.get(compound + front)!;
    if (mesh.count >= mesh.instanceMatrix.count) return;
    // bryła jest z lewej strony auta, prawa to ta sama obrócona o pół obrotu
    this.local.makeRotationY(side > 0 ? Math.PI : 0).setPosition(at[0], at[1], at[2]);
    mesh.setMatrixAt(mesh.count++, this.local.premultiply(this.m));
  }

  /** Część ciała od a do b. */
  private limb(a: V3, b: V3, radius: number, color: THREE.Color): void {
    this.put(this.limbs, a, b, radius, color);
  }
  private bar(a: V3, b: V3, size: number, color: THREE.Color): void {
    this.put(this.boxes, a, b, size, color);
  }
  private put(mesh: THREE.InstancedMesh, a: V3, b: V3, r: number, color: THREE.Color): void {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.a.set(...a);
    this.b.set(...b).sub(this.a);
    const length = this.b.length() || 0.001;
    this.q.setFromUnitVectors(UP, this.b.divideScalar(length));
    this.local.makeRotationFromQuaternion(this.q);
    this.local.scale(new THREE.Vector3(r, length, r));
    this.local.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    mesh.setColorAt(mesh.count, color);
    mesh.setMatrixAt(mesh.count++, this.local.premultiply(this.m));
  }

  private person(f: Figure, suit: THREE.Color, second: THREE.Color): void {
    const [cos, sin] = [Math.cos(f.face), Math.sin(f.face)];
    /** Punkt względem stóp: do przodu, w górę, w prawo. */
    const at = (ahead: number, up: number, right: number): V3 => [
      f.x + cos * ahead - sin * right,
      up,
      f.z + sin * ahead + cos * right,
    ];
    const running = f.stride !== null;
    const bob = running ? Math.abs(Math.sin(f.stride)) * 0.05 : 0;
    const hipY = 0.93 - f.crouch * 0.47 + bob;
    const back = -f.crouch * 0.12;
    const [ls, lc] = [Math.sin(f.lean), Math.cos(f.lean)];
    const chest = at(back + ls * 0.48, hipY + lc * 0.48, 0);
    // tułów: szeroki w ramionach, więc składa się z dwóch wałków obok siebie
    for (const k of [-1, 1] as const) {
      this.limb(at(back, hipY - 0.04, k * 0.08), at(back + ls * 0.5, hipY + lc * 0.5, k * 0.105), 0.125, suit);
      const hip = at(back, hipY, k * 0.1);
      const phase = running ? f.stride! + (k > 0 ? Math.PI : 0) : 0;
      // klęczący ma jedno kolano na ziemi: stopa z tyłu
      const kneel = f.crouch > 0.8 && k > 0;
      const foot = running
        ? at(Math.sin(phase) * 0.42, 0.07 + Math.max(0, Math.cos(phase)) * 0.22, k * 0.1)
        : at(kneel ? -0.42 : 0.12 * f.crouch + (k > 0 ? -0.08 : 0.1), 0.07, k * (0.14 + f.crouch * 0.08));
      const knee = kneel ? at(0.02, 0.1, k * 0.17) : bend(hip, foot, 0.47, 0.45, [cos, 0.12, sin]);
      this.limb(hip, knee, 0.082, suit);
      this.limb(knee, foot, 0.066, suit);
      this.limb(
        [foot[0] - cos * 0.09, foot[1] - 0.02, foot[2] - sin * 0.09],
        [foot[0] + cos * 0.17, foot[1] - 0.025, foot[2] + sin * 0.17],
        0.052,
        BOOT,
      );
      const shoulder: V3 = [chest[0] - sin * k * 0.2, chest[1] - 0.02, chest[2] + cos * k * 0.2];
      // dłonie: bliższa ręka bierze bliższy uchwyt
      const wanted = this.nearHand(f, k, sin, cos);
      const hand = reach(shoulder, wanted, 0.6);
      const elbow = bend(shoulder, hand, 0.31, 0.31, [-sin * k * 0.7 - cos * 0.2, -0.7, cos * k * 0.7 - sin * 0.2]);
      this.limb(shoulder, elbow, 0.058, second);
      this.limb(elbow, hand, 0.048, suit);
      this.limb(hand, [hand[0] + cos * 0.07, hand[1], hand[2] + sin * 0.07], 0.052, DARK);
    }
    if (this.heads.count >= this.heads.instanceMatrix.count) return;
    const h = at(back + Math.sin(f.lean) * 0.6 + 0.03, hipY + lc * 0.5 + 0.26, 0);
    this.local
      .makeRotationY(-f.face)
      .scale(new THREE.Vector3(0.15, 0.155, 0.135))
      .setPosition(h[0], h[1], h[2]);
    this.heads.setColorAt(this.heads.count, second);
    this.heads.setMatrixAt(this.heads.count++, this.local.premultiply(this.m));
  }

  private nearHand(f: Figure, k: -1 | 1, sin: number, cos: number): V3 {
    const right = (v: V3): number => -(v[0] - f.x) * sin + (v[2] - f.z) * cos;
    const [a, b] = f.hands;
    return right(a) * k >= right(b) * k ? a : b;
  }

  dispose(): void {
    // bryły kół należą do modelu bolidu, dlatego zostają
    for (const mesh of [this.limbs, this.heads, this.boxes, this.lamps]) mesh.geometry.dispose();
    this.frames?.geometry.dispose();
    this.frames?.material.dispose();
    for (const mesh of [this.limbs, this.heads, this.boxes, this.lamps, ...this.tyres.values()]) {
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}

/** Dłoń nie sięga dalej, niż pozwala ręka. */
function reach(from: V3, to: V3, most: number): V3 {
  const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const k = d > most ? most / d : 1;
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k];
}
/** Kolano albo łokieć: zgięcie dwóch kości o danych długościach w podaną stronę. */
function bend(a: V3, b: V3, l1: number, l2: number, side: V3): V3 {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.min(Math.hypot(...d), l1 + l2 - 0.001) || 0.001;
  const along = (l1 * l1 - l2 * l2 + l * l) / (2 * l);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const full = Math.hypot(...d) || 1;
  const n: V3 = [d[0] / full, d[1] / full, d[2] / full];
  const dot = side[0] * n[0] + side[1] * n[1] + side[2] * n[2];
  const p: V3 = [side[0] - n[0] * dot, side[1] - n[1] * dot, side[2] - n[2] * dot];
  const pl = Math.hypot(...p) || 1;
  return [
    a[0] + n[0] * along + (p[0] / pl) * off,
    a[1] + n[1] * along + (p[1] / pl) * off,
    a[2] + n[2] * along + (p[2] / pl) * off,
  ];
}
