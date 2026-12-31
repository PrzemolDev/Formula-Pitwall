/**
 * Balans całej stawki: jak rozjeżdżają się auta, kto wygrywa i ile jest prawdziwej walki. Liczy pełne wyścigi od startu
 * do mety, bez poleceń gracza, i zapisuje surowy wynik każdego z nich.
 *
 *   npm run luki -- [--tor monza] [--okr 10] [--obsada gra|rowne|atak|obrona|mieszane] [--ziarna 0-9]
 *                     [--osiagi varied|near|equal] [--pomoc off|light|friendly] [--pogoda dry|rain] [--postoje auto|none]
 *                     [--korzen folder] [--nazwa opis] [--ustaw "BATTLE.contact=0;TYRES.dirtyHeat=0.06"] [--zapis plik]
 *   npm run luki -- --raport plik
 *
 * Kilka wartości po przecinku w --tor, --okr, --obsada, --osiagi i --pomoc daje wszystkie kombinacje. korzen wskazuje inną
 * kopię gry (na przykład sprzed zmiany): te same ziarna, pola i ustawienia tworzą wtedy pary. Powtórzone polecenie
 * dolicza tylko brakujące wyścigi. Pola startowe przesuwają się z ziarna na ziarno o jedno miejsce.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import type { GridEntry, RaceConfig } from '../src/sim/types.ts';

const args = process.argv.slice(2);
const opt = (name: string, usual: string): string => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? usual : (args[at + 1] ?? usual);
};
const many = (name: string, usual: string): string[] => opt(name, usual).split(',');
const root = resolve(opt('korzen', '.'));
const label = opt('nazwa', 'teraz');
const weather = opt('pogoda', 'dry') as 'dry' | 'rain';
const stops = opt('postoje', 'auto') as 'auto' | 'none';

interface Job {
  readonly track: string;
  readonly laps: number;
  readonly cast: string;
  readonly carPace: string;
  readonly help: string;
  readonly seed: number;
}
/** Jeden wyścig. Czasy w sekundach, listy w kolejności miejsc w danym punkcie. */
interface Line extends Job {
  readonly id: string;
  readonly label: string;
  readonly weather: string;
  /** Strata do lidera na wyjściu z pierwszej strefy hamowania, po okrążeniach 1, 2 i 3 oraz na mecie (bez kar). */
  readonly exit: number[];
  readonly after: number[][];
  readonly finish: number[];
  /** Kolejność na mecie i pola startowe tych aut (od 0). */
  readonly order: string[];
  readonly slots: number[];
  readonly time: number;
  /** Czy auto z pierwszego pola prowadziło cały czas. Zmiany lidera na torze, bez tych przez zjazd do boksu. */
  readonly ledAll: boolean;
  readonly leads: number;
  /** Okrążenie, od którego lider ma już do końca ponad sekundę przewagi, albo 0. */
  readonly alone: number;
  /** Sekundy, w których najbliższe auto za kimś jest bliżej niż sekundę: razem dla wszystkich. */
  readonly close: number;
  readonly passes: number;
  /** Wyprzedzenia, po których rywal nie odzyskał miejsca przez 10 s, i te oddane wcześniej. */
  readonly kept: number;
  readonly countered: number;
  readonly emergency: number;
  readonly events: Record<string, number>;
  readonly penalties: number;
  readonly stops: number;
  readonly out: number;
}
const idOf = (j: Job): string => [label, j.track, weather, stops, j.laps, j.cast, j.carPace, j.help, j.seed].join(' ');

