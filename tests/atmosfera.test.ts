import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO, FX } from '../src/render/effects.ts';
import { Air } from '../src/render/scene/air.ts';
import { lowShot } from '../src/render/scene/mirror.ts';
import { DAY, FLOODS } from '../src/render/scene/mood.ts';
import { Shafts } from '../src/render/scene/shafts.ts';
import { Eye, toneOf } from '../src/render/scene/tone.ts';

const NIGHT = { night: true, rain: false };
const STORM = { night: true, rain: true };
const THEME = {
  fog: '#c3d3dc',
  sunDir: [-0.5, 0.7, 0.4],
  sky: ['#7fb2e8', '#dfeaf2', '#8f9a72'],
  sun: '#fff0d2',
} as const;
/** Kamera nad torem: down to kąt patrzenia w dół w stopniach. */
const camera = (down: number): THREE.PerspectiveCamera => {
  const cam = new THREE.PerspectiveCamera(30, 16 / 9, 1, 900);
  cam.position.set(0, 60, 0);
  const a = (down * Math.PI) / 180;
  cam.lookAt(100 * Math.cos(a), 60 - 100 * Math.sin(a), 0);
  cam.updateMatrixWorld();
  return cam;
};
const air = (): { x: number; y: number; z: number; w: number } => THREE.ShaderLib.standard.uniforms['uAir']!.value;

describe('chmury i powietrze', () => {
  afterEach(() => {
    FX.clouds.value = FX.air.value = 1;
  });

  it('cienie chmur są tylko w suchy dzień, a suwaki wyłączają cienie i przymglenie do zera', () => {
    const a = new Air();
    a.dress(DAY, THEME);
    a.update(10, camera(55));
    expect(air().z).toBeGreaterThan(0.2);
    expect(air().w).toBeGreaterThan(0);
    FX.clouds.value = FX.air.value = 0;
    a.update(10, camera(55));
    expect([air().z, air().w]).toEqual([0, 0]);
    FX.clouds.value = FX.air.value = 1;
    for (const mood of [NIGHT, STORM, { night: false, rain: true }]) {
      a.dress(mood, THEME);
      a.update(10, camera(55));
      expect(air().z).toBe(0);
    }
    a.dispose();
  });

  it('chmury stoją w miejscu, gdy stoi zegar sceny, i nie zależą od liczby klatek', () => {
    const a = new Air();
    a.dress(DAY, THEME);
    a.update(20, camera(55));
    const at = { ...air() };
    a.update(20, camera(55));
    expect(air()).toEqual(at);
    for (let t = 20; t < 21; t += 1 / 144) a.update(t, camera(55));
    a.update(20, camera(55));
    expect(air()).toEqual(at);
    a.dispose();
  });

  it('niebo rysuje się tylko wtedy, gdy horyzont jest w kadrze', () => {
    const a = new Air();
    a.dress(DAY, THEME);
    a.update(0, camera(55));
    expect(a.sky.visible).toBe(false);
    a.update(0, camera(5));
    expect(a.sky.visible).toBe(true);
    a.dispose();
  });
});

describe('oko w tunelu', () => {
  it('rozjaśnia obraz po wjeździe, a po wyjeździe wraca łagodnie i dokładnie do zwykłej jasności', () => {
    const eye = new Eye();
    expect(eye.update(0, DAY, 1 / 60, false, 1)).toBe(1);
    let open = 1;
    for (let i = 0; i < 120; i++) open = eye.update(1, DAY, 1 / 60, false, 1);
    expect(open).toBeGreaterThan(1.1);
    // ekspozycja musi zmieścić się poniżej 4, bo wyżej zapisany jest nastrój i siła
    expect(toneOf(0.95 * open, DAY, 1) % 4).toBeCloseTo(0.95 * open, 5);
    const first = eye.update(0, DAY, 1 / 60, false, 1);
    expect(open - first).toBeLessThan(0.01);
    expect(eye.update(0, DAY, 1 / 60, true, 1)).toBe(1);
  });

  it('nocą i przy wyłączonym suwaku nic nie robi', () => {
    const eye = new Eye();
    expect(eye.update(1, NIGHT, 1, true, 1)).toBe(1);
    expect(eye.update(1, DAY, 1, true, 0)).toBe(1);
  });
});

describe('efekty niskich ujęć', () => {
  it('zwykła kamera wyścigu patrzy z góry, więc drgania powietrza i odbicia w niej nie działają', () => {
    expect(lowShot(camera(55))).toBe(0);
    expect(lowShot(camera(5))).toBe(1);
    expect(lowShot(camera(28))).toBeGreaterThan(0);
  });

  it('smugi pod lampami są tylko nocą i mieszczą się w jednym rysowaniu', () => {
    const s = new Shafts();
    s.update(DAY);
    expect(s.mesh.visible).toBe(false);
    s.update(NIGHT);
    expect(s.mesh.visible).toBe(true);
    const lamps = new Set<number>();
    const at = s.mesh.geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) lamps.add(at.getZ(i));
    expect([...lamps]).toEqual(Array.from({ length: FLOODS }, (_, i) => i));
    // lampy w garażach świecą na 7 m i smugi nie mają, bo stożek wchodziłby w mechaników
    expect(s.mesh.material.vertexShader).toContain('step(10.0,uGlowC[i].w)');
    s.dispose();
  });

  it('kod shadera nie ma liczb zapisanych z dwiema kropkami, bo taki program po cichu nic nie rysuje', () => {
    const s = new Shafts();
    const { vertexShader, fragmentShader } = s.mesh.material;
    for (const code of [vertexShader, fragmentShader]) expect(code).not.toMatch(/\d\.\d+\./);
    s.dispose();
  });

  it('pokazowy wschód i zachód słońca są wyłączone, bo symulacja zna tylko dzień i noc', () => {
    expect(DEMO.light).toBe('');
  });
});
