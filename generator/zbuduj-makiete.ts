/** Składa makietę w jeden plik HTML: mapa wariantów i gra na każdym z nich. Wynik: dist-makieta/<id>.html. */
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import * as dysk from './dysk.ts';
import type { OpisMakiety, OpisWariantu } from './makieta.ts';
import { zrobPaczke } from './rdzen/paczka.ts';
import { KOLORY, planBoksow, planSvg } from './rdzen/plan.ts';
import { sprawdzTor } from './rdzen/sprawdz.ts';
import { podklad, zbudujTor, type GotowyTor } from './rdzen/tor.ts';

const [id = 'rybnik', litery = 'ABC'] = process.argv.slice(2);
const projekt = dysk.projekt(id);
const po = podklad(projekt, await dysk.dane(id));
const modele = dysk.modele(id);
const klucze = litery.split('').filter((k) => projekt.warianty[k]);
const tory = klucze.map((k): readonly [string, GotowyTor] => [k, zbudujTor(projekt, k, po)]);

const liczba = (v: number, po_ = 0): string => v.toFixed(po_).replace('.', ',');
const czas = (s: number): string => `${Math.floor(s / 60)}:${liczba(s % 60, 1).padStart(4, '0')}`;
const opis: OpisMakiety = {
  nazwa: projekt.nazwa,
  miejsce: projekt.miejsce,
  data: new Date().toISOString().slice(0, 10).split('-').reverse().join('.'),
  zrodla:
    'Ulice i budynki: © OpenStreetMap contributors (ODbL), Overture Maps. Wysokości, dachy i drzewa: pomiar na danych GUGiK.',
  warianty: tory.map(([k, g]): OpisWariantu => {
    const w = projekt.warianty[k]!;
    return {
      ...{ klucz: k, paczka: g.id, nazwa: w.nazwa, opis: w.opis, glowny: k === projekt.glowny },
      kolor: KOLORY[k] ?? '#555',
      zmiany: [
        ...sprawdzTor(g, po, projekt, k)
          .filter((u) => u.poziom === 'info')
          .map((u) => u.tekst),
        ...w.uwagi,
      ],
      liczby: [
        ['Długość', `${liczba(g.track.length / 1000, 2)} km`],
        ['Okrążenie', czas(g.weekend.okrazenie)],
        ['Zakręty', String(g.weekend.zakrety.length)],
        ['Strefy DRS', String(g.weekend.drs.length)],
      ],
    };
  }),
};
const wpis = (nazwa: string, tresc: string): string =>
  `<script type="text/plain" id="dane-${nazwa}">${gzipSync(tresc, { level: 9 }).toString('base64')}</script>`;
const dane = [
  wpis('opis', JSON.stringify(opis)),
  wpis('plan', planSvg(projekt, po, tory)),
  ...tory.filter(([, g]) => g.aleja).map(([k, g]) => wpis(`boksy-${k}`, planBoksow(projekt, po, k, g))),
  ...tory.map(([k, g]) => wpis(g.id, JSON.stringify(zrobPaczke(g, projekt.warianty[k]!, po, modele)))),
].join('\n');

await build({ configFile: join(dysk.KORZEN, 'vite.makieta.config.ts'), logLevel: 'warn' });
const zrodlo = readFileSync(join(dysk.KORZEN, 'dist-makieta', 'makieta.html'), 'utf8');
if (!zrodlo.includes('<!--DANE-->')) throw new Error('Strona makiety nie ma miejsca na dane.');
const gotowy = zrodlo.replace('<!--DANE-->', () => dane);
const plik = join(dysk.KORZEN, 'dist-makieta', `${id}.html`);
writeFileSync(plik, gotowy);
console.log(`${plik}: ${(gotowy.length / 1e6).toFixed(1)} MB`);
