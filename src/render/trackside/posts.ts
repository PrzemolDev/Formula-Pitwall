/** Posterunki sędziów z numerami, miejsca ludzi zza band i flagi pokazywane zgodnie z panelami. */
import * as THREE from 'three';
import { Beat } from '../life/pace.ts';
import type { SeenCar } from '../life/pulse.ts';
import { cameraStand, crewSpots } from './props.ts';
import type { Frame } from './kit.ts';
import type { Place } from './places.ts';
import { SIGNALS, type Signal } from './signals.ts';
import type { Cells, Kit } from './signs.ts';
import { HAND, Staff, type Worker } from './staff.ts';

const ORANGE = '#f0691c';
const STEEL = '#3a3e45';
/** Ile sekund trwa podniesienie flagi i jej opuszczenie. Kolor jest ważny od razu, zanim ręka dojdzie do góry. */
const RAISE = 0.35;
const LOWER = 0.8;

/** Chorągiewka na drzewcu. Materiał przesuwa wierzchołki, więc wszystkie flagi razem to jedno polecenie rysowania. */
function flagShape(): THREE.BufferGeometry {
  const cloth = new THREE.PlaneGeometry(1.7, 1.15, 10, 5).translate(0.88, 1.25, 0);
  const pole = new THREE.PlaneGeometry(0.06, 1.9, 1, 1).translate(0, 0.86, 0);
  const g = new THREE.BufferGeometry();
  const merge = (key: 'position' | 'uv', size: number): void => {
    const [a, b] = [cloth.attributes[key]!.array, pole.attributes[key]!.array];
    g.setAttribute(key, new THREE.Float32BufferAttribute([...a, ...b], size));
  };
  merge('position', 3);
  merge('uv', 2);
  const n = cloth.attributes['position']!.count;
  g.setIndex([...cloth.index!.array, ...[...pole.index!.array].map((i) => i + n)]);
  g.setAttribute('cloth', new THREE.Float32BufferAttribute([...Array.from({ length: n }, () => 1), 0, 0, 0, 0], 1));
  cloth.dispose();
  pole.dispose();
  return g;
}

const many = <M extends THREE.Material>(geometry: THREE.BufferGeometry, at: readonly THREE.Matrix4[], material: M) => {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  at.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.frustumCulled = false;
  return mesh;
};

/** Tyle metrów pod jezdnią ziemia oznacza most, a nie nasyp. */
const BRIDGE = 4;

export class Posts {
  readonly group = new THREE.Group();
  readonly places: Place[] = [];
  private readonly flags: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly states: THREE.InstancedBufferAttribute;
  readonly staff: Staff;
  private readonly raised: THREE.InstancedBufferAttribute;
  private readonly beat = new Beat();
  private any = false;

