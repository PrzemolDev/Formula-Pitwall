/**
 * Automatyczne testy gry z wiersza poleceń. Opis i przykłady: docs/TESTY-AUTOMATYCZNE.md albo npm run auto -- pomoc
 *
 * Kody wyjścia: 0 wszystko dobrze, 1 błąd w grze albo niespełnione oczekiwanie, 2 awaria próby, 3 zestaw niepełny.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { isAbsolute, join, resolve } from 'node:path';
import { isMainThread } from 'node:worker_threads';
import { DEFAULT_SETUP, PLAYER_ID } from '../../src/sim/setup.ts';
import { Race } from '../../src/sim/race.ts';
import { stateHash, type Recording } from '../../src/sim/replay.ts';
import { findBrowser, stopAll } from './browser.ts';
import { bugReport } from './bug.ts';
import { againstReferences, approve, type Photo } from './compare.ts';
import { codeId, GAME_HTML, machine, PACKAGED, poolSize, prints, REPORTS, ROOT, SCENARIOS, sizeOf } from './env.ts';
import { GameWindow, loadCameras } from './picture.ts';
import { badPicture } from './png.ts';
import { runAll, serveRaces, type Task } from './pool.ts';
import { runRace, type RaceResult } from './race.ts';
import { EXIT, prune, Report, type ReportData } from './report.ts';
import {
  loadScenarios,
  missingIn,
  readScenario,
  scenarioNames,
  type Expectations,
  type Expected,
  type Scenario,
} from './scenario.ts';
import * as suites from './suites.ts';
import { zipFolders } from './zip.ts';
import * as visual from './visual.ts';

// ---- argumenty ----
const FLAGS = new Set([
  'obraz',
  'okno',
  'zmienione',
  'wszystko',
  'zip',
  'bez-pytan',
  'pomoc',
  'ruch',
  'kazda-klatka',
  'stawki',
  'bez-karty',
]);
const VALUES = new Set([
  ...[
    'track',
    'laps',
    'seed',
    'tempo',
    'camera',
    'out',
    'ile',
    'od',
    'watki',
    'limit',
    'predkosc',
    'rozmiar',
    'minuty',
  ],
  ...['expect', 'size', 'jakosc', 'krok', 'zapisz', 'wzorzec', 'czesc', 'shard', 'klatki'],
  ...Object.keys(DEFAULT_SETUP),
  ...['timeOfDay', 'weather', 'scenario'],
]);
interface Args {
  readonly words: string[];
  readonly flags: Set<string>;
  readonly values: Map<string, string>;
  readonly expect: string[];
}
class Wrong extends Error {}
function parse(argv: readonly string[]): Args {
  const args: Args = { words: [], flags: new Set(), values: new Map(), expect: [] };
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]!;
    if (!word.startsWith('--')) {
      args.words.push(word);
      continue;
    }
    const [name, inline] = word.slice(2).split(/=(.*)/s) as [string, string | undefined];
    // --expect events.pass.min=999 ma własny znak równości
    if (FLAGS.has(name)) args.flags.add(name);
    else if (VALUES.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined || value.startsWith('--')) throw new Wrong(`Opcja --${name} potrzebuje wartości.`);
      if (name === 'expect') args.expect.push(value);
      else args.values.set(name, value);
    } else throw new Wrong(`Nieznana opcja --${name}. Lista: npm run auto -- pomoc`);
  }
  return args;
}
const whole = (args: Args, name: string, usual: number, from = 0): number => {
  const text = args.values.get(name);
  if (text === undefined) return usual;
  const n = Number(text);
  if (!Number.isInteger(n) || n < from) throw new Wrong(`--${name} to liczba całkowita od ${from}.`);
  return n;
};
/** Zmiana oczekiwania na czas jednego uruchomienia, na przykład --expect events.pass.min=999 */
const expectations = (args: Args): Expectations | undefined => {
  if (!args.expect.length) return undefined;
  const all: Record<string, Record<string, number>> = {};
  for (const e of args.expect) {
    const m = /^(.+)\.(min|max|eq)=(-?[\d.]+)$/.exec(e);
    if (!m) throw new Wrong('Oczekiwanie wygląda tak: --expect events.pass.min=3');
    (all[m[1]!] ??= {})[m[2]!] = Number(m[3]);
  }
  return all as Record<string, Expected>;
};

const entry = new URL(import.meta.url);
const self = PACKAGED ? 'Testuj-Gre.cmd' : 'npm run auto --';
let interrupted = false;

const byId = (ids: readonly string[]): Scenario[] => {
  const names = scenarioNames(SCENARIOS);
  for (const id of ids) if (!names.includes(id)) throw new Wrong(`Nie ma scenariusza „${id}”. Są: ${names.join(', ')}`);
  const all = loadScenarios(SCENARIOS, ids);
  return ids.map((id) => all.find((x) => x.id === id)!);
};
const inSet = (name: string): Scenario[] => loadScenarios(SCENARIOS).filter((s) => s.sets.includes(name));

