/** Iskry przy kontakcie aut: stała pula świecących punktów rysowana jednym poleceniem. */
import * as THREE from 'three';

const COUNT = 160;
const LIFE = 0.55;

type Vec3 = Readonly<Record<'x' | 'y' | 'z', number>>;

export class Sparks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly position = new Float32Array(COUNT * 3);
  private readonly velocity = new Float32Array(COUNT * 3);
  /** Wiek w częściach życia: 1 oznacza, że iskra zgasła. */
  private readonly age = new Float32Array(COUNT).fill(1);
  /** Wysokość jezdni, od której iskra się odbija. */
  private readonly floor = new Float32Array(COUNT);
  private next = 0;
  private alive = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('age', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uScale: { value: 1 } },
      vertexShader: `attribute float age; varying float vAge; uniform float uScale;
        void main() {
          vAge = age;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = age >= 1.0 ? 0.0 : max(2.0, 0.34 * (1.0 - 0.6 * age) * uScale / -p.z);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `varying float vAge;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.1, r) * (1.0 - vAge);
          gl_FragColor = vec4(mix(vec3(1.0, 0.9, 0.6), vec3(1.0, 0.35, 0.06), vAge) * a * 1.6, a);
        }`,
    });
    this.points = new THREE.Points(g, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 13;
  }

  /** Snop iskier w punkcie kontaktu; lecą z autem i trochę na boki. */
  burst({ x, y, z }: Vec3, vx: number, vz: number, count: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.next;
      this.next = (i + 1) % COUNT;
      const angle = Math.random() * 2 * Math.PI;
      const out = 2 + Math.random() * 7;
      const drag = 0.55 + Math.random() * 0.35;
      this.position.set([x + (Math.random() - 0.5) * 0.5, y + 0.35, z + (Math.random() - 0.5) * 0.5], i * 3);
      this.velocity.set(
        [vx * drag + Math.cos(angle) * out, 1.5 + Math.random() * 3.5, vz * drag + Math.sin(angle) * out],
        i * 3,
      );
      this.floor[i] = y + 0.05;
      this.age[i] = Math.random() * 0.3;
    }
    this.alive = LIFE;
  }

  update(dt: number, pixelsPerMetre: number): void {
    this.points.visible = this.alive > 0;
    if (!this.points.visible) return;
    this.alive -= dt;
    for (let i = 0; i < COUNT; i++) {
      if (this.age[i]! >= 1) continue;
      this.age[i] = Math.min(1, this.age[i]! + dt / LIFE);
      this.velocity[i * 3 + 1]! -= 9.8 * dt;
      for (let k = 0; k < 3; k++) this.position[i * 3 + k]! += this.velocity[i * 3 + k]! * dt;
      // iskra odbija się od jezdni
      if (this.position[i * 3 + 1]! < this.floor[i]!) {
        this.position[i * 3 + 1] = this.floor[i]!;
        this.velocity[i * 3 + 1]! *= -0.4;
      }
    }
    this.points.material.uniforms['uScale']!.value = pixelsPerMetre;
    this.points.geometry.attributes['position']!.needsUpdate = true;
    this.points.geometry.attributes['age']!.needsUpdate = true;
  }

  clear(): void {
    this.age.fill(1);
    this.alive = 0;
    this.points.visible = false;
  }
  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
