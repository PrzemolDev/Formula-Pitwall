/**
 * Woda spod kół: niski wachlarz przy oponach, drobna mgła za autem i mocniejszy rozbryzg z kałuży. Wyrzucona woda zostaje
 * w świecie i opada, więc za autem widać łuk jego drogi. Stała pula cząstek i jedno polecenie rysowania: procesor
 * zapisuje cząstkę raz, w chwili wyrzucenia, a jej lot liczy karta graficzna.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { MOOD, RED_GLSL } from './mood.ts';
import { puff } from './puff.ts';

const MOST = 4000;
/** Zapas profilu Wysokiego: od niego liczy się gęstość mgły w pozostałych profilach. */
const USUAL = 2600;
/** Krople odrywające się od bieżnika mają własny, mały zapas, żeby nie skracały życia mgle. */
const DROPS = 700;
const ALL = MOST + DROPS;
const FIELDS = 4;
/** 0 mgła, 1 wachlarz, 2 rozbryzg, 3 błoto z pobocza, 4 krople z bieżnika. */
type Kind = 0 | 1 | 2 | 3 | 4;

/** Auto wyrzucające wodę w tej klatce. */
export interface Wet {
  readonly at: Readonly<Record<'x' | 'y' | 'z', number>>;
  /** Kierunek jazdy. */
  readonly tx: number;
  readonly tz: number;
  readonly speed: number;
  readonly scale: number;
  /** Ile wody jest pod kołami (0..1) i czy auto jedzie poboczem. */
  readonly water: number;
  readonly off: boolean;
  /** Głębokość kałuży pod lewymi i prawymi kołami. */
  readonly puddle: readonly [left: number, right: number];
  /** Ile innych aut jest tuż obok: im więcej, tym rzadsza mgła, żeby było widać walkę. */
  readonly crowd: number;
  /** Ile aut naraz wyrzuca wodę: dzielą się jedną pulą cząstek. */
  readonly emitters: number;
}

