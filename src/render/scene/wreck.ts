/**
 * Wygląd uszkodzonego bolidu: pogięte i brakujące kawałki skrzydeł i podłogi, goły laminat przy pęknięciu, przekrzywione
 * koło, rysy i odłamki na torze. Model ma osobne końcówki skrzydeł i krawędzie podłogi, więc nic nie trzeba dorysowywać:
 * z tej samej bryły znikają trójkąty, a resztę wygina karta graficzna według ustawień jednego auta.
 *
 * Tylko obraz: o uszkodzeniach rozstrzyga symulacja. Tabela wszystkich stanów jest w docs/USZKODZENIA.md.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { gradeOf, INTACT, type Damage, type Grade, type Sides } from '../../sim/damage.ts';

/** Ile brakuje po lewej i prawej stronie: 0 nic, 1 końcówka, 2 połowa skrzydła. */
type Lost = readonly [left: number, right: number];
export interface Wreck {
  readonly front: Lost;
  readonly rear: Lost;
  readonly floor: Lost;
  /** Wygięcie tego, co zostało, 0..1. Rośnie ze stopniem uszkodzenia, a lekkie uszkodzenie widać tylko po nim. */
  readonly bend: Readonly<Record<'front' | 'rear' | 'floor', readonly [left: number, right: number]>>;
  /** Przechył i skręcenie przednich kół po uszkodzeniu zawieszenia (rad). */
  readonly tilt: readonly [number, number];
  readonly toe: readonly [number, number];
  /** Rysy na bokach, 0..1. */
  readonly scratches: readonly [number, number];
  /** Mechanicy zdjęli przednie skrzydło, a nowego jeszcze nie ma. */
  readonly noNose: boolean;
}

const LOST: Readonly<Record<Grade, number>> = { none: 0, light: 0, medium: 1, serious: 2 };
const BEND: Readonly<Record<Grade, number>> = { none: 0, light: 0.4, medium: 0.7, serious: 1 };
const TOE: Readonly<Record<Grade, number>> = { none: 0, light: 0.02, medium: 0.08, serious: 0.17 };
const TILT: Readonly<Record<Grade, number>> = { none: 0, light: 0.03, medium: 0.13, serious: 0.26 };
const each = (sides: Sides, table: Readonly<Record<Grade, number>>): [number, number] => [
  table[gradeOf([sides[0], 0])],
  table[gradeOf([sides[1], 0])],
];
const NONE: Lost = [0, 0];
export const WHOLE_CAR: Wreck = {
  ...{ front: NONE, rear: NONE, floor: NONE, tilt: NONE, toe: NONE, scratches: NONE, noNose: false },
  bend: { front: NONE, rear: NONE, floor: NONE },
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
      ...{ toe: each(arm, TOE), scratches: paint, noNose: false },
      bend: { front: each(wing, BEND), rear: each(rear, BEND), floor: each(floor, BEND) },
    };
    seen.set(d, w);
  }
  return w;
}

const swaps = new WeakMap<Wreck, readonly [without: Wreck, fresh: Wreck]>();
/** Ten sam bolid w trakcie wymiany przodu: bez nosa albo z nowym. Reszta uszkodzeń zostaje. */
export function noseSwap(w: Wreck, fresh: boolean): Wreck {
  let pair = swaps.get(w);
  if (!pair) {
    const straight = { ...w, front: NONE, bend: { ...w.bend, front: NONE } };
    swaps.set(w, (pair = [{ ...w, noNose: true }, straight]));
  }
  return pair[fresh ? 1 : 0];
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

const flaps = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
/** Ruchoma klapa tylnego skrzydła bez połowy, której nie ma już na czym zawiesić. */
export function flapShape(whole: THREE.BufferGeometry, rear: Lost): THREE.BufferGeometry {
  if (rear[0] < 2 && rear[1] < 2) return whole;
  let known = flaps.get(whole);
  if (!known) flaps.set(whole, (known = new Map<string, THREE.BufferGeometry>()));
  let g = known.get(`${rear}`);
  if (g) return g;
  const { index, attributes } = whole;
  const position = attributes['position']!;
  const kept: number[] = [];
  for (let k = 0; k < (index ? index.count : position.count); k += 3) {
    const three = [k, k + 1, k + 2].map((n) => (index ? index.getX(n) : n));
    const z = three.reduce((sum, v) => sum + position.getZ(v), 0) / 3;
    if (rear[z < 0 ? 0 : 1] < 2 || Math.abs(z) < 0.2) kept.push(...three);
  }
  g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, a);
  g.setIndex(kept);
  g.boundingSphere = whole.boundingSphere;
  known.set(`${rear}`, g);
  return g;
}
/** Klapa jest osobną częścią, więc jej opadnięcie razem ze skrzydłem liczy się osobno: przechył (rad) i wysokość (m). */
export const flapSag = ({ bend: { rear } }: Wreck): { roll: number; down: number } => ({
  roll: Math.atan((SAG.rear * (rear[0] - rear[1])) / 1.1),
  down: (SAG.rear * (rear[0] + rear[1])) / 2,
});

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

