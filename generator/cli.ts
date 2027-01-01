/**
 * Generator torów bez okna: npm run generator:cli -- <polecenie> <projekt> [warianty]
 *   lista                     projekty w folderze tory-wlasne
 *   sprawdz rybnik AB         uwagi do toru; kod wyjścia 1, gdy jest choć jeden błąd
 *   zbuduj rybnik AB          paczki dla gry, plan i raport w tory-wlasne/<projekt>/wynik
 *   porownaj rybnik AB        buduje od nowa i porównuje z plikami z folderu wynik
 *   overture <folder> <id> <zachód,południe,wschód,północ>   mapa projektu z plików Overture Maps
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as dysk from './dysk.ts';
import { DOBRE_ID } from './rdzen/format.ts';
import { zOverture } from './narzedzia/overture.ts';
import { zrobPaczke } from './rdzen/paczka.ts';
import { planSvg } from './rdzen/plan.ts';
import { raport } from './rdzen/raport.ts';
import { zbudujISprawdz, type Uwaga } from './rdzen/sprawdz.ts';
import { podklad, type GotowyTor } from './rdzen/tor.ts';

const [polecenie = 'lista', id = '', litery = ''] = process.argv.slice(2);
const koniec = (tekst: string): never => {
  console.error(tekst);
  process.exit(2);
};
const POZIOMY: Readonly<Record<Uwaga['poziom'], string>> = { blad: 'BŁĄD', ostrzezenie: 'uwaga', info: 'zmiana' };

if (polecenie === 'lista') {
  for (const k of dysk.projekty()) {
    const p = dysk.projekt(k);
    console.log(`${k.padEnd(18)} ${p.nazwa}, warianty: ${Object.keys(p.warianty).join(', ')}`);
  }
} else if (['sprawdz', 'zbuduj', 'porownaj'].includes(polecenie)) {
  if (!dysk.projekty().includes(id)) koniec(`Nie ma projektu „${id}”. Są: ${dysk.projekty().join(', ') || 'żadne'}.`);
  const projekt = dysk.projekt(id);
  const klucze = litery ? litery.split('') : Object.keys(projekt.warianty);
  for (const k of klucze) if (!projekt.warianty[k]) koniec(`Projekt „${id}” nie ma wariantu ${k}.`);
  const po = podklad(projekt, await dysk.dane(id));
  const modele = polecenie === 'sprawdz' ? {} : dysk.modele(id);
  const gotowe: Array<{ klucz: string; tor: GotowyTor; uwagi: readonly Uwaga[] }> = [];
  for (const klucz of klucze) {
    const start = performance.now();
    const { tor, uwagi } = zbudujISprawdz(projekt, klucz, po);
    const bledy = uwagi.filter((u) => u.poziom === 'blad').length;
    if (bledy || !tor) process.exitCode = 1;
    const sekundy = ((performance.now() - start) / 1000).toFixed(1);
    console.log(`\n${klucz}: ${projekt.warianty[klucz]!.nazwa}`);
    console.log(`${tor ? `${Math.round(tor.track.length)} m, ` : ''}błędy: ${bledy}, policzone w ${sekundy} s`);
    for (const u of polecenie === 'sprawdz' ? uwagi : uwagi.filter((v) => v.poziom === 'blad'))
      console.log(`  ${POZIOMY[u.poziom].padEnd(6)} ${u.tekst}${u.s === null ? '' : ` [${Math.round(u.s)} m]`}`);
    if (!tor || polecenie === 'sprawdz') continue;
    gotowe.push({ klucz, tor, uwagi });
    const tekst = JSON.stringify(zrobPaczke(tor, projekt.warianty[klucz]!, po, modele));
    const skrot = (t: string): string => createHash('sha256').update(t).digest('hex').slice(0, 16);
    if (polecenie === 'zbuduj') {
      console.log(`  ${dysk.zapisz(id, `${tor.id}.json`, tekst)}`);
      console.log(`  ${(tekst.length / 1e6).toFixed(2)} MB, skrót ${skrot(tekst)}`);
      continue;
    }
    const plik = join(dysk.folder(id), 'wynik', `${tor.id}.json`);
    if (!existsSync(plik)) koniec(`Nie ma z czym porównać: najpierw „zbuduj ${id} ${klucz}”.`);
    const dawny = readFileSync(plik, 'utf8');
    const taki = dawny === tekst;
    console.log(taki ? `  identyczny, skrót ${skrot(tekst)}` : `  INNY: było ${skrot(dawny)}, jest ${skrot(tekst)}`);
    if (!taki) process.exitCode = 1;
  }
  if (polecenie === 'zbuduj' && gotowe.length) {
    const pary = gotowe.map(({ klucz, tor }) => [klucz, tor] as const);
    const opcje = { tytul: projekt.nazwa, podtytul: projekt.miejsce };
    console.log(`\n${dysk.zapisz(id, `${id}-plan.svg`, planSvg(projekt, po, pary, opcje))}`);
    console.log(dysk.zapisz(id, `${id}-raport.md`, raport(projekt, po, gotowe)));
  }
} else if (polecenie === 'overture') {
  const [cel = '', ramka = '', opisy] = process.argv.slice(4);
  const r = ramka.split(',').map(Number);
  if (!DOBRE_ID.test(cel) || r.length !== 4 || r.some((v) => !Number.isFinite(v)))
    koniec('Użycie: overture <folder z danymi> <id projektu> <zachód,południe,wschód,północ> [opisy.json]');
  const dzis = new Date().toISOString().slice(0, 10);
  const mapa = zOverture(id, r as [number, number, number, number], opisy, dzis, dzis);
  const zrodla = join(dysk.folder(cel), 'zrodla');
  mkdirSync(zrodla, { recursive: true });
  writeFileSync(join(zrodla, 'mapa.json'), JSON.stringify(mapa));
  console.log(`${join(zrodla, 'mapa.json')}: ${mapa.drogi.length} dróg, ${mapa.budynki.length} budynków`);
} else
  koniec('Polecenia: lista, sprawdz, zbuduj, porownaj, overture. Przykład: npm run generator:cli -- zbuduj rybnik A');
