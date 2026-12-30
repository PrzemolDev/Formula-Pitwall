/**
 * Ujęcia transmisyjne: kamera z pobocza, pokładowa i z powietrza. Czysta matematyka, bez three.js. Każde ujęcie wie,
 * kiedy nie ma dobrego widoku, i zwraca wtedy null: zostaje pewny widok ze śmigłowca.
 */
import { mod } from '../../sim/track.ts';
import type { CameraState } from '../camera.ts';
import type { TrackCameras } from './cameras.data.ts';

export const ANGLES = ['heli', 'side', 'board', 'air'] as const;
/** heli to zwykły widok gry. */
export type Angle = (typeof ANGLES)[number];
type Point = readonly [x: number, y: number, z: number];

export interface Shot {
  readonly eye: Point;
  readonly look: Point;
  /** Pionowy kąt widzenia (stopnie). */
  readonly fov: number;
  readonly near: number;
}
/** Oglądane auto w świecie; s to metr okrążenia. */
export interface Subject {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly s: number;
}

/** Kamera na wsporniku za głową kierowcy (m względem środka auta: do przodu i w górę). */
export const ON_BOARD = { eye: [-0.95, 1.3], look: [13, 0.1], fov: 58, near: 0.2 } as const;
/** Najmniejsza połowa wysokości i szerokości kadru z pobocza (m) oraz granice przybliżenia. */
const FRAME = { high: 3.6, wide: 7.5, narrowest: 3, widest: 58 };
/** Rywal w takiej odległości (m) jest jeszcze w kadrze. */
const GROUP = 42;
/** Widok z powietrza jest tyle razy dalej niż ze śmigłowca, a pochylenie zależy od tego, co stoi przy torze. */
const AIR = { away: 1.6, turn: -0.42, tilt: [0.6, 0.72, 0.98], spot: 20 };

const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export class Broadcast {
  private readonly cameras: TrackCameras | undefined;
  private readonly length: number;
  private camera = -1;
  private readonly offset = { x: 0, z: 0 };
  private tilt = 0;
  /** Powiększenie wybrane przez gracza: mniej to bliżej. */
  zoom = 1;

  constructor(length: number, cameras: TrackCameras | undefined) {
    this.length = length;
    this.cameras = cameras;
  }

  /** Numer kamery z pobocza, która widzi ten metr toru, albo -1. */
  cameraAt(s: number): number {
    const at = mod(s, this.length);
    return (this.cameras?.side ?? []).findIndex(([, , , from, to]) =>
      from < to ? at >= from && at < to : at >= from || at < to,
    );
  }

  /**
   * Kamera z pobocza jedzie obiektywem za autem. Gdy obok jest rywal, środek kadru płynnie przesuwa się między oba auta.
   * Po cięciu na następną kamerę kadr ustawia się od razu, bo dojazd przez pół toru wyglądałby jak błąd.
   */
  side(car: Subject, others: readonly Subject[], aspect: number, dt: number, snap: boolean): Shot | null {
    const found = this.cameraAt(car.s);
    const spot = this.cameras?.side[found];
    if (!spot) {
      this.camera = -1;
      return null;
    }
    const cut = snap || found !== this.camera;
    this.camera = found;
    let near: Subject | null = null;
    let least = GROUP;
    for (const o of others) {
      const d = Math.hypot(o.x - car.x, o.z - car.z);
      if (d < least) [near, least] = [o, d];
    }
    const move = cut ? 1 : ease(2.2, dt);
    this.offset.x += ((near ? (near.x - car.x) / 2 : 0) - this.offset.x) * move;
    this.offset.z += ((near ? (near.z - car.z) / 2 : 0) - this.offset.z) * move;
    const spread = Math.hypot(this.offset.x, this.offset.z);
    const [x, y, z] = spot;
    const look: Point = [car.x + this.offset.x, car.y + 0.6, car.z + this.offset.z];
    const away = Math.hypot(look[0] - x, look[1] - y, look[2] - z);
    const half = Math.max(FRAME.high, (FRAME.wide + spread) / aspect) * this.zoom;
    const fov = (2 * Math.atan(half / Math.max(1, away)) * 180) / Math.PI;
    return { eye: [x, y, z], look, fov: Math.min(FRAME.widest, Math.max(FRAME.narrowest, fov)), near: 0.5 };
  }

  /** Szerokie ujęcie z powietrza liczy się z gładkiego ruchu śmigłowca, więc samo też jest gładkie. */
  air(from: CameraState, s: number, dt: number, snap: boolean): CameraState | null {
    const levels = this.cameras?.air ?? '';
    // tor bez pomiaru: pochylenie takie jak w zwykłym widoku
    let level = levels ? 2 : 1;
    if (levels)
      for (let m = -40; m <= 100; m += AIR.spot)
        level = Math.min(level, Number(levels[Math.floor(mod(s + m, this.length) / AIR.spot)] ?? 1));
    if (level === 0) {
      this.tilt = 0;
      return null;
    }
    const wanted = AIR.tilt[level]!;
    this.tilt = snap || !this.tilt ? wanted : this.tilt + (wanted - this.tilt) * ease(0.9, dt);
    return { ...from, dist: from.dist * AIR.away * this.zoom, tilt: this.tilt, head: from.head + AIR.turn };
  }

  /** Czy to ujęcie ma teraz dobry widok na ten metr toru. */
  sees(angle: Angle, s: number): boolean {
    if (angle === 'side') return this.cameraAt(s) >= 0;
    return angle !== 'air' || this.cameras?.air[Math.floor(mod(s, this.length) / AIR.spot)] !== '0';
  }

  zoomBy(factor: number): void {
    this.zoom = Math.min(1.9, Math.max(0.55, this.zoom * factor));
  }
}
