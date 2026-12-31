/**
 * Pomiary treningu i kwalifikacji na tych samych ziarnach, także dla starszej kopii gry.
 *
 *   npm run kwalifikacje -- sceny [--tor monza,monaco] [--pogoda dry,rain] [--szybkie 1] [--wolne 1] [--odstep 1,2] [--co 250] [--od 0] [--do 9999]
 *   npm run kwalifikacje -- seria [--tor monza,monaco,spielberg] [--tempo attack,normal,mixed] [--ruch tak,nie] [--ziarna 0-29]
 *   npm run kwalifikacje -- raport --zapis plik[,plik]
 *   wspólne: [--korzen folder] [--nazwa opis] [--zapis plik]
 *
 * sceny: szybkie auto na okrążeniu pomiarowym dogania wolne w wybranym miejscu toru. Ten sam przejazd liczy się drugi raz
 * na pustym torze, więc różnica to czysta strata na mijaniu.
 * seria: pełne Q1, Q2 i Q3 dziesięciu aut. tempo: tempo wszystkich prób (mixed: pierwszy sektor normalnie, reszta atak).
 * ruch „nie”: te same przejazdy, ale nikt nikogo nie widzi, więc widać, ile czasu zabiera ruch, a ile samo tempo.
 */
import { appendFileSync, existsSync, readFileSync, writeSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import type { QualiSession } from '../src/sim/quali.ts';
import type { Race } from '../src/sim/race.ts';

const args = process.argv.slice(2);
const what = args[0] ?? 'sceny';
const opt = (name: string, usual: string): string => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? usual : (args[at + 1] ?? usual);
};
const many = (name: string, usual: string): string[] => opt(name, usual).split(',');
const root = resolve(opt('korzen', '.'));
const label = opt('nazwa', 'teraz');

interface SceneJob {
  readonly job: 'scena';
  readonly track: string;
  readonly weather: string;
  /** Gdzie jest wolne auto na początku (m), a szybkie jedzie gap sekund za nim. */
  readonly meet: number;
  readonly fast: number;
  readonly slow: number;
  readonly seed: number;
  /** O ile sekund szybki jest za wolnym na początku. */
  readonly gap: number;
}
interface SeriesJob {
  readonly job: 'seria';
  readonly track: string;
  readonly weather: string;
  readonly tempo: string;
  readonly traffic: string;
  readonly seed: number;
}
type Job = SceneJob | SeriesJob;
type Line = Job & { readonly id: string; readonly label: string; readonly out: Record<string, unknown> };
const idOf = (j: Job): string => [label, ...Object.values(j)].join(' ');

/** To, do czego narzędzie zagląda w sesji. */
type Inside = Pick<QualiSession, 'state' | 'sight' | 'crossed' | 'after'> & {
  start(i: number, time: number): void;
  finish(...a: unknown[]): void;
  place(car: Race['cars'][number], distance: number, lateral: number, speed: number): void;
};

