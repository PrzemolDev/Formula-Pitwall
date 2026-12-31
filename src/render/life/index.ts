/**
 * Żywe otoczenie toru: kibice, wiatr i ludzie przy torze. Moduł tylko czyta położenia aut i fakty o wyścigu.
 * Cały ruch zależy od czasu symulacji i osobnego ziarna obrazu, więc nic stąd nie wraca do wyścigu.
 */
import * as THREE from 'three';
import { mod } from '../../sim/track.ts';
import { FX } from '../effects.ts';
import type { ScenePath } from '../scene/path.ts';
import { Crowd } from './crowd.ts';
import { Flags } from './flags.ts';
import { Helicopter } from './helicopter.ts';
import { Neighbours } from './neighbours.ts';
import { fights, heardCheers, hushAt, type CrowdFacts, type SeenCar } from './pulse.ts';
import type { Around } from './surroundings.ts';
import { setWind, sway } from './wind.ts';

export interface LifeFrame {
  /** Zegar sceny (s), patrz pace.ts. */
  readonly time: number;
  readonly cars: readonly SeenCar[];
  readonly facts: CrowdFacts;
  readonly calm: boolean;
  readonly eye: THREE.Vector3;
  readonly pixels: number;
  readonly part: number;
}

export class Life {
  readonly group = new THREE.Group();
  readonly crowd: Crowd;
  private readonly flags: Flags;
  private readonly helicopter: Helicopter;
  private readonly neighbours: Neighbours | null;
  private readonly length: number;
  private rain: number;

  /** world: narysowane otoczenie; trawa na jego ziemi też dostaje wiatr. fill: widownia z planu toru. around: droga i lotnisko obok toru. */
  constructor(
    path: ScenePath,
    mood: { readonly night: boolean; readonly rain: boolean },
    world: THREE.Object3D | null = null,
    fill: Readonly<Record<string, number>> = {},
    around: Around | null = null,
  ) {
    this.length = path.len;
    this.rain = Number(mood.rain);
    this.crowd = new Crowd(path, mood.night, fill);
    this.flags = new Flags(path, mood.night);
    this.helicopter = new Helicopter(path, mood.rain);
    this.group.add(this.crowd.group, this.flags.group, this.helicopter.group);
    this.neighbours = around && new Neighbours(around, path.GY ?? (() => 0), mood.night);
    if (this.neighbours) this.group.add(this.neighbours.group);
    world?.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      // ziemię i pobocza poznaje się po wspólnej funkcji, która liczy ich kolor
      if (m instanceof THREE.MeshStandardMaterial && m.customProgramCacheKey().includes('groundCol(')) sway(m, 'grass');
    });
  }

  /** Zmienna pogoda: wiatr rośnie z deszczem, a śmigłowiec nie lata, dopóki pada. */
  setRain(rain: number): void {
    this.rain = rain;
    this.helicopter.rain = rain > 0.1;
  }

  update({ time, cars, facts, calm, eye, pixels, part }: LifeFrame): void {
    setWind(time, this.rain, FX.wind.value, calm);
    this.flags.update();
    this.helicopter.update(time, cars);
    this.neighbours?.update(time, calm);
    const { length } = this;
    this.crowd.update({
      time,
      length,
      cars: cars.map(({ x, z, distance, racing }) => ({ x, z, s: mod(distance, length), weight: racing ? 1 : 0.35 })),
      fights: fights(cars, length),
      cheers: heardCheers(facts.cheers, time, 4),
      hush: hushAt(facts.hush, time),
      calm,
      eye,
      pixels,
      part,
    });
  }

  dispose(): void {
    this.crowd.dispose();
    this.flags.dispose();
    this.helicopter.dispose();
    this.neighbours?.dispose();
  }
}
