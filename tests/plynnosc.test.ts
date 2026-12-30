import { describe, expect, it } from 'vitest';
import { Fluency } from '../src/render/fluency.ts';

/** Komputer, na którym klatka w pełnej rozdzielczości trwa full ms, a ekran odświeża się co refresh ms. */
function play(f: Fluency, seconds: number, full: number, refresh = 1000 / 60): { changes: number; slow: number } {
  let [changes, slow] = [0, 0];
  for (let t = 0; t < seconds * 1000;) {
    // połowa pracy karty zależy od liczby pikseli, a rozmycie i ozdoby kosztują po 1 ms; ekran zaokrągla w górę do odświeżenia
    const work = full * (0.5 + 0.5 * f.scale ** 2) + (f.blur ? 1 : 0) + (f.decor ? 1 : 0);
    const ms = Math.ceil(work / refresh - 1e-9) * refresh;
    const before = `${f.blur} ${f.decor}`;
    if (f.frame(ms, true) || `${f.blur} ${f.decor}` !== before) changes++;
    if (ms > 22) slow += ms;
    t += ms;
  }
  return { changes, slow: slow / 1000 };
}

describe('ostrość dopasowana do płynności', () => {
  it('po chwilowym spadku wraca stopniowo do pełnej rozdzielczości i rozmycia', () => {
    const f = new Fluency();
    play(f, 40, 60);
    expect(f.scale).toBe(0.6);
    expect(f.blur).toBe(false);
    const seen = [f.scale];
    for (let s = 0; s < 40; s++) {
      play(f, 1, 8);
      if (f.scale !== seen.at(-1)) seen.push(f.scale);
    }
    expect(seen.map((v) => +v.toFixed(2))).toEqual([0.6, 0.67, 0.82, 1]);
    expect(f.blur).toBe(true);
  });

  it('najpierw ubywa ozdób, potem rozmycia, a ostrość na końcu', () => {
    const f = new Fluency();
    const seen = new Set<string>();
    for (let i = 0; i < 700; i++) {
      f.frame(40, true);
      seen.add(`${f.decor ? 'ozdoby' : '-'} ${f.blur ? 'rozmycie' : '-'} ${f.scale.toFixed(2)}`);
    }
    expect([...seen]).toEqual([
      'ozdoby rozmycie 1.00',
      '- rozmycie 1.00',
      '- - 1.00',
      '- - 0.82',
      '- - 0.67',
      '- - 0.60',
    ]);
    // profil bez ozdób nie traci na nie czasu
    const bare = new Fluency();
    for (let i = 0; i < 130; i++) bare.frame(40, true, false);
    expect([bare.decor, bare.blur]).toEqual([true, false]);
  });

  it('na za słabym komputerze próby powrotu są coraz rzadsze i prawie nie psują płynności', () => {
    for (const full of [17, 19, 22, 24]) {
      const f = new Fluency();
      play(f, 30, full);
      const first = play(f, 600, full);
      const later = play(f, 600, full);
      expect(first.changes).toBeLessThanOrEqual(14);
      expect(later.changes).toBeLessThanOrEqual(8);
      expect(later.slow).toBeLessThan(12);
    }
  });

  it('nie przekracza wyboru gracza, a na płynnym komputerze niczego nie zmienia', () => {
    const f = new Fluency();
    expect(play(f, 600, 6)).toEqual({ changes: 0, slow: 0 });
    expect(play(f, 600, 6, 1000 / 144)).toEqual({ changes: 0, slow: 0 });
    expect(f.scale).toBe(1);
    // nowy wybór jakości zaczyna od pełnej ostrości
    play(f, 20, 60);
    f.reset();
    expect([f.scale, f.blur]).toEqual([1, true]);
  });

  it('pojedyncze długie klatki nie obniżają jakości', () => {
    const f = new Fluency();
    for (let i = 0; i < 5000; i++) f.frame(i % 4 ? 16.7 : 30, true);
    expect([f.scale, f.blur]).toEqual([1, true]);
  });
});
