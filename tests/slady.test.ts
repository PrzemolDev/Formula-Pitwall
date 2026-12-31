import { describe, expect, it } from 'vitest';
import { scenePath } from '../src/render/scene/path.ts';
import { Wear, WEAR_CELLS, WEAR_ROWS, WEAR_WIDTH } from '../src/render/scene/wear.ts';
import { FADING, SEGMENTS, Skids } from '../src/render/trackside/skids.ts';
import { getTrack } from '../src/sim/track.ts';

const monza = getTrack('monza');
const path = scenePath(monza);
const len = path.len;
const fresh = (): Wear => {
  const wear = new Wear();
  wear.setTrack(path, () => monza.halfWidth);
  return wear;
};
const at = (map: Float32Array, s: number, lateral: number): number =>
  map[Math.floor((lateral / WEAR_WIDTH + 0.5) * WEAR_CELLS) * WEAR_ROWS + Math.floor((s / len) * WEAR_ROWS)]!;
const sum = (map: Float32Array): number => map.reduce((a, b) => a + b, 0);
/** Przejazd linią jazdy od a do b, z położeniem auta co tyle metrów. */
const lap = (wear: Wear, id: string, a: number, b: number, every: number): void => {
  for (let d = a; d <= b; d += every) wear.drive(id, d, path.line(((d % len) + len) % len), true);
};
/** Dohamowanie do drugiej szykany. */
const BRAKING = 1700;

describe('guma na jezdni', () => {
  it('przybywa stopniowo i najwięcej tam, gdzie auta jeżdżą i hamują', () => {
    const wear = fresh();
    const line = path.line(BRAKING);
    const seen = [1, 10, 19].map((laps) => {
      for (const id of ['a', 'b', 'c', 'd']) wear.drive(id, laps * len, 0, true);
      return at(wear.rubber, BRAKING, line - 0.8);
    });
    expect(seen[0]).toBeGreaterThan(0.05);
    expect(seen[0]).toBeLessThan(0.3);
    expect(seen[1]).toBeGreaterThan(seen[0]! + 0.3);
    expect(seen[2]).toBeGreaterThan(seen[1]!);
    expect(at(wear.rubber, BRAKING, line - 7 * Math.sign(line))).toBeLessThan(0.01);
    // na szybkiej prostej gumy jest mniej niż na dohamowaniu
    expect(at(wear.rubber, 5400, path.line(5400) - 0.8)).toBeLessThan(seen[2]! * 0.7);
  });

  it('nie zależy od liczby klatek na sekundę', () => {
    const maps = [0.5, 1.4, 2.9].map((every) => {
      const wear = fresh();
      lap(wear, 'a', 0, 900, every);
      return wear;
    });
    for (const other of maps.slice(1))
      for (const s of [200, 500, 640, 880])
        for (let lateral = -6; lateral <= 6; lateral += 0.5)
          expect(Math.abs(at(other.rubber, s, lateral) - at(maps[0]!.rubber, s, lateral))).toBeLessThan(0.004);
  });

  it('kulki leżą obok linii, a przejazd innym torem jazdy je zmiata', () => {
    const wear = fresh();
    for (const id of ['a', 'b', 'c', 'd']) wear.drive(id, 15 * len, 0, true);
    const line = path.line(BRAKING);
    const beside = line - 3.1 * Math.sign(line);
    expect(at(wear.crumbs, BRAKING, line)).toBeLessThan(0.05);
    const before = at(wear.crumbs, BRAKING, beside);
    expect(before).toBeGreaterThan(0.15);
    const from = 15 * len + BRAKING - 60;
    wear.drive('a', from, beside, true);
    for (let d = from; d < from + 120; d += 2) wear.drive('a', d, beside, true);
    expect(at(wear.crumbs, BRAKING, beside)).toBeLessThan(before * 0.8);
  });

  it('w ulewie guma się nie odkłada', () => {
    const wear = fresh();
    wear.drive('a', 3 * len, 0, false);
    for (let d = 3 * len; d < 3 * len + 200; d += 1) wear.drive('a', d, 0, false);
    expect(sum(wear.rubber) + sum(wear.crumbs)).toBe(0);
  });

  it('brud wnosi tylko auto, które wróciło z pobocza, i szybko go gubi', () => {
    const wear = fresh();
    lap(wear, 'a', 0, 1000, 1);
    expect(sum(wear.soil)).toBe(0);
    const lateral = (d: number): number => (d < 1040 ? 9 : 4);
    for (let d = 1000; d < 1300; d++) wear.drive('a', d, lateral(d), true);
    expect(at(wear.soil, 1050, 4.8)).toBeGreaterThan(0.3);
    expect(at(wear.soil, 1150, 4.8)).toBeLessThan(0.1);
    expect(at(wear.soil, 1280, 4.8)).toBeLessThan(0.01);
  });

  it('nowy wyścig i nowy tor zaczynają od czystej jezdni, a mała poprawka z sieci nic nie kasuje', () => {
    const wear = fresh();
    wear.drive('a', 2 * len, 0, true);
    wear.drive('a', 2 * len - 12, 0, true);
    expect(sum(wear.rubber)).toBeGreaterThan(100);
    wear.drive('a', -8, 3, true);
    expect(sum(wear.rubber)).toBe(0);
    wear.drive('a', len, 0, true);
    const monaco = getTrack('monaco');
    wear.setTrack(scenePath(monaco), () => monaco.halfWidth);
    expect(sum(wear.rubber)).toBe(0);
  });

  it('mapa ma stałą wielkość i trafia na kartę najwyżej dwa razy na sekundę', () => {
    const wear = fresh();
    const { rubber } = wear;
    wear.update(0);
    const before = wear.uploads;
    for (let i = 0; i < 600; i++) {
      wear.drive('a', i, 0, true);
      wear.update(1 / 60);
    }
    expect(wear.uploads - before).toBeGreaterThan(15);
    expect(wear.uploads - before).toBeLessThanOrEqual(21);
    expect(wear.rubber).toBe(rubber);
    // auto stoi: nie ma czego wysyłać
    wear.update(1);
    const still = wear.uploads;
    for (let i = 0; i < 300; i++) wear.update(1 / 60);
    expect(wear.uploads).toBe(still);
  });

  it('dojście do pięćdziesiątego okrążenia nie zatrzymuje obrazu', () => {
    const wear = fresh();
    const begin = performance.now();
    for (const id of ['a', 'b', 'c', 'd']) wear.drive(id, 50 * len, 0, true);
    expect(performance.now() - begin).toBeLessThan(400);
  });
});

