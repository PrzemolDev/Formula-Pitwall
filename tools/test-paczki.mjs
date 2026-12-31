/**
 * Sprawdza gotową paczkę dla graczy: rozpakowuje ZIP do nowego folderu ze spacjami i polskimi znakami, uruchamia
 * serwer z tego folderu i gra w prawdziwej przeglądarce. Niczego nie buduje i nie bierze ze źródeł poza kontrolą F8.
 *
 *   npm run test:paczka -- <plik zip> [zawartosc|okno|adres|solo|strategia]
 *
 * W Linuksie serwer uruchamia Node.js z tego komputera, bo node.exe z paczki działa tylko w Windows. W Windows próby
 * używają node.exe z paczki. Dwuklik START.cmd sprawdza się osobno, na Windows.
 * Pozostałe próby na tych samych plikach: PACZKA=<folder program> node tools/test-sieci.mjs i
 * GRA=<folder program>/gra.html node tools/test-przegladarki.mjs.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { rerun } from './dev/bug.ts';
import { unzip } from './dev/zip.ts';
import { DEFAULT_SETUP } from '../src/sim/setup.ts';

const load = () => {
  for (const base of [import.meta.url, '/opt/node22/lib/node_modules/'])
    try {
      return createRequire(base)('playwright');
    } catch {
      // próbujemy następnego miejsca
    }
  throw new Error('Brak pakietu playwright, instrukcja jest w tools/test-przegladarki.mjs.');
};
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const [archive, ...only] = process.argv.slice(2);
if (!archive) throw new Error('Podaj plik ZIP paczki.');

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}${detail ? ` | ${detail}` : ''}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await fn()) return true;
  check(`w porę: ${what}`, false);
  return false;
};

const files = unzip(readFileSync(archive), 200e6);
const base = join(mkdtempSync(join(tmpdir(), 'paczka-')), 'Gry Zażółć gęślą jaźń');
for (const [name, data] of files) {
  mkdirSync(dirname(join(base, name)), { recursive: true });
  writeFileSync(join(base, name), data);
}
const folder = join(base, readdirSync(base)[0]);
const program = join(folder, 'program');
const facts = JSON.parse(readFileSync(join(program, 'wersja.json'), 'utf8'));
const label = `${facts.nazwa}, wersja ${facts.gra}`;
const node = process.platform === 'win32' ? join(program, 'node.exe') : process.execPath;

const children = new Set();
// przerwana próba nie może zostawić działającego serwera na porcie następnej
process.on('exit', () => children.forEach((c) => c.kill()));
/** Czarne okno: program z paczki uruchomiony tak jak w START.cmd, z odpowiedziami wpisywanymi po pytaniu. */
function run(args = [], where = folder) {
  const child = spawn(node, [join('program', 'serwer.mjs'), '--bez-przegladarki', ...args], { cwd: where });
  children.add(child);
  const w = { child, text: '', code: null };
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (w.text += d));
  child.on('exit', (code) => (w.code = code ?? 0));
  w.answer = async (question, text) => {
    const from = w.text.length;
    await until(`pytanie „${question}”`, () => w.text.includes(question));
    w.text = w.text.replaceAll(question, '');
    child.stdin.write(`${text}\n`);
    await wait(150);
    return w.text.slice(Math.min(from, w.text.length));
  };
  w.stop = async () => {
    child.kill('SIGINT');
    await until('zamknięcie serwera', () => w.code !== null);
  };
  return w;
}
const address = (w) => /http:\/\/\S+/.exec(w.text)?.[0];
const solo = async (port) => {
  const w = run(['solo', '--port', String(port)]);
  await until('adres gry', () => /Nie zamykaj/.test(w.text));
  return w;
};

