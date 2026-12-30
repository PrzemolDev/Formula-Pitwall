/**
 * Wygląd uszkodzonego bolidu: brakujące kawałki skrzydeł i podłogi, przekrzywione koło, rysy i odłamki na torze.
 * Model ma osobne końcówki skrzydeł i krawędzie podłogi, więc nic nie trzeba dorysowywać: z tej samej bryły znikają
 * trójkąty. Tylko obraz: o uszkodzeniach rozstrzyga symulacja.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gradeOf, INTACT, type Damage, type Grade, type Sides } from '../../sim/damage.ts';

/** Ile brakuje po lewej i prawej stronie: 0 nic, 1 końcówka, 2 połowa skrzydła. */
type Lost = readonly [left: number, right: number];
export interface Wreck {
  readonly front: Lost;
  readonly rear: Lost;
  readonly floor: Lost;
  /** Przechył przednich kół po uszkodzeniu zawieszenia (rad). */
  readonly tilt: readonly [number, number];
  /** Rysy na bokach, 0..1. */
  readonly scratches: readonly [number, number];
  /** Mechanicy zdjęli przednie skrzydło, a nowego jeszcze nie ma. */
  readonly noNose: boolean;
}

const LOST: Readonly<Record<Grade, number>> = { none: 0, light: 0, medium: 1, serious: 2 };
const TILT: Readonly<Record<Grade, number>> = { none: 0, light: 0.03, medium: 0.13, serious: 0.26 };
const each = (sides: Sides, table: Readonly<Record<Grade, number>>): [number, number] => [
  table[gradeOf([sides[0], 0])],
  table[gradeOf([sides[1], 0])],
];
const NONE: Lost = [0, 0];
export const WHOLE_CAR: Wreck = {
  ...{ front: NONE, rear: NONE, floor: NONE, tilt: NONE, scratches: NONE, noNose: false },
};

const seen = new WeakMap<Damage, Wreck>();
/** Ten sam stan auta daje zawsze ten sam obiekt, więc widok od razu wie, że nic się nie zmieniło. */
export function wreckOf(d: Damage): Wreck {
  if (d === INTACT) return WHOLE_CAR;
  let w = seen.get(d);
  if (!w) {
    const { wing, rear, floor, arm, paint } = d;
    w = {
      ...{ front: each(wing, LOST), rear: each(rear, LOST), floor: each(floor, LOST), tilt: each(arm, TILT) },
      ...{ scratches: paint, noNose: false },
    };
    seen.set(d, w);
  }
  return w;
}

/** Bryła nadwozia złożona z części i miejsce każdej z nich w spisie trójkątów. */
export interface Shell {
  readonly whole: THREE.BufferGeometry;
  readonly parts: ReadonlyMap<string, readonly [from: number, to: number]>;
  readonly variants: Map<string, THREE.BufferGeometry>;
}

export function shellOf(parts: ReadonlyArray<readonly [name: string, geometry: THREE.BufferGeometry]>): Shell {
  const whole = mergeGeometries(parts.map(([, g]) => g));
  const ranges = new Map<string, readonly [number, number]>();
  let at = 0;
  for (const [name, g] of parts) {
    const count = g.index ? g.index.count : g.attributes['position']!.count;
    ranges.set(name, [at, at + count]);
    at += count;
  }
  return { whole, parts: ranges, variants: new Map() };
}

/** Nadwozie bez utraconych kawałków. Wierzchołki są wspólne z całym autem, nowy jest tylko spis trójkątów. */
export function shape(shell: Shell, { front, rear, floor, noNose }: Wreck): THREE.BufferGeometry {
  const key = noNose ? `bez ${rear} ${floor}` : `${front} ${rear} ${floor}`;
  if (key === '0,0 0,0 0,0') return shell.whole;
  let g = shell.variants.get(key);
  if (g) return g;
  const { whole, parts } = shell;
  const { index, attributes } = whole;
  const position = attributes['position']!;
  const all = index ? index.count : position.count;
  const vertex = (k: number): number => (index ? index.getX(k) : k);
  const skip = new Uint8Array(all / 3);
  const drop = (name: string, keep?: (z: number) => boolean): void => {
    const range = parts.get(name);
    if (!range) return;
    for (let k = range[0]; k < range[1]; k += 3) {
      const z = (position.getZ(vertex(k)) + position.getZ(vertex(k + 1)) + position.getZ(vertex(k + 2))) / 3;
      if (!keep || !keep(z)) skip[k / 3] = 1;
    }
  };
  // lewa strona auta ma ujemne z
  [-1, 1].forEach((side, i) => {
    const mark = side < 0 ? 'L' : 'R';
    if (front[i] || noNose) drop(`FrontWing_Tip${mark}`);
    // zostaje kikut przy nosie
    if (front[i] === 2) drop('FrontWing', (z) => z * side < 0.24);
    if (rear[i]) for (const name of ['RearWing_End', 'RainLight_']) drop(name + mark);
    if (rear[i] === 2) drop('RearWing', (z) => z * side < 0.2);
    if (floor[i]) drop(`Floor_Edge${mark}`);
  });
  if (noNose) for (const name of ['FrontWing', 'Nose']) drop(name);
  const kept: number[] = [];
  for (let k = 0; k < all; k += 3) if (!skip[k / 3]) kept.push(vertex(k), vertex(k + 1), vertex(k + 2));
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
  g.setIndex(kept);
  g.boundingSphere = whole.boundingSphere;
  shell.variants.set(key, g);
  return g;
}

