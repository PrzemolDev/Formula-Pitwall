/**
 * Końcowa weryfikacja wskazanego commita jednym poleceniem. Opis: docs/TESTY-AUTOMATYCZNE.md, część „Audyt”.
 *
 *   npm run audit -- --sha <pełny SHA> --baza <SHA zaakceptowanej wersji> --pr <link> --zmiany "co się miało zmienić"
 *
 * Badany commit i wersja odniesienia trafiają do osobnych kopii w .testy/audyt, każda gra buduje się raz, a zadania
 * idą naraz jako osobne procesy. Własne pliki w folderze projektu zostają nietknięte. Przerwany audyt wznawia się tym
 * samym poleceniem: liczy tylko to, czego brakuje.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, freemem } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { sheets, inOrder, type Strip, type Tile } from './arkusz.ts';
import { stopAll } from './browser.ts';
import { askActions, askPull, proofFor, sameWork, SHARDS, TWINS, WORKFLOW, type Proof } from './ci.ts';
import { folder, readIndex, stock, type Names, type Stock } from './compare.ts';
import { filesIn, machine, ROOT, sha as digest } from './env.ts';
import { compareAll, readJson, TONE, type Job, type ShotState, type Verdicts } from './obrazy.ts';
import { GameWindow, loadCameras } from './picture.ts';
import type { Case, ReportData } from './report.ts';
import { launch } from './suites.ts';

// ---- argumenty ----
export class Wrong extends Error {}
const VALUES = [
  'sha',
  'baza',
  'pr',
  'zmiany',
  'zadania',
  'rownolegle',
  'pamiec',
  'laptop',
  'ocena',
  'czekaj-ci',
  'pamiec-gb',
];
const FLAGS = ['od-zera', 'bez-ci', 'pomoc'];
export function parse(argv: readonly string[]): { flags: Set<string>; values: Map<string, string> } {
  const [flags, values] = [new Set<string>(), new Map<string, string>()];
  for (let i = 0; i < argv.length; i++) {
    const [name, inline] = argv[i]!.replace(/^--/, '').split(/=(.*)/s) as [string, string | undefined];
    if (!argv[i]!.startsWith('--')) throw new Wrong(`Nieznane słowo „${argv[i]}”.`);
    if (FLAGS.includes(name)) flags.add(name);
    else if (VALUES.includes(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Wrong(`Opcja --${name} potrzebuje wartości.`);
      values.set(name, value);
    } else throw new Wrong(`Nieznana opcja --${name}. Opis: npm run audit -- --pomoc`);
  }
  return { flags, values };
}
const HELP = `Końcowa weryfikacja jednego commita

  npm run audit -- --sha <pełny SHA> --baza <pełny SHA> --pr <link> --zmiany "krótka lista"

  --sha        badany commit, bez tej opcji bieżący commit tego folderu
  --baza       ostatnia zaakceptowana wersja, do porównania obrazu, gdy nie ma wzorców
  --pr         link do pull requesta, --zmiany lista zamierzonych zmian: trafiają do raportu
  --zadania    tylko wybrane, na przykład monza/noc-ulewa,testy-3; początek nazwy wystarcza
  --rownolegle ile rdzeni rozdać zadaniom naraz, bez tej opcji tyle, ile ma komputer
  --pamiec-gb  ile pamięci rozdać zadaniom naraz, bez tej opcji wolna pamięć bez jednego gigabajta
  --od-zera    bez wznawiania i bez wyników GitHub Actions; kasuje tylko folder zadania/ w raporcie tego audytu
  --bez-ci     bez wyników GitHub Actions; --czekaj-ci ile sekund czekać na trwający przebieg (300)
  --pamiec     folder na zdjęcia wersji odniesienia, żeby następny audyt ich nie powtarzał
  --laptop     raport.json z polecenia karta dla tego samego commita
  --ocena      plik ocena.json z tym, co widać na zmienionych zdjęciach`;

// ---- Git ----
const git = (args: readonly string[], cwd = ROOT): { ok: boolean; text: string } => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, maxBuffer: 64e6 });
  return { ok: r.status === 0, text: (r.stdout ?? '').trim() };
};
const mustGit = (args: readonly string[], cwd = ROOT): string => {
  const r = git(args, cwd);
  if (!r.ok) throw new Wrong(`Git nie wykonał: git ${args.join(' ')}`);
  return r.text;
};
/** Pełny SHA, bo skrót może z czasem wskazać inny commit. Brakujący commit jest pobierany raz. */
function commit(sha: string, what: string): string {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Wrong(`${what}: podaj pełny SHA, 40 znaków.`);
  if (!git(['cat-file', '-e', `${sha}^{commit}`]).ok) git(['fetch', '--quiet', 'origin', sha]);
  if (!git(['cat-file', '-e', `${sha}^{commit}`]).ok)
    throw new Wrong(`${what}: nie ma commita ${sha} ani tu, ani na GitHubie.`);
  return sha;
}
/** Treść bez różnic w końcach linii, bo Git na Windows zmienia je przy pobieraniu. */
const text = (path: string): string => digest(readFileSync(path, 'latin1').replace(/\r\n/g, '\n'));
/** Narzędzia i scenariusze, od których zależy wynik zadania. */
const recipe = (root: string): string =>
  digest(
    ['tools/dev', 'scenariusze']
      .flatMap((d) => filesIn(join(root, d), root))
      // arkusz, raport i sam audyt nie zmieniają wyniku zadania, więc ich poprawka nie wymaga nowych zdjęć
      .filter((f) => !/tools\/dev\/(audit|arkusz|ci|compare|obrazy|paczka|zip)\.ts$/.test(f))
      .sort()
      .map((f) => `${f} ${text(join(root, f))}`)
      .join('\n'),
  );