/** O tyle opada koniec całkiem wygiętej części (m). */
const SAG = { front: 0.1, rear: 0.13, floor: 0.055 } as const;

/** Ustawienia jednego auta dla karty graficznej. Bryły i programy są wspólne, więc szkoda nie przechodzi na inne auta. */
export interface Hurt {
  readonly scratches: { value: THREE.Vector2 };
  /** Wygięcie po lewej i prawej: przód, tył, podłoga. */
  readonly left: { value: THREE.Vector3 };
  readonly right: { value: THREE.Vector3 };
}
export const noHurt = (): Hurt => ({
  scratches: { value: new THREE.Vector2() },
  left: { value: new THREE.Vector3() },
  right: { value: new THREE.Vector3() },
});
export function setHurt({ scratches, left, right }: Hurt, { scratches: marks, bend }: Wreck): void {
  scratches.value.set(...marks);
  left.value.set(bend.front[0], bend.rear[0], bend.floor[0]);
  right.value.set(bend.front[1], bend.rear[1], bend.floor[1]);
}

/** Wyginanie części: im dalej od osi auta, tym mocniej. Kadłub, koła i zawieszenie zostają na miejscu. */
const BENT = /* glsl */ `
  uniform vec3 uHurtL, uHurtR;
  vec3 crumple(vec3 p) {
    vec3 b = p.z < 0.0 ? uHurtL : uHurtR;
    if (b.x + b.y + b.z <= 0.0) return p;
    float az = abs(p.z);
    if (b.x > 0.0 && p.x > 1.98 && p.y < 0.6) {
      float w = b.x * smoothstep(0.14, mix(1.0, 0.5, b.x), az);
      p.y -= w * (${SAG.front.toFixed(3)} + 0.22 * (p.x - 2.45) + 0.018 * sin(p.x * 31.0 + az * 23.0));
      p.y = max(p.y, 0.05);
    }
    if (b.y > 0.0 && p.x < -1.84 && p.y > 0.4) {
      float w = b.y * smoothstep(0.38, 0.8, p.y);
      p.y -= w * ${SAG.rear.toFixed(3)} * min(1.0, az / 0.55);
      p.x -= w * 0.07 * az * az * 3.3;
      p.z += sign(p.z) * w * 0.05 * smoothstep(0.45, 0.57, az);
    }
    if (b.z > 0.0 && p.y < 0.26 && p.x < 0.4 && p.x > -1.5) {
      float w = b.z * smoothstep(0.52, 0.76, az);
      p.y -= w * ${SAG.floor.toFixed(3)} * (0.7 + 0.5 * sin(p.x * 9.0));
    }
    return p;
  }`;

function bent(
  m: THREE.Material,
  hurt: Hurt,
  more?: (s: Parameters<THREE.Material['onBeforeCompile']>[0]) => void,
): void {
  m.onBeforeCompile = (s) => {
    s.uniforms['uHurtL'] = hurt.left;
    s.uniforms['uHurtR'] = hurt.right;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${BENT}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = crumple(position);');
    more?.(s);
  };
}
/** Lampy na skrzydle opadają razem z nim. */
export function bentLights(lamp: THREE.Material, hurt: Hurt): void {
  bent(lamp, hurt);
  lamp.customProgramCacheKey = () => 'lampy-bolidu';
}

/**
 * Bezbarwny lakier na malowaniu: ostry błysk słońca i niebo odbite tym mocniej, im bardziej z boku patrzy kamera. Ciemne
 * części bez malowania to matowy karbon: nie dostają połysku, a z bliska widać na nich skośny splot.
 */
const COAT = `
  if (uCoat > 0.0) {
    float painted = smoothstep(0.03, 0.10, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))) * (1.0 - bare) * uCoat;
    float edge = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0);
    vec3 shine = vec3(0.0);
    #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
      shine += min(getIBLRadiance(geometryViewDir, geometryNormal, 0.08), vec3(4.0)) * (0.075 + 0.85 * edge);
    #endif
    #if NUM_DIR_LIGHTS > 0
      float facing = saturate(dot(geometryNormal, directLight.direction));
      PhysicalMaterial coat = material;
      coat.specularColor = vec3(0.07); coat.specularF90 = 1.0; coat.roughness = 0.2;
      shine += min(facing * directLight.color * BRDF_GGX(directLight.direction, geometryViewDir, geometryNormal, coat), vec3(2.2));
    #endif
    reflectedLight.directSpecular += shine * painted;
  }`;
const WEAVE = `
  {
    float dark = 1.0 - smoothstep(0.02, 0.06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
    vec2 cell = vec2(vCar.x, vCar.z) * 90.0;
    float seen = uCoat * dark * (1.0 - smoothstep(0.25, 0.7, length(fwidth(cell))));
    if (seen > 0.0) diffuseColor.rgb *= 1.0 + seen * 0.7 * (step(0.5, fract((floor(cell.x) + floor(cell.y)) * 0.25)) - 0.5);
  }`;

