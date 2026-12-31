/**
 * Służby przy rozbitym aucie: wóz z dźwigiem, porządkowi, parawan i odłamki. Klasa tylko rysuje to, co wynika z czasu
 * symulacji (timeline.ts), miejsca (plan.ts) i ruchu (scene.ts). Nic z niej nie wraca do wyścigu.
 */
import * as THREE from 'three';
import type { Track } from '../../sim/track.ts';
import type { ScenePath } from '../scene/path.ts';
import type { Ground } from '../trackside/ground.ts';
import type { TrackObject } from '../trackside/objects.ts';
import type { TrackPlan } from '../trackside/places.ts';
import * as shapes from './models.ts';
import { RescueSites, type RescuePlan } from './plan.ts';
import { BED, craneScene, crewScene, type Person } from './scene.ts';
import { isOver, rescueStage, type RescueClock } from './timeline.ts';

export interface RescueJob {
  readonly id: string;
  readonly clock: RescueClock & { readonly hit: number };
  readonly distance: number;
  /** Prawdziwe miejsce auta i miejsce na obrazie, odsunięte od bandy. */
  readonly lateral: number;
  readonly shown: number;
  readonly yaw: number;
  readonly color: string;
  readonly wheel: { readonly distance: number; readonly lateral: number } | null;
}

export interface RescueLook {
  readonly scale: number;
  /** Uproszczony obraz: dwóch porządkowych i mniej odłamków. Czas pracy i ostrzeżenia są takie same. */
  readonly simple: boolean;
  readonly calm: boolean;
  /** Czas wyścigu (s). */
  readonly time: number;
}

/** Auto na haku: gdzie jest i czy jeszcze je widać. */
interface Carried {
  readonly position: THREE.Vector3;
  readonly heading: number;
  /** Jak bardzo odpuszcza przechył rozbitego auta i czy wisi w powietrzu. */
  readonly level: number;
  readonly aloft: boolean;
  readonly seen: boolean;
}

const STEP = 3;
const PEOPLE = 24;
const SHARDS = 42;
const smooth = (v: number): number => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};
/** Najkrótszy obrót do osi wozu: bolid może leżeć na platformie przodem albo tyłem. */
const toAxis = (from: number, axis: number): number => {
  const d = (((axis - from) % Math.PI) + Math.PI) % Math.PI;
  return d > Math.PI / 2 ? d - Math.PI : d;
};

type Bricks = Readonly<
  Record<'truck' | 'mast' | 'arm' | 'cable' | 'hook' | 'cover' | 'walls' | 'roof', THREE.BufferGeometry>
>;

/** Jeden komplet sprzętu. */
class Rig {
  readonly g = new THREE.Group();
  readonly truck = new THREE.Group();
  readonly mast: THREE.Mesh;
  readonly boom = new THREE.Group();
  readonly arm: THREE.Mesh;
  readonly tip = new THREE.Group();
  readonly cable: THREE.Mesh;
  readonly hook: THREE.Mesh;
  readonly cover: THREE.Mesh;
  readonly beacon: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly screen = new THREE.Group();
  readonly walls: THREE.Mesh;
  readonly roof: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;

  constructor(b: Bricks, material: THREE.MeshStandardMaterial, lamp: THREE.BufferGeometry) {
    // własny materiał, bo wóz pojawia się i znika płynnie na końcu drogi
    this.material = material.clone();
    this.material.transparent = true;
    const mesh = (g: THREE.BufferGeometry): THREE.Mesh => {
      const m = new THREE.Mesh(g, this.material);
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      return m;
    };
    this.mast = mesh(b.mast);
    this.arm = mesh(b.arm);
    this.cable = mesh(b.cable);
    this.hook = mesh(b.hook);
    this.cover = mesh(b.cover);
    this.cover.position.x = BED.to;
    this.beacon = new THREE.Mesh(lamp, new THREE.MeshBasicMaterial({ color: '#ff9a1f', toneMapped: false }));
    this.beacon.position.set(1.65, 2.52, 0);
    this.tip.add(this.cable, this.hook);
    this.boom.add(this.arm, this.tip);
    this.truck.add(mesh(b.truck), this.mast, this.boom, this.cover, this.beacon);
    this.truck.rotation.order = 'YXZ';
    this.walls = mesh(b.walls);
    this.roof = mesh(b.roof);
    this.screen.add(this.walls, this.roof);
    this.g.add(this.truck, this.screen);
    this.g.visible = false;
  }
  dispose(): void {
    this.material.dispose();
    this.beacon.material.dispose();
  }
}

