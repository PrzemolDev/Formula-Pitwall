/**
 * Strażnik prywatności: szuka rzeczy, których nie wolno opublikować. Repozytorium jest publiczne, a raz wysłany plik
 * zostaje w historii, dlatego sam .gitignore nie wystarczy.
 *
 *   npm run skan                      wszystkie pliki, które Git wysłałby z tego folderu
 *   npm run skan -- --przygotowane    pliki przygotowane do commita (uruchamia to .githooks/pre-commit)
 *   npm run skan -- --historia        każda wersja każdego pliku, autorzy i opisy commitów
 *   npm run skan -- --folder dist     zbudowana gra, razem z plikami zaszytymi w stronie
 *   node tools/skan.mjs --wlacz       włącza sprawdzanie przed każdym commitem (robi to też npm install)
 *
 * Na komputerze z folderem `prywatne` dochodzą nazwy z niego i słowa z prywatne/zakazane-slowa.txt.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PRIVATE = join(ROOT, 'prywatne');
const MAX = 5_000_000;
const git = (args, input) =>
  execFileSync('git', args, { cwd: ROOT, input, maxBuffer: 2 ** 30, stdio: ['pipe', 'pipe', 'pipe'] });

/** Pliki, których nie wolno wysłać bez względu na treść. */
const PATHS = [
  [/(^|\/)(prywatne|prywatne-wylaczone)\//, 'prywatny folder', /^przyklady\/prywatne\//],
  [
    /(^|\/)(node_modules|dist|dist-[^/]+|raporty|\.testy|zapisy|wzorce-obrazu)\//,
    'wynik pracy narzędzi albo zapis gry',
  ],
  [/(^|\/)\.env(\.|$)/, 'plik .env', /\.env\.example$/],
  [/\.conf$/i, 'konfiguracja sieci', /^przyklady\/.*\.example\.conf$/],
  [/\.(key|pem|pfx|p12|kdbx|ppk)$|(^|\/)id_(rsa|ed25519)/i, 'klucz albo certyfikat'],
  [/\.(zip|7z|tgz|gz|rar|exe|msi|dll)$/i, 'paczka albo program'],
  [/\.zapis\.json$|(^|\/)BugReport-|(^|\/)RAPORT-|\.log$/i, 'zapis, raport albo log'],
];

const PRIVATE_IP =
  /(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?![\d.])/g;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
const EMAIL_OK = /(^|\.|\+)noreply@|@users\.noreply\.github\.com$|^git@github\.com$|@example\.(com|org)$/i;
/** Treść, której nie wolno wysłać. Trzecie pole: co jest dozwolone. Zmyślony użytkownik w testach ma na imię Jan. */
const TEXT = [
  [/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY/g, 'klucz prywatny'],
  [/(?:PrivateKey|PresharedKey)\s*=\s*[A-Za-z0-9+/]{42,}=*/g, 'klucz WireGuard'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, 'klucz AWS'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g, 'token GitHub'],
  [/\bsk-[A-Za-z0-9_-]{32,}/g, 'klucz API'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, 'klucz Google'],
  [/\bxox[abprs]-[A-Za-z0-9-]{20,}/g, 'token Slack'],
  [/\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/g, 'token JWT'],
  [
    /\b(?:password|passwd|haslo|hasło|secret|api[_-]?key|token)\b["']?\s*[:=]\s*["'][^"'\s${}<>]{8,}["']/gi,
    'hasło albo token',
  ],
  [PRIVATE_IP, 'prywatny adres IP'],
  [EMAIL, 'adres e-mail', EMAIL_OK],
  [/[A-Za-z]:\\+Users\\+[^\\\s"'<>%$]+/g, 'ścieżka z nazwą użytkownika Windows', /\\Jan$/],
  [/(?<![\w.])\/(?:home|Users)\/[a-z][\w.-]*\//g, 'ścieżka z nazwą użytkownika', /^\/home\/(runner|jan)\/$/],
];
/** Ten plik i jego test opisują reguły, więc zawierają ich nazwy. */
const RULES = new Set(['tools/skan.mjs', 'tests/skan.test.ts']);

const sha = (data) => createHash('sha256').update(data).digest('hex');
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

/** Prywatne nazwy i odciski prywatnych plików. Na obcym komputerze i w GitHub Actions ich nie ma. */
export function privateRules(folder = PRIVATE) {
  if (!existsSync(folder)) return { words: [], files: new Map() };
  const read = (name) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), 'utf8') : '');
  const names = Object.values(JSON.parse(read('ustawienia.json') || '{}').kierowcy ?? {}).map((d) => d.name);
  const listed = read('zakazane-slowa.txt').split(/\r?\n/);
  const words = [...names, ...listed].map((w) => w.trim()).filter((w) => w.length > 2 && !w.startsWith('#'));
  const files = new Map(walk(folder).map((f) => [sha(readFileSync(f)), relative(folder, f).split(sep).join('/')]));
  return { words: [...new Set(words)], files };
}

/**
 * Obraz bez skompresowanych pikseli. W setkach kilobajtów szumu trafia się przypadkiem coś w rodzaju „s@t.aO”, więc
 * adresu e-mail szukamy w nim tylko tam, gdzie może być naprawdę: w opisach obrazu i we wszystkim poza nim.
 */
function withoutPixels(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return withoutScan(bytes);
  const png = bytes.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n';
  const webp = bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
  if (!png && !webp) return null;
  const kept = [];
  let at = png ? 8 : 12;
  while (at + 8 <= bytes.length) {
    const size = png ? bytes.readUInt32BE(at) : bytes.readUInt32LE(at + 4);
    const kind = bytes.toString('latin1', png ? at + 4 : at, png ? at + 8 : at + 4);
    const end = png ? at + 12 + size : at + 8 + size + (size % 2);
    // uszkodzony obraz albo koniec: resztę pliku sprawdzamy jak zwykły tekst
    if (end > bytes.length) break;
    if (!/^(IDAT|VP8 |VP8L|ALPH)$/.test(kind)) kept.push(bytes.subarray(at, end));
    at = end;
    if (kind === 'IEND') break;
  }
  kept.push(bytes.subarray(at));
  return Buffer.concat(kept).toString('latin1');
}

/** To samo dla JPEG: szumem są tylko dane po nagłówku skanu, a opisy, komentarze i wszystko za obrazem zostaje. */
function withoutScan(bytes) {
  const kept = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && bytes[at + 1] !== 0xd9) {
    const scan = bytes[at + 1] === 0xda;
    const end = at + 2 + bytes.readUInt16BE(at + 2);
    if (end > bytes.length) break;
    kept.push(bytes.subarray(at, end));
    at = end;
    // koniec skanu to pierwszy znacznik inny niż wypełnienie (FF00) i wznowienie (FFD0-FFD7)
    if (scan)
      while (at < bytes.length && (bytes[at] !== 0xff || bytes[at + 1] === 0 || (bytes[at + 1] & 0xf8) === 0xd0)) at++;
  }
  kept.push(bytes.subarray(at));
  return Buffer.concat(kept).toString('latin1');
}

/** Sprawdza jeden plik i zwraca listę problemów. */
export function check(path, data, own = { words: [], files: new Map() }, built = false) {
  const found = [];
  const add = (why, what = '') => found.push({ path, why, what: String(what).slice(0, 60) });
  if (!built) {
    for (const [bad, why, fine] of PATHS) if (bad.test(path) && !fine?.test(path)) add(why);
    for (const word of own.words) if (wordRule(word).test(path)) add('prywatne słowo w nazwie pliku');
    if (data.length > MAX) add('duży plik', `${(data.length / 1e6).toFixed(1)} MB`);
  }
  const look = (bytes, inside) => {
    const twin = own.files.get(sha(bytes));
    if (twin) add(`kopia prywatnego pliku${inside}`, twin);
    const text = bytes.toString(bytes.includes(0) ? 'latin1' : 'utf8');
    if (/^\xff\xd8/.test(bytes.toString('latin1', 0, 2)) && bytes.subarray(0, 4096).includes('Exif\0'))
      add(`zdjęcie z danymi EXIF${inside}`);
    const rules = [...TEXT, ...own.words.map((w) => [wordRule(w), 'prywatne słowo'])];
    const calm = withoutPixels(bytes) ?? text;
    if (!RULES.has(path))
      for (const [bad, why, fine] of rules)
        for (const [hit] of (bad === EMAIL ? calm : text).matchAll(bad)) if (!fine?.test(hit)) add(why + inside, hit);
    return text;
  };
  const text = look(data, '');
  // gra w jednym pliku niesie modele, głosy i zdjęcia zapisane jako tekst base64
  for (const [, body] of text.matchAll(/data:[\w./+-]*;base64,([A-Za-z0-9+/=]{100,})/g))
    look(Buffer.from(body, 'base64'), ' (zaszyty w stronie)');
  return found;
}
/** Całe słowo, bez wielkości liter. Adres konta na GitHubie i tak jest publiczny, więc dalszy ciąg liter nie pasuje. */
const wordRule = (word) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu');

const names = (args) => git(args).toString('utf8').split('\0').filter(Boolean);
function* working() {
  for (const path of names(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])) {
    const file = join(ROOT, path);
    if (existsSync(file) && lstatSync(file).isFile()) yield [path, readFileSync(file)];
  }
}
function* staged() {
  for (const path of names(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']))
    yield [path, git(['show', `:${path}`])];
}
function* history() {
  const list = git(['rev-list', '--objects', '--all']).toString('utf8').trim().split('\n').filter(Boolean);
  const paths = new Map(list.map((l) => [l.slice(0, 40), l.slice(41)]));
  const all = git(['cat-file', '--batch'], [...paths.keys()].join('\n') + '\n');
  for (let at = 0; at < all.length;) {
    const end = all.indexOf(10, at);
    const [id, type, size] = all.toString('latin1', at, end).split(' ');
    const data = all.subarray(end + 1, end + 1 + Number(size));
    // podpisy commitów to tekst base64, który niczego nie zdradza
    if (type === 'blob') yield [paths.get(id), data];
    else if (type === 'commit') yield [`commit ${id.slice(0, 8)}`, data];
    at = end + 2 + Number(size);
  }
}
function* folder(dir) {
  for (const file of walk(dir)) yield [relative(dir, file).split(sep).join('/'), readFileSync(file)];
}

function main([mode, dir]) {
  if (mode === '--wlacz') {
    if (existsSync(join(ROOT, '.git'))) git(['config', 'core.hooksPath', '.githooks']);
    return;
  }
  const built = mode === '--folder';
  const from = built
    ? folder(dir)
    : mode === '--historia'
      ? history()
      : mode === '--przygotowane'
        ? staged()
        : working();
  const own = privateRules();
  const problems = [];
  let count = 0;
  for (const [path, data] of from) {
    count++;
    problems.push(...check(path, data, own, built));
  }
  if (!count && mode !== '--przygotowane') throw new Error('Nie ma czego sprawdzić.');
  // logi GitHub Actions są publiczne, więc znaleziona wartość nie może się w nich pojawić
  const open = !process.env.CI;
  for (const { path, why, what } of problems) console.log(`BŁĄD ${path}: ${why}${open && what ? `: ${what}` : ''}`);
  console.log(
    `Sprawdzone: ${count}, problemy: ${problems.length}${own.words.length ? '' : ' (bez listy prywatnych słów)'}`,
  );
  if (problems.length) process.exitCode = 1;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
