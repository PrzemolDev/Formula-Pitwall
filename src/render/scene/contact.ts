/**
 * Cień kontaktowy: miękkie przyciemnienie asfaltu pod autem i mocne w miejscu, w którym stoi opona. Mapa zasłoniętego
 * nieba jest policzona z modelu (tools/cien-kontaktowy.py), więc cień zgadza się z podłogą, skrzydłami i kołami.
 *
 * Słońce rzuca swój cień osobno. Dlatego poza spodem auta mapa przyciemnia tylko tę część światła, która pochodzi
 * z nieba (uShare): w słońcu mniejszą, a pod chmurami prawie całą. Inaczej to samo miejsce ciemniałoby dwa razy.
 *
 * Cień jedzie razem z autem, więc przy dużej prędkości nie może rozmywać się z asfaltem: rysuje się po rozmyciu. Cień
 * słońca leży na asfalcie i rozmywa się razem z nim, dlatego im mocniejsze rozmycie, tym wyraźniej ta sama płaszczyzna
 * rysuje go jeszcze raz, już ostro, prosto z mapy cieni. Liczy się tylko cień bryły tuż nad asfaltem, czyli auta: w cieniu
 * budynku nic drugi raz nie ciemnieje.
 */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { OVER_BLUR } from './motion-blur.ts';
import type { Mood } from './mood.ts';

/** Wymiary obrazu z tools/cien-kontaktowy.py w metrach. */
const SIZE = { x: 7.2, z: 3.6 };
const SHARE = { value: 0.6 };
/** Ostry cień słońca: mapa cieni, jej przekształcenie, głębokość w metrach, zasięg bryły auta i siła. */
const SUN = {
  uSun: { value: null as THREE.Texture | null },
  uSunView: { value: new THREE.Matrix4() },
  uSunDepth: { value: 1 },
  uSunReach: { value: 2 },
  uCast: { value: 0 },
};

/** Ile światła na asfalcie pochodzi z nieba albo z wielu lamp, a nie z jednego kierunku. */
export function setContactLight({ night, rain }: Mood): void {
  SHARE.value = rain ? (night ? 0.75 : 0.9) : night ? 0.75 : 0.6;
}

/** strength: siła ostrego cienia słońca, 0 gdy asfalt się nie rozmywa; scale: powiększenie aut. */
export function setSun(sun: THREE.DirectionalLight, strength: number, scale: number): void {
  const { map, matrix, camera } = sun.shadow;
  SUN.uSun.value = map?.texture ?? null;
  SUN.uSunView.value = matrix;
  SUN.uSunDepth.value = camera.far - camera.near;
  SUN.uSunReach.value = 1.9 * scale;
  SUN.uCast.value = map ? strength : 0;
}

export class ContactShadow {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly fitted = new THREE.Vector4(1, 1, 1, 1);
  private readonly steer = new THREE.Vector2();
  private readonly lift = new THREE.Vector4();

