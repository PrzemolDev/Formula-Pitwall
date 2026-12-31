/**
 * Istniejące testy gry uruchamiane jednym sposobem: typy, Vitest, próby w przeglądarce i próby sieci. Tu jest wybór
 * testów po zmienionych plikach, równoległość, limit czasu i sprzątanie po przerwaniu. Same próby zostają bez zmian.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { cpus, platform } from 'node:os';
import { join, posix } from 'node:path';
import { killTree, track } from './browser.ts';
import { CACHE, codeId, filesIn, namesPrint, PRIVATE, prints, ROOT, sha } from './env.ts';
import type { Problem, Status } from './race.ts';
import type { Case, Report } from './report.ts';

const read = <T>(path: string, empty: T): T => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return empty;
  }
};
const store = (name: string, data: unknown): void => {
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(join(CACHE, name), JSON.stringify(data, null, 1));
};

// ---- czasy prób: wzorzec w repozytorium, a na tym komputerze własne pomiary ----
const measured = read<Record<string, number>>(join(CACHE, 'czasy.json'), {});
const usual = read<Record<string, number>>(join(ROOT, 'tools/dev/czasy.json'), {});
export const duration = (key: string): number => measured[key] ?? usual[key] ?? 20;
export const learn = (key: string, seconds: number): void => {
  // jeden przebieg na zajętym komputerze nie może uznać szybkiej próby za wolną i wyrzucić jej z test-quick
  const before = measured[key] ?? usual[key];
  measured[key] = +(before === undefined ? seconds : Math.min(seconds, before * 1.2 + 0.2)).toFixed(1);
  store('czasy.json', measured);
};

// ---- co się zmieniło od ostatniego zielonego przebiegu ----
type Base = 'quick' | 'standard' | 'full';
/** Zmienione pliki albo null, gdy na tym komputerze nie było jeszcze zielonego przebiegu tego zestawu. */
export function changedSince(base: Base): string[] | null {
  const before = read<Partial<Record<Base, Record<string, string>>>>(join(CACHE, 'zielone.json'), {})[base];
  if (!before) return null;
  const now = prints();
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((f) => before[f] !== now[f]).sort();
}
/** Zielony większy zestaw liczy się też jako zielony mniejszy. prints z początku przebiegu, bo pliki mogły się zmienić w trakcie. */
export function markGreen(base: Base, files: Record<string, string>): void {
  const all = read<Partial<Record<Base, Record<string, string>>>>(join(CACHE, 'zielone.json'), {});
  for (const b of { quick: ['quick'], standard: ['quick', 'standard'], full: ['quick', 'standard', 'full'] }[base])
    all[b as Base] = files;
  store('zielone.json', all);
}

