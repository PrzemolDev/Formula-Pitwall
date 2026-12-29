import { beforeAll, describe, expect, it } from 'vitest';
import { FloorContact, type Underside } from '../src/render/floor.ts';
import { FX } from '../src/render/effects.ts';
import type { PatterPlace } from '../src/render/scene/patter.ts';
import type { Wet } from '../src/render/scene/spray.ts';

const calm: Underside = { speed: 80, dip: 0, kerb: 0, bare: false };
/** Ile snopów iskier powstaje w tylu sekundach jazdy. */
const hits = (floor: FloorContact, seconds: number, at: (t: number) => Underside, fps = 60): number => {
  let n = 0;
  for (let i = 0; i < seconds * fps; i++) if (floor.update(at(i / fps), 1 / fps, false) > 0) n++;
  return n;
};

/** Rysowanie na płótnie zastępuje atrapa: tu liczy się tylko ruch cząstek i wielkość zapasu. */
beforeAll(() => {
  const context = new Proxy({}, { get: () => () => ({ addColorStop: () => undefined }), set: () => true });
  Object.assign(globalThis, { document: { createElement: () => ({ getContext: () => context }) } });
});

describe('iskry spod podłogi', () => {
  it('na równej drodze nie ma ich wcale, nawet przy pełnej prędkości', () => {
    expect(hits(new FloorContact(), 60, () => calm)).toBe(0);
  });

  it('zagłębienie drogi daje jeden snop, a nie ciągły ogień', () => {
    const floor = new FloorContact();
    // dwie sekundy w zagłębieniu, a potem znowu równo
    expect(hits(floor, 4, (t) => ({ ...calm, dip: t > 1 && t < 3 ? 5 : 0 }))).toBe(1);
    expect(hits(floor, 1, () => ({ ...calm, dip: 5 }))).toBe(1);
  });

  it('powoli auto nie sięga asfaltu', () => {
    expect(hits(new FloorContact(), 5, (t) => ({ ...calm, speed: 40, dip: t > 1 ? 9 : 0, kerb: 0.07 }))).toBe(0);
  });

  it('wysoka tarka przy dużej prędkości daje snop, a niska nie', () => {
    const over = (kerb: number): number =>
      hits(new FloorContact(), 2, (t) => ({ ...calm, kerb: t > 0.5 && t < 0.9 ? kerb : 0 }));
    expect(over(0.07)).toBe(1);
    expect(over(0.03)).toBe(0);
  });

  it('bez opony trze krótko i z przerwami, tak samo przy 30 i 144 klatkach', () => {
    for (const fps of [30, 60, 144]) {
      const n = hits(new FloorContact(), 20, () => ({ ...calm, speed: 40, bare: true }), fps);
      expect(n).toBeGreaterThan(11);
      expect(n).toBeLessThan(20);
    }
  });

  it('pauza i przewinięcie nie robią iskier', () => {
    const floor = new FloorContact();
    expect(floor.update({ ...calm, dip: 9 }, 0, false)).toBe(0);
    floor.update({ ...calm, bare: true }, 0.1, false);
    floor.rest();
    expect(floor.update(calm, 0.1, true)).toBe(0);
  });
});

describe('zapasy cząstek', () => {
  it('iskry mieszczą się w stałej puli i gasną', async () => {
    const { Sparks, SPARKS } = await import('../src/render/scene/sparks.ts');
    const sparks = new Sparks();
    const { array } = sparks.mesh.geometry.attributes['place']!;
    for (let i = 0; i < 50; i++) sparks.burst({ x: i, y: 0, z: 0 }, 60, 0, 80, i % 2 === 0);
    expect(array.length).toBe(SPARKS * 4);
    sparks.update(0.1, 900, 1920, 1080);
    expect(sparks.mesh.visible).toBe(true);
    sparks.update(1, 900, 1920, 1080);
    expect(sparks.mesh.visible).toBe(false);
  });

  it('krople spod kół nie zabierają miejsca mgle', async () => {
    const { Spray } = await import('../src/render/scene/spray.ts');
    const wet: Wet = {
      ...{ at: { x: 0, y: 0, z: 0 }, tx: 1, tz: 0, speed: 80, scale: 1, water: 1, off: false },
      ...{ puddle: [0, 0], crowd: 0, emitters: 1 },
    };
    const mist = (near: boolean): number => {
      const spray = new Spray();
      spray.setup(2600, false);
      for (let i = 0; i < 120; i++) {
        spray.emit(wet, 1 / 60, near);
        spray.update(1 / 60, 40, false);
      }
      const shape = spray.mesh.geometry.attributes['shape']!.array;
      let n = 0;
      for (let i = 0; i < 2600; i++) if (shape[i * 4 + 2]! > 0 && shape[i * 4 + 3]! < 1) n++;
      return n;
    };
    expect(mist(true) / mist(false)).toBeGreaterThan(0.85);
    expect(mist(true) / mist(false)).toBeLessThan(1.15);
  });

  it('bez ulewy, z daleka i przy suwaku na zerze uderzenia kropel nic nie kosztują', async () => {
    const { Patter } = await import('../src/render/scene/patter.ts');
    const patter = new Patter();
    const place: PatterPlace = {
      ...{ at: { x: 0, y: 0, z: 0 }, slope: [0, 0], road: [1, 0, 0, 0], half: 6 },
      ...{ dist: 30, screen: [1920, 1080] },
    };
    patter.setup(0, false);
    patter.update(place, 1, []);
    expect(patter.mesh.visible).toBe(false);
    patter.setup(2000, false);
    patter.update(place, 1, []);
    expect(patter.mesh.visible).toBe(true);
    patter.update({ ...place, dist: 300 }, 1, []);
    expect(patter.mesh.visible).toBe(false);
    FX.bits.value = 0;
    patter.update(place, 1, []);
    expect(patter.mesh.visible).toBe(false);
    FX.bits.value = 1;
  });
});
