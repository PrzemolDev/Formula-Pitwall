import { describe, expect, it } from 'vitest';
import { getTrack, mod } from '../src/sim/track.ts';

const t = getTrack('monza');

describe('tor Monza', () => {
  it('ma oficjalną długość 5793 m i domyka się bez uskoku', () => {
    let length = 0;
    let longest = 0;
    let turn = 0;
    for (let i = 0; i < t.n; i++) {
      const b = (i + 1) % t.n;
      const d = Math.hypot(t.x[b]! - t.x[i]!, t.z[b]! - t.z[i]!);
      length += d;
      longest = Math.max(longest, d);
      turn = Math.max(turn, Math.hypot(t.tx[b]! - t.tx[i]!, t.tz[b]! - t.tz[i]!));
    }
    expect(length).toBeGreaterThan(5785);
    expect(length).toBeLessThan(5801);
    expect(longest).toBeLessThan(t.ds * 1.05);
    expect(turn).toBeLessThan(0.25);
  });

  it('biegnie zgodnie z ruchem wskazówek zegara', () => {
    let sum = 0;
    for (let i = 0; i < t.n; i++) sum += t.curvature[i]! * t.ds;
    expect(sum).toBeGreaterThan(6.1);
    expect(sum).toBeLessThan(6.45);
  });

  it('ma zakręty we właściwej kolejności i kierunkach', () => {
    const peak = (from: number, to: number, sign: 1 | -1): number => {
      let best = 0;
      let at = 0;
      for (let i = Math.round(from / t.ds); i * t.ds < to; i++)
        if (t.curvature[i]! * sign > best) [best, at] = [t.curvature[i]! * sign, i * t.ds];
      expect(best).toBeGreaterThan(1 / 100);
      return at;
    };
    expect(peak(560, 720, 1)).toBeLessThan(peak(560, 720, -1)); // pierwsza szykana: prawo, lewo
    expect(peak(1780, 1930, -1)).toBeLessThan(peak(1780, 1930, 1)); // Roggia: lewo, prawo
    peak(2130, 2370, 1);
    peak(2480, 2680, 1);
    const [a, b, c] = [peak(3560, 3680, -1), peak(3680, 3780, 1), peak(3780, 3900, -1)]; // Ascari
    expect(a < b && b < c).toBe(true);
    peak(4750, 5000, 1);
    expect(t.corners.map((k) => k.s)).toEqual([...t.corners.map((k) => k.s)].sort((x, y) => x - y));
  });

  it('linia jazdy mieści się w jezdni i nie skacze na boki', () => {
    for (let i = 0; i < t.n; i++) {
      expect(Math.abs(t.lineLat[i]!)).toBeLessThan(t.halfWidth - 1);
      expect(Math.abs(t.lineLat[mod(i + 1, t.n)]! - t.lineLat[i]!) / t.ds).toBeLessThan(0.4);
      expect(t.lineScale[i]!).toBeGreaterThan(0.6);
      expect(t.lineScale[i]!).toBeLessThan(1.35);
    }
  });
});
