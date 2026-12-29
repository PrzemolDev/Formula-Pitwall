import { describe, expect, it } from 'vitest';
import { Kerbs } from '../src/render/scene/kerbs.ts';
import { Suspension } from '../src/render/suspension.ts';

const FLAT = [0, 0, 0, 0];
/** Lewe koła wjeżdżają na tarkę na pół sekundy: najpierw przód, a tył po 57 ms, jak przy 60 m/s. */
const kerb = (t: number): number[] => {
  const on = (at: number): number => (at > 0.2 && at < 0.7 ? 0.07 : 0);
  return [on(t), 0, on(t - 0.057), 0];
};
function run(fps: number, load: (t: number) => { ground: number[]; forward?: number; sideways?: number }) {
  const car = new Suspension();
  const rows: Array<{ t: number; y: number; pitch: number; roll: number; wheels: number[]; ground: number[] }> = [];
  for (let n = 0; n <= 2 * fps; n++) {
    const t = n / fps;
    const { ground, forward = 0, sideways = 0 } = load(t);
    car.update({ ground, forward, sideways }, n ? 1 / fps : 0, n === 0);
    rows.push({ t, ...car.body, wheels: [...car.wheels], ground });
  }
  return rows;
}

describe('zawieszenie', () => {
  it('na gładkiej prostej ze stałą prędkością nic nie drga', () => {
    for (const r of run(60, () => ({ ground: FLAT }))) {
      expect([r.y, r.pitch, r.roll]).toEqual([0, 0, 0]);
      expect(r.wheels).toEqual(FLAT);
    }
  });

  it('koło wchodzi na tarkę od razu, nadwozie chwilę później, a potem się uspokaja', () => {
    const rows = run(144, (t) => ({ ground: kerb(t) }));
    const at = (t: number) => rows.find((r) => r.t >= t)!;
    expect(at(0.21).wheels[0]).toBeCloseTo(0.07, 5);
    // zderzaki podnoszą nadwozie od razu tylko o część wysokości
    expect(at(0.21).y).toBeLessThan(0.016);
    expect(Math.max(...rows.map((r) => r.y))).toBeGreaterThan(0.024);
    // lewa strona w górę to przechył ujemny
    expect(at(0.3).roll).toBeLessThan(-0.02);
    expect(Math.abs(at(1.9).roll)).toBeLessThan(0.0005);
    expect(Math.abs(at(1.9).y)).toBeLessThan(0.0005);
  });

  it('koło nigdy nie jest pod powierzchnią ani głębiej w nadwoziu niż pozwalają zderzaki', () => {
    for (const fps of [30, 60, 144])
      for (const r of run(fps, (t) => ({ ground: kerb(t), forward: -48, sideways: 40 })))
        r.wheels.forEach((h, i) => {
          expect(h).toBeGreaterThanOrEqual(r.ground[i]!);
          const corner = r.y + r.pitch * (i < 2 ? 1.461 : -1.942) + r.roll * (i % 2 ? 1 : -1) * (i < 2 ? 0.775 : 0.736);
          expect(h - corner).toBeLessThan(0.06);
        });
  });

  it('30, 60 i 144 klatki dają prawie ten sam ruch', () => {
    const load = (t: number) => ({ ground: kerb(t), forward: t < 1 ? 0 : -45 });
    const [slow, mid, fast] = [30, 60, 144].map((fps) => run(fps, load));
    for (const t of [0.4, 0.6, 1.2, 1.5, 1.9]) {
      const [a, b, c] = [slow!, mid!, fast!].map((rows) =>
        rows.reduce((p, r) => (Math.abs(r.t - t) < Math.abs(p.t - t) ? r : p)),
      );
      expect(Math.abs(a!.y - c!.y)).toBeLessThan(0.008);
      expect(Math.abs(b!.y - c!.y)).toBeLessThan(0.004);
      expect(Math.abs(b!.pitch - c!.pitch)).toBeLessThan(0.002);
    }
  });

  it('przy hamowaniu nos siada, w prawym zakręcie prawa strona idzie w górę, oba w granicach', () => {
    const last = run(60, () => ({ ground: FLAT, forward: -200, sideways: 200 })).at(-1)!;
    expect(last.pitch).toBeCloseTo(-0.016, 6);
    expect(last.roll).toBeCloseTo(0.021, 6);
  });

  it('podłoga i skrzydła nie wchodzą w asfalt nawet przy największych przeciążeniach', () => {
    // najniższe miejsca modelu: x od środka rozstawu osi, z i prześwit w metrach
    const lowest = [
      [2.6, 0.92, 0.14],
      [1.4, 0.61, 0.083],
      [0.6, 0.88, 0.093],
      [-1.8, 0.84, 0.057],
      [-2.4, 0.58, 0.058],
    ] as const;
    for (const forward of [-60, 15])
      for (const sideways of [-60, 60])
        for (const { y, pitch, roll } of run(60, (t) => ({
          ground: FLAT,
          forward: t < 1 ? forward : 0,
          sideways: t < 1 ? sideways : -sideways,
        })))
          for (const [x, z, clear] of lowest)
            for (const side of [-1, 1]) expect(clear + y + pitch * x + roll * side * z).toBeGreaterThan(0.005);
  });

  it('po przewinięciu albo długiej przerwie auto od razu stoi spokojnie', () => {
    const car = new Suspension();
    car.update({ ground: [0.07, 0, 0.07, 0], forward: 0, sideways: 0 }, 0, true);
    car.update({ ground: FLAT, forward: 0, sideways: 0 }, 1, false);
    expect(car.body).toEqual({ y: 0, pitch: 0, roll: 0 });
    expect(car.wheels).toEqual(FLAT);
  });
});

describe('wysokość tarek', () => {
  const kerbs = new Kerbs(400, 1);
  kerbs.add(100, 50, -1, 1.5, 1.1);

  it('jest tylko tam, gdzie tarka, i wznosi się od krawędzi jezdni', () => {
    expect(kerbs.height(125, -1, -0.2)).toBe(0);
    expect(kerbs.height(125, 1, 0.8)).toBe(0);
    expect(kerbs.height(60, -1, 0.8)).toBe(0);
    expect(kerbs.height(125, -1, 0.1)).toBeCloseTo(0.034, 3);
    expect(kerbs.height(125, -1, 1.5)).toBeCloseTo(0.09, 5);
    expect(kerbs.height(125, -1, 2.6)).toBeCloseTo(0.05, 5);
    expect(kerbs.height(125, -1, 3.2)).toBe(0);
  });

  it('początek i koniec nie są schodkiem, a linia mety nie robi przerwy', () => {
    const start = [97, 99, 100, 101, 103].map((s) => kerbs.height(s, -1, 1));
    start.forEach((h, i) => expect(h).toBeGreaterThanOrEqual(i ? start[i - 1]! : 0));
    expect(kerbs.height(525, -1, 1)).toBeCloseTo(kerbs.height(125, -1, 1), 6);
  });
});
