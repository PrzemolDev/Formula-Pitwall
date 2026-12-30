/**
 * Ludzie zza band: sędzia z flagą, jego pomocnik, fotografowie, operatorzy kamer i ekipa przy wozie technicznym.
 * Ruch liczy karta graficzna z dwóch liczb na osobę: gdzie patrzy i jak wysoko trzyma flagę. Nikt nie chodzi,
 * więc nikt nie może wejść na jezdnię.
 */
import * as THREE from 'three';
import type { SeenCar } from '../life/pulse.ts';
import { Geo } from '../scene/geo.ts';
import { SIGHT, Watchers, type Watcher } from './watchers.ts';

const ORANGE = '#f0691c';
const SKIN = '#d9a784';
const DARK = '#17181b';

export type Role = 'flaga' | 'pomocnik' | 'fotograf' | 'operator' | 'ekipa';

/** Jaką część obrotu wykonuje dana część ciała: stopy stoją, głowa patrzy prosto na cel. */
const FOLLOW = { feet: 0, body: 0.45, head: 1 };
/** Ile osoba może się odwrócić (rad) i jak szybko (rad/s). Kamera jest ciężka, głowa lekka. */
const TURN: Readonly<Record<Role, Pick<Watcher, 'reach' | 'speed'>>> = {
  flaga: { reach: 1.5, speed: 3.4 },
  pomocnik: { reach: 1.9, speed: 3 },
  fotograf: { reach: 2.1, speed: 2.6 },
  operator: { reach: 2.3, speed: 1.9 },
  ekipa: { reach: 1.9, speed: 2.4 },
};

/** Części jednej postaci: każda z własnym udziałem w obrocie, a ramię z flagą osobno, bo prowadzi je dłoń. */
class Body {
  private readonly parts: Array<{ readonly geo: Geo; readonly follow: number; readonly arm: number }> = [];

  part(follow: number, draw: (g: Geo) => void, arm = 0): void {
    const geo = new Geo();
    draw(geo);
    this.parts.push({ geo, follow, arm });
  }
  build(): THREE.BufferGeometry {
    const built = this.parts.map((p) => ({ ...p, g: p.geo.build() as THREE.BufferGeometry }));
    const out = new THREE.BufferGeometry();
    for (const key of ['position', 'normal', 'color'] as const)
      out.setAttribute(
        key,
        new THREE.Float32BufferAttribute(
          built.flatMap(({ g }) => [...g.attributes[key]!.array]),
          3,
        ),
      );
    const joint = built.flatMap(({ g, follow, arm }) =>
      Array.from({ length: g.attributes['position']!.count }, () => [follow, arm]).flat(),
    );
    out.setAttribute('joint', new THREE.Float32BufferAttribute(joint, 2));
    let from = 0;
    const index: number[] = [];
    for (const { g } of built) {
      const n = g.attributes['position']!.count;
      index.push(...(g.index ? [...g.index.array] : Array.from({ length: n }, (_, i) => i)).map((i) => i + from));
      from += n;
      g.dispose();
    }
    out.setIndex(index);
    return out;
  }
}

