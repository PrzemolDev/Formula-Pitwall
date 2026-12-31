/**
 * Noc i ulewa: wspólne światła i woda dla obu torów, bolidów i mgły wodnej.
 *
 * Reflektory są nieruchome, więc jezdnię oświetla gotowy wzór w shaderze. Tylko kilka najbliższych świateł (reflektory
 * przy kamerze i czerwone lampy bolidów) trafia do wspólnej tablicy: od niej zależą odbicia w mokrym asfalcie, światło
 * przesuwające się po lakierze i podświetlona mgła. To wyłącznie wygląd: nic stąd nie wraca do wyścigu.
 */
import * as THREE from 'three';
import type { Track } from '../../sim/track.ts';
import { WATER_CELLS, WATER_WIDTH, waterMap } from '../../sim/water.ts';

export interface Mood {
  readonly night: boolean;
  /** Ulewa przez cały wyścig. */
  readonly rain: boolean;
  /** Pogoda zmienia się w trakcie: scena zaczyna od suchej, a deszcz, chmury i wodę dostaje co klatkę (SkyView). */
  readonly changing?: boolean;
}
/** Zmienna pogoda w tej klatce, prosto z wyścigu. Widok tylko ją czyta. */
export interface SkyView {
  /** Opad i zachmurzenie, 0..1. */
  readonly rain: number;
  readonly cloud: number;
  readonly water: {
    readonly zones: number;
    readonly rain: ArrayLike<number>;
    readonly line: ArrayLike<number>;
    readonly side: ArrayLike<number>;
    at(distance: number, lateral: number): number;
    rainAt(distance: number): number;
  };
}
export const DAY: Mood = { night: false, rain: false };
export const sameMood = (a: Mood, b: Mood): boolean =>
  a.night === b.night && a.rain === b.rain && !a.changing === !b.changing;

/*
 * Ta wersja three.js nie zna siły cienia, a przy miękkich cieniach nie używa też promienia rozmycia. Promień niesie więc
 * dwie rzeczy (shadowOf): w części ułamkowej siłę, bo cień bramy w ulewie był jak w słońcu, a w całkowitej szerokość
 * krawędzi, bo pod chmurami i pod wieloma lampami cień nie jest ostry.
 */
{
  const [before, soft] = THREE.ShaderChunk.shadowmap_pars_fragment
    .replace('return shadow;', 'return mix( 1.0, shadow, clamp( fract( shadowRadius ) / 0.99, 0.0, 1.0 ) );')
    .split('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )') as [string, string];
  // te same próbki co zawsze, tylko szerzej rozstawione
  const wide = soft
    .replace('vec2( 1.0 ) / shadowMapSize', '( 1.0 + floor( shadowRadius ) * 0.02 ) / shadowMapSize')
    .replace('uv * shadowMapSize + 0.5', 'uv / texelSize + 0.5');
  THREE.ShaderChunk.shadowmap_pars_fragment = `${before}#elif defined( SHADOWMAP_TYPE_PCF_SOFT )${wide}`;
}
/** Siła cienia 0..1 i szerokość jego krawędzi, 1 to zwykła, zapisane w jednej liczbie, bo shader dostaje tylko promień. */
export const shadowOf = (strength: number, wide = 1): number =>
  Math.round((wide - 1) * 50) + Math.min(1, Math.max(0, strength)) * 0.99;
/** Szerokość półcienia (m): ostre słońce, wiele lamp w nocy albo niebo zakryte chmurami. */
const penumbra = ({ night, rain }: Mood): number => (rain ? 0.3 : night ? 0.14 : 0.03);
/** Ile razy poszerzyć krawędź cienia, gdy jeden punkt jego mapy ma tyle metrów. */
export const shadowWidth = (mood: Mood, texel: number, level: number): number =>
  1 + (Math.min(2.6, Math.max(1, penumbra(mood) / (texel * 1.5))) - 1) * level;

/** Najwięcej świateł naraz: reflektory, a po nich czerwone lampy. */
export const FLOODS = 6;
const REDS = 4;
const LIGHTS = FLOODS + REDS;