async function open(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const [errors, asked] = [[], []];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /^(data|blob):/.test(r.url()) || asked.push(r.url()));
  // najniższa grafika i bez prezentacji: serwer z chmury rysuje bez karty graficznej
  await page.addInitScript(() => {
    localStorage.setItem('pitwall-jakosc', 'low');
    if (!localStorage.getItem('pitwall-ustawienia'))
      localStorage.setItem('pitwall-ustawienia', JSON.stringify({ show: false }));
  });
  await page.goto(url);
  await page.waitForFunction(() => window.pitwall?.view);
  return { context, page, errors, asked };
}
const racing = (page) =>
  page.waitForFunction(() => window.pitwall.screen === 'race' && !window.pitwall.building, null, { polling: 50 });
/** Szybki wyścig prawdziwymi kliknięciami, od menu do pól startowych. */
async function race(page, ...choices) {
  await page.click('.glowne nav a[href="#gp"]');
  for (const css of choices) {
    await page.click(css);
    if (css.startsWith('[data-track=')) await page.waitForSelector(`${css}[aria-pressed=true]`);
  }
  await page.click('.choose');
  await page.click('.go');
  await racing(page);
}
/** Jedzie bez rysowania, aż zajdzie warunek; w warunku: p gra, r wyścig, c auto gracza. */
const drive = (page, ready, seconds = 1500) =>
  page.evaluate(
    ([ready, seconds]) => {
      const p = window.pitwall;
      const { view } = p;
      const done = new Function('p', 'r', 'c', `return ${ready}`);
      const now = () => done(p, p.session.race, p.session.race.car(p.me));
      p.view = null;
      let n = 0;
      while (!now() && n++ < 60 * seconds) p.update(1 / 60);
      p.view = view;
      p.update(1 / 60);
      p.publish();
      return now();
    },
    [ready, seconds],
  );
const FINISHED = "r.phase === 'finished' && !!p.results";
const results = (page) =>
  page.evaluate(() => {
    const { race } = window.pitwall.session;
    return { track: race.config.trackId, laps: race.config.laps, order: race.order().map((c) => c.driverId) };
  });

