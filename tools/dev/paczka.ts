/**
 * Składa folder testów na Windows: npm run paczka-testy -- <folder z node.exe i LICENSE> <folder wynikowy>
 * Folder z Node.js pochodzi z oficjalnego archiwum, tak samo jak w tools/paczka-windows.mjs.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeId, GAME_HTML, ROOT, SCENARIOS, sha } from './env.ts';
import { runRace } from './race.ts';
import { loadScenarios } from './scenario.ts';

const [node, out] = process.argv.slice(2);
if (!node || !out) throw new Error('Podaj folder z node.exe i folder wynikowy.');
for (const args of [
  ['--mode', 'plik'],
  ['--config', 'vite.testy.config.ts'],
]) {
  const done = spawnSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (done.status !== 0) throw new Error(done.stderr);
}
const program = join(out, 'program');
mkdirSync(join(program, 'scenariusze'), { recursive: true });
/** Windows oczekuje końców linii CRLF, a okno poleceń pokazuje bez kłopotów tylko znaki ASCII. */
const windows = (name: string, bom: boolean): void => {
  const text = readFileSync(join(ROOT, 'paczka-testy', name), 'utf8').replace(/\r?\n/g, '\r\n');
  if (!bom && /[^\x00-\x7f]/.test(text)) throw new Error(`${name}: tylko znaki ASCII.`);
  writeFileSync(join(out, name), (bom ? '\ufeff' : '') + text);
};
windows('Testuj-Gre.cmd', false);
windows('CZYTAJ-TO.txt', true);
copyFileSync(GAME_HTML, join(program, 'gra.html'));
copyFileSync(join(ROOT, 'dist-testy/testy.mjs'), join(program, 'testy.mjs'));
copyFileSync(join(node, 'node.exe'), join(program, 'node.exe'));
copyFileSync(join(node, 'LICENSE'), join(program, 'LICENCJA-NODE.txt'));
for (const f of readdirSync(SCENARIOS)) copyFileSync(join(SCENARIOS, f), join(program, 'scenariusze', f));
writeFileSync(join(program, 'wersja.json'), JSON.stringify(codeId(), null, 1));
// stany końcowe policzone tutaj: laptop sprawdzi, czy ten sam wyścig daje u niego to samo co do bitu
const marks = loadScenarios(SCENARIOS)
  .map((s) => runRace(s, s.seed))
  .filter((r) => r.steps)
  .map(({ scenario, version, seed, steps, hash }) => ({ scenario, version, seed, steps, hash }));
writeFileSync(
  join(program, 'wzorzec.json'),
  JSON.stringify({ system: `${process.platform} ${process.arch}, Node ${process.version}`, marks }, null, 1),
);
for (const f of ['testy.mjs', 'gra.html', 'node.exe'])
  console.log(`${sha(readFileSync(join(program, f))).slice(0, 16)}  ${f}`);
console.log(`Gotowe: ${out}`);
