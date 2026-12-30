/**
 * Kibice na trybunach. Daleko zostaje malowana widownia, a tam, gdzie człowiek ma na ekranie kilkanaście pikseli,
 * zastępują ją postacie. Każda trybuna jest podzielona na kawałki, których karta poza kadrem nie rysuje, a wszystkie
 * ruchy liczy shader z kilku wspólnych liczb: procesor nie dotyka pojedynczych osób.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { MOOD } from '../scene/mood.ts';
import { REVEAL, REVEAL_GLSL } from '../scene/city/world.js';
import type { ScenePath } from '../scene/path.ts';
import { BLOCK, fansOf, type Fan, type FanBlock, audience, type Audience } from './fans.ts';
import { figure, handFlag, HEAD, PART, RISE, SEAT, SHOULDER, TONE } from './figure.ts';
import type { Cheer, Fight } from './pulse.ts';
import { emptySeats } from './empty.ts';
import { WIND, WIND_GLSL } from './wind.ts';

const CARS = 6;
const FIGHTS = 3;
const CHEERS = 4;
/** Od tylu pikseli na metr postać zastępuje malowaną sylwetkę, a od tylu jest dokładniejsza. */
const SHOWN = 7;
const CLOSE = 24;
/** Ile ostrego obrazu widowni przebija spod rozmycia ruchu, 0..1. */
const THROUGH = 0.6;

const vectors = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

export interface CrowdFrame {
  /** Zegar sceny (s). */
  readonly time: number;
  readonly length: number;
  /** x, z, metry od linii startu i waga auta, na które się patrzy. */
  readonly cars: ReadonlyArray<{ readonly x: number; readonly z: number; readonly s: number; readonly weight: number }>;
  readonly fights: readonly Fight[];
  readonly cheers: readonly Cheer[];
  readonly hush: number;
  readonly calm: boolean;
  /** Piksele na radian: z nich wynika, ile miejsca na ekranie zajmuje człowiek. */
  readonly pixels: number;
  /** Część zwykłej odległości, z której widać ruchomych kibiców; 0 zostawia samą malowaną widownię. */
  readonly part: number;
  readonly eye: THREE.Vector3;
}

const float = (v: number): string => (Number.isInteger(v) ? `${v}.` : String(v));

