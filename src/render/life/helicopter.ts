/**
 * Próba: śmigłowiec transmisji przy prowadzącej grupie aut. Domyślnie wyłączona. Zwykła kamera wyścigu patrzy w dół
 * z podobnej wysokości, więc na Monzy i Spielbergu maszyna nie trafiła w żaden ze 160 sprawdzonych kadrów, a w Monako
 * w jeden, i wtedy zasłoniła auta. Na widoku całego toru ma 6-10 pikseli. Zostaje dla szerokich ujęć z powietrza.
 * W ulewie nie lata i nie rysuje żadnego obrazu z własnej kamery.
 */
import * as THREE from 'three';
import { mod } from '../../sim/track.ts';
import { FX } from '../effects.ts';
import { Geo } from '../scene/geo.ts';
import type { ScenePath } from '../scene/path.ts';
import { Beat } from './pace.ts';
import type { SeenCar } from './pulse.ts';

/** Metry nad torem i obok niego. Leci trochę za grupą, żeby jej nie zasłaniać z góry. */
const UP = 78;
const ASIDE = 55;
const BEHIND = 30;
/** Jak szybko nadrabia odległość od wyznaczonego miejsca (1/s): ciężka maszyna płynie, a nie skacze. */
const CATCH = 0.55;
const SPIN = 34;

function machine(): THREE.BufferGeometry {
  const g = new Geo();
  g.add(new THREE.SphereGeometry(1, 12, 8), '#e9ecef', new THREE.Matrix4().makeScale(2.6, 1.15, 1.1));
  g.add(new THREE.SphereGeometry(0.86, 10, 7), '#1b2530', new THREE.Matrix4().makeTranslation(1.5, 0.12, 0));
  g.tube([-1.8, 0.35, 0], [-7.2, 0.75, 0], 0.42, '#e9ecef', 8, 0.17);
  g.box(-7.1, 0.7, 0, 0.9, 1.7, 0.12, 0, '#2f6f8f');
  g.tube([0, 1, 0], [0, 1.75, 0], 0.16, '#3a3e45', 6);
  for (const z of [-1, 1]) {
    g.tube([-1.7, -1.55, z], [2, -1.55, z], 0.07, '#3a3e45', 5);
    for (const x of [-0.8, 0.9]) g.tube([x, -1.5, z], [x, -0.7, z * 0.6], 0.05, '#3a3e45', 4);
  }
  // kula z kamerą pod nosem
  g.add(new THREE.SphereGeometry(0.36, 8, 6), '#17181b', new THREE.Matrix4().makeTranslation(1.9, -1.05, 0));
  return g.build() as THREE.BufferGeometry;
}

export class Helicopter {
  readonly group = new THREE.Group();
  private readonly path: ScenePath;
  /** W deszczu śmigłowiec nie lata. */
  rain: boolean;
  private readonly rotor: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly body: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly beat = new Beat();
  private readonly goal = new THREE.Vector3();

  constructor(path: ScenePath, rain: boolean) {
    this.path = path;
    this.rain = rain;
    this.body = new THREE.Mesh(machine(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }));
    const blades = new THREE.BufferGeometry();
    const b: number[] = [];
    for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const at = (r: number, w: number): number[] => [
        Math.cos(a) * r - Math.sin(a) * w,
        1.8,
        Math.sin(a) * r + Math.cos(a) * w,
      ];
      b.push(...at(0, -0.16), ...at(5.4, -0.16), ...at(5.4, 0.16), ...at(0, -0.16), ...at(5.4, 0.16), ...at(0, 0.16));
    }
    blades.setAttribute('position', new THREE.Float32BufferAttribute(b, 3));
    this.rotor = new THREE.Mesh(blades, new THREE.MeshBasicMaterial({ color: '#23262b', side: THREE.DoubleSide }));
    this.group.add(this.body, this.rotor);
    this.group.visible = false;
  }

  update(time: number, cars: readonly SeenCar[]): void {
    const on = FX.helicopter.value > 0 && !this.rain;
    this.group.visible = on;
    const beat = on && this.beat.next(time);
    const first = cars.filter((c) => c.onTrack).sort((a, b) => b.distance - a.distance)[0];
    if (!beat || !first) return;
    const { len } = this.path;
    const s = mod(first.distance - BEHIND, len);
    const p = this.path.at(s, ASIDE, UP);
    this.goal.set(p.x, p.y, p.z);
    const { position, rotation } = this.group;
    const [x, z] = [position.x, position.z];
    if (beat.fresh) position.copy(this.goal);
    else position.lerp(this.goal, 1 - Math.exp(-CATCH * beat.dt));
    const [dx, dz] = [position.x - x, position.z - z];
    const speed = beat.fresh ? 0 : Math.hypot(dx, dz) / beat.dt;
    if (speed > 3) rotation.set(0, -Math.atan2(dz, dx), -Math.min(0.22, speed / 260));
    else if (beat.fresh) rotation.set(0, -Math.atan2(p.tz, p.tx), 0);
    this.rotor.rotation.y = -((time * SPIN) % (Math.PI * 2));
  }

  dispose(): void {
    for (const m of [this.body, this.rotor]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