/** Scenariusz złożony z opcji wiersza poleceń: start bez menu. */
function fromOptions(args: Args): Scenario {
  const setup: Record<string, string> = {};
  for (const key of [...Object.keys(DEFAULT_SETUP), 'timeOfDay', 'weather', 'scenario'])
    if (key !== 'track' && key !== 'laps' && args.values.has(key)) setup[key] = args.values.get(key)!;
  return readScenario(
    {
      ...{ id: 'z-wiersza-polecen', track: args.values.get('track') ?? 'monza', laps: whole(args, 'laps', 3, 1) },
      ...{ seed: whole(args, 'seed', 1), setup, tempo: args.values.get('tempo') ?? 'normal' },
    },
    'z wiersza poleceń',
  );
}
const optionsOf = (s: Scenario, seed: number): string =>
  [
    ...[`--track ${s.track}`, `--laps ${s.laps}`, `--seed ${seed}`],
    ...(s.tempo === 'normal' ? [] : [`--tempo ${s.tempo}`]),
    ...Object.entries(s.setup).map(([k, v]) => `--${k} ${v}`),
  ].join(' ');
const againOf = (s: Scenario, seed: number, args?: Args): string => {
  const extra = args?.expect.map((e) => ` --expect ${e}`).join('') ?? '';
  return s.id === 'z-wiersza-polecen'
    ? `${self} wyscig ${optionsOf(s, seed)}${extra}`
    : `${self} scenariusz ${s.id} --seed ${seed}${extra}`;
};

/** Wyścigi bez obrazu, kilka naraz, każdy od razu w raporcie. */
async function races(report: Report, tasks: readonly Task[], args: Args, keep = false): Promise<RaceResult[]> {
  const size = poolSize(args.values.has('watki') ? whole(args, 'watki', 1, 1) : undefined);
  const from = performance.now();
  const results = await runAll(tasks, {
    ...{ entry, size, limit: whole(args, 'limit', 60, 1) },
    done: (r) => {
      const task = tasks.find((t) => t.scenario.id === r.scenario && t.seed === r.seed)!;
      // funkcja, której gra jeszcze nie ma, psuje wynik tylko tam, gdzie ktoś o nią pyta wprost
      report.addRace(r, againOf(task.scenario, r.seed, args), { keep, required: r.status !== 'SKIP' || keep });
    },
    stop: () => interrupted,
  });
  const done = results.filter((r) => r.steps);
  if (done.length > 1) {
    const wall = (performance.now() - from) / 1000;
    const race = done.reduce((sum, r) => sum + r.raceTime, 0);
    const text = `Wyścigi bez obrazu: ${done.length} w ${wall.toFixed(1).replace('.', ',')} s na ${size} wątkach, ${((done.length * 60) / wall).toFixed(0)} na minutę, razem ${Math.round(race / wall)}× szybciej niż na żywo.`;
    report.notes.push(text);
    report.log(text);
  }
  return results;
}
/** W paczce na laptop: czy ten sam wyścig daje na tym komputerze ten sam stan co w chmurze, co do bitu. */
function sameAsCloud(report: Report, results: readonly RaceResult[]): void {
  if (!PACKAGED) return;
  type Mark = Pick<RaceResult, 'scenario' | 'version' | 'seed' | 'steps' | 'hash'>;
  const cloud = JSON.parse(readFileSync(join(ROOT, 'wzorzec.json'), 'utf8')) as { system: string; marks: Mark[] };
  const pairs = results.flatMap((r) => {
    const m = cloud.marks.find((x) => x.scenario === r.scenario && x.version === r.version && x.seed === r.seed);
    return m && r.steps ? [{ r, m }] : [];
  });
  const wrong = pairs.filter(({ r, m }) => r.hash !== m.hash || r.steps !== m.steps);
  report.add({
    ...{ id: 'te same wyniki co w chmurze', kind: 'zgodność', required: true, seconds: 0, again: `${self} test-quick` },
    ...{
      status: wrong.length ? 'FAIL' : pairs.length ? 'PASS' : 'SKIP',
      note: `${pairs.length - wrong.length} z ${pairs.length} wyścigów, wzorzec: ${cloud.system}`,
    },
    problems: wrong.map(({ r, m }) => ({
      rule: `ten sam stan: ${r.scenario} #${r.seed}`,
      step: r.steps,
      time: r.raceTime,
      driverId: null,
      expected: `${m.hash} w kroku ${m.steps}`,
      actual: r.hash,
    })),
  });
}
/** Ten sam wyścig drugi raz w innym wątku musi dać ten sam stan w każdym punkcie kontrolnym. */
async function repeatable(
  report: Report,
  first: readonly RaceResult[],
  list: readonly Scenario[],
  args: Args,
): Promise<void> {
  const tasks = list.filter((s) => !missingIn(s.setup).length).map((scenario) => ({ scenario, seed: scenario.seed }));
  const second = await runAll(tasks, {
    entry,
    size: poolSize(),
    limit: whole(args, 'limit', 60, 1),
    stop: () => interrupted,
  });
  for (const b of second) {
    const a = first.find((r) => r.scenario === b.scenario && r.seed === b.seed);
    if (!a?.steps || !b.steps) continue;
    const at = b.marks.find(([step, hash]) => a.marks.find(([s]) => s === step)?.[1] !== hash)?.[0];
    const same = a.hash === b.hash && a.steps === b.steps && at === undefined;
    report.add({
      ...{ id: `powtórka ${b.scenario} #${b.seed}`, kind: 'zgodność', status: same ? 'PASS' : 'FAIL', required: true },
      ...{ seconds: b.wallMs / 1000, note: same ? `stan końcowy ${b.hash}` : '', again: `${self} test-standard` },
      problems: same
        ? []
        : [
            {
              rule: 'powtórka daje ten sam wyścig',
              step: at ?? b.steps,
              time: 0,
              driverId: null,
              expected: a.hash,
              actual: b.hash,
            },
          ],
    });
  }
}