// ---- kopie robocze ----
const HOME = join(ROOT, '.testy/audyt');
export interface Bench {
  readonly path: string;
  readonly sha: string;
  readonly names: Names;
}
const TOOLS = ['tools/dev', 'scenariusze'];
/**
 * Osobna kopia commita. own: z narzędziami i scenariuszami z tego folderu, żeby obie wersje gry sprawdzał ten sam kod.
 * Źródła gry pochodzą zawsze z commita i są porównywane z nim przed każdym audytem.
 */
function copyOf(sha: string, { own = false, names = 'demonstracyjne' }: { own?: boolean; names?: Names } = {}): Bench {
  const path = join(
    HOME,
    'kopie',
    `${sha.slice(0, 12)}${own ? '-narzedzia' : ''}${names === 'prywatne' ? '-prywatne' : ''}`,
  );
  if (!existsSync(path)) {
    git(['worktree', 'prune']);
    mustGit(['worktree', 'add', '--quiet', '--detach', '--force', path, sha]);
  }
  if (mustGit(['rev-parse', 'HEAD'], path) !== sha) throw new Wrong(`Kopia ${path} nie wskazuje na ${sha}.`);
  if (own)
    for (const d of TOOLS) {
      rmSync(join(path, d), { recursive: true, force: true });
      cpSync(join(ROOT, d), join(path, d), { recursive: true });
    }
  const changed = mustGit(['status', '--porcelain', '--untracked-files=all'], path)
    .split('\n')
    .map((l) => l.trim().replace(/^\S+\s+/, ''))
    .filter(
      (f) =>
        f &&
        f !== 'node_modules' &&
        !(names === 'prywatne' && f === 'prywatne') &&
        !(own && TOOLS.some((d) => f.startsWith(`${d}/`))),
    );
  if (changed.length)
    throw new Wrong(
      `Kopia ${relative(ROOT, path)} ma zmienione pliki: ${changed.slice(0, 5).join(', ')}. Usuń ją: git worktree remove --force ${relative(ROOT, path)}`,
    );
  if (names === 'prywatne' && !existsSync(join(path, 'prywatne')))
    symlinkSync(join(ROOT, 'prywatne'), join(path, 'prywatne'), 'junction');
  return { path, sha, names };
}
/** Pakiety: te same co w tym folderze, jeśli zgadza się plik blokady, a inaczej własne. */
async function packages({ path, sha }: Bench): Promise<string> {
  const here = join(ROOT, 'node_modules');
  if (!existsSync(here)) await npm(ROOT);
  if (existsSync(join(path, 'node_modules'))) return 'gotowe';
  if (git(['rev-parse', `${sha}:package-lock.json`]).text === git(['hash-object', 'package-lock.json']).text) {
    symlinkSync(here, join(path, 'node_modules'), 'junction');
    return 'wspólne';
  }
  await npm(path);
  return 'własne, bo package-lock.json jest inny';
}
async function npm(cwd: string): Promise<void> {
  const windows = process.platform === 'win32';
  const r = spawnSync(windows ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    ...{ cwd, encoding: 'utf8', shell: windows, windowsHide: true },
  });
  if (r.status !== 0) throw new Error(`npm ci nie powiodło się: ${(r.stderr ?? '').slice(-400)}`);
}

// ---- zadania ----
export const WEATHER = ['dzien-sucho', 'dzien-ulewa', 'noc-sucho', 'noc-ulewa'] as const;
export const TRACKS = ['monza', 'spielberg', 'monaco'] as const;
export interface Task {
  readonly id: string;
  readonly about: string;
  readonly args: readonly string[];
  /** Ile rdzeni zajmuje i ile zwykle trwa (s): najdłuższe idą pierwsze. */
  readonly cores: number;
  readonly usual: number;
  /** Ile pamięci potrzebuje w szczycie (GB). Bez tego Vitest i kilka przeglądarek naraz zapchałyby laptop. */
  readonly memory: number;
  readonly bench: 'badana' | 'narzedzia' | 'zdjecia' | 'baza';
  /** Karta graficzna: samo, gdy nic innego nie działa. */
  readonly alone?: boolean;
}
/** Zdjęcia zajmują tyle rdzeni, ile zmierzono dla renderera programowego (docs/TESTY-AUTOMATYCZNE.md). */
const PHOTO = { cores: 1, usual: 45, memory: 1.2 };
const picture = (track: string, scenario: string, base: boolean): Task => ({
  ...{ id: `${base ? 'baza/' : ''}${track}/${scenario}`, ...PHOTO, bench: base ? 'baza' : 'zdjecia' },
  about: `${base ? 'wersja odniesienia: ' : ''}pięć ujęć i ruch`,
  args: ['zdjecia', scenario, '--track', track, '--ruch', ...(scenario.endsWith('ulewa') ? ['--klatki', '6'] : [])],
});
/** Zmierzone czasy części testów (s). Najdłuższe ruszają pierwsze, żeby na końcu nie czekać na jedną. */
const TESTS = [40, 90, 100, 70, 125, 125];
/** Pełny zakres: części test-full, dane pogodowe z pozostałych torów i zdjęcia trzech torów. */
export function allTasks(): Task[] {
  const part = (name: string, about: string, cores: number, usual: number, more: Partial<Task> = {}): Task => ({
    ...{
      id: name,
      about,
      args: ['test-full', '--czesc', name],
      cores,
      usual,
      memory: 0.5,
      bench: 'narzedzia',
      ...more,
    },
  });
  return [
    part('typy', 'kontrola typów', 1, 8, { bench: 'badana' }),
    ...Array.from({ length: SHARDS }, (_, i) =>
      part(`testy-${i + 1}`, `testy kodu, część ${i + 1} z ${SHARDS}`, 2, TESTS[i] ?? 90, {
        ...{ bench: 'badana', memory: 0.7, args: ['test-full', '--czesc', 'testy', '--shard', `${i + 1}/${SHARDS}`] },
      }),
    ),
    part('scenariusze', 'wszystkie scenariusze i ich powtórka', 3, 45, { memory: 1 }),
    part('seria', '100 wyścigów z zapisanymi ziarnami', 3, 45, { memory: 1 }),
    part('okno', 'zgodność obrazu z symulacją i menu', 2, 40, { memory: 1.5 }),
    part('bandy', 'bandy narysowane i policzone', 1, 25, { memory: 1 }),
    ...TRACKS.filter((t) => t !== 'monza').map((track) => ({
      ...{
        id: `dane-${track}`,
        about: 'cztery warianty pogody bez obrazu',
        cores: 2,
        usual: 12,
        memory: 0.5,
        bench: 'narzedzia' as const,
      },
      // w Monako na 10 suchych okrążeń twarde opony starczają do mety i postój się nie opłaca, dopiero od 15 okrążeń
      args: ['scenariusz', ...WEATHER, '--track', track, ...(track === 'monaco' ? ['--laps', '15'] : [])],
    })),
    ...TRACKS.flatMap((t) => WEATHER.map((w) => picture(t, w, false))),
    part('karta', 'płynność na karcie graficznej, 5 i próbnie 22 auta', 1, 60, { alone: true }),
  ];
}
export const chosen = (tasks: readonly Task[], wanted: string | undefined): Task[] => {
  if (!wanted) return [...tasks];
  const names = wanted.split(',').map((n) => n.trim());
  for (const n of names)
    if (!tasks.some((t) => t.id.startsWith(n)))
      throw new Wrong(`Nie ma zadania „${n}”. Są: ${tasks.map((t) => t.id).join(', ')}`);
  return tasks.filter((t) => names.some((n) => t.id.startsWith(n)));
};