export class Spray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new Float32Array(ALL * FIELDS);
  private readonly motion = new Float32Array(ALL * FIELDS);
  private readonly shape = new Float32Array(ALL * FIELDS);
  private readonly buffers: THREE.InstancedBufferAttribute[];
  private next = 0;
  private fresh = 0;
  /** To samo dla kropel: ich miejsca leżą za zwykłymi cząstkami. */
  private nextDrop = 0;
  private freshDrops = 0;
  private drops = 0;
  private limit = 0;
  private now = 0;
  private quietAt = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const own = (name: string, data: Float32Array): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(data, FIELDS).setUsage(
        THREE.DynamicDrawUsage,
      ) as THREE.InstancedBufferAttribute;
      g.setAttribute(name, a);
      return a;
    };
    this.buffers = [own('place', this.place), own('motion', this.motion), own('shape', this.shape)];
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uGlow: MOOD.uGlow,
        uGlowC: MOOD.uGlowC,
        uMap: { value: puff() },
        uNow: { value: 0 },
        uTone: { value: new THREE.Color() },
        uFade: { value: 1 },
        uBillow: FX.billow,
      },
      vertexShader: `attribute vec4 place,motion,shape; varying vec2 vUv; varying float vA,vThin; varying vec3 vC;
        uniform float uNow,uFade,uBillow; uniform vec3 uTone; uniform vec4 uGlow[10],uGlowC[10];${RED_GLSL}
        void main(){
          float kind=floor(shape.w),t=uNow-place.w,age=t/motion.w;
          if(age<0.||age>=1.||shape.z<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          bool mist=kind<.5;
          float drag=mist?1.5:1.1,glide=(1.-exp(-drag*t))/drag;
          vec3 p=place.xyz+motion.xyz*vec3(glide,mist?glide:t,glide);
          p.y=max(place.y-.1,p.y-(mist?.3:4.9)*t*t);
          float size=mix(shape.x,shape.y,sqrt(age)),turn=fract(shape.w)*6.2832;
          vec4 v=viewMatrix*vec4(p,1.);
          // woda ciągnie się wzdłuż drogi auta
          vec2 way=(viewMatrix*vec4(motion.x,0.,motion.z,0.)).xy; way=length(way)>.1?normalize(way):vec2(1.,0.);
          bool drop=kind>3.5; float longer=mist?1.35:drop?4.5:1.7;
          vec2 q=position.xy*size*vec2(longer,1.);
          v.xy+=way*q.x+vec2(-way.y,way.x)*q.y;
          gl_Position=projectionMatrix*v;
          // płaski kłąb nie może chować się pod jezdnią, więc jego głębia jest przesunięta ku kamerze
          vec4 nearer=projectionMatrix*vec4(v.xy,v.z+size*.6+.3,1.);
          gl_Position.z=nearer.z/nearer.w*gl_Position.w;
          vec2 c=vec2(cos(turn),sin(turn)),k=mist?vec2(position.x*c.x-position.y*c.y,position.x*c.y+position.y*c.x)*.7:position.xy;
          vUv=vec2((k.x*.5+.5)*.5+(mist?0.:.5),k.y*.5+.5);
          float gone=1.-age; vA=shape.z*uFade*(mist?smoothstep(0.,.07,age)*pow(gone,1.3):gone);
          // każdy kłąb jest trochę inny i z wiekiem się rwie, więc smuga nie wygląda jak gładka rura
          float other=fract(fract(shape.w)*57.31),torn=mist?uBillow:0.;
          vA*=mix(1.,.55+1.5*other*other,torn); vThin=torn*(.10+.42*age);
          vC=kind>2.5&&!drop?uTone*vec3(.62,.52,.40):uTone*(mist?mix(1.,.80+.34*fract(other*13.7),torn):drop?1.3:1.12);
          for(int i=0;i<10;i++){
            if(uGlow[i].w<=0.)continue;
            vec3 d=uGlow[i].xyz-p; float q2=dot(d.xz,d.xz);
            vC+=i<6?uGlowC[i].rgb*(uGlow[i].w*.5/(1.+q2/210.)):RED*(uGlow[i].w*facing(i,-d.xz/max(sqrt(q2),.01))*1.1/(.8+q2*.45));
          }
        }`,
      fragmentShader: `uniform sampler2D uMap; varying vec2 vUv; varying float vA,vThin; varying vec3 vC;
        void main(){ float a=max(0.,texture2D(uMap,vUv).a-vThin)/(1.-vThin)*vA; if(a<.003)discard; gl_FragColor=vec4(vC,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 12;
  }

  /** Najwięcej cząstek naraz; 0 wyłącza wodę. */
  setup(limit: number, night: boolean): void {
    this.limit = Math.min(MOST, limit);
    this.drops = Math.min(DROPS, Math.round((DROPS * this.limit) / USUAL));
    this.mesh.geometry.instanceCount = this.limit + this.drops;
    (this.mesh.material.uniforms['uTone']!.value as THREE.Color).set(night ? '#2a3345' : '#c3ccd2');
    this.clear();
  }

  private put(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    from: number,
    to: number,
    alpha: number,
    kind: Kind,
  ): void {
    const drop = kind === 4;
    const i = (drop ? this.limit + this.nextDrop : this.next) * FIELDS;
    if (drop) {
      this.nextDrop = (this.nextDrop + 1) % this.drops;
      this.freshDrops++;
    } else {
      this.next = (this.next + 1) % this.limit;
      this.fresh++;
    }
    this.place.set([x, y, z, this.now], i);
    this.motion.set([vx, vy, vz, life], i);
    this.shape.set([from, to, alpha, kind + Math.random() * 0.99], i);
    this.quietAt = Math.max(this.quietAt, this.now + life);
  }

  /** Woda wyrzucona przez jedno auto przez dt sekund. Stojące auto nie wyrzuca nic; near: auto widać z bliska. */
  emit({ at, tx, tz, speed, scale, water, off, puddle, crowd, emitters }: Wet, dt: number, near: boolean): void {
    if (!this.limit || speed < 2.5 || water < 0.03) return;
    const fast = Math.min(1, speed / 82);
    // telefon rysuje mniej cząstek, więc każda jest trochę większa i gęstsza
    const share = (this.limit / USUAL) * Math.min(1, 6 / emitters);
    const thin = 1 / (1 + 0.32 * crowd);
    const times = (perSecond: number): number => Math.floor(perSecond * dt + Math.random());
    const spot = (ahead: number, side: number): readonly [number, number] => [
      at.x + (tx * ahead - tz * side) * scale,
      at.z + (tz * ahead + tx * side) * scale,
    ];
    const throwAt = (
      ahead: number,
      side: number,
      up: number,
      along: number,
      out: number,
      rise: number,
      life: number,
      from: number,
      to: number,
      alpha: number,
      kind: Kind,
    ): void => {
      const back = Math.random() * dt * speed;
      const [x, z] = spot(ahead - back / scale, side);
      this.put(
        x,
        at.y + up * scale,
        z,
        tx * along - tz * out,
        rise,
        tz * along + tx * out,
        life,
        from * scale,
        to * scale,
        alpha,
        kind,
      );
    };
    const spread = (v: number): number => (Math.random() - 0.5) * 2 * v;
    // mgła: dłuższa, wyższa i gęstsza wraz z prędkością
    const billow = FX.billow.value;
    for (let k = times(speed * 2.3 * share * water); k > 0; k--) {
      // większość wody wyrzucają tylne koła, a resztę podnosi podłoga
      const wheel = Math.random() < 0.72 * billow ? (Math.random() < 0.5 ? -0.82 : 0.82) : 0;
      throwAt(
        -2.1 - Math.random() * 0.8,
        wheel ? wheel + spread(0.2) : spread(0.75),
        0.35 + Math.random() * 0.4,
        speed * (0.24 + Math.random() * 0.26),
        wheel * (0.5 + Math.random()) + spread(1.2 + speed * 0.02),
        0.5 + speed * 0.034 * Math.random(),
        (0.45 + fast * 1.9) * (0.7 + Math.random() * 0.5),
        0.45 + fast * 0.35,
        0.8 + fast * (2.5 + 0.5 * billow),
        ((0.09 + 0.3 * fast) * thin * water) / Math.sqrt(share),
        off ? 3 : 0,
      );
    }
    // wachlarz przy każdym kole
    for (let k = times(speed * 1.5 * share * water); k > 0; k--) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const rear = Math.random() < 0.7;
      throwAt(
        rear ? -1.85 : 1.5,
        side * 0.8,
        0.12,
        speed * (0.35 + Math.random() * 0.3),
        side * (0.6 + Math.random() * 2.4),
        1 + speed * 0.03 * Math.random(),
        0.22 + Math.random() * 0.22,
        0.14,
        0.42 + fast * 0.3,
        (0.16 + 0.2 * fast) * (0.6 + 0.4 * thin) * water,
        off ? 3 : 1,
      );
    }
    // krople, które bieżnik odrywa od asfaltu tuż za każdym kołem: krótkie i szybkie, więc widać, skąd bierze się mgła
    if (near && !off)
      for (let k = times(Math.min(speed, 45) * 2.6 * share * water * FX.bits.value); k > 0; k--) {
        const side = Math.random() < 0.5 ? -1 : 1;
        throwAt(
          Math.random() < 0.6 ? -2.2 : 1.1,
          side * (0.62 + Math.random() * 0.34),
          0.05 + Math.random() * 0.3,
          speed * (0.45 + Math.random() * 0.4),
          side * (0.2 + Math.random() * 1.7),
          1.2 + Math.random() * (1.2 + speed * 0.03),
          0.16 + Math.random() * 0.16,
          0.05,
          0.11,
          0.5 * (0.6 + 0.4 * thin) * water,
          4,
        );
      }
    // kałuża: krótki i mocny rozbryzg na bok
    puddle.forEach((deep, i) => {
      if (deep <= 0 || speed < 8) return;
      const side = i ? 1 : -1;
      for (let k = times(150 * deep * Math.sqrt(share)); k > 0; k--)
        throwAt(
          -1.6 + Math.random() * 3.2,
          side * 0.9,
          0.1,
          speed * (0.3 + Math.random() * 0.25),
          side * (3 + Math.random() * (3 + speed * 0.07)),
          1.6 + Math.random() * (1.5 + speed * 0.03),
          0.4 + Math.random() * 0.3,
          0.25,
          0.75 + fast * 0.5,
          0.42 * (0.7 + 0.3 * thin),
          2,
        );
    });
  }

  /** dt: czas wyścigu; dist: odległość kamery. Z daleka mgła jest cieńsza, żeby było widać pozycje aut, a kamera
   * przy ziemi (through) patrzy przez całą jej długość. */
  update(dt: number, dist: number, through: boolean): void {
    this.now += dt;
    this.mesh.visible = this.limit > 0 && this.now < this.quietAt;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u['uNow']!.value = this.now;
    u['uFade']!.value = through ? 0.42 : 1 - 0.6 * Math.min(1, Math.max(0, (dist - 90) / 420));
    if (!this.fresh && !this.freshDrops) return;
    // wysyłane są tylko nowe cząstki
    for (const b of this.buffers) {
      b.clearUpdateRanges();
      for (const [first, size, next, fresh] of [
        [0, this.limit, this.next, this.fresh],
        [this.limit, this.drops, this.nextDrop, this.freshDrops],
      ] as const) {
        if (!fresh) continue;
        const from = (next - fresh + size * 2) % size;
        if (fresh >= size) b.addUpdateRange(first * FIELDS, size * FIELDS);
        else if (from + fresh <= size) b.addUpdateRange((first + from) * FIELDS, fresh * FIELDS);
        else {
          b.addUpdateRange((first + from) * FIELDS, (size - from) * FIELDS);
          b.addUpdateRange(first * FIELDS, next * FIELDS);
        }
      }
      b.needsUpdate = true;
    }
    this.fresh = this.freshDrops = 0;
  }

  clear(): void {
    this.shape.fill(0);
    this.next = this.nextDrop = 0;
    this.quietAt = 0;
    this.fresh = MOST;
    this.freshDrops = DROPS;
    this.mesh.visible = false;
  }

  dispose(): void {
    (this.mesh.material.uniforms['uMap']!.value as THREE.Texture).dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
