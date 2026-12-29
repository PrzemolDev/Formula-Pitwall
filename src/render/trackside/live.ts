/**
 * Próba: prawdziwy obraz z toru na telebimach. Jedna wspólna klatka 512×288, najwyżej 10 razy na sekundę, z kamery
 * telewizyjnej stojącej najbliżej pokazywanego auta. Domyślnie wyłączona, bo to dodatkowe rysowanie całej sceny
 * (suwak "Obraz z toru na telebimach" w trybie deweloperskim). Pełna realizacja transmisji to osobny etap.
 *
 * Klatka powstaje w rogu ekranu gry tuż przed właściwym obrazem, który od razu ją zakrywa. Dzięki temu karta używa
 * tych samych programów co zwykle. Telebimy, znacznik pod autem i deszcz są z niej wyłączone, a panele gry i tak nie
 * leżą na obrazie, więc nic prywatnego na ekran nie trafia.
 */
import * as THREE from 'three';

const SIZE = { w: 512, h: 288 };
const EVERY = 1 / 10;
/** Ekran węższy niż tyle pikseli nie jest wart drugiego rysowania sceny. */
const LEAST = 90;

interface Seen {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Shot {
  readonly eye: THREE.Vector3;
  readonly target: THREE.Vector3;
}

export class LivePicture {
  readonly texture = new THREE.FramebufferTexture(SIZE.w, SIZE.h);
  /** Ile klatek już powstało: do pomiaru kosztu. */
  frames = 0;
  private readonly camera = new THREE.PerspectiveCamera(30, SIZE.w / SIZE.h, 1, 2500);
  private readonly corner = new THREE.Vector3();
  private wait = 0;

  constructor() {
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
  }

  /** Czy choć jeden ekran jest w kadrze i na tyle duży, żeby coś na nim zobaczyć. */
  seen(
    screens: ReadonlyArray<readonly (readonly [number, number, number])[]>,
    eye: THREE.Camera,
    width: number,
  ): boolean {
    return screens.some((face) => {
      const [a, b] = [face[0]!, face[1]!].map((p) => {
        const { x, y, z } = this.corner.set(...p).project(eye);
        return { x, y, z };
      }) as [Seen, Seen];
      const inside = [a, b].some((p) => Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1);
      return inside && (Math.abs(b.x - a.x) / 2) * width >= LEAST;
    });
  }

  due(dt: number): boolean {
    this.wait -= dt;
    if (this.wait > 0) return false;
    this.wait = EVERY;
    return true;
  }

  shoot(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    { eye, target }: Shot,
    hidden: readonly THREE.Object3D[],
  ): void {
    const ratio = renderer.getPixelRatio();
    const { width, height } = renderer.domElement;
    if (width < SIZE.w || height < SIZE.h) return;
    const { camera } = this;
    camera.position.copy(eye);
    camera.lookAt(target);
    camera.fov = Math.min(42, Math.max(7, (Math.atan(8 / eye.distanceTo(target)) * 360) / Math.PI));
    camera.updateProjectionMatrix();
    const shown = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const { autoUpdate } = renderer.shadowMap;
    renderer.shadowMap.autoUpdate = false;
    const before = renderer.getViewport(new THREE.Vector4());
    const box = [0, 0, SIZE.w / ratio, SIZE.h / ratio] as const;
    renderer.setViewport(...box);
    renderer.setScissor(...box);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
    renderer.copyFramebufferToTexture(new THREE.Vector2(0, 0), this.texture);
    renderer.setScissorTest(false);
    renderer.setViewport(before);
    renderer.shadowMap.autoUpdate = autoUpdate;
    hidden.forEach((o, i) => (o.visible = shown[i]!));
    this.frames++;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
