/**
 * Wiatr: jeden kierunek i łagodne porywy dla flag, koron drzew i trawy. Czas bierze z symulacji, więc pauza zatrzymuje
 * wszystko naraz. To wyłącznie obraz: auta, mgła i opady nic o nim nie wiedzą.
 */
import * as THREE from 'three';

/** Kierunek na mapie (rad) i siła: spokojny dzień oraz ulewa. */
const HEADING = 0.7;
const FORCE = { dry: 0.62, rain: 1 };

/** xy: kierunek, z: siła (0 bez ruchu), w: czas (s). Ten sam obiekt dostaje każdy shader. */
export const WIND = { uWind: { value: new THREE.Vector4(Math.cos(HEADING), Math.sin(HEADING), 0, 0) } };

export function setWind(time: number, rain: number, level: number, calm: boolean): void {
  const force = (FORCE.dry + (FORCE.rain - FORCE.dry) * rain) * level;
  // przy ograniczonym ruchu zostaje lekkie wygięcie i bardzo powolne kołysanie
  WIND.uWind.value.z = calm ? force * 0.35 : force;
  WIND.uWind.value.w = (calm ? time * 0.3 : time) % 3600;
}

/** gust: siła porywu w tym miejscu, idzie z wiatrem przez cały tor. flutter: fala na płótnie, 0 przy drzewcu. */
export const WIND_GLSL = `
  uniform vec4 uWind;
  float gust(vec2 at){ float d=dot(at,uWind.xy); return uWind.z*(.72+.2*sin(d*.031-uWind.w*.62)+.14*sin(d*.083-uWind.w*1.27+at.x*.02)); }
  float flutter(vec2 at,float edge,float phase){ return gust(at)*(sin(edge*5.2-uWind.w*7.5+phase)+.35*sin(edge*9.1-uWind.w*11.3+phase*2.)); }`;

/** flag: tkanina przypięta jednym brzegiem (uv.x: 0 przy maszcie). tree: korona drzewa. grass: ziemia z trawą, której shader zna miejsce vW i szum uN. */
export type Swaying = 'flag' | 'tree' | 'grass';

const VERTEX: Readonly<Record<Swaying, string>> = {
  // płótno jest lekkie: szybka fala, tym większa, im dalej od masztu
  flag: `{ vec2 at=(modelMatrix*vec4(position,1.)).xz; float w=flutter(at,uv.x,at.x+at.y); transformed+=normal*w*.24*uv.x; transformed.y-=uv.x*uv.x*(.5-.4*min(1.,uWind.z)); }`,
  // korona jest ciężka: wolny przechył całego drzewa i drobne drgania liści, przy ziemi bez ruchu
  tree: `
  #ifdef USE_INSTANCING
  { vec2 at=instanceMatrix[3].xz; float high=smoothstep(.8,7.5,position.y), slow=uWind.w*1.05+at.x*.13+at.y*.09;
    vec2 push=uWind.xy*(gust(at)*(.42+.42*sin(slow))*high+.05*uWind.z*high*sin(uWind.w*3.1+position.x*2.3+position.z*1.7+at.x));
    vec3 a=instanceMatrix[0].xyz, b=instanceMatrix[2].xyz; float size=dot(a,a);
    transformed.xz+=vec2(dot(a.xz,push),dot(b.xz,push))/size; }
  #endif`,
  grass: '',
};
const GRASS = `
  { float green=diffuseColor.g-max(diffuseColor.r,diffuseColor.b); green=smoothstep(.04,.22,green/max(diffuseColor.g,.001));
    float w=texture2D(uN,(vW.xz-uWind.xy*uWind.w*5.)*.0052).g-.5; diffuseColor.rgb*=1.+green*uWind.z*w*.42; }
  #include <roughnessmap_fragment>`;

/** Dokłada ruch na wietrze do gotowego materiału, nie zmieniając reszty jego wyglądu. */
export function sway(material: THREE.MeshStandardMaterial | THREE.MeshDepthMaterial, kind: Swaying): void {
  if (material.userData['wiatr']) return;
  material.userData['wiatr'] = kind;
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (sh, renderer) => {
    before(sh, renderer);
    Object.assign(sh.uniforms, WIND);
    if (kind === 'grass')
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec4 uWind;')
        .replace('#include <roughnessmap_fragment>', GRASS);
    else
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${WIND_GLSL}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX[kind]}`);
  };
  // bez własnego klucza three.js pomyliłby ten program z materiałem bez wiatru
  material.customProgramCacheKey = () => `${key()}|${kind}`;
  material.needsUpdate = true;
}
