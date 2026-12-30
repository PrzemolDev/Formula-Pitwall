import { describe, expect, it } from 'vitest';
import { lessDrag, limits, slipstream } from '../src/sim/motion.ts';
import { BATTLE, TEMPO } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { inMotion } from '../tools/poscig.ts';

/** Auta jadące równo prostą startową Monzy; pierwsze z listy jest mierzone. Zwraca jego cień po pół sekundy. */
function towOf(cars: ReadonlyArray<{ behind: number; side: number }>): number {
  const race = new Race({
    trackId: 'monza',
    laps: 9,
    grid: cars.map((_, slot) => ({ driverId: `a${slot}`, slot, pace: 1, tempo: 'normal' as const })),
  });
  const at = race.track.length - 100;
  const still = { lateralSpeed: 0, acceleration: 0, speed: 80 };
  inMotion(
    race,
    new Map(cars.map(({ behind, side }, i) => [`a${i}`, { distance: at - behind, lateral: side, ...still }])),
  );
  const inside = race as unknown as { runtime: Array<{ driver: { towNow: number } }> };
  for (let k = 0; k < 30; k++) race.advance();
  return inside.runtime[0]!.driver.towNow;
}

describe('cień aerodynamiczny', () => {
  it('jest najmocniejszy tuż za rywalem i gaśnie bez skoków: z odległością i z przesunięciem w bok', () => {
    expect(slipstream(6, 0)).toBe(1);
    expect(slipstream(BATTLE.towFull, 0.9)).toBe(1);
    expect(slipstream(BATTLE.towEnd, 0)).toBe(0);
    expect(slipstream(10, BATTLE.towAside)).toBe(0);
    // przed rywalem, czyli gdy ten jest z tyłu, cienia nie ma
    expect(slipstream(-6, 0)).toBe(0);
    for (let gap = 1; gap < 80; gap++) expect(Math.abs(slipstream(gap + 1, 0) - slipstream(gap, 0))).toBeLessThan(0.03);
    for (let side = 0; side < 4; side += 0.1) {
      expect(Math.abs(slipstream(10, side + 0.1) - slipstream(10, side))).toBeLessThan(0.08);
      expect(slipstream(10, -side)).toBe(slipstream(10, side));
    }
  });

  it('kilka aut z przodu nie daje więcej niż jedno najbliższe', () => {
    const one = towOf([
      { behind: 0, side: 0 },
      { behind: -14, side: 0 },
    ]);
    const three = towOf([
      { behind: 0, side: 0 },
      { behind: -14, side: 0 },
      { behind: -24, side: 0 },
      { behind: -34, side: 0 },
    ]);
    expect(one).toBeGreaterThan(0.05);
    expect(three).toBeCloseTo(one, 2);
    expect(three).toBeLessThanOrEqual(BATTLE.tow);
  });

  it('auto na drugim skraju jezdni cienia nie daje', () => {
    expect(
      towOf([
        { behind: 0, side: -3 },
        { behind: -14, side: 3 },
      ]),
    ).toBe(0);
  });

  it('razem z DRS nie zmniejsza oporu dwa razy: skrzydło działa na to, co zostało', () => {
    const both = lessDrag(BATTLE.tow, BATTLE.drs);
    expect(both).toBeLessThan(BATTLE.tow + BATTLE.drs);
    expect(both).toBeGreaterThan(Math.max(BATTLE.tow, BATTLE.drs));
    const pull = (less: number): number => limits(85, 0, TEMPO.normal, less).accel;
    expect(pull(both)).toBeGreaterThan(pull(BATTLE.drs));
    // w wolnym zakręcie cień prawie nic nie zmienia
    expect(limits(20, 0, TEMPO.normal, BATTLE.tow).accel - limits(20, 0, TEMPO.normal).accel).toBeLessThan(0.1);
  });
});
