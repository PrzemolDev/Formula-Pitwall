import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signalLevels } from '../src/render/safety-car/safety-car.ts';
import { MAX_STEER, RADIUS, SAFETY_CAR_WHEELS, SafetyCarWheels } from '../src/render/safety-car/wheels.ts';

const FOLDER = new URL('../src/render/safety-car/', import.meta.url);
interface Node {
  name: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
}
interface Gltf {
  nodes: Node[];
  meshes: Array<{ primitives: Array<{ indices: number }> }>;
  accessors: Array<{ count: number }>;
}
const read = (file: string): Gltf => {
  const data = readFileSync(new URL(file, FOLDER));
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()) as Gltf;
};

describe('Safety Car: ruch kół', () => {
  it('koło obraca się o drogę podzieloną przez promień i staje razem z autem', () => {
    const w = new SafetyCarWheels();
    w.roll(1, 20, 0);
    for (const a of w.angle) expect(a).toBeCloseTo(1 / RADIUS, 9);
    const before = [...w.angle];
    w.roll(0, 0, 0);
    expect(w.angle).toEqual(before);
    expect(w.blur).toEqual([0, 0, 0, 0]);
  });
  it('w prawym zakręcie koła skręcają w prawo, wewnętrzne mocniej i wolniej się toczy', () => {
    const w = new SafetyCarWheels();
    w.roll(1, 15, 0.02);
    expect(w.steer[0]).toBeGreaterThan(0);
    expect(w.steer[1]).toBeGreaterThan(w.steer[0]!);
    expect(w.angle[1]).toBeLessThan(w.angle[0]!);
  });
  it('skręt ma granicę także w najciaśniejszym zakręcie', () => {
    const w = new SafetyCarWheels();
    w.roll(1, 10, -0.2);
    expect(w.steer).toEqual([-MAX_STEER, -MAX_STEER]);
  });
});

describe('Safety Car: sygnały', () => {
  const times = Array.from({ length: 960 }, (_, i) => i / 1000);
  it('pomarańczowe grupy błyskają na zmianę, a nigdy obie pełną mocą', () => {
    const levels = times.map((t) => signalLevels('orange', t));
    expect(Math.max(...levels.map((l) => l.a))).toBe(1);
    expect(Math.max(...levels.map((l) => l.b))).toBe(1);
    expect(levels.some((l) => l.a === 1 && l.b === 1)).toBe(false);
    expect(levels.every((l) => l.green === 0)).toBe(true);
  });
  it('zielony i brak sygnału gaszą pomarańczowe', () => {
    for (const t of times) {
      expect(signalLevels('green', t)).toMatchObject({ a: 0, b: 0 });
      expect(signalLevels('off', t)).toEqual({ a: 0, b: 0, green: 0 });
    }
  });
});

describe('Safety Car: pliki modelu', () => {
  it.each(['race.glb', 'far.glb'])('%s ma wszystkie ruchome części, a osie kół zgadzają się z kodem', (file) => {
    const { nodes } = read(file);
    const find = (name: string): Node => nodes.find((n) => n.name === name)!;
    for (const name of [
      'Body',
      'Glass',
      'Flap',
      'FlapHinge',
      'Head',
      'Tail',
      'BeaconA',
      'BeaconB',
      'WingA',
      'WingB',
      'WingG',
      'Roof',
    ])
      expect(find(name), name).toBeDefined();
    ['FL', 'FR', 'RL', 'RR'].forEach((w, i) => {
      const { side, x, z } = SAFETY_CAR_WHEELS[i]!;
      const [px, py, pz] = find(`Hub_${w}`).translation!;
      expect([px, py, pz].map((v) => Number(v!.toFixed(4)))).toEqual([x, RADIUS, side * z]);
    });
  });
  it('oba pliki po zapisaniu w jednym pliku HTML zajmują mniej niż 1 MB, z zapasem na kod', () => {
    const bytes = ['race.glb', 'far.glb'].reduce((sum, f) => sum + statSync(new URL(f, FOLDER)).size, 0);
    expect((bytes * 4) / 3).toBeLessThan(970_000);
  });
});
