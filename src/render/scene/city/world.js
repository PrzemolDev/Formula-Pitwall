/* Świat 3D: teren, nawierzchnia, zabudowa, przyroda, światło.
   Przeniesione z prezentacji 25 torów. Kształty i położenia pochodzą z danych o prawdziwych miejscach, wygląd jest własny. */
import * as T from 'three';
import { along, pitLane } from '../../../sim/pit/lane.ts';
import { PIT } from '../../../sim/pit/params.ts';
import { DYNAMIC } from '../../../sim/params.ts';
import { getTrack } from '../../../sim/track.ts';
import { canvasTex, clamp, Geo, lerp, mod, noiseTexture, rng, smooth } from './core.js';
import { DEMO, FX } from '../../effects.ts';
import { tiles } from '../tiles.ts';
import { crownGeometry, LEAF, LEAF_GLSL, leafShadow, prepareLeaves } from '../foliage.ts';
import { mastGap, MOOD, MOOD_GLSL, shadowOf, soaked } from '../mood.ts';
import { rowsOnSlope, standId, uniqueIds } from '../seats.ts';
import { bakeSurfaces, SURFACE, SURFACE_GLSL, TARMAC_TILE, TURF_TILE } from '../surface.ts';
import { WEAR, WEAR_GLSL, worn } from '../wear.ts';
import { KERB_GLSL, Kerbs } from '../kerbs.ts';
import { KERB_AFTER, KERB_BEFORE, KERB_WIDTH, kerbKind } from '../../../sim/kerbs.ts';
import { sway } from '../../life/wind.ts';
import { makeEnv, trackSky } from '../env.ts';
import { openVerge } from '../verge.ts';
import { BUILD } from './facade.js';
import { BUILD_STREET } from './facade-street.js';
import { landmarks } from './land.js';
import { INTERLAGOS_META } from './interlagos.js';
import { MONACO_META } from './monaco.js';
import { MONZA_META } from './monza.js';
import { drawOval, footbridges, lanePath, openBarriers, openPit, ovalShape, paddock, underpass } from './open.js';
import { dec, makePath, ringOf } from './path.js';
import { pitPath } from './pit.js';
import { POZNAN_META } from './poznan.js';
import { area, flatRoof, hipped, hipRoof, measuredRoof, ridgeRoof, RIM } from './roofs.js';
import { SPA_META } from './spa.js';
import { SPIELBERG_META } from './spielberg.js';

const noShutters = (seed) => (Math.floor(seed * 5.1) + ((seed * 5.1) % 1) * 0.44) / 5.1;

/* dane otoczenia są duże, więc każdy tor wczytuje swoje dopiero wtedy, gdy ktoś go wybierze */
const TRACKS = {
  monza: { load: async () => (await import('./monza.data.js')).MONZA, meta: MONZA_META },
  monaco: { load: async () => (await import('./monaco.data.js')).MONACO, meta: MONACO_META },
  interlagos: { load: async () => (await import('./interlagos.data.js')).INTERLAGOS, meta: INTERLAGOS_META },
  poznan: { load: async () => (await import('./poznan.data.js')).POZNAN, meta: POZNAN_META },
  spa: { load: async () => (await import('./spa.data.js')).SPA, meta: SPA_META },
  spielberg: { load: async () => (await import('./spielberg.data.js')).SPIELBERG, meta: SPIELBERG_META },
};
export const hasSurroundings = (id) => id in TRACKS;
/* Tor spoza gry: funkcja, która zwraca dane otoczenia, i ustawienia wyglądu. Woła to tylko generator torów. */
export const addGround = (id, load, meta) => {
  TRACKS[id] = { load, meta };
  delete pictures[id];
};
/* kolory garaży: fikcyjne zespoły z gry */
const TEAMS = [
  '#e5402a',
  '#f5d327',
  '#a9d8ee',
  '#0f9a8f',
  '#6d49c9',
  '#1e5a3a',
  '#f08fb0',
  '#1d1e22',
  '#cf9450',
  '#f0f3f5',
  '#1f49c9',
].map((c1) => ({ c1 }));

const pictures = {};
/* Odczytuje obrazy podłoża toru: bliskie, dalekie i maskę wody, zieleni i świateł. */
export const loadGround = (id) =>
  (pictures[id] ??= (async () => {
    const data = (TRACKS[id].data = await TRACKS[id].load());
    return Promise.all(
      ['gi', 'go', 'ma'].map(async (k) => {
        // tor z generatora rysuje swoje podłoże sam, więc ma gotowe płótno, a nie zapisany obraz
        if (typeof data[k] !== 'string') return data[k];
        const im = new Image();
        im.src = data[k];
        await im.decode();
        return im;
      }),
    );
  })().catch((e) => {
    delete pictures[id];
    throw e;
  }));

/* pokazowe światło tylko dla narzędzi graficznych: niskie słońce o wschodzie i o zachodzie */
const DEMOS = {
  wschod: {
    sun: '#ffcf9c',
    sunI: 2.9,
    dir: [-0.82, 0.3, 0.42],
    hemi: ['#c3d2f2', '#7a7a62', 1.05],
    fog: '#d9ccc6',
    sky: ['#6d94d2', '#f5d6b6', '#857f6c'],
  },
  zachod: {
    sun: '#ffa463',
    sunI: 2.9,
    dir: [0.8, 0.26, -0.42],
    hemi: ['#c6c0d2', '#7a6d5c', 1.12],
    fog: '#d3aa95',
    sky: ['#4a5fa6', '#f7a873', '#6f5f58'],
  },
};
const THEMES = {
  day: {
    sun: '#fff0d2',
    sunI: 3.3,
    dir: [-0.52, 0.72, 0.46],
    hemi: ['#cfe3ff', '#7d8a5a', 1.25],
    fog: '#c3d3dc',
    exp: 0.95,
    sky: ['#7fb2e8', '#dfeaf2', '#8f9a72'],
    envI: 0.55,
    asph: '#66666a',
    gravel: '#cdb88f',
    paved: '#7a7a7d',
    night: 0,
  },
};
/* ulewa w dzień, sucha noc i ulewa w nocy: to samo miasto, inne światło */
THEMES.rain = {
  ...THEMES.day,
  sun: '#dfe8ee',
  sunI: 0.9,
  dir: [-0.3, 0.9, 0.3],
  hemi: ['#b9c6d0', '#525a4c', 1.75],
  fog: '#87959b',
  exp: 0.95,
  sky: ['#76868f', '#b4bfc5', '#4c554c'],
  envI: 0.72,
  asph: '#606368',
  gravel: '#a39884',
  paved: '#686b70',
};
THEMES.night = {
  ...THEMES.day,
  sun: '#dfe8ff',
  sunI: 1.25,
  dir: [-0.35, 0.85, 0.4],
  hemi: ['#7f8aac', '#453f38', 1.0],
  fog: '#0b1020',
  exp: 1.15,
  sky: ['#050814', '#141b36', '#1b1a1c'],
  envI: 0.62,
  asph: '#66676f',
  gravel: '#bfa27a',
  paved: '#6d6b6c',
  night: 1,
};
THEMES.nightrain = {
  ...THEMES.night,
  sunI: 0.95,
  hemi: ['#76829f', '#3c3a37', 0.95],
  fog: '#0d1322',
  sky: ['#070b16', '#161d33', '#18191c'],
  asph: '#606269',
};

/* ---------- wspólne fragmenty shaderów ---------- */
/* tak samo szeroka wytarta linia jak w wyścigu (water-state.ts) */
const WET_LINE = `${DYNAMIC.near.toFixed(2)},${DYNAMIC.far.toFixed(2)}`;
const DIPS = 8;
const U = {
  uN: { value: null },
  uCan: { value: null },
  uGI: { value: null },
  uGO: { value: null },
  uMA: { value: null },
  uWay: { value: null },
  uIB: { value: new T.Vector4() },
  uOB: { value: new T.Vector4() },
  uNight: { value: 0 },
  uLen: { value: 1 },
  uOff: { value: 0 },
  uTime: { value: 0 },
  uPool: { value: 0 },
  /** Odstęp masztów (m): okrążenie to pełna ich liczba, więc plamy światła schodzą się na linii mety. */
  uMast: { value: 52 },
  uStreet: { value: 0 },
  /** Tor stały: pobocze przechodzi w łąkę bez bandy, więc mokra trawa jaśnieje stopniowo, a nie na krawędzi siatki. */
  uOpen: { value: 0 },
  /** Początek i koniec tunelu (m); równe zera: tor bez tunelu. */
  uTun: { value: new T.Vector2() },
  /** Wycięcia w ziemi nad zjazdami dróg pod tor: punkt i kierunek, a w uDipL szerokość i długość. */
  uDip: { value: Array.from({ length: DIPS }, () => new T.Vector4()) },
  uDipL: { value: Array.from({ length: DIPS }, () => new T.Vector2()) },
  cWater: { value: new T.Color() },
  cAsph: { value: new T.Color() },
  cGravel: { value: new T.Color() },
  cPaved: { value: new T.Color() },
  cStripe: { value: new T.Color() },
  cGrass: { value: new T.Color() },
  cFog: { value: new T.Color() },
  ...MOOD,
  uCar: { value: new T.Vector4(0, 0, 0, 0) },
  /** Miejsce pracy dźwigu (x, y, z) i promień, w którym drzewa się rozstępują; 0 wyłącza. */
  uAid: { value: new T.Vector4(0, 0, 0, 0) },
  uFoot: FX.walls,
  ...WEAR,
  ...SURFACE,
};
/** Znikanie tego, co zasłania jezdnię; korzystają z niego też kibice na trybunach (src/render/life). Potrzebuje vW. */
export const REVEAL_GLSL = `
    /* Odsłanianie jezdni: znika tylko to, co zasłaniałoby kamerze pas toru w pobliżu bolidu, a reszta budynku zostaje.
       uCar.w > 0: promień wokół bolidu; uCar.w < 0: oglądanie bolidu z bliska, znika wszystko między nim a kamerą. */
    float bayer(){vec2 q=floor(gl_FragCoord.xy);return fract(52.9829189*fract(.06711056*q.x+.00583715*q.y));}
    float gHide=0.;
    /* maska: czerwony to jezdnia z bandami, zielony to miejsca znaków; signs=0: znaki się nie liczą */
    void reveal(float signs){
      if(uCar.w==0.)return; vec3 a=cameraPosition,v=vW-a; float k;
      if(uCar.w<0.){ vec3 d=uCar.xyz-a; float L=length(d); d/=L; float t=dot(v,d); if(t>L-1.5)return; k=smoothstep(-uCar.w,-uCar.w*.8,length(v-d*t)); }
      else{
        vec2 o=vW.xz-uCar.xz; 
        /* niskie rzeczy daleko od auta zostają, ale drzewo znika całe: z samego dołu korony robiła się czarna plama */
        #ifdef LEAFY
          float low=1.;
        #else
          float low=1.7+.1*length(o);
        #endif
        if(v.y>-.02*length(v.xz)||vW.y-uCar.y<low)return;
        vec2 g=a.xz+v.xz*((uCar.y-a.y)/v.y);
        vec2 way=texture2D(uWay,(g-uOB.xy)/uOB.zw).rg;
        k=smoothstep(uCar.w,uCar.w*.8,length(g-uCar.xz))*smoothstep(.3,.7,max(way.r,way.g*signs));
      }
      gHide=k; if(bayer()<k*1.01)discard;
    }
    void reveal(){ reveal(1.); }
  `;
/** Drzewa rozstępują się przy dźwigu służb, bo ramię z bolidem nie może przechodzić przez koronę. Potrzebuje bayer(). */
const AID_GLSL = `uniform vec4 uAid;
    void aid(){ if(uAid.w<=0.)return; float k=1.-smoothstep(uAid.w*.8,uAid.w,length(vW.xz-uAid.xz)); if(vW.y>uAid.y-3.&&bayer()<k*1.01)discard; }
  `;
/** To samo dla poświaty lampy, która jest szeroka: liczy się też jezdnia 9 m od jej środka. */
export const HALO = `
  uniform vec4 uCar,uOB; uniform sampler2D uWay; varying float vHalo;
  float way(vec2 p){ vec2 w=texture2D(uWay,(p-uOB.xy)/uOB.zw).rg; return max(w.r,w.g); }
  float over(vec3 lamp){
    if(uCar.w<=0.)return 0.; vec3 v=lamp-cameraPosition; if(v.y>=0.)return 0.;
    vec2 g=cameraPosition.xz+v.xz*((uCar.y-cameraPosition.y)/v.y);
    float road=max(way(g),max(max(way(g+vec2(9.,0.)),way(g-vec2(9.,0.))),max(way(g+vec2(0.,9.)),way(g-vec2(0.,9.)))));
    return smoothstep(uCar.w,uCar.w*.7,length(g-uCar.xz))*smoothstep(.15,.5,road);
  }`;
/**
 * Trawa, żwir i asfalt w prawdziwej skali. px: ile metrów ma tu jeden piksel, żeby faktura gasła, zanim zacznie migotać.
 * turf bierze barwę z miejsca (c) i dokłada kępy, źdźbła, suche placki i ziemię, a mow to pasy koszenia (-1..1).
 */
const LAND = `
    vec3 turf(vec3 c,vec2 p,float mow,float bald){
      float px=length(fwidth(p)),near_=1.-smoothstep(.12,.55,px); vec4 big=texture2D(uN,p*.013),t=loose(uTurf,p,${TURF_TILE.toFixed(1)},big.g);
      float l=dot(c,vec3(.3,.6,.1)); vec3 g=mix(vec3(l),c,.80)*vec3(.97,.94,.86);
      g*=(.66+.34*big.b+.30*big.g)*(1.+.13*mow);
      g=mix(g,vec3(.62,.54,.30)*l*2.1,clamp(t.b*(.16+.5*smoothstep(.45,.75,big.b))+bald*.35,0.,.7));
      float lit=mix(1.,(.50+.62*t.g)*(.52+.96*t.r),near_);
      g*=lit; g=mix(g,vec3(.225,.165,.105)*(.6+.8*t.r)*(.35+l*2.4),clamp(t.a*smoothstep(.62,.80,big.r*.4+big.b*.6)+bald*smoothstep(.25,.8,bald+t.r-.5),0.,1.)*.8);
      return g;
    }
    vec3 pebbles(vec2 p,float along){
      vec4 t=loose(uTarmac,p*4.6,${TARMAC_TILE.toFixed(1)},texture2D(uN,p*.05).g); float px=length(fwidth(p)),near_=1.-smoothstep(.05,.3,px);
      return cGravel*(.74+.30*texture2D(uN,p*.037).b)*(1.+(t.r-.5)*1.5*near_)*(.92+.13*sin(along*8.5+3.*texture2D(uN,p*.06).g)*(1.-smoothstep(.1,.35,px)));
    }
    /* asfalt albo beton: base to jego barwa, lane numer pasa układanego jednym przejazdem maszyny, s droga (m) */
    vec3 tarmac(vec3 base,vec2 p,float lane,float s,float aged){
      vec4 big=texture2D(uN,p*.017),t=loose(uTarmac,p,${TARMAC_TILE.toFixed(1)},big.g);
      float span=floor(s/190.+lane*.37),laid=rnd(vec2(lane*3.7+1.,span*1.9)),joint=abs(fract(s/190.+lane*.37)-.5)*190.;
      vec3 c=base*(.88+.14*big.b+.10*big.g)*(.91+.18*laid)*(1.+(t.r-.5)*.95);
      c=mix(c,c*vec3(1.05,1.,.93),laid);
      c*=1.-.34*t.b*aged; c*=1.-.13*t.a*aged;
      c*=1.-.30*(1.-smoothstep(.04,.16,95.-joint))*step(.3,laid);
      return c;
    }`;
