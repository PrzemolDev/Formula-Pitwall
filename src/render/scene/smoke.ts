/** Dym spod kół i kurz z pobocza: stała pula kłębów rysowana jednym poleceniem, bez tworzenia obiektów w trakcie jazdy. */
import * as THREE from 'three';
import { FX } from '../effects.ts';
import { puff } from './puff.ts';

const COUNT = 420;
const LIFE = 1.1;

type Vec3 = Readonly<Record<'x' | 'y' | 'z', number>>;

export class Smoke {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly position = new Float32Array(COUNT * 3);
  /** Wiek w częściach życia (1 = kłąb zniknął) i wielkość. */
  private readonly state = new Float32Array(COUNT * 2).fill(1);
  private readonly velocity = new Float32Array(COUNT * 3);
  private next = 0;
  private alive = 0;
  private due = 0;
  /** 0 biały dym z opon, 1 kurz z pobocza, i los, od którego zależy kształt kłębu. */
  private readonly look = new Float32Array(COUNT * 2);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('state', new THREE.BufferAttribute(this.state, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uScale: { value: 1 },
        uMap: { value: puff() },
        uTone: { value: new THREE.Color(0.93, 0.93, 0.92) },
        uK: FX.bits,
      },
      vertexShader: `attribute vec2 state,look; varying float vAge; varying vec3 vL; uniform float uScale,uK;
        void main() {
          vAge = state.x;
          float turn = look.y * 6.2832 + state.x * (look.y - 0.5) * 2.0;
          vL = vec3(look.x, cos(turn), sin(turn));
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          float size = state.y * mix(0.7 + 2.6 * sqrt(state.x), (0.45 + 3.1 * sqrt(state.x)) * (0.8 + 0.5 * look.y), uK);
          gl_PointSize = state.x >= 1.0 ? 0.0 : size * uScale / -p.z;
          gl_Position = projectionMatrix * p;
          // płaski kłąb nie może chować się pod jezdnią, więc jego głębia jest przesunięta ku kamerze
          vec4 nearer = projectionMatrix * vec4(p.xy, p.z + size * 0.6, 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }`,
      fragmentShader: `varying float vAge; varying vec3 vL; uniform sampler2D uMap; uniform vec3 uTone; uniform float uK;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float ball = smoothstep(1.0, 0.0, length(p) * 2.0) * 0.3;
          // obrócony, nierówny kłąb: jest ich więcej, ale każdy jest rzadszy
          vec2 q = vec2(p.x * vL.y - p.y * vL.z, p.x * vL.z + p.y * vL.y) * 0.96 + 0.5;
          float wisp = texture2D(uMap, vec2(clamp(q.x, 0.01, 0.99) * 0.5, q.y)).a * smoothstep(1.0, 0.6, length(p) * 2.0) * 0.36;
          float a = mix(ball, wisp, uK) * mix(1.0 - vAge, pow(1.0 - vAge, 1.4), uK) * smoothstep(0.0, 0.06, vAge);
          if (a < 0.004) discard;
          // dym nie świeci: w nocy jest ciemny jak wszystko wokół, a góra kłębu łapie trochę więcej światła
          vec3 white = mix(vec3(0.93, 0.93, 0.92), uTone * (1.0 - 0.22 * smoothstep(-0.3, 0.4, p.y)), uK);
          vec3 soil = mix(vec3(0.62, 0.53, 0.39), uTone * vec3(0.67, 0.57, 0.43), uK);
          gl_FragColor = vec4(mix(white, soil, vL.x), a);
        }`,
    });
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 12;
  }

  /** Barwa dymu w tym świetle. */
  setTone(tone: string): void {
    (this.points.material.uniforms['uTone']!.value as THREE.Color).setStyle(tone, THREE.LinearSRGBColorSpace);
  }

  /** Ułamek zwykłej liczby cząstek. */
  density = 1;

  /** Dodaje dym w miejscu styku koła z torem; prędkość auta tylko trochę ciągnie go za sobą. */
  emit({ x, y, z }: Vec3, vx: number, vz: number, scale: number, dt: number, dust = 0): void {
    this.due += dt * (130 + 170 * FX.bits.value) * this.density;
    for (; this.due >= 1; this.due--) {
      const i = this.next;
      this.next = (i + 1) % COUNT;
      const back = Math.random() * dt;
      this.position.set([x - vx * back, y + 0.2, z - vz * back], i * 3);
      const drift = 0.25 + Math.random() * 0.25;
      this.velocity.set(
        [vx * drift + (Math.random() - 0.5) * 2.4, 0.7 + Math.random() * 1.1, vz * drift + (Math.random() - 0.5) * 2.4],
        i * 3,
      );
      this.state.set([0, scale * (0.7 + Math.random() * 0.6)], i * 2);
      this.look.set([dust, Math.random()], i * 2);
      this.alive = LIFE;
    }
  }

  update(dt: number, pixelsPerMetre: number): void {
    this.points.visible = this.alive > 0;
    if (!this.points.visible) return;
    this.alive -= dt;
    const slow = Math.exp(-1.8 * dt);
    for (let i = 0; i < COUNT; i++) {
      if (this.state[i * 2]! >= 1) continue;
      this.state[i * 2] = Math.min(1, this.state[i * 2]! + dt / LIFE);
      for (let k = 0; k < 3; k++) {
        this.position[i * 3 + k]! += this.velocity[i * 3 + k]! * dt;
        this.velocity[i * 3 + k]! *= slow;
      }
    }
    this.points.material.uniforms['uScale']!.value = pixelsPerMetre;
    this.points.geometry.attributes['position']!.needsUpdate = true;
    this.points.geometry.attributes['state']!.needsUpdate = true;
    this.points.geometry.attributes['look']!.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < COUNT; i++) this.state[i * 2] = 1;
    this.alive = 0;
    this.points.visible = false;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
