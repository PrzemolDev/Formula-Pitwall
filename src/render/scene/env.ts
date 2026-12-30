/** Niebo i lampy, które odbijają się w lakierze, wodzie i szybach: osobna mała scena zamieniona w mapę odbić. */
import * as THREE from 'three';
import { canvasTex, rng } from './geo.ts';

/** Lampa: położenie, szerokość, wysokość i jasność. */
export type Lamp = readonly [x: number, y: number, z: number, w: number, h: number, light: number];

export interface Sky {
  /** Góra nieba, horyzont i ziemia. */
  readonly colors: readonly [string, string, string];
  readonly lamps: readonly Lamp[];
}

/** Oświetlenie studia, w którym ogląda się bolid w menu. */
export const STUDIO: Sky = {
  colors: ['#3a3d44', '#191a1e', '#0d0d0f'],
  lamps: [
    [0, 30, 0, 34, 8, 7],
    [-26, 22, 16, 22, 5, 5],
    [26, 18, -14, 22, 5, 4],
  ],
};

/** Niebo nad torem: w dzień słońce, w nocy maszty dookoła. */
export function trackSky(colors: Sky['colors'], night: boolean, sun: number): Sky {
  const r = rng(2);
  const lamps: Lamp[] = night
    ? Array.from({ length: 26 }, (_, i) => {
        const a = (i / 26) * 6.283;
        return [Math.cos(a) * 34, 14 + r() * 26, Math.sin(a) * 34, 3.4, 2, 12] as const;
      })
    : [[-22, 30, 18, 10, 10, sun > 2.5 ? 20 : 7]];
  return { colors, lamps };
}

export function makeEnv(renderer: THREE.WebGLRenderer, { colors, lamps }: Sky): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene();
  const dome = canvasTex(64, 256, (x: CanvasRenderingContext2D, w: number, h: number) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, colors[0]);
    g.addColorStop(0.48, colors[1]);
    g.addColorStop(0.54, colors[2]);
    g.addColorStop(1, new THREE.Color(colors[2]).multiplyScalar(0.5).getStyle());
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }) as THREE.Texture;
  const parts: THREE.Mesh[] = [
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.MeshBasicMaterial({ map: dome, side: THREE.BackSide }),
    ),
  ];
  for (const [x, y, z, w, h, i] of lamps) {
    const lamp = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i * 1.04), side: THREE.DoubleSide }),
    );
    lamp.position.set(x, y, z);
    lamp.lookAt(0, 0, 0);
    parts.push(lamp);
  }
  scene.add(...parts);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.02);
  generator.dispose();
  for (const { geometry, material } of parts) {
    geometry.dispose();
    (material as THREE.Material).dispose();
  }
  dome.dispose();
  return target;
}