async function runner(): Promise<(job: Job) => Line> {
  const load = (path: string): Promise<Record<string, never>> => import(pathToFileURL(`${root}/${path}`).href);
  const params = (await load('src/sim/params.ts')) as Record<string, unknown>;
  for (const one of opt('ustaw', '').split(';').filter(Boolean)) {
    const [path, value] = one.split('=') as [string, string];
    const keys = path.split('.');
    let at = params;
    for (const key of keys.slice(0, -1)) at = at[key] as Record<string, unknown>;
    if (!(keys.at(-1)! in at)) throw new Error(`Nie ma parametru ${path}`);
    at[keys.at(-1)!] = Number(value);
  }
  const { Race } = (await load('src/sim/race.ts')) as unknown as typeof import('../src/sim/race.ts');
  const setup = (await load('src/sim/setup.ts')) as unknown as typeof import('../src/sim/setup.ts');
  const { NOTEBOOK } = (await load(
    'src/sim/battle/skills.ts',
  )) as unknown as typeof import('../src/sim/battle/skills.ts');
  const { getTrack } = (await load('src/sim/track.ts')) as unknown as typeof import('../src/sim/track.ts');
  const { zoneAhead } = (await load('src/sim/corners.ts')) as unknown as typeof import('../src/sim/corners.ts');

  const configOf = ({ track, laps, cast, carPace, help, seed }: Job): RaceConfig => {
    const chosen = { ...setup.DEFAULT_SETUP, cars: 5, track, laps, weather, stops, carPace, help };
    const base = setup.setupConfig(chosen as Parameters<typeof setup.setupConfig>[0], seed);
    let state = 7 + seed * 31;
    const random = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
    const length = getTrack(track).length;
    return {
      ...base,
      grid: base.grid.map((g, i): GridEntry => {
        const slot = (i + seed) % base.grid.length;
        if (cast === 'gra') return { ...g, slot };
        const planned = g.rival?.stops ?? base.grid.find((o) => o.rival)?.rival?.stops ?? [];
        const tempos = Array.from({ length: laps }, (_, k) => ({
          from: (k + random()) * length,
          tempo: (['save', 'normal', 'normal', 'attack'] as const)[Math.floor(random() * 4)]!,
        }));
        const usual = { from: 0, tempo: cast === 'atak' ? ('attack' as const) : ('normal' as const) };
        const rival = {
          defends: cast === 'obrona' || (cast === 'mieszane' && random() < 0.5),
          tempos: cast === 'mieszane' ? tempos : [usual],
          stops: planned,
        };
        return {
          ...g,
          slot,
          tyres: g.tyres ?? base.grid.find((o) => o.tyres)?.tyres ?? 'M',
          tempo: usual.tempo,
          rival,
        };
      }),
    };
  };

  return (job) => {
    const config = configOf(job);
    const race = new Race(config);
    const { length } = race.track;
    const { zone } = zoneAhead(race.track, 0);
    const marks = [zone.exit, length, 2 * length, 3 * length];
    const times = race.cars.map((): number[] => []);
    const pole = config.grid.find((g) => g.slot === 0)!.driverId;
    let [ledAll, leader, leads, alone, close, emergency] = [true, pole, 0, 0, 0, 0];
    NOTEBOOK.brakes = ({ cause }) => {
      if (cause === 'ratunek' || cause === 'zagrożenie') emergency += 1 / 60;
    };
    while (!race.over && race.time < 12000) {
      race.advance();
      race.cars.forEach((car, i) => {
        const mark = marks[times[i]!.length];
        if (mark !== undefined && car.distance >= mark)
          times[i]!.push(race.time - (car.distance - mark) / Math.max(car.speed, 1));
      });
      if (race.step % 30 || race.phase !== 'racing') continue;
      const order = race.order().filter((c) => !c.out);
      const first = order[0];
      if (!first) continue;
      if (first.driverId !== pole) ledAll = false;
      if (first.driverId !== leader) {
        const old = race.car(leader);
        // auto, które zjechało do boksu albo odpadło, nie zostało wyprzedzone na torze
        if (!old.pit && !old.out && !first.pit && old.pits.length === first.pits.length) leads++;
        leader = first.driverId;
      }
      if (race.control?.neutral) continue;
      const lead = order[1] ? (first.distance - order[1].distance) / Math.max(order[1].speed, 15) : 99;
      if (first.finishTime === null) alone = lead > 1 ? alone || first.lap : 0;
      order.forEach((car, k) => {
        const front = order[k - 1];
        if (front && !car.pit && !front.pit && car.finishTime === null)
          if ((front.distance - car.distance) / Math.max(car.speed, 15) < 1) close += 0.5;
      });
    }
    NOTEBOOK.brakes = null;
    const order = race.order();
    const ends = order.flatMap((c) => (c.finishTime === null || c.out ? [] : [c.finishTime]));
    const behind = (all: number[]): number[] => {
      const sorted = all.sort((a, b) => a - b);
      return sorted.map((t) => +(t - sorted[0]!).toFixed(3));
    };
    const at = (m: number): number[] => behind(times.flatMap((t) => (t[m] === undefined ? [] : [t[m]!])));
    const passes = race.events.filter((e) => e.kind === 'pass');
    const countered = passes.filter((p) =>
      passes.some(
        (o) => o.driverId === p.rivalId && o.rivalId === p.driverId && o.time > p.time && o.time - p.time < 10,
      ),
    ).length;
    const events: Record<string, number> = {};
    for (const { kind } of race.events)
      if (['contact', 'spin', 'wall', 'burst', 'retired', 'sc', 'vsc', 'penalty', 'wide'].includes(kind))
        events[kind] = (events[kind] ?? 0) + 1;
    return {
      ...{ id: idOf(job), label, ...job, weather },
      ...{ exit: at(0), after: [at(1), at(2), at(3)].filter((g) => g.length), finish: behind(ends) },
      order: order.map((c) => c.driverId),
      slots: order.map((c) => config.grid.find((g) => g.driverId === c.driverId)!.slot),
      time: +(ends[0] ?? 0).toFixed(3),
      ...{ ledAll, leads, alone, close, passes: passes.length, kept: passes.length - countered, countered },
      ...{ emergency: +emergency.toFixed(2), events },
      penalties: race.cars.reduce((sum, c) => sum + c.penalty, 0),
      stops: race.cars.reduce((sum, c) => sum + c.pits.length, 0),
      out: race.cars.filter((c) => c.out).length,
    };
  };
}