const GLSL = `
    uniform sampler2D uN,uCan,uGI,uGO,uMA,uWay; uniform vec4 uIB,uOB,uCar; uniform float uNight,uLen,uOff,uTime,uPool,uMast,uStreet,uOpen,uFoot; uniform vec2 uTun,uDipL[${DIPS}]; uniform vec4 uDip[${DIPS}]; uniform vec3 cAsph,cGravel,cPaved,cStripe,cGrass,cFog,cWater;
    varying vec3 vW; varying vec4 vR; varying vec4 vQ; varying vec2 vV;
    float gRough=.95,gWet=0.; vec3 gEmi=vec3(0.);
    ${MOOD_GLSL} ${WEAR_GLSL} ${SURFACE_GLSL} ${LAND}
    /* droga schodząca pod tor potrzebuje dziury w ziemi */
    void dips(){for(int i=0;i<${DIPS};i++){vec2 q=vW.xz-uDip[i].xy,a=vec2(dot(q,uDip[i].zw),abs(q.x*uDip[i].w-q.y*uDip[i].z));if(a.x>0.&&a.x<uDipL[i].y&&a.y<uDipL[i].x)discard;}}
    /* pod dachem tunelu nie pada, ale koła wnoszą trochę wody na pierwsze metry */
    float soakAt(float s,float off){
      float w=pour(s,off); if(uTun.y<=uTun.x)return w;
      float k=smoothstep(uTun.x-1.,uTun.x+9.,s)*(1.-smoothstep(uTun.y-9.,uTun.y+1.,s));
      return w*max(1.-k,k*.6*exp(-max(s-uTun.x,0.)/55.));
    }
    /* w mieście pod domami zdjęcie z góry jest prawie czarne i po odsłonięciu jezdni wyglądało jak dziura: leży tam bruk */
    vec3 paved(vec3 c){ return mix(c,vec3(.40,.39,.37),uSurfK*uStreet*(1.-smoothstep(.05,.20,dot(c,vec3(.3,.55,.15))))*(1.-smoothstep(.0,.02,c.g-max(c.r*1.04,c.b)))); }
    vec3 mapB(vec2 p,float b){ vec2 a=(p-uIB.xy)/uIB.zw; return pow(paved(texture2D(uGI,clamp(a,.002,.998),b).rgb),vec3(1.18))*.68; }
    vec3 mapCol(vec2 p){
      vec2 a=(p-uIB.xy)/uIB.zw,b=clamp((p-uOB.xy)/uOB.zw,.002,.998);
      vec2 e=min(a,1.-a); float k=smoothstep(0.,.02,min(e.x,e.y));
      return paved(mix(texture2D(uGO,b).rgb,texture2D(uGI,a).rgb,k));
    }
    vec3 groundCol(vec2 p){
      vec3 c=mapCol(p); vec2 b=clamp((p-uOB.xy)/uOB.zw,.002,.998); vec3 m=texture2D(uMA,b).rgb;
      vec3 f=texture2D(uN,p*.23).rgb,h=texture2D(uN,p*.021).rgb,f2=texture2D(uN,p*1.7).rgb;
      c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,1.12); c*=(.62+.40*f.r+.36*f2.r)*(.86+.28*h.g); c=pow(c,vec3(1.18))*.66;
      vec3 can=texture2D(uCan,p*.0085).rgb; float pxm=length(fwidth(p)); c=mix(c,c*mix(.72+.2*h.r,.30+1.45*can.r*can.r,smoothstep(.25,1.1,pxm)),m.b*.85);
      float li=mix(1.,.42,uNight); c=mix(c,c*vec3(.80,.88,1.15),uNight); c*=li; c+=(mapCol(p)*.8+.05)*vec3(1.,.74,.44)*m.g*2.2*uNight*uNight;
      return c;
    }
    /* w tunelu jest ciemniej, a jezdnię oświetlają lampy na obu ścianach; przy wyjeździe światło dzienne wraca stopniowo */
    vec3 tunnel(float s,float lat){
      if(uTun.y<=uTun.x)return vec3(1.);
      float k=smoothstep(uTun.x-4.,uTun.x+14.,s)*(1.-smoothstep(uTun.y-55.,uTun.y+4.,s)),a=(fract(s/12.)-.5)*12./3.4,b=(abs(lat)-4.2)/2.6;
      return mix(vec3(1.),mix(vec3(.40,.41,.44)+vec3(.62,.52,.36)*exp(-a*a-b*b),vec3(.92,.88,.80)+vec3(.55,.44,.28)*exp(-a*a-b*b),uNight),k);
    }
    float pool(float s,float lat){float p=abs(fract(s/uMast)-.5)*2.;float q=max(abs(lat)-6.,0.);return mix(1.,(.80+.95*smoothstep(1.,.05,p))*exp(-q*q/300.)+.14,uPool);}
    ${REVEAL_GLSL}
  `;
const VS = [
  '#include <common>\nattribute vec4 aR;attribute vec4 aQ;attribute vec2 aV;varying vec3 vW;varying vec4 vR;varying vec4 vQ;varying vec2 vV;',
];
function inject(mat, body, o = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, o.uniforms || {});
    sh.vertexShader = sh.vertexShader.replace('#include <common>', VS[0]).replace(
      '#include <project_vertex>',
      `#include <project_vertex>
        vec4 wq=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        wq=instanceMatrix*wq;
        #endif
        vW=(modelMatrix*wq).xyz; vR=aR; vQ=aQ; vV=aV;`,
    );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL + (o.head || ''))
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${o.reveal ? `reveal(${o.reveal === 'road' ? '0.' : '1.'});` : ''}${body}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=gRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=gEmi;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        if(gWet>.02){vec3 rn=texture2D(uN,vW.xz*.35+vec2(uRainT*.13,uRainT*.09),2.5).rgb-.5;normal=normalize(normal+(viewMatrix*vec4(rn.x,0.,rn.y,0.)).xyz*.10*gWet);}
        ${o.normal || ''}`,
      );
  };
  mat.customProgramCacheKey = () => body + (o.head || '') + (o.normal || '') + (o.reveal || '');
  return mat;
}

const ROAD = `
    float lat=vR.x,s=vR.y,line=vR.z,brk=vR.w,H=vQ.y,aw=max(fwidth(lat),.015);
    vec3 f=texture2D(uN,vW.xz*.42).rgb,g=texture2D(uN,vec2(lat*.07,s*.0045)).rgb,h=texture2D(uN,vW.xz*.017).rgb;
    vec3 f2=texture2D(uN,vW.xz*2.3).rgb; vec3 c=cAsph*(.66+.42*f.r+.30*f2.r)*(.78+.42*g.g)*(.86+.28*h.b);
    float third=(lat+H)/(H*.6667),lane=floor(third),seams=(1.-smoothstep(.02,.02+aw*1.4,abs(fract(third+.5)-.5)*H*.6667))*step(.5,third)*step(third,2.5);
    if(uSurfK>0.){ vec3 t=tarmac(cAsph*vec3(1.05,1.,.95)*1.02,vW.xz,lane,s,.35+.65*smoothstep(.4,.7,h.g)); c=mix(c,t*(.93+.14*g.g),uSurfK); }
    float patch_=step(.80,texture2D(uN,vec2(floor(s/38.)*.137,floor((lat+7.)/4.7)*.31)).r); c*=1.-.13*patch_;
    float seam=1.-smoothstep(.03,.03+aw*1.5,abs(lat-1.1)); c*=1.-mix(.22*seam,.30*seams,uSurfK);
    float d=lat-line,ru=exp(-d*d/3.4)*(.30+.34*brk)*(.6+.8*g.r);
    float tw=exp(-pow((abs(d)-.8)/.2,2.))*(.12+.42*brk)*smoothstep(.3,.62,g.r+.12);
    float mb=smoothstep(1.8,3.6,abs(d))*(.25+.75*brk)*smoothstep(.52,.72,texture2D(uN,vW.xz*4.1).r);
    /* guma: szeroki ciemny pas i pojedyncze smugi opon, bo z góry to one pokazują linię jazdy */
    if(uSurfK>0.){ vec2 trail=vec2(texture2D(uN,vec2(d*.23,s*.0016)).g,texture2D(uN,vec2(d*.61,s*.0031)).r); float body=exp(-d*d/5.2);
      ru=mix(ru,(ru*.95+body*(.10+.10*brk))*(.55+1.05*smoothstep(.34,.66,trail.x)),uSurfK); tw*=1.+.5*uSurfK*smoothstep(.4,.6,trail.y); }
    gRough=.93; float away=smoothstep(${WET_LINE},abs(lat-line)); ${worn('soakAt(s,away)', 0.7, 0.32)} ${soaked('soakAt(s,away)')}
    float ew=smoothstep(aw,-aw,abs(abs(lat)-(H-.22))-.11); c=mix(c,vec3(.86,.85,.81)*(.75+.35*f.r),ew*.92);
    if(vQ.x>.5){
      float q=s>uLen*.5?s-uLen:s,inn=step(abs(lat),H-.35);
      c=mix(c,vec3(.9),step(-.3,q)*step(q,.3)*inn*step(.5,abs(uOff)));
      float fq=q+uOff,ck=abs(step(.5,fract(fq/1.4))-step(.5,fract(lat/1.4)));
      c=mix(c,mix(vec3(.05),vec3(.9),ck),step(-1.4,fq)*step(fq,1.4)*inn);
      float gi=floor((-q-3.7)/8.),gp=mod(-q-3.7,8.),sd=mod(gi,2.)<.5?-2.7:2.7,gl=abs(lat-sd);
      c=mix(c,vec3(.88),step(0.,gi)*step(gi,21.5)*max(step(abs(gp-.5),.12)*step(gl,1.35),step(gp,2.4)*step(.4,gp)*step(abs(gl-1.35),.08)));
    }
    c*=tunnel(s,lat);
    c*=pool(s,lat)*mix(1.,.9,uNight); diffuseColor.rgb=c;`;
/* pobocze: aR = lat, s, zasięg, zakręt; aQ = żwir, asfalt, mur (0..1), półszerokość; aV = kierunek na zewnątrz */
const VERGE = `dips();
    float ad=abs(vR.x),s=vR.y,ext=vR.z,H=vQ.w,bd=vQ.z,inb=smoothstep(bd+2.4,bd+.9,ad);
    vec3 f=texture2D(uN,vW.xz*.42).rgb,h=texture2D(uN,vW.xz*.05).rgb,f2=texture2D(uN,vW.xz*2.3).rgb;
    float in_=max(0.,24.-ad)*step(ad,24.); vec3 c=mix(groundCol(vW.xz),mapB(vW.xz+vV*min(in_,max(0.,ext-ad)),3.5)*(.72+.35*f.r+.3*f2.r)*mix(1.,.46,uNight),smoothstep(24.,15.,ad));
    float gn=smoothstep(.0,.03,c.g-max(c.r*.98,c.b)); vec3 gr=cGrass*(.55+.42*f.r+.5*f2.r)*(.86+.28*h.g)*(.94+.10*sin(s*.32)); c=mix(c,gr*pool(s,ad)*mix(1.,.8,uNight),(.35+.4*gn)*smoothstep(24.,12.,ad)*inb*(1.-uStreet));
    if(uSurfK>0.){ float green=max(smoothstep(-.02,.02,c.g-max(c.r*.96,c.b)),(1.-uStreet)*smoothstep(bd+1.,bd-1.,ad)*smoothstep(32.,24.,ad)),band=sin(ad*1.05+.6*sin(s*.011)),mow=smoothstep(-.25,.25,band)*2.-1.;
      float bald=exp(-max(ad-H,0.)*.85)*(.35+.65*vR.w)*(1.-uStreet); vec3 lawn=mix(c,gr*pool(s,ad)*mix(1.,.8,uNight),(1.-uStreet)*smoothstep(bd+1.,bd-1.,ad)*smoothstep(32.,24.,ad)*.75); c=mix(c,turf(lawn,vW.xz,mow*(1.-uStreet)*smoothstep(40.,22.,ad),bald),green*uSurfK); }
    float n=(h.b-.5)*.5+(f.g-.5)*.25;
    float gv=smoothstep(.42,.52,vQ.x+n)*smoothstep(H+2.2,H+3.2,ad+n*3.)*inb; vec3 gc=cGravel*(.42+.5*f.r+.62*texture2D(uN,vW.xz*2.6).r)*(.85+.3*texture2D(uN,vec2(ad*.16,s*.02)).g);
    if(uSurfK>0.)gc=mix(gc,pebbles(vW.xz,ad),uSurfK);
    c=mix(c,gc*mix(1.,.75,uNight),gv);
    float pv=smoothstep(.45,.5,vQ.y+n*.6)*inb; vec3 pc=cPaved*(.72+.52*f.r)*(.85+.3*h.g)*mix(1.,.9,uNight); if(uSurfK>0.)pc=mix(pc,tarmac(cPaved*vec3(1.04,1.,.95)*1.08,vW.xz,floor(ad/4.2),s+60.,.8)*mix(1.,.9,uNight),uSurfK);
    float st=step(.5,fract((ad*.7+s)/16.))*smoothstep(.35,.7,vR.w)*step(H+2.,ad)*(1.-uStreet); pc=mix(pc,cStripe*(.7+.5*f.r)*mix(1.,.8,uNight),st*.34);
    c=mix(c,pc*mix(1.,pool(s,ad),smoothstep(40.,16.,ad)),pv);
    gRough=.96; float lat=vR.x,sw=soakAt(s,1.); c*=mix(1.,.76,sw*(1.-pv)*mix(1.,smoothstep(ext,ext-14.,ad),uOpen)); ${soaked('sw*pv')}
    /* pod bandą asfalt i trawa widzą mniej nieba: ciemny pas przy samej podstawie i lekki kawałek dalej */
    float gap=abs(ad-bd); c*=1.-uFoot*(.42*exp(-gap/.28)+.2*exp(-gap/1.1))*(1.-.35*uNight);
    c*=tunnel(s,ad); diffuseColor.rgb=c;`;
const WCOL =
  'vec3 a=texture2D(uN,vW.xz*.011+uTime*.004).rgb,b=texture2D(uN,vW.xz*.0021).rgb; vec2 mb=clamp((vW.xz-uOB.xy)/uOB.zw,.002,.998); vec4 mk=texture2D(uMA,mb); vec3 wc=cWater*(.78+.44*b.b)*(.9+.2*a.g)*mix(1.,.6,uNight);' +
  /* fale: grzbiety jaśniejsze, doliny ciemniejsze, a przy nabrzeżu płycej i jaśniej; z daleka zostaje sama barwa */
  'float wpx=length(fwidth(vW.xz)); vec2 wp=vW.xz+(a.rg-.5)*9.; float swell=texture2D(uN,wp*vec2(.021,.034)+uTime*vec2(.006,.004)).g,chop=texture2D(uN,wp*vec2(.11,.16)-uTime*vec2(.013,.021)).r; float crest=smoothstep(.42,.72,swell*.55+chop*.45); if(uSurfK>0.)wc=mix(wc,mix(wc*.74,wc*1.3+vec3(.006,.016,.018)*(1.-uNight),crest)*mix(1.18,1.,smoothstep(.55,.95,mk.r)),uSurfK*(1.-smoothstep(.5,2.5,wpx)));';
const TERRAIN =
  'dips();' +
  WCOL +
  'vec3 gc=groundCol(vW.xz); if(uSurfK>0.){ float green=smoothstep(-.015,.02,gc.g-max(gc.r*.96,gc.b)); gc=mix(gc,turf(gc,vW.xz,0.,0.),green*uSurfK); } float wm=smoothstep(.42,.58,mk.r); diffuseColor.rgb=mix(gc,wc,wm); gRough=mix(.97,.5,wm); gEmi=vec3(1.,.72,.42)*mk.g*.22*uNight*wm;';
const CROWD = `
    vec2 q=vec2(vR.x/.55,vR.y/.82),id=floor(q),c=fract(q)-.5; float aw=clamp(max(fwidth(q.x),fwidth(q.y))*1.1,0.,1.);
    float a=fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5453),b=fract(a*91.7),e=step(a,.86);
    vec3 pc=b<.2?vec3(.80,.78,.70):b<.36?vec3(.62,.07,.045):b<.5?vec3(.76,.50,.05):b<.64?vec3(.05,.16,.42):b<.8?vec3(.06,.065,.08):b<.9?vec3(.10,.30,.14):vec3(.85,.85,.82);
    vec3 seat=diffuseColor.rgb*(.55+.45*step(-.18,c.y)); float body=step(length(c*vec2(1.15,1.05)),.42),hd=step(length(c+vec2(0.,.16)),.2);
    vec3 col=mix(seat,pc,body*e); col=mix(col,mix(vec3(.62,.38,.24),vec3(.12,.07,.05),step(.6,fract(b*13.))),hd*e);
    vec3 av=mix(seat,vec3(.33,.28,.24),.72)*(.75+.5*texture2D(uN,vW.xz*.31).r); col=mix(col,av,smoothstep(.35,.9,aw));
    float ais=step(fract(vR.x/11.),.09); col=mix(col,vec3(.42),ais); gRough=.95; diffuseColor.rgb=col*mix(1.,.62,uNight);`;
const WATER =
  WCOL +
  'diffuseColor.rgb=wc; gEmi=vec3(1.,.72,.42)*mk.g*.22*uNight*mix(1.,.45+1.1*crest,uSurfK); gRough=mix(.5,mix(.24,.5,uNight),uSurfK);';
const WATERN =
  'vec3 rn=texture2D(uN,vW.xz*.045+vec2(uTime*.012,uTime*.009)).rgb+texture2D(uN,vW.xz*.17-uTime*.02).rgb-1.;float rl=length(vViewPosition); if(uSurfK>0.){ vec3 rf=texture2D(uN,vW.xz*vec2(.31,.43)+uTime*vec2(-.03,.024)).rgb-.5; rn.xy+=rf.xy*1.3*smoothstep(260.,60.,rl); } normal=normalize(normal+(viewMatrix*vec4(rn.x,0.,rn.y,0.)).xyz*mix(.05,.05+.17*smoothstep(500.,60.,rl)*(1.-.75*uNight),uSurfK)*smoothstep(1600.,500.,rl));';
const PLAIN = 'reveal();diffuseColor.rgb*=mix(1.,.78,uNight);gRough=.8;';

const mk = (body, po, o = {}, i = {}) =>
  inject(
    new T.MeshStandardMaterial({
      side: T.DoubleSide,
      roughness: 1,
      metalness: 0,
      ...(po ? { polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po * 4 } : {}),
      ...o,
    }),
    body,
    i,
  );

/* ustawia trójkąty licem do góry i liczy normalne */
const up = (g) => {
  const p = g.attributes.position.array,
    ix = g.index.array;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3,
      b = ix[t + 1] * 3,
      c = ix[t + 2] * 3;
    if ((p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]) < 0) {
      const q = ix[t + 1];
      ix[t + 1] = ix[t + 2];
      ix[t + 2] = q;
    }
  }
  g.computeVertexNormals();
  return g;
};
/* wstęga wzdłuż toru; cols(i,k) zwraca listę [d, wysokość bezwzględna]; at(i,d,k,j) zwraca [aR, aQ, aV] */
function ribbon(P, i0, count, cols, attrs, step = 1, flat = 0) {
  const pos = [],
    R = [],
    Q = [],
    V = [],
    idx = [];
  let m = 0,
    rows = 0,
    rev = false;
  for (let k = 0; ; k += step) {
    if (k > count) {
      if (k - step < count) k = count;
      else break;
    }
    const i = mod(i0 + k, P.N),
      c = cols(i, k);
    m = c.length;
    rows++;
    rev = c[0][0] > c[m - 1][0];
    c.forEach(([d, y], j) => {
      pos.push(P.X[i] - P.TZ[i] * d, y, P.Z[i] + P.TX[i] * d);
      const [r, q, v] = attrs(i, d, k, j);
      R.push(...r);
      Q.push(...q);
      V.push(...(v || [0, 0]));
    });
  }
  for (let a = 0; a < rows - 1; a++)
    for (let b = 0; b < m - 1; b++) {
      const q = a * m + b;
      rev ? idx.push(q, q + m, q + 1, q + 1, q + m, q + m + 1) : idx.push(q, q + 1, q + m, q + 1, q + m + 1, q + m);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('aR', new T.Float32BufferAttribute(R, 4));
  g.setAttribute('aQ', new T.Float32BufferAttribute(Q, 4));
  g.setAttribute('aV', new T.Float32BufferAttribute(V, 2));
  g.setIndex(idx);
  up(g);
  if (flat) {
    const n = g.attributes.normal;
    for (let a = 0; a < rows; a++)
      for (let b = m - flat; b < m; b++) {
        const q = a * m + m - flat - 1;
        n.setXYZ(a * m + b, n.getX(q), n.getY(q), n.getZ(q));
      }
  }
  return g;
}

function shared() {
  if (U.uN.value) return;
  U.uN.value = noiseTexture(256);
  U.uCan.value = canvasTex(
    512,
    512,
    (x, w) => {
      const r = rng(3);
      x.fillStyle = '#1a1a1a';
      x.fillRect(0, 0, w, w);
      for (let i = 0; i < 1500; i++) {
        const a = r() * w,
          b = r() * w,
          R = 9 + r() * 13,
          l = 95 + r() * 120;
        for (const ox of [-w, 0, w])
          for (const oy of [-w, 0, w]) {
            if (a + ox < -30 || a + ox > w + 30 || b + oy < -30 || b + oy > w + 30) continue;
            x.fillStyle = 'rgba(0,0,0,.42)';
            x.beginPath();
            x.arc(a + ox + R * 0.4, b + oy - R * 0.35, R, 0, 7);
            x.fill();
            const g = x.createRadialGradient(a + ox - R * 0.3, b + oy + R * 0.3, 1, a + ox, b + oy, R);
            g.addColorStop(0, `rgb(${l},${l},${l})`);
            g.addColorStop(1, `rgb(${l * 0.42},${l * 0.42},${l * 0.42})`);
            x.fillStyle = g;
            x.beginPath();
            x.arc(a + ox, b + oy, R, 0, 7);
            x.fill();
          }
      }
    },
    { repeat: true, linear: true },
  );
}
/* fikcyjni reklamodawcy z gry */
const BRA = [
  ['KOMETA', '#e5402a', '#f7f1e6'],
  ['NORDVIK', '#1d3f66', '#dff0fa'],
  ['CYTRUS', '#a9c23f', '#1c1c1a'],
  ['PITWALL', '#17181b', '#f4f1ea'],
  ['HALCYON', '#0f7f7a', '#f1fbf7'],
  ['BOREAS', '#e9edf0', '#1c5f8a'],
  ['DUNE', '#c58b4a', '#2a1c10'],
];
const adTex = () =>
  canvasTex(
    2048,
    64,
    (x, w, h) => {
      const bw = w / 8;
      for (let i = 0; i < 8; i++) {
        const b = BRA[i % BRA.length];
        x.fillStyle = b[1];
        x.fillRect(i * bw, 0, bw, h);
        x.fillStyle = b[2];
        x.font = `800 ${h * 0.62}px Archivo,Arial,sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(b[0], (i + 0.5) * bw, h * 0.54, bw * 0.86);
      }
    },
    { repeat: true },
  );
