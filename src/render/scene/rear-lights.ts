/**
 * Czerwone tylne światła bolidów. Podczas ulewy mrugają cały czas, w dzień i w nocy, a poświata rysuje się już po mgle
 * wodnej, więc auto z przodu widać także przez wodę. Na sucho pokazują samo hamowanie.
 */
import * as THREE from 'three';

/** Mrugnięcia na sekundę: wyraźne, a jednocześnie poniżej częstotliwości męczącej oczy. */
const BLINKS = 2.5;
const MOST = 24;

/** Jasność 0..1 w chwili time (s). Przy hamowaniu światło mruga dalej, ale między błyskami nie gaśnie. */
export function rearLight(rain: boolean, braking: boolean, time: number, phase: number, calm = false): number {
  if (!rain) return braking ? 1 : 0;
  const t = (((time * (calm ? 1 : BLINKS) + phase) % 1) + 1) % 1;
  // krótkie narastanie i gaśnięcie wygląda jak lampa, a nie jak znikający piksel
  const on = calm
    ? 0.5 - 0.5 * Math.cos(t * 2 * Math.PI)
    : t < 0.5
      ? Math.min(1, t * 16)
      : Math.max(0, 1 - (t - 0.5) * 9);
  return Math.max(on, braking ? 0.45 : 0);
}

export class RearLights {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new Float32Array(MOST * 4);
  private readonly back = new Float32Array(MOST * 3);
  private count = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOST * 3), 3));
    g.setAttribute('lamp', new THREE.BufferAttribute(this.place, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('back', new THREE.BufferAttribute(this.back, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uPixels: { value: 1 }, uLeast: { value: 8 }, uScale: { value: 1 } },
        vertexShader: `attribute vec4 lamp; attribute vec3 back; varying float vA; uniform float uPixels,uLeast,uScale;
          void main(){
            vec4 v=viewMatrix*vec4(lamp.xyz,1.);
            vec3 eye=normalize(cameraPosition-lamp.xyz);
            float seen=smoothstep(-.35,.5,dot(back,eye));
            v.xyz+=normalize(-v.xyz)*1.6*uScale;
            gl_Position=projectionMatrix*v;
            vA=lamp.w*seen;
            gl_PointSize=vA>.01?clamp(2.3*uScale*uPixels/-v.z,uLeast,260.):0.;
          }`,
        fragmentShader: `varying float vA;
          void main(){ float r=length(gl_PointCoord-.5)*2.; if(r>1.)discard;
            float halo=pow(1.-r,2.4),core=1.-smoothstep(.06,.2,r);
            gl_FragColor=vec4(vec3(1.,.06,.03)*halo*.75+vec3(1.,.35,.25)*core*.8,1.)*vA; }`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 14;
  }

  begin(): void {
    this.count = 0;
  }
  /** (bx, bz): kierunek, w który świeci lampa, czyli do tyłu auta. */
  add(x: number, y: number, z: number, bx: number, bz: number, level: number): void {
    if (this.count >= MOST || level <= 0.01) return;
    this.place.set([x, y, z, level], this.count * 4);
    this.back.set([bx, 0.25, bz], this.count * 3);
    this.count++;
  }
  /** height: wysokość obrazu w pikselach; z daleka błysk nie maleje poniżej kilku pikseli. */
  end(pixelsPerMetre: number, height: number, scale: number): void {
    const { geometry, material } = this.points;
    this.points.visible = this.count > 0;
    if (!this.count) return;
    geometry.setDrawRange(0, this.count);
    geometry.attributes['lamp']!.needsUpdate = geometry.attributes['back']!.needsUpdate = true;
    material.uniforms['uPixels']!.value = pixelsPerMetre;
    material.uniforms['uLeast']!.value = height * 0.012;
    material.uniforms['uScale']!.value = scale;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
