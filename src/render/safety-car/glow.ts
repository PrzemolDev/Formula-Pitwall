/**
 * Poświata świateł: rozbłyski przy lampach i światło na asfalcie. Udaje prawdziwe lampy bez dokładania świateł do sceny,
 * bo każde dodatkowe światło spowalnia rysowanie całego toru. Razem kosztuje najwyżej dwa wywołania rysowania.
 */
import * as THREE from 'three';

/** Jasność grup świateł, 0..1. */
export interface Levels {
  a: number;
  b: number;
  green: number;
  head: number;
  tail: number;
}
type Group = keyof Levels;
const ORDER: readonly Group[] = ['a', 'b', 'green', 'head', 'tail'];

interface Lamp {
  readonly at: readonly [number, number, number];
  /** Kierunek świecenia; z tyłu lampy rozbłysku nie widać. Zero oznacza świecenie dookoła. */
  readonly dir: readonly [number, number, number];
  readonly size: number;
  readonly group: Group;
}
const mirrored = (at: Lamp['at'], dir: Lamp['dir'], size: number, right: Group, left: Group): Lamp[] => [
  { at, dir, size, group: right },
  { at: [at[0], at[1], -at[2]], dir: [dir[0], dir[1], -dir[2]], size, group: left },
];
const BACK_UP = [-0.6, 0.8, 0] as const;
const FRONT = [1, 0.15, 0] as const;
const BASE: readonly Lamp[] = [
  ...mirrored([-2.46, 1.3, 0.645], BACK_UP, 1.5, 'a', 'b'),
  ...mirrored([-2.46, 1.3, 0.305], BACK_UP, 1.5, 'b', 'a'),
  { at: [-2.46, 1.3, 0], dir: BACK_UP, size: 1.6, group: 'green' },
  ...mirrored([2.29, 0.205, 0.29], FRONT, 0.8, 'a', 'b'),
  ...mirrored([2.12, 0.62, 0.74], [0.95, 0.1, 0.3], 1.5, 'head', 'head'),
  ...mirrored([-2.38, 0.82, 0.68], [-0.95, 0.2, 0.25], 1.0, 'tail', 'tail'),
];
const ROOF: readonly Lamp[] = [
  ...mirrored([-0.16, 1.42, 0.435], [0, 0, 0], 1.4, 'a', 'b'),
  ...mirrored([-0.16, 1.42, 0.215], [0, 0, 0], 1.4, 'b', 'a'),
  { at: [-0.16, 1.42, 0], dir: [0, 0, 0], size: 1.4, group: 'green' },
];

const COLOURS: Readonly<Record<Group, string>> = {
  a: '#ff7a00',
  b: '#ff7a00',
  green: '#18ff5a',
  head: '#dfe9ff',
  tail: '#ff1408',
};

/** Obszar światła na asfalcie: długość i szerokość w metrach oraz przesunięcie do przodu. */
const POOL = { x: 34, z: 15, ahead: 8 };

export class Glow {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pool: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly count = BASE.length;

