/**
 * Seria pełnych wyścigów do porównań: ta sama metoda dla 5 i 10 bolidów, dla każdej pogody i dla starszej kopii gry.
 * Wszystkimi autami kieruje gra. Każdy wyścig trafia do pliku jako jeden wiersz JSON z ziarnem i ustawieniami.
 *
 *   npm run seria -- [--tor monza,monaco,spielberg] [--okr 5,10] [--auta 5,10] [--pogoda dry,rain,dynamic]
 *                    [--niebo natural,cycle] [--pora day,night] [--ziarna 0-9] [--korzen folder] [--nazwa opis] [--zapis plik]
 *   npm run seria -- --raport plik[,plik]
 *
 * Powtórzone polecenie dolicza tylko brakujące wyścigi. Pola startowe przesuwają się z ziarna na ziarno o jedno miejsce,
 * więc każdy kierowca rusza z każdego pola. korzen wskazuje inną kopię gry, na przykład sprzed zmiany.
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

interface Job {
  readonly track: string;
  readonly laps: number;
  readonly cars: number;
  readonly weather: string;
  readonly timeOfDay: string;
  /** Przebieg zmiennej pogody. Przy stałej go nie ma. */
  readonly sky?: string;
  readonly seed: number;
}
interface Line extends Job {
  readonly id: string;
  readonly label: string;
  /** Ile aut minęło metę, ile odpadło i ile nie zrobiło ani jednego, ani drugiego (błąd). */
  readonly finished: number;
  readonly out: number;
  readonly lost: number;
  readonly time: number;
  /** Straty do zwycięzcy na mecie, w kolejności. */
  readonly gaps: readonly number[];
  readonly order: readonly string[];
  readonly slots: readonly number[];
  readonly events: Readonly<Record<string, number>>;
  /** Kontakty według siły 1, 2, 3. */
  readonly contacts: readonly number[];
  readonly refused: readonly string[];
  /** Komplety każdego auta w kolejności zakładania. */
  readonly tyres: readonly string[];
  readonly stops: number;
  /** Wyprzedzenia na pierwszym okrążeniu i później. */
  readonly passes: readonly [number, number];
  /** Sekundy między pierwszym a ostatnim autem na wyjściu z pierwszego zakrętu. */
  readonly spread: number;
  /** Sekundy, w których co najmniej trzy sprawne auta na torze jadą wolniej niż 8 m/s, bez neutralizacji. */
  readonly jam: number;
  /** Najdłuższy postój sprawnego auta na torze i najdłuższy przejazd przez aleję (s). */
  readonly stuck: number;
  readonly lane: number;
  /** Czekanie na stanowisko i na zielone światło, razem (s). */
  readonly waiting: number;
  /** Kroki, w których nadwozia na siebie zachodzą. */
  readonly overlap: number;
  /** Koszt kroku (ms): mediana, 95. i 99. percentyl. */
  readonly step: readonly number[];
  /** Zmienna pogoda: udziały kroków z opadem i z mokrym torem oraz przejścia DRS. */
  readonly rainy?: number;
  readonly wettest?: number;
  /** Sekundy na slickach przy wyraźnie mokrym torze i na oponach na deszcz przy suchym, razem dla stawki. */
  readonly wrong?: readonly [number, number];
}
const idOf = (j: Job): string =>
  [label, j.track, j.sky ? `${j.weather}:${j.sky}` : j.weather, j.timeOfDay, j.laps, j.cars, j.seed].join(' ');

