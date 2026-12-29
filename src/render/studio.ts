/**
 * Garaż: ciemna hala z jednym bolidem, osobna od toru. Rysuje ją ten sam renderer, więc wejście do garażu nie rusza
 * toru ani wyścigu, a po wyjściu nic tu nie pracuje.
 */
import * as THREE from 'three';
import { FOV, type Rect } from './camera.ts';
import { canvasTex } from './scene/geo.ts';
import { MOOD, shadowOf, type Mood } from './scene/mood.ts';
import { FX } from './effects.ts';
import { toneOf } from './scene/tone.ts';
import { makeEnv } from './scene/world.ts';
import type { Showroom } from './showroom.ts';

type Paint = CanvasRenderingContext2D;
const SIDE = 2048;
const MIDDLE = SIDE / 2;
/** Hala jest ciemna, więc czernie lakieru liczą się tak jak nocą. */
const HALL: Mood = { night: true, rain: false };

/** Posadzka: jasno pod bolidem, ciemno przy ścianach, z liniami stanowiska. */
function floorTexture(): THREE.Texture {
  return canvasTex(SIDE, SIDE, (x: Paint) => {
    const light = x.createRadialGradient(MIDDLE, MIDDLE, 60, MIDDLE, MIDDLE, MIDDLE);
    light.addColorStop(0, '#8d9096');
    light.addColorStop(0.28, '#5c5f65');
    light.addColorStop(0.7, '#2a2c30');
    light.addColorStop(1, '#1a1b1e');
    x.fillStyle = light;
    x.fillRect(0, 0, SIDE, SIDE);
    x.strokeStyle = '#ffffff12';
    x.lineWidth = 3;
    for (let i = 0; i <= SIDE; i += 128) {
      x.beginPath();
      x.moveTo(i, 0);
      x.lineTo(i, SIDE);
      x.moveTo(0, i);
      x.lineTo(SIDE, i);
      x.stroke();
    }
    x.strokeStyle = '#f1ede4';
    x.lineWidth = 7;
    x.strokeRect(MIDDLE - 148, MIDDLE - 74, 296, 148);
    x.fillStyle = '#e1341a';
    x.fillRect(MIDDLE + 162, MIDDLE - 74, 22, 148);
    x.fillRect(0, MIDDLE - 108, SIDE, 9);
    x.fillRect(0, MIDDLE + 99, SIDE, 9);
  }) as THREE.Texture;
}
function wallTexture(): THREE.Texture {
  return canvasTex(SIDE, 256, (x: Paint) => {
    const dark = x.createLinearGradient(0, 0, 0, 256);
    dark.addColorStop(0, '#0e0f11');
    dark.addColorStop(0.75, '#1f2125');
    dark.addColorStop(1, '#2c2f34');
    x.fillStyle = dark;
    x.fillRect(0, 0, SIDE, 256);
    for (let i = 0; i < 16; i++) {
      x.fillStyle = '#0c0d0e';
      x.fillRect(i * 128, 0, 5, 256);
      x.fillStyle = i % 4 === 0 ? '#e1341a' : '#dfe6ee';
      x.fillRect(i * 128 + 24, 150, 84, 7);
    }
  }) as THREE.Texture;
}