/** Ruch jednej osoby. Wynik: gP i gN w świecie oraz kolor. */
const MOVES = `
  attribute vec3 body; attribute vec4 iSeat; attribute vec4 iWho; attribute vec4 iShirt; attribute vec4 iLegs; attribute vec4 iHat; attribute vec4 iSkin;
  uniform float uLifeT,uLifeLen,uLifeReach,uLifeHush,uLifeCalm,uLifeRain;
  uniform vec4 uLifeCars[${CARS}]; uniform vec4 uLifeFights[${FIGHTS}]; uniform vec4 uLifeCheers[${CHEERS}];
  varying vec3 vTint; varying float vLit;
  ${WIND_GLSL}
  float along(float a,float b){ float d=a-b; return d-uLifeLen*floor(d/uLifeLen+.5); }
  vec2 turnBy(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x+s*p.y,c*p.y-s*p.x); }
  vec3 gP; vec3 gN;
  void person(){
    float seed=iWho.x, r1=fract(seed*7.31+.13), r2=fract(seed*31.7+.41), r3=fract(seed*97.3+.77), r4=fract(seed*211.9+.29);
    float far=distance(cameraPosition,iSeat.xyz), here=1.-smoothstep(.94,1.,far/(uLifeReach*(.8+.2*r3)));
    if(here<=0.){ gP=iSeat.xyz; gN=vec3(0.,1.,0.); vTint=vec3(0.); vLit=0.; return; }
    float T=uLifeT, lively=1.-uLifeCalm*.8, part=body.y;

    /* głowy wodzą za najbliższymi autami, ale tylko na swoim odcinku toru */
    vec2 look=vec2(cos(iSeat.w),sin(iSeat.w))*.12;
    for(int k=0;k<${CARS};k++){ vec4 c=uLifeCars[k]; float d=along(iWho.y,c.z)/(60.+30.*r1); look+=normalize(c.xy-iSeat.xz+.001)*c.w*exp(-d*d); }
    float turn=atan(look.y,look.x)-iSeat.w; turn-=6.28318*floor(turn/6.28318+.5); turn=clamp(turn,-1.35,1.35)*mix(1.,.75,r2);

    /* walka koło w koło: część widzów wstaje, gdy auta się zbliżają, i siada za nimi */
    float up=0., glee=0.;
    for(int k=0;k<${FIGHTS};k++){ vec4 f=uLifeFights[k]; float d=along(iWho.y,f.x)+(r1-.5)*46.; up=max(up,f.y*step(r4,.42)*smoothstep(-95.,-45.,-d)*smoothstep(-85.,-30.,d)); }
    /* owacja biegnie wzdłuż trybuny razem z autami, trochę przed nimi, bo manewr widać z daleka; każdy zaczyna w swojej chwili */
    for(int k=0;k<${CHEERS};k++){ vec4 c=uLifeCheers[k]; if(c.w<=0.)continue;
      float d=along(iWho.y,c.x), t=T-c.y-(d>0.?max(0.,d-75.)/max(c.z,18.):-d/110.)-.05-.6*r2;
      float near=d>0.?1.-smoothstep(330.,480.,d):1.-smoothstep(90.,170.,-d), last=2.1+2.6*r3;
      glee=max(glee,near*step(r1,c.w)*smoothstep(0.,.35,t)*(1.-smoothstep(last,last+.9,t))); }
    glee*=1.-uLifeHush; up*=1.-uLifeHush;
    float rain=uLifeRain; glee*=1.-.35*rain; up=max(up,smoothstep(.15,.6,glee)*step(r4,.8));
    up*=1.-.4*rain*step(.5,r1);

    float beat=T*(5.2+1.6*r3)+seed*40., swing=sin(beat), idle=sin(T*(.5+.4*r1)+seed*50.)*lively*(1.-.5*uLifeHush);
    /* wiwat: jedni machają obiema rękami, inni klaszczą, a inni podnoszą jedną pięść */
    float style=fract(r1*5.7+r4), raise=0., clap=0.; float hand=part==${float(PART.left)}?-1.:1.;
    if(part>=${float(PART.left)}){
      if(style<.45) raise=glee*(2.25+.3*sin(beat+hand*.8)*lively);
      else if(style<.8){ raise=glee*.85; clap=glee*(.5+.5*swing*lively); }
      else raise=glee*(hand>0.?2.3+.3*swing*lively:.35);
      raise+=up*(1.-glee)*.15;
      if(part==${float(PART.flag)}) raise=.35+.12*idle+glee*(1.35+.35*swing*lively);
      else if(hand>0.&&iLegs.w>.5) raise=max(raise,.35+.12*idle+glee*(1.35+.35*swing*lively));
    }

    vec3 p=position, n=normal;
    if(part>=${float(PART.left)}){
      vec2 a=vec2(p.y-${float(SHOULDER.y)},p.z);
      float reach=clamp(-a.x/.34,0.,1.); p.x-=hand*clap*reach*.1;
      /* podniesiona ręka się prostuje i odchodzi na bok od głowy */
      float open_=smoothstep(.9,2.,raise); a*=1.+.42*open_; if(part!=${float(PART.flag)}) p.x+=hand*reach*open_*(.13+.05*swing*lively);
      if(part==${float(PART.flag)}){
        float edge=(p.x-${(SHOULDER.x - 0.07).toFixed(2)})/.75;
        if(body.z<${float(TONE.pole)}){ float w=flutter(iSeat.xz,edge,seed*9.); p.z+=w*.16*edge; p.y-=edge*edge*(.22-.16*min(1.,uWind.z)); n.x-=w*.5; }
        n=normalize(n);
      }
      float c=cos(raise), s=sin(raise); p.yz=vec2(${float(SHOULDER.y)}+a.x*c+a.y*s, a.y*c-a.x*s); n.yz=vec2(n.y*c+n.z*s,n.z*c-n.y*s);
      p.x+=hand*sin(raise*.5)*.05;
    }
    if(part==${float(PART.head)}){
      if(body.z==${float(TONE.brim)}) p=mix(vec3(0.,${float(HEAD.y)},0.),p,iHat.w);
      float h=turn*.72; vec2 q=turnBy(vec2(p.x,p.z-${float(HEAD.z)}),-h); p.xz=q+vec2(0.,${float(HEAD.z)}); n.xz=turnBy(n.xz,-h);
    }
    if(part>=1.){ float twist=turn*.28+idle*.06; p.xz=turnBy(p.xz,-twist); n.xz=turnBy(n.xz,-twist);
      p.z+=p.y*(.05+.16*(r2-.5)+.1*rain-.06*glee); p.x+=p.y*idle*.05; }
    /* peleryna w ulewie: szersza u dołu, z kapturem */
    float coat=rain*step(r2,.84);
    if(part==1.) p.xz*=1.+coat*.3*(1.-smoothstep(.1,.5,p.y));
    if(part>=${float(PART.left)}&&part<${float(PART.flag)}) p.x*=1.+coat*.12;

    float stand=clamp(up-.1*glee*abs(swing)*lively,0.,1.);
    p.yz+=vec2(${float(RISE.y)},${float(RISE.z)})*stand*body.x;
    p=(p+vec3(0.,${float(SEAT)},0.))*iWho.z-vec3(0.,${float(SEAT)},0.);

    vec2 f=vec2(cos(iSeat.w),sin(iSeat.w));
    gP=iSeat.xyz+vec3(f.y*p.x+f.x*p.z,p.y,-f.x*p.x+f.y*p.z)*here; gN=vec3(f.y*n.x+f.x*n.z,n.y,-f.x*n.x+f.y*n.z);

    vec3 cape=r4<.4?vec3(.72,.76,.80):r4<.62?vec3(.10,.22,.42):r4<.82?vec3(.62,.34,.30):vec3(.24,.42,.40);
    vec3 shirt=mix(iShirt.rgb*iShirt.rgb,cape,coat), hat=mix(iHat.rgb*iHat.rgb,cape*.9,coat);
    vTint=body.z==${float(TONE.skin)}?iSkin.rgb*iSkin.rgb:body.z==${float(TONE.shirt)}?shirt:body.z==${float(TONE.legs)}?mix(iLegs.rgb*iLegs.rgb,cape*.8,coat*.7):body.z==${float(TONE.shoes)}?vec3(.03):body.z==${float(TONE.flagA)}?iShirt.rgb*iShirt.rgb:body.z==${float(TONE.flagB)}?iHat.rgb*iHat.rgb:body.z==${float(TONE.pole)}?vec3(.7):hat;
    /* nogi i siedzenie są w cieniu sąsiadów */
    vLit=mix(.52,1.,smoothstep(-.35,.45,position.y));
  }`;