// ---- doctor ----
async function doctor(report: Report): Promise<void> {
  const check = (id: string, ok: boolean, note: string, required = true): void =>
    void report.add({
      id,
      kind: 'typy',
      status: ok ? 'PASS' : required ? 'ERROR' : 'SKIP',
      required,
      seconds: 0,
      note,
      problems: [],
      again: `${self} doctor`,
    });
  const m = machine();
  const code = codeId();
  check('Node.js', Number(process.versions.node.split('.')[0]) >= 22, `${process.version}, potrzebna 22.12 lub nowsza`);
  check(
    'pamięć',
    m.freeGB > 2,
    `${m.freeGB} GB wolne z ${m.memoryGB} GB, wątki ${m.threads}, wyścigów naraz ${poolSize()}`,
  );
  const disk = await statfs(ROOT);
  const free = (disk.bavail * disk.bsize) / 1024 ** 3;
  check('dysk', free > 1, `${free.toFixed(1)} GB wolne`);
  check('zapis raportów', existsSync(report.dir), report.id);
  const child = spawnSync(process.execPath, ['-e', 'process.exit(7)']);
  check('uruchamianie procesów', child.status === 7, 'próbny proces zwrócił właściwy kod');
  check(
    'wersja gry',
    true,
    `${code.version}, model ${code.model}, odcisk ${code.build}, ${code.git ? `Git ${code.git.commit.slice(0, 12)}` : 'bez repozytorium Git'}`,
  );
  check('scenariusze', true, `${loadScenarios(SCENARIOS).length} scenariuszy, ${loadCameras().length} ujęć`);
  if (PACKAGED) check('źródła i kompilator', false, 'to paczka bez źródeł: testy kodu wykonuje się w chmurze', false);
  else {
    check(
      'zależności',
      suites.sourcesPresent(),
      suites.sourcesPresent() ? 'node_modules na miejscu' : 'uruchom npm ci',
    );
    if (suites.sourcesPresent()) await suites.types(report);
    if (suites.sourcesPresent()) await suites.build(report);
    check(
      'próby w przeglądarce (playwright)',
      suites.hasPlaywright(),
      suites.hasPlaywright() ? 'dostępne' : 'niedostępne',
      false,
    );
  }
  const r = runRace(byId(['krotki-wyscig'])[0]!, 1);
  report.addRace(r, `${self} scenariusz krotki-wyscig`);
  check('gra w jednym pliku', sizeOf(GAME_HTML) > 1e6, `${(sizeOf(GAME_HTML) / 1e6).toFixed(1)} MB`);
  const browser = findBrowser();
  check('przeglądarka', !!browser, browser ?? 'nie ma Edge ani Chrome');
  if (!browser) return;
  let game: GameWindow | null = null;
  const from = performance.now();
  try {
    game = await GameWindow.open({ quality: 'low' });
    report.graphics = game.graphics;
    const { kind, name } = game.graphics;
    check('WebGL', kind !== 'brak', `renderer ${kind}: ${name}`);
    const file = await game.browser.shot();
    const why = badPicture(file, 1280, 720);
    report.write('doctor-klatka.png', file);
    check('jedna klatka z gry', !why, why ?? `doctor-klatka.png, ${((performance.now() - from) / 1000).toFixed(1)} s`);
    check(
      'karta graficzna',
      kind === 'sprzętowy',
      kind === 'sprzętowy' ? name : 'brak: obraz liczy procesor, więc wydajności i wyglądu na karcie tu nie sprawdzimy',
      false,
    );
  } catch (e) {
    check('jedna klatka z gry', false, e instanceof Error ? e.message : String(e));
  } finally {
    await game?.close();
  }
}

// ---- zestawy ----
/** Oznacza próby, których ten zestaw celowo nie robi, żeby zielony wynik nie udawał pełnego sprawdzenia. */
const notRun = (report: Report, id: string, note: string, again: string, required = false): void =>
  void report.add({ id, kind: 'testy kodu', status: 'SKIP', required, seconds: 0, note, problems: [], again });
const short = (list: readonly string[], n = 6): string =>
  list.length > n ? `${list.slice(0, n).join(', ')} i ${list.length - n} innych` : list.join(', ');

async function code(report: Report, base: 'quick' | 'standard', budget: number): Promise<void> {
  const changed = suites.changedSince(base);
  await suites.types(report);
  if (!changed) {
    const first = `Pierwsze uruchomienie: nie wiadomo, co się zmieniło. Komplet: ${self} test-full`;
    return notRun(report, 'testy kodu po zmianie', first, 'npm test');
  }
  report.log(
    changed.length
      ? `Zmienione pliki (${changed.length}): ${short(changed)}`
      : 'Bez zmian w plikach od ostatniego zielonego przebiegu.',
  );
  const { run, left } = suites.withinBudget(suites.testsFor(changed), budget);
  await suites.vitest(report, run, 300);
  if (left.length)
    notRun(
      report,
      `pozostałe testy kodu (${left.length})`,
      `Poza budżetem ${budget} s: ${short(left.map((f) => f.slice(6)))}`,
      'npm test',
    );
  const trials = changed.length ? suites.trialsFor(changed) : [];
  if (trials.length)
    notRun(
      report,
      `próby w przeglądarce (${trials.length})`,
      `Dotyczą zmienionych plików: ${short([...new Set(trials.map((t) => t.name))], 12)}`,
      `${self} przegladarka --zmienione`,
    );
}

