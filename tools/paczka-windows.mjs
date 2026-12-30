/**
 * Składa gotową paczkę dla graczy na Windows 11 x64: folder i ten sam folder w pliku ZIP.
 *   npm run paczka -- <folder z node.exe i LICENSE> [--proba]
 * Folder z Node.js pochodzi z oficjalnego archiwum node-v22…-win-x64.zip (nodejs.org).
 *
 * Buduje grę i serwer od nowa z bieżącego commita, więc paczka nigdy nie zawiera starszej gry. Niezapisane zmiany
 * w repozytorium zatrzymują budowanie, chyba że to --proba: wtedy nazwa pliku ma dopisek PROBA.
 * Wynik trafia do dist-paczka/. Paczki nie wolno wysłać do repozytorium ani do wydań na GitHubie.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_PLAYERS, PROTOCOL } from '../src/net/protocol.ts';
import { MODEL_VERSION } from '../src/sim/params.ts';
import { unzip, zipFolders } from './dev/zip.ts';
import { check, privateRules } from './skan.mjs';

/** Sprawdzony program Node.js. Przy zmianie wersji popraw też POMOC.txt i docs/LICENCJE.md. */
const NODE = { version: '22.24.0', sha: 'f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825' };
const LIBRARIES = ['react', 'react-dom', 'scheduler', 'three', 'ws', '@fontsource-variable/archivo'];
/** Wszystko, co wolno włożyć do paczki. Każdy inny plik zatrzymuje składanie. */
const TOP = ['START.cmd', 'START-TUTAJ.txt', 'POMOC.txt', 'Wiadomosc-dla-znajomych.txt', 'SKLAD-PACZKI.txt'];
const INSIDE = [
  ...['serwer.mjs', 'gra.html', 'node.exe', 'wersja.json'],
  ...['LICENCJA-NODE.txt', 'LICENCJE-GRY.md', 'LICENCJE-BIBLIOTEK.txt'],
];

const [node, flag] = process.argv.slice(2);
if (!node) throw new Error('Podaj folder z node.exe i LICENSE.');
const trial = flag === '--proba';
const root = fileURLToPath(new URL('..', import.meta.url));
const at = (...parts) => join(root, ...parts);
const sha = (data) => createHash('sha256').update(data).digest('hex');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

const commit = git('rev-parse', 'HEAD');
const dirty = git('status', '--porcelain') !== '';
if (dirty && !trial) throw new Error('Są niezapisane zmiany. Paczka dla graczy powstaje tylko z gotowego commita.');
if (sha(readFileSync(join(node, 'node.exe'))) !== NODE.sha)
  throw new Error(`node.exe nie jest oficjalnym programem Node.js ${NODE.version} dla Windows x64.`);
const { version, wydanie } = JSON.parse(readFileSync(at('package.json'), 'utf8'));

// same nazwy kierowców z prywatnych ustawień, bez prywatnych nagrań
rmSync(at('dist-paczka'), { recursive: true, force: true });
mkdirSync(at('dist-paczka/ustawienia'), { recursive: true });
if (existsSync(at('prywatne/ustawienia.json')))
  copyFileSync(at('prywatne/ustawienia.json'), at('dist-paczka/ustawienia/ustawienia.json'));
for (const args of [
  ['--mode', 'plik'],
  ['--config', 'vite.serwer.config.ts'],
]) {
  const done = spawnSync(process.execPath, [at('node_modules/vite/bin/vite.js'), 'build', ...args], {
    ...{ cwd: root, encoding: 'utf8' },
    env: { ...process.env, PRYWATNE: 'dist-paczka/ustawienia' },
  });
  if (done.status !== 0) throw new Error(done.stderr || done.stdout);
}

const name = `Formula-Pitwall-${wydanie.replace(/ /g, '-')}`;
const out = at('dist-paczka', name);
const program = join(out, 'program');
mkdirSync(program, { recursive: true });

