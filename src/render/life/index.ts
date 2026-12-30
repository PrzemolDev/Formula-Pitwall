/**
 * Żywe otoczenie toru: kibice, wiatr i ludzie przy torze. Moduł tylko czyta położenia aut i fakty o wyścigu.
 * Cały ruch zależy od czasu symulacji i osobnego ziarna obrazu, więc nic stąd nie wraca do wyścigu.
 */
import * as THREE from 'three';
import { mod } from '../../sim/track.ts';
import { FX } from '../effects.ts';
import type { ScenePath } from '../scene/path.ts';
import { Crowd } from './crowd.ts';
import { fights, heardCheers, hushAt, type CrowdFacts, type SeenCar } from './pulse.ts';
import { setWind } from './wind.ts';

export interface LifeFrame {
  /** Krok wyścigu razem z ułamkiem, w sekundach. */
  readonly time: number;
  /** Czas obrazu (s), potrzebny dopiero wtedy, gdy wyścig się skończył i kroki stoją. */
  readonly dt: number;
  readonly finished: boolean;
  readonly cars: readonly SeenCar[];
  readonly facts: CrowdFacts;
  readonly calm: boolean;
  readonly eye: THREE.Vector3;
  readonly pixels: number;
}

export class Life {
  readonly group = new THREE.Group();
  readonly crowd: Crowd;
  private readonly length: number;
  private readonly rain: boolean;
  /** Po mecie wszystkich aut symulacja stoi, a flagi i ludzie nie powinni zastygnąć. */
  private after = 0;
  private last = -1;

  constructor(path: ScenePath, mood: { readonly night: boolean; readonly rain: boolean }) {
    this.length = path.len;
    this.rain = mood.rain;
    this.crowd = new Crowd(path, mood.night);
    this.group.add(this.crowd.group);
  }

  update({ time, dt, finished, cars, facts, calm, eye, pixels }: LifeFrame): void {
    this.after = finished && time === this.last ? this.after + dt : 0;
    this.last = time;
    const now = time + this.after;
    setWind(now, this.rain, FX.wind.value, calm);
    const { length } = this;
    this.crowd.update({
      time: now,
      length,
      cars: cars.map(({ x, z, distance, racing }) => ({ x, z, s: mod(distance, length), weight: racing ? 1 : 0.35 })),
      fights: fights(cars, length),
      cheers: heardCheers(facts.cheers, now, 4),
      hush: hushAt(facts.hush, now),
      calm,
      eye,
      pixels,
    });
  }

  dispose(): void {
    this.crowd.dispose();
  }
}