describe('ślady poślizgu', () => {
  const strength = (skids: Skids, segment: number): number =>
    skids.mesh.geometry.attributes['aSkid']!.array[segment * 16 + 10]!;

  it('koło bez poślizgu nie zostawia śladu, a zablokowane zaczyna i kończy łagodnie', () => {
    const skids = new Skids();
    for (let x = 0; x < 50; x++) skids.mark('a0', null);
    expect(strength(skids, 0)).toBe(0);
    for (let x = 0; x <= 20; x++) skids.mark('a0', [x, 0, 0], 'lock');
    const all = Array.from({ length: 20 }, (_, i) => strength(skids, i));
    expect(all[0]).toBeLessThan(all[3]!);
    expect(all[10]).toBeCloseTo(0.85);
    skids.mark('a0', null);
    expect(strength(skids, 19)).toBe(0);
    // skok na inny koniec toru nie rysuje kreski przez całą mapę
    skids.mark('a0', [500, 0, 0]);
    skids.mark('a0', [900, 0, 0]);
    expect(strength(skids, 20)).toBe(0);
  });

  it('po zapełnieniu zapasu najstarsze ślady bledną, a siatka nie rośnie', () => {
    const skids = new Skids();
    const { count } = skids.mesh.geometry.attributes['position']!;
    for (let x = 0; x <= SEGMENTS + 300; x++) skids.mark('a0', [x, 0, 0], 'spin');
    expect(skids.mesh.geometry.attributes['position']!.count).toBe(count);
    const oldest = 300;
    expect(strength(skids, oldest)).toBeLessThan(0.02);
    expect(strength(skids, oldest + FADING / 2)).toBeCloseTo(0.35, 1);
    expect(strength(skids, oldest + FADING + 5)).toBeCloseTo(0.7);
    skids.clear();
    expect(strength(skids, 299)).toBe(0);
  });
});
