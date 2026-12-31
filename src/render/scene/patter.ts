/**
 * Krople deszczu rozbijające się o asfalt: krótkie rozbryzgi w coraz to innych miejscach wokół tego, na co patrzy
 * kamera. Każde miejsce wynika tylko z czasu i numeru kropli, więc procesor nic nie liczy, a wszystko rysuje się jednym
 * poleceniem. Bez ulewy i z daleka nie rysuje się wcale.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { FLOODS, MOOD } from './mood.ts';
import { puff } from './puff.ts';

const MOST = 2200;
/** Dalej niż tyle metrów od kamery rozbryzg jest mniejszy niż punkt obrazu. */
const VISIBLE = 95;
const ROOFS = 12;

export interface PatterPlace {
  /** Punkt na jezdni, na który patrzy kamera, i nachylenie jezdni wzdłuż osi x i z. */
  readonly at: Readonly<Record<'x' | 'y' | 'z', number>>;
  readonly slope: readonly [x: number, z: number];
  /** Kierunek jezdni w tym punkcie, jego odległość od osi, krzywizna i połowa szerokości mokrego asfaltu. */
  readonly road: readonly [tx: number, tz: number, lateral: number, curvature: number];
  readonly half: number;
  /** Odległość kamery (m) i wielkość obrazu w pikselach karty. */
  readonly dist: number;
  readonly screen: readonly [width: number, height: number];
}

export class Patter {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly roofs = Array.from({ length: ROOFS }, () => new THREE.Vector3());
  private count = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(MOST * 4).map(() => Math.random());
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...{ uGlow: MOOD.uGlow, uGlowC: MOOD.uGlowC, uK: FX.bits },
        uMap: { value: puff() },
        uAt: { value: new THREE.Vector3() },
        uSlope: { value: new THREE.Vector2() },
        uRoad: { value: new THREE.Vector4(1, 0, 0, 0) },
        uHalf: { value: 6 },
        uWide: { value: 40 },
        uTime: { value: 0 },
        uTone: { value: new THREE.Color() },
        uScreen: { value: new THREE.Vector2(1, 1) },
        uRoof: { value: this.roofs },
      },
      vertexShader: `attribute vec4 seed; varying vec2 vUv; varying float vA; varying float vAge; varying vec3 vC;
        uniform vec4 uRoad; uniform float uHalf; uniform vec3 uAt,uTone,uRoof[${ROOFS}]; uniform vec4 uGlow[10],uGlowC[10]; uniform vec2 uSlope,uScreen; uniform float uWide,uTime,uK;
        float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          gl_Position=vec4(2.,2.,2.,1.);
          float beat=uTime*(1.6+.9*seed.w)+seed.z*7.,n=mod(floor(beat),977.),age=fract(beat)/.42;
          if(age>=1.)return;
          // miejsce jest stałe w świecie: przy ruchu kamery krople nie jadą z nią
          vec2 p=fract(seed.xy+vec2(rnd(seed.xy+n*.131),rnd(seed.yx+n*.373)))*uWide;
          p=mod(p-uAt.xz,uWide)-uWide*.5+uAt.xz;
          for(int i=0;i<${ROOFS};i++){ vec2 d=p-uRoof[i].xy; if(uRoof[i].z>0.&&dot(d,d)<uRoof[i].z*uRoof[i].z)return; }
          // tylko na jezdni: w trawie krople giną
          vec2 o=p-uAt.xz; float along=dot(o,uRoad.xy),side=uRoad.z+dot(o,vec2(-uRoad.y,uRoad.x))-uRoad.w*.5*along*along;
          if(abs(side)>uHalf)return;
          vec3 w=vec3(p.x,uAt.y+dot(p-uAt.xz,uSlope)+.03,p.y);
          vec4 v=viewMatrix*vec4(w,1.); float px=uScreen.y*projectionMatrix[1][1]*.5/max(.1,-v.z);
          // z bliska rozbryzg ma prawdziwą wielkość, z daleka jest większy, żeby w ogóle było go widać
          float wide=(.035+.07*seed.w)*(.35+.95*sqrt(age))*mix(.35,1.,smoothstep(8.,45.,-v.z)),turn=seed.x*6.2832+n;
          // z daleka rozbryzg nie znika w pikselach, tylko blednie
          float grow=max(1.,1.3/(wide*px)); vA=uK*(.95-.4*seed.w)/(grow*grow)*smoothstep(.5,3.,-v.z);
          // krople lecą w górę i na boki, a potem opadają
          v.xy+=vec2(position.x*1.25,(position.y*2.-1.)*.8+.9)*wide*grow;
          v.y+=.16*seed.w*sin(age*3.1416);
          gl_Position=projectionMatrix*v; vAge=age;
          vec2 q=vec2(position.x,position.y*2.-1.)*.42; q=vec2(q.x*cos(turn)-q.y*sin(turn),q.x*sin(turn)+q.y*cos(turn));
          vUv=vec2(.75+q.x*.5,.5+q.y);
          vC=uTone;
          for(int i=0;i<${FLOODS};i++){ vec3 d=uGlow[i].xyz-w; vC+=uGlowC[i].rgb*uGlow[i].w*.55/(1.+dot(d.xz,d.xz)/160.); }
        }`,
      fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying float vA; varying float vAge; varying vec3 vC;
        void main(){
          float a=texture2D(uMap,vUv).a*(1.-vAge)*vA; if(a<.004)discard;
          gl_FragColor=vec4(vC,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 11;
  }

  /** Ile z przygotowanych kropel teraz pada (0..1). */
  part = 1;

  /** Najwięcej kropel naraz; 0 to sucha pogoda. */
  setup(count: number, night: boolean): void {
    this.count = Math.min(MOST, count);
    if (!this.count) this.mesh.visible = false;
    (this.mesh.material.uniforms['uTone']!.value as THREE.Color).set(night ? '#5c6880' : '#dfe7ec');
  }

  update(
    { at, slope, road, half, dist, screen }: PatterPlace,
    time: number,
    roofs: ReadonlyArray<readonly number[]>,
  ): void {
    const drops = Math.round(this.count * this.part);
    this.mesh.visible = drops > 0 && FX.bits.value > 0 && dist < VISIBLE;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    // im dalej kamera, tym większe pole i mniej kropel, bo i tak zlewają się w całość
    this.mesh.geometry.instanceCount = Math.round(drops * Math.min(1, 1.6 - dist / 75));
    (u['uAt']!.value as THREE.Vector3).set(at.x, at.y, at.z);
    (u['uSlope']!.value as THREE.Vector2).set(...slope);
    (u['uRoad']!.value as THREE.Vector4).set(...road);
    u['uHalf']!.value = half;
    (u['uScreen']!.value as THREE.Vector2).set(...screen);
    u['uWide']!.value = Math.min(64, 16 + dist * 0.9);
    u['uTime']!.value = time;
    this.roofs.forEach((r, i) => r.set(roofs[i]?.[0] ?? 0, roofs[i]?.[1] ?? 0, roofs[i]?.[2] ?? 0));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