interface Known {
  readonly key: string;
  readonly plan: RescuePlan;
  /** Odległość wozu od osi toru co STEP metrów, od początku dojazdu. */
  readonly route: readonly number[];
}

export class Rescue {
  readonly group = new THREE.Group();
  private readonly solid = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  private readonly bricks: Bricks = {
    truck: shapes.truckShape(),
    mast: shapes.mastShape(),
    arm: shapes.armShape(),
    cable: shapes.cableShape(),
    hook: shapes.hookShape(),
    cover: shapes.coverShape(),
    walls: shapes.wallsShape(),
    roof: shapes.roofShape(),
  };
  private readonly lamp = new THREE.SphereGeometry(0.17, 8, 6);
  private readonly rigs: Rig[] = [];
  private readonly torso: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  private readonly arms: THREE.InstancedMesh;
  private readonly shards: THREE.InstancedMesh;
  private sites: RescueSites | null = null;
  private path: ScenePath | null = null;
  private ground: Ground | null = null;
  private readonly known = new Map<string, Known>();
  private readonly carried = new Map<string, Carried>();
  private readonly wheels = new Map<string, THREE.Vector3>();
  /** Gdzie pracuje dźwig i jaki promień musi mieć wolny; 0: nigdzie. */
  readonly work = { at: new THREE.Vector3(), radius: 0 };
  private people = 0;
  private pieces = 0;

  constructor() {
    const many = (g: THREE.BufferGeometry, n: number): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(g, this.solid, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      m.count = 0;
      m.visible = false;
      return m;
    };
    this.torso = many(shapes.torsoShape(), PEOPLE);
    this.legs = many(shapes.legShape(), PEOPLE * 2);
    this.arms = many(shapes.armOfMan(), PEOPLE * 2);
    this.shards = many(shapes.shardShape(), SHARDS);
    for (let i = 0; i < SHARDS; i++) this.shards.setColorAt(i, new THREE.Color('#1a1b1e'));
    this.group.add(this.torso, this.legs, this.arms, this.shards);
    // zwykle wystarcza jeden komplet, ale przy karambolu drugi ma być gotowy
    this.rig(1);
  }

  setTrack(track: Track, ground: Ground, plan: TrackPlan, objects: readonly TrackObject[]): void {
    this.sites = new RescueSites({ track, ground, plan, objects, stands: ground.path.stands ?? [] });
    this.path = ground.path;
    this.ground = ground;
    this.known.clear();
    this.hide();
  }

  private rig(i: number): Rig {
    while (this.rigs.length <= i) {
      const rig = new Rig(this.bricks, this.solid, this.lamp);
      // światło otoczenia dostaje wspólny materiał, a kopie biorą je od niego
      this.rigs.push(rig);
      this.group.add(rig.g);
    }
    return this.rigs[i]!;
  }

  private hide(): void {
    for (const { g } of this.rigs) g.visible = false;
    for (const m of [this.torso, this.legs, this.arms, this.shards]) m.visible = false;
    this.carried.clear();
    this.wheels.clear();
  }

  /** Pokazuje wszystko naraz w podanym miejscu: karta graficzna szykuje się pod napisem o budowaniu toru. */
  showAll({ x, y, z }: { x: number; y: number; z: number }): void {
    for (const rig of this.rigs) {
      rig.g.visible = rig.truck.visible = rig.screen.visible = true;
      rig.truck.position.set(x, y, z);
      rig.screen.position.set(x, y, z);
    }
    const at = new THREE.Matrix4().makeTranslation(x, y, z);
    for (const m of [this.torso, this.legs, this.arms, this.shards]) {
      m.setMatrixAt(0, at);
      m.instanceMatrix.needsUpdate = true;
      m.count = 1;
      m.visible = true;
    }
  }