export interface Done {
  readonly key: string;
  readonly code: number | null;
  readonly seconds: number;
  readonly when: string;
  /** Folder raportu względem folderu zadania i skróty jego obrazów. */
  readonly report: string | null;
  readonly files: Readonly<Record<string, string>>;
  readonly note: string;
}
export type Source = 'wykonane' | 'wznowione' | 'Actions' | 'pamięć' | 'laptop' | 'brak';
export interface Outcome {
  readonly task: Task;
  readonly status: 'PASS' | 'FAIL' | 'ERROR' | 'NIEPEŁNY';
  readonly source: Source;
  readonly seconds: number;
  readonly note: string;
  readonly url?: string;
  readonly dir: string | null;
  readonly data: ReportData | null;
}
const DONE = 'gotowe.json';
/** Zapisany wynik zadania albo null, gdy go nie ma, dotyczy innych warunków albo ktoś zmienił jego pliki. */
export function saved(dir: string, key: string): Done | null {
  const done = readJson<Done>(join(dir, DONE));
  if (!done || done.key !== key || !done.report) return null;
  for (const [file, mark] of Object.entries(done.files)) {
    const path = join(dir, done.report, file);
    if (!existsSync(path) || digest(readFileSync(path)) !== mark) return null;
  }
  return done;
}
export function outcome(task: Task, dir: string, done: Done, source: Source): Outcome {
  const place = done.report ? join(dir, done.report) : null;
  const data = place ? readJson<ReportData>(join(place, 'raport.json')) : null;
  const base = { task, source, seconds: done.seconds, dir: place, data };
  // proces, który padł, zostawia raport „W TOKU”: to awaria, nawet gdy wszystko do tej pory było dobre
  if (!data || data.verdict === 'W TOKU' || done.code === null)
    return {
      ...base,
      status: 'ERROR',
      note: `Proces zakończył się przed końcem (kod ${done.code ?? 'brak'}). ${done.note}`.trim(),
    };
  const bad = data.cases.filter((c) => c.status === 'FAIL' || c.status === 'ERROR');
  const good = data.cases.filter((c) => c.status === 'PASS').length;
  const skipped = data.cases.filter((c) => c.status === 'SKIP');
  const note = bad.length
    ? bad
        .map((c) => c.id)
        .slice(0, 4)
        .join(', ')
    : [`${good} dobrze`, ...skipped.map((c) => `${c.id}: ${c.note}`)].join('; ');
  return { ...base, status: data.verdict, note };
}

const NODE = ['--experimental-strip-types', '--disable-warning=ExperimentalWarning'];
let interrupted = false;
/** Jedno zadanie w osobnym procesie, z własnym folderem. Awaria jednego nie zatrzymuje pozostałych. */
async function perform(task: Task, bench: Bench, tools: string, dir: string, key: string): Promise<Outcome> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const e = await launch(
    process.execPath,
    [...NODE, join(tools, 'tools/dev/auto.ts'), ...task.args, '--out', dir],
    1500,
    {
      INIT_CWD: bench.path,
      PITWALL_KOD: bench.path,
      ...(bench.names === 'demonstracyjne' ? { PUBLICZNA: '1' } : {}),
    },
  );
  writeFileSync(join(dir, 'proces.txt'), e.output.split(bench.path).join('.').split(ROOT).join('.'));
  const report = readdirSync(dir).find((f) => existsSync(join(dir, f, 'raport.json'))) ?? null;
  const pictures = report ? readdirSync(join(dir, report)).filter((f) => f.endsWith('.png')) : [];
  const done: Done = {
    ...{ key, code: e.late ? null : e.code, seconds: +e.seconds.toFixed(1), when: new Date().toISOString(), report },
    files: Object.fromEntries(pictures.map((f) => [f, digest(readFileSync(join(dir, report!, f)))])),
    note: e.late ? 'Przekroczony limit czasu.' : report ? '' : e.output.slice(-300),
  };
  const result = outcome(task, dir, done, 'wykonane');
  // przerwanego i nieudanego technicznie nie wolno wznowić jako gotowego
  if (!interrupted && result.status !== 'ERROR') {
    writeFileSync(join(dir, `${DONE}.nowy`), JSON.stringify(done, null, 1));
    renameSync(join(dir, `${DONE}.nowy`), join(dir, DONE));
  }
  return result;
}

