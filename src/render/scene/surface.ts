/**
 * Faktura nawierzchni: dwa bezszwowe kafle liczone raz przez kartę graficzną, więc nic nie trzeba pobierać.
 *
 * Ze zwykłej kamery wyścigu jeden piksel to około 3 cm jezdni. Kamyków asfaltu nie widać, widać za to rzeczy od 5 cm
 * do kilku metrów: zalane smołą pęknięcia, plamy, przetarcia, kępy trawy. Dlatego kafle opisują właśnie tę skalę,
 * a drobne ziarno pojawia się dopiero z bliska. Mipmapy karty wygładzają fakturę w oddali, więc nic nie migocze.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';

const SIZE = 1024;
/** Bok kafla w metrach. */
export const TARMAC_TILE = 13;
export const TURF_TILE = 9;

/** uTarmac: r odcień, g wysokość, b spękania, a plamy. uTurf: r źdźbła, g wysokość kęp, b suche miejsca, a goła ziemia. */
export const SURFACE = {
  uTarmac: { value: null as THREE.Texture | null },
  uTurf: { value: null as THREE.Texture | null },
  /** Siła faktury: suwak deweloperski razy wybór gracza, patrz dress(). */
  uSurfK: { value: 1 },
};

const NOISE = `
  float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  /* szum powtarza się co n pól, więc brzegi kafla do siebie pasują */
  float vn(vec2 uv,float n,float seed){ vec2 p=uv*n,i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
    #define H(o) h1(mod(i+o,n)+seed)
    return mix(mix(H(vec2(0.)),H(vec2(1.,0.)),f.x),mix(H(vec2(0.,1.)),H(vec2(1.)),f.x),f.y); }
  float fbm(vec2 uv,float n,float seed){ float a=.5,s=0.; for(int k=0;k<5;k++){ s+=a*vn(uv,n,seed+float(k)*17.); n*=2.; a*=.5; } return s/.97; }
  /* x: odległość do najbliższego punktu, y: do granicy pól, z: numer pola */
  vec3 cells(vec2 uv,float n,float seed){ vec2 p=uv*n,i=floor(p),f=fract(p); float a=9.,b=9.,id=0.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y),q=mod(i+o,n)+seed; vec2 d=o+vec2(h1(q),h1(q+51.7))-f; float l=dot(d,d);
      if(l<a){ b=a; a=l; id=h1(q+9.1); }else b=min(b,l); }
    return vec3(sqrt(a),sqrt(b)-sqrt(a),id); }`;

const TARMAC = `
  vec2 bend=vec2(fbm(vUv,6.,3.),fbm(vUv,6.,41.))-.5;
  float broad=fbm(vUv,3.,7.),mid=fbm(vUv,22.,11.),grit=vn(vUv,256.,5.)*.6+vn(vUv,512.,9.)*.4;
  vec3 stone=cells(vUv,180.,2.);
  /* pęknięcia biegną tylko tam, gdzie nawierzchnia jest starsza */
  vec3 net=cells(vUv+bend*.16,5.,23.);
  float old=smoothstep(.60,.72,fbm(vUv,4.,61.));
  float crack=(1.-smoothstep(.006,.020,net.y))*old;
  float stain=smoothstep(.60,.80,fbm(vUv+bend*.05,9.,83.));
  gl_FragColor=vec4(.5+(broad-.5)*.18+(mid-.5)*.26+(grit-.5)*.62+(stone.z-.5)*.30,.5+(mid-.5)*.5+(grit-.5)*.6-stone.x*.12,crack,stain);`;
const TURF = `
  vec2 bend=vec2(fbm(vUv,9.,3.),fbm(vUv,9.,41.))-.5;
  vec3 tuft=cells(vUv+bend*.03,46.,2.),small=cells(vUv+bend*.02,118.,31.);
  float broad=fbm(vUv,4.,7.),blades=vn(vUv+bend*.02,170.,5.)*.4+vn(vUv,340.,15.)*.35+vn(vUv,512.,9.)*.25;
  float lift=.3+(fbm(vUv+bend*.04,34.,19.)-.5)*1.1+(1.-smoothstep(.0,.9,tuft.x))*.24+(1.-smoothstep(0.,.9,small.x))*.16;
  float dry=smoothstep(.46,.70,fbm(vUv+bend*.08,8.,71.)*.75+tuft.z*.25),bare=smoothstep(.63,.74,fbm(vUv+bend*.1,13.,97.));
  gl_FragColor=vec4(.5+(blades-.5)*1.05+(tuft.z-.5)*.20+(small.z-.5)*.16+(broad-.5)*.34,lift,dry,bare);`;

function bake(renderer: THREE.WebGLRenderer, body: string): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
  });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; varying vec2 vUv; ${NOISE} void main(){ ${body} }`,
  });
  const plane = new THREE.PlaneGeometry(2, 2);
  const scene = new THREE.Scene().add(new THREE.Mesh(plane, material));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(before);
  plane.dispose();
  material.dispose();
  return target;
}

/** Liczy kafle na tej karcie. Trzeba je zwolnić razem z torem; po utracie karty tor i tak powstaje od nowa. */
export function bakeSurfaces(renderer: THREE.WebGLRenderer): { dispose(): void } {
  const [tarmac, turf] = [bake(renderer, TARMAC), bake(renderer, TURF)];
  SURFACE.uTarmac.value = tarmac.texture;
  SURFACE.uTurf.value = turf.texture;
  return {
    dispose: () => {
      tarmac.dispose();
      turf.dispose();
    },
  };
}

/**
 * Próbka kafla z dwóch obróconych względem siebie położeń. Łagodny szum wybiera, które widać, więc wzór nie powtarza się
 * co kilkanaście metrów.
 */
/** Siła połysku lakieru, wspólna dla wszystkich bolidów. */
export const COAT = { value: 1 };
/** Włącza fakturę nawierzchni i połysk lakieru; działa od następnej klatki. */
export function dress(on: boolean): void {
  SURFACE.uSurfK.value = on ? FX.surface.value : 0;
  COAT.value = on ? FX.paint.value : 0;
}

export const SURFACE_GLSL = `
  uniform sampler2D uTarmac,uTurf;
  vec4 loose(sampler2D t,vec2 p,float tile,float pick){
    vec2 a=p/tile,b=mat2(.809,.588,-.588,.809)*p/(tile*1.31)+.37;
    return mix(texture2D(t,a),texture2D(t,b),smoothstep(.35,.65,pick));
  }`;
