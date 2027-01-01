/**
 * Światła migające na własnych modelach, na przykład niebieskie sygnały wozu strażackiego. Świecą tylko nocą: to dodany
 * blask, bez nowych źródeł światła, więc liczba lamp w scenie się nie zmienia. Czas jest wspólny z wiatrem, dlatego
 * pauza zatrzymuje także miganie.
 */
import * as THREE from 'three';
import { WIND } from '../render/life/wind.ts';
import type { ModelSignal } from './pack.ts';

/** Ile trwa jeden błysk jako część cyklu i jak szybko światło narasta oraz gaśnie. */
const LIT = 0.42;
const RISE = 0.06;
const FALL = 0.09;
/** Plama światła na ziemi: promień (m) i siła. */
const POOL = { radius: 7, level: 0.22 };

const PULSE = `
  float pulse(vec2 cycle){ float t=fract(uWind.w/cycle.x+cycle.y); return smoothstep(0.,${RISE},t)*(1.-smoothstep(${LIT},${LIT + FALL},t)); }`;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** `matrix` ustawia model w scenie, `ground` podaje wysokość ziemi pod światłem. */
export function signals(
  list: readonly ModelSignal[],
  matrix: THREE.Matrix4,
  ground: (x: number, z: number) => number,
): THREE.Mesh {
  const at: number[] = [];
  const corner: number[] = [];
  const colour: number[] = [];
  const cycle: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const p = new THREE.Vector3();
  const scale = new THREE.Vector3().setFromMatrixScale(matrix).x;
  const quad = (flat: number, size: number, level: number, s: ModelSignal): void => {
    const n = at.length / 3;
    for (const [u, v] of CORNERS) {
      at.push(p.x, p.y, p.z);
      corner.push(u * size, v * size, flat);
      colour.push(c.r * level, c.g * level, c.b * level);
      cycle.push(s.okres, s.faza);
    }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  for (const s of list) {
    c.set(s.barwa);
    p.set(...s.gdzie).applyMatrix4(matrix);
    quad(0, s.rozmiar * scale * 3.2, 2.4, s);
    p.y = ground(p.x, p.z) + 0.07;
    quad(1, POOL.radius, POOL.level, s);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 3));
  geometry.setAttribute('colour', new THREE.Float32BufferAttribute(colour, 3));
  geometry.setAttribute('cycle', new THREE.Float32BufferAttribute(cycle, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: WIND,
      vertexShader: `
        attribute vec3 corner; attribute vec3 colour; attribute vec2 cycle;
        uniform vec4 uWind; varying vec2 vAt; varying vec3 vColour;
        ${PULSE}
        void main(){
          vAt=sign(corner.xy); vColour=colour*pulse(cycle);
          vec4 p=modelViewMatrix*vec4(position+(corner.z>.5?vec3(corner.x,0.,-corner.y):vec3(0.)),1.);
          // rozbłysk zawsze patrzy w kamerę i jest odrobinę przed karoserią
          if(corner.z<.5){ p.xy+=corner.xy; p.xyz+=normalize(-p.xyz)*.35; }
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: `
        varying vec2 vAt; varying vec3 vColour;
        void main(){
          float r=length(vAt);
          float glow=pow(max(0.,1.-r),2.6)*.5+pow(max(0.,1.-r*3.),1.5);
          gl_FragColor=vec4(vColour*glow,1.);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -9,
      polygonOffsetUnits: -40,
    }),
  );
  mesh.name = 'sygnaly';
  mesh.renderOrder = 12;
  // rozbłysk wychodzi poza punkty siatki
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += POOL.radius;
  return mesh;
}