async function quick(report: Report, args: Args): Promise<void> {
  const tasks = inSet('quick').map((scenario) => ({ scenario, seed: scenario.seed }));
  if (PACKAGED) return sameAsCloud(report, await races(report, tasks, args));
  await Promise.all([code(report, 'quick', 6), races(report, tasks, args)]);
}

async function standard(report: Report, args: Args): Promise<void> {
  if (!PACKAGED) {
    await suites.build(report);
    await code(report, 'standard', 40);
  }
  const list = inSet('standard');
  const first = await races(
    report,
    list.map((scenario) => ({ scenario, seed: scenario.seed })),
    args,
  );
  sameAsCloud(report, first);
  await repeatable(
    report,
    first,
    list.filter((s) => s.sets.includes('quick') || s.field !== 'gra'),
    args,
  );
  await visual.agreement(report, byId(['krotki-monako'])[0]!, 3600);
}

/**
 * Części test-full. Razem dają cały zestaw, a osobno pozwalają audytowi rozdać je kilku procesom naraz, więc zakres
 * jest z definicji ten sam. Nowa próba w test-full to nowa pozycja albo dopisek w istniejącej.
 */
const PARTS: Readonly<Record<string, (r: Report, a: Args) => Promise<unknown>>> = {
  typy: suites.types,
  testy: (r, a) => suites.vitest(r, null, 1200, a.values.get('shard')),
  scenariusze: async (r, a) => {
    const list = loadScenarios(SCENARIOS);
    const tasks = list.map((scenario) => ({ scenario, seed: scenario.seed }));
    const first = await races(r, tasks, a);
    sameAsCloud(r, first);
    await repeatable(r, first, list, a);
  },
  seria: (r, a) => series(r, a, 100),
  okno: async (r) => {
    await Promise.all([
      visual.agreement(r, byId(['krotki-wyscig'])[0]!),
      visual.agreement(r, byId(['krotki-monako'])[0]!),
      visual.menu(r),
    ]);
    await visual.menu(r, { timeOfDay: 'night', weather: 'rain' }, false);
  },
  pogoda: weather,
  karta: (r) => visual.realGraphics(r, byId(['krotki-wyscig'])[0]!),
  bandy: suites.barriers,
};
const ONLY_IN_SOURCES = ['typy', 'testy', 'bandy'];

async function full(report: Report, args: Args): Promise<void> {
  const part = args.values.get('czesc');
  if (part !== undefined) {
    const run = PARTS[part];
    if (!run) throw new Wrong(`Nie ma części „${part}”. Są: ${Object.keys(PARTS).join(', ')}`);
    if (!PACKAGED && !['typy', 'testy', 'scenariusze', 'seria'].includes(part)) await suites.build(report);
    return void (await run(report, args));
  }
  if (!PACKAGED) {
    await suites.types(report);
    await suites.build(report);
  }
  for (const [name, run] of Object.entries(PARTS))
    if (name !== 'typy' && !(PACKAGED && ONLY_IN_SOURCES.includes(name))) await run(report, args);
  if (PACKAGED) return;
  const changed = suites.changedSince('full');
  const wanted = args.flags.has('wszystko') ? suites.trials() : suites.trialsFor(changed ?? []);
  if (args.flags.has('wszystko')) {
    await suites.build(report, true);
    await suites.browserTrials(report, wanted);
    await suites.netTrials(report, ['krotki', 'caly', 'wypadek', 'laczona', 'ulewa', 'scenariusz']);
  } else
    notRun(
      ...[
        report,
        'próby w przeglądarce i sieci',
        `Osobno, bo trwają kilkanaście minut. ${changed ? `Po zmianach trzeba: ${wanted.length}` : 'Komplet'}`,
      ],
      ...[`${self} test-full --wszystko`],
    );
}

/** Seria wyścigów z zapisanymi ziarnami: zwykła czwórka na obu torach i losowe stawki. */
async function series(report: Report, args: Args, count: number, start = whole(args, 'od', 0)): Promise<RaceResult[]> {
  const named = args.words.slice(1);
  const kinds = named.length
    ? byId(named)
    : byId(['krotki-wyscig', 'krotki-monako', 'walka-monza', 'scisk-monako']).map((s) => ({ ...s, expect: {} }));
  // w serii liczą się zasady wspólne dla każdego wyścigu; oczekiwania scenariusza dotyczą jego własnego ziarna
  const tasks = Array.from({ length: count }, (_, i) => ({
    ...{ scenario: kinds[i % kinds.length]!, seed: start + Math.floor(i / kinds.length) + (named.length ? 0 : 1000) },
    expect: expectations(args) ?? {},
  }));
  return races(report, tasks, args);
}