/** Lakier: podłużne rysy na boku, który ucierpiał, ślady styku na uszkodzonej części i goły laminat przy pęknięciu. */
export function scratched(paint: THREE.MeshStandardMaterial, hurt: Hurt): void {
  bent(paint, hurt, (s) => {
    s.uniforms['uScratches'] = hurt.scratches;
    s.uniforms['uCoat'] = FX.paint;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCar;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCar; uniform float uCoat; uniform vec2 uScratches; uniform vec3 uHurtL, uHurtR;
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
        vec3 broken = vCar.z < 0.0 ? uHurtL : uHurtR;
        float az = abs(vCar.z);
        // nowy przód nie dziedziczy rys po starym: na nosie i skrzydle liczy się tylko ich własna szkoda
        float ahead = step(1.98, vCar.x);
        hurt = mix(hurt, broken.x, ahead);
        if (hurt > 0.0) {
          float side = smoothstep(0.12, 0.5, az);
          float streak = noiseCar(vec2(vCar.x * 2.2 + vCar.y, vCar.y * 38.0 + az * 26.0));
          float patchy = noiseCar(vec2(vCar.x * 1.7 + 4.0, az * 3.0));
          // drobne żłobienia, żeby na wąskich listwach nie wychodziły duże jasne łaty
          float fine = noiseCar(vec2(vCar.x * 6.0, vCar.y * 170.0 + az * 130.0));
          float amount = side * hurt * smoothstep(0.5, 0.62, streak) * smoothstep(0.25, 0.6, patchy) * smoothstep(0.3, 0.6, fine);
          diffuseColor.rgb = mix(diffuseColor.rgb, streak > 0.72 ? vec3(0.42) : vec3(0.04), amount * 0.85);
        }
        // przy brzegu, z którego odpadł kawałek, spod lakieru wychodzi ciemny laminat z postrzępioną granicą
        float torn = noiseCar(vec2(vCar.x * 26.0, vCar.y * 30.0 + az * 9.0)) * 0.07 - 0.03;
        float bare = ahead * step(vCar.y, 0.38) * step(0.55, broken.x) * smoothstep(0.0, 0.05, az + torn - (broken.x > 0.9 ? 0.15 : 0.34));
        bare = max(bare, step(vCar.x, -1.84) * step(0.7, vCar.y) * step(0.55, broken.y) *
          smoothstep(0.0, 0.05, az + torn - (broken.y > 0.9 ? 0.16 : 0.5)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.014 + 0.014 * noiseCar(vec2(vCar.x * 60.0, az * 60.0))), bare);${WEAVE}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, bare);',
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${COAT}`);
  });
  paint.customProgramCacheKey = () => 'lakier-bolidu';
}

/** Wysokość drogi w punkcie świata. */
export type Road = (x: number, z: number) => number;
const flat: Road = () => 0;

/** Nieregularny, płaski odłamek laminatu wielkości 1 na 1. */
function shardShape(): THREE.BufferGeometry {
  const outline = [
    [-0.5, -0.18],
    [-0.12, -0.5],
    [0.44, -0.31],
    [0.5, 0.12],
    [0.06, 0.28],
    [-0.21, 0.5],
  ] as const;
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateX(Math.PI / 2);
}

const PIECES = 48;
const LIFE = 9;
/** Odłamki po mocnym uderzeniu: mała, stała pula, bez wpływu na tor. */
export class Debris {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  private readonly state = Array.from({ length: PIECES }, () => ({
    ...{ left: 0, road: flat as Road, position: new THREE.Vector3(), speed: new THREE.Vector3() },
    ...{ turn: new THREE.Euler(), spin: new THREE.Vector3(), size: new THREE.Vector3() },
  }));
  private next = 0;
  private busy = false;
  private readonly matrix = new THREE.Matrix4();
  private readonly pose = new THREE.Quaternion();

  constructor() {
    this.mesh = new THREE.InstancedMesh(shardShape(), new THREE.MeshLambertMaterial({ flatShading: true }), PIECES);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, new THREE.Color('#1a1b1e'));
  }

  /**
   * Kilka kawałków w kolorze auta i z ciemnego laminatu; lecą dalej z częścią prędkości bolidu. road: wysokość drogi,
   * żeby na wzniesieniu odłamek toczył się po asfalcie, a nie nad nim albo pod nim.
   */
  burst(
    { x, y, z }: { x: number; y: number; z: number },
    vx: number,
    vz: number,
    count: number,
    color: string,
    scale: number,
    road: Road = () => y,
  ): void {
    const paint = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (i + 1) % PIECES;
      const p = this.state[i]!;
      const angle = Math.random() * 2 * Math.PI;
      const drag = 0.25 + Math.random() * 0.4;
      p.left = LIFE * (0.7 + Math.random() * 0.3);
      p.road = road;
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
        const floor = p.road(p.position.x, p.position.z) + 0.03;
        if (p.position.y <= floor) {
          // na jezdni kawałek szybko się zatrzymuje i kładzie na płask
          p.position.y = floor;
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