async function runner(): Promise<(job: Job) => Record<string, unknown>> {
  const load = <T>(path: string): Promise<T> => import(pathToFileURL(`${root}/${path}`).href) as Promise<T>;
  const { Race } = await load<typeof import('../src/sim/race.ts')>('src/sim/race.ts');
  const setup = await load<typeof import('../src/sim/setup.ts')>('src/sim/setup.ts');
  const quali = await load<typeof import('../src/sim/quali.ts')>('src/sim/quali.ts');
  const { trackInfo, sample } = await load<typeof import('../src/sim/track.ts')>('src/sim/track.ts');
  const { lapClock, secondsBetween, speedAt } =
    await load<typeof import('../src/sim/pit/clock.ts')>('src/sim/pit/clock.ts');
  const { roadTempo } = await load<typeof import('../src/sim/profile.ts')>('src/sim/profile.ts');
  const { NOTEBOOK } = await load<typeof import('../src/sim/battle/skills.ts')>('src/sim/battle/skills.ts');
  const cooling = ('STAGES' in quali ? 'cool' : 'slow') as never;

  const open = (track: string, weather: string, cars: number, seed: number): Race => {
    const { lap, laps } = trackInfo(track);
    const chosen = { ...setup.DEFAULT_SETUP, track, weather, cars, laps: 10 } as Parameters<
      typeof setup.setupConfig
    >[0];
    return new Race(
      setup.setupConfig(chosen, seed, new Set(), undefined, {
        session: quali.sessionRules('quali', lap, cars),
        ...{ tyreLaps: laps, skyLaps: 14 },
      }),
    );
  };

  /** Jeden dojazd: szybkie auta co 3 s, wolne co 45 m. Zwraca przebieg pierwszego szybkiego i wolnego. */
  const drive = (j: SceneJob, traffic: boolean) => {
    const race = open(j.track, j.weather, 10, j.seed);
    race.advance();
    const { track, cars } = race;
    const session = race.session as unknown as Inside;
    const { runners } = session.state;
    const clocks = {
      fast: lapClock(track, roadTempo(track, 'attack')),
      slow: lapClock(track, roadTempo(track, 'save')),
    };
    const back = (clock: typeof clocks.fast, from: number, seconds: number): number => {
      let s = from;
      while (secondsBetween(track, clock, s, from) < seconds) s -= 5;
      return s;
    };
    const base = track.length * 2;
    const put = (i: number, s: number, clock: typeof clocks.fast): void => {
      session.place(cars[i]!, base + s, sample(track, track.lineLat, base + s), speedAt(track, clock, s) * 0.97);
      (session as unknown as { host: { reset(i: number, side: number): void } }).host.reset(i, 1);
      cars[i]!.tyres = { ...cars[i]!.tyres, temperature: 80, fittedAt: cars[i]!.distance };
    };
    runners.forEach((r) => Object.assign(r, { stage: 'done', go: null, auto: false }));
    const fast = Array.from({ length: j.fast }, (_, k) => k);
    const slow = Array.from({ length: traffic ? j.slow : 0 }, (_, k) => j.fast + k);
    for (const i of fast) {
      put(i, back(clocks.fast, j.meet, j.gap + i * 3), clocks.fast);
      session.start(i, race.time);
    }
    slow.forEach((i, k) => {
      put(i, j.meet + k * 45, clocks.slow);
      runners[i]!.stage = cooling;
    });
    const start = session.start.bind(session);
    session.start = (i, time) => {
      if (fast.includes(i)) start(i, time);
    };
    session.finish = (...a) => start(a[0] as number, race.time);
    // w scenie szybki po mecie od razu zaczyna następną próbę, więc zachowuje pierwszeństwo także za linią
    Object.assign(session, { goesOn: (i: number) => fast.includes(i) });
    session.state.start = race.time + 200;
    const first = cars[0]!;
    const last = cars[fast.at(-1)!]!;
    const from = first.distance;
    const end = base + j.meet + 6000;
    const path: Array<readonly [number, number, number]> = [];
    let [cut, contacts, wide, least, switches, off, stop] = [0, 0, 0, 99, 0, 0, 99];
    const sides = slow.map(() => 0);
    const passed: Array<number | null> = fast.map(() => null);
    const times: Array<number | null> = fast.map(() => null);
    NOTEBOOK.brakes = ({ driverId, rivalId, force }) => {
      if (driverId === first.driverId && slow.some((i) => cars[i]!.driverId === rivalId)) cut += force / 60;
    };
    const began = race.step;
    while (times.some((t) => t === null) && race.step < began + 60 * 270) {
      race.advance();
      fast.forEach((i) => {
        if (times[i] === null && cars[i]!.distance >= end) times[i] = race.time;
        if (passed[i] === null && slow.every((k) => cars[k]!.distance < cars[i]!.distance - 5.4))
          passed[i] = cars[i]!.distance - base;
      });
      if (process.env['SLAD'] && traffic && (race.step - began) % 15 === 0) {
        const say = (i: number): string => {
          const c = cars[i]!;
          const line = sample(track, track.lineLat, c.distance);
          const { way } = runners[i]! as { way?: { side: number; ease: number; hurry: boolean; until: number } | null };
          return `${Math.round(c.distance - base)} v${c.speed.toFixed(0)} bok${c.lateral.toFixed(1)}(${line.toFixed(1)}) L${c.lane} ${c.mode}${c.held ? ' trzyma' : ''}${way ? ` [${way.side} ${way.ease.toFixed(2)}${way.hurry ? ' szybciej' : ''} do ${Math.round(way.until - base)}]` : ''}`;
        };
        const text = [...fast, ...slow].map(say).join('  |  ');
        writeSync(1, `${((race.step - began) / 60).toFixed(2)} ${text}\n`);
        for (const e of race.events.slice(-3))
          if (e.step > race.step - 15) writeSync(1, `    ${e.kind} ${e.driverId} ${e.rivalId} ${e.reason}\n`);
      }
      if (first.distance < end) path.push([first.distance, first.lateral, first.speed]);
      slow.forEach((i, k) => {
        const c = cars[i]!;
        if (last.distance > c.distance + 60) return;
        stop = Math.min(stop, c.speed);
        off = Math.max(off, Math.abs(c.lateral) - track.halfWidth);
        for (const f of fast) {
          const o = cars[f]!;
          if (Math.abs(o.distance - c.distance) < 5.4) least = Math.min(least, Math.abs(o.lateral - c.lateral) - 2);
        }
        const aside = c.lateral - sample(track, track.lineLat, c.distance);
        // zmiana strony liczy się tylko wtedy, gdy ktoś szybki jest tuż za wolnym
        const chased = fast.some((f) => c.distance - cars[f]!.distance < 90 && c.distance > cars[f]!.distance);
        if (!chased) sides[k] = 0;
        else if (Math.abs(aside) > 2.4) {
          const side = Math.sign(aside);
          if (sides[k] !== 0 && side !== sides[k]) switches++;
          sides[k] = side;
        }
      });
    }
    NOTEBOOK.brakes = null;
    contacts = race.events.filter((e) => e.kind === 'contact').length;
    wide = race.events.filter((e) => e.kind === 'limits' && slow.some((i) => cars[i]!.driverId === e.driverId)).length;
    const spins = race.events.filter((e) => e.kind === 'spin').length;
    return { path, times, from, cut, contacts, wide, least, switches, off, stop, passed, spins };
  };

  const scene = (j: SceneJob): Record<string, unknown> => {
    const alone = drive(j, false);
    const met = drive(j, true);
    let k = 0;
    let aside = 0;
    let slower = 0;
    for (const [s, lat, v] of met.path) {
      while (k < alone.path.length - 1 && alone.path[k]![0] < s) k++;
      aside = Math.max(aside, Math.abs(alone.path[k]![1] - lat));
      slower = Math.max(slower, alone.path[k]![2] - v);
    }
    const lost = met.times.map((t, i) =>
      t === null || alone.times[i] === null ? null : +(t - alone.times[i]!).toFixed(3),
    );
    const { cut, contacts, wide, least, switches, off, stop, passed, spins } = met;
    return {
      ...{
        lost,
        aside: +aside.toFixed(2),
        cut: +cut.toFixed(2),
        slower: +slower.toFixed(1),
        contacts,
        wide,
        switches,
        spins,
      },
      ...{ least: +least.toFixed(2), off: +off.toFixed(2), stop: +stop.toFixed(1) },
      passed: passed.map((p) => (p === null ? null : Math.round(p - j.meet))),
    };
  };

  const series = (j: SeriesJob): Record<string, unknown> => {
    const race = open(j.track, j.weather, 10, j.seed);
    const session = race.session as unknown as Inside;
    const { cars } = race;
    const { runners } = session.state;
    if (j.traffic === 'nie') {
      let ghost = false;
      const { crossed, after } = session;
      Object.defineProperty(session, 'apart', { get: () => ghost });
      session.sight = (road, i) => {
        ghost = true;
        return [road.find((s) => s.driverId === cars[i]!.driverId) ?? road[0]!];
      };
      session.crossed = (...a) => ((ghost = false), crossed.apply(session, a));
      session.after = (...a) => ((ghost = false), after.apply(session, a));
      Object.assign(session, { clear: () => true, yields: () => false });
    }
    const rows: unknown[] = [];
    const seen = runners.map(() => 0);
    const starts: Record<string, unknown>[] = runners.map(() => ({}));
    const held = runners.map(() => 0);
    let part = 0;
    const leaves: number[][] = [[], [], []];
    const stage = runners.map(() => 'garage');
    let steps = 0;
    while (race.phase !== 'finished' && steps++ < 60 * 60 * 40) {
      race.advance();
      const { state } = session;
      if (state.part !== part) {
        part = state.part;
        seen.fill(0);
      }
      state.runners.forEach((r, i) => {
        const car = cars[i]!;
        if (r.stage === 'out' && stage[i] === 'garage') leaves[part]!.push(+(race.time - state.start).toFixed(1));
        if (r.stage === 'timed') {
          if (stage[i] !== 'timed' || r.attempts.length > seen[i]!) {
            starts[i] = {
              temp: +car.tyres.temperature.toFixed(1),
              wear: +car.tyres.wear.toFixed(3),
              energy: +car.energy.toFixed(2),
            };
            held[i] = 0;
          }
          if (car.held) held[i]! += 1 / 60;
          // „normal@prz”: tempo tylko jednego kierowcy, a reszta stawki jedzie po swojemu
          const [tempo, only] = j.tempo.split('@');
          if (tempo !== 'auto' && (!only || only === car.driverId))
            car.tempo = tempo === 'mixed' ? (car.sectors.length ? 'attack' : 'normal') : (tempo as 'attack');
        }
        while (r.attempts.length > seen[i]!) {
          const a = r.attempts[seen[i]!++]!;
          rows.push({
            ...{ who: car.driverId, part, n: seen[i], time: a.time, sectors: a.sectors.map((s) => +s.toFixed(3)) },
            ...{
              why: a.why,
              held: +held[i]!.toFixed(1),
              end: +car.tyres.temperature.toFixed(1),
              left: +car.energy.toFixed(2),
            },
            ...starts[i],
          });
        }
        stage[i] = r.stage;
      });
    }
    const { state } = session;
    const count = (kind: string): number => race.events.filter((e) => e.kind === kind).length;
    return {
      done: race.phase === 'finished',
      rows,
      tables: state.results.map((t) => t.map((r) => [r.driverId, r.best?.time ?? null, r.through, r.note])),
      drops: state.drops.map((d) => d.reason),
      leaves,
      events: Object.fromEntries(
        ['contact', 'spin', 'wide', 'lockup', 'limits', 'impeding', 'lap-spoiled', 'run-late', 'out'].map((k) => [
          k,
          count(k),
        ]),
      ),
    };
  };
  return (job) => (job.job === 'scena' ? scene(job) : series(job));
}