  constructor() {
    const lamps = [...BASE, ...ROOF];
    const g = new THREE.BufferGeometry();
    const set = (name: string, size: number, values: number[]): void => {
      g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    };
    set(
      'position',
      3,
      lamps.flatMap((l) => [...l.at]),
    );
    set(
      'aDir',
      3,
      lamps.flatMap((l) => [...l.dir]),
    );
    set(
      'aSize',
      1,
      lamps.map((l) => l.size),
    );
    set(
      'aGroup',
      1,
      lamps.map((l) => ORDER.indexOf(l.group)),
    );
    const levels = { value: ORDER.map(() => 0) };
    const colours = { value: ORDER.map((k) => new THREE.Color(COLOURS[k])) };
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: {
          uLevel: levels,
          uColour: colours,
          uPixels: { value: 1000 },
          uHeight: { value: 720 },
          uSize: { value: 1 },
        },
        vertexShader: `
          attribute vec3 aDir; attribute float aSize; attribute float aGroup;
          uniform float uLevel[5]; uniform vec3 uColour[5]; uniform float uPixels; uniform float uHeight; uniform float uSize;
          varying vec3 vColour;
          void main() {
            vec4 p = modelViewMatrix * vec4(position, 1.0);
            float facing = 1.0;
            if (dot(aDir, aDir) > 0.0)
              facing = smoothstep(-0.05, 0.45, dot(normalize(normalMatrix * aDir), normalize(-p.xyz)));
            int k = int(aGroup + 0.5);
            float level = uLevel[k] * facing;
            vColour = uColour[k] * level;
            float scale = length(modelMatrix[0].xyz);
            float away = -p.z;
            // przesunięcie w stronę kamery, żeby karoseria nie ucinała rozbłysku; bariery i budynki nadal go zasłaniają
            p.xyz += normalize(-p.xyz) * 1.3 * scale;
            gl_Position = projectionMatrix * p;
            // z daleka rozbłysk nie maleje poniżej kilku procent wysokości obrazu, żeby sygnał było widać z helikoptera
            float least = (k < 3 ? 0.044 : 0.02) * uHeight;
            gl_PointSize = level > 0.004 ? clamp(aSize * uSize * scale * uPixels / away, least, 400.0) : 0.0;
          }`,
        fragmentShader: `
          varying vec3 vColour;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            float glow = pow(max(0.0, 1.0 - r), 2.8) * 0.6 + pow(max(0.0, 1.0 - r * 2.6), 2.0) * 0.5;
            gl_FragColor = vec4(vColour * glow, 1.0);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.points.renderOrder = 12;
    this.points.frustumCulled = false;
    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(POOL.x, POOL.z).rotateX(-Math.PI / 2).translate(POOL.ahead, 0, 0),
      new THREE.ShaderMaterial({
        uniforms: { uLevel: levels, uColour: colours, uNight: { value: 0 }, uTop: { value: 0 } },
        vertexShader: `
          varying vec2 vAt;
          void main() {
            vAt = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform float uLevel[5]; uniform vec3 uColour[5]; uniform float uNight; uniform float uTop;
          varying vec2 vAt;
          float spot(vec2 at, float radius) { vec2 d = (vAt - at) / radius; return exp(-dot(d, d)); }
          float beam(float side) {
            float ahead = vAt.x - 2.2;
            float wide = 0.42 + ahead * 0.17;
            float off = (vAt.y - side * 0.7) / wide;
            return smoothstep(0.0, 1.8, ahead) * exp(-off * off) * exp(-ahead * 0.13) * smoothstep(22.0, 14.0, ahead);
          }
          void main() {
            vec3 c = uColour[3] * uLevel[3] * (beam(1.0) + beam(-1.0)) * 0.3;
            c += uColour[0] * uLevel[0] * (spot(vec2(-3.4, 0.9), 1.9) * 0.2 + spot(vec2(3.2, 0.5), 1.1) * 0.12 + uTop * spot(vec2(-0.16, 2.4), 2.0) * 0.1);
            c += uColour[1] * uLevel[1] * (spot(vec2(-3.4, -0.9), 1.9) * 0.2 + spot(vec2(3.2, -0.5), 1.1) * 0.12 + uTop * spot(vec2(-0.16, -2.4), 2.0) * 0.1);
            c += uColour[2] * uLevel[2] * spot(vec2(-3.4, 0.0), 2.2) * 0.2;
            c += uColour[4] * uLevel[4] * (spot(vec2(-3.1, 0.7), 1.0) + spot(vec2(-3.1, -0.7), 1.0)) * 0.16;
            gl_FragColor = vec4(c * uNight, 1.0);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -9,
        polygonOffsetUnits: -40,
      }),
    );
    this.pool.position.y = 0.05;
    this.pool.renderOrder = 9;
    // wysokość okna w pikselach i kąt kamery znane są dopiero przy rysowaniu
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer, _scene, camera) => {
      const { y } = renderer.getDrawingBufferSize(size);
      this.points.material.uniforms['uHeight']!.value = y;
      this.points.material.uniforms['uPixels']!.value = (y / 2) * camera.projectionMatrix.elements[5]!;
    };
    this.group.add(this.points, this.pool);
    this.setRoof(false);
  }

  setRoof(on: boolean): void {
    this.points.geometry.setDrawRange(0, on ? this.count + ROOF.length : this.count);
    this.pool.material.uniforms['uTop']!.value = on ? 1 : 0;
  }

  /** night: 0 pełny dzień, 1 noc. W dzień zostają same rozbłyski, bez światła na asfalcie. */
  set(levels: Levels, night: number): void {
    const values = this.points.material.uniforms['uLevel']!.value as number[];
    ORDER.forEach((k, i) => (values[i] = levels[k]));
    this.points.material.uniforms['uSize']!.value = 0.6 + 0.35 * night;
    this.pool.material.uniforms['uNight']!.value = night;
    this.pool.visible = night > 0.02;
    this.points.visible = values.some((v) => v > 0.004);
  }

  dispose(): void {
    for (const o of [this.points, this.pool]) {
      o.geometry.dispose();
      o.material.dispose();
    }
  }
}
