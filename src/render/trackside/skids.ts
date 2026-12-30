/**
 * Czarne ślady po kołach, które ślizgają się po asfalcie: zablokowane przy hamowaniu, buksujące i w trakcie obrotu.
 * Stała liczba odcinków w jednej siatce: najstarsze bledną, a potem ustępują nowym.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import type { V3 } from './kit.ts';

export const SEGMENTS = 1000;
/** Odcinek śladu powstaje co tyle metrów. */
const STEP = 0.9;
/** Ślad nabiera siły na tylu metrach, a tyle najstarszych odcinków stopniowo blednie. */
const GROWS = 5;
export const FADING = 120;

export type Slide = 'lock' | 'slip' | 'spin';
/** Szerokość śladu (m) i jego siła. */
const LOOK: Readonly<Record<Slide, readonly [number, number]>> = {
  lock: [0.27, 0.85],
  slip: [0.33, 0.45],
  spin: [0.36, 0.7],
};

interface Trail {
  at: V3;
  /** Ile metrów ma już ten ślad i numer jego ostatniego odcinka. */
  length: number;
  segment: number;
}

export class Skids {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly position = new Float32Array(SEGMENTS * 12);
  /** Na każdy róg: w poprzek śladu -1..1, metr wzdłuż, siła i czy ślad był także w obrazie bez dodatków. */
  private readonly look = new Float32Array(SEGMENTS * 16);
  /** Siła odcinka na początku i końcu, zanim zacznie blednąć. */
  private readonly full = new Float32Array(SEGMENTS * 2);
  private readonly last = new Map<string, Trail>();
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSkid', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) index.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
    g.setIndex(index);
    const m = new THREE.MeshBasicMaterial({
      color: '#070708',
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -20,
    });
    m.onBeforeCompile = (sh) => {
      sh.uniforms['uK'] = FX.wear;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aSkid; varying vec4 vS;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=aSkid;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec4 vS; uniform float uK;
          float grain(float x){ float i=floor(x),f=fract(x); vec2 h=fract(sin(vec2(i,i+1.)*12.9898)*43758.5453); return mix(h.x,h.y,f*f*(3.-2.*f)); }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          /* brzegi opony cisną mocniej niż środek, a guma schodzi nierówno wzdłuż śladu */
          float e=abs(vS.x),w=max(fwidth(e),.02),rim=.62+.38*smoothstep(.35,.8,e);
          float a=vS.z*rim*(1.-smoothstep(1.-w-.12,1.,e))*(.72+.28*grain(vS.y*1.7+floor(vS.x*3.+3.)*7.));
          diffuseColor.a=mix(.42*vS.w,a,uK);`,
        );
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  /** Koło w tym miejscu ślizga się po asfalcie; bez punktu ślad się kończy. */
  mark(wheel: string, at: V3 | null, slide: Slide = 'lock'): void {
    const trail = this.last.get(wheel);
    if (!at) {
      if (!trail) return;
      this.last.delete(wheel);
      // ślad nie urywa się równo, tylko słabnie na ostatnim odcinku
      if (trail.segment >= 0) {
        this.full[trail.segment * 2 + 1] = 0;
        this.shade(trail.segment);
        this.send();
      }
      return;
    }
    if (!trail) {
      this.last.set(wheel, { at, length: 0, segment: -1 });
      return;
    }
    const from = trail.at;
    const [dx, dz] = [at[0] - from[0], at[2] - from[2]];
    const l = Math.hypot(dx, dz);
    if (l < STEP) return;
    // skok: powrót do gry albo inny tor
    if (l > 12) {
      this.last.set(wheel, { at, length: 0, segment: -1 });
      return;
    }
    const [width, strength] = LOOK[slide];
    const [nx, nz] = [((-dz / l) * width) / 2, ((dx / l) * width) / 2];
    const n = this.next;
    // prettier-ignore
    this.position.set([
      from[0] - nx, from[1], from[2] - nz, from[0] + nx, from[1], from[2] + nz,
      at[0] + nx, at[1], at[2] + nz, at[0] - nx, at[1], at[2] - nz,
    ], n * 12);
    const [a, b] = [trail.length, trail.length + l];
    const old = slide === 'lock' ? 1 : 0;
    this.look.set([-1, a, 0, old, 1, a, 0, old, 1, b, 0, old, -1, b, 0, old], n * 16);
    this.full[n * 2] = strength * Math.min(1, a / GROWS);
    this.full[n * 2 + 1] = strength * Math.min(1, b / GROWS);
    this.next = (n + 1) % SEGMENTS;
    this.last.set(wheel, { at, length: b, segment: n });
    this.shade(n);
    for (let k = 0; k < FADING; k++) this.shade((this.next + k) % SEGMENTS, k / FADING);
    this.send();
  }

  private shade(segment: number, part = 1): void {
    const [a, b] = [this.full[segment * 2]! * part, this.full[segment * 2 + 1]! * part];
    for (const [corner, v] of [a, a, b, b].entries()) this.look[segment * 16 + corner * 4 + 2] = v;
  }
  private send(): void {
    this.mesh.geometry.attributes['position']!.needsUpdate = true;
    this.mesh.geometry.attributes['aSkid']!.needsUpdate = true;
  }

  clear(): void {
    this.position.fill(0);
    this.look.fill(0);
    this.full.fill(0);
    this.last.clear();
    this.next = 0;
    this.send();
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