export class Studio {
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 200);
  private readonly above = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
  private readonly hall = new THREE.Group();
  private readonly sun = new THREE.DirectionalLight('#fff4e6', 2.4);
  private readonly env: THREE.WebGLRenderTarget;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly things: ReadonlyArray<{ dispose(): void }>;
  private target: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const floorMap = floorTexture();
    const wallMap = wallTexture();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(34, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.35 }),
    );
    floor.receiveShadow = true;
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(33, 33, 26, 64, 1, true),
      new THREE.MeshBasicMaterial({ map: wallMap, side: THREE.BackSide }),
    );
    wall.position.y = 13;
    this.hall.add(floor, wall);
    this.sun.position.set(-7, 15, 8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -5;
    box.right = box.top = 5;
    box.near = 1;
    box.far = 40;
    this.sun.shadow.normalBias = 0.02;
    // w tej grze promień cienia to jego siła, patrz mood.ts
    this.sun.shadow.radius = shadowOf(0.85);
    this.env = makeEnv(renderer, 'studio') as THREE.WebGLRenderTarget;
    this.scene.environment = this.env.texture;
    this.scene.background = new THREE.Color('#131416');
    this.scene.add(this.hall, this.sun, new THREE.HemisphereLight('#dfe6ee', '#26282d', 0.9));
    this.things = [floorMap, wallMap, floor.geometry, floor.material, wall.geometry, wall.material, this.env, this.sun];
  }

  /** Bolid stoi w środku hali, na wprost linii stanowiska. */
  private park(car: THREE.Group): void {
    if (car.parent !== this.scene) this.scene.add(car);
    car.visible = true;
    car.position.set(0, 0.02, 0);
    car.rotation.set(0, 0, 0);
    car.scale.setScalar(1);
    // światła z toru nie sięgają do garażu
    for (const lamp of MOOD.uGlow.value) lamp.w = 0;
  }

  render(car: THREE.Group, showroom: Showroom, size: { w: number; h: number }, free: Rect, dt: number): void {
    this.park(car);
    this.hall.visible = true;
    const { camera: cam, renderer } = this;
    const { turn, lift, dist } = showroom.update(dt);
    const narrow = free.w < free.h * 1.25 ? (free.h * 1.25) / free.w : 1;
    // za ścianą hali nic nie ma
    const away = Math.min(30, (dist * narrow * size.h) / Math.max(free.h, size.h * 0.4));
    cam.up.set(0, 1, 0);
    cam.position.set(
      Math.cos(turn) * Math.cos(lift) * away,
      0.55 + Math.sin(lift) * away,
      Math.sin(turn) * Math.cos(lift) * away,
    );
    cam.lookAt(0, 0.45, 0);
    cam.aspect = size.w / size.h;
    cam.setViewOffset(
      ...([
        size.w,
        size.h,
        size.w / 2 - free.x - free.w / 2,
        size.h / 2 - free.y - free.h / 2,
        size.w,
        size.h,
      ] as const),
    );
    cam.updateProjectionMatrix();
    const exposure = renderer.toneMappingExposure;
    renderer.toneMappingExposure = toneOf(1.05, HALL, FX.tone.value);
    renderer.render(this.scene, cam);
    renderer.toneMappingExposure = exposure;
  }

  /** Rysuje bolid z góry, przodem w prawo, na przezroczystym tle. Wynik trafia na zwykłe płótno 2D. */
  picture(car: THREE.Group, into: HTMLCanvasElement): void {
    const { width: w, height: h } = into;
    const paper = into.getContext('2d');
    if (!paper || !w || !h) return;
    this.park(car);
    this.hall.visible = false;
    const { renderer, above } = this;
    const half = 2.95;
    above.left = -half;
    above.right = half;
    above.top = (half * h) / w;
    above.bottom = -above.top;
    above.position.set(0, 20, 0);
    above.up.set(0, 0, -1);
    above.lookAt(0, 0, 0);
    above.updateProjectionMatrix();
    if (this.target?.width !== w || this.target.height !== h) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
      // shader zapisuje już gotowe barwy sRGB, więc karta nie może przeliczyć ich drugi raz
      this.target.texture.internalFormat = 'RGBA8';
      // tylko z tym znacznikiem three.js nakłada na taki obraz te same barwy co na ekran
      Object.assign(this.target, { isXRRenderTarget: true });
    }
    const { background } = this.scene;
    const exposure = renderer.toneMappingExposure;
    const alpha = renderer.getClearAlpha();
    this.scene.background = null;
    renderer.toneMappingExposure = toneOf(1.15, HALL, FX.tone.value);
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, above);
    const image = paper.createImageData(w, h);
    const pixels = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(this.target, 0, 0, w, h, pixels);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    renderer.toneMappingExposure = exposure;
    this.scene.background = background;
    // karta graficzna liczy wiersze od dołu, a kolory ma już pomnożone przez krycie
    for (let y = 0; y < h; y++)
      for (let i = 0; i < w; i++) {
        const from = ((h - 1 - y) * w + i) * 4;
        const to = (y * w + i) * 4;
        const cover = pixels[from + 3]! / 255;
        for (let k = 0; k < 3; k++) image.data[to + k] = cover ? pixels[from + k]! / cover : 0;
        image.data[to + 3] = pixels[from + 3]!;
      }
    paper.putImageData(image, 0, 0);
  }

  dispose(): void {
    for (const x of this.things) x.dispose();
    this.target?.dispose();
  }
}