/** Cztery warianty pory dnia i pogody z tych samych ujęć i tej samej chwili, a na końcu plansze 2 × 2. */
async function weather(report: Report, args: Args): Promise<void> {
  const list = byId(['dzien-sucho', 'dzien-ulewa', 'noc-sucho', 'noc-ulewa']).map((s) => ({
    ...s,
    ...(args.values.has('track') ? { track: args.values.get('track')! } : {}),
  }));
  if (args.words[0] === 'pogoda')
    await races(
      report,
      list.map((scenario) => ({ scenario, seed: scenario.seed })),
      args,
      true,
    );
  const taken: Array<Map<string, Photo>> = [];
  const cameras = args.values.get('camera')?.split(',');
  // dwa warianty naraz, bo bez karty graficznej każdy zajmuje kilka rdzeni
  for (let i = 0; i < 4; i += 2)
    taken.push(
      ...(await Promise.all(
        list.slice(i, i + 2).map((s) =>
          visual.photos(report, s, {
            required: args.words[0] === 'pogoda',
            cameras,
            series: s.setup.weather === 'rain' ? 6 : 0,
            ...photoSize(args),
          }),
        ),
      )),
    );
  if (!taken.some((t) => t.size)) return;
  // wzorce mają jeden rozmiar i pełny zestaw ujęć, więc własny rozmiar, jakość albo wybrane ujęcia nie są porównywane
  if (!['camera', 'size', 'jakosc'].some((k) => args.values.has(k)))
    list.forEach((s, i) => againstReferences(report, s, taken[i]!));
  const titles = ['Dzień i sucho', 'Dzień i ulewa', 'Noc i sucho', 'Noc i ulewa'];
  await Promise.all(
    loadCameras()
      .filter((c) => !cameras || cameras.includes(c.id))
      .map((c) =>
        visual.sheet(
          report,
          c.id,
          titles.map((title, i) => ({ title, file: taken[i]!.get(c.id)?.file ?? null })),
        ),
      ),
  );
  report.notes.push('Plansze: plansza-*.png. Kontrola danych jest w tabeli prób, a wygląd trzeba obejrzeć osobno.');
}
const photoSize = (args: Args): { width: number; height: number; quality: 'low' | 'medium' | 'high' } => {
  const [width = 1280, height = 720] = (args.values.get('size') ?? '1280x720').split('x').map(Number);
  if (!(width >= 320 && height >= 240 && width <= 3840 && height <= 2160))
    throw new Wrong('--size wygląda tak: 1920x1080');
  const quality = args.values.get('jakosc') ?? 'high';
  if (quality !== 'low' && quality !== 'medium' && quality !== 'high')
    throw new Wrong('--jakosc to low, medium albo high.');
  return { width, height, quality };
};

/** Długa seria do limitu czasu. Kończy się wcześniej, gdy brakuje miejsca, a przerwana zachowuje raport. */
async function soak(report: Report, args: Args): Promise<void> {
  const minutes = whole(args, 'minuty', 60, 1);
  const end = Date.now() + minutes * 60000;
  const memory: number[] = [];
  let start = whole(args, 'od', 0);
  while (Date.now() < end && !interrupted) {
    const disk = await statfs(ROOT);
    if (disk.bavail * disk.bsize < 2 * 1024 ** 3) {
      notRun(
        report,
        'dalsza seria',
        'Zostało mniej niż 2 GB miejsca na dysku, seria zatrzymana.',
        `${self} test-soak`,
        true,
      );
      break;
    }
    const part = 8 * poolSize();
    await series(report, args, part, start);
    start += part;
    memory.push(Math.round(process.memoryUsage().rss / 1e6));
  }
  report.notes.push(`Pamięć narzędzia po kolejnych porcjach (MB): ${memory.join(', ')}`);
}

// ---- powtórzenia ----
const underRoot = (path: string): string =>
  isAbsolute(path) ? path : resolve(process.env.INIT_CWD ?? process.cwd(), path);
/** Powtarza same nieudane wyścigi z wcześniejszego raportu, z tymi samymi ziarnami. */
async function retry(report: Report, args: Args): Promise<void> {
  const path = args.words[1];
  if (!path) throw new Wrong(`Podaj folder raportu: ${self} ponow raporty/<folder>`);
  const from = underRoot(path);
  const data = JSON.parse(
    readFileSync(statSync(from).isDirectory() ? join(from, 'raport.json') : from, 'utf8'),
  ) as ReportData;
  const failed = data.cases.filter((c) => c.kind === 'wyścig' && (c.status === 'FAIL' || c.status === 'ERROR'));
  report.notes.push(
    `Powtórka nieudanych wyścigów z ${data.id}, wersja kodu ${data.code.build}, teraz ${codeId().build}.`,
  );
  const all = loadScenarios(SCENARIOS);
  const tasks = failed.flatMap((c) => {
    const { scenario, seed } = c.data as RaceResult;
    const s = all.find((x) => x.id === scenario);
    return s
      ? [
          {
            scenario: s,
            seed,
            expect:
              expectations(args) ?? (data.set.startsWith('seria') || data.set.startsWith('test-soak') ? {} : undefined),
          },
        ]
      : [];
  });
  const other = data.cases.filter((c) => c.kind !== 'wyścig' && (c.status === 'FAIL' || c.status === 'ERROR'));
  for (const c of other) notRun(report, c.id, `Ta próba ma własną komendę: ${c.again}`, c.again);
  if (!tasks.length && !other.length) throw new Wrong('W tym raporcie nie ma nieudanych prób.');
  await races(report, tasks, args, true);
}
/** Odtwarza zapis wyścigu krok po kroku i sprawdza, czy stan zgadza się z zapisanym. */
function replay(report: Report, args: Args): void {
  const path = args.words[1];
  if (!path) throw new Wrong(`Podaj plik: ${self} odtworz raporty/<folder>/<nazwa>.zapis.json`);
  const file = JSON.parse(readFileSync(underRoot(path), 'utf8')) as {
    recording: Recording;
    problems?: RaceResult['problems'];
  };
  const rec = file.recording;
  const from = performance.now();
  const race = new Race(rec.config);
  for (const c of rec.commands) race.submit(c);
  const until = whole(args, 'krok', rec.step, 1);
  while (race.step < until && !race.over) race.advance();
  const whole_ = until === rec.step;
  const same = !whole_ || stateHash(race) === rec.hash;
  const me = race.cars.find((c) => c.driverId === PLAYER_ID) ?? race.cars[0]!;
  report.add({
    ...{ id: `odtworzenie do kroku ${race.step}`, kind: 'zgodność', status: same ? 'PASS' : 'FAIL', required: true },
    ...{ seconds: (performance.now() - from) / 1000, again: `${self} odtworz ${path}`, data: { auta: race.cars } },
    note: whole_
      ? same
        ? `ten sam stan ${rec.hash}`
        : ''
      : `auto ${me.driverId}: ${me.distance.toFixed(0)} m, ${(me.speed * 3.6).toFixed(0)} km/h`,
    problems: same
      ? []
      : [
          {
            rule: 'wierne odtworzenie',
            step: race.step,
            time: race.time,
            driverId: null,
            expected: rec.hash,
            actual: stateHash(race),
          },
        ],
  });
  for (const p of file.problems ?? [])
    report.notes.push(`Zapisany problem: ${p.rule}, krok ${p.step}, jest ${p.actual}, ma być ${p.expected}.`);
}

