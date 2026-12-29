/** Posterunki sędziów z numerami, sędziowie w kombinezonach, fotografowie i flagi powiewające zgodnie z panelami. */
import * as THREE from 'three';
import { Geo } from '../scene/geo.ts';
import type { Frame } from './kit.ts';
import { placed, type Place } from './places.ts';
import { SIGNALS, type Signal } from './signals.ts';
import type { Cells, Kit } from './signs.ts';

const ORANGE = '#f0691c';
const STEEL = '#3a3e45';

/** Człowiek o wzroście 1,8 m: stoi w początku układu i patrzy w stronę -f, czyli na nadjeżdżające auta. */
function person(suit: string, legs: string, cap: string, hold: 'flag' | 'camera'): THREE.BufferGeometry {
  const g = new Geo();
  const head = new THREE.IcosahedronGeometry(0.15, 1);
  for (const x of [-0.12, 0.12]) g.tube([x, 0, 0], [x * 0.8, 0.88, 0], 0.1, legs, 6);
  g.tube([0, 0.82, 0], [0, 1.45, 0], 0.21, suit, 7, 0.24);
  g.box(0, 1.02, 0, 0.47, 0.09, 0.43, 0, '#e9ecdf');
  g.add(head, '#d9a784', new THREE.Matrix4().makeTranslation(0, 1.64, 0));
  g.add(new THREE.SphereGeometry(0.17, 8, 5, 0, 7, 0, 1.5), cap, new THREE.Matrix4().makeTranslation(0, 1.68, 0));
  // przód postaci to +z miejscowej siatki, tak jak przód każdej tablicy
  if (hold === 'flag') {
    g.tube([0.22, 1.38, 0], [0.42, 1.22, 0.3], 0.065, suit, 5);
    g.tube([-0.22, 1.38, 0], [-0.33, 0.95, 0.05], 0.065, suit, 5);
  } else {
    for (const x of [-0.22, 0.22]) g.tube([x, 1.38, 0], [x * 0.3, 1.5, 0.3], 0.065, suit, 5);
    g.box(0, 1.46, 0.3, 0.2, 0.15, 0.14, 0, '#17181b');
    g.tube([0, 1.53, 0.35], [0, 1.53, 0.8], 0.08, '#d9dadb', 7);
  }
  return g.build();
}