/** Człowiek o wzroście 1,8 m: stoi w początku układu, a jego przód to +z, czyli strona nadjeżdżających aut. */
function person(role: Role): THREE.BufferGeometry {
  const [suit, legs, cap] = {
    flaga: [ORANGE, ORANGE, '#f4f1ea'],
    pomocnik: [ORANGE, ORANGE, '#f4f1ea'],
    fotograf: ['#2f6f8f', '#33363c', DARK],
    operator: ['#33363c', '#22252b', '#1d3f66'],
    ekipa: ['#3d4a57', '#2a2f37', '#f2b21c'],
  }[role] as [string, string, string];
  const b = new Body();
  // operator idzie za kamerą dookoła statywu, więc obraca się razem z nią w całości
  const rig = role === 'operator';
  const back = rig ? -0.92 : 0;
  const [feet, body, head] = rig ? [1, 1, 1] : [FOLLOW.feet, FOLLOW.body, FOLLOW.head];
  const trunk = role === 'flaga' ? 0 : body;
  b.part(feet, (g) => {
    for (const x of [-0.12, 0.12]) g.tube([x, 0, back], [x * 0.8, 0.88, back], 0.1, legs, 6);
  });
  b.part(trunk, (g) => {
    g.tube([0, 0.82, back], [0, 1.45, back], 0.21, suit, 7, 0.24);
    g.box(0, 1.02, back, 0.47, 0.09, 0.43, 0, role === 'operator' ? suit : '#e9ecdf');
  });
  b.part(head, (g) => {
    g.add(new THREE.IcosahedronGeometry(0.15, 1), SKIN, new THREE.Matrix4().makeTranslation(0, 1.64, back));
    const top = new THREE.SphereGeometry(0.17, 8, 5, 0, 7, 0, 1.5);
    g.add(top, cap, new THREE.Matrix4().makeTranslation(0, 1.68, back));
    // daszek czapki: z góry widać po nim, w którą stronę ktoś patrzy
    g.box(0, 1.69, back + 0.2, 0.24, 0.03, 0.16, 0, cap);
  });
  if (role === 'flaga') {
    b.part(0, (g) => g.tube([-0.22, 1.38, 0], [-0.33, 0.95, 0.05], 0.065, suit, 5));
    // ramię w układzie własnym: z biegnie od barku (0) do dłoni (1)
    b.part(0, (g) => g.tube([0, 0, 0], [0, 0, 1], 0.065, suit, 5), 1);
  } else if (role === 'fotograf') {
    b.part(1, (g) => {
      for (const x of [-0.22, 0.22]) g.tube([x, 1.38, 0], [x * 0.3, 1.5, 0.3], 0.065, suit, 5);
      g.box(0, 1.46, 0.3, 0.2, 0.15, 0.14, 0, DARK);
      g.tube([0, 1.53, 0.35], [0, 1.53, 0.8], 0.08, '#d9dadb', 7);
    });
  } else if (rig) {
    b.part(1, (g) => {
      for (const x of [-0.24, 0.24]) g.tube([x, 1.38, back], [x * 0.7, 1.3, -0.35], 0.06, suit, 5);
      g.box(0, 1.2, 0.02, 0.44, 0.42, 0.9, 0, '#1b1c20');
      g.tube([0, 1.42, 0.45], [0, 1.36, 1.05], 0.17, '#2b2f36', 8);
    });
  } else {
    b.part(trunk, (g) => {
      g.tube([-0.24, 1.38, 0], [-0.33, 0.95, 0.06], 0.065, suit, 5);
      if (role === 'pomocnik') g.tube([0.24, 1.38, 0], [0.33, 0.95, 0.06], 0.065, suit, 5);
      else {
        // krótkofalówka przy uchu
        g.tube([0.24, 1.38, 0], [0.36, 1.22, 0.24], 0.065, suit, 5);
        g.tube([0.36, 1.22, 0.24], [0.2, 1.52, 0.16], 0.055, suit, 5);
        g.box(0.19, 1.54, 0.13, 0.06, 0.2, 0.05, 0, DARK);
      }
    });
  }
  return b.build();
}

/** Dłoń na drzewcu w układzie osoby. To samo liczy flaga, więc drzewce nigdy nie wypada z ręki. */
export const HAND = `
  vec3 hand(float raise, float swing) {
    float k = raise * raise * (3.0 - 2.0 * raise);
    return mix(vec3(0.33, 0.92, 0.16), vec3(0.42 + 0.1 * swing, 1.17 - 0.07 * swing * swing, 0.34), k);
  }`;

const BONES = `
  attribute vec2 joint; attribute vec2 pose; uniform float uStaffTime; uniform float uIdle;
  ${HAND}
  vec3 staffAt; vec3 staffNormal;
  void staff(vec3 p, vec3 n) {
    float phase = float(gl_InstanceID) * 2.4;
    if (joint.y > 0.5) {
      vec3 a = vec3(0.22, 1.38, 0.0), d = hand(pose.y, uIdle * sin(uStaffTime * 4.2 + float(gl_InstanceID) * 1.7)) - a;
      vec3 f = normalize(d), r = normalize(cross(vec3(0.0, 1.0, 0.2), f)), u = cross(f, r);
      staffNormal = r * n.x + u * n.y + f * n.z;
      p = a + d * p.z + r * p.x + u * p.y + vec3(0.03, -0.1, 0.0) * sin(p.z * 3.14159);
    } else {
      float a = pose.x * joint.x, c = cos(a), s = sin(a);
      staffNormal = vec3(n.x * c - n.z * s, n.y, n.x * s + n.z * c);
      p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
    }
    // przenoszenie ciężaru z nogi na nogę: stopy stoją w miejscu
    p.x += uIdle * p.y * 0.022 * sin(uStaffTime * 0.55 + phase) * smoothstep(-0.2, 0.6, sin(uStaffTime * 0.13 + phase * 3.0));
    staffAt = p;
  }`;

