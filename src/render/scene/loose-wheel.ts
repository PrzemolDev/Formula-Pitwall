/**
 * Koło urwane w scenariuszu z wypadkiem: odskakuje od bariery, podskakuje, toczy się dalej niż auto i kładzie się przy
 * barierze, poza linią jazdy. Położenie jest gotowym wzorem od czasu i miejsca uderzenia, więc u każdego gracza i po
 * odświeżeniu strony koło leży dokładnie tam samo. Tylko obraz: nikt o nie nie zahacza.
 */
import * as THREE from 'three';
import type { Torn } from '../../sim/burst.ts';
import { wallAt, type Track } from '../../sim/track.ts';
import { TYRES, tyreMaterial, tyreTexture, type TyreMaterial } from './tyre.ts';

const RADIUS = 0.354;
const HALF_WIDTH = 0.19;
/** Kolejne podskoki: czas w powietrzu (s). */
const HOPS = [0.95, 0.62, 0.4, 0.22] as const;
/** Koło przewraca się między tymi sekundami. */
const FALL = [2.3, 3.5] as const;
/** Tyle metrów od bariery odskakuje i tak daleko od niej się kładzie. */
const JUMP = 2.3;
const REST = 0.55;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface WheelSpot {
  readonly distance: number;
  readonly lateral: number;
  /** Środek koła nad jezdnią (m). */
  readonly height: number;
  /** Obrót wokół osi i przechył: 0 stoi, 1/2 pi leży na boku. */
  readonly roll: number;
  readonly lean: number;
}

/** Gdzie jest koło po tylu sekundach od uderzenia. */
export function wheelSpot(track: Track, torn: Torn, seconds: number): WheelSpot {
  const t = Math.max(0, seconds);
  const reach = clamp(torn.speed * 0.7, 14, 48);
  const way = reach * (1 - Math.exp((-torn.speed * t) / reach));
  const side = torn.lateral < 0 ? -1 : 1;
  const distance = torn.distance + way;
  const wall = wallAt(track, distance, side) - REST;
  const settled = smooth(0.4, 3, t);
  const base = Math.abs(torn.lateral) * (1 - settled) + wall * settled;
  const lateral = side * Math.min(wall, base - JUMP * Math.sin(Math.PI * clamp(t / 3, 0, 1)));
  let up = 0;
  let left = t;
  for (const hop of HOPS) {
    if (left < hop) {
      up = 4.9 * left * (hop - left);
      break;
    }
    left -= hop;
  }
  // tuż przed końcem koło jeszcze się chwieje
  const lean = (Math.PI / 2) * smooth(FALL[0], FALL[1], t) + 0.16 * Math.sin(t * 9) * (1 - smooth(1.2, FALL[1], t));
  const height = up + RADIUS * Math.abs(Math.cos(lean)) + HALF_WIDTH * Math.abs(Math.sin(lean));
  return { distance, lateral, height, roll: way / RADIUS, lean };
}

export class LooseWheel {
  readonly g = new THREE.Group();
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, TyreMaterial>;
  private readonly bricks: readonly THREE.BufferGeometry[];

  /** wheels: bryły kół w kolejności takiej jak w symulacji. */
  constructor(wheels: readonly THREE.BufferGeometry[]) {
    this.bricks = wheels;
    this.mesh = new THREE.Mesh(wheels[0], tyreMaterial(TYRES.M));
    this.mesh.castShadow = true;
    this.g.rotation.order = 'YXZ';
    this.g.add(this.mesh);
    this.g.visible = false;
  }

  /** heading: kierunek toru w tym miejscu (rad), scale: powiększenie takie jak bolidów. */
  place(
    spot: WheelSpot,
    { x, y, z }: { x: number; y: number; z: number },
    heading: number,
    scale: number,
    { wheel, compound }: { wheel: number; compound: keyof typeof TYRES },
  ): void {
    this.g.visible = true;
    this.mesh.geometry = this.bricks[wheel]!;
    const map = tyreTexture(TYRES[compound]);
    if (this.mesh.material.map !== map) this.mesh.material.map = map;
    this.g.position.set(x, y + 0.02 + spot.height * scale, z);
    this.g.rotation.set(spot.lean, heading, 0);
    this.mesh.rotation.z = -spot.roll;
    this.g.scale.setScalar(scale);
  }

  hide(): void {
    this.g.visible = false;
  }
  dispose(): void {
    this.mesh.material.dispose();
  }
}