const vectors = (): THREE.Vector4[] => Array.from({ length: LIGHTS }, () => new THREE.Vector4());
/** Te same obiekty dostaje każdy shader, więc jedna zmiana działa wszędzie. */
export const MOOD = {
  uSoak: { value: 0 },
  /** Zmienna pogoda: woda na linii, woda obok niej i opad na kolejnych odcinkach toru. uFlowK: czy ta mapa działa. */
  uFlow: { value: null as THREE.DataTexture | null },
  uFlowK: { value: 0 },
  /** Jak mocno teraz pada: kółka od kropel i kaptury kibiców. W ulewie przez cały wyścig zawsze 1. */
  uFall: { value: 0 },
  uRainT: { value: 0 },
  /** x, y, z i siła. */
  uGlow: { value: vectors() },
  /** Kolor i zasięg (m) światła padającego na lakier. */
  uGlowC: { value: vectors() },
  uPud: { value: null as THREE.DataTexture | null },
  /** Kolor nieba odbity w wodzie. */
  uSheen: { value: new THREE.Color() },
  /** Obraz aut i tablic odbitych w jezdni (mirror.ts), droga z miejsca na torze do tego obrazu, siła i wysokość lustra. */
  uMirror: { value: null as THREE.Texture | null },
  uMirrorM: { value: new THREE.Matrix4() },
  uMirrorK: { value: new THREE.Vector2() },
  /** 1: lampy odbijają się w mokrym asfalcie, 0: gracz albo brak płynności je wyłącza. */
  uShine: { value: 1 },
};

/** Czerwona lampa świeci tylko do tyłu: w jej wpisie zamiast koloru jest kierunek. */
export const RED_GLSL = `
  const vec3 RED=vec3(1.,.07,.03);
  float facing(int i,vec2 way){ return smoothstep(-.25,.5,dot(way,uGlowC[i].xy)); }`;
export const MOOD_GLSL = `
  uniform float uSoak,uRainT,uFlowK,uFall; uniform sampler2D uFlow; uniform vec4 uGlow[${LIGHTS}],uGlowC[${LIGHTS}]; uniform sampler2D uPud,uMirror; uniform vec3 uSheen; uniform mat4 uMirrorM; uniform vec2 uMirrorK; uniform float uShine,uSurfK;
  ${RED_GLSL}
  /* woda w tym miejscu okrążenia; off: 0 na linii jazdy, 1 obok niej. Już cienka warstwa wyraźnie ciemni asfalt */
  float pour(float s,float off){ if(uFlowK<.5)return uSoak; vec2 q=texture2D(uFlow,vec2(s/uLen,.5)).rg; float w=mix(q.r,q.g,off); return w*(2.-w); }
  float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
  /* kałuże leżą zawsze w tych samych miejscach toru, a łagodny szum tylko lekko faluje im brzegi */
  float puddles(float s,float lat,vec2 p){
    float m=texture2D(uPud,vec2(s/uLen,lat/${WATER_WIDTH}.+.5)).r;
    if(m<.02)return 0.;
    float n=texture2D(uN,p*.07,2.5).g*.5+texture2D(uN,p*.031,1.5).b*.5;
    return smoothstep(.36,.68,m+(n-.5)*.4);
  }
  /* rozchodzące się kółka od kropel, do kilkunastu centymetrów: tylko z bliska, gdzie są większe niż piksel */
  float drops(vec2 p){
    float px=length(fwidth(p)),near=1.-smoothstep(mix(.05,.012,uSurfK),mix(.14,.045,uSurfK),px); if(near<=0.)return 0.;
    float r=0.;
    for(int k=0;k<2;k++){
      vec2 q=p*(k==0?1.15:1.9)*mix(1.,2.8,uSurfK)+float(k)*7.3,id=floor(q),f=fract(q)-.5;
      float h=rnd(id),t=fract(uRainT*(1.1+.5*h)+h*7.),d=length(f-(vec2(rnd(id+3.1),rnd(id+9.7))-.5)*.45);
      r+=(1.-smoothstep(.0,.055+px,abs(d-t*.42)))*(1.-t)*step(.2,h);
    }
    return r*near;
  }
  /* odbicia najbliższych świateł w wodzie: wydłużone ku kamerze i porwane przez fale */
  vec3 glints(vec3 P,vec2 wave,float smoothWater){
    vec3 R=reflect(normalize(P-cameraPosition),normalize(vec3(wave.x,1.,wave.y))),sum=vec3(0.);
    /* w poprzek smuga jest wąska, a w stronę kamery długa */
    vec2 tight=mix(vec2(120.,8.),vec2(420.,16.),smoothWater);
    /* drobne fale tną smugę na poprzeczne błyski, zamiast zostawiać gładką plamę */
    float px=length(fwidth(P.xz)),cut=1.-smoothstep(.05,.3,px);
    float chop=texture2D(uN,P.xz*vec2(1.7,1.7)+uRainT*vec2(.5,.37)).r*.6+texture2D(uN,P.zx*.83-uRainT*vec2(.21,.4)).r*.4; chop=mix(1.,smoothstep(.40,.64,chop)*1.9,.85*cut*uSurfK);
    for(int i=0;i<${LIGHTS};i++){
      if(uGlow[i].w<=0.)continue;
      vec3 L=uGlow[i].xyz-P; float d2=dot(L,L);
      L/=sqrt(d2); float flat_=max(length(L.xz),1e-3); vec2 l=L.xz/flat_;
      float across=R.x*l.y-R.z*l.x,along=dot(R.xz,l)-flat_;
      float a=exp(-across*across*tight.x-along*along*tight.y)*uGlow[i].w*(.35+.65*smoothWater);
      float core=exp(-across*across*tight.x*5.-along*along*tight.y*1.6)*uGlow[i].w*uSurfK;
      if(i<${FLOODS})sum+=uGlowC[i].rgb*((a*mix(1.7,.95,uSurfK)+core*2.6)*chop/(1.+d2*.00022));
      else sum+=RED*(a*facing(i,-l)/(1.+d2*.02));
    }
    /* mocne odbicie nie przepala się na białą plamę, nawet gdy w jednym miejscu spotyka się kilka lamp */
    return sum/(1.+1.9*max(sum.r,max(sum.g,sum.b)));
  }
`;

