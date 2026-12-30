/**
 * Podium: osobna scena z trzema stopniami i trójką kierowców w barwach drużyn. Rysuje ją ten sam renderer, więc tor
 * i wyścig zostają nietknięte. Kierowcy, puchary i konfetti są narysowane prostymi bryłami, bez gotowych materiałów.
 */
import * as THREE from 'three';
import type { Look } from '../look/look.ts';
import { FOV } from './camera.ts';
import { canvasTex } from './scene/geo.ts';
import { shadowOf } from './scene/mood.ts';
import { makeEnv } from './scene/world.ts';

export interface Winner {
  readonly look: Look;
}
type Paint = CanvasRenderingContext2D;

/** Stopnie: środek w bok (m) i wysokość. */
const STEPS = [
  { x: 0, high: 1.05 },
  { x: -2.15, high: 0.7 },
  { x: 2.15, high: 0.45 },
] as const;
const WIDE = 2;
const CONFETTI = 260;

/** Emblemat drużyny: tarcza w jej barwach z motywem malowania bolidu. */
function emblem(x: Paint, look: Look, cx: number, cy: number, r: number): void {
  x.save();
  x.translate(cx, cy);
  x.scale(r, r);
  x.beginPath();
  x.moveTo(-0.86, -1);
  x.lineTo(0.86, -1);
  x.lineTo(0.86, 0.2);
  x.quadraticCurveTo(0.8, 0.75, 0, 1.12);
  x.quadraticCurveTo(-0.8, 0.75, -0.86, 0.2);
  x.closePath();
  x.fillStyle = look.c1;
  x.fill();
  x.save();
  x.clip();
  x.fillStyle = x.strokeStyle = look.c2;
  x.lineWidth = 0.26;
  const line = (...points: ReadonlyArray<readonly [number, number]>): void => {
    x.beginPath();
    points.forEach(([a, b]) => x.lineTo(a, b));
    x.stroke();
  };
  if (look.p === 'ring') {
    x.beginPath();
    x.arc(0, 0, 0.45, 0, 7);
    x.stroke();
  } else if (look.p === 'chevron') for (const y of [-0.45, 0.05, 0.55]) line([-1, y + 0.4], [0, y - 0.2], [1, y + 0.4]);
  else if (look.p === 'split') x.fillRect(0, -1.2, 1.2, 2.6);
  else if (look.p === 'waves')
    for (const y of [-0.4, 0.1, 0.6]) {
      x.beginPath();
      x.moveTo(-1, y);
      x.bezierCurveTo(-0.4, y - 0.5, 0.3, y + 0.5, 1, y - 0.1);
      x.stroke();
    }
  else if (look.p === 'comet') {
    line([-1, 0.8], [0.3, -0.3]);
    x.beginPath();
    x.arc(0.35, -0.35, 0.32, 0, 7);
    x.fill();
  } else (line([-0.35, -1.1], [-0.35, 1.2]), line([0.2, -1.1], [0.2, 1.2]));
  x.restore();
  x.lineWidth = 0.09;
  x.strokeStyle = look.c3;
  x.stroke();
  x.restore();
}

/** Barwa bez zbyt ciemnych tonów, żeby kombinezon nie zlewał się z tłem. */
const cloth = (color: string): THREE.Color => {
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, hsl.s, Math.max(0.16, hsl.l));
};