const facts = {
  WERSJA: `${wydanie}, wersja ${version}`,
  BUDOWA: commit,
  MODEL: MODEL_VERSION,
  PROTOKOL: PROTOCOL,
  OSOB: MAX_PLAYERS,
};
// Windows oczekuje końców linii CRLF, a okno poleceń pokazuje bez kłopotów tylko znaki ASCII
const windows = (file, text, bom) => {
  if (!bom && /[^\x00-\x7f]/.test(text)) throw new Error(`${file}: tylko znaki ASCII.`);
  writeFileSync(join(out, file), (bom ? '\ufeff' : '') + text.replace(/\r?\n/g, '\r\n'));
};
for (const file of TOP.slice(0, -1)) {
  const text = readFileSync(at('paczka-windows', file), 'utf8').replace(/\{([A-Z]+)\}/g, (_, key) => {
    if (!(key in facts)) throw new Error(`${file}: nieznane pole ${key}.`);
    return String(facts[key]);
  });
  windows(file, text, !file.endsWith('.cmd'));
}
copyFileSync(at('dist-serwer/serwer.mjs'), join(program, 'serwer.mjs'));
copyFileSync(at('dist-plik/index.html'), join(program, 'gra.html'));
copyFileSync(join(node, 'node.exe'), join(program, 'node.exe'));
copyFileSync(join(node, 'LICENSE'), join(program, 'LICENCJA-NODE.txt'));
copyFileSync(at('docs/LICENCJE.md'), join(program, 'LICENCJE-GRY.md'));
writeFileSync(
  join(program, 'LICENCJE-BIBLIOTEK.txt'),
  LIBRARIES.map((l) => `==== ${l} ====\n\n${readFileSync(at('node_modules', l, 'LICENSE'), 'utf8')}`).join('\n\n'),
);
writeFileSync(
  join(program, 'wersja.json'),
  JSON.stringify(
    { gra: version, nazwa: wydanie, commit, niezapisaneZmiany: dirty, model: MODEL_VERSION, protokol: PROTOCOL },
    null,
    1,
  ),
);

// lista składników z sumami: po rozpakowaniu można sprawdzić, czy nikt niczego nie podmienił
const listed = [...TOP.slice(0, -1), ...readdirSync(program).map((f) => `program/${f}`)].sort();
windows(
  'SKLAD-PACZKI.txt',
  [
    `${facts.WERSJA}, budowa ${commit}`,
    'Składniki paczki: suma SHA-256, rozmiar w bajtach, plik.',
    'Sprawdzenie w PowerShellu, w tym folderze:  Get-FileHash .\\program\\serwer.mjs',
    `node.exe pochodzi z oficjalnego archiwum node-v${NODE.version}-win-x64.zip ze strony nodejs.org.`,
    '',
    ...listed.map((f) => {
      const data = readFileSync(join(out, f));
      return `${sha(data)}  ${String(data.length).padStart(9)}  ${f.replace('/', '\\')}`;
    }),
    '',
  ].join('\n'),
  true,
);

const file = at('dist-paczka', `${name}-${version}${trial ? '-PROBA' : ''}.zip`);
zipFolders(at('dist-paczka'), [name, `${name}/program`], file);

// kontrola gotowego archiwum, a nie folderu, z którego powstało
const inside = unzip(readFileSync(file), 200e6);
const allowed = [...TOP, ...INSIDE.map((f) => `program/${f}`)].map((f) => `${name}/${f}`).sort();
const found = [...inside.keys()].sort();
if (JSON.stringify(found) !== JSON.stringify(allowed))
  throw new Error(`Paczka ma inne pliki, niż powinna:\n${found.join('\n')}`);
const text = (f) => inside.get(`${name}/${f}`).toString('utf8');
for (const f of ['program/gra.html', 'program/serwer.mjs'])
  if (!text(f).includes(commit)) throw new Error(`${f} nie pochodzi z commita ${commit}.`);
// te same reguły co przed wysłaniem do repozytorium: klucze, hasła, adresy, ścieżki użytkownika i prywatne nagrania,
// także zaszyte w stronie. Nazwy kierowców z prywatnych ustawień są tu dozwolone, bo paczka nie jest publiczna
const alarms = [...inside]
  .filter(([f]) => !f.endsWith('node.exe') && !f.endsWith('LICENCJA-NODE.txt') && !f.endsWith('LICENCJE-BIBLIOTEK.txt'))
  .flatMap(([f, data]) => check(f, data, { words: [], files: privateRules().files }, true));
if (alarms.length) throw new Error(`Strażnik prywatności: ${JSON.stringify(alarms.slice(0, 5))}`);

const data = readFileSync(file);
console.log(`Paczka: ${file}`);
console.log(
  `Wersja: ${facts.WERSJA}, model ${MODEL_VERSION}, protokół ${PROTOCOL}, commit ${commit}${dirty ? '+' : ''}`,
);
console.log(`Rozmiar: ${data.length} bajtów, SHA-256 ${sha(data)}`);
