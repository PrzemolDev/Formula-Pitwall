/** Projekty torów na dysku: czytanie źródeł, modeli i zapis wyników. Używają tego polecenia i serwer edytora. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOBRE_ID, wczytajProjekt, type Projekt } from './rdzen/format.ts';
import { PUSTA_MAPA, wczytajMape, zDachami, zPomiarami } from './rdzen/mapa.ts';
import { zRondami } from './rdzen/ronda.ts';
import { wczytajSiatke } from './rdzen/teren.ts';
import type { Dane } from './rdzen/tor.ts';

export const KORZEN = join(import.meta.dirname, '..');
export const TORY = join(KORZEN, 'tory-wlasne');

export const folder = (id: string): string => {
  if (!DOBRE_ID.test(id)) throw new Error(`Zły identyfikator projektu: ${id}`);
  return join(TORY, id);
};
export const json = (plik: string): unknown => JSON.parse(readFileSync(plik, 'utf8'));
export const projekty = (): string[] =>
  existsSync(TORY)
    ? readdirSync(TORY)
        .filter((id) => DOBRE_ID.test(id) && existsSync(join(TORY, id, 'projekt.json')))
        .sort()
    : [];
export const projekt = (id: string): Projekt => wczytajProjekt(json(join(folder(id), 'projekt.json')));

/** Mapa i teren zapisane w projekcie. Nic nie jest pobierane z internetu. */
export async function dane(id: string): Promise<Dane> {
  const plik = (n: string): string => join(folder(id), 'zrodla', n);
  const jest = (n: string): boolean => existsSync(plik(n));
  const mapa = jest('mapa.json') ? wczytajMape(json(plik('mapa.json'))) : PUSTA_MAPA;
  return {
    mapa: zRondami(
      zDachami(
        jest('pomiary.json') ? zPomiarami(mapa, json(plik('pomiary.json'))) : mapa,
        jest('dachy.json') ? json(plik('dachy.json')) : null,
      ),
      jest('ronda.json') ? json(plik('ronda.json')) : null,
    ),
    teren: jest('teren.json')
      ? await wczytajSiatke(json(plik('teren.json')) as Parameters<typeof wczytajSiatke>[0])
      : null,
  };
}
/** Modele GLB projektu jako tekst base64, po nazwie pliku. */
export function modele(id: string): Record<string, string> {
  const f = join(folder(id), 'modele');
  if (!existsSync(f)) return {};
  return Object.fromEntries(
    readdirSync(f)
      .filter((n) => n.endsWith('.glb'))
      .sort()
      .map((n) => [n, readFileSync(join(f, n)).toString('base64')]),
  );
}
export function zapisz(id: string, nazwa: string, tresc: string | Uint8Array): string {
  const f = join(folder(id), 'wynik');
  mkdirSync(f, { recursive: true });
  const plik = join(f, nazwa);
  writeFileSync(plik, tresc);
  return plik;
}