/** Siedziska pod postaciami: pojawiają się i znikają razem z nimi, bo malowana widownia ma siedzenia na obrazie. */
const BENCH = `
  attribute vec2 bench; uniform float uLifeReach; varying float vBench;
  vec3 benchAt(vec3 p){ float d=distance(cameraPosition,p); float k=1.-smoothstep(.86,.98,d/uLifeReach); return p-vec3(0.,bench.x*(1.-k),0.); }`;

export class Crowd {
  readonly group = new THREE.Group();
  /** Ile osób jest na trybunach i ile kawałków widać w ostatniej klatce. */
  readonly people: number;
  readonly audience: readonly Audience[];
  private readonly blocks: Array<{
    readonly close: THREE.Mesh;
    readonly middle: THREE.Mesh;
    readonly flags: THREE.Mesh | null;
    readonly ball: THREE.Sphere;
  }> = [];
  private readonly shapes = [figure(true), figure(false), handFlag()] as const;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly bench: THREE.Mesh | null;
  private readonly cover: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  private readonly uniforms = {
    uLifeT: { value: 0 },
    uLifeLen: { value: 1 },
    uLifeReach: { value: 0.001 },
    uLifeHush: { value: 0 },
    uLifeCalm: { value: 0 },
    uLifeRain: MOOD.uSoak,
    uLifeCars: { value: vectors(CARS) },
    uLifeFights: { value: vectors(FIGHTS) },
    uLifeCheers: { value: vectors(CHEERS) },
    ...WIND,
  };

  constructor(path: ScenePath, night: boolean, fill: Readonly<Record<string, number>> = {}) {
    const stands = path.stands ?? [];
    // widownia z mapy jest pochyła, więc stopy stoją już niżej niż siedzisko
    const raise = SEAT - 0.17;
    const list = fansOf(path, stands, raise, fill);
    this.audience = audience(stands, list, fill);
    this.people = list.reduce((n, b) => n + b.fans.length, 0);
    this.material = this.dress(night);
    for (const block of list) this.seat(block);
    this.bench = this.benches(path, raise);
    if (this.bench) this.group.add(this.bench);
    this.cover = cover(path, raise);
    if (path.crowd) emptySeats(path.crowd.material as THREE.MeshStandardMaterial, this.uniforms.uLifeReach);
  }

  /**
   * Zasłona nad widownią dla rozmycia ruchu: przy pełnej prędkości spod smugi przebija ostry obraz ludzi, bo inaczej
   * z kamery wyścigu zostawałyby po nich same kreski. Null, gdy w pobliżu nie ma postaci.
   */
  get veil(): THREE.Mesh | null {
    return this.bench?.visible && this.group.visible ? this.cover : null;
  }