// ---- polecenia ----
type Command = { readonly about: string; readonly run: (r: Report, a: Args) => Promise<void> | void };
const COMMANDS: Readonly<Record<string, Command>> = {
  doctor: { about: 'co na tym komputerze da się sprawdzić', run: doctor },
  'test-quick': { about: 'po małej poprawce: typy, najbliższe testy, dwa krótkie wyścigi', run: quick },
  'test-standard': {
    about: 'po skończonej funkcji: testy zmienionych modułów, wszystkie scenariusze, powtarzalność',
    run: standard,
  },
  'test-full': { about: 'przed oddaniem wersji; --wszystko dodaje próby w przeglądarce i sieci', run: full },
  'test-soak': { about: 'długa seria, --minuty 60', run: soak },
  wyscig: {
    about: 'jeden wyścig bez menu: --track monaco --laps 5 --seed 7 --tempo attack; --okno pokazuje grę, --predkosc 4',
    run: async (r, a) => {
      const s = fromOptions(a);
      if (a.flags.has('okno')) await visual.watchRace(r, s, whole(a, 'predkosc', 1, 1), whole(a, 'limit', 3600, 1));
      else await races(r, [{ scenario: s, seed: s.seed, expect: expectations(a) }], a, true);
    },
  },
  scenariusz: {
    about: 'scenariusze po nazwie, na przykład scenariusz safety-car; --expect events.pass.min=3 zmienia oczekiwanie',
    run: async (r, a) => {
      if (!a.words[1]) throw new Wrong('Podaj nazwę scenariusza. Lista: npm run auto -- lista');
      const track = a.values.get('track');
      const list = byId(a.words.slice(1)).map((s) => ({
        ...s,
        track: track ?? s.track,
        laps: whole(a, 'laps', s.laps, 1),
      }));
      await races(
        r,
        list.map((s) => ({ scenario: s, seed: whole(a, 'seed', s.seed), expect: expectations(a) })),
        a,
        true,
      );
    },
  },
  seria: {
    about: 'wiele wyścigów: --ile 100 --od 0 --watki 4, opcjonalnie nazwa scenariusza',
    run: async (r, a) => void (await series(r, a, whole(a, 'ile', 100, 1))),
  },
  ponow: { about: 'powtarza nieudane wyścigi z raportu: ponow raporty/<folder>', run: retry },
  odtworz: { about: 'odtwarza zapis wyścigu: odtworz <plik.zapis.json> --krok 5000', run: replay },
  zgloszenie: {
    about: 'odtwarza zgłoszenie błędu z gry (F8): zgloszenie BugReport-….zip; --obraz robi zdjęcia sprzed błędu',
    run: async (r, a) => {
      const path = a.words[1];
      if (!path) throw new Wrong(`Podaj plik: ${self} zgloszenie BugReport-….zip`);
      if (a.flags.has('obraz') && !PACKAGED) await suites.build(r);
      await bugReport(r, readFileSync(underRoot(path)), {
        again: `${self} zgloszenie ${path}`,
        photos: a.flags.has('obraz'),
      });
    },
  },
  zgodnosc: {
    about: 'ten sam wyścig z obrazem i bez obrazu',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      for (const s of byId(a.words[1] ? a.words.slice(1) : ['krotki-wyscig'])) await visual.agreement(r, s);
    },
  },
  zdjecia: {
    about: 'zrzuty ze scenariusza: zdjecia krotki-monako --camera opona,asfalt --size 1920x1080 --jakosc high',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      const track = a.values.get('track');
      for (const s of byId(a.words[1] ? a.words.slice(1) : ['krotki-wyscig']))
        await visual.photos(r, track ? { ...s, track } : s, {
          ...{
            cameras: a.values.get('camera')?.split(','),
            series: whole(a, 'klatki', 0),
            motion: a.flags.has('ruch'),
          },
          ...{ drawAll: a.flags.has('kazda-klatka'), ...photoSize(a) },
        });
    },
  },
  zbuduj: {
    about: 'sama gra w jednym pliku; gotowej wersji nie buduje drugi raz',
    run: async (r) => void (await suites.build(r)),
  },
  pogoda: {
    about: 'dzień i noc × sucho i ulewa: dane, zdjęcia i plansze 2 × 2; --track monaco',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      await weather(r, a);
      await visual.menu(r, { timeOfDay: 'night', weather: 'rain' });
    },
  },
  obraz: {
    about:
      'zdjęcia porównane z zatwierdzonymi wzorcami: obraz dzien-sucho noc-ulewa --camera zakret; --zapisz "powód" zatwierdza nowe',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      const why = a.values.get('zapisz')?.trim();
      if (a.values.has('zapisz') && !why)
        throw new Wrong('--zapisz potrzebuje powodu, na przykład "nowe odbicia lamp".');
      if (a.values.has('size') || a.values.has('jakosc'))
        throw new Wrong('Wzorce mają stały rozmiar 1280x720 i wysoką jakość, więc --size i --jakosc tu nie działają.');
      const base = a.values.has('wzorzec') ? underRoot(a.values.get('wzorzec')!) : undefined;
      const track = a.values.get('track');
      const names = a.words[1] ? a.words.slice(1) : ['dzien-sucho', 'dzien-ulewa', 'noc-sucho', 'noc-ulewa'];
      const chosen = byId(names).map((s) => (track ? { ...s, track } : s));
      for (let i = 0; i < chosen.length; i += 2)
        await Promise.all(
          chosen.slice(i, i + 2).map(async (s) => {
            const photos = await visual.photos(r, s, { cameras: a.values.get('camera')?.split(','), inOrder: true });
            if (!why) return againstReferences(r, s, photos, { required: true, base });
            // zepsute zdjęcie nie może zostać wzorcem
            if (r.cases.some((c) => c.id === `zdjęcia ${s.id}` && c.status !== 'PASS')) return;
            approve(r, s, photos, why, base);
          }),
        );
    },
  },
  menu: {
    about: 'wybór toru, okrążeń, pory dnia i pogody prawdziwymi kliknięciami: menu --timeOfDay night --weather rain',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      const wanted = Object.fromEntries(
        ['timeOfDay', 'weather'].filter((k) => a.values.has(k)).map((k) => [k, a.values.get(k)!]),
      );
      await visual.menu(r, wanted);
    },
  },
  karta: {
    about:
      'płynność na karcie graficznej: 5 i 22 auta, suchy dzień i nocna ulewa, z limitem ekranu i trzy razy bez; --ile 3; --track spa: ten tor z dziesięcioma autami; --stawki: 5 i 10 aut na starcie, w nocnej ulewie, przy wspólnym zjeździe i na restarcie',
    run: async (r, a) => {
      if (!PACKAGED) await suites.build(r);
      await visual.realGraphics(r, byId(['krotki-wyscig'])[0]!, {
        rounds: whole(a, 'ile', 3, 0),
        track: a.values.get('track'),
        fiveTen: a.flags.has('stawki'),
        force: a.flags.has('bez-karty'),
      });
    },
  },
  przegladarka: {
    about: 'próby z tools/test-przegladarki.mjs naraz; nazwy prób albo --zmienione; --watki 3 --rozmiar 1366x768',
    run: async (r, a) => {
      await suites.build(r);
      const names = a.words.slice(1);
      const all = suites.trials();
      for (const n of names)
        if (!all.some((t) => t.name === n))
          throw new Wrong(`Nie ma próby „${n}”. Są: ${[...new Set(all.map((t) => t.name))].join(', ')}`);
      const chosen = a.flags.has('zmienione') ? suites.trialsFor(suites.changedSince('standard')) : all;
      const size = a.values.get('rozmiar');
      const wanted = chosen.filter(
        (t) => (!names.length || names.includes(t.name)) && (!size || !t.size || t.size === size),
      );
      if (!wanted.length)
        return notRun(r, 'próby w przeglądarce', 'Żadna próba nie dotyczy zmienionych plików.', `${self} przegladarka`);
      const left = all.length - wanted.length;
      if (left) r.notes.push(`Wybrane próby: ${wanted.length} z ${all.length}.`);
      await suites.browserTrials(r, wanted, a.values.has('watki') ? whole(a, 'watki', 3, 1) : undefined);
    },
  },
  siec: {
    about: `próby sieci na różnych portach naraz: ${suites.NET_NAMES.join(', ')}`,
    run: async (r, a) => {
      const names = a.words.length > 1 ? a.words.slice(1) : ['krotki'];
      for (const n of names)
        if (!suites.NET_NAMES.includes(n))
          throw new Wrong(`Nie ma próby sieci „${n}”. Są: ${suites.NET_NAMES.join(', ')}`);
      await suites.build(r, true);
      await suites.netTrials(r, names);
    },
  },
};
const ONLY_SOURCES = ['przegladarka', 'siec', 'zbuduj'];

