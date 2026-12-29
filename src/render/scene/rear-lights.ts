/**
 * Czerwone tylne światła bolidów, tak jak w Formule 1: jedna lampa na środku, na strukturze zderzeniowej, i po jednej na
 * bocznych płytach tylnego skrzydła. Wszystkie trzy mrugają razem. Świateł hamowania nie ma, bo w F1 ich nie ma.
 *
 * Mrugają bez przerwy na oponach na deszcz, w alei serwisowej, podczas neutralizacji, w odcinku z żółtą flagą i gdy auto
 * ledwo jedzie albo stoi na torze. Na sucho mrugają też, szybciej, dopóki auto odzyskuje energię. Poświata rysuje się już
 * po mgle wodnej, więc auto z przodu widać także przez wodę.
 */
import * as THREE from 'three';
import { resistance } from '../../sim/profile.ts';

/** Mrugnięcia na sekundę: zwykłe i szybkie, przy odzyskiwaniu energii. */
const BLINKS = 2.5;
const FAST = 4;
/** Poniżej tej prędkości (m/s) auto jest zagrożeniem na torze, jeśli jedzie tak dłużej niż przez chwilę (s), jak na starcie. */
const SLOW = { on: 20 / 3.6, off: 26 / 3.6, after: 1 };
/** Odzyskiwanie: o ile (m/s²) hamulce muszą być mocniejsze od samych oporów, wygładzone w takim czasie (s). */
const HARVEST = { on: 2, off: 0.5, smooth: 0.08, shortest: 0.5 };

export interface LightFacts {
  readonly speed: number;
  readonly acceleration: number;
  /** Bateria jest pełna, więc hamowanie niczego już nie odzyskuje. */
  readonly full: boolean;
  /** Auto jest na oponach na deszcz, w alei albo w miejscu objętym neutralizacją lub żółtą flagą. */
  readonly warned: boolean;
  /** Przed startem auta stoją na polach i nikomu nie zagrażają. */
  readonly waiting: boolean;
}

/**
 * Kiedy mruga tył jednego auta. Kierowca ujmuje hamulec wiele razy na sekundę, więc światło liczone z jednej chwili
 * migotałoby co klatkę. Tutaj stan zmienia się najwyżej raz na pół sekundy, a mruganie zaczyna się od błysku.
 */
export class RearSignal {
  private surplus = 0;
  private crawl = 0;
  private since = Infinity;
  private slow = false;
  private harvest = false;

  /** dt: czas, który minął w wyścigu (s); clock i phase: zegar i przesunięcie zwykłego mrugania. Zwraca jasność 0..1. */
  update(car: LightFacts, dt: number, clock: number, phase: number, calm: boolean, snap = false): number {
    const { speed, acceleration, full, warned, waiting } = car;
    const brakes = speed > 0.1 && !full ? -acceleration - resistance(speed) : 0;
    this.surplus += (brakes - this.surplus) * (snap ? 1 : 1 - Math.exp(-dt / HARVEST.smooth));
    this.since = snap ? Infinity : this.since + dt;
    const quick = blink(Math.min(this.since, 1e3) * (calm ? 1 : FAST) + (calm ? 0 : 0.05), calm);
    const wanted = this.surplus > (this.harvest ? HARVEST.off : HARVEST.on);
    // rozpoczęty błysk zawsze się kończy, więc lampa nigdy nie mignie na jedną klatkę
    if (wanted !== this.harvest && this.since >= HARVEST.shortest && !(this.harvest && quick > 0.05)) {
      this.harvest = wanted;
      this.since = 0;
    }
    this.crawl = waiting || speed > SLOW.off ? 0 : speed < SLOW.on || this.slow ? this.crawl + dt : 0;
    this.slow = this.crawl > SLOW.after;
    if (warned || this.slow) return blink(clock * (calm ? 1 : BLINKS) + phase, calm);
    return this.harvest ? quick : 0;
  }
}

/** Jasność 0..1 w chwili t liczonej w mrugnięciach. */
export function blink(at: number, calm = false): number {
  const t = ((at % 1) + 1) % 1;
  if (calm) return 0.5 - 0.5 * Math.cos(t * 2 * Math.PI);
  // krótkie narastanie i gaśnięcie wygląda jak lampa, a nie jak znikający piksel
  return t < 0.5 ? Math.min(1, t * 16) : Math.max(0, 1 - (t - 0.5) * 9);
}

const MOST = 72;

export class RearLights {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly place = new Float32Array(MOST * 4);
  /** Kierunek świecenia (x, z) i średnica poświaty w metrach. */
  private readonly back = new Float32Array(MOST * 3);
  private count = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOST * 3), 3));
    g.setAttribute('lamp', new THREE.BufferAttribute(this.place, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('back', new THREE.BufferAttribute(this.back, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uPixels: { value: 1 }, uLeast: { value: 8 }, uScale: { value: 1 } },
        vertexShader: `attribute vec4 lamp; attribute vec3 back; varying float vA; uniform float uPixels,uLeast,uScale;
          void main(){
            vec4 v=viewMatrix*vec4(lamp.xyz,1.);
            vec3 eye=normalize(cameraPosition-lamp.xyz);
            float seen=smoothstep(-.35,.5,dot(vec3(back.x,.25,back.y),eye));
            v.xyz+=normalize(-v.xyz)*1.6*uScale;
            gl_Position=projectionMatrix*v;
            vA=lamp.w*seen;
            gl_PointSize=vA>.01?clamp(back.z*uScale*uPixels/-v.z,uLeast,260.):0.;
          }`,
        fragmentShader: `varying float vA;
          void main(){ float r=length(gl_PointCoord-.5)*2.; if(r>1.)discard;
            float halo=pow(1.-r,2.4),core=1.-smoothstep(.06,.2,r);
            gl_FragColor=vec4(vec3(1.,.06,.03)*halo*.75+vec3(1.,.35,.25)*core*.8,1.)*vA; }`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 14;
  }

  begin(): void {
    this.count = 0;
  }
  /** (bx, bz): kierunek, w który świeci lampa, czyli do tyłu auta; wide: średnica poświaty (m). */
  add(x: number, y: number, z: number, bx: number, bz: number, level: number, wide: number): void {
    if (this.count >= MOST || level <= 0.01) return;
    this.place.set([x, y, z, level], this.count * 4);
    this.back.set([bx, bz, wide], this.count * 3);
    this.count++;
  }
  /** height: wysokość obrazu w pikselach; z daleka błysk nie maleje poniżej kilku pikseli. */
  end(pixelsPerMetre: number, height: number, scale: number): void {
    const { geometry, material } = this.points;
    this.points.visible = this.count > 0;
    if (!this.count) return;
    geometry.setDrawRange(0, this.count);
    geometry.attributes['lamp']!.needsUpdate = geometry.attributes['back']!.needsUpdate = true;
    material.uniforms['uPixels']!.value = pixelsPerMetre;
    material.uniforms['uLeast']!.value = height * 0.012;
    material.uniforms['uScale']!.value = scale;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