async function runner(): Promise<(job: Job) => Line> {
  const load = (path: string): Promise<unknown> => import(pathToFileURL(`${root}/${path}`).href);
  const { Race } = (await load('src/sim/race.ts')) as typeof import('../src/sim/race.ts');
  const setup = (await load('src/sim/setup.ts')) as typeof import('../src/sim/setup.ts');
  const { zoneAhead } = (await load('src/sim/corners.ts')) as typeof import('../src/sim/corners.ts');
  const { trackInfo } = (await load('src/sim/track.ts')) as typeof import('../src/sim/track.ts');
  const { bodyGap } = await import('./poscig.ts');

  const configOf = ({ seed, ...job }: Job): RaceConfig => {
    const chosen = { ...setup.DEFAULT_SETUP, ...job } as Parameters<typeof setup.setupConfig>[0];
    const base = setup.setupConfig(chosen, seed);
    // auto gracza nie ma planu, więc w pomiarach jedzie według planu sąsiada
    const spare = base.grid.find((g) => g.rival)!;
    const grid = base.grid.map((g, i): GridEntry => ({
      ...(g.rival ? g : { ...g, rival: spare.rival!, ...(spare.tyres && { tyres: spare.tyres }) }),
      slot: base.grid[(i + seed) % base.grid.length]!.slot,
    }));
    return { ...base, grid };
  };

  return (job) => {
    const config = configOf(job);
    const race = new Race(config);
    const { cars, track } = race;
    const { exit } = zoneAhead(race.track, 0).zone;
    const cost: number[] = [];
    const out: (number | null)[] = cars.map(() => null);
    const still = cars.map(() => 0);
    const laneTime = cars.map(() => 0);
    const wrong: [number, number] = [0, 0];
    let [jam, stuck, lane, waiting, overlap, wet, rain] = [0, 0, 0, 0, 0, 0, 0];
    const limit = (trackInfo(job.track).lap * (job.laps + 3) * 2.5 + 600) * 60;
    while (!race.over && race.step < limit) {
      const from = performance.now();
      race.advance();
      cost.push(performance.now() - from);
      const running = race.time > 6 && race.phase === 'racing';
      let slow = 0;
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i]!;
        if (out[i] === null && c.distance >= exit) out[i] = race.time;
        laneTime[i] = c.pit ? laneTime[i]! + 1 / 60 : 0;
        if (laneTime[i]! > lane && c.finishTime === null) lane = laneTime[i]!;
        if (c.pit?.phase === 'queue' || c.pit?.holdFor) waiting += 1 / 60;
        const free = running && !c.pit && !c.out && c.finishTime === null && !c.trouble;
        if (free && c.speed < 8) slow++;
        still[i] = free && c.speed < 1 ? still[i]! + 1 / 60 : 0;
        if (still[i]! > stuck) stuck = still[i]!;
      }
      if (slow >= 3 && !race.control?.neutral) jam += 1 / 60;
      let touching = false;
      for (let i = 0; i < cars.length && !touching; i++)
        for (let j = i + 1; j < cars.length && !touching; j++) {
          const [a, b] = [cars[i]!, cars[j]!];
          if (a.pit || b.pit || a.out?.cleared || b.out?.cleared) continue;
          if (Math.abs(a.distance - b.distance) % track.length < 6 && bodyGap(a, b, track.length) < -0.01)
            touching = true;
        }
      if (touching) overlap++;
      const { conditions } = race as { conditions?: { rain: number; water: number } | null };
      if (conditions && running && race.step % 15 === 0) {
        if (conditions.rain > 0.02) rain += 15;
        wet = Math.max(wet, conditions.water);
        for (const c of cars) {
          if (c.pit || c.out || c.finishTime !== null) continue;
          const slick = 'SMH'.includes(c.tyres.compound);
          if (slick && conditions.water > 0.4) wrong[0] += 0.25;
          if (!slick && conditions.water < 0.08 && !conditions.rain) wrong[1] += 0.25;
        }
      }
    }
    const { events } = race;
    const kinds: Record<string, number> = {};
    for (const { kind } of events) kinds[kind] = (kinds[kind] ?? 0) + 1;
    const order = race.order();
    const ends = order.flatMap((c) => (c.finishTime === null || c.out ? [] : [c.finishTime])).sort((a, b) => a - b);
    const passes = events.filter((e) => e.kind === 'pass');
    const passed = out.filter((t) => t !== null);
    cost.sort((a, b) => a - b);
    const at = (part: number): number => +cost[Math.floor(cost.length * part)]!.toFixed(3);
    return {
      ...{ id: idOf(job), label, ...job },
      finished: ends.length,
      out: cars.filter((c) => c.out).length,
      lost: cars.filter((c) => !c.out && c.finishTime === null).length,
      time: +(ends[0] ?? 0).toFixed(3),
      gaps: ends.map((t) => +(t - ends[0]!).toFixed(2)),
      order: order.map((c) => c.driverId),
      slots: order.map((c) => config.grid.find((g) => g.driverId === c.driverId)!.slot),
      events: kinds,
      contacts: [1, 2, 3].map((k) => events.filter((e) => e.kind === 'contact' && e.lead === k).length),
      refused: events.filter((e) => e.kind === 'pit-refused').map((e) => e.reason),
      tyres: order.map(
        (c) =>
          (config.weather === 'rain' ? 'W' : (config.grid.find((g) => g.driverId === c.driverId)!.tyres ?? 'M')) +
          c.pits.map((p) => (p as { compound?: string | null }).compound ?? '-').join(''),
      ),
      stops: cars.reduce((sum, c) => sum + c.pits.length, 0),
      passes: [passes.filter((e) => e.lap <= 1).length, passes.filter((e) => e.lap > 1).length],
      spread: +(Math.max(...passed) - Math.min(...passed)).toFixed(2),
      ...{
        jam: +jam.toFixed(1),
        stuck: +stuck.toFixed(1),
        lane: +lane.toFixed(1),
        waiting: +waiting.toFixed(1),
        overlap,
      },
      step: [at(0.5), at(0.95), at(0.99)],
      ...(job.weather === 'dynamic' && { rainy: +(rain / cost.length).toFixed(3), wettest: +wet.toFixed(3), wrong }),
    };
  };
}

