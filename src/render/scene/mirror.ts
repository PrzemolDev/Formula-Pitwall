/**
 * Odbicia bolidów i tablic w kałużach. Druga, mała kamera patrzy na tor od spodu, jak w lustrze leżącym na jezdni, i rysuje
 * tylko rzeczy z warstwy KEPT_SHARP: auta, tablice i ekrany. Obraz trafia do shadera mokrej jezdni, który pokazuje go
 * w kałużach. Lustro jest płaskie, więc na wysokości innej niż jezdnia pod autem gaśnie.
 *
 * Ze zwykłej kamery wyścigu patrzy się prawie z góry i woda odbija wtedy samo niebo, dlatego dodatkowy obraz powstaje
 * wyłącznie w ulewie i w niskich ujęciach. Odbicie nie zawiera innych odbić ani obrazu telebimów na żywo.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { MOOD } from './mood.ts';
import { KEPT_SHARP } from './motion-blur.ts';

/** Jaka część obrazu: odbicie i tak rozmywają fale. */
const PART = 0.4;
const TO_PICTURE = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** Jak nisko patrzy kamera: 0 ze zwykłego ujęcia z góry, 1 prawie poziomo. */
export function lowShot(camera: THREE.Camera): number {
  const down = -camera.getWorldDirection(new THREE.Vector3()).y;
  const t = Math.min(1, Math.max(0, (0.62 - down) / 0.27));
  return t * t * (3 - 2 * t);
}

export class Mirror {
  private readonly picture = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly size = new THREE.Vector2();
  private readonly clear = new THREE.Color();

  /** ground: wysokość jezdni pod oglądanym autem. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, ground: number): void {
    const strength = MOOD.uSoak.value > 0 && eye.position.y > ground + 0.2 ? FX.mirror.value * lowShot(eye) : 0;
    MOOD.uMirrorK.value.set(strength, ground);
    if (strength <= 0) return;
    const { width, height } = renderer.getDrawingBufferSize(this.size);
    this.picture.setSize(Math.ceil(width * PART), Math.ceil(height * PART));
    const { camera } = this;
    const way = eye.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(eye.quaternion);
    camera.position.set(eye.position.x, 2 * ground - eye.position.y, eye.position.z);
    camera.up.set(up.x, -up.y, up.z);
    camera.lookAt(camera.position.x + way.x, camera.position.y - way.y, camera.position.z + way.z);
    camera.updateMatrixWorld();
    camera.projectionMatrix.copy(eye.projectionMatrix);
    // lustrzany obraz ma zamienione strony, więc przesunięcie kadru na panele też
    camera.projectionMatrix.elements[8]! *= -1;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.layers.set(KEPT_SHARP);
    MOOD.uMirrorM.value
      .copy(TO_PICTURE)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    MOOD.uMirror.value = null;

    const { background } = scene;
    const { shadowMap } = renderer;
    const { autoUpdate } = shadowMap;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    scene.background = null;
    shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(this.picture);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.setClearColor(this.clear, alpha);
    shadowMap.autoUpdate = autoUpdate;
    scene.background = background;
    MOOD.uMirror.value = this.picture.texture;
  }

  dispose(): void {
    this.picture.dispose();
    MOOD.uMirror.value = null;
    MOOD.uMirrorK.value.set(0, 0);
  }
}
