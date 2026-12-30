import { describe, expect, it } from 'vitest';
import { streak } from '../src/render/scene/motion-blur.ts';

describe('rozmycie ruchu', () => {
  it('nie działa przy małej prędkości, rośnie z prędkością i przy 300 km/h jest pełne', () => {
    for (const kmh of [0, 60, 100]) expect(streak(kmh / 3.6)).toBe(0);
    const lengths = [120, 160, 200, 250, 300, 340].map((kmh) => streak(kmh / 3.6));
    lengths.forEach((v, i) => expect(v).toBeGreaterThan(i ? lengths[i - 1]! : 0));
    // droga przejechana przy 300 km/h w 1/110 sekundy
    expect(streak(300 / 3.6)).toBeCloseTo(300 / 3.6 / 110, 6);
    // w zakrętach obraz jest prawie ostry
    expect(streak(150 / 3.6)).toBeLessThan(0.2);
  });
});