const glowTex = () =>
  canvasTex(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, 'rgba(235,242,255,.75)');
    g.addColorStop(0.4, 'rgba(190,210,255,.16)');
    g.addColorStop(1, 'rgba(160,190,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  });
const fenceTex = () =>
  canvasTex(
    64,
    64,
    (x) => {
      x.clearRect(0, 0, 64, 64);
      x.strokeStyle = 'rgba(205,210,216,.85)';
      x.lineWidth = 2;
      for (let i = 0; i <= 64; i += 16) {
        x.beginPath();
        x.moveTo(i, 0);
        x.lineTo(i, 64);
        x.moveTo(0, i);
        x.lineTo(64, i);
        x.stroke();
      }
    },
    { repeat: true },
  );

/** Ile drzew najwyżej na poziomach otoczenia: mało, większość, wszystkie. */
const TREES = [3000, 6000, 1e9];

/* ---------- cały świat toru ---------- */
/* Obrazy podłoża muszą być odczytane wcześniej (loadGround), dlatego samo budowanie nie czeka już na nic. */
export function buildCity(id, renderer, { detail, shadow, ground, guide, clear = [], mood, path }) {
  shared();
  const D = TRACKS[id].data,
    M = TRACKS[id].meta,
    th = {
      ...THEMES[mood.night ? (mood.rain ? 'nightrain' : 'night') : mood.rain ? 'rain' : M.theme],
      ...(mood.night || mood.rain ? {} : DEMOS[DEMO.light]),
    },
    /* reflektory i światła garaży: z nich biorą się odbicia w wodzie i światło na lakierze */
    floods = [],
    P = makePath(D, M, guide, D.own ? path : null),
    /* tor stały: bandy i pobocza wynikają z kształtu toru, tak jak w symulacji, a nie z domów i wody */
    verge = M.open ? openVerge(path) : null,
    simLane = pitLane(getTrack(id)),
    G = new T.Group(),
    R = rng(id.length * 97 + 5),
    night = th.night,
    lit0 = night > 0.4;
  const disp = [],
    track = (o) => {
      disp.push(o);
      return o;
    };
  disp.push(bakeSurfaces(renderer));
  const { ds, len, N, EXT } = P,
    ob = D.ob,
    ib = D.ib,
    os = ob[2] - ob[0];
  const img = (im, srgb = true) => {
    const t = track(new T.Texture(im));
    t.flipY = false;
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const [gi, go, ma] = [img(ground[0]), img(ground[1]), img(ground[2], false)];
  U.uGI.value = gi;
  U.uGO.value = go;
  U.uMA.value = ma;
  U.uIB.value.set(ib[0], ib[1], ib[2] - ib[0], ib[3] - ib[1]);
  U.uOB.value.set(ob[0], ob[1], os, ob[3] - ob[1]);
  U.uNight.value = night;
  U.uPool.value = lit0 ? 1 : 0;
  U.uStreet.value = M.wall && M.wall < 8 ? 1 : 0;
  U.uOpen.value = M.open ? 1 : 0;
  U.cWater.value.set(M.water || '#2c5a63');
  U.uLen.value = len;
  U.uMast.value = mastGap(len);
  U.uOff.value = M.off || 0;
  const bend = (n) => D.cor.find((e) => e[0] === String(n))?.[1] ?? 0,
    tun = M.tunnel;
  U.uTun.value.set(tun ? bend(tun[0]) + tun[1] : 0, tun ? bend(tun[2]) + tun[3] : 0);
  U.uCar.value.w = 0;
  for (let k = 0; k < DIPS; k++) {
    const [x, z, kx, kz, w, l] = D.dip?.[k] ?? [0, 0, 0, 0, 0, 0];
    U.uDip.value[k].set(x, z, kx, kz);
    U.uDipL.value[k].set(w / 2, l);
  }
  U.cAsph.value.set(M.asph || th.asph);
  U.cGravel.value.set(th.gravel);
  U.cPaved.value.set(th.paved);
  U.cStripe.value.set(M.stripe || (M.desert ? '#3a6f96' : '#a94a38'));
  U.cGrass.value.set(M.desert ? (lit0 ? '#a08562' : '#c0a479') : M.grass || '#6c7a40');
  U.cFog.value.set(th.fog);
  const add = (g, m, o = {}) => {
    // miasto toru z generatora jest większe niż otoczenie torów z gry, więc rysuje się kaflami
    if (D.own && o.cull === false) {
      const parts = tiles(g, 420);
      if (parts.length > 1) {
        g.dispose();
        return parts.map((part) => add(part, m, { ...o, cull: true }))[0];
      }
    }
    const e = new T.Mesh(track(g), m);
    e.receiveShadow = o.recv !== false;
    e.castShadow = !!o.cast;
    e.renderOrder = o.order || 0;
    e.frustumCulled = o.cull !== false;
    G.add(e);
    track(m);
    return e;
  };
  const vm = (o = {}, i = {}) =>
    inject(
      new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.8, ...o }),
      'diffuseColor.rgb*=mix(1.,.78,uNight);gRough=.8;',
      { reveal: true, ...i },
    );
  const half = P.HW,
    near = P.near,
    ang = (p) => Math.atan2(-p.tz, p.tx);

  /* pas toru razem z bandami, którego nie mogą zasłaniać budynki */
  U.uWay.value = track(
    canvasTex(
      1024,
      1024,
      (x, w) => {
        x.fillStyle = '#000';
        x.fillRect(0, 0, w, w);
        x.globalCompositeOperation = 'lighter';
        x.strokeStyle = '#f00';
        x.lineJoin = 'round';
        x.lineWidth = ((half[0] + 4.5) * 2 * w) / os;
        x.beginPath();
        for (let i = 0; i < N; i++) x.lineTo(((P.X[i] - ob[0]) / os) * w, ((P.Z[i] - ob[1]) / os) * w);
        x.closePath();
        x.stroke();
        /* budynki nie zasłaniają też znaków, paneli i ekranów */
        x.fillStyle = '#0f0';
        for (const [cx, cz, r] of clear) {
          x.beginPath();
          x.arc(((cx - ob[0]) / os) * w, ((cz - ob[1]) / os) * w, (r * w) / os, 0, 7);
          x.fill();
        }
      },
      { linear: true },
    ),
  );
  U.uWay.value.flipY = false;

  /* ---------- woda: maska do obniżenia terenu ---------- */
  const WM = 1024,
    wcv = document.createElement('canvas');
  wcv.width = wcv.height = WM;
  const wx = wcv.getContext('2d', { willReadFrequently: true });
  wx.fillStyle = '#000';
  wx.fillRect(0, 0, WM, WM);
  wx.fillStyle = '#fff';
  const wat = D.wp.map(([lv, r]) => {
    const p = ringOf(r);
    wx.beginPath();
    p.forEach(([a, b]) => wx.lineTo(((a - ob[0]) / os) * WM, ((b - ob[1]) / os) * WM));
    wx.fill();
    return { lv, p };
  });
  const wpx = wx.getImageData(0, 0, WM, WM).data,
    isW = (x, z) => {
      const a = (((x - ob[0]) / os) * WM) | 0,
        b = (((z - ob[1]) / os) * WM) | 0;
      return a >= 0 && b >= 0 && a < WM && b < WM && wpx[(b * WM + a) * 4] > 127;
    };
  const wlv = D.wlev == null ? 0 : D.wlev,
    hB = P.ground,
    hAt = (x, z) => (isW(x, z) ? wlv : hB(x, z));

  /* ---------- boksy: strona, garaże, przebieg alei ---------- */
  const PO = M.open ? openPit(simLane, M.lanePits) : M.pit,
    ps = PO.side,
    pitS0 = PO.in,
    pitS1 = PO.out,
    sdQ = (s) => (s > 0 ? 1 : 0),
    sg = (s) => {
      s = mod(s, len);
      return s > len / 2 ? s - len : s;
    };
  /* prawdziwy budynek boksów: odległość od osi toru */
  const face = PO.lane
    ? null
    : PO.face
      ? { ...PO.face }
      : (() => {
          const v = [];
          for (let s = Math.max(pitS0 + 60, -420); s < Math.min(pitS1 - 60, 330); s += 5) {
            const d = P.lims[sdQ(ps)](P.idx(s)[0]);
            if (d > 15 && d < 50) v.push([s, d]);
          }
          if (v.length < 14) return null;
          const q = v.map((e) => e[1]).sort((a, b) => a - b),
            m = q[q.length >> 1],
            ok = v.filter((e) => Math.abs(e[1] - m) < 5);
          let best = [0, 0];
          for (let i = 0, a = 0; i < ok.length; i++) {
            if (i && ok[i][0] - ok[i - 1][0] > 26) a = i;
            if (i - a > best[1] - best[0]) best = [a, i];
          }
          const o = { d: m, s0: ok[best[0]][0], s1: ok[best[1]][0] };
          return o.s1 - o.s0 > 60 ? o : null;
        })();
  const H0 = half[0],
    room = face ? face.d - H0 : 23,
    laneW = room > 15 ? 3.7 : 3.0,
    laneD = PO.lane
      ? PO.lane
      : PO.face && PO.face.lane
        ? PO.face.lane
        : face
          ? Math.max(H0 + laneW + 1.6, Math.min(face.d - (room > 15 ? 9.6 : 7.4), H0 + 13.5))
          : H0 + 9.8,
    gs = PO.inner ? -1 : 1,
    apron = [laneD + gs * laneW, face ? face.d : laneD + gs * (laneW + 5.2)],
    pitWall = Math.max(H0 + 1.1, laneD - laneW - 1.1);
  if (face && PO.gar) {
    face.s0 = Math.max(face.s0, PO.gar[0]);
    face.s1 = Math.min(face.s1, PO.gar[1]);
  }
  const gar = face || (PO.gar ? { s0: PO.gar[0], s1: PO.gar[1] } : { s0: -180, s1: 10 });
  /* punkt przy garażach: droga i odległość od osi toru, a gdy budynek nie stoi równolegle do toru, wzdłuż linii jego ściany (line) */
  const GL = PO.line,
    gp = (s, d, y = 0) => {
      if (PO.far) {
        const o = (d - laneD) * simLane.garages,
          [tx, tz] = [along(simLane, simLane.tx, s), along(simLane, simLane.tz, s)],
          x = along(simLane, simLane.x, s) - tz * o,
          z = along(simLane, simLane.z, s) + tx * o,
          g = surf(x, z);
        return { x, z, y: g + y, g, tx, tz };
      }
      if (!GL) {
        const p = P.at(s, d * ps, y);
        return { ...p, g: P.Y[p.i] };
      }
      const [[ax, az], [bx, bz]] = GL,
        L = Math.hypot(bx - ax, bz - az),
        tx = (bx - ax) / L,
        tz = (bz - az) / L,
        f = (s - gar.s0) / (gar.s1 - gar.s0),
        o = (d - face.d) * ps,
        x = ax + (bx - ax) * f - tz * o,
        z = az + (bz - az) * f + tx * o,
        g = surf(x, z);
      return { x, z, y: g + y, g, tx, tz };
    };
  const surf = (x, z) => {
    const [d, i] = near(x, z, 60, true);
    if (i < 0) return hB(x, z);
    const la = (x - P.X[i]) * -P.TZ[i] + (z - P.Z[i]) * P.TX[i],
      g = hB(x, z),
      y = lerp(P.Y[i] + P.bankH(i, la) - 0.015, g, smooth(half[i] + 4, half[i] + 24, d));
    return d <= EXT[la > 0 ? 1 : 0][i] + 1 ? y : g;
  };
  /* To samo podłoże, ale bez schodków co próbkę toru: po nim jadą i stoją auta w alei. */
  const even = (x, z) => {
    const [d, i] = near(x, z, 60, true);
    if (i < 0) return hB(x, z);
    const ahead = ((x - P.X[i]) * P.TX[i] + (z - P.Z[i]) * P.TZ[i]) / ds,
      next = P.Y[mod(i + Math.sign(ahead), N)];
    return surf(x, z) + (next - P.Y[i]) * Math.min(1, Math.abs(ahead)) * (1 - smooth(half[i] + 4, half[i] + 24, d));
  };
  const PL = (P.PL = M.open
      ? lanePath(P, simLane, surf)
      : pitPath(P, PO, { s0: gar.s0, s1: gar.s1, lane: laneD, at: GL ? (s) => gp(s, laneD) : null }, surf)),
    onPit = new Uint8Array(N);
  for (let k = 0; k < PL.N; k++)
    if (!PL.TUN[k] && PL.LAT[k] * ps > half[PL.TR[k]] - 2 && PL.D[k] < 45)
      for (let o = -2; o <= 2; o++) onPit[mod(PL.TR[k] + o, N)] = 1;
  const isPit = (i) => !!onPit[i],
    isPitCore = (i) => {
      const s = sg(i * ds);
      return !PO.far && s > gar.s0 - 45 && s < gar.s1 + 35;
    },
    inLane = (x, z, m) => {
      const [d, k] = PL.near(x, z);
      return k >= 0 && !PL.TUN[k] && d < laneW + m;
    };
  P.ground = surf;
  if (verge) P.BD = verge.BD;
  const ovals = (D.oval ?? []).map((o) => ovalShape(o, { near, ground: surf, BD: P.BD }));
  const under = []; /* siatki terenu i pobocza: aleja serwisowa musi leżeć ponad nimi */
  /* ---------- teren: rzadka siatka, przy torze gęsta ---------- */
  {
    const n = 124,
      cs = os / n,
      pos = [],
      idx = [],
      co = new Float32Array((n + 1) ** 2),
      /* pobocze toru z generatora bywa wąskie, więc za jego skrajem teren wraca na swoją wysokość */
      low = (d, i, x, z) => {
        if (!path?.walls) return 0.75 * (1 - smooth(22, 42, d));
        const e = EXT[(x - P.X[i]) * -P.TZ[i] + (z - P.Z[i]) * P.TX[i] > 0 ? 1 : 0][i];
        return Math.min(0.75 * (1 - smooth(22, 42, d)), 0.75 * (1 - smooth(e - 3, e + 2, d)));
      },
      fineC = new Uint8Array(n * n),
      SUB = 5;
    const hv = (x, z) => {
      const [d, i] = near(x, z, 60, true);
      let h = hB(x, z);
      if (i >= 0) h -= low(d, i, x, z);
      if (isW(x, z)) {
        h = Math.min(h, wlv - 0.5);
      }
      return h;
    };
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) co[b * (n + 1) + a] = hv(ob[0] + a * cs, ob[1] + b * cs);
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++)
        if (near(ob[0] + (a + 0.5) * cs, ob[1] + (b + 0.5) * cs, 110)[0] < 62 + cs * 0.7) fineC[b * n + a] = 1;
    for (const { x, z } of ovals.flat())
      for (const [u, v] of [
        [-9, -9],
        [9, -9],
        [-9, 9],
        [9, 9],
      ])
        fineC[Math.floor((z + v - ob[1]) / cs) * n + Math.floor((x + u - ob[0]) / cs)] = 1;
    if (PO.far)
      for (let k = 0; k < PL.N; k += 2)
        for (const [u, v] of [
          [-26, -26],
          [26, -26],
          [-26, 26],
          [26, 26],
          [0, 0],
        ])
          fineC[
            clamp(Math.floor((PL.Z[k] + v - ob[1]) / cs), 0, n - 1) * n +
              clamp(Math.floor((PL.X[k] + u - ob[0]) / cs), 0, n - 1)
          ] = 1;
    const isF = (a, b) => a >= 0 && b >= 0 && a < n && b < n && fineC[b * n + a];
    const vid = new Int32Array((n + 1) ** 2).fill(-1),
      V = (a, b) => {
        const k = b * (n + 1) + a;
        if (vid[k] < 0) {
          vid[k] = pos.length / 3;
          pos.push(ob[0] + a * cs, co[k], ob[1] + b * cs);
        }
        return vid[k];
      };
    const fv = new Map(),
      FV = (a, b) => {
        /* a,b w podkrokach */ const k = b * (n * SUB + 1) + a;
        let v = fv.get(k);
        if (v !== undefined) return v;
        const ca = a / SUB,
          cb = b / SUB,
          ia = Math.floor(ca),
          ib_ = Math.floor(cb),
          ea = a % SUB === 0,
          eb = b % SUB === 0;
        let h;
        if (ea && eb) {
          v = V(ia, ib_);
          fv.set(k, v);
          return v;
        }
        if (eb && !(isF(ia, ib_) && isF(ia, ib_ - 1)))
          h = lerp(co[ib_ * (n + 1) + ia], co[ib_ * (n + 1) + ia + 1], ca - ia);
        else if (ea && !(isF(ia, ib_) && isF(ia - 1, ib_)))
          h = lerp(co[ib_ * (n + 1) + ia], co[(ib_ + 1) * (n + 1) + ia], cb - ib_);
        else h = hv(ob[0] + ca * cs, ob[1] + cb * cs);
        v = pos.length / 3;
        pos.push(ob[0] + ca * cs, h, ob[1] + cb * cs);
        fv.set(k, v);
        return v;
      };
    for (let b = 0; b < n; b++)
      for (let a = 0; a < n; a++) {
        if (!fineC[b * n + a]) {
          const p = V(a, b),
            q = V(a + 1, b),
            r = V(a, b + 1),
            s = V(a + 1, b + 1);
          idx.push(p, r, q, q, r, s);
        } else
          for (let v = 0; v < SUB; v++)
            for (let u = 0; u < SUB; u++) {
              const p = FV(a * SUB + u, b * SUB + v),
                q = FV(a * SUB + u + 1, b * SUB + v),
                r = FV(a * SUB + u, b * SUB + v + 1),
                s = FV(a * SUB + u + 1, b * SUB + v + 1);
              idx.push(p, r, q, q, r, s);
            }
      }
    /* teren nie może wystawać ponad jezdnię i pobocze: za wysokie trójkąty są obniżane */
    const fs = cs / SUB,
      dig = (x, z, y) => {
        const fx = (x - ob[0]) / fs,
          fz = (z - ob[1]) / fs,
          a = Math.floor(fx),
          b = Math.floor(fz),
          u = fx - a,
          v = fz - b,
          e =
            u + v <= 1
              ? [
                  [a, b, 1 - u - v],
                  [a + 1, b, u],
                  [a, b + 1, v],
                ]
              : [
                  [a + 1, b + 1, u + v - 1],
                  [a + 1, b, 1 - v],
                  [a, b + 1, 1 - u],
                ];
        let h = 0;
        const id = e.map(([p, q, w]) => {
          const k = fv.get(q * (n * SUB + 1) + p);
          if (k !== undefined) h += pos[k * 3 + 1] * w;
          return k;
        });
        if (id.includes(undefined) || h <= y) return;
        id.forEach((k) => {
          pos[k * 3 + 1] -= h - y;
        });
      };
    for (let r = 0; r < 2; r++)
      for (let i = 0; i < N; i++) {
        if (P.deck[i]) continue;
        const h = half[i],
          a = Math.min(EXT[0][i], h + 6),
          b = Math.min(EXT[1][i], h + 6);
        for (const d of [-a, -(a + h) / 2, -h, -h * 0.5, 0, h * 0.5, h, (b + h) / 2, b])
          dig(P.X[i] - P.TZ[i] * d, P.Z[i] + P.TX[i] * d, P.Y[i] + P.bankH(i, d) - 0.14);
        /* między nitkami na różnej wysokości skarpa zaczyna się jeszcze przed bandą, więc rzadka siatka terenu przebijałaby pobocze */
        if (M.steep && verge)
          for (const q of [0, 1])
            for (let d = h + 7; d < verge.BD[q][i] + 1; d += 1.5) {
              const e = q ? d : -d,
                x = P.X[i] - P.TZ[i] * e,
                z = P.Z[i] + P.TX[i] * e;
              if (near(x, z, 60, true)[0] > d - 0.3) dig(x, z, surf(x, z) - 0.14);
            }
      }
    for (let r = 0; r < 2; r++)
      for (let k = 0; k < PL.N; k++)
        if (!PL.TUN[k])
          for (const d of [-laneW - 1.5, -laneW / 2, 0, laneW / 2, laneW + 1.5]) {
            const x = PL.X[k] - PL.TZ[k] * d,
              z = PL.Z[k] + PL.TX[k] * d;
            dig(x, z, surf(x, z) - 0.14);
          }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    under.push(g);
    add(up(g), mk(TERRAIN, 0, {}, { normal: 'normal=normalize(mix(normal,(viewMatrix*vec4(0.,1.,0.,0.)).xyz,wm));' }), {
      cull: false,
    });
    /* daleki horyzont w kolorze brzegu mapy */
    const E = 9000,
      cx = (ob[0] + ob[2]) / 2,
      cz = (ob[1] + ob[3]) / 2,
      m = 24,
      rp = [],
      ri = [];
    const edge = (t) => {
      const s = mod(t, 4),
        f = s % 1,
        a = [
          [ob[0] + os * f, ob[1]],
          [ob[2], ob[1] + os * f],
          [ob[2] - os * f, ob[3]],
          [ob[0], ob[3] - os * f],
        ][s | 0];
      return a;
    };
    for (let k = 0; k <= 4 * m; k++) {
      const [x, z] = edge(k / m),
        h = P.dem(x, z) - 0.2,
        l = Math.hypot(x - cx, z - cz);
      rp.push(x, h, z, cx + ((x - cx) / l) * E, h * 0.3 - 30, cz + ((z - cz) / l) * E);
      if (k < 4 * m) {
        const q = k * 2;
        ri.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    const rg = new T.BufferGeometry();
    rg.setAttribute('position', new T.Float32BufferAttribute(rp, 3));
    rg.setIndex(ri);
    add(up(rg), mk(TERRAIN, 0), { cull: false });
  }

  /* lustro wody */
  if (wat.length) {
    const pos = [],
      idx = [];
    wat.forEach(({ lv, p }) => {
      const c = p.map((q) => new T.Vector2(q[0], q[1]));
      let tr;
      try {
        tr = T.ShapeUtils.triangulateShape(c, []);
      } catch (e) {
        return;
      }
      const k = pos.length / 3;
      p.forEach((q) => pos.push(q[0], lv, q[1]));
      tr.forEach((t) => idx.push(k + t[0], k + t[1], k + t[2]));
    });
    const b = new T.BufferGeometry();
    b.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    b.setIndex(idx);
    add(up(b), inject(new T.MeshStandardMaterial({ side: T.DoubleSide }), WATER, { normal: WATERN }), { cull: false });
  }

  const quay = new Geo();
  wat.forEach(({ lv, p }) => {
    const n = p.length;
    let ar = 0;
    p.forEach((a, j) => {
      const b = p[(j + 1) % n];
      ar += a[0] * b[1] - b[0] * a[1];
    });
    const sg_ = ar > 0 ? 1 : -1;
    p.forEach((a, j) => {
      const b = p[(j + 1) % n],
        L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 0.5 || L > 400) return;
      const m = Math.max(1, Math.ceil(L / 14)),
        nx = ((b[1] - a[1]) / L) * sg_,
        nz = (-(b[0] - a[0]) / L) * sg_;
      for (let k = 0; k < m; k++) {
        const q = (t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
          c = q(k / m),
          d = q((k + 1) / m),
          [dd] = near(c[0], c[1], 130);
        if (dd > (M.wall ? 130 : 45)) continue;
        const y0 = Math.min(hB(...c), lv + 7) + 0.05,
          y1 = Math.min(hB(...d), lv + 7) + 0.05;
        if (Math.max(y0, y1) < lv + 0.25) continue;
        const col = M.wall ? '#a9a69c' : '#7f8462',
          w = 2.2;
        quay.quad([c[0], lv - 1, c[1]], [d[0], lv - 1, d[1]], [d[0], y1, d[1]], [c[0], y0, c[1]], col);
        quay.quad(
          [c[0], y0, c[1]],
          [d[0], y1, d[1]],
          [d[0] + nx * w, y1 - 0.1, d[1] + nz * w],
          [c[0] + nx * w, y0 - 0.1, c[1] + nz * w],
          col,
        );
      }
    });
  });
  if (quay.p.length) add(quay.build(), vm(), { cull: false });

  /* ---------- pobocza ---------- */
  const corn = (i) => smooth(0.0035, 0.011, Math.abs(P.KS[i]));
  /* odległość bariery od osi: z mapy zabudowy i wody oraz kształtu zakrętów */
  const BD = (P.BD ??= [-1, 1].map((side) => {
    const E = EXT[sdQ(side)],
      L = P.lims[sdQ(side)],
      W = P.WAT[sdQ(side)],
      A = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const h = half[i];
      let out = 0;
      for (const o of [-24, -12, 0, 12]) out = Math.max(out, smooth(0.0022, 0.009, -P.KS[mod(i + o, N)] * side));
      out = Math.max(
        out,
        P.BR[mod(i - 10, N)] *
          0.9 *
          smooth(0.001, 0.004, Math.max(Math.abs(P.KS[mod(i + 30, N)]), Math.abs(P.KS[mod(i + 16, N)]))),
      );
      const base = M.wall || 7.5,
        far = M.wall ? Math.min(26, M.wall * 3.4) : 36;
      let v = h + lerp(base, far, out);
      const own = P.K[i] * side > 0.004 ? 99 : E[i] - 0.5;
      v = Math.min(
        v,
        own,
        L(i) < 60 ? Math.max(h + 1.2, L(i) - 1.6) : 99,
        W[i] < 60 ? Math.max(h + 1.2, W[i] - 1.4) : 99,
      );
      if (P.deck[i]) v = h + 1.15;
      A[i] = v;
    }
    const m = P.gauss(P.minf(A, 3), 9);
    /* trybuna nie może przebijać bandy, więc banda omija ją z zapasem także między swoimi punktami */
    const room = Float32Array.from({ length: N }, (_, i) => (M.snug && L(i) < 60 ? L(i) - 2.4 : 99)),
      tight = P.gauss(P.minf(room, 6), 2);
    for (let i = 0; i < N; i++)
      m[i] = Math.max(
        half[i] + 0.1,
        Math.min(Math.max(half[i] + 1.15, Math.min(m[i], A[i] + 0.6, tight[i])), P.MID[sdQ(side)][i] - 0.22),
      );
    return m;
  }));
  /* wysokość ziemi pod bandą: na zboczu banda stoi wyżej albo niżej niż jezdnia */
  P.BG = [-1, 1].map((side) =>
    BD[sdQ(side)].map((d, i) => {
      const x = P.X[i] - P.TZ[i] * d * side,
        z = P.Z[i] + P.TX[i] * d * side;
      return lerp(P.Y[i] + P.bankH(i, d * side), hB(x, z), smooth(half[i] + 4, half[i] + 24, d));
    }),
  );
  const st = 3,
    wallC = ['#d2d3d4', '#bfc2c5'],
    street = M.wall && M.wall < 6;
  for (const side of [-1, 1]) {
    const E = EXT[sdQ(side)],
      cl = D.cls[sdQ(side)],
      bn = D.band,
      W = P.WAT[sdQ(side)],
      q4 = cl[0].length;
    const cAt = (i, b, k) => {
      const f = i / 4,
        a = Math.floor(f) % q4,
        t = f - Math.floor(f),
        g = (j) => (+cl[b][mod(j, q4)] === k ? 1 : 0);
      return lerp(g(a), g(a + 1), t);
    };
    const cols = (i) => {
      const e = E[i],
        h = half[i],
        y0 = P.Y[i],
        hh = (d) => {
          const ad = Math.abs(d),
            x = P.X[i] - P.TZ[i] * d,
            z = P.Z[i] + P.TX[i] * d;
          if (P.deck[i]) return y0 - 0.02;
          return lerp(y0 + P.bankH(i, d) - 0.015, hB(x, z), smooth(h + 4, h + 24, ad));
        };
      const a = [h - 0.5, h + 1.4, h + 4, 14, 21, 29, 38, 46].map((d) => {
        d = clamp(d, h - 0.5, e) * side;
        return [d, hh(d)];
      });
      return a;
    };
    const at = (i, d, k, j) => {
      const b = [0, 0, 0, 0, 1, 2, 3, 3][j],
        walled = M.wall && M.wall < 8,
        pit = side === ps && isPit(i);
      let g = cAt(i, b, 1),
        p = cAt(i, b, 2);
      if (j < 2) {
        g = 0;
        p = walled || (p > 0.5 && corn(i) > 0.4) ? 1 : 0;
      }
      if (j === 2) {
        g *= 0.9;
        if (!walled && corn(i) < 0.25) p *= 0.3;
        if (walled) p = 1;
      }
      if (walled) {
        if (Math.abs(d) < half[i] + M.wall + 1.5) p = 1;
      }
      if (pit && isPitCore(i) && j < 6) {
        g = 0;
        p = Math.abs(d) < Math.max(apron[1], laneD) + 14 ? 1 : p;
      } else if (pit) {
        const x = P.X[i] - P.TZ[i] * d,
          z = P.Z[i] + P.TX[i] * d;
        if (inLane(x, z, 5)) {
          g = 0;
          p = 1;
        }
      }
      if (P.deck[i]) p = 1;
      const edge =
        pit && isPitCore(i)
          ? Math.abs(d) > apron[1] + 14
            ? apron[1] + 14
            : 60
          : verge && !verge.standing(i, side)
            ? 60
            : BD[sdQ(side)][i];
      return [
        [d, k * ds, E[i], corn(i)],
        [g, p, edge, half[i]],
        [-P.TZ[i] * side, P.TX[i] * side],
      ];
    };
    const vg = ribbon(P, 0, N, cols, at);
    under.push(vg);
    add(vg, mk(VERGE, -1), { order: 1, cull: false });
  }

  /* ---------- jezdnia ---------- */
  const lt = [-1, -0.62, -0.24, 0.24, 0.62, 1];
  add(
    ribbon(
      P,
      0,
      N,
      (i) =>
        lt.map((t) => {
          const d = t * half[i];
          return [d, P.Y[i] + P.bankH(i, d) + 0.03];
        }),
      (i, d, k) => {
        const s = k * ds;
        return [
          [d, s, P.RL[i], P.BR[i]],
          [s > len - Math.max(200, (M.off || 0) + 12) || s < 6 ? 1 : 0, half[i], 0, 0],
        ];
      },
    ),
    mk(ROAD, -3),
    { order: 3, cull: false },
  );
  /* nitka dla widoku całego toru */
  let line;
  {
    const pos = new Float32Array(N * 6 + 6),
      an = new Float32Array(N * 9 + 9),
      idx = [];
    for (let k = 0; k <= N; k++) {
      const i = k % N;
      for (let j = 0; j < 2; j++) {
        const q = k * 2 + j,
          sd = j ? 1 : -1;
        pos.set([P.X[i], P.Y[i] + 0.4, P.Z[i]], q * 3);
        an.set([-P.TZ[i] * sd, P.TX[i] * sd, k * ds], q * 3);
      }
      if (k < N) {
        const q = k * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    const g = track(new T.BufferGeometry());
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aN', new T.BufferAttribute(an, 3));
    g.setIndex(idx);
    line = new T.Mesh(
      g,
      track(
        new T.ShaderMaterial({
          transparent: true,
          depthTest: false,
          depthWrite: false,
          side: T.DoubleSide,
          uniforms: {
            uW: { value: 9 },
            uA: { value: 0 },
            uFlag: { value: Array.from({ length: 4 }, () => new T.Vector3()) },
            uLen: U.uLen,
            uOff: U.uOff,
          },
          vertexShader:
            'attribute vec3 aN;uniform float uW;varying float vS,vD;void main(){vS=aN.z;vec3 p=position+vec3(aN.x,0.,aN.y)*uW;vD=mod(float(gl_VertexID),2.)*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
          fragmentShader:
            'uniform float uA,uLen;uniform vec3 uFlag[4];varying float vS,vD;void main(){float a=abs(vD);vec3 c=vec3(.97,.96,.93);float sf=min(vS,uLen-vS)<uLen*.0032?1.:0.;c=mix(c,vec3(.9,.09,.03),sf);for(int i=0;i<4;i++)if(uFlag[i].z>.5){float q=abs(mod(vS-uFlag[i].x+uLen*.5,uLen)-uLen*.5);c=mix(c,vec3(1.,.78,.05),step(q,uFlag[i].y));}c=mix(c,vec3(.02),smoothstep(.56,.68,a));gl_FragColor=vec4(linearToOutputTexel(vec4(c,1.)).rgb,uA*smoothstep(1.,.92,a));}',
        }),
      ),
    );
    line.renderOrder = 15;
    line.frustumCulled = false;
    line.visible = false;
    G.add(line);
  }

  /* ---------- aleja serwisowa ---------- */
  const yS = (s, d) => {
    const a = P.at(s, d);
    return a.y;
  };
  {
    const PIT = `float lat=vR.x,s=vR.y;vec3 f=texture2D(uN,vW.xz*.42).rgb,h=texture2D(uN,vW.xz*.05).rgb;vec3 c=cPaved*(.66+.46*f.r)*(.85+.3*h.g);if(uSurfK>0.)c=mix(c,tarmac(cPaved*vec3(1.03,1.,.96)*.98,vW.xz,floor(lat/4.),s+31.,.5),uSurfK);float aw=max(fwidth(lat),.02);c=mix(c,vec3(.88),(1.-smoothstep(.09,.09+aw,abs(abs(lat)-vR.z)))*.9);gRough=.93;${soaked('pour(0.,1.)')}c*=pool(s,lat);diffuseColor.rgb=c;`;
    /* szerokość alei; tam, gdzie zachodzi na jezdnię toru, jest przycięta do jej krawędzi */
    const cut = (k) => {
      const w = laneW + 0.2,
        ok = (d) => {
          const x = PL.X[k] - PL.TZ[k] * d,
            z = PL.Z[k] + PL.TX[k] * d,
            [q, j] = near(x, z, 60, true);
          return j < 0 || q > half[j] - 0.12;
        };
      let l = -w,
        r = w;
      if (ok(l) && ok(r) && ok(0)) return [l, r];
      if (!ok(l) && !ok(r)) return [0, 0];
      if (!ok(l)) while (l < r && !ok(l)) l += 0.2;
      else while (r > l && !ok(r)) r -= 0.2;
      return [l, r];
    };
    const runs = [];
    for (let k = 0, a = -1; k <= PL.N; k++) {
      const on = k < PL.N && !PL.TUN[k];
      if (on && a < 0) a = k;
      if (!on && a >= 0) {
        if (k - a > 3) runs.push([a, k - 1]);
        a = -1;
      }
    }
    const row = [],
      lift = new Float32Array(PL.N);
    for (let k = 0; k < PL.N; k++) {
      const [l, r] = cut(k);
      row.push(
        [0, 0.33, 0.66, 1].map((t) => {
          const d = lerp(l, r, t);
          return [d, even(PL.X[k] - PL.TZ[k] * d, PL.Z[k] + PL.TX[k] * d) + 0.05];
        }),
      );
    }
    /* po wewnętrznej zakrętu na zboczu ziemia ma uskok w połowie drogi między nitkami; aleja przechodzi go łagodnie */
    const level = M.snug || M.flatLane;
    if (level)
      for (let j = 0; j < 4; j++)
        for (let r = 0; r < 3; r++) {
          const y = row.map((c) => c[j][1]);
          row.forEach((c, k) => {
            let s = 0;
            for (let o = -4; o <= 4; o++) s += y[clamp(k + o, 0, PL.N - 1)] / 9;
            c[j][1] = lerp(y[k], s, smooth(4, 9, PL.D[k] - half[PL.TR[k]]));
          });
        }
    /* odcinek alei wzdłuż garaży: 1 przy stanowiskach, 0 dalej */
    const wall = [gar.s0, (gar.s0 + gar.s1) / 2, gar.s1].map((s) => {
        const p = gp(s, apron[1]);
        return [p, PO.far ? Math.round(s / PL.ds) : PL.near(p.x, p.z)[1]];
      }),
      [first, last] = [wall[0][1], wall[2][1]].sort((a, b) => a - b),
      boxes = (k) => 1 - smooth(5, 16, Math.max(first - k, k - last) * PL.ds);
    /* i nie przechyla się na bok razem ze zboczem, a przy stanowiskach jest całkiem płaska */
    row.forEach((c, k) => {
      const flat = (c[1][1] + c[2][1]) / 2,
        f = lerp(level ? 0.85 * smooth(4, 9, PL.D[k] - half[PL.TR[k]]) : 0, 0.97, boxes(k));
      for (const e of c) e[1] = lerp(e[1], flat, f);
    });
    {
      const C = 4,
        cell = new Map(),
        key = (a, b) => a * 100003 + b,
        box = [Infinity, -Infinity, Infinity, -Infinity];
      for (let k = 0; k < PL.N; k++)
        if (!PL.TUN[k] && row[k][3][0] - row[k][0][0] > 0.3)
          for (const h of [0, 0.5])
            for (let j = 0; j < 3; j++)
              for (const t of [0, 0.5, 1]) {
                const m = h ? Math.min(k + 1, PL.N - 1) : k,
                  d = lerp(row[k][j][0], row[k][j + 1][0], t),
                  e = lerp(row[m][j][0], row[m][j + 1][0], t),
                  x = lerp(PL.X[k] - PL.TZ[k] * d, PL.X[m] - PL.TZ[m] * e, h),
                  z = lerp(PL.Z[k] + PL.TX[k] * d, PL.Z[m] + PL.TX[m] * e, h),
                  y = lerp(lerp(row[k][j][1], row[k][j + 1][1], t), lerp(row[m][j][1], row[m][j + 1][1], t), h),
                  [u, v] = [Math.floor(x / C), Math.floor(z / C)],
                  q = key(u, v);
                box[0] = Math.min(box[0], u);
                box[1] = Math.max(box[1], u);
                box[2] = Math.min(box[2], v);
                box[3] = Math.max(box[3], v);
                let c = cell.get(q);
                if (!c) cell.set(q, (c = []));
                c.push([x, z, y, k, m]);
              }
      for (const g of under) {
        const p = g.attributes.position.array,
          ix = g.index.array;
        for (let q = 0; q < p.length; q += 3)
          if (inLane(p[q], p[q + 2], 0.3)) {
            const [d, i] = near(p[q], p[q + 2], 60, true),
              y = surf(p[q], p[q + 2]);
            if ((i < 0 || d > half[i] + 0.5) && p[q + 1] > y + 0.1) p[q + 1] = y - 0.05;
          }
        for (let t = 0; t < ix.length; t += 3) {
          const a = ix[t] * 3,
            b = ix[t + 1] * 3,
            c = ix[t + 2] * 3,
            ax = p[a],
            az = p[a + 2],
            bx = p[b],
            bz = p[b + 2],
            cx = p[c],
            cz = p[c + 2],
            x0 = Math.floor(Math.min(ax, bx, cx) / C),
            x1 = Math.floor(Math.max(ax, bx, cx) / C),
            z0 = Math.floor(Math.min(az, bz, cz) / C),
            z1 = Math.floor(Math.max(az, bz, cz) / C),
            D = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
          if (Math.abs(D) < 1e-4 || (x1 - x0) * (z1 - z0) > 900) continue;
          // teren sięga kilku kilometrów, a szukane punkty leżą tylko w wąskim pasie alei
          for (let u = Math.max(x0, box[0]); u <= Math.min(x1, box[1]); u++)
            for (let v = Math.max(z0, box[2]); v <= Math.min(z1, box[3]); v++) {
              const l = cell.get(key(u, v));
              if (l)
                for (const [x, z, y, k, m] of l) {
                  const e = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / D,
                    f = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / D;
                  if (e < 0 || f < 0 || e + f > 1) continue;
                  const h = e * p[a + 1] + f * p[b + 1] + (1 - e - f) * p[c + 1] + 0.035 - y;
                  if (h > 0 && h < 0.6) {
                    lift[k] = Math.max(lift[k], h);
                    lift[m] = Math.max(lift[m], h);
                  }
                }
            }
        }
      }
      const w = lift.map((_, k) => {
        let h = 0;
        for (let o = -4; o <= 4; o++) h = Math.max(h, lift[clamp(k + o, 0, PL.N - 1)]);
        return h;
      });
      for (let k = 0; k < PL.N; k++) {
        let h = 0;
        for (let o = -4; o <= 4; o++) h += w[clamp(k + o, 0, PL.N - 1)] / 9;
        lift[k] = h;
      }
    }
    PL.lift = lift;
    /* Plac przed garażami jest prawie płaski, tak jak prawdziwy: gdy aleja biegnie zboczem między dwiema nitkami toru, ziemia
       ma tam uskok i auto stałoby jednym bokiem w gruncie. Wynik: wysokość placu i jego udział w tym miejscu (0..1). */
    const aside = (x, z, k) => (x - PL.X[k]) * -PL.TZ[k] + (z - PL.Z[k]) * PL.TX[k],
      toBoxes = Math.sign(aside(wall[1][0].x, wall[1][0].z, wall[1][1])),
      /* Rzędy punktów alei stoją co kilka metrów, a nawierzchnia między nimi jest pochyła: wysokość z samego najbliższego
         rzędu robiła na zboczu schody, po których auto i kamera podskakiwały. Zwraca sąsiedni rząd i jego udział. */
      beside = (x, z, k) => {
        const ahead = ((x - PL.X[k]) * PL.TX[k] + (z - PL.Z[k]) * PL.TZ[k]) / PL.ds;
        return [clamp(k + Math.sign(ahead), 0, PL.N - 1), Math.min(1, Math.abs(ahead))];
      },
      yard = (x, z, deep = 0) => {
        const [, k] = PL.near(x, z);
        if (k < 0 || PL.TUN[k]) return null;
        const e = aside(x, z, k) * toBoxes,
          part = boxes(k);
        if (part <= 0 || e < laneW - 0.4 || e > Math.abs(D0 - laneD) + 1.2 + deep) return null;
        const [m, t] = beside(x, z, k),
          edge = (r) => row[r][toBoxes > 0 ? 3 : 0][1] + lift[r];
        return [lerp(edge(k), edge(m), t) - 0.05 + 0.012 * (e - laneW), lerp(part, boxes(m), t)];
      },
      D0 = apron[1],
      floor = (P.boxFloor = (x, z) => {
        const y = even(x, z),
          q = yard(x, z);
        return q ? lerp(y, q[0], q[1]) : y;
      });
    P.yard = yard;
    /* pobocza obu nitek schodzą pod plac; pod budynkiem i tak ich nie widać */
    for (const g of under) {
      const p = g.attributes.position.array;
      for (let q = 0; q < p.length; q += 3) {
        const y = yard(p[q], p[q + 2], 1.5);
        if (y && p[q + 1] > y[0] - 0.3) p[q + 1] = lerp(p[q + 1], y[0] - 0.3, y[1]);
      }
    }
    /* wysokość narysowanej alei i płyty przed garażami w dowolnym punkcie: na niej jadą i stoją auta */
    P.ground = surf;
    /* wysokość jednego rzędu punktów alei na wprost miejsca x, z */
    const rowY = (x, z, k) => {
      const across = aside(x, z, k),
        c = row[k],
        j = across < c[1][0] ? 0 : across < c[2][0] ? 1 : 2,
        w = c[j + 1][0] - c[j][0];
      /* na wjeździe i wyjeździe aleja jest przycięta do krawędzi jezdni, więc dalej liczy się jezdnia */
      if (w < 0.05 || across < c[0][0] - 0.3 || across > c[3][0] + 0.3) return even(x, z) + 0.02;
      return lerp(c[j][1], c[j + 1][1], clamp((across - c[j][0]) / w, 0, 1)) - 0.03 + lift[k];
    };
    P.laneY = (x, z) => {
      const [d, k] = PL.near(x, z);
      if (k < 0 || d > laneW + 0.3) return floor(x, z) + 0.02;
      const [m, t] = beside(x, z, k);
      return lerp(rowY(x, z, k), rowY(x, z, m), t);
    };
    for (const [a, b] of runs)
      add(
        ribbon(
          PL,
          a,
          b - a,
          (i) => row[i].map(([d, y]) => [d, y + lift[i]]),
          (i, d) => [
            [d, i * PL.ds, laneW - 0.1, 0],
            [0, 0, 0, 0],
          ],
        ),
        mk(PIT, -4),
        { order: 4, cull: false },
      );
    const a0 = gar.s0 - 8,
      a1 = gar.s1 + 8,
      b0 = Math.round(a0 / ds),
      bn = Math.max(4, Math.round((a1 - a0) / ds));
    if (GL || PO.far) {
      const n = 40,
        pos = [];
      for (let k = 0; k <= n; k++)
        for (const d of [apron[0], (apron[0] + apron[1]) / 2, apron[1] + 1]) {
          const q = gp(lerp(a0, a1, k / n), d);
          pos.push(q.x, floor(q.x, q.z) + 0.045, q.z);
        }
      const f = [];
      for (let k = 0; k < n; k++)
        for (const e of [0, 1]) {
          const v = k * 3 + e;
          f.push(v, v + 3, v + 1, v + 1, v + 3, v + 4);
        }
      const pad = new Geo();
      for (let k = 0; k < f.length; k += 6) {
        const c = (i) => [pos[f[k + i] * 3], pos[f[k + i] * 3 + 1], pos[f[k + i] * 3 + 2]];
        pad.quad(c(0), c(1), c(5), c(2), '#85868a');
      }
      add(pad.build(), vm({ polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -20 }), {
        order: 5,
        cull: false,
      });
    } else
      add(
        ribbon(
          P,
          b0,
          bn,
          (i) => {
            const f = (d) => [d * ps, floor(P.X[i] - P.TZ[i] * d * ps, P.Z[i] + P.TX[i] * d * ps) + 0.045];
            const e = [f(apron[0]), f((apron[0] + apron[1]) / 2), f(apron[1] + gs)];
            return ps * gs < 0 ? e.reverse() : e;
          },
          (i, d, k) => [
            [d, k * ds, 0, 0],
            [0, 0, 0, 0],
          ],
        ),
        mk(
          `float s=vR.y,lat=vR.x;vec3 f=texture2D(uN,vW.xz*.42).rgb;vec3 c=cPaved*(.9+.4*f.r)*1.22;gRough=.9;${soaked('pour(0.,1.)')}c*=pool(s,lat);diffuseColor.rgb=c;`,
          -5,
        ),
        { order: 5 },
      );
  }

  /* ---------- tarki ---------- */
  const kerbs = new Kerbs(N, ds);
  {
    const g = new Geo(),
      kr = M.kerb.map((c) => new T.Color(c)),
      seg = Math.max(1, Math.round(2.5 / ds));
    for (let i = 0; i < N; i += seg)
      for (const side of [-1, 1]) {
        if (P.deck[i]) continue;
        const kind = kerbKind(P.K[i], P.KS[mod(i - KERB_BEFORE, N)], P.KS[mod(i + KERB_AFTER, N)], side),
          inn = kind === 'inner';
        if (!kind) continue;
        if (
          side === ps &&
          isPit(i) &&
          ((Math.abs(P.KS[i]) < 0.004 && isPitCore(i)) ||
            inLane(P.X[i] - P.TZ[i] * side * (half[i] + 1), P.Z[i] + P.TX[i] * side * (half[i] + 1), 1.4))
        )
          continue;
        const h = half[i],
          free = (path?.walls ? BD[sdQ(side)][i] + 0.1 : EXT[sdQ(side)][i]) - h - 0.3,
          w = Math.min(KERB_WIDTH[kind], free),
          low = inn && M.kerb2 && (!path?.walls || free > w + 1);
        if (w < 0.4) continue;
        kerbs.add(i, seg, side, w, low ? 1 : 0);
        const a = i * ds,
          b = a + seg * ds,
          c = kr[((i / seg) | 0) % 2],
          q = (s, d, y) => {
            const p = P.at(s, d * side, y);
            return [p.x, p.y, p.z];
          };
        const u = i / seg;
        g.quad(q(a, h - 0.05, 0.04), q(b, h - 0.05, 0.04), q(b, h + w, 0.1), q(a, h + w, 0.1), c, [
          ...[u, 0, u + 1, 0, u + 1, 1, u, 1],
        ]);
        if (low)
          g.quad(q(a, h + w, 0.1), q(b, h + w, 0.1), q(b, h + w + 1, 0.05), q(a, h + w + 1, 0.05), M.kerb2, [
            ...[u, 0.6, u + 1, 0.6, u + 1, 1, u, 1],
          ]);
      }
    add(
      g.build(),
      inject(
        new T.MeshStandardMaterial({
          vertexColors: true,
          side: T.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -24,
          defines: { STANDARD: '', USE_UV: '' },
        }),
        `vec3 f=texture2D(uN,vW.xz*.42).rgb;diffuseColor.rgb*=(.78+.35*f.r)*mix(1.,.8,uNight);${KERB_GLSL}gRough=.75;`,
      ),
      { order: 6 },
    );
  }

  /* ---------- bariery ---------- */
  const solid = new Geo(),
    ads = new Geo(),
    lit = new Geo(),
    roofs = new Geo(),
    fence = new Geo();
  /* linia bariery: punkty, które po wewnętrznej ciasnego zakrętu wypadają poza swój fragment, są pomijane */
  const rails = (P.rails = M.open
    ? openBarriers({
        ...{ P, verge, corn, solid, ads, kerb: M.kerb, fine: M.steep || M.streets },
        ...(M.streets ? { fence, deep: (i, q) => P.lims[q](i) - BD[q][i] } : {}),
      })
    : []);
  for (const side of M.open ? [] : [-1, 1]) {
    const B = BD[sdQ(side)],
      E = EXT[sdQ(side)],
      W = P.WAT[sdQ(side)],
      MD = P.MID[sdQ(side)],
      MI = P.MI[sdQ(side)],
      pts = [];
    let run = 0;
    const away = (j) => Math.abs(mod((MI[j] - j) * ds + len / 2, len) - len / 2),
      free = (x, z) => {
        const [q, j] = near(x, z, 60, true);
        return (j < 0 || q > half[j] + 0.08) && !inLane(x, z, 0.5);
      };
    for (let k = 0; k <= N; k += st) {
      const i = k % N,
        d = B[i],
        x = P.X[i] - P.TZ[i] * d * side,
        z = P.Z[i] + P.TX[i] * d * side,
        dk = P.deck[i];
      if ((side === ps && isPitCore(i) && isPit(i)) || inLane(x, z, 3.2)) {
        pts.push(null);
        continue;
      }
      if (!dk) {
        if (MI[i] >= 0 && MD[i] < half[i] + 3 && away(i) < 60) {
          pts.push(null);
          continue;
        }
        const [nd, ni] = near(x, z, 60, true);
        if (ni >= 0 && nd < d - 0.7) {
          if (Math.abs(mod((ni - i) * ds + len / 2, len) - len / 2) > 260) pts.push(null);
          continue;
        }
        if (!street && E[i] < half[i] + 5.5 && W[i] >= 60 && MI[i] < 0) {
          pts.push(null);
          continue;
        }
      }
      const y = dk ? P.Y[i] : lerp(P.Y[i] + P.bankH(i, d * side), hB(x, z), smooth(half[i] + 4, half[i] + 24, d));
      pts.push({ x, y: y - 0.1, z, i, k, nx: -P.TZ[i] * side, nz: P.TX[i] * side });
    }
    for (let q = 0; q < pts.length - 1; q++) {
      const a = pts[q],
        b = pts[q + 1];
      if (!a || !b) {
        run = 0;
        continue;
      }
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      if (L > 60 || L < 0.3) continue;
      if (!P.deck[a.i] && ![0.15, 0.5, 0.85].every((f) => free(lerp(a.x, b.x, f), lerp(a.z, b.z, f)))) {
        run = 0;
        continue;
      }
      const H = 1.2,
        i = a.i,
        corner = corn(i) > 0.3 && (!street || P.BR[mod(i - 10, N)] > 0.25),
        t = Math.min(corner ? 1.3 : 0.5, Math.max(0.16, MD[a.i] - B[a.i]), Math.max(0.16, MD[b.i] - B[b.i])),
        u0 = run / 64,
        u1 = (run + L) / 64;
      run += L;
      const v = (p, o, h) => [p.x + p.nx * o, p.y + h, p.z + p.nz * o];
      (corner ? solid : ads).quad(
        v(a, 0, 0),
        v(b, 0, 0),
        v(b, 0, H),
        v(a, 0, H),
        corner ? (q % 4 < 2 ? M.kerb[0] : '#f0ede6') : '#fff',
        side > 0 ? [-u0, 0, -u1, 0, -u1, 1, -u0, 1] : [u0, 0, u1, 0, u1, 1, u0, 1],
      );
      solid.quad(v(a, 0, H), v(b, 0, H), v(b, t, H), v(a, t, H), corner ? '#2a2b2e' : wallC[q % 2]);
      solid.quad(v(b, t, -0.4), v(a, t, -0.4), v(a, t, H), v(b, t, H), '#a7aaae');
      const net = street || (corner && !(M.snug && P.K[i] * side > 0.004));
      rails.push({ front: [v(a, 0, 0), v(b, 0, 0)], back: [v(a, t, 0), v(b, t, 0)], height: H, corner, net });
      if (net)
        fence.quad(v(a, t, H), v(b, t, H), v(b, t, H + 2.4), v(a, t, H + 2.4), '#fff', [
          0,
          0,
          L / 1.6,
          0,
          L / 1.6,
          1.5,
          0,
          1.5,
        ]);
    }
  }
  /* mur oporowy tam, gdzie sąsiednia nitka leży niżej */
  [-1, 1].forEach((side, q) => {
    const E = EXT[q],
      e = (i) => {
        const j = P.MI[q][i];
        if (j < 0 || P.deck[i] || E[i] < P.MID[q][i] - 3) return null;
        const d = E[i],
          x = P.X[i] - P.TZ[i] * d * side,
          z = P.Z[i] + P.TX[i] * d * side,
          high = lerp(P.Y[i] + P.bankH(i, d * side), hB(x, z), smooth(half[i] + 4, half[i] + 24, d)),
          pad = P.yard?.(x, z, 8) /* pod placem przed garażami nie ma już uskoku */,
          y = pad ? lerp(high, Math.min(high, pad[0] - 0.12), pad[1]) : high,
          lo = Math.min(P.Y[j], y);
        return { x, y, z, lo: lo - 0.7, up: y - P.Y[j] };
      };
    for (let i = 0; i < N; i++) {
      const a = e(i),
        b = e((i + 1) % N);
      if (!a || !b || Math.max(a.up, b.up) < 0.3 || Math.hypot(a.x - b.x, a.z - b.z) > 9) continue;
      solid.quad(
        [a.x, a.lo, a.z],
        [b.x, b.lo, b.z],
        [b.x, b.y, b.z],
        [a.x, a.y, a.z],
        (i >> 1) % 2 ? '#a9a59b' : '#b0aca2',
      );
    }
  });
  if (D.cross) {
    const s0 = D.cross[1];
    for (let k = -24; k < 24; k += 4) {
      const q = (s, d, h) => {
          const r = P.at(s, d, h);
          return [r.x, r.y, r.z];
        },
        h = H0 + 1.7;
      for (const side of [-1, 1]) {
        solid.quad(
          q(s0 + k, side * h, -1.3),
          q(s0 + k + 4, side * h, -1.3),
          q(s0 + k + 4, side * h, 1.1),
          q(s0 + k, side * h, 1.1),
          k % 8 ? '#e8e6e0' : '#c5402d',
        );
      }
      solid.quad(q(s0 + k, -h, -1.3), q(s0 + k + 4, -h, -1.3), q(s0 + k + 4, h, -1.3), q(s0 + k, h, -1.3), '#8d9095');
    }
  }

  /* ---------- zabudowa ---------- */
  {
    const n = { p: [], n: [], c: [], r: [], q: [], i: [] },
      /* domy z opisem ściany (tory z generatora): rodzaj domu i miejsce każdego wierzchołka na jego ścianie */
      along = [],
      col = new T.Color(),
      wal = new T.Color(),
      pal = (M.pal || ['#d6cdbd', '#c9bfae', '#d9d6cf', '#bdb6aa', '#cfc3b2']).map((c) => new T.Color(c));
    const tall = M.glass || 42,
      face_ = (ring, cw, y0, y1, h0, seed, gl, roof = y1, look = 0) => {
        let u = 0;
        for (let k = 0; k < ring.length; k++) {
          const a = ring[k],
            b = ring[(k + 1) % ring.length],
            L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < 0.05) continue;
          const nx = (b[1] - a[1]) / L,
            nz = -(b[0] - a[0]) / L,
            v = n.p.length / 3;
          /* pod spadzistym dachem każdy róg ściany kończy się na swojej wysokości */
          const [ta, tb] = typeof y1 === 'function' ? [y1(a), y1(b)] : [y1, y1];
          n.p.push(a[0], y0, a[1], b[0], y0, b[1], b[0], tb, b[1], a[0], ta, a[1]);
          for (let e = 0; e < 4; e++) {
            n.n.push(nx, 0, nz);
            n.c.push(wal.r, wal.g, wal.b);
            n.q.push(1, gl, 0, look);
          }
          if (look) along.push([v, L]);
          const H = (typeof roof === 'function' ? Math.min(ta, tb) : roof) - h0;
          n.r.push(u, y0 - h0, H, seed, u + L, y0 - h0, H, seed, u + L, tb - h0, H, seed, u, ta - h0, H, seed);
          n.i.push(v, v + 2, v + 1, v, v + 3, v + 2);
          u += L;
        }
      };
    /* budynek z mapy stoi czasem metr bliżej niż bramy garaży i zasłaniałby je, więc jego ściana cofa się za nie */
    const behindGarages = ([x, z]) => {
      const [q, i] = near(x, z, 60, true);
      if (i < 0) return [x, z];
      const s = sg(i * ds),
        d = ((x - P.X[i]) * -P.TZ[i] + (z - P.Z[i]) * P.TX[i]) * ps,
        back = face.d + 0.5 - d;
      if (d < half[i] || back <= 0 || s < face.s0 - 25 || s > face.s1 + 25 || q > 40) return [x, z];
      return [x - P.TZ[i] * ps * back, z + P.TX[i] * ps * back];
    };
    const list = detail ? D.b : D.b.slice(0, 1500);
    for (const [h, mh, hex, rr, holes, ridge, skin] of list) {
      let ring = ringOf(rr);
      if (ring.length < 3) continue;
      if (M.snug && face) ring = ring.map(behindGarages);
      if (area(ring) < 0) ring.reverse();
      let lo = 1e9,
        sum = 0;
      const stp = Math.max(1, ring.length >> 3);
      let c = 0;
      for (let k = 0; k < ring.length; k += stp) {
        const y = hAt(...ring[k]);
        lo = Math.min(lo, y);
        sum += y;
        c++;
      }
      const gy = sum / c,
        top = gy + h,
        y0 = mh ? gy + mh : lo - 2.5,
        /* okiennice i balkony maluje shader z ziarna domu: tory z generatora biorą tylko ziarna bez okiennic */
        seed = M.noShutters ? noShutters(R()) : R(),
        gl = !skin && h > tall && seed < 0.75 ? 1 : 0,
        look = skin ? skin[0] : 0,
        /* z kamery wyścigu widać dachy tylko przy torze, więc tylko tam są dopracowane */
        dressed = detail > 0 && !mh && near(ring[0][0], ring[0][1], 130)[0] < 130;
      col.set('#' + hex);
      const l = col.r * 0.3 + col.g * 0.6 + col.b * 0.1;
      if (l < 0.06) col.lerp(new T.Color('#6d6a66'), 0.4);
      wal.copy(pal[(seed * pal.length) | 0]).lerp(col, 0.28);
      if (skin) wal.set('#' + skin[1]);
      if (gl) wal.set('#7f8f9c').lerp(pal[(seed * 3) | 0], 0.25);
      /* dach z modelu 3D budynku: każda połać na swoim miejscu */
      if (ridge && ridge[0]?.length) {
        const { walls, slopes } = measuredRoof(ridge, gy);
        for (const [a, b, u, L, eave] of walls) {
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]),
            [nx, nz] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l],
            v = n.p.length / 3,
            H = eave - gy;
          n.p.push(a[0], y0, a[1], b[0], y0, b[1], b[0], b.y, b[1], a[0], a.y, a[1]);
          for (let e = 0; e < 4; e++) {
            n.n.push(nx, 0, nz);
            n.c.push(wal.r, wal.g, wal.b);
            n.q.push(1, gl, 0, look);
          }
          if (look) along.push([v, L, u, u + l]);
          n.r.push(
            ...[u, y0 - gy, H, seed, u + l, y0 - gy, H, seed],
            ...[u + l, b.y - gy, H, seed, u, a.y - gy, H, seed],
          );
          n.i.push(v, v + 2, v + 1, v, v + 3, v + 2);
        }
        slopes(n, col, h, seed);
        continue;
      }
      /* dach zmierzony z góry: prawdziwa kalenica, spadek i barwa połaci */
      if (ridge && !mh && !(holes || []).length) {
        const { walls, slopes } = ridgeRoof(ring, top, gy, ridge);
        face_(walls, 1, y0, ({ y }) => y, gy, seed, gl, undefined, look);
        slopes(n, col);
        continue;
      }
      const hip = dressed && ridge !== 0 && hipped(ring, h, seed),
        rim = dressed && !hip && !(holes || []).length;
      face_(ring, 1, y0, rim ? top + RIM : top, gy, seed, gl, top, look);
      if (hip) {
        hipRoof(n, ring, top, seed);
        continue;
      }
      if (rim) flatRoof(n, ring, top, seed, wal);
      const pts = ring.map((q) => new T.Vector2(q[0], q[1])),
        hs = (holes || []).map((q) => {
          const r = ringOf(q);
          if (area(r) > 0) r.reverse();
          face_(r, -1, y0, top, gy, seed, gl, top, look);
          return r.map((e) => new T.Vector2(e[0], e[1]));
        });
      let tr = [];
      try {
        tr = T.ShapeUtils.triangulateShape(pts, hs);
      } catch (e) {}
      const k = n.p.length / 3;
      [pts, ...hs].forEach((r) =>
        r.forEach((q) => {
          n.p.push(q.x, top, q.y);
          n.n.push(0, 1, 0);
          n.c.push(col.r, col.g, col.b);
          n.r.push(0, h, h, seed);
          n.q.push(0, 0, 0, 0);
        }),
      );
      tr.forEach((t) => n.i.push(k + t[0], k + t[2], k + t[1]));
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(n.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(n.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(n.c, 3));
    g.setAttribute('aR', new T.Float32BufferAttribute(n.r, 4));
    g.setAttribute('aQ', new T.Float32BufferAttribute(n.q, 4));
    if (along.length) {
      const at = new Float32Array((n.p.length / 3) * 2);
      for (const [v, L, from = 0, to = L] of along) at.set([from, L, to, L, to, L, from, L], v * 2);
      g.setAttribute('aV', new T.BufferAttribute(at, 2));
    }
    g.setIndex(n.i);
    const skin = along.length ? BUILD_STREET : BUILD;
    add(g, inject(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }), skin, { reveal: true }), {
      cast: true,
      cull: false,
    });
  }

  /* prawdziwe trybuny: rzut z mapy, spadek w stronę toru */
  const crowd = { p: [], n: [], c: [], r: [], i: [] },
    seats = [],
    /* rzędy i przejścia w tych samych miejscach, w których maluje je shader CROWD */
    PITCH = 0.82,
    AISLE = { every: 11, width: 0.99 },
    seatC = ['#5f7fa3', '#8a8d92', '#a7503f', '#5b7a68', '#a08a5a'];
  /* trybuna w spisie: odcinek toru i strona wynikają z położenia narożników */
  const seatsOf = (corners, triangles, roof, name, look) => {
    const at = corners.map(({ at: [x, , z] }) => near(x, z, 240)[1]),
      n = corners.length,
      cx = corners.reduce((a, c) => a + c.at[0], 0) / n,
      cz = corners.reduce((a, c) => a + c.at[2], 0) / n,
      [away, i] = near(cx, cz, 240),
      side = (cx - P.X[i]) * -P.TZ[i] + (cz - P.Z[i]) * P.TX[i] < 0 ? -1 : 1,
      rel = at.map((k) => mod((k - i) * ds + len / 2, len) - len / 2),
      s = [mod(i * ds + Math.min(...rel), len), mod(i * ds + Math.max(...rel), len)],
      rows = rowsOnSlope(corners, triangles, PITCH, AISLE),
      l = Math.hypot(P.X[i] - cx, P.Z[i] - cz) || 1;
    /* widzowie patrzą prostopadle do rzędów, w stronę toru */
    let [fx, fz] = [0, 0];
    for (const { a, b } of rows) {
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]],
        [gx, gz] = look ?? [P.X[i] - cx, P.Z[i] - cz],
        toTrack = dz * gx - dx * gz < 0 ? -1 : 1;
      fx += dz * toTrack;
      fz -= dx * toTrack;
    }
    const f = Math.hypot(fx, fz);
    return {
      id: name ? `trybuna-${name}` : standId(...s, side, len),
      ...{ side, s, rows, roof, away },
      face: f > 1 ? [fx / f, fz / f] : [(P.X[i] - cx) / l, (P.Z[i] - cz) / l],
    };
  };
  /* look: kierunek, w który patrzą widzowie, gdy nie siedzą przodem do najbliższej nitki toru */
  D.st.forEach(([h, rr, big, name, look], si) => {
    const ring = ringOf(rr);
    if (ring.length < 3) return;
    const inf = ring.map(([x, z]) => near(x, z, 240));
    if (inf.some((e) => e[1] < 0)) return;
    const dm = Math.min(...inf.map((e) => e[0])),
      dM = Math.max(...inf.map((e) => e[0])),
      dep0 = Math.max(6, dM - dm);
    let dep = dep0;
    const gy = ring.reduce((a, q) => a + hB(...q), 0) / ring.length,
      Hh = Math.min(h, 3 + dep * 0.62),
      k = crowd.p.length / 3,
      sc = new T.Color(seatC[si % 5]);
    let A2 = 0,
      bx = null;
    ring.forEach((p, j) => {
      const q = ring[(j + 1) % ring.length];
      A2 += p[0] * q[1] - q[0] * p[1];
    });
    A2 = Math.abs(A2 / 2);
    ring.forEach((p, j) => {
      const q = ring[(j + 1) % ring.length],
        l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 1) return;
      const ux = (q[0] - p[0]) / l,
        uz = (q[1] - p[1]) / l;
      let a0 = 1e9,
        a1 = -1e9,
        b0 = 1e9,
        b1 = -1e9;
      ring.forEach(([x, z]) => {
        const a = x * ux + z * uz,
          b = -x * uz + z * ux;
        a0 = Math.min(a0, a);
        a1 = Math.max(a1, a);
        b0 = Math.min(b0, b);
        b1 = Math.max(b1, b);
      });
      const S = (a1 - a0) * (b1 - b0);
      if (!bx || S < bx.S) bx = { S, ux, uz, a0, a1, b0, b1 };
    });
    let ax = null;
    if (bx && A2 / bx.S > 0.74) {
      let { ux, uz, a0, a1, b0, b1 } = bx;
      if (a1 - a0 < b1 - b0) {
        [ux, uz, a0, a1, b0, b1] = [-uz, ux, b0, b1, -a1, -a0];
      }
      const mx = ((a0 + a1) / 2) * ux - ((b0 + b1) / 2) * uz,
        mz = ((a0 + a1) / 2) * uz + ((b0 + b1) / 2) * ux,
        [, i] = near(mx, mz, 240);
      const f = (look ? look[0] * -uz + look[1] * ux : i >= 0 && (P.X[i] - mx) * -uz + (P.Z[i] - mz) * ux) > 0 ? -1 : 1;
      ax = ([x, z]) => [x * ux + z * uz, f > 0 ? -x * uz + z * ux - b0 : b1 - (-x * uz + z * ux)];
      ring.forEach((p, j) => {
        inf[j] = [ax(p)[1] + dm, inf[j][1]];
      });
      dep = Math.max(5, b1 - b0);
    }
    const corners = [];
    const hv = inf.map(([d]) => gy + 1.8 + (Hh - 1.8) * clamp((d - dm) / dep));
    let s0 = inf[0][1] * ds;
    ring.forEach(([x, z], j) => {
      let s = inf[j][1] * ds;
      s = s0 + mod(s - s0 + len / 2, len) - len / 2;
      const [d, ii] = inf[j],
        t = (x - P.X[ii]) * P.TX[ii] + (z - P.Z[ii]) * P.TZ[ii];
      crowd.p.push(x, hv[j], z);
      crowd.n.push(0, 1, 0);
      crowd.c.push(sc.r, sc.g, sc.b);
      const e = ax && ax([x, z]);
      crowd.r.push(e ? e[0] : s + t, d - dm, 0, 0);
      corners.push({ at: [x, hv[j], z], depth: d - dm, along: e ? e[0] : s + t });
    });
    let tr = [];
    try {
      tr = T.ShapeUtils.triangulateShape(
        ring.map((q) => new T.Vector2(q[0], q[1])),
        [],
      );
    } catch (e) {}
    tr.forEach((t) => crowd.i.push(k + t[0], k + t[2], k + t[1]));
    seats.push(seatsOf(corners, tr, big && Hh > 8, name, look));
    /* ściana stoi krok przed pierwszym stopniem: w jednej płaszczyźnie migałyby na zmianę */
    const mid = ring.reduce((m, [x, z]) => [m[0] + x / ring.length, m[1] + z / ring.length], [0, 0]),
      wall = ring.map(([x, z]) => {
        const l = Math.hypot(x - mid[0], z - mid[1]) || 1;
        return [x + ((x - mid[0]) / l) * 0.12, z + ((z - mid[1]) / l) * 0.12];
      });
    for (let j = 0; j < ring.length; j++) {
      const q = (j + 1) % ring.length,
        a = wall[j],
        b = wall[q];
      solid.quad(
        [a[0], hB(...a) - 1, a[1]],
        [b[0], hB(...b) - 1, b[1]],
        [b[0], hv[q] + 0.1, b[1]],
        [a[0], hv[j] + 0.1, a[1]],
        inf[j][0] - dm < dep * 0.3 && inf[q][0] - dm < dep * 0.3 ? (si % 2 ? '#2b2d31' : '#c5402d') : '#b4b7bb',
      );
      if (
        big &&
        Hh > 8 &&
        inf[j][0] - dm > dep * 0.72 &&
        inf[q][0] - dm > dep * 0.72 &&
        Math.hypot(a[0] - b[0], a[1] - b[1]) > 5
      ) {
        const mv = (w, e, f) => {
          const i = e[1],
            l = Math.hypot(P.X[i] - w[0], P.Z[i] - w[1]) || 1;
          return [w[0] + ((P.X[i] - w[0]) / l) * dep * f, w[1] + ((P.Z[i] - w[1]) / l) * dep * f];
        };
        const a2 = mv(a, inf[j], 0.5),
          b2 = mv(b, inf[q], 0.5),
          t = Hh + gy + 4.2;
        roofs.quad(
          [a[0], t, a[1]],
          [b[0], t, b[1]],
          [b2[0], t + 1, b2[1]],
          [a2[0], t + 1, a2[1]],
          j % 2 ? '#eceae4' : '#e1dfd8',
        );
        solid.tube([a[0], gy, a[1]], [a[0], t, a[1]], 0.22, '#7c8087', 5);
      }
    }
  });
  /* trybuny uzupełnione tam, gdzie mapa ich nie ma */
  (M.stands || []).forEach(([s0, s1, side, rows], si) => {
    const n = Math.max(3, Math.round((s1 - s0) / 9)),
      q = (s, d, y) => {
        const r = P.at(s, d * side);
        return [r.x, y, r.z];
      },
      L = P.lims[sdQ(side)],
      dep = rows * 1.05,
      sc = new T.Color(seatC[(si + 1) % 5]);
    const block = [];
    let base = 0;
    for (let k = 0; k <= n; k++) base = Math.max(base, BD[sdQ(side)][P.idx(lerp(s0, s1, k / n))[0]] + 3.5);
    for (let k = 0; k < n; k++) {
      const a = lerp(s0, s1, k / n) + 0.15,
        b = lerp(s0, s1, (k + 1) / n) - 0.15,
        ia = P.idx(a)[0],
        ib_ = P.idx(b)[0];
      const m = P.at((a + b) / 2, side * (base + dep * 0.5));
      if (
        isW(m.x, m.z) ||
        P.near(m.x, m.z, 60)[0] < base - 1 ||
        Math.min(L(ia), L(ib_)) < base + dep * 0.6 ||
        inLane(m.x, m.z, dep * 0.5 + 2) ||
        [a, b].some((e) => {
          const u = P.at(e, side * base),
            w = P.at(e, side * (base + dep));
          return inLane(u.x, u.z, 2) || inLane(w.x, w.z, 2);
        })
      )
        continue;
      const y0 = Math.min(hB(...[q(a, base, 0)[0], q(a, base, 0)[2]]), hB(m.x, m.z)),
        HH = y0 + 1.8 + rows * 0.62,
        D1 = base + dep,
        kk = crowd.p.length / 3;
      [
        [a, base],
        [b, base],
        [b, D1],
        [a, D1],
      ].forEach(([s, d]) => {
        const p = q(s, d, d === base ? y0 + 1.8 : HH);
        crowd.p.push(...p);
        crowd.n.push(0, 1, 0);
        crowd.c.push(sc.r, sc.g, sc.b);
        crowd.r.push(s, d - base, 0, 0);
      });
      crowd.i.push(kk, kk + 1, kk + 2, kk, kk + 2, kk + 3);
      block.push(
        ...rowsOnSlope(
          [0, 1, 2, 3].map((j) => ({
            at: crowd.p.slice((kk + j) * 3, (kk + j) * 3 + 3),
            depth: j < 2 ? 0 : dep,
            along: j % 3 ? b : a,
          })),
          [
            [0, 1, 2],
            [0, 2, 3],
          ],
          PITCH,
          AISLE,
        ),
      );
      solid.quad(q(a, D1, y0 - 2), q(b, D1, y0 - 2), q(b, D1, HH + 0.9), q(a, D1, HH + 0.9), '#b9bcc0');
      solid.quad(
        q(a, base, y0 - 2),
        q(b, base, y0 - 2),
        q(b, base, y0 + 1.8),
        q(a, base, y0 + 1.8),
        si % 2 ? '#2b2d31' : '#c5402d',
      );
      for (const e of [a, b])
        solid.quad(q(e, base, y0 - 2), q(e, D1, y0 - 2), q(e, D1, HH), q(e, base, y0 + 1.8), '#9a9da2');
      if (rows > 9) {
        const t = HH + 4.6;
        roofs.quad(
          q(a, base + dep * 0.45, t + 1),
          q(b, base + dep * 0.45, t + 1),
          q(b, D1 + 1, t),
          q(a, D1 + 1, t),
          k % 2 ? '#eceae4' : '#e1dfd8',
        );
        const p = q(a, D1 + 0.4, y0);
        solid.tube(p, [p[0], t, p[2]], 0.2, '#7c8087', 5);
      }
    }
    if (block.length) {
      const m = P.at((s0 + s1) / 2);
      seats.push({
        id: standId(s0, s1, side, len),
        ...{ side, s: [s0, s1], rows: block, roof: rows > 9, away: base },
        face: [m.tz * side, -m.tx * side],
      });
    }
  });
  P.stands = uniqueIds(
    seats.filter((e) => e.rows.length),
    (e) => e.away,
  ).map(({ away, ...e }) => e);
  if (crowd.p.length) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(crowd.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(crowd.c, 3));
    g.setAttribute('aR', new T.Float32BufferAttribute(crowd.r, 4));
    g.setIndex(crowd.i);
    P.crowd = add(
      up(g),
      inject(new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide }), CROWD, { reveal: true }),
      { cast: true },
    );
  }

  /* ---------- boksy: kolory zespołów na prawdziwym budynku albo budynek uproszczony ---------- */
  if (M.build) {
    const tools = {
      P,
      D,
      M,
      T,
      Geo,
      solid,
      lit,
      roofs,
      fence,
      crowd,
      add,
      vm,
      track,
      inject,
      surf,
      hB,
      hAt,
      near,
      inLane,
      half,
      BD,
      PL,
    };
    M.build({ ...tools, lane: simLane, pit: PO, laneW, night: lit0, rain: mood.rain, detail, gp, scene: G });
  } else if (M.open)
    paddock({ P, D, lane: simLane, pit: PO, surf, solid, lit, night: lit0, rain: mood.rain, gap: path?.cfg.pitWall });
  else {
    const TE = TEAMS,
      s0 = gar.s0,
      s1 = gar.s1,
      gw = (s1 - s0) / 11,
      D0 = apron[1],
      box = (g, s, d, y, L, H, W, c, t) => {
        const p = gp(s, d);
        g.box(p.x, p.g + y, p.z, L, H, W, ang(p), c, t);
      },
      /* bramy stoją na placu, a nie na poziomie toru po drugiej stronie budynku */
      sill = (s) => {
        const p = gp(s, D0 - gs * 0.3);
        return P.boxFloor(p.x, p.z) - p.g;
      };
    const dp = PO.inner ? 9 : 12;
    P.garage = (k) => s0 + (k + 0.5) * gw;
    /* punkt stanowiska: l do przodu, e w stronę garaży */
    const stallPoint = (k, l, e) => {
        const u = simLane.stalls[k] + l,
          w = (PIT.stall + e) * simLane.garages;
        return {
          x: along(simLane, simLane.x, u) - along(simLane, simLane.tz, u) * w,
          z: along(simLane, simLane.z, u) + along(simLane, simLane.tx, u) * w,
        };
      },
      stallsLine = Array.from({ length: 11 }, (_, k) => [-9, -3, 3, 9].map((l) => stallPoint(k, l, 0))).flat();
    /* za ostatnim stanowiskiem parkuje Safety Car i też potrzebuje miejsca bez muru */
    if (M.snug) {
      const last = simLane.stalls.length - 1,
        parked = (simLane.limitTo - simLane.stalls[last]) / 2;
      for (const l of [-9, -3, 3, 9, 15]) stallsLine.push(stallPoint(last, parked + l, 0));
    }
    P.laneD = laneD;
    P.garageLane = (k) => gp(P.garage(k), laneD);
    for (let k = 0; k < 11; k++) {
      const c = P.garage(k),
        t = TE[k],
        m = Math.max(1, Math.round(gw / 7)),
        w = gw / m;
      for (let h = 0; h < m; h++) {
        const s = c - gw / 2 + (h + 0.5) * w;
        if (!face) {
          const low = Math.min(0, sill(s)) - 0.2;
          box(solid, s, D0 + (gs * dp) / 2, low, w + 0.05, 4.8 - low, dp, '#d8d7d2', '#b9bab8');
          box(solid, s, D0 + gs * (dp / 2 + 1), 4.8, w + 0.05, 3.4, dp - 3, h % 2 ? '#2c2e33' : '#33363c', '#e2e1db');
        }
        box(lit, s, D0 - gs * 0.15, sill(s) + 0.1, w - 0.7, 3.2, 0.3, lit0 ? '#f7e9c8' : '#4a4843');
        box(solid, s, D0 - gs * 0.3, sill(s) + 3.4, w - 0.1, 1.0, 0.6, t.c1);
      }
      /* oznaczenie stanowiska tam, gdzie auto naprawdę staje */
      const q = (l, e) => {
        const r = stallPoint(k, l, e);
        return [r.x, P.boxFloor(r.x, r.z) + 0.09, r.z];
      };
      if (Math.abs(apron[1] - apron[0]) > 4) {
        solid.quad(q(-3.2, -1.7), q(3.2, -1.7), q(3.2, -1.4), q(-3.2, -1.4), t.c1);
        solid.quad(q(-3.2, 1.4), q(3.2, 1.4), q(3.2, 1.7), q(-3.2, 1.7), t.c1);
        solid.quad(q(2.9, -1.7), q(3.2, -1.7), q(3.2, 1.7), q(2.9, 1.7), '#f4f1ea');
      }
      if (
        pitWall - H0 > 3 &&
        gs > 0 &&
        ![-2.8, 0, 2.8].some((o) => {
          const r = gp(c + o, pitWall + 1.4);
          return inLane(r.x, r.z, 0.2);
        })
      ) {
        box(solid, c, pitWall + 0.2, 0, 5.4, 1.2, 1.3, '#2a2c31');
        box(solid, c, pitWall + 0.2, 2.7, 6, 0.18, 2.4, t.c1);
        for (const o of [-2.6, 2.6]) box(solid, c + o, pitWall + 1, 0, 0.14, 2.7, 0.14, '#b9bcc0');
      }
    }
    /* mury po obu stronach alei; przy garażach tylko od strony toru */
    for (const e of [-1, 1]) {
      let q0 = null,
        n = 0;
      for (let k = 0; k < PL.N; k += 2) {
        const o = e * (laneW + 1),
          x = PL.X[k] - PL.TZ[k] * o,
          z = PL.Z[k] + PL.TX[k] * o,
          [d, i] = near(x, z, 60, true),
          la = i < 0 ? 99 : ((x - P.X[i]) * -P.TZ[i] + (z - P.Z[i]) * P.TX[i]) * ps,
          core = PL.S[k] > gar.s0 - 6 && PL.S[k] < gar.s1 + 6,
          inner = la < PL.LAT[k] * ps,
          /* mur nie może stać między szybkim pasem a stanowiskami */
          open = stallsLine.some((p) => Math.hypot(p.x - x, p.z - z) < 4.6),
          s = PL.S[k],
          gside = open || (core && inner === gs < 0);
        if (PL.TUN[k] || gside || (i >= 0 && d < half[i] + 1.1) || inLane(x, z, 0.75)) {
          q0 = null;
          continue;
        }
        const y = surf(x, z),
          q = { x, y, z, nx: -PL.TZ[k] * e, nz: PL.TX[k] * e };
        if (q0) {
          const v = (p, t, h) => [p.x + p.nx * t, p.y + h, p.z + p.nz * t],
            c = (n >> 2) % 7 < 1 ? '#c5402d' : '#cfd1d2';
          solid.quad(v(q0, 0, -0.3), v(q, 0, -0.3), v(q, 0, 1.1), v(q0, 0, 1.1), '#e8e6e0');
          solid.quad(v(q0, 0, 1.1), v(q, 0, 1.1), v(q, 0.35, 1.1), v(q0, 0.35, 1.1), c);
          solid.quad(v(q, 0.35, -0.3), v(q0, 0.35, -0.3), v(q0, 0.35, 1.1), v(q, 0.35, 1.1), '#a7aaae');
        }
        q0 = q;
        n++;
      }
    }
    /* portale tunelu */
    for (let k = 1; k < PL.N; k++)
      if (PL.TUN[k] !== PL.TUN[k - 1]) {
        const o = PL.TUN[k] ? 3 : -3,
          j = clamp(k + (PL.TUN[k] ? 1 : -2), 0, PL.N - 1),
          y = surf(PL.X[k], PL.Z[k]),
          a = Math.atan2(-PL.TZ[j], PL.TX[j]);
        solid.box(PL.X[j], y, PL.Z[j], 6, 4.4, laneW * 2 + 3, a, '#8d9095', '#c9c7c0');
        lit.box(
          PL.X[k] - PL.TX[k] * (PL.TUN[k] ? 0.1 : -0.1),
          y + 0.05,
          PL.Z[k] - PL.TZ[k] * (PL.TUN[k] ? 0.1 : -0.1),
          0.3,
          3.6,
          laneW * 2 + 0.6,
          a,
          '#0c0d0f',
        );
      }
  }

  /* linie ograniczenia prędkości */
  for (const k of [PL.i0, PL.i1]) {
    const q = (l, d) => {
      const x = PL.X[k] - PL.TZ[k] * d + PL.TX[k] * l,
        z = PL.Z[k] + PL.TX[k] * d + PL.TZ[k] * l;
      return [x, M.flatLane ? P.laneY(x, z) + 0.07 : surf(x, z) + 0.1 + PL.lift[k], z];
    };
    solid.quad(q(-0.4, -laneW), q(0.4, -laneW), q(0.4, laneW), q(-0.4, laneW), '#f4f1ea');
  }

  /* wiadukty drogowe nad torem i budynki nad jezdnią: półprzezroczyste, żeby było widać bolid */
  const over = new Geo();
  (D.br || []).forEach(([w, rr]) => {
    const r = ringOf(rr),
      y =
        Math.max(
          ...r.map(([x, z]) => {
            const [d, i] = near(x, z, 70);
            return d < 12 ? P.Y[i] : -99;
          }),
        ) + 6.2;
    for (let k = 0; k < r.length - 1; k++) {
      const a = r[k],
        b = r[k + 1],
        L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        nx = ((-(b[1] - a[1]) / L) * w) / 2,
        nz = (((b[0] - a[0]) / L) * w) / 2,
        q = (p, s, h) => [p[0] + nx * s, y + h, p[1] + nz * s];
      over.quad(q(a, -1, 0), q(b, -1, 0), q(b, 1, 0), q(a, 1, 0), '#7e8085');
      for (const s of [-1, 1]) over.quad(q(a, s, -1.2), q(b, s, -1.2), q(b, s, 0.9), q(a, s, 0.9), '#c3c5c8');
    }
  });
  (D.ov || []).forEach(([h, rr]) => {
    const r = ringOf(rr);
    if (r.length < 3) return;
    const [, i] = near(...r[0], 200),
      y = P.Y[i],
      lo = y + 6,
      top = y + Math.max(h, 8.5),
      k = over.p.length / 3;
    let tr = [];
    try {
      tr = T.ShapeUtils.triangulateShape(
        r.map((q) => new T.Vector2(q[0], q[1])),
        [],
      );
    } catch (e) {
      return;
    }
    r.forEach((q) => {
      over.p.push(q[0], top, q[1]);
      over.n.push(0, 1, 0);
      const c = new T.Color(M.ovc || '#cfc8bb');
      over.c.push(c.r, c.g, c.b);
      over.u.push(0, 0);
    });
    tr.forEach((t) => over.i.push(k + t[0], k + t[2], k + t[1]));
    r.forEach((a, j) => {
      const b = r[(j + 1) % r.length];
      over.quad([a[0], lo, a[1]], [b[0], lo, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], '#b9b2a6');
    });
  });
  if (over.p.length)
    add(over.build(), vm({ transparent: true, opacity: 0.5, depthWrite: false }), { order: 12, recv: false });

  /* ---------- oświetlenie toru ---------- */
  const mastPos = [];
  if (lit0) {
    const gl = [],
      stepM = U.uMast.value,
      masts = new Geo();
    for (let s = stepM / 2, k = 0; s < len - stepM / 3; s += stepM, k++) {
      const i = P.idx(s)[0],
        bend = P.KS[i];
      /* na prostej po obu stronach na zmianę, w zakręcie od zewnątrz */
      let side = Math.abs(bend) > 0.006 ? (bend > 0 ? -1 : 1) : k % 2 ? 1 : -1;
      if (side === ps && isPit(i)) side = -side;
      if (P.deck[i]) continue;
      /* przed metą maszt zasłaniałby telebim */
      if (M.open && s > len - 40) continue;
      const d = side * (BD[sdQ(side)][i] + (M.open ? 4 : 1.6)),
        a = P.at(s, d),
        H = 17,
        b = P.at(s, d - side * 3.6),
        lane = inLane(a.x, a.z, 0.6),
        y = hAt(a.x, a.z),
        an = ang(a);
      if (lane) continue;
      masts.tube([a.x, y, a.z], [a.x, y + H, a.z], 0.2, '#9ba1ab', 6, 0.12);
      masts.tube([a.x, y + H, a.z], [b.x, y + H + 0.4, b.z], 0.1, '#9ba1ab', 5);
      for (let q = -1; q <= 1; q++) {
        const c = P.at(s + q * 1.5, d - side * 3.2);
        lit.box(c.x, y + H, c.z, 1.2, 0.4, 0.9, an, '#ffffff');
      }
      gl.push(b.x, y + H + 0.4, b.z);
      floods.push({ x: b.x, y: y + H, z: b.z, color: [0.88, 0.94, 1], power: 1, reach: 21 });
    }
    // cienki maszt nie zasłania znaków, a z dziurą w środku wyglądałby na złamany
    add(masts.build(), vm({}, { reveal: 'road' }), { cast: true, cull: false });
    const pg = track(new T.BufferGeometry());
    pg.setAttribute('position', new T.Float32BufferAttribute(gl, 3));
    const halo = track(
      new T.PointsMaterial({
        map: track(glowTex()),
        size: 22,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        color: '#c6d6ff',
        opacity: 0.55 + 0.25 * night,
      }),
    );
    // poświata lampy, która z kamery wypadałaby na jezdni przy bolidzie, gaśnie tak jak sam reflektor
    halo.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, REVEAL);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${HALO}`).replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vHalo=1.-over(transformed);`,
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHalo;')
        .replace('#include <map_particle_fragment>', '#include <map_particle_fragment>\ndiffuseColor.a*=vHalo;');
    };
    halo.customProgramCacheKey = () => 'poswiata';
    const pp = new T.Points(pg, halo);
    pp.renderOrder = 30;
    G.add(pp);
  }

  /* ---------- obiekty charakterystyczne ---------- */
  const ctx = {
    P,
    D,
    M,
    G,
    T,
    Geo,
    solid,
    lit,
    roofs,
    over,
    add,
    vm,
    track,
    hAt,
    hB,
    ang,
    night,
    lit0,
    near,
    isW,
    wlv,
    crowd,
    BD,
    R,
    inject,
    U,
    face,
  };
  landmarks(id, ctx);
  if (ovals.length) {
    const slope = { p: [], i: [] };
    for (const rows of ovals)
      drawOval(rows, {
        solid,
        ground: surf,
        grass: (...q) => {
          const k = slope.p.length / 3;
          q.forEach((v) => slope.p.push(...v));
          slope.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
        },
      });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(slope.p, 3));
    g.setIndex(slope.i);
    add(up(g), mk(TERRAIN, 0));
  }
  const signs = new Geo(),
    dark = new Geo();
  footbridges(D.walk ?? [], { P, solid, signs, surf });
  underpass((D.dip ?? []).slice(0, DIPS), { solid, dark, ground: surf });
  const litM = inject(
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, side: T.DoubleSide }),
    `gEmi=vColor.rgb*${lit0 ? '1.15' : '.06'};gRough=.35;`,
    { reveal: true },
  );
  add(solid.build(), vm(), { cast: true, cull: false });
  if (dark.p.length) add(dark.build(), vm(), { recv: false });
  if (lit.p.length) add(lit.build(), litM, { cull: false });
  if (roofs.p.length) add(roofs.build(), vm(), { cast: true });
  const adT = track(adTex()),
    adM = (o) =>
      inject(
        new T.MeshStandardMaterial({ map: adT, side: T.DoubleSide }),
        `gEmi=diffuseColor.rgb*${lit0 ? '.3' : '0.'};gRough=.6;`,
        o,
      );
  if (ads.p.length) add(ads.build(), adM(), { cull: false });
  if (signs.p.length) add(signs.build(), adM({ reveal: true }), { cull: false });
  if (fence.p.length)
    add(
      fence.build(),
      track(
        new T.MeshStandardMaterial({
          map: track(fenceTex()),
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          side: T.DoubleSide,
          roughness: 0.6,
        }),
      ),
      { order: 13, recv: false, cull: false },
    );

  /* ---------- łodzie ---------- */
  if (D.bo && D.bo.length) {
    const g = new Geo(),
      W = '#f3f2ee',
      ring = (x, w, y0, y1) => [
        [x, y0, -w * 0.7],
        [x, y1, -w],
        [x, y1, w],
        [x, y0, w * 0.7],
      ];
    g.loft(
      [ring(-6.5, 1.9, -0.4, 1.5), ring(0, 2.1, -0.4, 1.6), ring(4, 1.6, -0.3, 1.9), ring(7.6, 0.1, 0.4, 2.3)],
      W,
      false,
    );
    g.quad([-6.5, 1.5, -1.9], [0, 1.6, -2.1], [0, 1.6, 2.1], [-6.5, 1.5, 1.9], '#c9b08a');
    g.quad([0, 1.6, -2.1], [4, 1.9, -1.6], [4, 1.9, 1.6], [0, 1.6, 2.1], W);
    g.quad([4, 1.9, -1.6], [7.6, 2.3, 0], [7.6, 2.3, 0], [4, 1.9, 1.6], W);
    g.box(-0.8, 1.6, 0, 6, 1.5, 2.7, 0, '#24303a', W);
    g.box(-1.6, 3.1, 0, 3.4, 1.1, 2.1, 0, '#24303a', '#fbfaf6');
    const n = D.bo.length / 3,
      m = new T.InstancedMesh(track(g.build()), track(vm()), n),
      o = new T.Object3D();
    for (let i = 0; i < n; i++) {
      const k = 0.55 + R() * R() * 1.3;
      o.position.set(D.bo[i * 3], wlv, D.bo[i * 3 + 1]);
      o.rotation.y = (-D.bo[i * 3 + 2] * Math.PI) / 180;
      o.scale.setScalar(k);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.castShadow = true;
    m.computeBoundingSphere();
    G.add(m);
    disp.push(m);
  }

  /* ---------- drzewa ---------- */
  {
    const kinds = { con: 0, a: 0, palm: 0 },
      mkTree = (kind) => {
        const g = new Geo();
        if (kind === 'con') {
          [
            [0, 2.9, 5],
            [3, 2.1, 5],
            [6, 1.25, 4.6],
          ].forEach(([y, r, h], i) =>
            g.add(
              new T.ConeGeometry(r, h, 7, 1, true),
              new T.Color().setScalar(0.62 + i * 0.2),
              new T.Matrix4().makeTranslation(0, y + h / 2 + 0.8, 0),
            ),
          );
          return g.build();
        }
        if (kind === 'palm') {
          g.tube([0, 0, 0], [0.3, 7, 0], 0.22, '#8a6f52', 5, 0.15);
          for (let k = 0; k < 9; k++) {
            const a = (k / 9) * 6.283,
              c = Math.cos(a),
              s = Math.sin(a),
              q = (r, h, w) => [0.3 + c * r - s * w, 7 + h, s * r + c * w];
            g.quad(q(0, 0, -0.2), q(1.8, 0.5, -0.5), q(1.8, 0.5, 0.5), q(0, 0, 0.2), '#fff');
            g.quad(q(1.8, 0.5, -0.5), q(3.7, -0.9, -0.1), q(3.7, -0.9, 0.1), q(1.8, 0.5, 0.5), '#dfe8d0');
          }
          return g.build();
        }
        const r = rng(5);
        [
          [0, 4.6, 0, 3.5],
          [1.6, 3.7, 1.2, 2.3],
        ]
          .slice(0, detail ? 2 : 1)
          .forEach(([x, y, z, R0]) => {
            const s = new T.IcosahedronGeometry(R0, 1),
              p = s.attributes.position,
              seen = {},
              cg = new Float32Array(p.count * 3),
              n = s.attributes.normal;
            for (let i = 0; i < p.count; i++) {
              const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join(),
                f = seen[k] ?? (seen[k] = 0.82 + r() * 0.36);
              p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.88, p.getZ(i) * f);
              const l = Math.hypot(p.getX(i), p.getY(i), p.getZ(i));
              n.setXYZ(i, p.getX(i) / l, p.getY(i) / l, p.getZ(i) / l);
              cg.fill(0.5 + 0.5 * smooth(-R0, R0, p.getY(i)), i * 3, i * 3 + 3);
            }
            s.setAttribute('color', new T.BufferAttribute(cg, 3));
            g.add(s, null, new T.Matrix4().makeTranslation(x, y, z));
          });
        return g.build();
      };
    const tr = dec(D.tr, Int16Array),
      /* wysokości z pomiaru: korona w skali 1 ma około 8 m */
      tall = D.trh ? dec(D.trh, Uint8Array) : null,
      n = Math.min(tr.length / 2, TREES[detail]),
      CH = 6,
      ch = {},
      pr = M.palm ? (M.desert ? 0.8 : 0.45) : 0,
      cn = M.con || 0;
    const nz = (x, z) => Math.sin(x * 0.013 + z * 0.007) * 0.5 + Math.sin(z * 0.017 - x * 0.005) * 0.5;
    // drzew są tysiące, a punktów starego owalu setki, więc dokładnie liczy się tylko drzewo z kratki obok niego
    const cellOf = (x, z) => Math.floor(x / 32) * 4096 + Math.floor(z / 32),
      byOval = new Set();
    for (const { x, z, lift } of ovals.flat(2)) {
      const r = 7.5 + 1.8 * lift,
        [u0, u1, v0, v1] = [x - r, x + r, z - r, z + r].map((v) => Math.floor(v / 32));
      for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) byOval.add(u * 4096 + v);
    }
    for (let i = 0; i < n; i++) {
      const x = tr[i * 2],
        z = tr[i * 2 + 1],
        [d, q] = near(x, z, 60);
      if (q >= 0) {
        const lat = (x - P.X[q]) * -P.TZ[q] + (z - P.Z[q]) * P.TX[q],
          sd = lat > 0 ? 1 : -1;
        if (d < BD[sdQ(sd)][q] + 2.5) continue;
        if (inLane(x, z, 4)) continue;
        if (sd === ps && isPit(q) && isPitCore(q) && d < Math.max(apron[1], laneD) + 6) continue;
        if (sd !== ps && isPitCore(q) && d < BD[sdQ(sd)][q] + 4) continue;
        if (
          (M.stands || []).some(
            ([a, b, s, rw]) =>
              s === sd && sg(q * ds) > sg(a) - 5 && sg(q * ds) < sg(b) + 5 && d < BD[sdQ(sd)][q] + rw + 8,
          )
        )
          continue;
      }
      if (
        byOval.has(cellOf(x, z)) &&
        ovals.some((rows) => rows.some((o) => Math.hypot(x - o.x, z - o.z) < 7.5 + 1.8 * o.lift))
      )
        continue;
      if (isW(x, z) || clear.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r * 0.8)) continue;
      const u = R(),
        grown = tall ? tall[i] : 0,
        kind =
          u < pr
            ? 'palm'
            : grown < 15 && R() < clamp(cn + nz(x, z) * 0.35 * (cn > 0.05 && cn < 0.95 ? 1 : 0))
              ? 'con'
              : 'a',
        key = kind + '_' + ((((x - ob[0]) / os) * CH * 2) | 0) + '_' + ((((z - ob[1]) / os) * CH * 2) | 0);
      (ch[key] = ch[key] || { kind, a: [] }).a.push([x, hB(x, z) - 0.3, z, 0.7 + R() * 0.75, R() * 6.3, R()]);
      if (tall) {
        /* zmierzone drzewo: wysokie jest smukłe, więc korona rośnie wszerz wolniej niż w górę */
        const s = clamp(grown / 8, 0.45, 2.9);
        ch[key].a.at(-1)[3] = s;
        ch[key].a.at(-1)[6] = s < 1.3 ? s : 1.3 + (s - 1.3) * 0.5;
      }
    }
    const tm = inject(
      new T.MeshStandardMaterial({ vertexColors: true, side: pr ? T.DoubleSide : T.FrontSide }),
      'aid();vec3 lf=texture2D(uN,(vW.xz+vW.y*.6)*.13).rgb;diffuseColor.rgb*=(.45+1.1*lf.g*(.6+.8*lf.r))*mix(1.,.5,uNight);gRough=1.;',
      { reveal: true, head: AID_GLSL },
    );
    sway(tm, 'tree');
    track(tm);
    /* poza profilem Niskim korony składają się z kępek liści, a palmy zostają bez zmian */
    const leafy = detail > 0;
    let lm, ld;
    if (leafy) {
      prepareLeaves();
      lm = inject(
        new T.MeshStandardMaterial({
          vertexColors: true,
          side: T.DoubleSide,
          alphaToCoverage: true,
          // bez mieszania, ale z zachowaną przezroczystością: tylko wtedy wygładzanie krawędzi obejmuje liście
          blending: T.NoBlending,
        }),
        `aid(); float cut=leafCut(vR); if(cut<.02||(vR.z<.5&&gHide>.02))discard; diffuseColor.a=clamp(cut,0.,1.);
         float lump=texture2D(uN,(vW.xz+vW.y*.6)*.021).b; vec3 leaf=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.84)*leafLight*(.82+.42*lump);
         leaf=mix(leaf,leaf*vec3(1.16,1.04,.72),smoothstep(.6,1.,leafLight)*.7); diffuseColor.rgb=leaf*mix(1.,.5,uNight); gRough=.86;`,
        // karta z drugiej strony świeci tak samo jak z przodu, bo to ta sama korona
        { reveal: true, uniforms: LEAF, head: LEAF_GLSL + AID_GLSL, normal: 'normal*=faceDirection;' },
      );
      lm.defines.LEAFY = '';
      sway(lm, 'tree');
      track(lm);
      ld = track(leafShadow());
    }
    const cr = (
        M.crown ||
        (M.con > 0.5 ? ['#3f5a36', '#4b6640', '#36502f', '#5d6e40'] : ['#4f6630', '#43592b', '#66753a', '#5b6a35'])
      ).map((c) => new T.Color(c)),
      o = new T.Object3D(),
      tc = new T.Color(),
      gs = {};
    for (const k in ch) {
      const { kind, a } = ch[k],
        cards = leafy && kind !== 'palm',
        g = gs[kind] || (gs[kind] = track(cards ? crownGeometry(kind) : mkTree(kind))),
        m = new T.InstancedMesh(g, cards ? lm : tm, a.length);
      if (cards) m.customDepthMaterial = ld;
      a.forEach(([x, y, z, s, r, c, wide = s], i) => {
        o.position.set(x, y, z);
        o.rotation.y = r;
        o.scale.set(wide, s * (0.85 + c * 0.4), wide);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        m.setColorAt(i, tc.copy(cr[((c * 97) | 0) % cr.length]).multiplyScalar(0.85 + c * 0.4));
      });
      m.castShadow = true;
      m.receiveShadow = true;
      m.computeBoundingSphere();
      G.add(m);
      disp.push(m);
    }
  }

  /* światło */
  const sun = new T.DirectionalLight(th.sun, th.sunI),
    hemi = new T.HemisphereLight(...th.hemi);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(shadow || 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.08;
  // siła cienia, patrz mood.ts
  sun.userData.shade = mood.rain ? (night ? 0.4 : 0.35) : night > 0.9 ? 0.55 : 1;
  sun.shadow.radius = shadowOf(sun.userData.shade);
  G.add(sun, sun.target, hemi);
  const env = makeEnv(renderer, trackSky(th.sky, night > 0.5, th.sunI));
  disp.push(env);
  G.traverse((o) => {
    if (o.material && o.material.isMeshStandardMaterial) o.material.envMapIntensity = th.envI;
  });
  /* zmienna pogoda: ta sama scena przechodzi od suchego światła (0) do światła ulewy (1) */
  const wetTh = THEMES[mood.night ? 'nightrain' : 'rain'],
    tint = new T.Color(),
    blend = (target, a, b, k) => target.set(a).lerp(tint.set(b), k);
  const adapt = (k) => {
    blend(sun.color, th.sun, wetTh.sun, k);
    blend(hemi.color, th.hemi[0], wetTh.hemi[0], k);
    blend(hemi.groundColor, th.hemi[1], wetTh.hemi[1], k);
    blend(U.cFog.value, th.fog, wetTh.fog, k);
    if (!M.asph) blend(U.cAsph.value, th.asph, wetTh.asph, k);
    blend(U.cGravel.value, th.gravel, wetTh.gravel, k);
    blend(U.cPaved.value, th.paved, wetTh.paved, k);
    const dry = night > 0.9 ? 0.55 : 1;
    sun.userData.shade = dry + ((night ? 0.4 : 0.35) - dry) * k;
    return { sun: th.sunI + (wetTh.sunI - th.sunI) * k, sky: th.hemi[2] + (wetTh.hemi[2] - th.hemi[2]) * k };
  };
  return {
    id,
    adapt,
    wetTh,
    P,
    D,
    M,
    G,
    th,
    line,
    sun,
    hemi,
    env: env.texture,
    floods,
    kerbs,
    tunnel: tun ? [bend(tun[0]) + tun[1], bend(tun[2]) + tun[3]] : null,
    night,
    hB,
    hAt,
    ps,
    laneW,
    laneD,
    pitWall,
    face,
    dispose() {
      disp.forEach((d) => d.dispose && d.dispose());
      // światło ma własną mapę cienia, której three.js nie zwalnia razem ze sceną
      sun.dispose();
    },
  };
}

export const reveal = U.uCar.value;
export const aid = U.uAid.value;
export const REVEAL = { uCar: U.uCar, uWay: U.uWay, uOB: U.uOB };
export const clock = U.uTime;