  /** wheels: koła w kolejności WHEELS, w metrach od środka cienia; half to połowa szerokości opony. */
  constructor(map: THREE.Texture, radius: number, wheels: readonly { x: number; z: number; half: number }[]) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE.x, SIZE.z).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -8,
        polygonOffsetUnits: -30,
        uniforms: {
          uMap: { value: map },
          uFitted: { value: this.fitted },
          uRadius: { value: radius },
          uSteer: { value: this.steer },
          uLift: { value: this.lift },
          uWheel: { value: wheels.map(({ x, z, half }) => new THREE.Vector3(x, z, half)) },
          uShare: SHARE,
          ...SUN,
          uLevel: FX.contact,
        },
        vertexShader: `varying vec2 vUv; varying vec3 vW,vP,vEye;
          void main(){
            vUv=uv; vP=position; vEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
            vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w;
          }`,
        fragmentShader: `#include <packing>
          uniform sampler2D uMap,uSun; uniform vec4 uFitted; uniform mat4 uSunView;
          uniform float uShare,uLevel,uCast,uSunDepth,uSunReach,uRadius; uniform vec3 uWheel[4]; uniform vec2 uSteer; uniform vec4 uLift;
          varying vec2 vUv; varying vec3 vW,vP,vEye;
          // cień rysuje się bliżej kamery niż asfalt, więc nachodziłby na dół opony: czy promień wzroku trafia w koło
          // (wyżej opona sama zasłania cień, więc drobna różnica kształtu nie zostawia jasnej obwódki)
          bool tyre(vec3 w,float steer,float lift){
            vec3 o=vP-vec3(w.x,uRadius+lift,w.y), d=vEye-vP; float c=cos(steer),s=sin(steer);
            o.xz=vec2(c*o.x+s*o.z,c*o.z-s*o.x); d.xz=vec2(c*d.x+s*d.z,c*d.z-s*d.x);
            float a=dot(d.xy,d.xy), b=dot(o.xy,d.xy), h=b*b-a*(dot(o.xy,o.xy)-uRadius*uRadius);
            if(h<=0.)return false;
            float r=sqrt(h), z=d.z>=0.?max(d.z,1e-4):min(d.z,-1e-4);
            vec2 round=vec2(-b-r,-b+r)/a, cap=vec2(-w.z-o.z,w.z-o.z)/z;
            float near=min(round.y,max(cap.x,cap.y));
            return near>max(round.x,min(cap.x,cap.y))&&vP.y+near*d.y<.08+lift+.008*length(d);
          }
          float cast_(){
            vec3 c=(uSunView*vec4(vW,1.)).xyz; vec2 px=1.2/vec2(textureSize(uSun,0)); float sum=0.;
            for(int i=-1;i<2;i++)for(int k=-1;k<2;k++){
              float above=(c.z-unpackRGBAToDepth(texture2D(uSun,c.xy+vec2(i,k)*px)))*uSunDepth;
              sum+=step(.05,above)*step(above,uSunReach);
            }
            return sum/9.;
          }
          void main(){
            for(int i=0;i<4;i++)if(uFitted[i]>.5&&tyre(uWheel[i],i<2?uSteer[i]:0.,uLift[i]))discard;
            vec2 m=texture2D(uMap,vUv).rg;
            // koła: przód lewy, przód prawy, tył lewy, tył prawy; zdjęte nie zostawia cienia
            vec2 side=vUv.x>.5?uFitted.xy:uFitted.zw; m.g*=vUv.y>.5?side.x:side.y;
            float hidden=1.-(1.-m.r)*(1.-m.g);
            float dark=hidden*mix(uShare,1.,hidden*hidden);
            if(uCast>0.)dark=max(dark,cast_()*uCast);
            dark*=uLevel;
            // przezroczystość nakłada się na gotowe barwy ekranu, a zasłonięte światło liczy się liniowo
            float a=1.-pow(1.-min(dark,.985),.4545);
            if(a<.004)discard;
            gl_FragColor=vec4(0.,0.,0.,a);
          }`,
      }),
    );
    this.mesh.position.y = 0.05;
    this.mesh.renderOrder = 8;
    this.mesh.layers.set(OVER_BLUR);
  }

  /** Które koła są na aucie, w kolejności WHEELS. */
  setWheels(on: readonly boolean[]): void {
    this.fitted.fromArray(on.map(Number));
  }

  /** Uniesienie kół na krawężniku (m). */
  setLift(wheels: readonly number[], level: number): void {
    this.lift.fromArray(wheels).multiplyScalar(level);
  }

  /** Skręt przednich kół (rad), taki sam jak na modelu. */
  setSteer([left, right]: readonly number[]): void {
    this.steer.set(left ?? 0, right ?? 0);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Pokazuje nowy cień, stary albo ich mieszankę, zależnie od suwaka deweloperskiego. */
export function mixShadows(
  old: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
  full: number,
  fresh: ContactShadow,
): void {
  const level = FX.contact.value;
  fresh.mesh.visible = level > 0;
  old.visible = level < 1;
  old.material.opacity = full * (1 - level);
}

export async function loadContact(url: string): Promise<THREE.Texture> {
  const map = await new THREE.TextureLoader().loadAsync(url);
  map.colorSpace = THREE.NoColorSpace;
  return map;
}