/** Sam nos ze skrzydłem, bez utraconych kawałków: do rąk mechaników. */
export function noseShape({ whole, parts, variants }: Shell, front: Lost): THREE.BufferGeometry {
  const key = `nos ${front}`;
  let g = variants.get(key);
  if (g) return g;
  const { index, attributes } = whole;
  const position = attributes['position']!;
  const kept: number[] = [];
  const keep = (name: string, wanted: (z: number) => boolean = () => true): void => {
    const range = parts.get(name);
    if (!range) return;
    for (let k = range[0]; k < range[1]; k += 3) {
      const three = [k, k + 1, k + 2].map((n) => (index ? index.getX(n) : n));
      if (wanted(three.reduce((sum, v) => sum + position.getZ(v), 0) / 3)) kept.push(...three);
    }
  };
  keep('Nose');
  keep('FrontWing', (z) => front[z < 0 ? 0 : 1] < 2 || Math.abs(z) < 0.24);
  if (!front[0]) keep('FrontWing_TipL');
  if (!front[1]) keep('FrontWing_TipR');
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
  g.setIndex(kept);
  g.boundingSphere = whole.boundingSphere;
  variants.set(key, g);
  return g;
}

export type Scratches = { value: THREE.Vector2 };
/** Rysy na lakierze liczone w cieniowaniu: podłużne ślady na boku, który ucierpiał. */
export function scratched(paint: THREE.MeshStandardMaterial): Scratches {
  const uniform: Scratches = { value: new THREE.Vector2() };
  paint.onBeforeCompile = (s) => {
    s.uniforms['uScratches'] = uniform;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCar;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCar; uniform vec2 uScratches;
        float hashCar(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
        float noiseCar(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hashCar(i), hashCar(i + vec2(1, 0)), f.x), mix(hashCar(i + vec2(0, 1)), hashCar(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float hurt = vCar.z < 0.0 ? uScratches.x : uScratches.y;
        if (hurt > 0.0) {
          float side = smoothstep(0.12, 0.5, abs(vCar.z));
          float streak = noiseCar(vec2(vCar.x * 2.2 + vCar.y, vCar.y * 38.0 + abs(vCar.z) * 26.0));
          float patchy = noiseCar(vec2(vCar.x * 1.7 + 4.0, abs(vCar.z) * 3.0));
          float amount = side * hurt * smoothstep(0.5, 0.62, streak) * smoothstep(0.25, 0.6, patchy);
          diffuseColor.rgb = mix(diffuseColor.rgb, streak > 0.72 ? vec3(0.62) : vec3(0.05), amount * 0.85);
        }`,
      );
  };
  return uniform;
}

const PIECES = 48;
const LIFE = 9;
/** Odłamki po mocnym uderzeniu: mała, stała pula, bez wpływu na tor. */
export class Debris {
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshLambertMaterial>;
  private readonly state = Array.from({ length: PIECES }, () => ({
    ...{ left: 0, floor: 0, position: new THREE.Vector3(), speed: new THREE.Vector3() },
    ...{ turn: new THREE.Euler(), spin: new THREE.Vector3(), size: new THREE.Vector3() },
  }));
  private next = 0;
  private busy = false;
  private readonly matrix = new THREE.Matrix4();
  private readonly pose = new THREE.Quaternion();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), PIECES);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, new THREE.Color('#1a1b1e'));
  }

  /** Kilka kawałków w kolorze auta i z ciemnego laminatu; lecą dalej z częścią prędkości bolidu. */
  burst(
    { x, y, z }: { x: number; y: number; z: number },
    vx: number,
    vz: number,
    count: number,
    color: string,
    scale: number,
  ): void {
    const paint = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (i + 1) % PIECES;
      const p = this.state[i]!;
      const angle = Math.random() * 2 * Math.PI;
      const drag = 0.25 + Math.random() * 0.4;
      p.left = LIFE * (0.7 + Math.random() * 0.3);
      p.floor = y + 0.03;
      p.position.set(x + (Math.random() - 0.5) * 0.8, y + 0.3, z + (Math.random() - 0.5) * 0.8);
      const out = 1.5 + Math.random() * 4;
      p.speed.set(vx * drag + Math.cos(angle) * out, 2 + Math.random() * 3, vz * drag + Math.sin(angle) * out);
      p.turn.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.spin.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      p.size.set(0.16 + Math.random() * 0.34, 0.03, 0.08 + Math.random() * 0.16).multiplyScalar(scale);
      this.mesh.setColorAt(i, n % 2 ? paint : new THREE.Color('#1a1b1e'));
    }
    this.mesh.instanceColor!.needsUpdate = true;
    this.busy = true;
  }

  update(dt: number): void {
    if (!this.busy) return;
    this.busy = false;
    const slow = Math.exp(-2.6 * dt);
    this.state.forEach((p, i) => {
      p.left -= dt;
      if (p.left > 0) {
        this.busy = true;
        p.position.addScaledVector(p.speed, dt);
        if (p.position.y <= p.floor) {
          // na jezdni kawałek szybko się zatrzymuje i kładzie na płask
          p.position.y = p.floor;
          p.speed.set(p.speed.x * slow, Math.abs(p.speed.y) > 1 ? -p.speed.y * 0.3 : 0, p.speed.z * slow);
          p.spin.multiplyScalar(slow);
          p.turn.x *= slow;
          p.turn.z *= slow;
        } else p.speed.y -= 9.8 * dt;
        p.turn.set(p.turn.x + p.spin.x * dt, p.turn.y + p.spin.y * dt, p.turn.z + p.spin.z * dt);
      }
      const size = clampSize(p.left);
      this.matrix.compose(p.position, this.pose.setFromEuler(p.turn), scaled.copy(p.size).multiplyScalar(size));
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.visible = this.busy;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.state) p.left = 0;
    this.busy = this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
const scaled = new THREE.Vector3();
/** W ostatniej sekundzie odłamek znika. */
const clampSize = (left: number): number => Math.min(1, Math.max(0, left));
