import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactShadow, mixShadows, setContactLight, setSun } from '../src/render/scene/contact.ts';
import { KEPT_SHARP, OVER_BLUR } from '../src/render/scene/motion-blur.ts';
import { Spray } from '../src/render/scene/spray.ts';

const wheels = [1, 2, 3, 4].map(() => ({ x: 0, z: 0, half: 0.2 }));
const make = (): { old: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; fresh: ContactShadow } => ({
  old: new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()),
  fresh: new ContactShadow(new THREE.Texture(), 0.36, wheels),
});
const on = (o: THREE.Object3D, layer: number): boolean => o.layers.isEnabled(layer);

// mgła maluje swoje kłęby na płótnie, którego w testach nie ma
vi.mock('../src/render/scene/puff.ts', () => ({ puff: () => new THREE.Texture() }));

describe('cień pod autem', () => {
  afterEach(() => setContactLight({ night: false, rain: false }));

  it('w ulewie leży pod mgłą wodną, a nie na niej', () => {
    const { old, fresh } = make();
    for (const night of [false, true]) {
      setContactLight({ night, rain: true });
      mixShadows(old, 0.5, fresh);
      // ten sam przebieg co mgła i wcześniejsza kolej
      const { mesh } = new Spray();
      expect([on(fresh.mesh, 0), on(fresh.mesh, OVER_BLUR), on(fresh.mesh, KEPT_SHARP)]).toEqual([true, false, false]);
      expect(on(mesh, 0)).toBe(true);
      expect(fresh.mesh.renderOrder).toBeLessThan(mesh.renderOrder);
    }
  });

  it('na sucho jedzie ostry razem z autem, także po zmianie pogody', () => {
    const { old, fresh } = make();
    setContactLight({ night: false, rain: true });
    mixShadows(old, 0.5, fresh);
    setContactLight({ night: false, rain: false });
    mixShadows(old, 0.5, fresh);
    expect([on(fresh.mesh, 0), on(fresh.mesh, OVER_BLUR)]).toEqual([false, true]);
  });

  it('w ulewie cień słońca nie przyciemnia asfaltu drugi raz', () => {
    const { fresh } = make();
    const sun = new THREE.DirectionalLight();
    sun.shadow.map = new THREE.WebGLRenderTarget(4, 4);
    setContactLight({ night: false, rain: true });
    setSun(sun, 0.5, 1);
    expect(fresh.mesh.material.uniforms['uCast']!.value).toBe(0);
    setContactLight({ night: false, rain: false });
    setSun(sun, 0.5, 1);
    expect(fresh.mesh.material.uniforms['uCast']!.value).toBe(0.5);
  });
});
