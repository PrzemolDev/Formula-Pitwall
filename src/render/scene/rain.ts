/**
 * Padający deszcz: smugi w przestrzeni między kamerą a torem. Każda smuga ma stałe miejsce w świecie i spada, więc przy
 * ruchu kamery deszcz zostaje na miejscu, a nie jedzie razem z obrazem. Wszystko liczy karta graficzna w jednym
 * poleceniu rysowania.
 */
import * as THREE from 'three';
import { FLOODS, MOOD } from './mood.ts';

const MOST = 9000;
/** Prędkość spadania i znoszenie wiatrem (m/s). */
const FALL = new THREE.Vector3(1.7, -13.5, 0.9);
/** Koła (x, z, promień), nad którymi jest dach, więc deszcz tam nie dociera. */
const ROOFS = 12;

export interface RainPlace {
  /** Środek bryły deszczu i jej wymiary (m). */
  readonly centre: THREE.Vector3;
  readonly size: THREE.Vector3;
  /** Odległość kamery od tego, na co patrzy (m). */
  readonly dist: number;
  /** Połowa wysokości i szerokość obrazu w pikselach karty oraz ile ich przypada na jeden piksel ekranu. */
  readonly pixels: readonly [half: number, width: number, ratio: number];
}

export class Rain {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly roofs = Array.from({ length: ROOFS }, () => new THREE.Vector3());
  private most = 0;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    // x: brzeg smugi, y: 0 dół, 1 góra
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(MOST * 4).map(() => Math.random());
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uGlow: MOOD.uGlow,
        uGlowC: MOOD.uGlowC,
        uCorner: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3(1, 1, 1) },
        uShift: { value: new THREE.Vector3() },
        uDrop: { value: new THREE.Vector4() },
        uTone: { value: new THREE.Color() },
        uAlpha: { value: 0 },
        uScreen: { value: new THREE.Vector2(1, 1) },
        uThin: { value: 1 },
        uRoof: { value: this.roofs },
      },
      vertexShader: `attribute vec4 seed; varying float vA; varying float vEnd; varying vec3 vC;
        uniform vec3 uCorner,uSize,uShift,uTone,uRoof[${ROOFS}]; uniform vec4 uDrop,uGlow[10],uGlowC[10]; uniform float uAlpha,uThin; uniform vec2 uScreen;
        void main(){
          vec3 p=mod(seed.xyz*uSize+uShift-uCorner,uSize)+uCorner;
          float a=uAlpha*(.45+.75*seed.w);
          for(int i=0;i<${ROOFS};i++){ vec2 d=p.xz-uRoof[i].xy; if(uRoof[i].z>0.&&dot(d,d)<uRoof[i].z*uRoof[i].z)a=0.; }
          vec3 up=p-uDrop.xyz*uDrop.w*(.6+.8*seed.w);
          vec4 c0=projectionMatrix*viewMatrix*vec4(p,1.),c1=projectionMatrix*viewMatrix*vec4(up,1.);
          vec4 c=position.y>.5?c1:c0;
          a*=smoothstep(3.,9.,min(c0.w,c1.w));
          if(a<=0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
          vec2 way=(c1.xy/c1.w-c0.xy/c0.w)*uScreen; way=normalize(way+vec2(1e-5,0.));
          // smuga ma najmniejszą szerokość liczoną w pikselach ekranu, więc na gęstym ekranie nie znika; z bliska jest grubsza
          float wide=max(uThin,.018*uScreen.y*projectionMatrix[1][1]/c.w);
          c.xy+=vec2(-way.y,way.x)*position.x*wide/uScreen*c.w;
          gl_Position=c; vEnd=position.y; vA=a;
          vC=uTone;
          for(int i=0;i<${FLOODS};i++){
            vec3 d=uGlow[i].xyz-p; float q=dot(d.xz,d.xz);
            vC+=uGlowC[i].rgb*uGlow[i].w*step(-1.,d.y)*(.95/(1.+q/(30.+max(d.y,0.)*max(d.y,0.)*.9)));
          }
        }`,
      fragmentShader: `varying float vA; varying float vEnd; varying vec3 vC;
        void main(){ gl_FragColor=vec4(vC,vA*smoothstep(0.,.25,vEnd)*(1.-vEnd*.75));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 16;
  }

  /** Włącza ulewę z podaną liczbą smug; 0 to sucha pogoda. */
  setup(count: number, night: boolean): void {
    this.most = Math.min(MOST, count);
    this.mesh.geometry.instanceCount = this.most;
    this.mesh.visible = count > 0;
    (this.mesh.material.uniforms['uTone']!.value as THREE.Color).set(night ? '#a3afc6' : '#f4f8fb');
  }

  /** Ile z przygotowanych smug teraz pada (0..1). */
  fall(part: number): void {
    this.mesh.geometry.instanceCount = Math.round(this.most * part);
    this.mesh.visible = this.mesh.geometry.instanceCount > 0;
  }

  /** time: sekundy ulewy; roofs: miejsca pod dachem w pobliżu kamery. */
  update(
    { centre, size, dist, pixels }: RainPlace,
    time: number,
    roofs: ReadonlyArray<readonly [number, number, number]>,
  ): void {
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    (u['uCorner']!.value as THREE.Vector3).copy(centre).addScaledVector(size, -0.5);
    (u['uSize']!.value as THREE.Vector3).copy(size);
    const shift = u['uShift']!.value as THREE.Vector3;
    shift.set((FALL.x * time) % size.x, (FALL.y * time) % size.y, (FALL.z * time) % size.z);
    // smuga jest śladem kropli przez ułamek sekundy, a z daleka dłuższa, bo inaczej zniknęłaby w pikselach
    (u['uDrop']!.value as THREE.Vector4).set(FALL.x, FALL.y, FALL.z, 0.075 + Math.min(dist, 1200) * 0.0005);
    u['uAlpha']!.value = 0.62 - 0.27 * Math.min(1, Math.max(0, (dist - 90) / 700));
    (u['uScreen']!.value as THREE.Vector2).set(pixels[1], pixels[0] * 2);
    u['uThin']!.value = 1.6 * pixels[2];
    this.roofs.forEach((r, i) => r.set(...(roofs[i] ?? ([0, 0, 0] as const))));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
