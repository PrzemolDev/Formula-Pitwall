/** Dym spod kół i kurz z pobocza: stała pula kłębów rysowana jednym poleceniem, bez tworzenia obiektów w trakcie jazdy. */
import * as THREE from 'three';

const COUNT = 220;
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
  /** 0 biały dym z opon, 1 kurz z pobocza. */
  private readonly dust = new Float32Array(COUNT);

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('state', new THREE.BufferAttribute(this.state, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('dust', new THREE.BufferAttribute(this.dust, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 1 } },
      vertexShader: `attribute vec2 state; attribute float dust; varying float vAge; varying float vDust; uniform float uScale;
        void main() {
          vAge = state.x;
          vDust = dust;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          float size = state.y * (0.7 + 2.6 * sqrt(state.x));
          gl_PointSize = state.x >= 1.0 ? 0.0 : size * uScale / -p.z;
          gl_Position = projectionMatrix * p;
          // płaski kłąb nie może chować się pod jezdnią, więc jego głębia jest przesunięta ku kamerze
          vec4 nearer = projectionMatrix * vec4(p.xy, p.z + size * 0.6, 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }`,
      fragmentShader: `varying float vAge; varying float vDust;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.0, r) * (1.0 - vAge) * smoothstep(0.0, 0.06, vAge) * 0.3;
          if (a < 0.004) discard;
          gl_FragColor = vec4(mix(vec3(0.93, 0.93, 0.92), vec3(0.62, 0.53, 0.39), vDust), a);
        }`,
    });
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 12;
  }

  /** Ułamek zwykłej liczby cząstek. */
  density = 1;

  /** Dodaje dym w miejscu styku koła z torem; prędkość auta tylko trochę ciągnie go za sobą. */
  emit({ x, y, z }: Vec3, vx: number, vz: number, scale: number, dt: number, dust = 0): void {
    this.due += dt * 130 * this.density;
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
      this.dust[i] = dust;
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
    this.points.geometry.attributes['dust']!.needsUpdate = true;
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
