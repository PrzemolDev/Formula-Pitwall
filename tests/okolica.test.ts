import { describe, expect, it } from 'vitest';
import { POZNAN } from '../src/render/scene/city/poznan.data.js';
import { CYCLE, drivers, landing, points, takeOff, travelled, Way } from '../src/render/life/surroundings.ts';

const ways = POZNAN.around.road.map((r) => new Way(points(r))).filter((w) => w.length > 800);
const lengths = ways.map((w) => w.length);
const steady = (): (() => number) => {
  let s = 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

describe('okolica toru: droga i lotnisko', () => {
  it('samochody na jednym pasie nigdy na siebie nie najeżdżają', () => {
    const list = drivers(lengths, steady());
    expect(list.length).toBeGreaterThan(60);
    for (const time of [0, 33, 777])
      for (const road of [0, 1])
        for (const lane of [-1, 1]) {
          const s = list
            .filter((d) => d.road === road && Math.sign(d.lane) === lane)
            .map((d) => travelled(d, lengths[road]!, time))
            .sort((a, b) => a - b);
          s.forEach((v, i) => i && expect(v - s[i - 1]!).toBeGreaterThan(20));
        }
  });

  it('ruch jest prawostronny: jezdnia na wschód leży na południe od jezdni na zachód', () => {
    const [a, b] = [ways[0]!, ways[1]!].map((w) => w.point(w.length / 2));
    const [east, west] = a!.tx > 0 ? [a!, b!] : [b!, a!];
    expect(east.tx).toBeGreaterThan(0.9);
    expect(west.tx).toBeLessThan(-0.9);
    expect(east.z).toBeGreaterThan(west.z);
  });

  it('samoloty lecą płynnie, nie wchodzą pod ziemię i nie są na pasie jednocześnie', () => {
    const [out, home] = [new Way(points(POZNAN.around.out)).length, new Way(points(POZNAN.around.home)).length];
    const step = 0.25;
    for (const at of [(t: number) => landing(t, home), (t: number) => takeOff(t, out)]) {
      let last = at(0);
      for (let t = step; t < CYCLE; t += step) {
        const now = at(t);
        if (now && last && 'along' in now && 'along' in last) {
          expect(now.up).toBeGreaterThanOrEqual(0);
          expect(Math.abs(now.along - last.along)).toBeLessThan(40);
          expect(Math.abs(now.up - last.up)).toBeLessThan(4);
        }
        last = now;
      }
    }
    const onStrip = (f: ReturnType<typeof landing>): boolean =>
      !!f && 'along' in f && f.along > -200 && f.along < 2500 && f.up < 60;
    for (let t = 0; t < CYCLE; t += 1)
      expect(onStrip(landing(t, home)) && onStrip(takeOff(t, out)), `${t} s`).toBe(false);
  });
});