/** Światło najbliższych reflektorów i czerwonych lamp na lakierze: przesuwa się po aucie, gdy ono jedzie. */
const LIT = `
  for(int i=0;i<${LIGHTS};i++){
    if(uGlow[i].w<=0.)continue;
    vec3 toLamp=(viewMatrix*vec4(uGlow[i].xyz,1.)).xyz-geometryPosition; float d2=dot(toLamp,toLamp),reach=uGlowC[i].w*uGlowC[i].w;
    IncidentLight lamp; lamp.visible=true; lamp.direction=normalize(toLamp);
    vec2 way=-(vec4(toLamp,0.)*viewMatrix).xz;
    vec3 tone=i<${FLOODS}?uGlowC[i].rgb:RED*facing(i,way/max(length(way),.01));
    float fade=max(0.,1.-d2/(reach*9.)); lamp.color=tone*uGlow[i].w*fade*fade/(.25+d2/reach);
    RE_Direct(lamp,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
  }`;
/** Dokłada światło reflektorów do materiału bolidu, nie ruszając tego, co materiał już robi po swojemu. */
export function litByLamps<M extends THREE.MeshStandardMaterial>(m: M): M {
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.uniforms['uGlow'] = MOOD.uGlow;
    shader.uniforms['uGlowC'] = MOOD.uGlowC;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec4 uGlow[${LIGHTS}],uGlowC[${LIGHTS}];${RED_GLSL}`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${LIT}`);
  };
  m.customProgramCacheKey = () => `${key}+reflektory`;
  return m;
}

/** Odstęp masztów (m): około 52, ale na okrążeniu mieści się ich pełna liczba, więc na mecie plama światła się nie urywa. */
export const mastGap = (length: number): number => length / Math.max(1, Math.round(length / 52));

/** Światło stojące przy torze: miejsce, kolor, siła odbicia w wodzie i zasięg na lakierze. */
export interface Flood {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: readonly [number, number, number];
  readonly power: number;
  readonly reach: number;
}
/** Czerwona lampa bolidu w tej klatce. */
export interface RedLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly power: number;
  /** Kierunek świecenia, czyli do tyłu auta. */
  readonly back: readonly [x: number, z: number];
}

/**
 * Wybiera światła najbliższe punktowi, na który patrzy kamera. Siła spada do zera, zanim światło ustąpi miejsca
 * następnemu, więc nic nie przeskakuje.
 */
export function pickLights(
  floods: readonly Flood[],
  reds: readonly RedLight[],
  x: number,
  z: number,
  far: number,
): void {
  const pick = <L extends { readonly x: number; readonly z: number }>(all: readonly L[], n: number) => {
    const near: Array<{ l: L; d: number }> = [];
    for (const l of all) {
      const d = Math.hypot(l.x - x, l.z - z);
      if (near.length > n && d >= near[n]!.d) continue;
      near.push({ l, d });
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, n + 1);
    }
    const edge = near[n]?.d ?? 400;
    return near.slice(0, n).map(({ l, d }) => ({ l, w: Math.min(1, Math.max(0, (edge - d) / (edge * 0.35 + 1))) }));
  };
  const shown = 1 - far;
  const { uGlow, uGlowC } = MOOD;
  for (const v of uGlow.value) v.w = 0;
  if (shown <= 0) return;
  pick(floods, FLOODS).forEach(({ l, w }, i) => {
    uGlow.value[i]!.set(l.x, l.y, l.z, l.power * w * shown);
    uGlowC.value[i]!.set(...l.color, l.reach);
  });
  pick(reds, REDS).forEach(({ l, w }, i) => {
    uGlow.value[FLOODS + i]!.set(l.x, l.y, l.z, l.power * w * shown);
    uGlowC.value[FLOODS + i]!.set(...l.back, 0, 2.2);
  });
}

