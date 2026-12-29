import { afterEach, describe, expect, it } from 'vitest';
import { EFFECT_NAMES, FX, levels, setLevels } from '../src/render/effects.ts';
import { DAY, shadowOf, shadowWidth } from '../src/render/scene/mood.ts';

const all = (v: number) => Object.fromEntries(EFFECT_NAMES.map((e) => [e, v]));

describe('suwaki dodatków graficznych', () => {
  afterEach(() => setLevels(all(1)));

  it('gracz dostaje pełny efekt, a suwak nie wychodzi poza 0..1 i nie rusza pozostałych', () => {
    expect(levels()).toEqual(all(1));
    setLevels({ contact: 7 });
    expect(FX.contact.value).toBe(1);
    setLevels({ contact: -2 });
    setLevels({ contact: NaN });
    expect(levels()).toEqual({ ...all(1), contact: 0 });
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
