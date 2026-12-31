/**
 * Pierwsza strefa hamowania po starcie: gdzie grupa traci do lidera i ile z tego to walka, a ile sam start z dalszego pola.
 * Każde auto najpierw jedzie samo ze swojego pola, więc strata z próby jest liczona ponad tę, którą daje samo pole.
 *
 *   npm run poczatek -- [--tor monza] [--okr 3] [--obsada rowne|gra|atak] [--proba grupa|para|spokojna-para|bez-ataku|kolejka]
 *                       [--ziarna 0-9] [--pogoda dry|rain] [--zapis plik] [--cicho]
 *
 * rowne: te same osiągi i tempo Normalnie; gra: ustawienia z gry; atak: pierwszy Normalnie, a reszta Atakuj.
 * bez-ataku to próba diagnostyczna: do wyjścia z pierwszej strefy nikt nie zaczyna ataku, ale kontaktu unika jak zwykle.
 * kolejka: to samo aż do mety.
 */
import { appendFileSync } from 'node:fs';
import { NOTEBOOK, WITHOUT, type Skill } from '../src/sim/battle/skills.ts';
import { zoneAhead } from '../src/sim/corners.ts';
import { DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import type { GridEntry, RaceConfig } from '../src/sim/types.ts';

const args = process.argv.slice(2);
const option = (name: string, usual: string): string => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? usual : (args[at + 1] ?? usual);
};
const trackId = option('tor', 'monza');
const laps = Number(option('okr', '3'));
const cast = option('obsada', 'rowne');
const kind = option('proba', 'grupa');
const weather = option('pogoda', 'dry') as 'dry' | 'rain';
const [from = 0, to = from] = option('ziarna', '0-9').split('-').map(Number);
const file = option('zapis', '');
const n = (v: number | null, digits = 2): string => (v === null ? 'brak' : v.toFixed(digits).replace('.', ','));

const track = getTrack(trackId, weather === 'rain');
const L = track.length;
const first = zoneAhead(track, 30);
const next = zoneAhead(track, 30 + first.toExit + 5);
const [brake, turnIn, apex, exit] = [first.toBrake, first.toTurnIn, first.toApex, first.toExit].map((d) => d + 30) as [
  ...[number, number, number, number],
];
const MARKS: ReadonlyArray<readonly [string, number]> = [
  ['hamowanie', brake],
  ['skręt', turnIn],
  ['szczyt', apex],
  ['wyjście', exit],
  ['+100 m', exit + 100],
  ['+300 m', exit + 300],
  ['następne hamowanie', 35 + first.toExit + next.toBrake],
  ['sektor 1', track.sectorEnds[0]],
  ['sektor 2', track.sectorEnds[1]],
  ...Array.from({ length: laps }, (_, k) => [`okr. ${k + 1}`, (k + 1) * L] as const),
];
const AFTER = exit + 300;

interface CarLine {
  readonly id: string;
  readonly slot: number;
  /** Sekundy od świateł do każdego punktu pomiaru. */
  readonly times: number[];
  /** Sekundy hamowania do 300 m za strefą, osobno dla każdego powodu. */
  readonly brakes: Record<string, number>;
  /** Najmniejsza i wyjściowa prędkość (km/h) oraz sekundy od początku hamowania do powrotu na gaz. */
  least: number;
  exit: number;
  gas: number;
  /** Ile razy do 300 m za strefą kierowca hamował od nowa. */
  presses: number;
  /** Zmiany toru jazdy do 300 m za strefą. */
  moves: number;
  finish: number | null;
}

