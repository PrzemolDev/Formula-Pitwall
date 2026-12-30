// @ts-nocheck
/**
 * Otoczenie toru: nawierzchnia, pobocza, trybuny, boksy, drzewa i światło.
 *
 * Kod przeniesiony z zaakceptowanego prototypu wizualnego (etap 0) z drobnymi zmianami. To wyłącznie
 * dekoracja: nie wpływa na wynik wyścigu. Typy nie są tu sprawdzane, reszta gry używa tego modułu
 * przez otypowane funkcje z pliku view.ts.
 */
import * as T from 'three';
import { TEAMS } from '../teams.ts';
import { canvasTex, clamp, Geo, lerp, mod, noiseTexture, rng, smooth } from './geo.ts';
import { FX } from '../effects.ts';
import { MOOD, MOOD_GLSL, shadowOf, soaked } from './mood.ts';
import { WEAR, WEAR_GLSL, worn } from './wear.ts';
import { KERB_GLSL, Kerbs } from './kerbs.ts';
import { HALF } from './path.ts';
import { along, pitLane, uOf } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { getTrack } from '../../sim/track.ts';
import { standId } from './seats.ts';

const THEMES = {
  day: {
    sun: '#fff0d2',
    sunI: 3.5,
    sunDir: [-0.52, 0.72, 0.46],
    hemi: ['#cfe3ff', '#7d8a5a', 1.25],
    fog: '#c9d6cf',
    exposure: 1.0,
    sky: ['#7fb2e8', '#dfeaf2', '#8f9a72'],
    envI: 0.55,
    grass: '#66723c',
    grass2: '#7b8248',
    forest: '#38482a',
    far: '#556236',
    asphalt: '#6a6a6c',
    gravel: '#d2bd94',
    paved: '#77777a',
    crown: ['#4f6630', '#40562a', '#6d7a3c', '#5e6b36'],
    kerb: ['#d63a2a', '#f2eee4'],
    kerb2: '#2f7d47',
  },
};
/* ulewa w dzień, sucha noc i ulewa w nocy: te same lasy i ten sam tor, inne światło */
THEMES.rain = {
  ...THEMES.day,
  sun: '#dfe8ee',
  sunI: 0.95,
  sunDir: [-0.3, 0.9, 0.3],
  hemi: ['#b9c6d0', '#46523f', 1.75],
  fog: '#8b999f',
  exposure: 0.98,
  sky: ['#76868f', '#b4bfc5', '#47524a'],
  envI: 0.75,
  grass: '#4f6038',
  grass2: '#5d6d42',
  forest: '#2c3c28',
  far: '#43543a',
  asphalt: '#62656a',
  gravel: '#a39884',
  paved: '#666a6f',
  crown: ['#3b5230', '#30462a', '#4c5c35', '#46572f'],
};
THEMES.night = {
  ...THEMES.day,
  sun: '#e6edff',
  sunI: 1.35,
  sunDir: [-0.35, 0.85, 0.4],
  hemi: ['#5b688c', '#2b2f2a', 0.62],
  fog: '#070a12',
  exposure: 1.12,
  sky: ['#04060d', '#0c1120', '#0f1312'],
  envI: 0.62,
  asphalt: '#6a6b72',
  crown: ['#33442a', '#2a3a24', '#3f4c2c', '#384630'],
};
THEMES.nightrain = {
  ...THEMES.night,
  sunI: 1.0,
  hemi: ['#56627f', '#262b28', 0.62],
  fog: '#0a0e17',
  sky: ['#060911', '#121826', '#0f1312'],
  envI: 0.6,
  asphalt: '#64666d',
  grass: '#56643a',
  grass2: '#637044',
};
/* ---------- wspólne fragmenty shaderów ---------- */
const U = {
  uN: { value: null },
  uCan: { value: null },
  uMap: { value: null },
  uBox: { value: new T.Vector4() },
  uNight: { value: 0 },
  uWet: { value: 0 },
  ...MOOD,
  uLen: { value: 1 },
  uTime: { value: 0 },
  cGrass: { value: new T.Color() },
  cGrass2: { value: new T.Color() },
  cForest: { value: new T.Color() },
  cFar: { value: new T.Color() },
  cAsph: { value: new T.Color() },
  cGravel: { value: new T.Color() },
  cPaved: { value: new T.Color() },
  cStripe: { value: new T.Color() },
  uSun: { value: new T.Vector2() },
  uFoot: FX.walls,
  ...WEAR,
};
const GLSL = `
    uniform sampler2D uN,uCan,uMap; uniform vec4 uBox; uniform float uNight,uWet,uLen,uTime,uFoot; uniform vec3 cGrass,cGrass2,cForest,cFar,cAsph,cGravel,cPaved,cStripe;
    varying vec3 vW; varying vec4 vR; varying vec4 vQ;
    float gWet=0.,gRough=.95,gMet=0.; vec3 gEmi=vec3(0.);
    float wetAt(float s){return uWet;}
    vec3 groundCol(vec2 p){
      vec2 uv=(p-uBox.xy)/uBox.zw; vec4 m=texture2D(uMap,uv);
      vec3 a=texture2D(uN,p*.021).rgb,b=texture2D(uN,p*.0031).rgb,f=texture2D(uN,p*.23).rgb;
      vec3 f2=texture2D(uN,p*1.9).rgb; vec3 g=mix(cGrass,cGrass2,smoothstep(.35,.65,a.b))*(.52+.42*f.r+.52*f2.r)*(.8+.4*b.g);
      g=mix(g,cFar*(.8+.4*a.g),smoothstep(.45,.7,b.b)*.55);
      vec3 can=texture2D(uCan,p*.0085).rgb;
      vec3 fo=cForest*(.45+1.7*can*can)*(.75+.5*b.b);
      g=mix(g,fo,m.r);
      g=mix(g,cPaved*(.8+.35*f.r),m.g);
      float li=mix(1.,.07+1.15*m.b,uNight);
      return g*li;
    }
    /* maszty dzielą okrążenie równo, więc na linii startu światło się nie urywa */
    float pool(float s,float lat){float p=abs(fract(s/uLen*floor(uLen/52.+.5))-.5)*2.;float q=max(abs(lat)-6.,0.);return mix(1.,(.62+1.25*smoothstep(1.,.05,p))*exp(-q*q/260.)+.12,uNight);}
  `;