/**
 * Rozdaje zadania, dopóki starcza rdzeni i pamięci (GB). Pamięć liczy się z góry, bo zadanie zajmuje ją dopiero po
 * chwili. Najdłuższe idą pierwsze, a te z karty graficznej same na końcu. Jedno zadanie działa zawsze.
 */
export async function spread<T>(
  tasks: readonly Task[],
  capacity: number,
  run: (t: Task) => Promise<T>,
  memory = Infinity,
): Promise<T[]> {
  const waiting = [...tasks].filter((t) => !t.alone).sort((a, b) => b.usual * b.cores - a.usual * a.cores);
  const results: T[] = [];
  const active = new Set<Promise<void>>();
  let [used, taken] = [0, 0];
  while (waiting.length || active.size) {
    const next = waiting.findIndex(
      (t) => !active.size || (used + Math.min(t.cores, capacity) <= capacity && taken + t.memory <= memory),
    );
    if (next >= 0 && !interrupted) {
      const [t] = waiting.splice(next, 1) as [Task];
      const cores = Math.min(t.cores, capacity);
      used += cores;
      taken += t.memory;
      const p: Promise<void> = run(t).then((r) => {
        results.push(r);
        used -= cores;
        taken -= t.memory;
        active.delete(p);
      });
      active.add(p);
    } else if (active.size) await Promise.race(active);
    else break;
  }
  for (const t of tasks.filter((t) => t.alone)) if (!interrupted) results.push(await run(t));
  return results;
}

export type Overall = 'PASS' | 'FAIL' | 'ERROR' | 'NIEPEŁNY';
/** Wynik części: awaria przed błędem, błąd przed brakiem. Brak czegokolwiek wymaganego to nigdy PASS. */
export function overall(outcomes: readonly Pick<Outcome, 'status'>[], shots: readonly ShotState[]): Overall {
  if (!outcomes.length || outcomes.some((o) => o.status === 'ERROR')) return 'ERROR';
  if (outcomes.some((o) => o.status === 'FAIL') || shots.some((s) => TONE[s] === 'bad')) return 'FAIL';
  if (outcomes.some((o) => o.status === 'NIEPEŁNY') || shots.some((s) => s === 'niepełne' || s === 'zmiana do oceny'))
    return 'NIEPEŁNY';
  return 'PASS';
}

/** Wynik pomiaru z laptopa liczy się tylko wtedy, gdy dotyczy dokładnie tego commita. */
export function laptopResult(data: ReportData | null, sha: string): { cases: readonly Case[]; why: string } {
  if (!data) return { cases: [], why: 'nie da się odczytać raportu' };
  const measured = data.code.git?.commit;
  if (measured !== sha) return { cases: [], why: `raport dotyczy innego commita: ${measured ?? 'nieznany'}` };
  // audyt sam kładzie do kopii swoje narzędzia i scenariusze, a gra na karcie ma pochodzić z czystego commita
  const own = /^\s*\S+\s+"?(tools\/dev|scenariusze)\//;
  if (data.code.git?.changed.some((f) => !own.test(f)))
    return { cases: [], why: 'źródła gry na laptopie miały zmienione pliki' };
  const cases = data.cases.filter((c) => /^(karta|płynność)/.test(c.id));
  if (cases.some((c) => c.status === 'SKIP') || ![/, 5 aut/, /22 auta/].every((r) => cases.some((c) => r.test(c.id))))
    return { cases: [], why: 'w raporcie nie ma pomiaru karty z 5 i 22 autami' };
  return { cases, why: '' };
}