const UNIFORMS = { uStaffTime: { value: 0 }, uIdle: { value: 1 } };

const bones = (sh: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }): void => {
  Object.assign(sh.uniforms, UNIFORMS);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${BONES}`)
    .replace('#include <beginnormal_vertex>', 'staff(position, normal); vec3 objectNormal = staffNormal;')
    .replace('#include <begin_vertex>', 'staff(position, normal); vec3 transformed = staffAt;');
};

export interface Worker {
  readonly role: Role;
  readonly s: number;
  readonly at: THREE.Matrix4;
}

export class Staff {
  readonly meshes: readonly THREE.InstancedMesh[];
  /** Miejsca w tej kolejności, w której liczą się obroty: potrzebne testom i podglądowi. */
  readonly workers: readonly Worker[];
  readonly watchers: Watchers;
  private readonly crews: THREE.InstancedMesh | undefined;
  private readonly poses: ReadonlyArray<{ readonly from: number; readonly pose: THREE.InstancedBufferAttribute }>;
  private readonly material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  private readonly shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

  constructor(workers: readonly Worker[], length: number, city: boolean) {
    for (const m of [this.material, this.shadow]) {
      m.onBeforeCompile = bones;
      m.customProgramCacheKey = () => 'ludzie-zza-band';
    }
    const roles = (Object.keys(TURN) as Role[]).filter((r) => workers.some((w) => w.role === r));
    this.workers = roles.flatMap((r) => workers.filter((w) => w.role === r));
    this.watchers = new Watchers(
      this.workers.map(({ role, s, at }) => {
        const e = at.elements;
        return { s, x: e[12]!, z: e[14]!, rest: Math.atan2(e[10]!, e[8]!), ...TURN[role] };
      }),
      length,
      city ? SIGHT.city : SIGHT.open,
    );
    const poses: Array<{ from: number; pose: THREE.InstancedBufferAttribute }> = [];
    this.meshes = roles.map((role) => {
      const own = this.workers.filter((w) => w.role === role);
      const shape = person(role);
      const pose = new THREE.InstancedBufferAttribute(new Float32Array(own.length * 2), 2);
      shape.setAttribute('pose', pose.setUsage(THREE.DynamicDrawUsage));
      poses.push({ from: this.workers.indexOf(own[0]!), pose });
      const mesh = new THREE.InstancedMesh(shape, this.material, own.length);
      own.forEach(({ at }, i) => mesh.setMatrixAt(i, at));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.customDepthMaterial = this.shadow;
      return mesh;
    });
    this.poses = poses;
    this.crews = this.meshes[roles.indexOf('ekipa')];
  }

  /** raised: jak wysoko każdy sędzia trzyma flagę (0..1). level: 0 to nieruchome postacie sprzed tej zmiany. */
  update(time: number, cars: readonly SeenCar[], raised: Float32Array, calm: boolean, level: number): void {
    UNIFORMS.uStaffTime.value = time % 3600;
    UNIFORMS.uIdle.value = calm ? 0 : level;
    this.watchers.update(time, cars);
    const { turns } = this.watchers;
    for (const { from, pose } of this.poses) {
      const { array } = pose;
      for (let i = 0; i < pose.count; i++) {
        array[i * 2] = turns[from + i]! * level;
        array[i * 2 + 1] = from + i < raised.length ? raised[from + i]! : 0;
      }
      pose.needsUpdate = true;
    }
    if (this.crews) this.crews.userData['on'] = level > 0;
  }

  /** Z bardzo daleka człowiek ma mniej niż piksel. */
  near(yes: boolean): void {
    for (const m of this.meshes) m.visible = yes && m.userData['on'] !== false;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
    this.shadow.dispose();
  }
}