/** Ustawia wodę na torze. Bez ulewy mapa kałuż jest pusta, więc po poprzednim wyścigu nic nie zostaje. */
export function setWater(track: Track, { rain, changing = false }: Mood, sheen: string): void {
  MOOD.uPud.value?.dispose();
  const { data, rows } = rain || changing ? waterMap(track) : { data: new Uint8Array(WATER_CELLS), rows: 1 };
  // wiersze mapy idą wzdłuż toru, a tekstura ma tor w poziomie
  const turned = new Uint8Array(data.length);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < WATER_CELLS; c++) turned[c * rows + r] = data[r * WATER_CELLS + c]!;
  const t = new THREE.DataTexture(turned, rows, WATER_CELLS, THREE.RedFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  MOOD.uPud.value = t;
  MOOD.uSoak.value = MOOD.uFall.value = rain ? 1 : 0;
  MOOD.uFlowK.value = changing ? 1 : 0;
  MOOD.uSheen.value.set(sheen);
  for (const v of MOOD.uGlow.value) v.w = 0;
}

/** Zmienna pogoda: przepisuje wodę z wyścigu do małej mapy, z której korzysta jezdnia. */
export function pourWater({ water, rain }: SkyView): void {
  let map = MOOD.uFlow.value;
  if (map?.image.width !== water.zones) {
    map?.dispose();
    map = new THREE.DataTexture(new Uint8Array(water.zones * 4), water.zones, 1);
    map.wrapS = THREE.RepeatWrapping;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    MOOD.uFlow.value = map;
  }
  const data = map.image.data as unknown as Uint8Array;
  let most = 0;
  let changed = false;
  for (let k = 0; k < water.zones; k++) {
    [water.line, water.side, water.rain].forEach((part, c) => {
      const v = Math.round(part[k]! * 255);
      if (data[k * 4 + c] !== v) changed = true;
      data[k * 4 + c] = v;
    });
    most = Math.max(most, water.side[k]!, water.line[k]!);
  }
  if (changed) map.needsUpdate = true;
  // resztki wody poniżej tej granicy nie odbijają już świateł
  MOOD.uSoak.value = most > 0.03 ? most : 0;
  MOOD.uFall.value = rain;
}

/**
 * Woda na asfalcie, wspólna dla obu torów: ciemniejszy kolor z zachowaną fakturą, nierówny połysk, kałuże, kółka od
 * kropel i odbicia świateł. Oczekuje zmiennych c, s, lat, gRough, gWet i gEmi; w: ile wody jest w tym miejscu.
 */
export const soaked = (w: string): string => `
  { float w=${w};
    if(w>.004){
      float pud=puddles(s,lat,vW.xz)*w,flow=smoothstep(.30,.76,texture2D(uN,vec2(lat*.09,s*.011)).g),fine=texture2D(uN,vW.xz*.42).r;
      float film=flow*.75*w,dr=drops(vW.xz)*w*uFall;
      /* fale z wygładzonego szumu: ostry szum rwał odbicia lamp na ziarniste plamy */
      vec2 wave=(texture2D(uN,vW.xz*.31+uRainT*vec2(.21,.15),2.5).rg-.5)*(.16-.10*pud)+(texture2D(uN,vW.xz*.9-uRainT*.3,2.).gb-.5)*(.02+.05*(1.-pud));
      c*=mix(1.,.50+.12*fine,w); c=mix(c,c*.6+uSheen*.16,pud*.85);
      vec3 eye=normalize(cameraPosition-vW); float skim=.05+.95*pow(1.-clamp(eye.y,0.,1.),4.);
      c+=uSheen*skim*(film*.4+pud*.7);
      c+=uSheen*dr*(.05+.13*pud);
      gWet=max(gWet,max(w*.35,pud)); gRough=mix(gRough,mix(mix(.50,.30,film),.09,pud),w);
      if(uShine>0.)gEmi+=glints(vW,wave+dr*.05,max(pud,film*.45))*w*mix(.20+.28*film+.42*pud,.05+.42*film+.62*pud,uSurfK);
      if(uMirrorK.x>0.){
        vec4 q=uMirrorM*vec4(vW,1.); vec2 at=q.xy/q.w+wave*vec2(.10,.22)+dr*.004,down=vec2(0.,.012+.02*(1.-pud)); vec4 seen=vec4(0.);
        /* cienka warstwa wody rozciąga odbicie w pionie, a gładka kałuża prawie nie */
        for(int i=-2;i<=2;i++){ vec4 tap=texture2D(uMirror,at+down*float(i)); seen+=vec4(tap.rgb*tap.a,tap.a)*.2; }
        gEmi+=seen.rgb*uMirrorK.x*w*(1.-smoothstep(.3,.9,abs(vW.y-uMirrorK.y)))*(.12+1.1*skim)*max(pud,.22+.6*film);
      }
    }
  }`;