// ---- przebieg ----
async function main(): Promise<number> {
  const { flags, values } = parse(process.argv.slice(2));
  if (flags.has('pomoc')) return (console.log(HELP), 0);
  const began = performance.now();
  const stages: Record<string, number> = {};
  const stage = async <T>(name: string, work: () => Promise<T> | T): Promise<T> => {
    const from = performance.now();
    try {
      return await work();
    } finally {
      stages[name] = +((stages[name] ?? 0) + (performance.now() - from) / 1000).toFixed(1);
    }
  };
  const lines: string[] = [];
  const say = (t: string): void => {
    console.log(t);
    lines.push(`${((performance.now() - began) / 1000).toFixed(1)} s  ${t}`);
  };
  const sha = commit(values.get('sha') ?? mustGit(['rev-parse', 'HEAD']), 'Badany commit');
  const baseSha = values.has('baza') ? commit(values.get('baza')!, 'Wersja odniesienia') : null;
  const fresh = flags.has('od-zera');
  const under = (path: string): string =>
    isAbsolute(path) ? path : resolve(process.env.INIT_CWD ?? process.cwd(), path);
  const repo =
    /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(git(['remote', 'get-url', 'origin']).text)?.[1] ?? null;
  process.on('SIGINT', () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    stopAll();
    say('Przerywam. Gotowe zadania zostają, to samo polecenie dokończy resztę.');
  });
  process.on('SIGTERM', () => process.emit('SIGINT'));

  // 1. przygotowanie: kopie, pakiety, środowisko, wzorce, jedno budowanie każdej wersji
  const cameras = loadCameras();
  const ready = await stage('przygotowanie', async () => {
    const tested = copyOf(sha);
    say(`Badany commit ${sha}, źródła zgodne z commitem. Pakiety: ${await packages(tested)}.`);
    const same = recipe(ROOT) === recipe(tested.path);
    const tools = same ? tested : copyOf(sha, { own: true });
    if (!same) {
      say('Narzędzia testowe pochodzą z tego folderu, bo w badanym commicie są inne.');
      await packages(tools);
    }
    const build = async (b: Bench): Promise<void> => {
      const args = [...NODE, join(b.path, 'tools/dev/auto.ts'), 'zbuduj', '--out', join(HOME, 'budowanie')];
      const e = await launch(process.execPath, args, 300, b.names === 'demonstracyjne' ? { PUBLICZNA: '1' } : {});
      if (e.code !== 0) throw new Error(`Gra ${b.sha.slice(0, 12)} się nie zbudowała: ${e.output.slice(-600)}`);
    };
    await build(tools);
    // zbudowana gra zależy tylko od źródeł, więc kopia z narzędziami i bez nich mają ten sam plik
    if (!same) cpSync(join(tools.path, 'dist-plik'), join(tested.path, 'dist-plik'), { recursive: true });
    const probe = await GameWindow.probe(join(tools.path, 'dist-plik/index.html'));
    const keys = TRACKS.flatMap((t) => WEATHER.flatMap((w) => cameras.map((c) => `${w}-${t}-${c.id}`)));
    const dir = folder(probe);
    const index = readIndex(dir);
    const names: Names[] = ['demonstracyjne', ...(existsSync(join(ROOT, 'prywatne')) ? (['prywatne'] as const) : [])];
    const found = stock(keys, index, {
      browser: probe.browser,
      names,
      exists: (k) => existsSync(join(dir, `${k}.png`)),
    });
    say(
      `Wzorce obrazu (${probe.kind}): gotowe ${found.ready.length}, brakujące ${found.missing.length}, niezgodne ${found.unfit.length} z ${keys.length}.`,
    );
    for (const why of new Set(found.unfit.map((u) => u.why))) say(`  Niezgodne: ${why}.`);
    let photos = tools;
    if (found.ready.length && found.names === 'prywatne') {
      photos = copyOf(sha, { own: !same, names: 'prywatne' });
      await packages(photos);
      await build(photos);
    }
    let base: Bench | null = null;
    if (baseSha) {
      base = copyOf(baseSha, { own: true });
      say(`Wersja odniesienia ${baseSha}. Pakiety: ${await packages(base)}.`);
      await build(base);
    }
    return { tested, tools, photos, base, probe, found, dir, index, same };
  });
  const { probe, found } = ready;
  const conditions = [recipe(ROOT), process.version, process.platform, probe.browser, probe.kind, probe.name].join('|');
  const key = digest(`${sha}|${conditions}`);
  const out = join(ROOT, 'raporty', `audyt-${sha.slice(0, 8)}-${key.slice(0, 6)}`);
  mkdirSync(out, { recursive: true });
  const memory = values.has('pamiec') ? under(values.get('pamiec')!) : join(HOME, 'odniesienie');
  const baseKey = digest(`${baseSha}|${conditions}`);
  if (fresh) rmSync(join(out, 'zadania'), { recursive: true, force: true });

  // które zdjęcia mają gotowe wzorce, a które trzeba porównać z wersją odniesienia
  const has = (t: string, w: string): boolean => cameras.every((c) => found.ready.includes(`${w}-${t}-${c.id}`));
  // z kartą graficzną okno gry zajmuje mniej pamięci niż przy rysowaniu na procesorze
  const light = (t: Task): Task => (probe.kind === 'sprzętowy' && t.bench === 'zdjecia' ? { ...t, memory: 0.7 } : t);
  const tasks = chosen(allTasks(), values.get('zadania')).map(light);
  const shooting = tasks.filter((t) => t.bench === 'zdjecia');
  const compared = ready.base ? shooting.filter((t) => !has(...(t.id.split('/') as [string, string]))) : [];
  const all = [...tasks, ...compared.map((t) => picture(...(t.id.split('/') as [string, string]), true))];
  // z prywatnymi nazwami robi się tylko te zdjęcia, które mają taki wzorzec
  const benchOf = (t: Task): Bench =>
    t.bench === 'baza'
      ? ready.base!
      : t.bench === 'badana'
        ? ready.tested
        : t.bench === 'zdjecia' && has(...(t.id.split('/') as [string, string]))
          ? ready.photos
          : ready.tools;
  const keyOf = (t: Task): string =>
    digest([t.bench === 'baza' ? baseKey : key, benchOf(t).names, ...t.args].join('|'));
  const dirOf = (t: Task): string =>
    t.bench === 'baza'
      ? join(memory, `${baseSha!.slice(0, 12)}-${baseKey.slice(0, 6)}`, t.id.replace('baza/', '').replace('/', '-'))
      : join(out, 'zadania', t.id.replace('/', '-'));

  // 2. to, co już jest: wznowienie, zdjęcia odniesienia i GitHub Actions
  const results = new Map<string, Outcome>();
  for (const t of all) {
    const done = fresh && t.bench !== 'baza' ? null : saved(dirOf(t), keyOf(t));
    if (done) results.set(t.id, outcome(t, dirOf(t), done, t.bench === 'baza' ? 'pamięć' : 'wznowione'));
  }
  if (results.size) say(`Gotowe z poprzedniego przebiegu: ${results.size}.`);
  const proofs = new Map<string, Proof>();
  let ci = { url: '', notes: [] as string[] };
  const twins = TWINS.filter(({ task }) => tasks.some((t) => t.id === task) && !results.has(task));
  const consult = (): void => {
    const workflow = git(['show', `${sha}:${WORKFLOW}`]);
    const differs = sameWork(workflow.ok ? workflow.text : null, { node: process.version, platform: process.platform });
    if (differs) return void (ci = { url: '', notes: [`Wyniki Actions nie są użyte: ${differs}.`] });
    const a = askActions(repo!, sha);
    ci = {
      url: a.run?.html_url ?? '',
      notes: [...a.refused, ...(a.trouble ? [`GitHub nie odpowiedział: ${a.trouble}`] : [])],
    };
    for (const twin of twins) proofs.set(twin.task, proofFor(twin, a.run, a.jobs, sha));
  };
  const useProofs = (): void => {
    for (const [id, p] of proofs)
      if (p.state === 'dobry' && !results.has(id)) {
        const task = tasks.find((t) => t.id === id)!;
        results.set(id, {
          task,
          status: 'PASS',
          source: 'Actions',
          seconds: p.seconds,
          note: p.why,
          url: p.url,
          dir: null,
          data: null,
        });
      }
  };
  if (!fresh && !flags.has('bez-ci') && repo && twins.length)
    await stage('zapytania do Actions', () => {
      consult();
      useProofs();
      const used = [...results.values()].filter((o) => o.source === 'Actions').length;
      say(`GitHub Actions: użyte zadania ${used} z ${TWINS.length}${ci.url ? `, ${ci.url}` : ''}.`);
      for (const n of ci.notes) say(`  ${n}`);
      for (const [id, p] of proofs) if (p.state !== 'dobry') say(`  ${id}: ${p.why}`);
    });

  // 3. zadania naraz; te, które właśnie liczy Actions, czekają na koniec
  const capacity = Math.max(1, Number(values.get('rownolegle') ?? availableParallelism()));
  const usage: { id: string; from: number; to: number }[] = [];
  const work = async (t: Task): Promise<void> => {
    const from = (performance.now() - began) / 1000;
    const o = await perform(
      t,
      benchOf(t),
      t.bench === 'badana' ? ready.tools.path : benchOf(t).path,
      dirOf(t),
      keyOf(t),
    );
    usage.push({ id: t.id, from: +from.toFixed(1), to: +((performance.now() - began) / 1000).toFixed(1) });
    results.set(t.id, o);
    say(
      `${{ PASS: 'OK    ', FAIL: 'BŁĄD  ', ERROR: 'AWARIA', NIEPEŁNY: 'BRAK  ' }[o.status]} ${t.id} (${o.seconds.toFixed(1)} s) ${o.note.slice(0, 200)}`,
    );
  };
  // gigabajt zostaje dla systemu i programów, które już działają
  const room = Number(values.get('pamiec-gb') ?? Math.max(1, freemem() / 1024 ** 3 - 1).toFixed(1));
  const left = (): Task[] => all.filter((t) => !results.has(t.id));
  await stage('zadania', async () => {
    const now = left().filter((t) => proofs.get(t.id)?.state !== 'trwa' && !t.alone);
    if (now.length) say(`Do wykonania: ${now.length} zadań na ${capacity} rdzeniach i ${room} GB pamięci.`);
    await spread(now, capacity, work, room);
  });
  if (left().some((t) => proofs.get(t.id)?.state === 'trwa') && !interrupted) {
    const until = Date.now() + 1000 * Number(values.get('czekaj-ci') ?? 300);
    await stage('oczekiwanie na Actions', async () => {
      say('Czekam na zadania, które właśnie kończy GitHub Actions.');
      while (Date.now() < until && !interrupted && left().some((t) => proofs.get(t.id)?.state === 'trwa')) {
        await new Promise((r) => setTimeout(r, 15_000));
        consult();
        useProofs();
      }
    });
  }
  // czego Actions nie potwierdziło, liczymy sami; karta graficzna zawsze sama
  if (left().length && !interrupted) await stage('zadania', () => spread(left(), capacity, work, room));

  const laptop = values.has('laptop') ? laptopResult(readJson<ReportData>(under(values.get('laptop')!)), sha) : null;
  const card = tasks.find((t) => t.id === 'karta');
  if (card && laptop) {
    if (laptop.cases.length)
      results.set('karta', {
        ...{
          task: card,
          source: 'laptop',
          seconds: laptop.cases.reduce((s, c) => s + c.seconds, 0),
          dir: null,
          data: null,
        },
        ...{ status: laptop.cases.some((c) => c.status !== 'PASS') ? 'FAIL' : 'PASS' },
        note: laptop.cases.map((c) => `${c.id}: ${c.note}`).join('; '),
      });
    else say(`Raport z laptopa odrzucony: ${laptop.why}.`);
  }

  // 4. porównanie obrazów
  if (values.has('ocena')) writeFileSync(join(out, 'ocena.json'), readFileSync(under(values.get('ocena')!)));
  const verdicts = readJson<Verdicts>(join(out, 'ocena.json')) ?? {};
  const tiles: Tile[] = [];
  const strips: Strip[] = [];
  const states: ShotState[] = [];
  await stage('porównanie obrazów', async () => {
    const pictures = join(out, 'obrazy');
    rmSync(pictures, { recursive: true, force: true });
    mkdirSync(pictures, { recursive: true });
    const jobs = shooting.map((t): Job => ({
      ...{ id: t.id, out, references: ready.dir, ready: found.ready, verdicts },
      ...{ now: results.get(t.id)?.dir ?? null, before: results.get(`baza/${t.id}`)?.dir ?? null },
    }));
    for (const r of await compareAll(jobs, Math.min(capacity, availableParallelism()))) {
      tiles.push(...r.tiles);
      strips.push(...r.strips);
      states.push(...r.states);
    }
  });
  const images = shooting.length
    ? await stage('arkusz', () => sheets(out, `Audyt ${sha.slice(0, 12)}`, tiles, strips))
    : [];

  // 5. raport
  if (left().length)
    for (const t of left())
      results.set(t.id, {
        task: t,
        status: 'NIEPEŁNY',
        source: 'brak',
        seconds: 0,
        note: 'nie wykonano, audyt przerwany',
        dir: null,
        data: null,
      });
  const outcomes = all.map((t) => results.get(t.id)!);
  // wybrane zadania to nigdy nie jest cały audyt, więc nawet same dobre wyniki dają NIEPEŁNY
  const whole = (v: Overall): Overall => (v === 'PASS' && values.has('zadania') ? 'NIEPEŁNY' : v);
  const online = outcomes.filter((o) => o.task.id !== 'karta');
  const cloud = online.length ? whole(overall(online, states)) : 'NIEPEŁNY';
  const full = whole(overall(outcomes, states));
  const pending = tiles.filter((t) => t.state === 'zmiana do oceny');
  if (pending.length && !existsSync(join(out, 'ocena.json')))
    writeFileSync(
      join(out, 'ocena-do-wypelnienia.json'),
      JSON.stringify(Object.fromEntries(inOrder(pending).map((t) => [t.key, { wynik: null, opis: '' }])), null, 1),
    );
  const pull = values.has('pr') ? askPull(values.get('pr')!) : null;
  const total = +((performance.now() - began) / 1000).toFixed(1);
  // wznowienie pisze nowy raport, więc czasy poprzednich przebiegów zostają tu
  const count = (from: Source): number => outcomes.filter((o) => o.source === from).length;
  const runs = [
    ...(fresh ? [] : (readJson<Run[]>(join(out, 'przebiegi.json')) ?? [])),
    ...[{ kiedy: new Date().toISOString(), sekundy: total, wynik: full, etapy: { ...stages } }].map((r) => ({
      ...{ ...r, wykonane: count('wykonane'), actions: count('Actions'), wznowione: count('wznowione') },
      pominiete: count('brak'),
    })),
  ];
  writeFileSync(join(out, 'przebiegi.json'), JSON.stringify(runs, null, 1));
  const command = (extra: string): string =>
    `npm run audit -- --sha ${sha}${baseSha ? ` --baza ${baseSha}` : ''}${extra}`;
  const data = {
    ...{
      format: 1,
      zestaw: 'audyt',
      wynik: full,
      czescChmurowa: cloud,
      kiedy: new Date().toISOString(),
      sekundy: total,
    },
    ...{ badany: sha, odniesienie: baseSha, pr: values.get('pr') ?? null, zmiany: values.get('zmiany') ?? null },
    pullRequest: pull && {
      numer: pull.number,
      commitPr: pull.head.sha,
      scalenie: pull.merge_commit_sha,
      scalony: pull.merged,
    },
    narzedzia: { zgodneZBadanym: ready.same, odcisk: recipe(ROOT).slice(0, 12) },
    srodowisko: { ...machine(), przegladarka: probe.browser, renderer: probe.kind },
    wzorce: { gotowe: found.ready.length, brakujace: found.missing.length, niezgodne: found.unfit },
    actions: ci,
    etapy: stages,
    przebiegi: runs,
    rozklad: usage,
    zadania: outcomes.map((o) => ({
      ...{ id: o.task.id, opis: o.task.about, wynik: o.status, zrodlo: o.source, sekundy: +o.seconds.toFixed(1) },
      ...{ uwagi: o.note, link: o.url ?? null, raport: o.dir ? relative(out, o.dir).replace(/\\/g, '/') : null },
      powtorz: command(` --zadania ${o.task.id.replace('baza/', '')} --od-zera`),
    })),
    obrazy: inOrder(tiles),
    ruch: strips,
  };
  const clean = (t: string): string =>
    t
      .split(ROOT)
      .join('.')
      .replace(/([A-Za-z]:[\\/]+Users[\\/]+|\/home\/|\/Users\/)[^\\/"\s]+/g, '$1…');
  writeFileSync(join(out, 'audyt.json'), clean(JSON.stringify(data, null, 1)));
  writeFileSync(join(out, 'audyt.md'), clean(markdown(data, images, command)));
  writeFileSync(join(out, 'przebieg.txt'), clean(lines.join('\n')));
  say(`\nWYNIK: ${full}, część chmurowa: ${cloud} | ${total.toFixed(1).replace('.', ',')} s`);
  if (pending.length) say(`Zdjęcia do oceny: ${pending.length}. Zacznij od arkusz-najwieksze.png.`);
  say(`Raport: ${join(relative(process.cwd(), out) || '.', 'audyt.md')}`);
  return { PASS: 0, FAIL: 1, ERROR: 2, NIEPEŁNY: 3 }[full];
}

type Run = {
  readonly kiedy: string;
  readonly sekundy: number;
  readonly wynik: string;
  readonly etapy: Readonly<Record<string, number>>;
  readonly wykonane: number;
  readonly actions: number;
  readonly wznowione: number;
  readonly pominiete: number;
};
type Data = {
  readonly wynik: string;
  readonly czescChmurowa: string;
  readonly sekundy: number;
  readonly badany: string;
  readonly odniesienie: string | null;
  readonly pr: string | null;
  readonly zmiany: string | null;
  readonly pullRequest: { numer: number; commitPr: string; scalenie: string | null; scalony: boolean } | null;
  readonly narzedzia: { zgodneZBadanym: boolean; odcisk: string };
  readonly srodowisko: Record<string, unknown>;
  readonly wzorce: { gotowe: number; brakujace: number; niezgodne: Stock['unfit'] };
  readonly actions: { url: string; notes: readonly string[] };
  readonly etapy: Readonly<Record<string, number>>;
  readonly przebiegi: readonly Run[];
  readonly zadania: ReadonlyArray<{
    id: string;
    opis: string;
    wynik: string;
    zrodlo: string;
    sekundy: number;
    uwagi: string;
    link: string | null;
    raport: string | null;
    powtorz: string;
  }>;
  readonly obrazy: readonly Tile[];
  readonly ruch: readonly Strip[];
};
const secs = (s: number): string => `${s.toFixed(1).replace('.', ',')} s`;
const cell = (t: string): string =>
  t
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ')
    .slice(0, 300);
export function markdown(d: Data, images: readonly string[], command: (extra: string) => string): string {
  const by = (s: string): number => d.zadania.filter((t) => t.zrodlo === s).length;
  const states = new Map<string, number>();
  for (const t of d.obrazy) states.set(t.state, (states.get(t.state) ?? 0) + 1);
  const bad = d.zadania.filter((t) => t.wynik === 'FAIL' || t.wynik === 'ERROR');
  const lacking = d.zadania.filter((t) => t.wynik === 'NIEPEŁNY');
  const wrong = d.obrazy.filter((t) => t.tone === 'bad' || t.tone === 'none');
  const longest = Object.entries(d.etapy).sort((a, b) => b[1] - a[1])[0];
  const slow = [...d.zadania].filter((t) => t.zrodlo === 'wykonane').sort((a, b) => b.sekundy - a.sekundy)[0];
  const look = d.obrazy.filter((t) => t.tone !== 'good');
  return [
    `# Audyt: ${d.wynik}`,
    '',
    `Część chmurowa: **${d.czescChmurowa}**. Czas całości ${secs(d.sekundy)}.`,
    '',
    `- Badany commit: \`${d.badany}\``,
    `- Odniesienie: ${d.odniesienie ? `\`${d.odniesienie}\`` : 'nie podano, więc bez wzorca nie ma z czym porównać obrazu'}`,
    ...(d.pr ? [`- Pull request: ${d.pr}`] : []),
    ...(d.pullRequest
      ? [
          `- Commit z pull requesta \`${d.pullRequest.commitPr}\`, commit scalenia \`${d.pullRequest.scalenie ?? 'brak'}\`${[d.pullRequest.commitPr, d.pullRequest.scalenie].includes(d.badany) ? '' : ', badany commit jest jeszcze inny'}`,
        ]
      : []),
    ...(d.zmiany ? [`- Zamierzone zmiany: ${d.zmiany}`] : []),
    `- Narzędzia testowe: ${d.narzedzia.zgodneZBadanym ? 'z badanego commita' : 'z folderu, w którym uruchomiono audyt, bo w badanym commicie są inne'}, odcisk \`${d.narzedzia.odcisk}\``,
    `- Zadania: wykonane ${by('wykonane')}, z GitHub Actions ${by('Actions')}, wznowione ${by('wznowione')}, zdjęcia odniesienia z pamięci ${by('pamięć')}, niewykonane ${by('brak')}`,
    '',
    '## Błędy i braki',
    '',
    ...(bad.length || lacking.length || wrong.length ? [] : ['Brak.']),
    ...wrong.map((t) => `- **${t.key}**: ${t.state}. ${cell(t.why)}`),
    ...[...bad, ...lacking].flatMap((t) => [
      `- **${t.id}**: ${t.wynik}. ${cell(t.uwagi)}`,
      `  Powtórzenie: \`${t.powtorz}\``,
    ]),
    '',
    '## Obraz',
    '',
    `Wzorce: gotowe ${d.wzorce.gotowe}, brakujące ${d.wzorce.brakujace}, niezgodne ${d.wzorce.niezgodne.length}. Zdjęcia: ${[...states].map(([s, n]) => `${s} ${n}`).join(', ') || 'nie robiono'}.`,
    '',
    'Porównanie z odniesieniem (A/B) pokazuje różnicę dwóch wersji. Nie zastępuje zatwierdzonego wzorca.',
    '',
    ...(images.length ? [`Arkusz: \`arkusz.html\`, obrazy: ${images.map((i) => `\`${i}\``).join(', ')}.`, ''] : []),
    ...(look.length
      ? [
          '| Ujęcie | Stan | Porównane z | Zmienione punkty | Małe pole | SSIM | Przyczyna |',
          '| --- | --- | --- | --- | --- | --- | --- |',
          ...look.map(
            (t) =>
              `| ${t.key} | ${t.state} | ${t.before} | ${t.percent ?? '–'}% | ${t.small ?? '–'}% | ${t.ssim ?? '–'} | ${cell(t.why)} |`,
          ),
          '',
        ]
      : []),
    '## Czas',
    '',
    '| Etap | Czas |',
    '| --- | --- |',
    ...Object.entries(d.etapy).map(([n, s]) => `| ${n} | ${secs(s)} |`),
    '',
    `Najdłuższy etap: ${longest ? `${longest[0]}, ${secs(longest[1])}` : 'brak'}.${slow ? ` Najdłuższe zadanie: ${slow.id}, ${secs(slow.sekundy)}.` : ''} Obejrzenie arkusza i ocena to osobny czas, którego narzędzie nie mierzy.`,
    '',
    ...(d.przebiegi.length > 1
      ? [
          '| Przebieg | Wynik | Czas | Wykonane | Actions | Wznowione |',
          '| --- | --- | --- | --- | --- | --- |',
          ...d.przebiegi.map(
            (r) => `| ${r.kiedy} | ${r.wynik} | ${secs(r.sekundy)} | ${r.wykonane} | ${r.actions} | ${r.wznowione} |`,
          ),
          '',
        ]
      : []),
    '## Zadania',
    '',
    '| Zadanie | Zakres | Wynik | Skąd wynik | Czas | Uwagi |',
    '| --- | --- | --- | --- | --- | --- |',
    ...d.zadania.map(
      (t) =>
        `| ${t.id} | ${t.opis} | ${t.wynik} | ${t.link ? `[${t.zrodlo}](${t.link})` : t.zrodlo} | ${secs(t.sekundy)} | ${cell(t.uwagi)} |`,
    ),
    '',
    ...d.actions.notes.map((n) => `- Actions: ${cell(n)}`),
    '',
    '## Środowisko i powtórzenie',
    '',
    `- ${Object.entries(d.srodowisko)
      .map(([k, v]) => `${k}: ${String(v)}`)
      .join(', ')}`,
    '',
    '```',
    command(''),
    '```',
    '',
  ].join('\n');
}

if (process.argv[1] && /audit\.ts$/.test(process.argv[1]))
  main().then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e instanceof Wrong ? e.message : e);
      process.exit(2);
    },
  );
