/**
 * Iskry przy kontakcie aut, bariery i podłogi z asfaltem. Stała pula i jedno polecenie rysowania: procesor zapisuje iskrę
 * raz, w chwili powstania, a jej lot i odbicie od jezdni liczy karta graficzna.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';

export const SPARKS = 200;
const LIFE = 0.55;

type Vec3 = Readonly<Record<'x' | 'y' | 'z', number>>;

export class Sparks {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new Float32Array(SPARKS * 4);
  private readonly motion = new Float32Array(SPARKS * 4);
  private readonly buffers: THREE.InstancedBufferAttribute[];
  private next = 0;
  private now = 0;
  private quietAt = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    // x: brzeg smugi, y: 0 ogon, 1 głowa
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const own = (name: string, data: Float32Array): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a as THREE.InstancedBufferAttribute;
    };
    this.buffers = [own('place', this.place), own('motion', this.motion)];
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uNow: { value: 0 }, uScale: { value: 1 }, uScreen: { value: new THREE.Vector2(1, 1) }, uK: FX.bits },
      vertexShader: `attribute vec4 place,motion; varying float vAge; varying vec2 vUv; uniform float uNow,uScale,uK; uniform vec2 uScreen;
        // lot, a po nim odbicia od jezdni: za każdym razem niższe
        vec3 at(float t){
          vec3 p=place.xyz; float v=motion.y,h=.3,y,drag=.02+uK*1.1;
          p.xz+=motion.xz*(1.-exp(-drag*t))/drag;
          float land=(v+sqrt(v*v+19.6*h))/9.8;
          if(t<land)y=h+v*t-4.9*t*t;
          else{ t-=land; v=.4*(9.8*land-v); land=v/4.9; if(t>land){ t-=land; v*=.4; land=v/4.9; } y=t<land?v*t-4.9*t*t:0.; }
          p.y+=y; return p;
        }
        void main(){
          // iskry spod podłogi (o 10 więcej) są nowe, więc przy suwaku na zerze ich nie ma
          float t=uNow-place.w,low=step(5.,motion.w); vAge=motion.w-10.*low+t/${LIFE.toFixed(2)};
          if(t<0.||vAge>=1.||motion.w<0.||(low>.5&&uK<=0.)){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec4 head=viewMatrix*vec4(at(t),1.),tail=viewMatrix*vec4(at(max(0.,t-.026)),1.);
          // okrągła iskra albo smuga: tyle drogi, ile przelatuje, gdy oko ją widzi
          float size=max(2.,.34*(1.-.6*vAge)*uScale/-head.z),thin=max(1.5,.05*(1.-.5*vAge)*uScale/-head.z);
          vec4 a=projectionMatrix*tail,b=projectionMatrix*head;
          vec2 way=(b.xy/b.w-a.xy/a.w)*uScreen; float l=length(way); way=l>.01?way/l:vec2(0.,1.);
          vec4 c=position.y>.5?b:a; vec2 across=vec2(-way.y,way.x);
          vec2 streak=across*position.x*thin+way*(position.y*2.-1.)*thin;
          vec2 dot_=(vec2(position.x,position.y*2.-1.))*size;
          if(uK<.5){ c=b; c.xy+=dot_/uScreen*c.w; }else c.xy+=streak/uScreen*c.w;
          gl_Position=c; vUv=vec2(position.x,position.y);
        }`,
      fragmentShader: `varying float vAge; varying vec2 vUv; uniform float uK;
        void main(){
          vec3 hot=mix(vec3(1.,.9,.6),vec3(1.,.35,.06),vAge); float a;
          if(uK<.5)a=smoothstep(1.,.1,length(vec2(vUv.x,vUv.y*2.-1.)))*(1.-vAge)*1.6;
          else a=(1.-vUv.x*vUv.x)*smoothstep(0.,.7,vUv.y)*smoothstep(1.,.93,vUv.y)*(1.-vAge*vAge)*2.4*uK;
          gl_FragColor=vec4(hot*a,a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 13;
    this.clear();
  }

  /** Snop iskier w punkcie kontaktu; lecą z autem i trochę na boki. low: spod podłogi, więc płasko i do tyłu. */
  burst({ x, y, z }: Vec3, vx: number, vz: number, count: number, low = false): void {
    for (let n = 0; n < Math.min(count, SPARKS); n++) {
      const i = this.next;
      this.next = (i + 1) % SPARKS;
      const angle = Math.random() * 2 * Math.PI;
      const out = low ? 0.5 + Math.random() * 3 : 2 + Math.random() * 7;
      const drag = low ? 0.35 + Math.random() * 0.4 : 0.55 + Math.random() * 0.35;
      this.place.set([x + (Math.random() - 0.5) * 0.5, y + 0.05, z + (Math.random() - 0.5) * 0.5, this.now], i * 4);
      this.motion.set(
        [
          vx * drag + Math.cos(angle) * out,
          low ? 0.3 + Math.random() * 2.2 : 1.5 + Math.random() * 3.5,
          vz * drag + Math.sin(angle) * out,
          Math.random() * 0.3 + (low ? 10 : 0),
        ],
        i * 4,
      );
    }
    for (const b of this.buffers) b.needsUpdate = true;
    this.quietAt = this.now + LIFE;
  }

  update(dt: number, pixelsPerMetre: number, width: number, height: number): void {
    this.now += dt;
    this.mesh.visible = this.now < this.quietAt;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u['uNow']!.value = this.now;
    u['uScale']!.value = pixelsPerMetre;
    (u['uScreen']!.value as THREE.Vector2).set(width, height);
  }

  clear(): void {
    for (let i = 0; i < SPARKS; i++) this.motion[i * 4 + 3] = -1;
    for (const b of this.buffers) b.needsUpdate = true;
    this.now = this.quietAt = 0;
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