const help = (): string =>
  [
    'Automatyczne testy Formula Pitwall',
    '',
    ...Object.entries(COMMANDS)
      .filter(([name]) => !PACKAGED || !ONLY_SOURCES.includes(name))
      .map(([name, { about }]) => `  ${name.padEnd(14)} ${about}`),
    `  ${'lista'.padEnd(14)} scenariusze, ujęcia i próby`,
    `  ${'zmienione'.padEnd(14)} co się zmieniło i jakie testy to dotyczy`,
    '',
    'Wspólne opcje: --out folder na raporty, --watki ile wyścigów naraz, --limit sekund na jeden wyścig.',
    'Kody wyjścia: 0 dobrze, 1 błąd, 2 awaria próby, 3 zestaw niepełny.',
  ].join('\n');
const list = (): string =>
  [
    '## Scenariusze',
    ...loadScenarios(SCENARIOS).map(
      (s) =>
        `  ${s.id.padEnd(20)} ${s.about} [${s.sets.join(', ')}]${missingIn(s.setup).length ? ' (brak w grze)' : ''}`,
    ),
    '## Ujęcia (--camera)',
    ...loadCameras().map((c) => `  ${c.id.padEnd(20)} ${c.about}, krok ${c.step}`),
    ...(PACKAGED
      ? []
      : ['## Próby w przeglądarce', `  ${[...new Set(suites.trials().map((t) => t.name))].join(', ')}`]),
  ].join('\n');
