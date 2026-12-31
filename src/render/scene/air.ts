/**
 * Powietrze: cienie chmur sunące po torze, przymglenie dalekich miejsc i niebo widoczne z niskich ujęć.
 *
 * Wszystko dokładają wspólne fragmenty shaderów three.js, więc działa na każdym materiale i nie potrzebuje dodatkowego
 * rysowania sceny. Przymglenie to lekkie przybliżenie rozpraszania: cząsteczki powietrza zabierają najpierw błękit
 * i oddają kolor nieba (Rayleigh), a drobny pył świeci w stronę słońca (Mie). Ze zwykłej kamery wyścigu do auta jest
 * niecałe 150 m, więc powietrze niczego tam nie zmienia. Czas to zegar sceny, więc pauza zatrzymuje też chmury.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import type { Mood } from './mood.ts';

interface Four {
  x: number;
  y: number;
  z: number;
  w: number;
}
const four = (): Four => ({ x: 0, y: 0, z: 0, w: 0 });
/*
 * three.js kopiuje zwykłe wektory osobno dla każdego materiału, a gołe obiekty z polami x, y, z, w przekazuje dalej
 * takie, jakie są. Dzięki temu jedna zmiana tutaj działa od razu we wszystkich materiałach.
 */
const AIR = {
  /** xy: przesunięcie chmur, z: ile słońca zabierają, w: gęstość przymglenia na metr. */
  uAir: { value: four() },
  /** Kierunek do słońca i siła poświaty wokół niego. */
  uAirSun: { value: four() },
  /** Kolor powietrza. */
  uAirTint: { value: four() },
};

const CLOUDS = `
  uniform vec4 uAir,uAirSun,uAirTint;
  /* łagodne płaty chmur o rozmiarze kilkuset metrów */
  float cloudAt(vec2 p){
    vec2 q=p*.0044+uAir.xy;
    return sin(q.x+1.7*sin(q.y*.83+.4))+sin(q.y*1.21+1.3*sin(q.x*.71+2.1))+.55*sin(q.x*2.7-q.y*1.9)+.3*sin(q.y*5.3+q.x*4.1);
  }
  float sunThrough(vec2 p){ return uAir.z>0.?1.-uAir.z*smoothstep(.35,1.75,cloudAt(p)):1.; }`;
const PLACE = 'cameraPosition+(vec4(-vViewPosition,0.)*viewMatrix).xyz';

THREE.ShaderChunk.lights_pars_begin = `${CLOUDS}
  vec3 throughAir(vec3 c,vec3 at){
    vec3 way=at-cameraPosition; float far_=length(way); way/=far_;
    /* patrząc prosto w dół powietrza jest mało, a mapa toru ma zostać czysta */
    float deep=max(0.,far_-150.)*uAir.w*(1.-smoothstep(.3,.62,abs(way.y)));
    if(deep<=0.)return c;
    vec3 lost=exp(-deep*vec3(.72,.9,1.2));
    float glow=pow(max(dot(way,uAirSun.xyz),0.),6.)*uAirSun.w;
    return c*lost+uAirTint.xyz*(1.+glow)*(1.-lost);
  }
  ${THREE.ShaderChunk.lights_pars_begin}`;
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  `getDirectionalLightInfo( directionalLight, directLight );
		directLight.color *= sunThrough( ( ${PLACE} ).xz );`,
);
THREE.ShaderChunk.opaque_fragment = `${THREE.ShaderChunk.opaque_fragment}
  #ifdef STANDARD
    if(uAir.w>0.)gl_FragColor.rgb=throughAir(gl_FragColor.rgb,${PLACE});
  #endif`;
for (const kind of ['standard', 'physical'] as const) Object.assign(THREE.ShaderLib[kind].uniforms, AIR);

/** Ile słońca zabiera chmura w suchy dzień: tor ma ściemnieć, ale nie tak, by zmienić czytelność. */
const SHADE = 0.42;
/** Chmury suną w stronę wiatru (jednostki wzoru na sekundę): około 9 m/s. */
const DRIFT = [0.03, 0.025] as const;
/** Gęstość przymglenia na metr: czyste powietrze, noc i ulewa. */
const DENSE = { day: 0.00042, night: 0.0003, rain: 0.0011 };

export interface AirTheme {
  readonly fog: string;
  readonly sunDir: readonly [number, number, number];
  /** Góra nieba, horyzont i ziemia. */
  readonly sky: readonly [string, string, string];
  readonly sun: string;
}

export class Air {
  /** Niebo: jeden prostokąt za wszystkim, rysowany tylko wtedy, gdy horyzont jest w kadrze. */
  readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly far = new THREE.Vector3();
  private mood: Mood = { night: false, rain: false };
  /** Zmienna pogoda: ile z zachmurzenia i przymglenia ulewy widać teraz (0..1). */
  private wet = 0;

