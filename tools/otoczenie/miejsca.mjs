/**
 * Spis miejsc dla ludzi przy torze: trybuny z rzędami, sędziowie, flagi, fotografowie, kamery i obsługa boksów.
 * Bierze go z narysowanego toru, więc zgadza się z tym, co widać. Wypisuje liczby i sprawdza nazwy oraz położenia.
 *
 *   npm run build:plik && npm run miejsca [-- monza]      z --plik <ścieżka> zapisuje cały spis jako JSON,
 *                                                         a z --wszystko wypisuje widownię każdej trybuny
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const root = fileURLToPath(new URL('../..', import.meta.url));
const { TRACKS } = await import('../../src/sim/track.ts');
const args = process.argv.slice(2);
const file = args.includes('--plik') ? args.splice(args.indexOf('--plik'), 2)[1] : null;
const wanted = args.filter((a) => !a.startsWith('--'));
const ids = TRACKS.map((t) => t.id).filter((id) => !wanted.length || wanted.includes(id));

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.addInitScript(() => localStorage.setItem('pitwall-jakosc', 'low'));
await page.goto(`file://${root}dist-plik/index.html`);
await page.waitForSelector('#start', { timeout: 40000 });
const all = {};
for (const id of ids) {
  await page.evaluate((t) => window.pitwall.start({ track: t }), id);
  await page.waitForFunction(
    (t) => !window.pitwall.building && window.pitwall.view?.track.id === t && !!window.pitwall.view.path.BD,
    id,
    { polling: 100 },
  );
  const { places, stands, audience } = await page.evaluate(() => window.pitwall.view.people());
  all[id] = { places, stands, audience };
  const count = new Map();
  for (const { kind } of places) count.set(kind, (count.get(kind) ?? 0) + 1);
  const rows = stands.reduce((a, s) => a + s.rows.length, 0);
  const metres = stands.flatMap((s) => s.rows).reduce((a, r) => a + Math.hypot(r.b[0] - r.a[0], r.b[2] - r.a[2]), 0);
  console.log(`${id}: ${[...count].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(
    `  rzędy ${rows}, razem ${Math.round(metres)} m siedzisk, z dachem ${stands.filter((s) => s.roof).length}`,
  );
  const empty = audience.filter((a) => a.reason);
  if (!stands.length) console.log('  publiczność: tor nie ma trybun w danych, więc kibiców nie ma');
  else console.log(`  publiczność: ${audience.reduce((n, a) => n + a.fans, 0)} osób na ${stands.length} trybunach`);
  if (args.includes('--wszystko'))
    for (const a of audience) console.log(`    ${a.id}: ${a.reason ?? `${a.fans} osób`}`);
  else for (const a of empty) console.log(`    ${a.id}: ${a.reason}`);
  const twice = places.map((p) => p.id).filter((x, i, list) => list.indexOf(x) !== i);
  const broken = places.filter((p) => ![p.s, p.x, p.y, p.z, p.yaw].every(Number.isFinite)).map((p) => p.id);
  for (const [text, list] of [
    ['powtórzone nazwy', twice],
    ['złe położenia', broken],
    ['trybuny bez rzędów', stands.filter((s) => !s.rows.length).map((s) => s.id)],
  ])
    if (list.length) {
      process.exitCode = 1;
      console.log(`  ŹLE, ${text}: ${list.join(', ')}`);
    }
}
await browser.close();
if (file) writeFileSync(file, JSON.stringify(all, null, 1));