/** Chorągiewka na drzewcu. Materiał przesuwa wierzchołki, więc wszystkie flagi razem to jedno polecenie rysowania. */
function flagShape(): THREE.BufferGeometry {
  const cloth = new THREE.PlaneGeometry(1.7, 1.15, 10, 5).translate(0.88, 1.25, 0);
  const pole = new THREE.PlaneGeometry(0.06, 1.9, 1, 1).translate(0, 0.9, 0);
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

export class Posts {
  readonly group = new THREE.Group();
  readonly places: Place[] = [];
  private readonly flags: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly states: THREE.InstancedBufferAttribute;
  private readonly people: THREE.InstancedMesh[];

  constructor(kit: Kit, cells: Cells) {
    const { ground, solids, faces, plan } = kit;
    const marshals: THREE.Matrix4[] = [];
    const flags: THREE.Matrix4[] = [];
    const sorted = [...plan.posts].sort((a, b) => a.s - b.s);
    for (const post of sorted) {
      const at = placed(plan, `posterunek-${post.name}`, post);
      if (!at) continue;
      this.places.push(at);
      const wall = ground.barrier(at.s, at.side);
      const base = ground.frame(at.s, at.side * (at.away ?? wall + (ground.path.cfg.city ? 1.9 : 2.7)), {
        up: at.up ?? 0,
      });
      this.hut(kit, base, at.side);
      const plate = base.tilted(0, 2.62, -0.72, 0.95);
      solids.box(plate, [-0.72, 0.72], [-0.04, 0.68], [0, 0.07], STEEL);
      faces.face(plate, [-0.68, 0.68], [0, 0.6], -0.02, cells.post(post.name));
      // pierwszy sędzia stoi przy bandzie z flagą, drugi pod daszkiem
      const front = -at.side * 1.05;
      marshals.push(base.matrix(1, 1, front, 0.35, -1.5), base.matrix(1, 1, -front * 0.3, 0.35, 0.2));
      flags.push(base.matrix(1, 1, front + 0.42, 1.45, -1.85));
    }
    const photographers = plan.photographers.flatMap((p, i) => {
      const at = placed(plan, `fotograf-${i + 1}`, p);
      if (!at) return [];
      const wall = ground.barrier(at.s, at.side) + 1.1;
      return [0, 1.3].map((along) => {
        const f = ground.frame(at.s + along, at.side * wall, { yaw: at.side * 0.35 });
        solids.box(f, [-0.5, 0.5], [0, 0.4], [-0.45, 0.45], '#8b8f95');
        return f.matrix(1, 1, 0, 0.4, 0);
      });
    });
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.people = [
      many(person(ORANGE, ORANGE, '#f4f1ea', 'flag'), marshals, material),
      many(person('#2f6f8f', '#33363c', '#17181b', 'camera'), photographers, material),
    ];
    for (const p of this.people) p.castShadow = true;

    const shape = flagShape();
    this.states = new THREE.InstancedBufferAttribute(new Float32Array(flags.length), 1).setUsage(
      THREE.DynamicDrawUsage,
    );
    shape.setAttribute('state', this.states);
    this.flags = many(
      shape,
      flags,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 }, uWave: { value: 1 } },
        vertexShader: `attribute float state; attribute float cloth; uniform float uTime; uniform float uWave;
          varying vec3 vColor; varying float vShade; varying vec2 vUv; varying float vState;
          void main() {
            vec3 p = position;
            float phase = float(gl_InstanceID) * 1.7, t = uTime * uWave;
            float swell = cloth * p.x;
            float wave = sin(p.x * 3.6 - t * 9.0 + phase);
            p.z += swell * 0.2 * wave;
            p.y += swell * 0.09 * cos(p.x * 2.6 - t * 7.0 + phase) - swell * swell * 0.04;
            // sędzia macha całą flagą na boki i jest ona pochylona ku górze, żeby było ją widać z helikoptera
            float a = 0.35 + sin(t * 4.2 + phase) * 0.55;
            p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
            p.yz = mat2(0.62, -0.78, 0.78, 0.62) * p.yz;
            vState = state;
            vShade = cloth > 0.5 ? 0.86 + 0.2 * wave * min(1.0, p.x) : 0.35;
            vColor = cloth < 0.5 ? vec3(0.75) : state < 1.5 || (state > 3.5 && state < 5.5) ? vec3(1.0, 0.68, 0.0) : state < 2.5 ? vec3(0.0, 0.55, 0.16) : state < 3.5 ? vec3(0.85, 0.03, 0.02) : vec3(0.02, 0.16, 0.8);
            vUv = uv;
            gl_Position = state < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `varying vec3 vColor; varying float vShade;
          void main() { gl_FragColor = vec4(vColor * vShade, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.group.add(...this.people, this.flags);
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

  /** seconds: czas obrazu; still: przy ograniczonych efektach flaga jest wystawiona, ale nieruchoma. */
  set(signals: readonly Signal[], seconds: number, still: boolean): void {
    const { states, flags } = this;
    let any = false;
    signals.forEach((signal, i) => {
      const v = SIGNALS.indexOf(signal);
      any ||= v > 0;
      if (states.getX(i) === v) return;
      states.setX(i, v);
      states.needsUpdate = true;
    });
    flags.visible = any;
    flags.material.uniforms['uTime']!.value = seconds % 1000;
    flags.material.uniforms['uWave']!.value = still ? 0 : 1;
  }

  /** Z bardzo daleka człowiek ma mniej niż piksel. */
  near(yes: boolean): void {
    for (const p of this.people) p.visible = yes;
  }

  dispose(): void {
    for (const p of [...this.people, this.flags]) {
      p.geometry.dispose();
      (p.material as THREE.Material).dispose();
      p.dispose();
    }
  }
}