  private dress(night: boolean): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${MOVES}`)
        .replace('#include <beginnormal_vertex>', 'person(); vec3 objectNormal=gN;')
        .replace('#include <begin_vertex>', 'vec3 transformed=gP;');
      clearing(sh);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying float vLit;')
        .replace('#include <color_fragment>', `diffuseColor.rgb=vTint*vLit*${night ? '.8' : '1.'};`)
        .replace(
          '#include <emissivemap_fragment>',
          // nocą trybuny są oświetlone, więc sylwetki odcinają się od ciemnych siedzeń
          `totalEmissiveRadiance+=vTint*vLit*${night ? 'vec3(.17,.16,.15)' : 'vec3(0.)'};`,
        );
    };
    m.customProgramCacheKey = () => `kibice${night ? 1 : 0}`;
    return m;
  }

  private seat({ fans }: FanBlock): void {
    const box = new THREE.Box3();
    for (const { x, y, z } of fans) box.expandByPoint(new THREE.Vector3(x, y, z));
    const ball = box.getBoundingSphere(new THREE.Sphere());
    ball.radius += 1.8;
    const all = instances(fans);
    const mesh = (shape: THREE.BufferGeometry, people: ReturnType<typeof instances>, count: number): THREE.Mesh => {
      const g = new THREE.InstancedBufferGeometry();
      for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a);
      for (const [name, a] of Object.entries(people)) g.setAttribute(name, a);
      g.setIndex(shape.index);
      g.instanceCount = count;
      g.boundingSphere = ball;
      const m = new THREE.Mesh(g, this.material);
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    const waving = fans.filter((f) => f.flag);
    this.blocks.push({
      close: mesh(this.shapes[0], all, fans.length),
      middle: mesh(this.shapes[1], all, fans.length),
      flags: waving.length ? mesh(this.shapes[2], instances(waving, true), waving.length) : null,
      ball,
    });
  }

  /** Ławki pod postaciami i stopień za nimi. Malowana widownia ma swoje siedzenia, dlatego z daleka chowają się w stopniu. */
  private benches(path: ScenePath, raise: number): THREE.Mesh | null {
    const at: number[] = [];
    const drop: number[] = [];
    const index: number[] = [];
    for (const { rows, face } of path.stands ?? [])
      for (const { a, b } of rows) {
        const k = at.length / 3;
        const [fx, fz] = face;
        for (const [d, y] of [
          [0.2, -0.36],
          [0.2, -0.06],
          [-0.24, -0.06],
          [-0.26, 0.28],
        ] as const)
          for (const p of [a, b]) {
            at.push(p[0] + fx * d, p[1] + raise + y, p[2] + fz * d);
            drop.push(raise + 0.35, y > 0 ? 1 : d > 0 && y < -0.1 ? 0.45 : 0.8);
          }
        for (let r = 0; r < 3; r++)
          index.push(k + r * 2, k + r * 2 + 1, k + r * 2 + 3, k + r * 2, k + r * 2 + 3, k + r * 2 + 2);
      }
    if (!index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('bench', new THREE.Float32BufferAttribute(drop, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: '#646b76', roughness: 0.75, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms['uLifeReach'] = this.uniforms.uLifeReach;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${BENCH}`)
        .replace('#include <begin_vertex>', 'vec3 transformed=benchAt(position); vBench=bench.y;');
      clearing(sh);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vBench;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb*=vBench;');
    };
    m.customProgramCacheKey = () => 'lawki';
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    return mesh;
  }

  update(frame: CrowdFrame): void {
    const on = FX.crowd.value * frame.part;
    const u = this.uniforms;
    // z tak daleka człowiek ma już tylko kilka pikseli i wystarcza malowana widownia
    const reach = (frame.pixels / SHOWN) * on;
    u.uLifeReach.value = Math.max(0.001, reach);
    this.group.visible = on > 0;
    if (!on) return;
    u.uLifeT.value = frame.time % 3600;
    u.uLifeLen.value = frame.length;
    u.uLifeHush.value = frame.hush;
    u.uLifeCalm.value = frame.calm ? 1 : 0;
    u.uLifeCars.value.forEach((v, i) => {
      const c = frame.cars[i];
      if (c) v.set(c.x, c.z, c.s, c.weight);
      else v.set(0, 0, 0, 0);
    });
    u.uLifeFights.value.forEach((v, i) => {
      const f = frame.fights[i];
      v.set(f?.s ?? 0, f?.weight ?? 0, 0, 0);
    });
    u.uLifeCheers.value.forEach((v, i) => {
      const c = frame.cheers[i];
      v.set(c?.s ?? 0, (c?.at ?? 0) % 3600, c?.speed ?? 0, c?.power ?? 0);
    });
    let near = false;
    for (const { close, middle, flags, ball } of this.blocks) {
      const away = frame.eye.distanceTo(ball.center) - ball.radius;
      const shown = away < reach;
      const detailed = shown && away + ball.radius * 0.5 < frame.pixels / CLOSE;
      close.visible = detailed;
      middle.visible = shown && !detailed;
      if (flags) flags.visible = shown;
      near ||= shown;
    }
    if (this.bench) this.bench.visible = near;
  }

  dispose(): void {
    for (const { close, middle, flags } of this.blocks) for (const m of [close, middle, flags]) m?.geometry.dispose();
    for (const s of this.shapes) s.dispose();
    this.material.dispose();
    this.cover?.geometry.dispose();
    this.cover?.material.dispose();
    if (this.bench) {
      this.bench.geometry.dispose();
      (this.bench.material as THREE.Material).dispose();
    }
  }
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
/** W mieście trybuna zasłaniająca jezdnię przed kamerą znika, więc razem z nią muszą zniknąć ludzie i ławki. */
function clearing(sh: Shader): void {
  Object.assign(sh.uniforms, REVEAL);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvW=transformed;');
  sh.fragmentShader = sh.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>\nvarying vec3 vW; uniform vec4 uCar,uOB; uniform sampler2D uWay;\n${REVEAL_GLSL}`,
    )
    .replace('#include <color_fragment>', 'reveal();\n#include <color_fragment>');
}

/** Pionowe pasy na wysokości ludzi w każdym rzędzie; z kamery wyścigu zakrywają całą widownię bez przerw. */
function cover(path: ScenePath, raise: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null {
  const at: number[] = [];
  const index: number[] = [];
  for (const { rows } of path.stands ?? [])
    for (const { a, b } of rows) {
      const k = at.length / 3;
      for (const y of [-0.35, 0.95]) for (const p of [a, b]) at.push(p[0], p[1] + raise + y, p[2]);
      index.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  if (!index.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(index);
  const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, fog: false });
  m.color.setScalar(THROUGH);
  return new THREE.Mesh(g, m);
}

/** Barwy strojów powtarzają się u tysięcy osób, więc każda liczy się raz. */
const bytes = new Map<string, readonly number[]>();
function bytesOf(colour: string): readonly number[] {
  let found = bytes.get(colour);
  if (!found) {
    // kolory liczą się w świetle liniowym, a zapisane jako pierwiastek nie tracą odcieni w cieniach
    const { r, g, b } = new THREE.Color(colour);
    bytes.set(colour, (found = [r, g, b].map((v) => Math.round(Math.sqrt(v) * 255))));
  }
  return found;
}

/** Dane osób dla karty: miejsce i kierunek, cechy oraz cztery barwy po cztery bajty. */
function instances(fans: readonly Fan[], flags = false): Record<string, THREE.InstancedBufferAttribute> {
  const n = fans.length;
  const [seat, who] = [new Float32Array(n * 4), new Float32Array(n * 4)];
  const paint = {
    iShirt: new Uint8Array(n * 4),
    iLegs: new Uint8Array(n * 4),
    iHat: new Uint8Array(n * 4),
    iSkin: new Uint8Array(n * 4),
  };
  const put = (to: Uint8Array, i: number, colour: string, extra: number): void => {
    to.set(bytesOf(colour), i * 4);
    to[i * 4 + 3] = extra * 255;
  };
  fans.forEach((f, i) => {
    seat.set([f.x, f.y, f.z, f.yaw], i * 4);
    who.set([f.seed, f.s, f.size, 0], i * 4);
    put(paint.iShirt, i, flags ? f.flag![0] : f.shirt, 0);
    put(paint.iLegs, i, f.legs, f.flag ? 1 : 0);
    put(paint.iHat, i, flags ? f.flag![1] : f.hat, f.cap ? 1 : 0);
    put(paint.iSkin, i, f.skin, 0);
  });
  return {
    iSeat: new THREE.InstancedBufferAttribute(seat, 4),
    iWho: new THREE.InstancedBufferAttribute(who, 4),
    ...Object.fromEntries(Object.entries(paint).map(([k, v]) => [k, new THREE.InstancedBufferAttribute(v, 4, true)])),
  };
}

export { BLOCK };