function drive(
  config: RaceConfig,
  calm: boolean,
  always = false,
): { cars: CarLine[]; events: Record<string, number>; leads: number } {
  const race = new Race(config);
  const lines = race.cars.map((_, i): CarLine => ({
    ...{ id: config.grid[i]!.driverId, slot: config.grid[i]!.slot, times: [], brakes: {}, least: 999, exit: 0 },
    ...{ gas: 0, presses: 0, moves: 0, finish: null },
  }));
  const early = (i: number): boolean => race.cars[i]!.distance < AFTER;
  if ('brakes' in NOTEBOOK)
    NOTEBOOK.brakes = ({ driverId, cause }) => {
      const i = race.cars.findIndex((c) => c.driverId === driverId);
      if (early(i)) lines[i]!.brakes[cause] = (lines[i]!.brakes[cause] ?? 0) + DT;
    };
  const all = new Set(race.cars.map((c) => c.driverId));
  if (calm) WITHOUT.set('attack' as Skill, all);
  const before = race.cars.map((c) => ({ distance: c.distance, lane: c.lane, pressed: false, back: false }));
  let leader = '';
  let leads = 0;
  while (!race.over && race.time < 4000) {
    race.advance();
    race.cars.forEach((car, i) => {
      const line = lines[i]!;
      const old = before[i]!;
      const mark = MARKS[line.times.length]?.[1];
      if (mark !== undefined && car.distance >= mark)
        line.times.push(race.time - ((car.distance - mark) / Math.max(car.speed, 1)) * 1);
      if (early(i) && car.distance > 60) {
        line.least = car.distance > brake ? Math.min(line.least, car.speed * 3.6) : line.least;
        if (!line.exit && car.distance >= exit) line.exit = car.speed * 3.6;
        if (car.acceleration < -8 && !old.pressed) {
          line.presses++;
          old.pressed = true;
        } else if (car.acceleration > -3) old.pressed = false;
        // powrót na gaz liczy się dopiero po hamowaniu, które naprawdę zwolniło auto do zakrętu
        if (car.distance > brake && !old.back && car.distance > turnIn && car.acceleration > 2) {
          old.back = true;
          line.gas = race.time - line.times[0]!;
        }
        if (car.lane !== old.lane) line.moves++;
      }
      Object.assign(old, { distance: car.distance, lane: car.lane });
      line.finish = car.finishTime;
    });
    if (calm && !always && race.cars.every((c) => c.distance > exit)) WITHOUT.delete('attack' as Skill);
    if (race.phase === 'racing' && race.step % 30 === 0) {
      const now = race.order()[0]!.driverId;
      if (leader && now !== leader) leads++;
      leader = now;
    }
  }
  WITHOUT.delete('attack' as Skill);
  if ('brakes' in NOTEBOOK) NOTEBOOK.brakes = null;
  const events: Record<string, number> = {};
  for (const { kind: what } of race.events) events[what] = (events[what] ?? 0) + 1;
  return { cars: lines, events, leads };
}

function config(seed: number): RaceConfig {
  const base = setupConfig({ ...DEFAULT_SETUP, cars: 5, track: trackId, laps, weather, stops: 'none' }, seed);
  const size = base.grid.length;
  const grid = base.grid.map((entry, i): GridEntry => {
    // z ziarna na ziarno każde auto przesuwa się o jedno pole
    const slot = (i + seed) % size;
    if (cast === 'gra') return { ...entry, slot };
    const { rival: _, persona: __, ...plain } = entry;
    return {
      ...plain,
      slot,
      pace: 1,
      tyres: weather === 'rain' ? 'W' : 'M',
      tempo: cast === 'atak' && slot ? 'attack' : 'normal',
    };
  });
  if (kind === 'para' || kind === 'spokojna-para')
    return {
      ...base,
      grid: grid
        .filter((g) => g.slot < 2)
        .map((g) => (kind === 'spokojna-para' && g.slot ? { ...g, tempo: 'save' } : g)),
    };
  return { ...base, grid };
}

const alone = new Map<string, number[]>();
/** Ten sam kierowca z tego samego pola, bez nikogo na torze. */
function solo(whole: RaceConfig, entry: GridEntry): number[] {
  const { rival: _, ...plain } = entry;
  const key = `${entry.pace} ${entry.slot} ${entry.tempo} ${entry.tyres}`;
  let times = alone.get(key);
  if (!times) alone.set(key, (times = drive({ ...whole, grid: [plain] }, false).cars[0]!.times));
  return times;
}

