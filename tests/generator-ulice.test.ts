import { describe, expect, it } from 'vitest';
import { area, common, Cover, gridded, triangles, without, type Shape2 } from '../src/own-track/surfaces.ts';

const box = (x: number, z: number, w: number, h: number): Shape2 => [
  [x, z],
  [x + w, z],
  [x + w, z + h],
  [x, z + h],
];
const sum = (r: readonly Shape2[]): number => r.reduce((s, q) => s + Math.abs(area(q)), 0);

describe('kształty ulic', () => {
  it('odejmuje jezdnię od chodnika bez dziur i nakładania', () => {
    const rest = without(box(0, 0, 10, 2), box(4, -5, 3, 20));
    expect(sum(rest)).toBeCloseTo(14, 9);
    for (const a of rest) expect(common(a, box(4, -5, 3, 20))).toBeNull();
    // kierunek obiegu nie ma znaczenia, a rozłączne kształty zostają całe
    expect(sum(without(box(0, 0, 10, 2), [...box(4, -5, 3, 20)].reverse()))).toBeCloseTo(14, 9);
    expect(without(box(0, 0, 10, 2), box(20, 0, 1, 1))).toHaveLength(1);
  });
  it('dzieli wklęsły obrys na trójkąty i oczka o tej samej powierzchni', () => {
    const star: Shape2 = Array.from({ length: 24 }, (_, i) => {
      const r = i % 2 ? 6 : 14;
      return [Math.cos((i * Math.PI) / 12) * r, Math.sin((i * Math.PI) / 12) * r] as const;
    });
    const t = triangles(star);
    expect(sum(t)).toBeCloseTo(Math.abs(area(star)), 6);
    expect(sum(t.flatMap((q) => gridded(q, 2.5)))).toBeCloseTo(Math.abs(area(star)), 1);
  });
  it('przykrywa tylko tym, co ważniejsze', () => {
    const c = new Cover();
    c.add(box(0, 0, 4, 4), 1);
    c.add(box(4, 0, 4, 4), 5);
    expect(sum(c.cut(box(0, 0, 10, 4)))).toBeCloseTo(8, 9);
    expect(sum(c.cut(box(0, 0, 10, 4), 5))).toBeCloseTo(24, 9);
    expect(c.has([5, 2])).toBe(true);
    expect(c.has([9, 2])).toBe(false);
  });
});
