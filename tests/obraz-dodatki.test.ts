import { afterEach, describe, expect, it } from 'vitest';
import { EFFECT_NAMES, FX, levels, setLevels } from '../src/render/effects.ts';
import { DAY, shadowOf, shadowWidth } from '../src/render/scene/mood.ts';
import { toneOf } from '../src/render/scene/tone.ts';

const player = { ...Object.fromEntries(EFFECT_NAMES.map((e) => [e, 1])), live: 0, labels: 0, helicopter: 0, mirror: 0 };

describe('suwaki dodatków graficznych', () => {
  afterEach(() => setLevels(player));

  it('gracz dostaje pełny efekt, a suwak nie wychodzi poza 0..1 i nie rusza pozostałych', () => {
    // próby (obraz na telebimach, śmigłowiec, odbicia w kałużach) i podgląd nazw są tylko dla autora toru
    expect(levels()).toEqual(player);
    setLevels({ contact: 7 });
    expect(FX.contact.value).toBe(1);
    setLevels({ contact: -2 });
    setLevels({ contact: NaN });
    expect(levels()).toEqual({ ...player, contact: 0 });
  });
});

describe('cienie', () => {
  it('siła i szerokość krawędzi mieszczą się w jednej liczbie i nie mylą się ze sobą', () => {
    for (const strength of [0, 0.3, 0.85, 1])
      for (const wide of [1, 1.4, 2.6]) {
        const r = shadowOf(strength, wide);
        expect((r % 1) / 0.99).toBeCloseTo(strength, 5);
        expect(1 + Math.floor(r) * 0.02).toBeCloseTo(wide, 5);
      }
  });

  it('w słońcu krawędź zostaje ostra, w ulewie jest miększa, a wyłączony suwak daje dawną', () => {
    const texel = 0.03;
    const rain = { night: false, rain: true };
    expect(shadowWidth(DAY, texel, 1)).toBe(1);
    expect(shadowWidth(rain, texel, 1)).toBeGreaterThan(2);
    expect(shadowWidth({ night: true, rain: false }, texel, 1)).toBeGreaterThan(1);
    expect(shadowWidth(rain, texel, 0)).toBe(1);
  });
});

describe('barwy ekranu', () => {
  it('ekspozycja, nastrój i siła wracają z jednej liczby także po zaokrągleniu przez kartę graficzną', () => {
    for (const exposure of [0.98, 1, 1.12, 1.15])
      for (const night of [false, true])
        for (const rain of [false, true])
          for (const level of [0.05, 0.5, 1]) {
            const all = Math.fround(toneOf(exposure, { night, rain }, level));
            const strength = Math.floor(all / 16);
            const rest = all - strength * 16;
            const mood = Math.floor(rest / 4);
            expect(strength).toBe(Math.round(level * 100));
            expect([mood % 2 > 0.5, mood > 1.5]).toEqual([night, rain]);
            expect(rest - mood * 4).toBeCloseTo(exposure, 3);
          }
  });

  it('wyłączony suwak podaje samą ekspozycję, czyli dawny obraz', () => {
    expect(toneOf(1.12, { night: true, rain: true }, 0)).toBe(1.12);
  });
});