const n = (v: number, digits = 2): string => (Number.isFinite(v) ? v.toFixed(digits).replace('.', ',') : '–');
const at = (values: readonly number[], part = 0.5): number =>
  values.length ? [...values].sort((a, b) => a - b)[Math.round((values.length - 1) * part)]! : NaN;
const table = (head: readonly string[], rows: ReadonlyArray<readonly (string | number)[]>): void =>
  console.log([head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n');
const groups = (lines: readonly Line[], keyOf: (l: Line) => string): Array<[string, Line[]]> =>
  [...new Set(lines.map(keyOf))].map((k) => [k, lines.filter((l) => keyOf(l) === k)]);

function report(all: readonly Line[]): void {
  const scenes = all.filter((l) => l.job === 'scena');
  if (scenes.length) {
    const rows = groups(
      scenes,
      (l) => `${l.track} | ${l.weather} | ${(l as SceneJob).fast}+${(l as SceneJob).slow} | ${l.label}`,
    );
    table(
      [
        'tor',
        'pogoda',
        'szybkie+wolne',
        'wersja',
        'spotkania',
        'strata s: mediana / 75% / 90% / najw.',
        'do 0,10 s',
        'najw. ubytek prędkości m/s',
        'odchylenie od linii m',
        'najmniejszy odstęp m',
        'kontakty',
        'zmiany strony',
        'poza torem',
        'najwolniej m/s',
      ],
      rows.map(([key, own]) => {
        const o = own.map(
          (l) =>
            l.out as {
              lost: Array<number | null>;
              aside: number;
              slower: number;
              contacts: number;
              least: number;
              switches: number;
              wide: number;
              stop: number;
            },
        );
        const lost = o.flatMap((x) => x.lost.map((v) => v ?? 30));
        return [
          ...key.split(' | '),
          own.length,
          [0.5, 0.75, 0.9, 1].map((p) => n(at(lost, p))).join(' / '),
          `${Math.round((100 * lost.filter((v) => v <= 0.1).length) / lost.length)}%`,
          ...[n(at(o.map((x) => x.slower)), 1), n(at(o.map((x) => x.aside)), 1), n(Math.min(...o.map((x) => x.least)))],
          ...[
            o.reduce((s, x) => s + x.contacts, 0),
            o.reduce((s, x) => s + x.switches, 0),
            o.reduce((s, x) => s + x.wide, 0),
          ],
          n(Math.min(...o.map((x) => x.stop)), 0),
        ];
      }),
    );
  }
  const runs = all.filter((l) => l.job === 'seria');
  if (!runs.length) return;
  interface Row {
    who: string;
    part: number;
    n: number;
    time: number;
    sectors: number[];
    why: string;
    held: number;
    temp: number;
  }
  interface Out {
    rows: Row[];
    tables: Array<Array<[string, number | null, boolean, string]>>;
    events: Record<string, number>;
    drops: string[];
    done: boolean;
  }
  const outOf = (l: Line): Out => l.out as unknown as Out;
  table(
    [
      'tor',
      'pogoda',
      'tempo',
      'ruch',
      'wersja',
      'sesje',
      'mediana ważnej próby s',
      'S1',
      'S2',
      'S3',
      '10% najszybszych s',
      'próby',
      'ważne',
      'błędy na próbę',
      'przytrzymane próby',
      'blokowania',
      'kontakty',
      'bez czasu w części',
      'opony na starcie próby °C',
    ],
    groups(runs, (l) => {
      const j = l as SeriesJob;
      return [j.track, j.weather, j.tempo, j.traffic, l.label].join(' | ');
    }).map(([key, own]) => {
      const rows = own.flatMap((l) => outOf(l).rows);
      const good = rows.filter((r) => !r.why);
      const sum = (kind: string): number => own.reduce((s, l) => s + (outOf(l).events[kind] ?? 0), 0);
      const empty = own.reduce(
        (s, l) =>
          s +
          outOf(l)
            .tables.flat()
            .filter((r) => r[1] === null).length,
        0,
      );
      return [
        ...key.split(' | '),
        own.length,
        n(at(good.map((r) => r.time)), 3),
        ...[0, 1, 2].map((k) => n(at(good.map((r) => r.sectors[k]!)), 3)),
        n(
          at(
            good.map((r) => r.time),
            0.1,
          ),
          3,
        ),
        rows.length,
        `${n((100 * good.length) / rows.length, 1)}%`,
        n((sum('lockup') + sum('wide') + sum('spin')) / rows.length, 3),
        `${n((100 * rows.filter((r) => r.held > 0.5).length) / rows.length, 1)}%`,
        sum('impeding'),
        sum('contact'),
        empty,
        n(at(rows.map((r) => r.temp)), 0),
      ];
    }),
  );
}

const read = (file: string): Line[] =>
  file && existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((text) => JSON.parse(text) as Line)
    : [];

if (!isMainThread) {
  const run = await runner();
  parentPort!.on('message', (job: Job) => parentPort!.postMessage({ ...job, id: idOf(job), label, out: run(job) }));
  parentPort!.postMessage(null);
} else if (what === 'raport') report(many('zapis', '').flatMap(read));
else {
  const { trackInfo, getTrack } = await import('../src/sim/track.ts');
  void trackInfo;
  const [from, to = from] = opt('ziarna', what === 'seria' ? '0-29' : '1')
    .split('-')
    .map(Number) as [number, number?];
  const seeds = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const jobs = seeds.flatMap((seed) =>
    many('tor', 'monza').flatMap((track) =>
      many('pogoda', 'dry').flatMap((weather): Job[] => {
        if (what === 'seria')
          return many('tempo', 'attack').flatMap((tempo) =>
            many('ruch', 'tak').map((traffic) => ({ job: 'seria', track, weather, tempo, traffic, seed })),
          );
        const { length } = getTrack(track);
        const step = Number(opt('co', '250'));
        const [low, high] = [Number(opt('od', '0')), Math.min(Number(opt('do', '99999')), length)];
        const out: Job[] = [];
        for (const gap of many('odstep', '1,2').map(Number))
          for (let meet = low; meet < high || meet === low; meet += step)
            out.push({
              ...{ job: 'scena', track, weather, meet, seed },
              ...{ fast: Number(opt('szybkie', '1')), slow: Number(opt('wolne', '1')), gap },
            });
        return out;
      }),
    ),
  );
  const file = opt('zapis', '');
  const known = new Map(read(file).map((l) => [l.id, l]));
  const queue = jobs.filter((j) => !known.has(idOf(j)));
  const workers = Math.min(Number(process.env['PROCESY'] ?? availableParallelism()), queue.length);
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
  const lines = jobs.flatMap((j) => known.get(idOf(j)) ?? []);
  if (args.includes('--wiersze'))
    for (const l of lines) console.log((l as SceneJob).track, (l as SceneJob).meet, JSON.stringify(l.out));
  report(lines);
}