const n = (v: number, digits = 2): string => (Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '–');
const middle = (values: readonly number[], part = 0.5): number =>
  values.length ? [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * part)]! : NaN;

function report(lines: readonly Line[]): void {
  const keyOf = (l: Line): string =>
    [l.track, l.sky ? `${l.weather} ${l.sky}` : l.weather, l.timeOfDay, l.laps, l.cars, l.label].join(' | ');
  const head = [
    ...['tor', 'pogoda', 'pora', 'okr.', 'auta', 'wersja', 'wyścigi', 'dojechało', 'odpadło', 'bez mety'],
    ...['P2 na mecie s (mediana / 90%)', 'ostatni s', 'mijanki 1. okr.', 'mijanki dalej', 'kontakty 1/2/3', 'obroty'],
    ...[
      'odmowy zjazdu / postoje',
      'SC / VSC / żółte (wyścigi)',
      '1. zakręt s',
      'korek s',
      'najdłuższy postój na torze s',
    ],
    ...['aleja najdłużej s', 'czekanie w alei s', 'nałożenia', 'krok ms 50/95/99%'],
  ];
  console.log(`| ${head.join(' | ')} |\n|${head.map(() => '---|').join('')}`);
  for (const key of new Set(lines.map(keyOf))) {
    const own = lines.filter((l) => keyOf(l) === key);
    const mean = (of: (l: Line) => number): number => own.reduce((sum, l) => sum + of(l), 0) / own.length;
    const sum = (of: (l: Line) => number): number => own.reduce((all, l) => all + of(l), 0);
    const most = (of: (l: Line) => number): number => Math.max(...own.map(of));
    const races = (kind: string): number => own.filter((l) => l.events[kind]).length;
    const second = own.map((l) => l.gaps[1] ?? NaN).filter(Number.isFinite);
    const cells = [
      ...[
        key,
        own.length,
        `${sum((l) => l.finished)}/${own.length * own[0]!.cars}`,
        sum((l) => l.out),
        sum((l) => l.lost),
      ],
      `${n(middle(second))} / ${n(middle(second, 0.9))}`,
      n(middle(own.map((l) => l.gaps.at(-1) ?? NaN))),
      ...[
        n(
          mean((l) => l.passes[0]),
          1,
        ),
        n(
          mean((l) => l.passes[1]),
          1,
        ),
      ],
      ...[[0, 1, 2].map((k) => sum((l) => l.contacts[k]!)).join('/'), sum((l) => l.events['spin'] ?? 0)],
      `${sum((l) => l.refused.length)} / ${sum((l) => l.stops)}`,
      `${races('sc')} / ${races('vsc')} / ${races('yellow')}`,
      ...[
        n(
          mean((l) => l.spread),
          1,
        ),
        n(
          mean((l) => l.jam),
          1,
        ),
        n(
          most((l) => l.stuck),
          1,
        ),
        n(
          most((l) => l.lane),
          1,
        ),
      ],
      ...[
        n(
          mean((l) => l.waiting),
          1,
        ),
        sum((l) => l.overlap),
      ],
      [0, 1, 2].map((k) => n(middle(own.map((l) => l.step[k]!)), 2)).join(' / '),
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
} else if (args.includes('--raport')) report(many('raport', '').flatMap(read));
else {
  const [from, to = from] = opt('ziarna', '0-9').split('-').map(Number) as [number, number?];
  const jobs = Array.from({ length: to - from + 1 }, (_, k) => from + k).flatMap((seed) =>
    many('tor', 'monza').flatMap((track) =>
      many('okr', '10').flatMap((laps) =>
        many('auta', '10').flatMap((cars) =>
          many('pogoda', 'dry').flatMap((weather) =>
            many('pora', 'day').flatMap((timeOfDay) =>
              (weather === 'dynamic' ? many('niebo', 'natural') : [undefined]).map((sky): Job => ({
                ...{ track, laps: +laps, cars: +cars, weather, timeOfDay, seed },
                ...(sky && { sky }),
              })),
            ),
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
