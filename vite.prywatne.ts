import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { versionHere } from './vite.wersja.ts';

const root = import.meta.dirname;
/** PUBLICZNA=1 buduje grę tak, jak zbuduje ją każdy po pobraniu repozytorium. Testy zawsze sprawdzają tę wersję. */
const off = process.env['PUBLICZNA'] === '1' || process.env['VITEST'] !== undefined;
/** PRYWATNE: inny folder w miejsce `prywatne`. Paczka dla graczy bierze tak same nazwy, bez prywatnych nagrań. */
const folder = join(root, off ? 'prywatne-wylaczone' : (process.env['PRYWATNE'] ?? 'prywatne'));
const json = (name: string): Record<string, unknown> | null => {
  const path = join(folder, name);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
};

/**
 * Wspólne dla gry, serwera i narzędzia testów: numer wersji i skąd wziąć prywatne pliki, jeśli są
 * (przyklady/prywatne/CZYTAJ.md).
 */
export const localFiles = {
  define: {
    __WERSJA__: JSON.stringify(versionHere()),
    __PRYWATNE__: JSON.stringify(
      existsSync(folder) ? { ...json('ustawienia.json'), kwestie: json('glosy/kwestie.json') ?? {} } : null,
    ),
  },
  resolve: { alias: { '@prywatne': folder } },
};