  /** Sposób usunięcia auta, które tu stoi. */
  planFor(id: string, distance: number, lateral: number): RescuePlan {
    return this.find(id, distance, lateral).plan;
  }

  private find(id: string, distance: number, lateral: number): Known {
    const key = `${distance.toFixed(1)}|${lateral.toFixed(1)}`;
    const old = this.known.get(id);
    if (old?.key === key) return old;
    const plan = this.sites!.plan(distance, lateral);
    const route: number[] = [];
    const long = Math.max(0, plan.to);
    for (let m = -plan.from; m <= long; m += STEP)
      route.push(this.sites!.way(plan, plan.dir * m) ?? route.at(-1) ?? plan.away);
    const found = { key, plan, route };
    this.known.set(id, found);
    return found;
  }

  /** Odległość wozu od osi toru po tylu metrach od miejsca postoju: łagodnie omija budki. */
  private away({ plan, route }: Known, m: number): number {
    const at = (x: number): number => {
      const f = Math.min(route.length - 1, Math.max(0, (x + plan.from) / STEP));
      const i = Math.floor(f);
      return route[i]! + ((route[i + 1] ?? route[i]!) - route[i]!) * (f - i);
    };
    const soft = (x: number): number => [-6, -3, 0, 3, 6].reduce((sum, d) => sum + at(x + d), 0) / 5;
    return soft(m) + (plan.away - soft(0)) * Math.max(0, 1 - Math.abs(m) / 14);
  }

