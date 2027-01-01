import { describe, expect, it } from 'vitest';
import { mosty, naZiemi, podMostem, rozepnij, rozpiete } from '../generator/rdzen/mosty.ts';
import type { Pkt } from '../generator/rdzen/pomoc.ts';

/** Rzeka w poprzek: między x = 40 a x = 100 ziemia jest 9 m niżej. */
const teren = ([x]: Pkt): number => (x > 40 && x < 100 ? -9 : 0);
const droga = (od: number, doX: number, z = 0) => ({
  klasa: 'lokalna' as const,
  szerokosc: 7,
  linia: [
    [od, z],
    [doX, z],
  ] as Pkt[],
});

describe('mosty obok toru', () => {
  it('jezdnia biegnie nad dołkiem, a wzniesienie po drodze ją podpiera', () => {
    expect(rozepnij([0, -5, -5, 0])).toEqual([0, 0, 0, 0]);
    expect(rozepnij([0, -5, 2, -5, 0])).toEqual([0, 1, 2, 1, 0]);
    expect(rozepnij([3, 2, 1])).toEqual([3, 2, 1]);
  });

  it('most podzielony na mapie na kawałki dostaje wysokość od przyczółka do przyczółka', () => {
    const [most, ...reszta] = rozpiete([droga(70, 140), droga(0, 70)], teren);
    expect(reszta).toEqual([]);
    expect(Math.min(...most!.wysoko)).toBeCloseTo(0);
    expect(Math.min(...most!.ziemia)).toBe(-9);
    // zwykła droga po płaskim nie jest mostem
    expect(rozpiete([droga(0, 30)], teren)).toEqual([]);
  });

  it('pod mostem nic nie jest malowane ani stawiane', () => {
    const most = rozpiete([droga(0, 140)], teren);
    const kawalki = naZiemi(droga(0, 140).linia, most);
    expect(kawalki).toHaveLength(2);
    expect(kawalki.flat().every(([x]) => x <= 44 || x >= 96)).toBe(true);
    expect(podMostem([70, 3], most)).toBe(true);
    expect(podMostem([70, 30], most)).toBe(false);
  });

  it('płyta omija tor na tej samej wysokości i równa się do jego mostu', () => {
    const tor = (z: number, h: number) => Array.from({ length: 60 }, (_, i) => ({ q: [i * 2.5, z] as Pkt, r: 8, h }));
    const most = rozpiete([droga(0, 140)], teren);
    expect(mosty(most, tor(0, 0), 200)).toEqual([]);
    // tor pod wiaduktem niczego nie zabiera
    expect(mosty(most, tor(0, -8), 200)).toHaveLength(1);
    const [obok] = mosty(most, tor(10, 1), 200);
    const probki = obok![1];
    expect(probki[2]).toBe(10);
    // od strony toru skraj jest przycięty, z drugiej zostaje pełna szerokość
    expect([probki[3], probki[4]].sort((a, b) => a! - b!)).toEqual([expect.any(Number), 35]);
    expect(Math.min(probki[3]!, probki[4]!)).toBeLessThan(25);
    expect(mosty(most, tor(400, 0), 200)).toEqual([]);
  });
});