  constructor() {
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        uniforms: {
          ...AIR,
          uBack: { value: new THREE.Matrix4() },
          uTop: { value: new THREE.Color() },
          uLow: { value: new THREE.Color() },
          uSunC: { value: new THREE.Color() },
          uCover: { value: 0 },
          uStars: { value: 0 },
        },
        vertexShader: `varying vec2 vAt; void main(){ vAt=position.xy; gl_Position=vec4(position.xy,1.,1.); }`,
        fragmentShader: `varying vec2 vAt; uniform mat4 uBack; uniform vec3 uTop,uLow,uSunC; uniform float uCover;
          ${CLOUDS}
          float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
          float soft(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y); }
          void main(){
            vec4 p=uBack*vec4(vAt,1.,1.); vec3 way=normalize(p.xyz/p.w-cameraPosition);
            float up=max(way.y,0.),sun=max(dot(way,uAirSun.xyz),0.);
            vec3 c=mix(uLow,uTop,1.-exp(-up*4.2));
            c+=uSunC*(pow(sun,6.)*.16+pow(sun,220.)*1.6)*uAirSun.w;
            if(uCover>0.&&up>.01){
              vec2 q=way.xz/(up+.06)*1.4+uAir.xy*2.4; float m=soft(q)*.5+soft(q*2.1+7.)*.27+soft(q*4.3+3.)*.15+soft(q*8.7)*.08;
              float k=smoothstep(.62-.32*uCover,.92-.3*uCover,m)*smoothstep(.01,.16,up);
              c=mix(c,mix(uLow*.86,vec3(1.)*max(uLow.b,.05)*1.06,smoothstep(.5,.85,m)*.8)+uSunC*pow(sun,8.)*.1*uAirSun.w,k*.82);
            }
            gl_FragColor=vec4(c,1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.sky.visible = false;
  }

  /** Nowy tor albo inna pora dnia. */
  dress(mood: Mood, theme: AirTheme): void {
    this.mood = mood;
    this.wet = 0;
    const { night, rain } = mood;
    const u = this.sky.material.uniforms;
    (u['uTop']!.value as THREE.Color).set(theme.sky[0]);
    (u['uLow']!.value as THREE.Color).set(theme.sky[1]);
    (u['uSunC']!.value as THREE.Color).set(theme.sun);
    u['uCover']!.value = rain ? 1 : night ? 0.2 : 0.55;
    const tint = new THREE.Color(theme.sky[1]).lerp(new THREE.Color(theme.fog), 0.5);
    Object.assign(AIR.uAirTint.value, { x: tint.r, y: tint.g, z: tint.b });
    const [x, y, z] = theme.sunDir;
    const long = Math.hypot(x, y, z);
    // księżyc i lampy nie robią poświaty, a w ulewie słońce jest za chmurami
    Object.assign(AIR.uAirSun.value, { x: x / long, y: y / long, z: z / long, w: night || rain ? 0 : 1 });
  }

  /** Niebo między suchym (dry) a tym z ulewy (wet). */
  adapt(k: number, dry: AirTheme, wet: Pick<AirTheme, 'fog' | 'sky' | 'sun'>): void {
    this.wet = k;
    const { night } = this.mood;
    const u = this.sky.material.uniforms;
    const mix = (a: string, b: string): THREE.Color => new THREE.Color(a).lerp(new THREE.Color(b), k);
    (u['uTop']!.value as THREE.Color).copy(mix(dry.sky[0], wet.sky[0]));
    (u['uLow']!.value as THREE.Color).copy(mix(dry.sky[1], wet.sky[1]));
    (u['uSunC']!.value as THREE.Color).copy(mix(dry.sun, wet.sun));
    const cover = night ? 0.2 : 0.55;
    u['uCover']!.value = cover + (1 - cover) * k;
    const tint = mix(dry.sky[1], wet.sky[1]).lerp(mix(dry.fog, wet.fog), 0.5);
    Object.assign(AIR.uAirTint.value, { x: tint.r, y: tint.g, z: tint.b });
    AIR.uAirSun.value.w = night ? 0 : 1 - k;
  }

  /** time: zegar sceny (s). */
  update(time: number, camera: THREE.PerspectiveCamera): void {
    const { night, rain } = this.mood;
    const dry = night ? DENSE.night : DENSE.day;
    const { x, y, z, w } = {
      x: (time * DRIFT[0]) % 1000,
      y: (time * DRIFT[1]) % 1000,
      z: night || rain ? 0 : SHADE * (1 - this.wet) * FX.clouds.value,
      w: (rain ? DENSE.rain : dry + (DENSE.rain - dry) * this.wet) * FX.air.value,
    };
    Object.assign(AIR.uAir.value, { x, y, z, w });
    camera.updateMatrixWorld();
    // górny brzeg kadru nad horyzontem: dopiero wtedy widać niebo
    const highest = Math.max(...[-1, 1].map((side) => this.far.set(side, 1, 0.5).unproject(camera).y));
    this.sky.visible = FX.air.value > 0 && highest > camera.position.y - 0.02;
    if (!this.sky.visible) return;
    const back = this.sky.material.uniforms['uBack']!.value as THREE.Matrix4;
    back.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
  }

  dispose(): void {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
  }
}
