/**
 * Przepisuje do symulacji (src/sim/walls.ts) wszystko, w co na torze można uderzyć: bandy, mury, siatki i ściany domów.
 * Bierze narysowane otoczenie, przecina je poziomo na wysokości nadwozia i dla każdego miejsca toru szuka z obu stron
 * najbliższej pionowej powierzchni. Dzięki temu banda w grze stoi dokładnie tam, gdzie ją widać.
 * Uruchom po każdej zmianie otoczenia i po dodaniu toru:
 *
 *   npm run build:plik && npm run bariery
 *   npm run bariery -- --sprawdz     (niczego nie zapisuje, tylko porównuje)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { cells, EVERY, solidAround } from './bariery-ciecie.mjs';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const only = process.argv[2] === '--sprawdz';

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.addInitScript(() => localStorage.setItem('pitwall-jakosc', 'low'));
await page.goto(`file://${root}dist-plik/index.html`);
await page.waitForSelector('#start', { timeout: 40000 });
const file = `${root}src/sim/walls.ts`;
const WALLS_START =
  'export const WALLS: Readonly<Record<string, readonly [readonly number[], readonly number[]]>> = {};\n';
if (!existsSync(file)) writeFileSync(file, WALLS_START);
const { TRACKS } = await import('../src/sim/track.ts');
const found = {};
for (const { id } of TRACKS) {
  await page.evaluate((t) => window.pitwall.start({ track: t }), id);
  await page.waitForFunction(
    (t) => !window.pitwall.building && window.pitwall.view?.track.id === t && !!window.pitwall.view.path.BD,
    id,
    // w audycie obok pracują inne przeglądarki i budowa toru bez karty graficznej trwa wtedy dłużej niż zwykłe 30 s
    { polling: 100, timeout: 90000 },
  );
  const drawn = await page.evaluate(`(${solidAround})()`);
  found[id] = drawn;
}
await browser.close();
const row = (list) => `[${list.join(', ')}]`;
for (const [id, drawn] of Object.entries(found))
  console.log(
    id,
    drawn
      .map((side) => side.map(Math.abs))
      .map((side) => `od ${Math.min(...side).toFixed(1)} do ${Math.max(...side).toFixed(1)} m`)
      .join('; '),
  );
const text = `/**
 * Bandy na torach: decymetry od środka jezdni co ${EVERY} próbki toru, z lewej i z prawej. Wartość ujemna: bandy tam nie ma,
 * a auto zatrzymuje się samo. Plik robi tools/bariery.mjs z narysowanego otoczenia, nie zmieniaj go ręcznie.
 */
export type Walls = readonly [readonly number[], readonly number[]];
export const WALLS: Readonly<Record<string, Walls>> = {
${Object.entries(found)
  .map(
    ([id, drawn]) =>
      `  ${id}: [\n${drawn.map((s) => `    // prettier-ignore\n    ${row(cells(s))},\n`).join('')}  ],\n`,
  )
  .join('')}};
`;
if (only) {
  const same = existsSync(file) && readFileSync(file, 'utf8') === text;
  console.log(
    same
      ? 'Bandy w grze stoją tam, gdzie je widać.'
      : 'ŹLE: bandy narysowane i w symulacji się różnią. Uruchom npm run bariery.',
  );
  process.exitCode = same ? 0 : 1;
} else writeFileSync(file, text);