function inject(mat, body, extra = '') {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aR; attribute vec4 aQ; varying vec3 vW; varying vec4 vR; varying vec4 vQ;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vW=(modelMatrix*vec4(transformed,1.)).xyz; vR=aR; vQ=aQ;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL + MOOD_GLSL + WEAR_GLSL + extra)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=gRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=gEmi;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=gMet;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
          if(gWet>.02){vec3 rn=texture2D(uN,vW.xz*.35+vec2(uRainT*.13,uRainT*.09),2.5).rgb-.5;normal=normalize(normal+(viewMatrix*vec4(rn.x,0.,rn.y,0.)).xyz*.10*gWet);}`,
      );
  };
  mat.customProgramCacheKey = () => body + extra;
  return mat;
}

const ROAD = `
    float lat=vR.x,s=vR.y,line=vR.z,brk=vR.w,aw=max(fwidth(lat),.015),as=max(fwidth(s),.02);
    vec3 f=texture2D(uN,vW.xz*.42).rgb,g=texture2D(uN,vec2(lat*.07,s*.0045)).rgb,h=texture2D(uN,vW.xz*.017).rgb;
    vec3 f2=texture2D(uN,vW.xz*2.3).rgb; vec3 c=cAsph*(.66+.42*f.r+.30*f2.r)*(.78+.42*g.g)*(.86+.28*h.b);
    float patch_=step(.80,texture2D(uN,vec2(floor(s/38.)*.137,floor((lat+7.)/4.7)*.31)).r); c*=1.-.13*patch_;
    float seam=1.-smoothstep(.03,.03+aw*1.5,abs(lat-1.1)); c*=1.-.22*seam;
    float js=abs(fract(s/38.)-.5)*38.; c*=1.-.12*smoothstep(18.88,18.95,js);
    float d=lat-line,ru=exp(-d*d/3.4)*(.34+.34*brk)*(.6+.8*g.r);
    float tw=exp(-pow((abs(d)-.8)/.2,2.))*(.13+.42*brk)*smoothstep(.3,.62,g.r+.12);
    /* kulki gumy poza linią jazdy, najwięcej tam, gdzie auta hamują i skręcają */
    float mb=smoothstep(2.6,4.6,abs(d))*(.25+.75*brk)*smoothstep(.52,.72,texture2D(uN,vW.xz*4.1).r);
    gRough=.94; ${worn('uWet', 0.72, 0.34)}
    float ew=smoothstep(aw,-aw,abs(abs(lat)-${(HALF - 0.22).toFixed(2)})-.11); c=mix(c,vec3(.86,.85,.81)*(.75+.35*f.r),ew*.92);
    if(vQ.x>.5){
      float q=s>uLen*.5?s-uLen:s;
      float ck=step(.5,fract(q/1.4))==step(.5,fract(lat/1.4))?1.:0.; float inn=step(abs(lat),${(HALF - 0.35).toFixed(2)});
      c=mix(c,mix(vec3(.05),vec3(.9),ck),step(-1.4,q)*step(q,1.4)*inn);
      float gi=floor((-q-3.7)/8.),gp=mod(-q-3.7,8.),sd=mod(gi,2.)<.5?-2.7:2.7,gl=abs(lat-sd);
      float on=step(0.,gi)*step(gi,21.5);
      c=mix(c,vec3(.88),on*max(step(abs(gp-.5),.12)*step(gl,1.35),step(gp,2.4)*step(.4,gp)*step(abs(gl-1.35),.08)));
    }
    ${soaked('uWet')}
    c*=pool(s,lat); diffuseColor.rgb=c;`;
const VERGE = `
    float lat=vR.x,s=vR.y,ext=vR.z,cor=vR.w,ad=abs(lat);
    vec3 f=texture2D(uN,vW.xz*.42).rgb,h=texture2D(uN,vW.xz*.05).rgb; vec3 c=groundCol(vW.xz);
    float near_=smoothstep(26.,9.,ad);
    vec3 mow=mix(cGrass,cGrass2,(.5+.5*sin(s*.32))*.55)*(.5+.42*f.r+.6*texture2D(uN,vW.xz*1.9).r)*(.88+.24*h.g); c=mix(c,mow*mix(1.,.85,uNight),near_*.85*(1.-vQ.w));
    float e0=${HALF.toFixed(1)}+1.6,wb=(h.b-.5)*3.;
    float gr=smoothstep(e0+wb,e0+.7+wb,ad)*smoothstep(ext-3.+wb,ext-4.2+wb,ad)*smoothstep(.25,.4,vQ.x+(h.g-.5)*.15);
    vec3 gv=cGravel*(.38+.55*f.r+.62*texture2D(uN,vW.xz*2.6).r)*(.85+.3*texture2D(uN,vec2(ad*.16,s*.02)).g); c=mix(c,gv,gr);
    float pv=max(1.-smoothstep(e0-.2,e0,ad),vQ.w*(1.-smoothstep(ext-3.,ext-2.8,ad)));
    vec3 pc=cPaved*(.72+.55*f.r)*(.85+.3*h.g);
    float st=step(.5,fract((lat*.7+s)/16.))*vQ.w*smoothstep(e0,e0+1.,ad); pc=mix(pc,cStripe*(.7+.5*f.r),st*.5*smoothstep(.2,.5,cor));
    c=mix(c,pc,pv*max(vQ.z,vQ.w));
    float pp=pv*max(vQ.z,vQ.w); gRough=.97; c*=mix(1.,.76,uWet*(1.-pp)); ${soaked('uWet*pp')}
    /* pod bandą asfalt i trawa widzą mniej nieba: ciemny pas przy samej podstawie i lekki kawałek dalej */
    float gap=abs(ad-vQ.y); c*=1.-uFoot*(.42*exp(-gap/.28)+.2*exp(-gap/1.1))*(1.-.35*uNight);
    c*=mix(1.,mix(pool(s,lat)*.9,1.,smoothstep(ext-14.,ext-1.,ad)),uNight); diffuseColor.rgb=c;`;
const TERRAIN = `vec3 c=groundCol(vW.xz); diffuseColor.rgb=c*mix(1.,.8,uWet);`;

const mkMat = (body, po, o = {}) =>
  inject(
    new T.MeshStandardMaterial({
      side: T.DoubleSide,
      roughness: 1,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: po,
      polygonOffsetUnits: po * 4,
      ...o,
    }),
    body,
  );

/* wstęga wzdłuż toru; cols(i) → [[d, h], ...], attrs(i, d) → [aR, aQ] */
function ribbon(P, i0, count, cols, attrs, step = 1) {
  const pos = [],
    R = [],
    Q = [],
    idx = [];
  let m = 0,
    rows = 0,
    rev = false;
  for (let k = 0; k <= count; k += step) {
    const i = mod(i0 + k, P.N),
      c = cols(i, k);
    m = c.length;
    rows++;
    rev = c[0][0] > c[m - 1][0];
    for (const [d, h = 0] of c) {
      pos.push(P.X[i] - P.TZ[i] * d, P.Y[i] + h, P.Z[i] + P.TX[i] * d);
      const [r, q] = attrs(i, d, (i0 + k) * P.ds, k);
      R.push(...r);
      Q.push(...q);
    }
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
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

/* ---------- tekstury otoczenia ---------- */
function sharedTextures() {
  if (U.uN.value) return;
  U.uN.value = noiseTexture(256);
  U.uCan.value = canvasTex(
    512,
    512,
    (x, w) => {
      // korony drzew widziane z góry, powtarzalne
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
const crowdTex = (night) =>
  canvasTex(
    1024,
    256,
    (x, w, h) => {
      const r = rng(11),
        cols = [
          '#e8e4da',
          '#c8402f',
          '#e2b53c',
          '#3b6ea8',
          '#2c2f36',
          '#8a93a0',
          '#f4f1ea',
          '#d9793a',
          '#4d8a5d',
          '#c8402f',
          '#e8e4da',
        ],
        skin = ['#e0b592', '#c98f68', '#8d5a3c', '#efcaa9'];
      x.fillStyle = night ? '#23252c' : '#6b6d72';
      x.fillRect(0, 0, w, h);
      for (let row = 0; row < 8; row++)
        for (let k = 0; k < 64; k++) {
          if (r() < 0.1) continue;
          const X = k * 16 + 2 + r() * 3,
            Y = row * 32 + 8 + r() * 3;
          x.fillStyle = 'rgba(0,0,0,.35)';
          x.fillRect(X + 2, Y + 4, 13, 19);
          x.fillStyle = cols[(r() * cols.length) | 0];
          x.beginPath();
          x.ellipse(X + 6, Y + 13, 6.5, 8, 0, 0, 7);
          x.fill();
          x.fillStyle = skin[(r() * 4) | 0];
          x.beginPath();
          x.arc(X + 6, Y + 6, 4.2, 0, 7);
          x.fill();
          if (r() < 0.6) {
            x.fillStyle = ['#2a2320', '#5c3c22', '#c8402f', '#ece8df', '#2f4c7a'][(r() * 5) | 0];
            x.beginPath();
            x.arc(X + 6, Y + 4.8, 4, 3.1, 6.3);
            x.fill();
          }
        }
    },
    { repeat: true },
  );
const BR = [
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
        const b = BR[i % BR.length];
        x.fillStyle = b[1];
        x.fillRect(i * bw, 0, bw, h);
        x.fillStyle = b[2];
        x.font = `800 ${h * 0.62}px "Archivo Variable",Arial,sans-serif`;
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

/* ---------- cały świat toru ---------- */
export function buildWorld(P, quality, renderer, { night, rain }) {
  sharedTextures();
  const id = P.id,
    hi = quality.trees > 3000,
    cfg = P.cfg,
    theme = night ? (rain ? 'nightrain' : 'night') : rain ? 'rain' : 'day',
    th = THEMES[theme],
    G = new T.Group(),
    R = rng(id.length * 97 + 5);
  /* reflektory i światła garaży: z nich biorą się odbicia w wodzie i światło na lakierze */
  const floods = [];
  /* aleja z danych toru: tą samą drogą jadą auta w symulacji, więc garaże i mur stoją przy niej, a nie obok */
  const lane = pitLane(getTrack(id)),
    pitS0 = lane.s[0],
    pitS1 = lane.s[lane.n - 1],
    pitLat = (s) => along(lane, lane.lateral, uOf(lane, s > P.len / 2 ? s - P.len : s)),
    stalls = lane.stalls.map((u) => along(lane, lane.s, u)),
    stallGap = (stalls[10] - stalls[0]) / 10,
    garage0 = stalls[0] - stallGap / 2,
    garage1 = stalls[10] + stallGap / 2,
    pitMid = pitLat(stalls[5]),
    stallLat = pitMid + PIT.stall,
    garageLat = pitMid + PIT.garages;
  const disp = [],
    track = (o) => {
      disp.push(o);
      return o;
    };
  const M = 620,
    box = P.box,
    bx = box.x0 - M,
    bz = box.z0 - M,
    bw = box.x1 - box.x0 + 2 * M,
    bh = box.z1 - box.z0 + 2 * M;
  U.uBox.value.set(bx, bz, bw, bh);
  U.uLen.value = P.len;
  U.uNight.value = night ? 1 : 0;
  U.uWet.value = rain ? 1 : 0;
  U.cGrass.value.set(th.grass);
  U.cGrass2.value.set(th.grass2);
  U.cForest.value.set(th.forest);
  U.cFar.value.set(th.far);
  U.cAsph.value.set(th.asphalt);
  U.cGravel.value.set(th.gravel);
  U.cPaved.value.set(th.paved);
  U.cStripe.value.set(id === 'bahrain' ? '#3a6f96' : '#b9402f');

  /* gęstość lasu */
  const nz = (() => {
    const r = rng(id.charCodeAt(0)),
      g = Array.from({ length: 1024 }, r),
      at = (a, b) => g[(b & 31) * 32 + (a & 31)];
    return (x, z, sc) => {
      x = x / sc + 100;
      z = z / sc + 100;
      const i = Math.floor(x),
        j = Math.floor(z),
        u = smooth(0, 1, x - i),
        v = smooth(0, 1, z - j);
      return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
    };
  })();
  const S = 256,
    dist = new Float32Array(S * S),
    DI = new Uint16Array(S * S);
  for (let b = 0; b < S; b++)
    for (let a = 0; a < S; a++) {
      const [d, i] = P.near(bx + ((a + 0.5) / S) * bw, bz + ((b + 0.5) / S) * bh, 12);
      dist[b * S + a] = d;
      DI[b * S + a] = i;
    }
  const distAt = (x, z) =>
    dist[clamp((((z - bz) / bh) * S) | 0, 0, S - 1) * S + clamp((((x - bx) / bw) * S) | 0, 0, S - 1)];
  const thr = 0.44,
    forest = (x, z, d) =>
      smooth(thr, thr + 0.1, nz(x, z, 210) * 0.65 + nz(x, z, 70) * 0.35 + smooth(90, 420, d) * 0.1) * smooth(40, 62, d);
  /* mapa regionów: R las, G utwardzone, B światło */
  const mapT = track(
    canvasTex(
      1024,
      1024,
      (x, w) => {
        const sm = document.createElement('canvas');
        sm.width = sm.height = S;
        const sx = sm.getContext('2d'),
          im = sx.createImageData(S, S);
        for (let b = 0; b < S; b++)
          for (let a = 0; a < S; a++) {
            const q = b * S + a,
              wx = bx + ((a + 0.5) / S) * bw,
              wz = bz + ((b + 0.5) / S) * bh,
              d = dist[q],
              ed = Math.min(a, b, S - 1 - a, S - 1 - b);
            im.data[q * 4] = 255 * Math.max(forest(wx, wz, d), smooth(20, 3, ed));
            im.data[q * 4 + 1] = 0;
            im.data[q * 4 + 2] = 255 * (night ? Math.exp(-d / 75) * 0.8 : 0);
            im.data[q * 4 + 3] = 255;
          }
        sx.putImageData(im, 0, 0);
        x.imageSmoothingQuality = 'high';
        x.drawImage(sm, 0, 0, w, w);
        x.globalCompositeOperation = 'lighter';
        x.lineJoin = x.lineCap = 'round';
        x.strokeStyle = 'rgb(0,255,0)';
        const X = (v) => ((v - bx) / bw) * w,
          Z = (v) => ((v - bz) / bh) * w,
          u = w / bw;
        /* drogi serwisowe i parking za padokiem */
        for (const side of [1, -1]) {
          x.lineWidth = 5.5 * u;
          x.beginPath();
          for (let i = 0; i < P.N; i += 6) {
            const e = P.EXT[side > 0 ? 1 : 0][i];
            if (e < 44) {
              x.stroke();
              x.beginPath();
              continue;
            }
            const q = P.at(i * P.ds, side * 58);
            x.lineTo(X(q.x), Z(q.z));
          }
          x.stroke();
        }
        x.fillStyle = 'rgb(0,255,0)';
        const a0 = P.len + garage0 - 32,
          a1 = P.len + garage1 + 32;
        x.beginPath();
        for (let s = a0; s <= a1; s += 20) {
          const q = P.at(s, 30);
          x.lineTo(X(q.x), Z(q.z));
        }
        for (let s = a1; s >= a0; s -= 20) {
          const q = P.at(s, id === 'spa' ? 88 : 118);
          x.lineTo(X(q.x), Z(q.z));
        }
        x.fill();
      },
      { linear: true },
    ),
  );
  mapT.flipY = false;
  mapT.needsUpdate = true;
  U.uMap.value = mapT;

  /* teren */
  const TN = cfg.elev ? 110 : 2,
    hN = new Float32Array((TN + 1) ** 2);
  if (cfg.elev)
    for (let b = 0; b <= TN; b++)
      for (let a = 0; a <= TN; a++) {
        const x = bx + (a / TN) * bw,
          z = bz + (b / TN) * bh;
        let sw = 0,
          sy = 0,
          dm = 1e9;
        for (let i = 0; i < P.N; i += 16) {
          const d2 = (P.X[i] - x) ** 2 + (P.Z[i] - z) ** 2,
            w = 1 / (d2 + 500) ** 1.6;
          sw += w;
          sy += w * P.Y[i];
          if (d2 < dm) dm = d2;
        }
        dm = Math.sqrt(dm);
        hN[b * (TN + 1) + a] = sy / sw - 9 * smooth(110, 45, dm) + smooth(120, 600, dm) * (nz(x, z, 300) * 46 - 8);
      }
  const heightAt = (x, z) => {
    if (!cfg.elev) return 0;
    const d = distAt(x, z);
    if (d < 48) return P.Y[P.near(x, z, 16)[1]];
    const fx = clamp(((x - bx) / bw) * TN, 0, TN - 0.001),
      fz = clamp(((z - bz) / bh) * TN, 0, TN - 0.001),
      i = fx | 0,
      j = fz | 0,
      u = fx - i,
      v = fz - j,
      h = (a, b) => hN[b * (TN + 1) + a];
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  };
  const tg = track(new T.PlaneGeometry(1, 1, TN, TN));
  {
    const p = tg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = i % (TN + 1),
        b = (i / (TN + 1)) | 0;
      p.setXYZ(i, bx + (a / TN) * bw, cfg.elev ? hN[b * (TN + 1) + a] - 0.5 : -0.06, bz + (b / TN) * bh);
    }
    tg.computeVertexNormals();
    const n = tg.attributes.normal;
    for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  }
  for (const [k, n] of [
    ['aR', 4],
    ['aQ', 4],
  ])
    tg.setAttribute(k, new T.Float32BufferAttribute(new Float32Array(tg.attributes.position.count * n), n));
  const add = (g, m, o = {}) => {
    const e = new T.Mesh(track(g), m);
    e.receiveShadow = true;
    e.castShadow = !!o.cast;
    e.renderOrder = o.order || 0;
    e.frustumCulled = o.cull !== false;
    G.add(e);
    track(m);
    return e;
  };
  add(tg, mkMat(TERRAIN, 0), { cull: false });
  {
    /* horyzont poza mapą */ const g = new T.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2);
    for (const k of ['aR', 'aQ']) g.setAttribute(k, new T.Float32BufferAttribute(new Float32Array(16), 4));
    const e = add(g, mkMat(TERRAIN, 3), { cull: false });
    e.position.set((box.x0 + box.x1) / 2, cfg.elev ? -80 : -1, (box.z0 + box.z1) / 2);
    e.renderOrder = -1;
  }
  /* uproszczona nitka dla widoku całego toru: grubsza linia, sektor z deszczem i flagą */
  let line;
  {
    const n = P.N,
      pos = new Float32Array(n * 6 + 6),
      an = new Float32Array(n * 9 + 9),
      idx = [];
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      for (let j = 0; j < 2; j++) {
        const q = k * 2 + j,
          sd = j ? 1 : -1;
        pos.set([P.X[i], P.Y[i] + 0.4, P.Z[i]], q * 3);
        an.set([-P.TZ[i] * sd, P.TX[i] * sd, k * P.ds], q * 3);
      }
      if (k < n) {
        const q = k * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    const g = track(new T.BufferGeometry());
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aN', new T.BufferAttribute(an, 3));
    g.setIndex(idx);
    const c0 = new T.Color(night ? '#e6ebf5' : '#fbf9f3');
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
            uC: { value: c0 },
            uFlag: { value: Array.from({ length: 4 }, () => new T.Vector3(0, 0, 0)) },
            uFC: { value: new T.Color('#f3c92b') },
            uLen: U.uLen,
            uWet: U.uWet,
          },
          vertexShader:
            'attribute vec3 aN;uniform float uW;varying float vS,vD;void main(){vS=aN.z;vD=dot(aN.xy,aN.xy)>0.?1.:0.;vec3 p=position+vec3(aN.x,0.,aN.y)*uW;vD=mod(float(gl_VertexID),2.)*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
          fragmentShader: `uniform vec3 uC,uFC,uFlag[4];uniform float uA,uLen;varying float vS,vD;float reg(vec3 r){float d=abs(vS-r.x);d=min(d,uLen-d);return r.z*(1.-smoothstep(r.y*.85,r.y,d));}void main(){float a=abs(vD);vec3 c=uC;c=mix(c,uFC,max(max(reg(uFlag[0]),reg(uFlag[1])),max(reg(uFlag[2]),reg(uFlag[3]))));float sf=min(vS,uLen-vS)<14.?1.:0.;c=mix(c,vec3(.9,.09,.03),sf);c=mix(c,vec3(.02),smoothstep(.62,.72,a));gl_FragColor=vec4(linearToOutputTexel(vec4(c,1.)).rgb,uA*smoothstep(1.,.92,a));}`,
        }),
      ),
    );
    line.renderOrder = 15;
    line.frustumCulled = false;
    line.visible = false;
    G.add(line);
  }

  /* pobocza: żwir na zewnątrz zakrętów, asfaltowe strefy w Bahrainie */
  const corn = (i) => smooth(0.0035, 0.011, Math.abs(P.KS[i]));
  const isPit = (i) => {
    const s = i * P.ds;
    return s > cfg.pitIn || s < cfg.pitOut;
  };
  /* odległość bandy od osi toru */
  const barD = (i, side) => {
    const E = P.EXT[side > 0 ? 1 : 0][i];
    let out = 0;
    for (const o of [-24, -12, 0, 12]) out = Math.max(out, smooth(0.0022, 0.009, -P.KS[mod(i + o, P.N)] * side));
    out = Math.max(out, P.BR[mod(i - 10, P.N)] * 0.9);
    return Math.min(E - 2, lerp(HALF + 6.5, 44, out));
  };
  const BD = [-1, 1].map((side) => {
    const A = Float32Array.from({ length: P.N }, (_, i) => barD(i, side));
    return A.map((_, i) => {
      let v = 0;
      for (let k = -8; k <= 8; k++) v += A[mod(i + k, P.N)];
      return v / 17;
    });
  });
  P.BD = BD;
  /* banda stoi wszędzie poza aleją, miejscami bez pobocza i wnętrzem ciasnych łuków, gdzie zwinęłaby się w ostry klin tuż
     przy tarce */
  const standing = (i, side) => {
    if (side > 0 && isPit(i)) return false;
    if (P.EXT[side > 0 ? 1 : 0][i] < 13) return false;
    let tight = 0;
    for (let k = -9; k <= 9; k++) tight = Math.max(tight, P.K[mod(i + k, P.N)] * side * BD[side > 0 ? 1 : 0][i]);
    return tight <= 0.62;
  };
  for (const side of [-1, 1]) {
    const E = P.EXT[side > 0 ? 1 : 0];
    const cols = (i) => {
      const e = E[i],
        a = [HALF - 0.4, HALF + 2, HALF + 7, HALF + 15, Math.max(HALF + 17, e * 0.8), Math.max(HALF + 19, e)].map(
          (d) => [Math.min(d, e) * side, 0],
        );
      a.push([(e + 3) * side, cfg.elev ? -11 : -0.1]);
      return a;
    };
    // s nie zawija się na ostatnim polu: inaczej całe koszenie i światło z okrążenia mieściło się w prążkach na 5 metrach
    const at = (i, d, s, k) => {
      let go = 0;
      for (const o of [0, -10, -20, 10]) go = Math.max(go, smooth(0.0028, 0.008, -P.KS[mod(i + o, P.N)] * side));
      go = Math.max(go, 0.75 * P.BR[mod(i - 8, P.N)] * smooth(0.002, 0.006, Math.abs(P.KS[mod(i + 24, P.N)])));
      const pit = side > 0 && isPit(i) ? 1 : 0;
      return [
        [d, k * P.ds, E[i], corn(i)],
        [pit ? 0 : go, standing(i, side) ? BD[side > 0 ? 1 : 0][i] : 99, pit ? 1 : Math.max(0.0, corn(i)), 0],
      ];
    };
    add(ribbon(P, 0, P.N, cols, at), mkMat(VERGE, -1), { order: 1, cull: false });
  }
  /* jezdnia */
  const lats = [-HALF, -4, -1.5, 1.5, 4, HALF];
  const roadAt = (i, d, s) => [
    [d, i * P.ds, P.RL[i], P.BR[i]],
    [i * P.ds > P.len - 200 || i * P.ds < 6 ? 1 : 0, 0, 0, 0],
  ];
  /* wstęga dzielona na pół długości, aby współrzędna s nie zawijała się na jednym trójkącie */
  const roadM = mkMat(ROAD, -3),
    rg = ribbon(
      P,
      0,
      P.N,
      () => lats.map((d) => [d, 0.02]),
      (i, d, s, k) => [
        [d, k * P.ds, P.RL[i], P.BR[i]],
        [k * P.ds > P.len - 200 || k * P.ds < 8 ? 1 : 0, 0, 0, 0],
      ],
    );
  const road = add(rg, roadM, { order: 3, cull: false });

  /* aleja serwisowa */
  const taper = (q) => Math.min(smooth(pitS0, pitS0 + 70, q), smooth(pitS1, pitS1 - 70, q));
  const PIT_GROUND = `float lat=vR.x,s=vR.y;vec3 f=texture2D(uN,vW.xz*.42).rgb,h=texture2D(uN,vW.xz*.05).rgb;vec3 c=cPaved*(.72+.5*f.r)*(.85+.3*h.g);float aw=max(fwidth(lat),.02);
      c=mix(c,vec3(.88),(1.-smoothstep(.09,.09+aw,abs(abs(lat)-3.6)))*.9); gRough=.93;${soaked('uWet')}c*=pool(s,lat)*mix(1.,1.15,uNight);diffuseColor.rgb=c;`;
  {
    const n = Math.round((pitS1 - pitS0) / P.ds),
      i0 = Math.round(pitS0 / P.ds);
    add(
      ribbon(
        P,
        i0,
        n,
        (i, k) => {
          const c = pitLat(pitS0 + k * P.ds),
            L = Math.max(HALF - 0.1, c - 3.9),
            Rr = lerp(HALF, c + 3.9, taper(pitS0 + k * P.ds));
          return [0, 0.33, 0.66, 1].map((t) => [lerp(L, Rr, t), 0.03]);
        },
        (i, d, s, k) => [
          [d - pitLat(pitS0 + k * P.ds), k * P.ds, i * P.ds, 0],
          [0, 0, 0, 0],
        ],
      ),
      mkMat(PIT_GROUND, -4),
      { order: 4 },
    );
    /* stanowiska przed garażami */
    const b0 = Math.round((garage0 - 4) / P.ds),
      bn = Math.round((garage1 - garage0 + 8) / P.ds);
    add(
      ribbon(
        P,
        b0,
        bn,
        () => [
          [pitMid + 2.6, 0.03],
          [garageLat, 0.03],
        ],
        (i, d, s, k) => [
          [d, k * P.ds, i * P.ds, 0],
          [0, 0, 0, 0],
        ],
      ),
      mkMat(
        `float s=vR.y,lat=vR.x;vec3 f=texture2D(uN,vW.xz*.42).rgb;vec3 c=cPaved*(.9+.4*f.r)*1.25;gRough=.9;{float s=vR.z;${soaked('uWet')}}c*=1.-uFoot*(.4*exp(-max(0.,${garageLat.toFixed(2)}-lat)/.35)+.22*exp(-max(0.,${garageLat.toFixed(2)}-lat)/1.4));c*=mix(1.,1.2,uNight);diffuseColor.rgb=c;`,
        -5,
      ),
      { order: 5 },
    );
  }

  /* tarki */
  const kerbs = new Kerbs(P.N, P.ds);
  {
    const g = new Geo(),
      kr = [new T.Color(th.kerb[0]), new T.Color(th.kerb[1])],
      seg = Math.max(1, Math.round(2.5 / P.ds));
    for (let i = 0; i < P.N; i += seg)
      for (const side of [-1, 1]) {
        const inn = P.K[i] * side > 0.0045,
          out = -P.KS[mod(i - 14, P.N)] * side > 0.0055 || -P.KS[mod(i + 18, P.N)] * side > 0.008;
        if (!inn && !out) continue;
        if (side > 0 && isPit(i) && Math.abs(P.KS[i]) < 0.004) continue;
        const w = inn ? 1.5 : 1.25,
          u = i / seg,
          a = i * P.ds,
          b = a + seg * P.ds,
          c = kr[((i / seg) | 0) % 2],
          h = 0.09,
          A = P.at(a, side * (HALF - 0.05), 0.03),
          B = P.at(b, side * (HALF - 0.05), 0.03),
          C = P.at(b, side * (HALF + w), h),
          D = P.at(a, side * (HALF + w), h);
        kerbs.add(i, seg, side, w, inn ? 1.1 : 0);
        /* farba ściera się nierówno, najmocniej przy samej jezdni */
        const worn = 0.74 + 0.26 * nz(A.x, A.z, 9),
          m1 = P.at(a, side * (HALF + 0.4), 0.05),
          m2 = P.at(b, side * (HALF + 0.4), 0.05);
        g.quad(
          [A.x, A.y, A.z],
          [B.x, B.y, B.z],
          [m2.x, m2.y, m2.z],
          [m1.x, m1.y, m1.z],
          c.clone().multiplyScalar(worn * 0.72),
          [u, 0, u + 1, 0, u + 1, 0.3, u, 0.3],
        );
        g.quad(
          [m1.x, m1.y, m1.z],
          [m2.x, m2.y, m2.z],
          [C.x, C.y, C.z],
          [D.x, D.y, D.z],
          c.clone().multiplyScalar(worn),
          [u, 0.3, u + 1, 0.3, u + 1, 1, u, 1],
        );
        if (inn) {
          const w2 = w + 1.1,
            E = P.at(b, side * (HALF + w2), 0.05),
            F = P.at(a, side * (HALF + w2), 0.05);
          g.quad([D.x, D.y, D.z], [C.x, C.y, C.z], [E.x, E.y, E.z], [F.x, F.y, F.z], th.kerb2, [
            ...[u, 0.6, u + 1, 0.6, u + 1, 1, u, 1],
          ]);
        }
      }
    const m = new T.MeshStandardMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -24,
    });
    m.defines = { ...m.defines, USE_UV: '' };
    add(g.build(), inject(m, `${KERB_GLSL} gRough=${rain ? '.32' : '.75'};`), { order: 6 });
  }

  /* bariery z reklamami, opony ochronne, siatki; rails: ich odcinki dla szczegółów z trackside/barriers.ts */
  const rails = (P.rails = []);
  const solid = new Geo(),
    ads = new Geo(),
    lit = new Geo(),
    roofs = new Geo();
  // reklamy powtarzają się całą liczbę razy, a ostatni odcinek kończy się dokładnie na linii startu
  const adLen = (P.N * P.ds) / Math.round((P.N * P.ds) / 64);
  const st = 3,
    wallC = ['#d9dadb', '#c3c6c9'];
  for (let i = 0; i < P.N; i += st)
    for (const side of [-1, 1]) {
      if (!standing(i, side)) continue;
      const B = BD[side > 0 ? 1 : 0],
        a = i * P.ds,
        step = Math.min(st, P.N - i),
        b = a + step * P.ds,
        d0 = B[i] * side,
        d1 = B[(i + step) % P.N] * side;
      const q = (s, d, h) => {
          const r = P.at(s, d, h);
          return [r.x, r.y, r.z];
        },
        H = 1.15,
        tk = 0.5 * side,
        len = (step * P.ds) / adLen;
      const u0 = (a / adLen) % 1,
        u = side > 0 ? [-u0, 0, -u0 - len, 0, -u0 - len, 1, -u0, 1] : [u0, 0, u0 + len, 0, u0 + len, 1, u0, 1];
      const corner = corn(i) > 0.3 || P.BR[i] > 0.3;
      (corner ? solid : ads).quad(
        q(a, d0, 0),
        q(b, d1, 0),
        q(b, d1, H),
        q(a, d0, H),
        corner ? (((i / st) | 0) % 4 < 2 ? th.kerb[0] : '#f0ede6') : '#fff',
        side > 0 ? u : u,
      );
      /* z góry: przed zakrętem pas osłony i trzy rzędy opon, a na prostych sam mur; z tyłu zawsze ściana */
      const rows = corner ? [0.5, 1.3, 2.1, 2.9] : [1];
      let from = 0;
      rows.forEach((to, r) => {
        const color = !corner
          ? wallC[((i / st) | 0) % 2]
          : r === 0
            ? ((i / st) | 0) % 4 < 2
              ? th.kerb[0]
              : '#f0ede6'
            : (r + ((i / st) | 0)) % 2
              ? '#33353a'
              : '#232528';
        solid.quad(
          q(a, d0 + tk * from, H),
          q(b, d1 + tk * from, H),
          q(b, d1 + tk * to, H),
          q(a, d0 + tk * to, H),
          color,
        );
        from = to;
      });
      solid.quad(
        q(a, d0 + tk * from, 0),
        q(b, d1 + tk * from, 0),
        q(b, d1 + tk * from, H),
        q(a, d0 + tk * from, H),
        corner ? '#1d1f22' : '#a7aaae',
      );
      rails.push({
        front: [q(a, d0, 0), q(b, d1, 0)],
        back: [q(a, d0 + tk * from, 0), q(b, d1 + tk * from, 0)],
        height: H,
        corner,
        net: false,
      });
    }
  const adM = new T.MeshStandardMaterial({
    map: track(adTex()),
    roughness: 0.6,
    side: T.DoubleSide,
    emissive: '#fff',
    emissiveIntensity: night ? 0.22 : 0,
  });
  adM.emissiveMap = adM.map;

  /* trybuny */
  const crowd = new Geo(),
    steps = new Geo(),
    seats = [];
  cfg.stands.forEach(([s0, s1, side, rows], si) => {
    const n = Math.max(3, Math.round((s1 - s0) / 9)),
      base =
        Math.max(...Array.from({ length: n + 1 }, (_, k) => BD[side > 0 ? 1 : 0][P.idx(lerp(s0, s1, k / n))[0]])) + 5,
      dep = 1.05,
      ris = 0.62;
    const q = (s, d, h) => {
      const r = P.at(s, d * side, h);
      return [r.x, r.y, r.z];
    };
    const at = P.at((s0 + s1) / 2),
      stand = {
        id: standId(s0, s1, side, P.len),
        ...{ side, s: [s0, s1], rows: [], face: [at.tz * side, -at.tx * side], roof: rows > 8 },
      };
    seats.push(stand);
    for (let k = 0; k < n; k++) {
      const a = lerp(s0, s1, k / n) + 0.15,
        b = lerp(s0, s1, (k + 1) / n) - 0.15,
        u0 = (a / 26) % 1,
        u1 = u0 + (b - a) / 26;
      for (let r = 0; r < rows; r++) {
        const d = base + r * dep,
          h = 1.6 + r * ris,
          v = (r % 8) / 8;
        crowd.quad(q(a, d, h), q(b, d, h), q(b, d + dep, h), q(a, d + dep, h), '#fff', [
          u0,
          v,
          u1,
          v,
          u1,
          v + 0.125,
          u0,
          v + 0.125,
        ]);
        stand.rows.push({ a: q(a, d + dep / 2, h), b: q(b, d + dep / 2, h), aisles: [] });
        steps.quad(q(a, d, h - ris), q(b, d, h - ris), q(b, d, h), q(a, d, h), '#8d9096');
      }
      const D = base + rows * dep,
        HH = 1.6 + rows * ris;
      steps.quad(q(a, D, -1), q(b, D, -1), q(b, D, HH + 1.1), q(a, D, HH + 1.1), '#b9bcc0');
      steps.quad(q(a, base, -1), q(b, base, -1), q(b, base, 1.6), q(a, base, 1.6), si % 2 ? '#2b2d31' : '#c5402d');
      if (rows > 8) {
        const rh = HH + 5.2;
        roofs.quad(
          q(a, base + rows * dep * 0.42, rh + 1.1),
          q(b, base + rows * dep * 0.42, rh + 1.1),
          q(b, D + 1.5, rh),
          q(a, D + 1.5, rh),
          k % 2 ? '#eceae4' : '#dedcd5',
        );
        roofs.quad(
          q(a, base + rows * dep * 0.42, rh + 0.6),
          q(b, base + rows * dep * 0.42, rh + 0.6),
          q(b, base + rows * dep * 0.42, rh + 1.1),
          q(a, base + rows * dep * 0.42, rh + 1.1),
          si % 2 ? '#c5402d' : '#23252a',
        );
        const p = P.at(a, side * (D + 0.4), 0);
        solid.tube([p.x, p.y, p.z], [p.x, p.y + rh, p.z], 0.22, '#7c8087', 5);
      }
      /* flagi */
      if (k % 2 === 0) {
        const p = P.at((a + b) / 2, side * (D + 0.6), 0),
          f = P.at((a + b) / 2 + 2.6, side * (D + 0.6), 0),
          hh = HH + (rows > 8 ? 8.5 : 4);
        solid.tube([p.x, p.y, p.z], [p.x, p.y + hh + 1.6, p.z], 0.07, '#e6e6e6', 4);
        solid.quad(
          [p.x, p.y + hh, p.z],
          [f.x, f.y + hh - 0.2, f.z],
          [f.x + 0.4, f.y + hh + 1.4, f.z + 0.3],
          [p.x, p.y + hh + 1.6, p.z],
          ['#e5402a', '#f2cf2e', '#1f6fb5', '#f4f1ea', '#0f7f7a'][((k / 2 + si) % 5) | 0],
        );
      }
    }
  });
  P.stands = seats;
  const crowdM = new T.MeshStandardMaterial({
    map: track(crowdTex(night)),
    roughness: 1,
    side: T.DoubleSide,
    emissive: night ? '#667' : '#000',
    emissiveIntensity: 0.25,
  });
  P.crowd = crowd.p.length ? add(crowd.build(), crowdM) : null;
  add(steps.build(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: T.DoubleSide }), {
    cast: true,
  });
  add(roofs.build(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: T.DoubleSide }), {
    cast: true,
  });

  /* budynek boksów, padok */
  const TE = TEAMS,
    ang = (p) => Math.atan2(-p.tz, p.tx),
    parts = 3;
  for (let k = 0; k < 11; k++) {
    /* garaż zajmuje pół drogi do sąsiadów, bo odstępy stanowisk nie są równe */
    const from = k ? (stalls[k - 1] + stalls[k]) / 2 : garage0,
      to = k < 10 ? (stalls[k] + stalls[k + 1]) / 2 : garage1,
      gw = to - from;
    for (let h = 0; h < parts; h++) {
      const s = from + ((h + 0.5) * gw) / parts,
        middle = h === 1,
        t = TE[k],
        p = P.at(s, garageLat + 5.8, 0),
        a = ang(p),
        f = P.at(s, garageLat + 0.15, 0),
        W = gw / parts - 0.25;
      solid.box(p.x, p.y, p.z, gw / parts, 4.6, 11.4, a, '#d8d7d2', '#b9bab8');
      lit.box(f.x, f.y, f.z, W - 0.7, 3.3, 0.3, a, night ? '#8f8163' : rain ? '#d9ccae' : '#6d6a62');
      solid.box(f.x, f.y + 3.4, f.z, W, 1.1, 0.7, a, t.c1);
      const u = P.at(s, garageLat + 7.3, 4.6);
      solid.box(u.x, u.y, u.z, gw / parts, 3.4, 8.4, a, h % 2 ? '#2c2e33' : '#33363c', '#e2e1db');
      const gl = P.at(s, garageLat + 3, 5);
      lit.box(gl.x, gl.y, gl.z, W, 2.3, 0.2, a, night ? '#ffd993' : '#8fb0c4');
      const ro = P.at(s, garageLat + 7.8 + (k % 3), 8);
      solid.box(ro.x, ro.y, ro.z, 2.4, 1.1, 1.8, a, '#9da1a5');
      if (middle) {
        const r2 = P.at(s + 1, garageLat + 5, 8);
        solid.box(r2.x, r2.y, r2.z, 4.8, 0.12, 1.4, a, t.c1);
      }
      /* stanowisko dowodzenia na murku */
      if (middle) {
        const w = P.at(s, 13.2, 0);
        solid.box(w.x, w.y, w.z, 5.4, 1.2, 1.4, a, '#2a2c31');
        solid.box(w.x, w.y + 2.7, w.z, 6, 0.18, 2.6, a, t.c1);
        lit.box(P.at(s, 12.9).x, w.y + 1.3, P.at(s, 12.9).z, 4.2, 0.7, 0.1, a, '#7fb8dc');
        for (const o of [-2.6, 2.6]) {
          const c = P.at(s + o, 14.1);
          solid.tube([c.x, c.y, c.z], [c.x, c.y + 2.7, c.z], 0.07, '#b9bcc0', 4);
        }
      }
      /* ciężarówki i motorhome'y */
      if (id !== 'spa' || k % 2) {
        const c = P.at(s, 62, 0);
        solid.box(c.x, c.y, c.z, 2.7, 3.9, 14, a, middle ? t.c1 : t.c2, middle ? t.c1 : '#e7e5df');
        const cb = P.at(s, 71, 0);
        solid.box(cb.x, cb.y, cb.z, 2.5, 3, 2.4, a, t.c1);
        if (middle && id !== 'spa') {
          const mh = P.at(s, 90, 0);
          solid.box(mh.x, mh.y, mh.z, 11, 6.4, 13, a, '#e9e7e1', '#f4f2ec');
          solid.box(mh.x, mh.y + 6.4, mh.z, 7, 0.5, 9, a, t.c1);
          lit.box(P.at(s, 83.4).x, mh.y + 1, P.at(s, 83.4).z, 9, 4.2, 0.2, a, night ? '#ffe2ad' : '#7e98a6');
        }
      }
      /* oznaczenie stanowiska: linie ustawienia auta i poprzeczka przed nosem */
      if (middle) {
        const q = (l, w) => {
          const r = P.at(stalls[k] + l, stallLat + w, 0.06);
          return [r.x, r.y, r.z];
        };
        solid.quad(q(-3.2, -1.7), q(3.2, -1.7), q(3.2, -1.45), q(-3.2, -1.45), t.c1);
        solid.quad(q(-3.2, 1.45), q(3.2, 1.45), q(3.2, 1.7), q(-3.2, 1.7), t.c1);
        solid.quad(q(2.9, -1.7), q(3.2, -1.7), q(3.2, 1.7), q(2.9, 1.7), '#f4f1ea');
      }
    }
  }
  {
    /* wieża kontroli */ const p = P.at(garage0 - 14, garageLat + 26, 0),
      a = ang(p);
    solid.box(p.x, p.y, p.z, 13, 15, 12, a, '#e4e2dc', '#c8c7c2');
    lit.box(p.x, p.y + 9, p.z, 13.3, 2.6, 12.3, a, night ? '#ffd993' : '#7fa3b8');
    solid.box(p.x, p.y + 15, p.z, 6, 3, 6, a, '#c5402d');
  }
  /* mur między torem a aleją: tam, gdzie aleja jest dość daleko od jezdni */
  const wallLat = (s) => Math.min(11.6, pitLat(s) - 4.4);
  for (let s = Math.ceil(pitS0); s < pitS1; s += 6) {
    if (Math.min(wallLat(s), wallLat(s + 6)) < HALF + 1.6) continue;
    const a = P.at(s, wallLat(s)),
      b = P.at(s + 6, wallLat(s + 6)),
      a2 = P.at(s, wallLat(s) + 0.5),
      b2 = P.at(s + 6, wallLat(s + 6) + 0.5);
    solid.quad([a.x, a.y, a.z], [b.x, b.y, b.z], [b.x, b.y + 1.15, b.z], [a.x, a.y + 1.15, a.z], '#e8e6e0');
    solid.quad([b2.x, b2.y, b2.z], [a2.x, a2.y, a2.z], [a2.x, a2.y + 1.15, a2.z], [b2.x, b2.y + 1.15, b2.z], '#e8e6e0');
    solid.quad(
      [a.x, a.y + 1.15, a.z],
      [b.x, b.y + 1.15, b.z],
      [b2.x, b2.y + 1.15, b2.z],
      [a2.x, a2.y + 1.15, a2.z],
      mod(Math.round(s / 6), 7) < 1 ? '#c5402d' : '#cfd1d2',
    );
  }
  /* linie początku i końca ogranicznika */
  for (const u of [lane.limitFrom, lane.limitTo]) {
    const s = along(lane, lane.s, u),
      q = (l, w) => {
        const r = P.at(s + l, pitLat(s) + w, 0.06);
        return [r.x, r.y, r.z];
      };
    solid.quad(q(-0.2, -3.5), q(0.2, -3.5), q(0.2, 3.5), q(-0.2, 3.5), '#f4f1ea');
  }

  /* bramownice: start i mosty reklamowe */
  const arch = (s, H, c, w = 3.2, dl = -13, dr = 12.6) => {
    const a = P.at(s, dl),
      b = P.at(s, dr),
      m = P.at(s, (dl + dr) / 2),
      an = ang(m);
    solid.box(a.x, a.y, a.z, 1.2, H, 1.2, an, '#2b2d32');
    solid.box(b.x, b.y, b.z, 1.2, H, 1.2, an, '#2b2d32');
    solid.box(m.x, m.y + H, m.z, w, 2.1, dr - dl + 1.2, an, c, c);
  };
  (id === 'monza' ? [1480, 4250] : id === 'spa' ? [1750, 5500] : [1050, 4400]).forEach((s, i) =>
    arch(s, 6.8, i ? '#1d3f66' : '#e5402a', 4.2, -11.5, 11.5),
  );

  /* detale obiektów */
  if (id === 'monza') {
    /* fragment starego owalu nad prostą Serraglio */ const c = P.at(3180, 0);
    for (let k = -26; k < 26; k++) {
      const q = (u, w, h) => {
        const t = u * 11,
          bow = t * t * 0.00125;
        return [
          c.x - c.tz * t * 0.94 + c.tx * (bow + w) + c.tx * t * 0.2,
          c.y + h,
          c.z + c.tx * t * 0.94 + c.tz * (bow + w) + c.tz * t * 0.2,
        ];
      };
      const H = 6.4 * smooth(24, 7, Math.abs(k));
      const h1 = 6.4 * smooth(24, 7, Math.abs(k + 1));
      solid.quad(q(k, -6, H), q(k + 1, -6, h1), q(k + 1, 6, h1 + 2.6), q(k, 6, H + 2.6), k % 2 ? '#a7a49b' : '#9b988f');
      solid.quad(q(k, 6, H - 1), q(k + 1, 6, h1 - 1), q(k + 1, 6, h1 + 2.6), q(k, 6, H + 2.6), '#8a877f');
      solid.quad(q(k, -6, H - 1), q(k + 1, -6, h1 - 1), q(k + 1, -6, h1), q(k, -6, H), '#8a877f');
    }
  }
  const litM = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
    emissive: '#fff',
    emissiveIntensity: 0,
  });
  if (night || rain) {
    litM.emissiveIntensity = night ? 0.9 : 0.35;
    litM.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance*=vColor.rgb;',
      );
    };
  }
  /* maszty oświetleniowe */
  if (night) {
    const gl = [],
      step = P.len / Math.round(P.len / 52);
    for (let s = step / 2, k = 0; s < P.len - step / 3; s += step, k++) {
      const i = P.idx(s)[0],
        bend = P.KS[i];
      /* na prostej po obu stronach na zmianę, w zakręcie od zewnątrz: światło pada na tor, a nie w oczy kierowcy */
      // tuż przed metą maszt stoi za aleją, bo po drugiej stronie zasłaniałby telebim
      const side = s > P.len - 40 ? 1 : Math.abs(bend) > 0.004 ? (bend > 0 ? -1 : 1) : k % 2 ? 1 : -1;
      let d = side * (BD[side > 0 ? 1 : 0][i] + 4);
      if (side > 0 && isPit(i)) d = 48;
      const a = P.at(s, d),
        b = P.at(s, d - side * 3.4, 19);
      solid.tube([a.x, a.y, a.z], [a.x, a.y + 19, a.z], 0.24, '#9ba1ab', 6, 0.14);
      const an = ang(a);
      for (let k = -1; k <= 1; k++) {
        const c = P.at(s + k * 1.7, d - side * 1.4, 18.6);
        lit.box(c.x, c.y, c.z, 1.4, 0.5, 1.1, an, '#ffffff');
      }
      gl.push(a.x, a.y + 19, a.z);
      floods.push({ x: b.x, y: b.y, z: b.z, color: [0.86, 0.93, 1], power: 1, reach: 24 });
    }
    const pg = track(new T.BufferGeometry());
    pg.setAttribute('position', new T.Float32BufferAttribute(gl, 3));
    const pm = track(
      new T.PointsMaterial({
        map: track(glowTex()),
        size: 26,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        color: '#bcd0ff',
        opacity: 0.8,
      }),
    );
    const pp = new T.Points(pg, pm);
    pp.renderOrder = 30;
    G.add(pp);
  }
  add(solid.build(), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: T.DoubleSide }), {
    cast: true,
  });
  add(ads.build(), adM);
  add(lit.build(), litM);

  /* drzewa w kawałkach, żeby kamera odrzucała niewidoczne */
  const mkTree = (kind) => {
    const g = new Geo();
    if (kind === 'con') {
      [
        [0, 3.4, 5],
        [2.6, 2.6, 4.6],
        [5.2, 1.7, 4],
      ].forEach(([y, r, h], i) => {
        const c = new T.ConeGeometry(r, h, 8, 1, true);
        g.add(c, new T.Color().setScalar(0.62 + i * 0.2), new T.Matrix4().makeTranslation(0, y + h / 2 + 0.8, 0));
      });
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
    const r = rng(kind === 'b' ? 5 : 9);
    [
      [0, 4.4, 0, 3.4],
      [1.7, 3.6, 1.2, 2.3],
      [-1.6, 3.4, -0.9, 2.2],
    ]
      .slice(0, hi ? 3 : 2)
      .forEach(([x, y, z, R0]) => {
        const s = new T.IcosahedronGeometry(R0, 1),
          p = s.attributes.position,
          seen = {};
        for (let i = 0; i < p.count; i++) {
          const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join();
          const f = seen[k] ?? (seen[k] = 0.82 + r() * 0.36);
          p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.85, p.getZ(i) * f);
        }
        const n = s.attributes.normal;
        for (let i = 0; i < p.count; i++) {
          const v = new T.Vector3().fromBufferAttribute(p, i).normalize();
          n.setXYZ(i, v.x, v.y, v.z);
        }
        const cg = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const l = 0.5 + 0.5 * smooth(-R0, R0, p.getY(i));
          cg.fill(l, i * 3, i * 3 + 3);
        }
        s.setAttribute('color', new T.BufferAttribute(cg, 3));
        g.add(s, null, new T.Matrix4().makeTranslation(x, y, z));
      });
    return g.build();
  };
  const nT = quality.trees,
    CH = 7,
    chunks = {},
    dm = new T.Object3D(),
    tcol = new T.Color(),
    /* znaki, panele i ekrany stoją przy bandzie, a drzewa obok nich nie mogą ich zasłonić */
    clear = cfg.clear.map(([s, side, r]) => ({ ...P.at(s, side * (BD[side > 0 ? 1 : 0][P.idx(s)[0]] + 3)), r })),
    occ = (x, z) => {
      const [d, i] = P.near(x, z, 10),
        q = P.at(i * P.ds),
        lat = (x - q.x) * -q.tz + (z - q.z) * q.tx,
        s = i * P.ds;
      if (lat > 0 && mod(s - P.len - garage0 + 45, P.len) < garage1 - garage0 + 90 && lat < 122) return true;
      if (lat > 0 && isPit(i) && lat < 34) return true;
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) return true;
      return cfg.stands.some(
        ([a, b, side, rows]) =>
          side * lat > 0 && s > a - 12 && s < b + 12 && Math.abs(lat) < BD[side > 0 ? 1 : 0][i] + rows + 14,
      );
    };
  for (let k = 0, tries = 0; k < nT && tries < nT * 14; tries++) {
    const i = (R() * P.N) | 0,
      side = R() < 0.5 ? -1 : 1,
      far = Math.pow(R(), 1.7) * (hi ? 260 : 170),
      d = 12 + far,
      e = P.EXT[side > 0 ? 1 : 0][i],
      q = P.at(i * P.ds, side * d),
      [dd, ni] = P.near(q.x, q.z, 10),
      /* liczy się banda przy najbliższym fragmencie toru, inaczej drzewo stanęłoby w żwirze za zakrętem */
      nearSide = (q.x - P.X[ni]) * -P.TZ[ni] + (q.z - P.Z[ni]) * P.TX[ni] > 0 ? 1 : 0;
    if (dd < Math.max(BD[side > 0 ? 1 : 0][i], BD[nearSide][ni]) + 5 || dd < 16) continue;
    if (dd > 40 && forest(q.x, q.z, dd) < 0.35 + R() * 0.3 && R() > 0.06) continue;
    if (occ(q.x, q.z)) continue;
    const con = R() < 0.1,
      kind = con ? 'con' : R() < 0.5 ? 'a' : 'b',
      key = kind + ((((q.x - bx) / bw) * CH) | 0) + '_' + ((((q.z - bz) / bh) * CH) | 0);
    (chunks[key] = chunks[key] || { kind, a: [] }).a.push([
      q.x,
      heightAt(q.x, q.z) - 0.3,
      q.z,
      0.75 + R() * 0.75,
      R() * 6.3,
      R(),
    ]);
    k++;
  }
  const tg2 = {},
    treeM = track(new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.FrontSide }));
  treeM.onBeforeCompile = (sh) => {
    sh.uniforms.uN = U.uN;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvW=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uN;varying vec3 vW;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\nvec3 lf=texture2D(uN,(vW.xz+vW.y*.6)*.13).rgb;diffuseColor.rgb*=.45+1.1*lf.g*(.6+.8*lf.r);',
      );
  };
  const cr = th.crown.map((c) => new T.Color(c));
  for (const k in chunks) {
    const { kind, a } = chunks[k],
      g = tg2[kind] || (tg2[kind] = track(mkTree(kind))),
      m = new T.InstancedMesh(g, treeM, a.length);
    a.forEach(([x, y, z, s, r, c], i) => {
      dm.position.set(x, y, z);
      dm.rotation.y = r;
      dm.scale.set(s, s * (0.85 + c * 0.4), s);
      dm.updateMatrix();
      m.setMatrixAt(i, dm.matrix);
      m.setColorAt(i, tcol.copy(cr[((c * 97) | 0) % cr.length]).multiplyScalar((0.85 + c * 0.4) * (night ? 0.5 : 1)));
    });
    m.castShadow = hi;
    m.receiveShadow = hi;
    m.computeBoundingSphere();
    G.add(m);
    disp.push(m);
  }

  /* światło i niebo do odbić */
  const sun = new T.DirectionalLight(th.sun, th.sunI),
    hemi = new T.HemisphereLight(...th.hemi);
  sun.castShadow = quality.shadow > 0;
  if (quality.shadow) sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  // siła cienia, patrz mood.ts
  sun.userData.shade = rain ? (night ? 0.4 : 0.35) : night ? 0.6 : 1;
  sun.shadow.radius = shadowOf(sun.userData.shade);
  G.add(sun, sun.target, hemi);
  const env = makeEnv(renderer, theme);
  disp.push(env);
  return {
    id,
    P,
    G,
    th,
    line,
    sun,
    hemi,
    env: env.texture,
    envI: th.envI,
    floods,
    kerbs,
    tunnel: null,
    heightAt,
    dispose() {
      disp.forEach((d) => d.dispose && d.dispose());
      sun.dispose();
    },
  };
}

export function makeEnv(renderer, theme) {
  const th = THEMES[theme] || THEMES.day,
    s = new T.Scene(),
    t = canvasTex(64, 256, (x, w, h) => {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, th.sky[0]);
      g.addColorStop(0.48, th.sky[1]);
      g.addColorStop(0.54, th.sky[2]);
      g.addColorStop(1, new T.Color(th.sky[2]).multiplyScalar(0.5).getStyle());
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
    });
  const m = new T.Mesh(new T.SphereGeometry(50, 24, 16), new T.MeshBasicMaterial({ map: t, side: T.BackSide }));
  s.add(m);
  const lamp = (x, y, z, w, h, i) => {
    const l = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(i, i, i * 1.04), side: T.DoubleSide }),
    );
    l.position.set(x, y, z);
    l.lookAt(0, 0, 0);
    s.add(l);
  };
  if (theme === 'night' || theme === 'nightrain') {
    const r = rng(2);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * 6.283,
        e = 14 + r() * 26;
      lamp(Math.cos(a) * 34, e, Math.sin(a) * 34, 3.4, 2, 16);
    }
  } else if (theme === 'studio') {
    lamp(0, 30, 0, 34, 8, 7);
    lamp(-26, 22, 16, 22, 5, 5);
    lamp(26, 18, -14, 22, 5, 4);
  } else lamp(-22, 30, 18, 10, 10, theme === 'rain' ? 2 : 22);
  const p = new T.PMREMGenerator(renderer),
    rt = p.fromScene(s, 0.02);
  p.dispose();
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  t.dispose();
  return rt;
}
THEMES.studio = { ...THEMES.night, sky: ['#3a3d44', '#191a1e', '#0d0d0f'] };
