/** Czarne ślady po zablokowanych kołach. Stała liczba odcinków w jednej siatce: najstarsze ustępują nowym. */
import * as THREE from 'three';
import type { V3 } from './kit.ts';

const SEGMENTS = 700;
const WIDTH = 0.27;
/** Odcinek śladu powstaje co tyle metrów. */
const STEP = 0.9;

export class Skids {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly position = new Float32Array(SEGMENTS * 12);
  private readonly last = new Map<string, V3>();
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        color: '#070708',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -20,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  /** Koło w tym miejscu ślizga się po asfalcie; bez punktu ślad się kończy. */
  mark(wheel: string, at: V3 | null): void {
    const from = this.last.get(wheel);
    if (!at) {
      if (from) this.last.delete(wheel);
      return;
    }
    if (!from) {
      this.last.set(wheel, at);
      return;
    }
    const [dx, dz] = [at[0] - from[0], at[2] - from[2]];
    const l = Math.hypot(dx, dz);
    if (l < STEP) return;
    this.last.set(wheel, at);
    // skok: powrót do gry albo inny tor
    if (l > 12) return;
    const [nx, nz] = [((-dz / l) * WIDTH) / 2, ((dx / l) * WIDTH) / 2];
    // prettier-ignore
    this.position.set([
      from[0] - nx, from[1], from[2] - nz, from[0] + nx, from[1], from[2] + nz,
      at[0] + nx, at[1], at[2] + nz, at[0] - nx, at[1], at[2] - nz,
    ], this.next * 12);
    this.next = (this.next + 1) % SEGMENTS;
    this.mesh.geometry.attributes['position']!.needsUpdate = true;
  }

  clear(): void {
    this.position.fill(0);
    this.last.clear();
    this.mesh.geometry.attributes['position']!.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