const selection = (): string => {
  const changed = suites.changedSince('standard');
  if (!changed)
    return 'Na tym komputerze nie było jeszcze zielonego test-standard ani test-full, więc nie ma z czym porównać.';
  const { run, left } = suites.withinBudget(suites.testsFor(changed), 40);
  return [
    `Zmienione pliki (${changed.length}): ${changed.join(', ') || 'brak'}`,
    `Testy kodu w test-standard (${run.length}): ${run.join(', ') || 'brak'}`,
    `Dalsze testy, tylko w test-full (${left.length}): ${left.join(', ') || 'brak'}`,
    `Próby w przeglądarce: ${
      changed.length
        ? suites
            .trialsFor(changed)
            .map((t) => `${t.name}${t.size ? ` ${t.size}` : ''}`)
            .join(', ') || 'żadna'
        : 'żadna'
    }`,
  ].join('\n');
};

async function main(): Promise<number> {
  const args = parse(process.argv.slice(2));
  const name = args.words[0] ?? 'pomoc';
  if (name === 'pomoc' || args.flags.has('pomoc')) return (console.log(help()), 0);
  if (name === 'lista') return (console.log(list()), 0);
  if (name === 'zmienione' && !PACKAGED) return (console.log(selection()), 0);
  const command = COMMANDS[name];
  if (!command || (PACKAGED && ONLY_SOURCES.includes(name)))
    throw new Wrong(`Nie ma polecenia „${name}”.\n\n${help()}`);
  const out = args.values.has('out') ? underRoot(args.values.get('out')!) : REPORTS;
  mkdirSync(out, { recursive: true });
  // folder raportów nic nie mówi o próbie, a bywa ścieżką z nazwą użytkownika
  const said = process.argv.slice(2).filter((w, i, all) => !/^--out(=|$)/.test(w) && all[i - 1] !== '--out');
  const report = new Report(
    name === 'scenariusz' || name === 'seria' ? [name, ...args.words.slice(1, 2)].join('-') : name,
    out,
    `${self} ${said.join(' ')}`,
  );
  // zapis sprzed przebiegu: plik zmieniony w trakcie testów nie może uchodzić za sprawdzony
  const files = PACKAGED ? {} : prints();
  const onStop = (): void => {
    if (interrupted) process.exit(130);
    interrupted = report.interrupted = true;
    stopAll();
    report.notes.push('Przebieg przerwany przez użytkownika.');
    report.log('Przerywam. Kończę bieżące wyścigi i zapisuję raport. Drugie Ctrl+C zamyka od razu.');
  };
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);
  try {
    await command.run(report, args);
  } catch (e) {
    if (e instanceof Wrong) {
      rmSync(report.dir, { recursive: true });
      throw e;
    }
    report.add({
      ...{
        id: 'narzędzie',
        kind: 'typy',
        status: 'ERROR',
        required: true,
        seconds: 0,
        problems: [],
        again: `${self} ${process.argv.slice(2).join(' ')}`,
      },
      note: e instanceof Error ? (e.stack ?? e.message) : String(e),
    });
  }
  if (interrupted)
    report.add({
      id: 'przerwanie',
      kind: 'typy',
      status: 'SKIP',
      required: true,
      seconds: 0,
      problems: [],
      note: 'Przebieg przerwany przed końcem.',
      again: `${self} ${process.argv.slice(2).join(' ')}`,
    });
  const exit = report.finish();
  const level = { 'test-quick': 'quick', 'test-standard': 'standard', 'test-full': 'full' }[name] as
    'quick' | 'standard' | 'full' | undefined;
  // zestaw niepełny z powodu braku karty albo pogody potwierdza kod, ale nie obraz
  const codeFine = !report.cases.some((c) => c.status === 'FAIL' || c.status === 'ERROR');
  // sama część zestawu niczego o całości nie mówi
  if (level && codeFine && !interrupted && !PACKAGED && !args.values.has('czesc')) suites.markGreen(level, files);
  prune(out, (dir) => {
    try {
      return (JSON.parse(readFileSync(join(dir, 'raport.json'), 'utf8')) as ReportData).verdict;
    } catch {
      return 'ERROR';
    }
  });
  if (PACKAGED || args.flags.has('zip')) {
    // krótki test nie może wyrzucić z paczki zdjęć z ostatniego pełnego
    const full = readdirSync(out)
      .filter((d) => d.includes('-test-full-') && d !== report.id)
      .sort()
      .pop();
    const dirs = name === 'test-full' || !full ? [report.id] : [report.id, full];
    zipFolders(out, dirs, join(out, 'OSTATNI-RAPORT.zip'));
  }
  return exit;
}

if (!isMainThread) serveRaces();
else
  main().then(
    (code) => process.exit(code),
    (e: unknown) => {
      console.error(e instanceof Wrong ? e.message : e);
      process.exit(EXIT.ERROR);
    },
  );