  update(jobs: readonly RescueJob[], look: RescueLook): void {
    this.hide();
    this.people = this.pieces = this.work.radius = 0;
    let n = 0;
    for (const job of jobs) if (!isOver(job.clock)) this.show(job, this.rig(n++), look);
    for (const [mesh, k] of [
      [this.torso, 1],
      [this.legs, 2],
      [this.arms, 2],
    ] as const) {
      // prettier-ignore
      mesh.count = this.people * k;
      mesh.visible = this.people > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    this.shards.count = this.pieces;
    this.shards.visible = this.pieces > 0;
    if (this.pieces) this.shards.instanceMatrix.needsUpdate = this.shards.instanceColor!.needsUpdate = true;
  }

  /** Ilu porządkowych, ile wozów i parawanów oraz ile odłamków jest na obrazie, i ile aut wisi na haku. */
  get shown(): Readonly<Record<'ludzie' | 'wozy' | 'parawany' | 'odlamki' | 'wPowietrzu', number>> {
    const up = this.rigs.filter((r) => r.g.visible);
    return {
      ludzie: this.people,
      wozy: up.filter((r) => r.truck.visible).length,
      parawany: up.filter((r) => r.screen.visible).length,
      odlamki: this.pieces,
      wPowietrzu: [...this.carried.values()].filter((c) => c.aloft).length,
    };
  }

  /** Auto, którym zajmują się służby, albo null, gdy nadal stoi tam, gdzie się zatrzymało. */
  carry(id: string): Carried | null {
    return this.carried.get(id) ?? null;
  }
  /** Urwane koło w rękach porządkowego. */
  heldWheel(id: string): THREE.Vector3 | null {
    return this.wheels.get(id) ?? null;
  }

  private show(job: RescueJob, rig: Rig, look: RescueLook): void {
    const { scale: k } = look;
    const [path, ground, sites] = [this.path!, this.ground!, this.sites!];
    const found = this.find(job.id, job.distance, job.lateral);
    const plan = { ...found.plan, lateral: job.shown };
    const { side, dir, s } = plan;
    const stage = rescueStage(job.clock);
    const wreck = path.at(job.distance, job.shown);
    const turned = Math.atan2(-wreck.tz, wreck.tx) - job.yaw;
    rig.g.visible = true;
    rig.truck.visible = plan.method !== 'oslona';
    rig.screen.visible = plan.method === 'oslona' && stage.walls > 0.01;
    if (rig.screen.visible) {
      const { screen, walls, roof } = rig;
      screen.position.set(wreck.x, wreck.y + 0.02, wreck.z);
      screen.rotation.y = turned;
      screen.scale.setScalar(k);
      walls.scale.y = Math.max(0.01, shapes.SCREEN.tall * stage.walls);
      // dach rozwija się od bandy ku jezdni
      const outward = Math.cos(turned + Math.atan2(wreck.tz, wreck.tx)) * side > 0 ? 1 : -1;
      roof.visible = stage.roof > 0.01;
      roof.position.set(0, shapes.SCREEN.tall * stage.walls, (outward * shapes.SCREEN.wide) / 2);
      roof.scale.set(1, 1, outward * Math.max(0.01, stage.roof) * shapes.SCREEN.wide);
      rig.material.opacity = 1;
      if (stage.hidden) this.carried.set(job.id, { ...this.still(wreck, turned), seen: false });
    }
    if (rig.truck.visible) {
      const m = stage.leave > 0 ? plan.to * stage.leave : -plan.from * (1 - stage.arrive);
      const point = (metres: number): THREE.Vector3 => {
        const at = plan.at + dir * metres;
        const away = this.away(found, metres);
        const near = plan.method === 'dzwig' ? sites.wall(at, side) : Math.abs(job.shown);
        const p = ground.at(at, side * (near + (away - near) * k));
        return new THREE.Vector3(p.x, p.y, p.z);
      };
      const [front, back] = [point(m + 1.5), point(m - 1.5)];
      const { truck } = rig;
      const long = Math.hypot(front.x - back.x, front.z - back.z);
      truck.position.copy(front).lerp(back, 0.5);
      truck.rotation.set(0, Math.atan2(back.z - front.z, front.x - back.x), Math.atan2(front.y - back.y, long));
      truck.scale.setScalar(k);
      truck.updateMatrixWorld();
      // na końcu widocznej drogi wóz wyłania się i znika płynnie
      rig.material.opacity = Math.min(smooth((job.clock.since - 0.3) / 0.8), 1 - smooth((stage.leave - 0.88) / 0.12));
      rig.beacon.visible = look.calm || (look.time * 2.4) % 1 < 0.55;
      const room = 9.5 * k * Math.min(smooth(job.clock.since / 3), 1 - smooth((job.clock.gone ?? 0) / 5));
      if (room > this.work.radius) {
        this.work.at.set((truck.position.x + wreck.x) / 2, truck.position.y, (truck.position.z + wreck.z) / 2);
        this.work.radius = room;
      }
      this.crane(job, rig, plan, wreck, turned);
    }
    const wall = (along: number): number => sites.wall(s + along, side);
    const wheel = job.wheel && {
      along: job.wheel.distance - job.distance,
      away: Math.abs(job.wheel.lateral),
    };
    const crew = crewScene({ plan, clock: job.clock, stage, wall, scale: k, count: look.simple ? 2 : 3, wheel });
    for (const p of crew) this.person(p, plan, job.id, k, look);
    this.scatter(job, stage.sweep, plan, look);
  }

  private still({ x, y, z }: { x: number; y: number; z: number }, heading: number): Carried {
    return { position: new THREE.Vector3(x, y + 0.02, z), heading, level: 0, aloft: false, seen: true };
  }

  private crane(
    job: RescueJob,
    { truck, mast, boom, arm, tip, cable, hook, cover }: Rig,
    plan: RescuePlan,
    wreck: { x: number; y: number; z: number },
    turned: number,
  ): void {
    const stage = rescueStage(job.clock);
    const from = truck.worldToLocal(new THREE.Vector3(wreck.x, wreck.y + 0.02, wreck.z));
    const now = craneScene(stage, from, plan.high);
    mast.position.y = 1.45;
    mast.scale.y = Math.max(0.1, now.up - 1.3);
    boom.position.y = now.up;
    boom.rotation.y = -now.angle;
    arm.scale.x = now.reach;
    tip.position.x = now.reach;
    // belka haka trzyma się osi bolidu
    const axis = truck.rotation.y;
    const heading = turned + toAxis(turned, axis) * now.car.turn;
    cable.scale.y = Math.max(0.05, now.up - now.hook);
    hook.position.y = now.hook - now.up;
    hook.rotation.y = stage.hook > 0 ? heading - axis + now.angle : 0;
    cover.visible = stage.cover > 0.01;
    cover.scale.x = Math.max(0.01, stage.cover * shapes.COVER);
    if (stage.lift <= 0 || job.clock.gone !== null) return;
    const { x, y, z } = now.car;
    this.carried.set(job.id, {
      position: truck.localToWorld(new THREE.Vector3(x, y, z)),
      heading,
      level: stage.lift,
      aloft: stage.lift > 0.02,
      seen: true,
    });
  }

  private person(p: Person, plan: RescuePlan, id: string, k: number, { time, calm }: RescueLook): void {
    if (this.people >= PEOPLE) return;
    const i = this.people++;
    const at = this.ground!.at(plan.s + p.along, plan.side * p.away, p.up);
    const track = Math.atan2(at.tz, at.tx);
    const body = new THREE.Matrix4().compose(
      new THREE.Vector3(at.x, at.y, at.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(track + plan.side * p.face)),
      new THREE.Vector3(k, k, k),
    );
    const gait = Math.sin(p.walked * 2.3 + i) * 0.62 * p.moving;
    const work = p.wheel ? 1.35 : p.busy ? 0.75 + (calm ? 0 : 0.3 * Math.sin(time * 3.1 + i * 1.7)) : 0;
    const part = new THREE.Matrix4();
    const put = (mesh: THREE.InstancedMesh, n: number, y: number, z: number, swing: number): void => {
      part.makeRotationZ(swing).setPosition(0, y, z);
      mesh.setMatrixAt(n, part.premultiply(body));
    };
    put(this.torso, i, shapes.HIP, 0, p.busy ? -0.22 : -0.08 * p.moving);
    for (const n of [0, 1]) {
      const z = n ? 1 : -1;
      put(this.legs, i * 2 + n, shapes.HIP, z * 0.12, gait * z);
      put(this.arms, i * 2 + n, shapes.SHOULDER, z * 0.29, work || -gait * z * 0.8);
    }
    if (p.wheel) this.wheels.set(id, new THREE.Vector3(0.5, 0.95, 0).applyMatrix4(body));
  }

  /** Odłamki wokół auta: leżą, dopóki porządkowi ich nie zbiorą. Miejsca wynikają z auta, więc są zawsze te same. */
  private scatter(job: RescueJob, swept: number, { side, s }: RescuePlan, { scale: k, simple }: RescueLook): void {
    const count = Math.round((simple ? 0.5 : 1) * Math.min(14, 4 + job.clock.hit));
    const luck = (n: number): number => {
      const v = Math.sin(n * 78.233 + s * 3.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    for (let n = Math.floor(swept * count + 1e-6); n < count && this.pieces < SHARDS; n++) {
      const along = (luck(n) - 0.5) * 12 * k;
      const wall = this.sites!.wall(s + along, side) - 0.4;
      const out = Math.min(wall, Math.abs(job.shown) + (luck(n + 40) * 3 - 0.6) * k);
      const p = this.ground!.at(s + along, side * out, 0.05);
      turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), luck(n + 80) * 6.3);
      const [w, l] = [0.18 + 0.4 * luck(n + 120), 0.12 + 0.24 * luck(n + 160)];
      matrix.compose(new THREE.Vector3(p.x, p.y, p.z), turn, new THREE.Vector3(w * k, 0.5 * k, l * k));
      this.shards.setMatrixAt(this.pieces, matrix);
      this.shards.setColorAt(this.pieces++, new THREE.Color(n % 2 ? job.color : '#1a1b1e'));
    }
  }

  /** Światło otoczenia tej pory dnia. */
  light(intensity: number): void {
    for (const m of [this.solid, ...this.rigs.map((r) => r.material)]) {
      m.envMapIntensity = intensity;
      m.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const r of this.rigs) r.dispose();
    for (const m of [this.torso, this.legs, this.arms, this.shards]) {
      m.geometry.dispose();
      m.dispose();
    }
    for (const g of Object.values(this.bricks)) g.dispose();
    this.lamp.dispose();
    this.solid.dispose();
  }
}