  constructor(kit: Kit, cells: Cells) {
    const { ground, solids, faces } = kit;
    const workers: Worker[] = [];
    const flags: THREE.Matrix4[] = [];
    for (const at of [...kit.of('posterunek')].sort((a, b) => a.s - b.s)) {
      this.places.push(at);
      const wall = ground.barrier(at.s, at.side);
      const lateral = at.side * (at.away ?? wall + (ground.path.cfg.city ? 1.9 : 2.7));
      // na moście posterunek wisi na pomoście przy bandzie, zamiast stać na wodzie pod spodem
      const drop = ground.path.at(at.s).y - ground.at(at.s, lateral, 0).y;
      const hung = at.up === undefined && drop > BRIDGE;
      const base = ground.frame(at.s, lateral, { up: hung ? drop : (at.up ?? 0) });
      if (hung) solids.box(base, [-1.7, 1.7], [-0.3, -0.02], [-1.7, 1.7], STEEL);
      this.hut(kit, base, at.side);
      const plate = base.tilted(0, 2.62, -0.72, 0.95);
      solids.box(plate, [-0.72, 0.72], [-0.04, 0.68], [0, 0.07], STEEL);
      faces.face(plate, [-0.68, 0.68], [0, 0.6], -0.02, cells.post(at.text));
      // pierwszy sędzia stoi przy bandzie z flagą, drugi pod daszkiem
      const front = -at.side * 1.05;
      const marshal = base.matrix(1, 1, front, 0.35, -1.5);
      workers.push({ role: 'flaga', s: at.s, at: marshal });
      workers.push({ role: 'pomocnik', s: at.s, at: base.matrix(1, 1, -front * 0.3, 0.35, 0.2) });
      flags.push(marshal);
    }
    for (const at of kit.of('fotograf')) {
      const wall = ground.barrier(at.s, at.side) + 1.1;
      for (const along of [0, 1.3]) {
        const f = ground.frame(at.s + along, at.side * wall, { yaw: at.side * 0.35 });
        solids.box(f, [-0.5, 0.5], [0, 0.4], [-0.45, 0.45], '#8b8f95');
        workers.push({ role: 'fotograf', s: at.s, at: f.matrix(1, 1, 0, 0.4, 0) });
      }
    }
    for (const at of kit.of('kamera')) {
      const { b, height } = cameraStand(ground, at);
      workers.push({ role: 'operator', s: at.s, at: b.matrix(1, 1, 0, height, -0.1) });
    }
    for (const at of kit.of('woz'))
      for (const spot of crewSpots(ground, at)) workers.push({ role: 'ekipa', s: at.s, at: spot.matrix(1, 1) });
    this.staff = new Staff(workers, ground.path.len, !!ground.path.cfg.city);

    const shape = flagShape();
    this.states = new THREE.InstancedBufferAttribute(new Float32Array(flags.length), 1).setUsage(
      THREE.DynamicDrawUsage,
    );
    shape.setAttribute('state', this.states);
    this.raised = new THREE.InstancedBufferAttribute(new Float32Array(flags.length), 1).setUsage(
      THREE.DynamicDrawUsage,
    );
    shape.setAttribute('raise', this.raised);
    this.flags = many(
      shape,
      flags,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 }, uWave: { value: 1 }, uRest: { value: 1 } },
        vertexShader: `attribute float state; attribute float cloth; attribute float raise;
          uniform float uTime; uniform float uWave; uniform float uRest;
          varying vec3 vColor; varying float vShade; 
          ${HAND}
          void main() {
            vec3 p = position;
            float phase = float(gl_InstanceID) * 1.7, t = uTime * uWave;
            // bez sygnału płótno jest zwinięte na drzewcu i nie ma koloru
            bool furled = state < 0.5;
            if (furled && cloth > 0.5) p.x = 0.02 + (p.x - 0.03) * 0.045;
            float swell = cloth * p.x;
            float wave = furled ? 0.0 : sin(p.x * 3.6 - t * 9.0 + phase);
            p.z += swell * 0.2 * wave;
            p.y += swell * 0.09 * cos(p.x * 2.6 - t * 7.0 + phase) - swell * swell * 0.04;
            // sędzia macha całą flagą na boki i jest ona pochylona ku górze, żeby było ją widać z helikoptera
            float swing = uWave * sin(t * 4.2 + phase), up = raise * raise * (3.0 - 2.0 * raise);
            float a = mix(-0.12, 0.35 + swing * 0.55, up), b = mix(-0.1, 0.9, up);
            p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
            p.yz = mat2(cos(b), -sin(b), sin(b), cos(b)) * p.yz;
            p += hand(raise, swing);
            vShade = cloth > 0.5 ? 0.86 + 0.2 * wave * min(1.0, p.x) : 0.35;
            vColor = cloth < 0.5 || furled ? vec3(0.75) : state < 1.5 || (state > 3.5 && state < 5.5) ? vec3(1.0, 0.68, 0.0) : state < 2.5 ? vec3(0.0, 0.55, 0.16) : state < 3.5 ? vec3(0.85, 0.03, 0.02) : vec3(0.02, 0.16, 0.8);
            gl_Position = furled && uRest < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `varying vec3 vColor; varying float vShade;
          void main() { gl_FragColor = vec4(vColor * vShade, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.group.add(...this.staff.meshes, this.flags);
  }

  /** Podest z daszkiem, barierką i skrzynką gaśnicy. */
  private hut({ solids }: Kit, b: Frame, side: -1 | 1): void {
    solids.box(b, [-1.15, 1.15], [0, 0.35], [-0.95, 1], '#6e737a', '#8b8f95');
    for (const r of [-1.05, 1.05])
      for (const f of [-0.6, 0.9]) solids.rod(b.at(r, 0.35, f), b.at(r, 2.5, f), 0.05, STEEL, 4);
    solids.box(b, [-1.3, 1.3], [2.5, 2.62], [-0.75, 1.1], '#dfe1e0', '#f0eee8');
    solids.box(b, [-1.3, 1.3], [2.36, 2.5], [-0.78, -0.72], ORANGE);
    solids.box(b, [-1.08, 1.08], [0.35, 1.35], [0.92, 1], ORANGE);
    // skrzynka gaśnicy: biała z czerwoną gaśnicą, jak na mapie dyrekcji wyścigu
    const r = side * 1.5;
    solids.box(b, [r - 0.22, r + 0.22], [0.2, 1.1], [-0.2, 0.2], '#f4f1ea');
    solids.box(b, [r - 0.09, r + 0.09], [0.35, 0.95], [-0.24, -0.2], '#d5281c');
  }

  /**
   * time: zegar sceny. calm: przy ograniczonych efektach flaga jest od razu wystawiona i nieruchoma.
   * level: 0 to ludzie bez ruchu i flagi widoczne tylko przy sygnale.
   */
  set(signals: readonly Signal[], cars: readonly SeenCar[], time: number, calm: boolean, level: number): void {
    const { states, flags, raised } = this;
    const beat = this.beat.next(time);
    let any = false;
    signals.forEach((signal, i) => {
      const v = SIGNALS.indexOf(signal);
      any ||= v > 0;
      if (states.getX(i) !== v) {
        states.setX(i, v);
        states.needsUpdate = true;
      }
      const before = raised.getX(i);
      const goal = v > 0 ? 1 : 0;
      const step = (beat?.dt ?? 0) / (goal ? RAISE : LOWER);
      const now = calm || !level || beat?.fresh ? goal : before + Math.min(step, Math.max(-step, goal - before));
      if (now === before) return;
      raised.setX(i, now);
      raised.needsUpdate = true;
    });
    this.any = any;
    this.staff.update(time, cars, raised.array as Float32Array, calm, level);
    const { uTime, uWave, uRest } = flags.material.uniforms as Record<string, THREE.IUniform<number>>;
    uTime!.value = time % 3600;
    uWave!.value = calm ? 0 : 1;
    uRest!.value = level > 0 ? 1 : 0;
  }

  /** Co widać na posterunku: kolor płótna i jak wysoko jest ręka z drzewcem (0..1). */
  shown(i: number): { readonly signal: Signal; readonly raised: number } {
    return { signal: SIGNALS[this.states.getX(i)]!, raised: this.raised.getX(i) };
  }

  /** Z bardzo daleka człowiek ma mniej niż piksel, a zwinięta flaga tym bardziej. Sygnał widać zawsze. */
  near(yes: boolean): void {
    this.staff.near(yes);
    this.flags.visible = this.any || yes;
  }

  dispose(): void {
    this.staff.dispose();
    this.flags.geometry.dispose();
    this.flags.material.dispose();
    this.flags.dispose();
  }
}