interface Row {
  /** Strata aut do lidera w każdym punkcie, w kolejności na torze: razem i ponad to, co daje samo pole. */
  readonly gaps: number[][];
  readonly extra: number[][];
}
const rows: Row[] = [];
const cars: Array<CarLine & { place: number }> = [];
const totals: Record<string, number> = {};
for (let seed = from; seed <= to; seed++) {
  const whole = config(seed);
  const got = drive(whole, kind === 'bez-ataku' || kind === 'kolejka', kind === 'kolejka');
  const free = whole.grid.map((g) => solo(whole, g));
  const gaps = MARKS.map((_, m) => {
    const times = got.cars.map((c) => c.times[m] ?? Infinity).sort((a, b) => a - b);
    return times.map((t) => t - times[0]!);
  });
  const fields = MARKS.map((_, m) => {
    const times = free.map((t) => t[m]!).sort((a, b) => a - b);
    return times.map((t) => t - times[0]!);
  });
  const extra = gaps.map((g, m) => g.map((v, k) => v - fields[m]![k]!));
  rows.push({ gaps, extra });
  const order = [...got.cars].sort((a, b) => (a.times[3] ?? Infinity) - (b.times[3] ?? Infinity));
  for (const c of got.cars) cars.push({ ...c, place: order.indexOf(c) });
  for (const [what, count] of Object.entries(got.events)) totals[what] = (totals[what] ?? 0) + count;
  totals.leads = (totals.leads ?? 0) + got.leads;
  if (file)
    appendFileSync(
      file,
      `${JSON.stringify({ trackId, weather, laps, cast, kind, seed, marks: MARKS.map(([name]) => name), gaps, extra, ...got })}\n`,
    );
}

const middle = (values: number[], part = 0.5): number =>
  [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * part))]!;
if (!args.includes('--cicho')) {
  const size = rows[0]!.gaps[0]!.length;
  const places = Array.from({ length: size - 1 }, (_, k) => k + 1);
  console.log(`${trackId}, ${weather}, ${laps} okr., obsada ${cast}, próba ${kind}, ziarna ${from}-${to}`);
  console.log('Mediana straty do lidera (s); w nawiasie część ponad samą jazdę ze swojego pola.\n');
  console.log(`| punkt | ${places.map((p) => `P${p + 1}`).join(' | ')} |\n|---|${places.map(() => '---|').join('')}`);
  MARKS.forEach(([name], m) => {
    const cells = places.map((p) => {
      const of = (key: 'gaps' | 'extra'): number => middle(rows.map((r) => r[key][m]![p]!));
      return `${n(of('gaps'))} (${of('extra') > 0 ? '+' : ''}${n(of('extra'))})`;
    });
    console.log(`| ${name} | ${cells.join(' | ')} |`);
  });
  console.log(
    '\n| miejsce na wyjściu | hamowanie: powody (s) | naciśnięcia | najwolniej | na wyjściu | powrót na gaz po | zmiany toru |',
  );
  console.log('|---|---|---|---|---|---|---|');
  for (const place of [0, ...places]) {
    const own = cars.filter((c) => c.place === place);
    const mean = (of: (c: CarLine) => number): number => own.reduce((sum, c) => sum + of(c), 0) / own.length;
    const causes = [...new Set(own.flatMap((c) => Object.keys(c.brakes)))]
      .map((c) => [c, mean((o) => o.brakes[c] ?? 0)] as const)
      .sort((a, b) => b[1] - a[1]);
    console.log(
      `| P${place + 1} | ${causes.map(([c, v]) => `${c} ${n(v)}`).join(', ')} | ${n(
        mean((c) => c.presses),
        1,
      )} | ${n(
        mean((c) => c.least),
        0,
      )} km/h | ${n(
        mean((c) => c.exit),
        0,
      )} km/h | ${n(mean((c) => c.gas))} s | ${n(
        mean((c) => c.moves),
        1,
      )} |`,
    );
  }
  console.log(
    `\nZdarzenia razem: ${Object.entries(totals)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
  );
}
