/**
 * Składa folder dla gospodarza na Windows 11 x64.
 *   npm run build:plik && npm run build:serwer && node tools/paczka-windows.mjs <folder z node.exe i LICENSE> <folder wynikowy>
 * Folder z Node.js pochodzi z oficjalnego archiwum node-v22…-win-x64.zip (nodejs.org), po sprawdzeniu sumy SHA-256.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [node, out] = process.argv.slice(2);
if (!node || !out) throw new Error('Podaj folder z node.exe i folder wynikowy.');
// zwykłe .pathname zostawia %20 zamiast spacji, na przykład w folderze „Moje gry”
const root = fileURLToPath(new URL('..', import.meta.url));
const program = join(out, 'program');
mkdirSync(program, { recursive: true });

// Windows oczekuje końców linii CRLF, a okno poleceń pokazuje bez kłopotów tylko znaki ASCII
const windows = (name, bom) => {
  const text = readFileSync(join(root, 'paczka-windows', name), 'utf8').replace(/\r?\n/g, '\r\n');
  if (!bom && /[^\x00-\x7f]/.test(text)) throw new Error(`${name}: tylko znaki ASCII.`);
  writeFileSync(join(out, name), (bom ? '\ufeff' : '') + text);
};
windows('Uruchom-serwer.cmd', false);
windows('CZYTAJ-TO.txt', true);
copyFileSync(join(root, 'dist-serwer/serwer.mjs'), join(program, 'serwer.mjs'));
copyFileSync(join(root, 'dist-plik/index.html'), join(program, 'gra.html'));
copyFileSync(join(node, 'node.exe'), join(program, 'node.exe'));
copyFileSync(join(node, 'LICENSE'), join(program, 'LICENCJA-NODE.txt'));
copyFileSync(join(root, 'docs/LICENCJE.md'), join(program, 'LICENCJE-GRY.md'));
// lista składników z sumami: po rozpakowaniu można sprawdzić, czy nikt niczego nie podmienił
const files = ['Uruchom-serwer.cmd', 'CZYTAJ-TO.txt', ...readdirSync(program).map((f) => `program/${f}`)].sort();
const lines = files.map((f) => {
  const data = readFileSync(join(out, f));
  return `${createHash('sha256').update(data).digest('hex')}  ${String(data.length).padStart(9)}  ${f.replace('/', '\\')}`;
});
const intro = [
  'Składniki paczki: suma SHA-256, rozmiar w bajtach, plik.',
  'Sprawdzenie w PowerShellu, w tym folderze:  Get-FileHash .\\program\\serwer.mjs',
  'node.exe pochodzi z oficjalnego archiwum node-v22.24.0-win-x64.zip ze strony nodejs.org.',
  '',
];
writeFileSync(join(out, 'SKLAD-PACZKI.txt'), '\ufeff' + [...intro, ...lines, ''].join('\r\n'));
console.log(`Gotowe: ${out}`);