export interface Near {
  /** Ile importów dzieli test od zmienionego pliku. 0 to sam zmieniony test. */
  readonly depth: number;
  /** Ile nazw test bierze wprost ze zmienionych plików: im więcej, tym bardziej test dotyczy właśnie ich. */
  readonly names: number;
}
/** Testy, do których prowadzą importy ze zmienionych plików. */
export function testsFor(changed: readonly string[]): Map<string, Near> {
  const files = ['src', 'server', 'tests', 'tools'].flatMap((d) => filesIn(join(ROOT, d), ROOT));
  const known = new Set(files);
  const touched = new Set(changed);
  const usedBy = new Map<string, string[]>();
  const names = new Map<string, number>();
  for (const f of files.filter((f) => /\.(ts|tsx|mjs)$/.test(f))) {
    const text = readFileSync(join(ROOT, f), 'utf8');
    for (const [, list, from] of text.matchAll(
      /(?:from|import|export)\s*\(?([^'";]*?)(?:from\s*)?['"](\.[^'"]+)['"]/g,
    )) {
      const target = posix.join(posix.dirname(f), from!);
      if (!known.has(target)) continue;
      usedBy.set(target, [...(usedBy.get(target) ?? []), f]);
      if (touched.has(target)) names.set(f, (names.get(f) ?? 0) + (list!.match(/\w+/g)?.length ?? 1));
    }
  }
  const depth = new Map(changed.map((f) => [f, 0]));
  const queue = [...changed];
  for (const f of queue)
    for (const user of usedBy.get(f) ?? [])
      if (!depth.has(user)) {
        depth.set(user, depth.get(f)! + 1);
        queue.push(user);
      }
  return new Map(
    [...depth]
      .filter(([f]) => /^tests\/.*\.test\.ts$/.test(f) && known.has(f))
      .map(([f, d]) => [f, { depth: d, names: names.get(f) ?? 0 }]),
  );
}

/** Najbliższe zmianie testy, które mieszczą się w budżecie sekund. Reszta trafia do raportu jako niesprawdzona. */
/** Najbliższy test uruchamiamy nawet trochę ponad budżet: bez niego szybki przebieg nic by nie mówił o tej zmianie. */
export function withinBudget(
  tests: ReadonlyMap<string, Near>,
  budget: number,
  lasts = duration,
): { run: string[]; left: string[] } {
  const cores = Math.max(1, cpus().length - 1);
  const time = (f: string): number => lasts(`vitest ${posix.basename(f)}`);
  const sorted = [...tests]
    .sort(([f, a], [g, b]) => a.depth - b.depth || b.names - a.names || time(f) - time(g))
    .map(([f]) => f);
  const run: string[] = [];
  let total = 0;
  const nearest = sorted.find((f) => time(f) <= 3 * budget);
  for (const f of sorted) {
    // pliki liczą się naraz, ale jednego pliku nie da się podzielić między rdzenie
    if (f !== nearest && tests.get(f)!.depth > 0 && (time(f) > budget || (total + time(f)) / cores > budget)) continue;
    total += time(f);
    run.push(f);
  }
  return { run, left: sorted.filter((f) => !run.includes(f)) };
}

// ---- uruchamianie programów ----
interface Ended {
  readonly code: number | null;
  readonly output: string;
  readonly seconds: number;
  readonly late: boolean;
}
export function launch(
  program: string,
  args: readonly string[],
  limit: number,
  env: Record<string, string> = {},
): Promise<Ended> {
  const from = performance.now();
  return new Promise((resolve) => {
    const child = track(
      spawn(program, args, {
        cwd: ROOT,
        env: { ...process.env, ...env },
        detached: platform() !== 'win32',
        windowsHide: true,
      }),
    );
    let output = '';
    let late = false;
    const keep = (d: Buffer): void => void (output = (output + d.toString()).slice(-400000));
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    const timer = setTimeout(() => {
      late = true;
      // najpierw prośba, żeby próba zamknęła swoje przeglądarki i serwer, potem siła
      try {
        if (platform() !== 'win32') process.kill(-child.pid!, 'SIGTERM');
      } catch {
        // już się skończyła
      }
      setTimeout(() => killTree(child), 4000);
    }, limit * 1000);
    const end = (code: number | null): void => {
      clearTimeout(timer);
      resolve({ code, output, seconds: (performance.now() - from) / 1000, late });
    };
    child.once('close', end);
    child.once('error', (e) => {
      output += String(e);
      end(null);
    });
  });
}
/** Program z node_modules uruchamiany przez Node, bo pliki .cmd na Windows wymagałyby powłoki. */
const local = (path: string): string => join(ROOT, 'node_modules', path);
const problem = (rule: string, actual: string, expected = 'zaliczone'): Problem => ({
  ...{ rule, step: 0, time: 0, driverId: null, expected, actual: actual.slice(0, 600) },
});
const statusOf = (e: Ended, bad: boolean): Status => (e.late || e.code === null ? 'ERROR' : bad ? 'FAIL' : 'PASS');
const late = (limit: number): string => `Przekroczony limit ${limit} s, próba zatrzymana razem ze swoimi procesami.`;

export async function types(report: Report): Promise<Case> {
  const e = await launch(process.execPath, [local('typescript/bin/tsc'), '--noEmit'], 120);
  const wrong = e.output.split('\n').filter((l) => /error TS/.test(l));
  return report.add({
    ...{ id: 'typy', kind: 'typy', status: statusOf(e, e.code !== 0), required: true, seconds: e.seconds, note: '' },
    ...{ problems: wrong.slice(0, 20).map((l) => problem('typy', l)), again: 'npm run typecheck' },
  });
}

/**
 * Buduje grę w jednym pliku, żeby próby z obrazem zawsze dotyczyły bieżących źródeł. Gdy ta sama wersja jest już
 * zbudowana, nie robi nic, więc dwa przebiegi naraz sobie nie przeszkadzają.
 */
export async function build(report: Report, server = false): Promise<Case> {
  const vite = local('vite/bin/vite.js');
  const now = codeId().build;
  const outputs = { plik: join(ROOT, 'dist-plik/index.html'), serwer: join(ROOT, 'dist-serwer/serwer.mjs') };
  const before = read<Record<string, string>>(join(CACHE, 'budowa.json'), {});
  const names = namesPrint(PRIVATE ? join(ROOT, 'prywatne') : null);
  const mark = (path: string): string => (existsSync(path) ? `${now} ${names} ${sha(readFileSync(path))}` : '');
  const wanted = (server ? ['plik', 'serwer'] : ['plik']) as (keyof typeof outputs)[];
  const missing = wanted.filter((k) => !before[k] || before[k] !== mark(outputs[k]));
  const all: Ended[] = [];
  for (const k of missing) {
    const args = k === 'plik' ? ['--mode', 'plik'] : ['--config', 'vite.serwer.config.ts'];
    let e = await launch(process.execPath, [vite, 'build', ...args], 180);
    // inny przebieg właśnie buduje ten projekt: czekamy na swoją kolej, zamiast obchodzić blokadę
    for (let i = 0; i < 60 && e.code !== 0 && /another Vite build process/.test(e.output); i++) {
      await new Promise((r) => setTimeout(r, 1000));
      e = await launch(process.execPath, [vite, 'build', ...args], 180);
    }
    all.push(e);
    if (e.code === 0)
      store('budowa.json', { ...read<Record<string, string>>(join(CACHE, 'budowa.json'), {}), [k]: mark(outputs[k]) });
  }
  const bad = all.filter((e) => e.code !== 0);
  return report.add({
    ...{
      id: 'budowanie gry',
      kind: 'typy',
      status: bad.length ? 'ERROR' : 'PASS',
      required: true,
      again: 'npm run build:plik',
    },
    note: missing.length ? '' : `gotowa wersja ${now}, bez ponownego budowania`,
    ...{
      seconds: all.reduce((sum, e) => sum + e.seconds, 0),
      problems: bad.map((e) => problem('budowanie', e.output.slice(-600))),
    },
  });
}

interface VitestReport {
  readonly testResults: ReadonlyArray<{
    readonly name: string;
    readonly startTime: number;
    readonly endTime: number;
    readonly message: string;
    readonly assertionResults: ReadonlyArray<{ status: string; fullName: string; failureMessages: string[] }>;
  }>;
}
/** Treść błędu i miejsce w teście. Reszta stosu to wnętrze Vitest, jest w vitest.json. */
export const inShort = (message: string): string => {
  const at = /tests\/[\w.-]+:\d+/.exec(message.replace(/\\/g, '/'))?.[0];
  const text = message.split(/\n\s+at /)[0]!.slice(0, 400);
  return at ? `${text} (${at})` : text;
};
/** files: null oznacza komplet. Jeden przypadek w raporcie to jeden plik testów. */
export async function vitest(
  report: Report,
  files: readonly string[] | null,
  limit = 1200,
  /** Część kompletu, na przykład 2/6, taka sama jak w GitHub Actions. */
  shard?: string,
): Promise<void> {
  if (files && !files.length) return;
  const out = join(report.dir, 'vitest.json');
  // część idzie obok innych zadań audytu, więc bierze tylko dwa rdzenie
  const part = shard ? [`--shard=${shard}`, '--maxWorkers=2'] : [];
  const args = [local('vitest/vitest.mjs'), 'run', ...(files ?? []), ...part, '--reporter=json', `--outputFile=${out}`];
  const e = await launch(process.execPath, args, limit);
  const data = read<VitestReport | null>(out, null);
  if (!data) {
    report.add({
      ...{ id: 'testy kodu', kind: 'testy kodu', status: 'ERROR', required: true, seconds: e.seconds },
      ...{ note: e.late ? late(limit) : e.output.slice(-600), problems: [], again: 'npm test' },
    });
    return;
  }
  for (const t of data.testResults) {
    const name = posix.basename(t.name.replace(/\\/g, '/'));
    const failed = t.assertionResults.filter((a) => a.status === 'failed');
    const seconds = Math.max(0, (t.endTime - t.startTime) / 1000);
    // plik, który się nie wczytał, nie ma żadnego testu, a mimo to jest błędem
    const broken = !t.assertionResults.length;
    if (!broken && !failed.length) learn(`vitest ${name}`, seconds);
    report.add({
      ...{
        id: name,
        kind: 'testy kodu',
        status: failed.length ? 'FAIL' : broken ? 'ERROR' : 'PASS',
        required: true,
        seconds,
      },
      note: broken
        ? t.message.slice(0, 600)
        : `${t.assertionResults.length - failed.length} z ${t.assertionResults.length}`,
      problems: failed.map((a) => problem(a.fullName, inShort(a.failureMessages.join('\n')))),
      again:
        failed.length === 1
          ? `npx vitest run tests/${name} -t "${failed[0]!.fullName.replace(/"/g, '\\"')}"`
          : `npx vitest run tests/${name}`,
    });
  }
  const seen = new Set(data.testResults.map((t) => posix.basename(t.name.replace(/\\/g, '/'))));
  for (const f of files ?? [])
    if (!seen.has(posix.basename(f)))
      report.add({
        ...{ id: posix.basename(f), kind: 'testy kodu', status: 'ERROR', required: true, seconds: 0 },
        ...{ note: 'Vitest nie uruchomił tego pliku.', problems: [], again: `npx vitest run ${f}` },
      });
}

// ---- próby w przeglądarce ----
const TRIALS = join(ROOT, 'tools/test-przegladarki.mjs');
export interface Trial {
  readonly name: string;
  readonly size: string | null;
}
/** Lista prób i rozmiarów okna odczytana z samego pliku prób, żeby nowa próba pojawiała się tu sama. */
export function trials(): Trial[] {
  const text = readFileSync(TRIALS, 'utf8');
  const parts = text
    .slice(text.indexOf('const suites'))
    .split(/\n {2}async /)
    .slice(1);
  return parts.flatMap((part) => {
    const name = /^'?([a-z-]+)'?\(/.exec(part)![1]!;
    const sizes = /sizesOf\('([^']+)'\)/.exec(part)?.[1]?.split(',');
    return (sizes ?? [null]).map((size) => ({ name, size }));
  });
}
/** Próby, które mierzą dźwięk albo czas, więc nie mogą dzielić komputera z innymi. */
const ALONE = new Set(['dzwiek', 'skutki', 'zegar']);
/**
 * Które próby dotyczą zmienionego pliku. Pierwsza pasująca reguła wygrywa, a plik bez reguły uruchamia wszystkie,
 * bo lepiej sprawdzić za dużo niż przeoczyć.
 */
const RULES: ReadonlyArray<readonly [RegExp, readonly string[] | 'wszystkie']> = [
  [/^(docs|tests|scenariusze|tools\/dev|server|src\/net|paczka-windows)\//, []],
  [/^tools\/(?!test-przegladarki)/, []],
  [/^src\/(render\/(broadcast|podium|recorded)|app\/(replay|broadcast)|ui\/broadcast)/, ['transmisja', 'ui']],
  [/^src\/audio\//, ['dzwiek', 'radio']],
  [/^src\/(ui\/BugReport|app\/(bug-report|zip))/, ['zgloszenie', 'wraki']],
  [/^src\/render\/rescue\//, ['wraki', 'wypadek']],
  [
    /^src\/(ui\/(Notice|Stewards)|app\/(notices|messages|control-view))/,
    ['baner', 'baner-wypadek', 'walka', 'wypadek', 'ui'],
  ],
  [/^src\/look\/|Garage|Sponsors|showroom|studio/, ['menu', 'wyglad', 'model']],
  [/^src\/render\/safety-car\//, ['wypadek']],
  [/^src\/render\/pit\/|^src\/ui\/Pit|pit-(view|messages)/, ['boksy', 'postoj', 'kary', 'szkody']],
  [/^src\/render\/scene\/(mood|rain|spray|rear-lights)/, ['pogoda', 'ui']],
  [/^src\/render\/(trackside|scene)\//, ['ui', 'model', 'monako', 'wypadek', 'boksy', 'pogoda']],
  [/^src\/(ui\/map|app\/map-view)/, ['minimapa', 'ui']],
  [/^src\/app\/(energy-view|tyres|damage-view|tip)/, ['boost', 'opona', 'szkody', 'ui']],
  [/^src\/ui\/menu\/Finish/, ['menu', 'wyscig', 'kary']],
  [
    /^src\/ui\/menu\/(GrandPrix|Rules)/,
    ['menu', 'ui', 'sterowanie', 'monako', 'spielberg', 'spa', 'interlagos', 'poznan', 'pogoda', 'kierowca'],
  ],
  [/^src\/ui\/menu\/|^src\/app\/(garage|history|season|prefs|keys|route|storage|profile-file)/, ['menu', 'ui']],
  [/^src\/sim\/monaco/, ['monako', 'wypadek']],
  [/^src\/(sim\/spa|render\/scene\/(city|heights)\/spa)/, ['spa']],
  [/^src\/(sim\/interlagos|render\/scene\/(city|heights)\/interlagos)/, ['interlagos']],
  [
    /^src\/(sim\/poznan|render\/scene\/(city|heights|rails)\/poznan|render\/life\/(surroundings|neighbours))/,
    ['poznan'],
  ],
  [
    /^src\/(sim|rules)\//,
    [
      'ui',
      'walka',
      'kierowca',
      'wyscig',
      'boksy',
      'opona',
      'boost',
      'kary',
      'szkody',
      'wypadek',
      'wraki',
      'baner',
      'baner-wypadek',
      'monako',
      'skutki',
    ],
  ],
  [/./, 'wszystkie'],
];
export function trialsFor(changed: readonly string[] | null): Trial[] {
  const all = trials();
  if (!changed) return all;
  const names = new Set<string>();
  for (const f of changed) {
    const wanted = RULES.find(([rule]) => rule.test(f))![1];
    if (wanted === 'wszystkie') return all;
    wanted.forEach((n) => names.add(n));
  }
  return all.filter((t) => names.has(t.name));
}

export const hasPlaywright = (): boolean =>
  [import.meta.url, '/opt/node22/lib/node_modules/'].some((base) => {
    try {
      return !!createRequire(base).resolve('playwright');
    } catch {
      return false;
    }
  });

/** Wynik próby z jej wierszy „OK” i „BŁĄD”. */
function fromLines(e: Ended, limit: number): { status: Status; note: string; problems: Problem[] } {
  const lines = e.output.split('\n');
  const good = lines.filter((l) => l.startsWith('OK  ')).length;
  const bad = lines.filter((l) => l.startsWith('BŁĄD'));
  const crashed = e.code !== 0 && !bad.length;
  return {
    status: e.late || e.code === null || crashed ? 'ERROR' : bad.length || !good ? 'FAIL' : 'PASS',
    note: e.late ? late(limit) : crashed ? e.output.slice(-500) : `${good} z ${good + bad.length} sprawdzeń`,
    problems: bad.map((l) => {
      const [name, ...detail] = l.slice(5).split(' | ');
      return problem(name!, detail.join(' | ') || 'niezaliczone');
    }),
  };
}

/** Czy bandy w symulacji stoją tam, gdzie je widać. Wymaga gotowego pliku gry. */
export async function barriers(report: Report): Promise<void> {
  const again = 'npm run build:plik && npm run bariery -- --sprawdz';
  const base = { id: 'bandy: obraz i symulacja', kind: 'zgodność', required: true, problems: [], again } as const;
  if (!hasPlaywright())
    return void report.add({ ...base, status: 'SKIP', seconds: 0, note: 'Brak pakietu playwright.' });
  const e = await launch(
    process.execPath,
    [
      '--experimental-strip-types',
      '--disable-warning=ExperimentalWarning',
      join(ROOT, 'tools/bariery.mjs'),
      '--sprawdz',
    ],
    180,
  );
  const differs = e.output.includes('ŹLE:');
  report.add({
    ...{ ...base, seconds: e.seconds, status: e.late ? 'ERROR' : e.code === 0 ? 'PASS' : differs ? 'FAIL' : 'ERROR' },
    note: e.late ? late(180) : e.code === 0 ? '' : e.output.slice(-500),
    problems: differs ? [problem('bandy w src/sim/walls.ts są takie jak narysowane', 'różnią się')] : [],
  });
}

const LIMIT = 900;
/** Kilka prób naraz, najdłuższe pierwsze. Te, które mierzą dźwięk albo czas, idą na końcu pojedynczo. */
export async function browserTrials(report: Report, wanted: readonly Trial[], size?: number): Promise<void> {
  if (!wanted.length) return;
  if (!hasPlaywright())
    return void report.add({
      ...{ id: 'próby w przeglądarce', kind: 'przeglądarka', status: 'SKIP', required: true, seconds: 0, problems: [] },
      ...{
        note: 'Brak pakietu playwright, instrukcja jest na początku tools/test-przegladarki.mjs.',
        again: 'npm run test:przegladarka',
      },
    });
  const key = (t: Trial): string => `przegladarka ${t.name}${t.size ? ` ${t.size}` : ''}`;
  const run = async (t: Trial): Promise<void> => {
    const e = await launch(process.execPath, [TRIALS, t.name], LIMIT, t.size ? { ROZMIAR: t.size } : {});
    const r = fromLines(e, LIMIT);
    if (r.status === 'PASS') learn(key(t), e.seconds);
    const log = report.write(`proba-${t.name}${t.size ? `-${t.size}` : ''}.txt`, e.output);
    report.add({
      ...{
        id: `${t.name}${t.size ? ` ${t.size}` : ''}`,
        kind: 'przeglądarka',
        required: true,
        seconds: e.seconds,
        ...r,
      },
      again: `npm run auto -- przegladarka ${t.name}${t.size ? ` --rozmiar ${t.size}` : ''}`,
      files: [log],
    });
  };
  const together = wanted.filter((t) => !ALONE.has(t.name)).sort((a, b) => duration(key(b)) - duration(key(a)));
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < together.length) await run(together[next++]!);
  };
  const lanes = size ?? Math.max(1, Math.min(4, cpus().length - 1));
  await Promise.all(Array.from({ length: Math.min(lanes, together.length) }, lane));
  for (const t of wanted.filter((t) => ALONE.has(t.name))) await run(t);
}

// ---- próby sieci ----
/** Port serwera w każdej próbie z tools/test-sieci.mjs. Próby na różnych portach mogą iść naraz. */
const NET: Readonly<Record<string, { port: number; limit: number }>> = {
  krotki: { port: 6100, limit: 400 },
  caly: { port: 6200, limit: 900 },
  monako: { port: 6200, limit: 900 },
  wypadek: { port: 6300, limit: 1200 },
  laczona: { port: 6400, limit: 1500 },
  ulewa: { port: 6500, limit: 900 },
  scenariusz: { port: 6600, limit: 900 },
  weekend: { port: 7000, limit: 1200 },
  prezentacja: { port: 7300, limit: 300 },
  dziesiatka: { port: 7400, limit: 1200 },
};
export const NET_NAMES = Object.keys(NET);
const busy = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
export async function netTrials(report: Report, names: readonly string[]): Promise<void> {
  const byPort = new Map<number, string[]>();
  for (const n of names) byPort.set(NET[n]!.port, [...(byPort.get(NET[n]!.port) ?? []), n]);
  const run = async (name: string): Promise<void> => {
    const { port, limit } = NET[name]!;
    const again = `npm run auto -- siec ${name}`;
    // zajęty port zostawiamy w spokoju: to może być czyjaś gra, a nie osierocony serwer
    for (const p of [port, port + 1, port + 2, port + 3])
      if (await busy(p))
        return void report.add({
          ...{ id: `sieć ${name}`, kind: 'sieć', status: 'ERROR', required: true, seconds: 0, problems: [], again },
          note: `Port ${p} jest zajęty przez inny program. Zamknij go i powtórz próbę.`,
        });
    const e = await launch(process.execPath, [join(ROOT, 'tools/test-sieci.mjs'), name], limit);
    const log = report.write(`siec-${name}.txt`, e.output);
    report.add({
      id: `sieć ${name}`,
      kind: 'sieć',
      required: true,
      seconds: e.seconds,
      ...fromLines(e, limit),
      again,
      files: [log],
    });
  };
  await Promise.all(
    [...byPort.values()].map(async (list) => {
      for (const n of list) await run(n);
    }),
  );
}
export const sourcesPresent = (): boolean => existsSync(join(ROOT, 'node_modules')) && existsSync(join(ROOT, 'src'));
