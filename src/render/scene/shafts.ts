/**
 * Smugi światła pod najbliższymi reflektorami: noc bez nich wygląda, jakby powietrze było puste, a ulewa jeszcze bardziej
 * je pokazuje. To kilka stożków w jednym rysowaniu. Miejsca biorą z tej samej tablicy świateł co odbicia w asfalcie
 * (MOOD.uGlow), więc pojawiają się i gasną razem z nimi. Smuga, która z kamery wypadłaby na jezdni przy bolidzie, gaśnie
 * tak samo jak poświata lampy.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { HALO, REVEAL } from './city/world.js';
import { FLOODS, MOOD, type Mood } from './mood.ts';

const SIDES = 14;
/** Długość smugi i jej promień przy lampie i na dole (m). */
const LONG = 19;
const WIDE = [0.7, 7.5] as const;
/** Smugę ma tylko reflektor na maszcie, czyli lampa o co najmniej takim zasięgu (m). Lampy w garażach wiszą nisko i świecą na kilka metrów. */
const MAST = 10;

export class Shafts {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const at: number[] = [];
    const index: number[] = [];
    for (let lamp = 0; lamp < FLOODS; lamp++)
      for (let i = 0; i <= SIDES; i++) {
        const base = at.length / 3;
        const turn = (i / SIDES) * Math.PI * 2;
        at.push(turn, 0, lamp, turn, 1, lamp);
        if (i < SIDES) index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      }
    const geometry = new THREE.BufferGeometry();
    // x: kąt, y: droga od lampy w dół (0..1), z: numer lampy
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { ...REVEAL, uGlow: MOOD.uGlow, uGlowC: MOOD.uGlowC, uLevel: { value: 0 } },
        vertexShader: `uniform vec4 uGlow[${MOOD.uGlow.value.length}],uGlowC[${MOOD.uGlow.value.length}]; varying vec3 vN,vW,vC; varying float vT;
          ${HALO}
          void main(){
            int i=int(position.z+.5); float t=position.y; vec4 lamp=uGlow[i];
            vec3 out_=vec3(cos(position.x),0.,sin(position.x));
            vW=lamp.xyz+out_*mix(${WIDE[0].toFixed(2)},${WIDE[1].toFixed(2)},t)-vec3(0.,t*${LONG.toFixed(1)},0.);
            vN=normalize(out_+vec3(0.,${((WIDE[1] - WIDE[0]) / LONG).toFixed(3)},0.)); vT=t; vC=uGlowC[i].rgb;
            vHalo=lamp.w*step(${MAST.toFixed(1)},uGlowC[i].w)*(1.-max(over(lamp.xyz),over(lamp.xyz-vec3(0.,${(LONG / 2).toFixed(1)},0.))));
            gl_Position=vHalo>0.?projectionMatrix*viewMatrix*vec4(vW,1.):vec4(2.,2.,2.,1.);
          }`,
        fragmentShader: `uniform float uLevel; varying vec3 vN,vW,vC; varying float vT,vHalo;
          void main(){
            float edge=abs(dot(normalize(vN),normalize(cameraPosition-vW)));
            float a=uLevel*vHalo*edge*edge*pow(1.-vT,1.6)*smoothstep(0.,.06,vT);
            gl_FragColor=vec4(vC*a,1.);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
  }

  update({ night, rain }: Mood): void {
    this.mesh.visible = night && FX.shafts.value > 0;
    this.mesh.material.uniforms['uLevel']!.value = FX.shafts.value * (rain ? 0.075 : 0.04);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