export class Podium {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.3, 80);
  private readonly env: THREE.WebGLRenderTarget;
  private readonly trash: Array<{ dispose(): void }> = [];
  private readonly people: Array<{ body: THREE.Group; arms: readonly [THREE.Group, THREE.Group]; cup: THREE.Group }> =
    [];
  private readonly confetti: THREE.InstancedMesh;
  private readonly paper: ReadonlyArray<readonly [x: number, z: number, from: number, fall: number, spin: number]>;
  private time = 0;

  constructor(renderer: THREE.WebGLRenderer, winners: readonly Winner[], title: string) {
    this.renderer = renderer;
    this.env = makeEnv(renderer, 'studio') as THREE.WebGLRenderTarget;
    this.trash.push(this.env);
    const { scene } = this;
    scene.environment = this.env.texture;
    scene.background = new THREE.Color('#16181c');
    const sun = new THREE.DirectionalLight('#fff2df', 2.6);
    sun.position.set(-5, 9, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -3, near: 1, far: 30 });
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = shadowOf(0.8);
    scene.add(sun, new THREE.HemisphereLight('#e6edf5', '#2c2f35', 0.9));
    this.trash.push(sun);

    const floor = this.mesh(new THREE.CircleGeometry(16, 48).rotateX(-Math.PI / 2), {
      color: '#33373d',
      roughness: 0.6,
    });
    floor.receiveShadow = true;
    this.wall(title);
    winners.forEach((w, i) => {
      this.step(i, w);
      this.person(i, w);
    });

    // losy konfetti są stałe: obraz podium jest za każdym razem taki sam
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    this.paper = Array.from({ length: CONFETTI }, () => [
      (random() - 0.5) * 11,
      -1.6 + random() * 4.4,
      random() * 7,
      0.55 + random() * 0.6,
      1 + random() * 4,
    ]);
    const g = this.keep(new THREE.PlaneGeometry(0.09, 0.05));
    const m = this.keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }));
    this.confetti = new THREE.InstancedMesh(g, m, CONFETTI);
    this.confetti.frustumCulled = false;
    const colors = winners.flatMap(({ look }) => [look.c1, look.c2, '#f3c94b']);
    this.paper.forEach((_, i) => this.confetti.setColorAt(i, new THREE.Color(colors[i % colors.length]!)));
    scene.add(this.confetti);
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.trash.push(x);
    return x;
  }
  private mesh(
    g: THREE.BufferGeometry,
    look: THREE.MeshStandardMaterialParameters,
    into: THREE.Object3D = this.scene,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.keep(g),
      this.keep(new THREE.MeshStandardMaterial({ envMapIntensity: 0.6, ...look })),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    into.add(mesh);
    return mesh;
  }

  /** Ściana za podium: nazwa gry i toru. */
  private wall(title: string): void {
    const map = this.keep(
      canvasTex(2048, 1024, (x: Paint) => {
        x.fillStyle = '#1c2026';
        x.fillRect(0, 0, 2048, 1024);
        x.fillStyle = '#262b33';
        for (let i = -4; i < 24; i += 2) {
          x.beginPath();
          x.moveTo(i * 110, 1024);
          x.lineTo(i * 110 + 110, 1024);
          x.lineTo(i * 110 + 410, 0);
          x.lineTo(i * 110 + 300, 0);
          x.fill();
        }
        x.textAlign = 'center';
        x.fillStyle = '#ffffff';
        x.font = '800 58px "Archivo Variable", Arial, sans-serif';
        x.fillText('FORMULA PITWALL', 1024, 300);
        x.fillStyle = '#6cc3ff';
        x.font = '650 40px "Archivo Variable", Arial, sans-serif';
        x.fillText(title.toLocaleUpperCase('pl'), 1024, 354);
      }) as THREE.Texture,
    );
    const wall = this.mesh(new THREE.PlaneGeometry(12, 6), { map, roughness: 0.9 });
    wall.position.set(0, 3, -1.7);
  }

  private step(i: number, { look }: Winner): void {
    const { x, high } = STEPS[i]!;
    const box = this.mesh(new THREE.BoxGeometry(WIDE, high - 0.02, 1.7), { color: '#e9ecef', roughness: 0.5 });
    box.position.set(x, high / 2 - 0.01, 0);
    const edge = this.mesh(new THREE.BoxGeometry(WIDE + 0.02, 0.09, 1.72), { color: look.c1, roughness: 0.4 });
    edge.position.set(x, high - 0.045, 0);
    const face = this.keep(
      canvasTex(512, 256, (p: Paint) => {
        p.fillStyle = '#e9ecef';
        p.fillRect(0, 0, 512, 256);
        p.fillStyle = '#15181c';
        p.textAlign = 'center';
        p.textBaseline = 'middle';
        p.font = '900 190px "Archivo Variable", Arial, sans-serif';
        p.fillText(String(i + 1), 170, 138);
        emblem(p, look, 360, 122, 88);
      }) as THREE.Texture,
    );
    const tall = Math.min(0.62, high - 0.14);
    const sign = this.mesh(new THREE.PlaneGeometry(tall * 2, tall), { map: face, roughness: 0.6 });
    sign.castShadow = false;
    sign.position.set(x, (high - 0.09) / 2, 0.857);
  }

  /** Kierowca w kombinezonie drużyny i w swoim kasku. */
  private person(i: number, { look }: Winner): void {
    const { x, high } = STEPS[i]!;
    const body = new THREE.Group();
    body.position.set(x, high, 0.1);
    this.scene.add(body);
    const [main, trim, dark] = [cloth(look.c1), cloth(look.c2), new THREE.Color('#15171a')];
    const limb = (
      r: number,
      l: number,
      color: THREE.Color,
      at: readonly [number, number, number],
      into: THREE.Object3D = body,
    ) => {
      const m = this.mesh(new THREE.CapsuleGeometry(r, l, 5, 14), { color, roughness: 0.75 }, into);
      m.position.set(...at);
      return m;
    };
    for (const side of [-1, 1]) {
      limb(0.085, 0.62, main, [side * 0.115, 0.5, 0]);
      const boot = this.mesh(new THREE.BoxGeometry(0.12, 0.1, 0.27), { color: dark, roughness: 0.6 }, body);
      boot.position.set(side * 0.115, 0.05, 0.05);
      // lampas w drugiej barwie
      const stripe = this.mesh(new THREE.BoxGeometry(0.02, 0.66, 0.05), { color: trim, roughness: 0.7 }, body);
      stripe.position.set(side * 0.2, 0.52, 0);
    }
    const torso = limb(0.185, 0.36, main, [0, 1.13, 0]);
    torso.scale.set(1.1, 1, 0.74);
    const band = this.mesh(new THREE.CylinderGeometry(0.208, 0.2, 0.12, 20), { color: trim, roughness: 0.7 }, body);
    band.position.y = 1.2;
    band.scale.z = 0.72;
    const belt = this.mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), { color: dark, roughness: 0.6 }, body);
    belt.position.y = 0.92;
    belt.scale.z = 0.78;
    const helmet = this.mesh(new THREE.SphereGeometry(0.165, 24, 18), { color: look.helmet[0], roughness: 0.25 }, body);
    helmet.position.y = 1.62;
    helmet.scale.set(0.95, 1.05, 1.08);
    const crest = this.mesh(
      new THREE.TorusGeometry(0.166, 0.022, 8, 28),
      { color: look.helmet[1], roughness: 0.3 },
      body,
    );
    crest.position.y = 1.62;
    crest.rotation.y = Math.PI / 2;
    crest.scale.set(1.08, 1.05, 1);
    const visor = this.mesh(
      new THREE.SphereGeometry(0.17, 20, 8, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.38, Math.PI * 0.2),
      { color: '#0b0d10', roughness: 0.12, metalness: 0.4, side: THREE.DoubleSide },
      body,
    );
    visor.position.y = 1.62;
    visor.scale.set(0.97, 1.05, 1.1);
    const arm = (side: number): THREE.Group => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.235, 1.33, 0);
      body.add(shoulder);
      limb(0.062, 0.26, main, [0, -0.16, 0], shoulder);
      limb(0.052, 0.24, trim, [0, -0.44, 0], shoulder);
      const glove = this.mesh(new THREE.SphereGeometry(0.07, 12, 10), { color: dark, roughness: 0.8 }, shoulder);
      glove.position.y = -0.62;
      return shoulder;
    };
    const arms = [arm(-1), arm(1)] as const;
    const cup = this.cup(i);
    body.add(cup);
    this.people.push({ body, arms, cup });
  }

  private cup(i: number): THREE.Group {
    const g = new THREE.Group();
    const look = {
      color: ['#f0b93a', '#c9d0d8', '#c17a45'][i]!,
      metalness: 0.85,
      roughness: 0.22,
      envMapIntensity: 1.6,
    };
    const outline = [
      [0.001, 0],
      [0.075, 0],
      [0.075, 0.035],
      [0.02, 0.06],
      [0.022, 0.13],
      [0.085, 0.19],
      [0.115, 0.34],
      [0.105, 0.34],
      [0.075, 0.2],
      [0.001, 0.17],
    ] as const;
    this.mesh(
      new THREE.LatheGeometry(
        outline.map(([r, y]) => new THREE.Vector2(r, y)),
        28,
      ),
      { ...look, side: THREE.DoubleSide },
      g,
    );
    for (const side of [-1, 1]) {
      const ear = this.mesh(new THREE.TorusGeometry(0.05, 0.011, 8, 18), look, g);
      ear.position.set(side * 0.125, 0.26, 0);
    }
    if (i) g.scale.setScalar(0.85);
    return g;
  }

  /** still: bez ruchu kamery i konfetti, gdy gracz prosi o spokojny obraz. */
  render(size: { w: number; h: number }, dt: number, still: boolean): void {
    this.time += dt;
    const t = still ? 4 : this.time;
    this.people.forEach(({ body, arms, cup }, i) => {
      // puchar idzie w górę po kolei: trzeci, drugi, a na końcu zwycięzca
      const from = 0.5 + (2 - i) * 0.9;
      const k = Math.min(1, Math.max(0, (t - from) / 0.7));
      const up = k * k * (3 - 2 * k);
      const sway = still ? 0 : Math.sin(t * 2.1 + i * 1.7) * 0.05 * up;
      body.rotation.y = -STEPS[i]!.x * 0.06 + sway;
      body.position.y = STEPS[i]!.high + (still || i ? 0 : Math.max(0, Math.sin(t * 5)) * 0.03 * up);
      const [left, right] = arms;
      // prawa ręka z pucharem, a lewa macha
      right.rotation.set(-0.35 - 2.45 * up, 0, 0.12 + 0.1 * up);
      left.rotation.set(0, 0, -0.12 - (2.35 + (still ? 0 : Math.sin(t * 6 + i) * 0.18)) * up * (i ? 0.8 : 1));
      right.updateMatrix();
      const hand = new THREE.Vector3(0, -0.62, 0).applyMatrix4(right.matrix);
      cup.position.set(hand.x, hand.y + 0.02, hand.z + 0.02);
    });
    const [m, q, e, one] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(1, 1, 1)];
    this.paper.forEach(([x, z, from, fall, spin], i) => {
      const y = 5.4 - (((t - 2.2) * fall + from) % 6.2);
      e.set(t * spin, i, t * spin * 0.6);
      m.compose(new THREE.Vector3(x + Math.sin(t * 1.3 + i) * 0.2, y, z), q.setFromEuler(e), one);
      this.confetti.setMatrixAt(i, m);
    });
    this.confetti.instanceMatrix.needsUpdate = true;
    this.confetti.visible = !still && t > 2.4;
    const cam = this.camera;
    const aspect = size.w / size.h;
    // w pionowym kadrze telefonu trójka mieści się dopiero z większej odległości
    const away = (13.4 - Math.min(1, t / 6) * 1.2) * Math.max(1, 1.45 / aspect);
    const turn = still ? 0 : 0.16 - Math.min(1, t / 8) * 0.2;
    cam.position.set(Math.sin(turn) * away, 2.3, Math.cos(turn) * away);
    cam.lookAt(0, 1.62, 0);
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    const { renderer } = this;
    const exposure = renderer.toneMappingExposure;
    renderer.toneMappingExposure = 1.05;
    renderer.info.reset();
    renderer.render(this.scene, cam);
    renderer.toneMappingExposure = exposure;
  }

  dispose(): void {
    this.confetti.dispose();
    for (const x of this.trash) x.dispose();
  }
}