const middle = (values: readonly number[], part = 0.5): number =>
  values.length
    ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))]!
    : NaN;
const n = (v: number, digits = 2): string => (Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '–');

function report(lines: readonly Line[]): void {
  const keys = [
    ...new Set(lines.map((l) => [l.track, l.weather, l.laps, l.cast, l.carPace, l.help, l.label].join(' | '))),
  ];
  const head = [
    ...['tor', 'pogoda', 'okr.', 'obsada', 'osiągi', 'pomoc', 'wersja', 'wyścigi', 'P2 po szykanie', 'P5 po szykanie'],
    ...['P2 po 1 okr.', 'P5 po 1 okr.', 'P2 meta (90%)', 'P3 meta', 'P5 meta (90%)', 'wygrana >5 / >8 / >10 s'],
    ...['pole wygrywa', 'od startu do mety', 'zmiany lidera', 'blisko, s/auto', 'mijanki: utrzymane / oddane'],
    ...['kontakty', 'obroty', 'ściana', 'odpadło', 'kary s', 'SC/VSC', 'ratunkowe hamowanie s'],
  ];
  console.log(`| ${head.join(' | ')} |\n|${head.map(() => '---|').join('')}`);
  for (const key of keys) {
    const own = lines.filter(
      (l) => [l.track, l.weather, l.laps, l.cast, l.carPace, l.help, l.label].join(' | ') === key,
    );
    const size = own.length;
    const of = (list: (l: Line) => number[], k: number, part = 0.5): string =>
      n(
        middle(
          own.flatMap((l) => list(l)[k] ?? []),
          part,
        ),
      );
    const mean = (value: (l: Line) => number): number => own.reduce((sum, l) => sum + value(l), 0) / size;
    const share = (test: (l: Line) => boolean): string => `${Math.round((own.filter(test).length / size) * 100)}%`;
    const total = (kind: string): number => own.reduce((sum, l) => sum + (l.events[kind] ?? 0), 0);
    const cells = [
      ...[key, size, of((l) => l.exit, 1), of((l) => l.exit, 4)],
      ...[of((l) => l.after[0] ?? [], 1), of((l) => l.after[0] ?? [], 4)],
      `${of((l) => l.finish, 1)} (${of((l) => l.finish, 1, 0.9)})`,
      of((l) => l.finish, 2),
      `${of((l) => l.finish, 4)} (${of((l) => l.finish, 4, 0.9)})`,
      [5, 8, 10].map((s) => share((l) => (l.finish[1] ?? 99) > s)).join(' / '),
      ...[share((l) => l.slots[0] === 0), share((l) => l.ledAll), n(mean((l) => l.leads))],
      n(
        mean((l) => l.close / 5),
        0,
      ),
      `${n(
        mean((l) => l.kept),
        1,
      )} / ${n(
        mean((l) => l.countered),
        1,
      )}`,
      ...[total('contact'), total('spin'), total('wall'), own.reduce((sum, l) => sum + l.out, 0)],
      own.reduce((sum, l) => sum + l.penalties, 0),
      total('sc') + total('vsc'),
      n(mean((l) => l.emergency)),
    ];
    console.log(`| ${cells.join(' | ')} |`);
  }
}

const read = (file: string): Line[] =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((text) => JSON.parse(text) as Line)
    : [];

if (!isMainThread) {
  const run = await runner();
  parentPort!.on('message', (job: Job) => parentPort!.postMessage(run(job)));
  parentPort!.postMessage(null);
} else if (args.includes('--raport')) report(read(opt('raport', '')));
else {
  const [from, to = from] = opt('ziarna', '0-9').split('-').map(Number) as [number, number?];
  const jobs = Array.from({ length: to - from + 1 }, (_, k) => from + k).flatMap((seed) =>
    many('tor', 'monza').flatMap((track) =>
      many('okr', '10').flatMap((laps) =>
        many('obsada', 'gra').flatMap((cast) =>
          many('osiagi', 'varied').flatMap((carPace) =>
            many('pomoc', 'off').map((help): Job => ({ track, laps: Number(laps), cast, carPace, help, seed })),
          ),
        ),
      ),
    ),
  );
  const file = opt('zapis', '');
  const known = new Map(read(file).map((l) => [l.id, l]));
  const queue = jobs.filter((j) => !known.has(idOf(j)));
  const workers = Math.min(Number(process.env.PROCESY ?? availableParallelism()), queue.length);
  await Promise.all(
    Array.from(
      { length: workers },
      () =>
        new Promise<void>((done, reject) => {
          const worker = new Worker(new URL(import.meta.url), { argv: args });
          worker.on('message', (line: Line | null) => {
            if (line) {
              known.set(line.id, line);
              if (file) appendFileSync(file, `${JSON.stringify(line)}\n`);
            }
            const job = queue.shift();
            if (job) worker.postMessage(job);
            else void worker.terminate().then(() => done());
          });
          worker.on('error', reject);
        }),
    ),
  );
  report(jobs.flatMap((j) => known.get(idOf(j)) ?? []));
}