const parts = {
  async zawartosc() {
    const sums = readFileSync(join(folder, 'SKLAD-PACZKI.txt'), 'utf8').matchAll(
      /^([0-9a-f]{64}) +(\d+) {2}(.+?)\r?$/gm,
    );
    const bad = [...sums].filter(([, sum, , f]) => {
      const data = readFileSync(join(folder, ...f.split('\\')));
      return createHash('sha256').update(data).digest('hex') !== sum;
    });
    check('sumy w SKLAD-PACZKI.txt zgadzają się z plikami', !bad.length && files.size === 12, `${files.size} plików`);
    const names = [...files.keys()].map((f) => f.split('/').slice(1).join('/'));
    const secret = names.filter((f) => /\.(env|conf|key|pem|mp3|log|map|ts)$|zapis|raport|BugReport|\.git/i.test(f));
    check('bez zapisów, logów, kluczy, konfiguracji i źródeł', !secret.length, secret.join());
    const cmd = readFileSync(join(folder, 'START.cmd'), 'latin1');
    check('START.cmd ma końce linii Windows i same znaki ASCII', !/[^\r]\n|[^\x00-\x7f]/.test(cmd));
    const help = ['START-TUTAJ.txt', 'POMOC.txt', 'Wiadomosc-dla-znajomych.txt'].map((f) =>
      readFileSync(join(folder, f), 'utf8'),
    );
    check('instrukcje podają tę wersję', help.every((t) => t.includes(label)) && !/\{[A-Z]+\}/.test(help.join()));
  },

  /** Rozmowa w czarnym oknie: wybór trybu, zajęty port, adres dla znajomych. */
  async okno() {
    const MODE = 'Wpisz 1 albo 2 i naciśnij Enter: ';
    const AGAIN = /Naciśnij Enter, żeby spróbować jeszcze raz/;
    const first = run(['--port', '5611']);
    await first.answer(MODE, 'abc');
    await first.answer(MODE, '1');
    await until('solo działa', () => /Nie zamykaj/.test(first.text));
    check('solo podaje adres tylko tego komputera', address(first) === 'http://127.0.0.1:5611/', address(first));
    check('okno pokazuje wersję', first.text.includes(label));

    const second = run(['solo', '--port', '5611']);
    await until('zajęty port', () => AGAIN.test(second.text));
    check(
      'drugie uruchomienie mówi, że gra już działa, i podaje jej wersję',
      second.text.includes(`działa już Formula Pitwall (${facts.nazwa}, ${facts.gra})`),
      /Na porcie.*/.exec(second.text)?.[0],
    );
    second.child.stdin.write('99\n');
    await until('zły numer portu', () => /Port to liczba od/.test(second.text));
    second.child.stdin.write('5612\n');
    await until('drugi port', () => /127\.0\.0\.1:5612/.test(second.text));
    check('po wpisaniu innego portu gra rusza', /127\.0\.0\.1:5612/.test(second.text));
    await Promise.all([first.stop(), second.stop()]);

    const other = createServer((s) => s.destroy());
    await new Promise((r) => other.listen(5613, '127.0.0.1', r));
    const third = await (async () => {
      const w = run(['solo', '--port', '5613']);
      await until('obcy program', () => AGAIN.test(w.text));
      return w;
    })();
    check('obcy program na porcie jest nazwany obcym', /Port 5613 jest zajęty przez inny program/.test(third.text));
    await new Promise((r) => other.close(r));
    third.child.stdin.write('\n');
    await until('zwolniony port', () => /Nie zamykaj/.test(third.text));
    check('po zwolnieniu portu wystarczy Enter', /127\.0\.0\.1:5613/.test(third.text));
    await third.stop();

    const own = Object.values(networkInterfaces())
      .flat()
      .find((i) => i.family === 'IPv4' && !i.internal);
    if (!own) return check('adres sieci do próby trybu Ze znajomymi', false, 'ten komputer nie ma sieci');
    const friends = run(['--port', '5614']);
    await friends.answer(MODE, '2');
    await until('lista adresów', () => /naciśnij Enter|Naciśnij Enter|albo naciśnij/.test(friends.text));
    const row = new RegExp(`(\\d+)\\. ${own.address.replaceAll('.', '\\.')} `).exec(friends.text);
    friends.child.stdin.write('77\n');
    await until('zły numer adresu', () => /Nie ma takiego numeru/.test(friends.text));
    friends.child.stdin.write(`${row[1]}\n`);
    await until('link', () => /Nie zamykaj/.test(friends.text));
    const guest = /Link dla znajomych:\s+(\S+)/.exec(friends.text)?.[1] ?? '';
    check(
      'ze znajomymi: gotowy link ma wybrany adres, port i kod, bez klucza gospodarza',
      new RegExp(`^http://${own.address.replaceAll('.', '\\.')}:5614/\\?pokoj=[\\w-]+$`).test(guest),
    );
    // klient w tej samej sieci wchodzi, a na innym adresie tego komputera serwer nie słucha
    check('link otwiera grę', (await fetch(guest)).ok);
    check('serwer nie słucha poza wybranym adresem', !(await fetch('http://127.0.0.1:5614/').catch(() => null)));
    await friends.stop();
  },

  /** Co podaje serwer i czy po aktualizacji przeglądarka nie zostaje przy starej grze. */
  async adres() {
    const w = await solo(5621);
    const url = 'http://127.0.0.1:5621/';
    const page = await fetch(url);
    const text = await page.text();
    const etag = page.headers.get('etag');
    check('serwer podaje dokładnie plik z paczki', text === readFileSync(join(program, 'gra.html'), 'utf8'));
    check('strona pochodzi z commita paczki', text.includes(facts.commit), facts.commit);
    if (!/-PROBA\.zip$/.test(archive)) check('paczka powstała z zapisanego commita', !facts.niezapisaneZmiany);
    check('gra idzie przez łącze skompresowana', page.headers.get('content-encoding') === 'gzip');
    const again = await fetch(url, { headers: { 'if-none-match': etag }, cache: 'no-store' });
    check('ta sama wersja nie jest pobierana drugi raz', again.status === 304, String(again.status));
    const version = await (await fetch(`${url}wersja`)).json();
    check('serwer zna swoją wersję', version.commit.startsWith(facts.commit) && version.protocol === facts.protokol);
    const wrong = [await fetch(`${url}zapisy`), await fetch(`${url}../program/serwer.mjs`)].map((r) => r.status);
    check('innych plików nie da się pobrać', wrong.join() === '404,404', wrong.join());

    const browser = await load().chromium.launch({ args: GL });
    const g = await open(browser, url);
    check('menu pokazuje numer wersji', (await g.page.innerText('.glowne .wersja')) === label);
    await w.stop();
    // nowsza paczka pod tym samym adresem, w tej samej przeglądarce
    const next = join(base, 'nowsza');
    cpSync(folder, next, { recursive: true });
    writeFileSync(join(next, 'program/gra.html'), text.replaceAll(facts.commit, 'f'.repeat(40)));
    const newer = run(['solo', '--port', '5621'], next);
    await until('nowsza wersja', () => /Nie zamykaj/.test(newer.text));
    await g.page.goto(url);
    await g.page.waitForSelector('.glowne .wersja');
    const title = await g.page.getAttribute('.glowne .wersja', 'title');
    check('po aktualizacji ta sama przeglądarka od razu ma nową grę', title.includes('ffffffff'), title);
    await browser.close();
    await newer.stop();
  },

  /** Solo od menu do rewanżu na czterech torach bez restartu serwera, F8 i ponowne uruchomienie. */
  async solo() {
    let w = await solo(5631);
    const url = 'http://127.0.0.1:5631/';
    const browser = await load().chromium.launch({ args: GL });
    const g = await open(browser, url);
    const { page } = g;
    const menu = () => page.click('#results button:text-is("Menu")');
    for (const [track, ...mood] of [
      ['monza'],
      ['monaco', '[data-timeofday=night]', '[data-weather=rain]'],
      ['poznan', '[data-timeofday=day]', '[data-weather=dry]'],
      ['spielberg'],
    ]) {
      await race(page, `[data-track=${track}]`, '[data-laps="3"]', ...mood);
      const done = await drive(page, FINISHED);
      const r = await results(page);
      check(
        `${track}${mood[0]?.includes('night') ? ', nocna ulewa' : ', dzień'}: pełny wyścig i wyniki`,
        done && r.track === track && r.order.length === DEFAULT_SETUP.cars && !!(await page.$('#results table')),
        `${r.laps} okr., ${r.order.join()}`,
      );
      if (track !== 'spielberg') await menu();
    }
    await page.click('#results .go');
    await racing(page);
    check('rewanż rusza od zera na tym samym torze', (await results(page)).track === 'spielberg');
    await drive(page, 'c.distance > 2500');

    await page.keyboard.press('F8');
    await page.fill('#zgloszenie textarea', 'próba paczki');
    const [saved] = await Promise.all([page.waitForEvent('download'), page.click('#zgloszenie .pri')]);
    const report = unzip(readFileSync(await saved.path()));
    const about = JSON.parse(report.get('raport.json').toString());
    check(
      'F8 zapisuje raport z wersją paczki',
      about.gra.includes(label) && about.gra.includes(facts.commit.slice(0, 7)),
      about.gra,
    );
    const all = [...report.values()].map((d) => d.toString('latin1')).join('\n');
    check('raport F8 nie zdradza adresu ani folderu', !/127\.0\.0\.1|5631|\/tmp\//.test(all));
    const { problems, race: again } = rerun(
      JSON.parse(report.get('wyscig.json').toString()).recording,
      JSON.parse(report.get('historia.json').toString()),
    );
    check('raport F8 odtwarza ten sam moment wyścigu', !problems.length, `krok ${again.step}`);
    await page.keyboard.press('Escape');

    // zamknięcie i ponowne uruchomienie: wyniki w przeglądarce zostają
    await w.stop();
    w = await solo(5631);
    await page.goto(url);
    await page.waitForFunction(() => window.pitwall?.view);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('pitwall-historia') ?? '[]').length);
    check('po ponownym uruchomieniu historia wyścigów zostaje', kept === 4, `${kept} wyścigi`);
    const foreign = g.asked.filter((u) => !u.startsWith(url));
    check('gra nie pyta żadnego innego adresu', !foreign.length, foreign.join());
    check('bez błędów w konsoli', !g.errors.length, g.errors.join('; '));
    check('serwer nie zapisał niczego w folderze gry solo', !existsSync(join(folder, 'zapisy')));
    await browser.close();
    await w.stop();
  },

  /** Dłuższy wyścig: potwierdzenie, odwołanie, dwa postoje i zgodne wyniki. */
  async strategia() {
    const w = await solo(5641);
    const browser = await load().chromium.launch({ args: GL });
    const { page, errors } = await open(browser, 'http://127.0.0.1:5641/');
    await race(page, '[data-track=monza]', '[data-laps="10"]');
    const box = () => page.evaluate(() => window.pitwall.session.race.car('prz').box);
    const publish = () => page.evaluate(() => (window.pitwall.update(1 / 60), window.pitwall.publish()));
    await drive(page, 'c.lap === 2');
    await page.keyboard.press('b');
    await publish();
    const called = await box();
    await page.click('#pit .change >> nth=1');
    await publish();
    check('zjazd potwierdzony, a potem odwołany', !!called && (await box()) === null, JSON.stringify(called));
    await drive(page, 'c.lap === 4');
    check(
      'po odwołaniu auto nie zjeżdża',
      (await page.evaluate(() => window.pitwall.session.race.car('prz').pits.length)) === 0,
    );
    for (const [i, lap] of [4, 7].entries()) {
      await drive(page, `c.lap === ${lap}`);
      await page.keyboard.press('b');
      const stopped = await drive(page, `c.pits.length === ${i + 1}`);
      check(`postój ${i + 1} dochodzi do skutku`, stopped);
    }
    check('wyścig z dwoma postojami kończy się wynikami', await drive(page, FINISHED));
    const { pits, laps, table } = await page.evaluate(() => {
      const c = window.pitwall.session.race.car('prz');
      const record = JSON.parse(localStorage.getItem('pitwall-historia'))[0];
      return {
        pits: c.pits.map((p) => [p.lap, p.compound, +p.standing.toFixed(1)]),
        laps: c.lapTimes.length,
        table:
          record.rows.map((r) => r.id).join() ===
          window.pitwall.session.race
            .order()
            .map((x) => x.driverId)
            .join(),
      };
    });
    check(
      'dwa postoje, zmienione opony i 10 okrążeń w wynikach',
      pits.length === 2 && laps === 10 && pits.every(([, c]) => c),
      JSON.stringify(pits),
    );
    check('zapisana kolejność zgadza się z wyścigiem', table);
    check('bez błędów w konsoli', !errors.length, errors.join('; '));
    await browser.close();
    await w.stop();
  },
};

const wanted = only.length ? only : Object.keys(parts);
await Promise.all(
  wanted.map(async (name) => {
    if (!parts[name]) throw new Error(`Nie ma próby ${name}. Są: ${Object.keys(parts).join(', ')}.`);
    await parts[name]();
  }),
);
console.log(`Rozpakowana paczka: ${folder}`);
console.log(failed ? `Nieudane: ${failed}` : 'Wszystko w porządku');
process.exit(failed ? 1 : 0);
