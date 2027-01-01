/** Katalog radia: każdy wpis ma plik, każdy plik ma wpis, nic się nie powtarza, a każdą kwestię ktoś naprawdę wywołuje. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };

const FOLDER = new URL('../src/audio/glosy/', import.meta.url);
const files = readdirSync(FOLDER).filter((f) => f.endsWith('.mp3'));
/** Nagrania mają stałą przepływność, więc rozmiar mówi, ile naprawdę trwają. */
const RATE = 48_000 / 8;

describe('nagrania radia', () => {
  it('katalog i pliki zgadzają się co do sztuki', () => {
    expect(files.map((f) => f.slice(0, -4)).sort()).toEqual(Object.keys(LINES).sort());
  });

  it('żaden plik nie jest pusty, ucięty ani powtórzony', () => {
    const seen = new Map<string, string>();
    for (const [id, { seconds }] of Object.entries(LINES)) {
      const data = readFileSync(new URL(`${id}.mp3`, FOLDER));
      // początek ramki dźwięku albo znacznik pliku
      expect(data[0] === 0xff || data.toString('latin1', 0, 3) === 'ID3', id).toBe(true);
      // koder dokłada do kilku ramek ciszy
      expect(data.length / RATE - seconds, id).toBeGreaterThan(-0.05);
      expect(data.length / RATE - seconds, id).toBeLessThan(0.2);
      const mark = createHash('sha1').update(data).digest('hex');
      expect(seen.get(mark), `${id} brzmi tak samo jak ${seen.get(mark)}`).toBeUndefined();
      seen.set(mark, id);
    }
  });

  it('każdą kwestię wywołuje któraś reguła', () => {
    const code = ['radio.ts', 'radio-race.ts', 'radio-session.ts']
      .map((f) => readFileSync(new URL(`../src/audio/${f}`, import.meta.url), 'utf8'))
      .join('\n');
    // zdania o sektorach powstają z numeru: `doganiasz-${...}`, `tracisz-${...}`, `tr-ruch-${...}`
    const built = [...code.matchAll(/`([a-z-]+-)\$\{/g)].map((m) => m[1]!);
    const silent = Object.keys(LINES).filter(
      (id) =>
        !code.includes(`'${id}'`) &&
        !built.some((start) => id.startsWith(start) && /^s?[123]$/.test(id.slice(start.length))),
    );
    expect(silent).toEqual([]);
  });

  it('napisy są po polsku, krótkie i bez poleceń naciskania klawiszy', () => {
    const texts = Object.values(LINES).map((l) => l.text);
    expect(new Set(texts).size).toBe(texts.length);
    for (const text of texts) {
      expect(text.length, text).toBeLessThan(95);
      expect(text, text).toMatch(/[.!?]$/);
      expect(text, text).not.toMatch(/naciśnij|klawisz|kliknij/i);
    }
  });
});
