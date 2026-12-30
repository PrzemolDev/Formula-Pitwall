/**
 * Wyjazd z alei obok grupy trzech aut i wolne auto z pękniętą oponą na drodze tej samej grupy: jak mocno ktoś hamuje,
 * ile traci i czy ktokolwiek staje w miejscu. Każdy przejazd jest porównany z takim samym bez wyjeżdżającego auta.
 * Uruchomienie: npm run wyjazd -- [tor] [prób]
 */
import { BURST, GRID } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { around } from '../src/sim/seen.ts';
import type { GridEntry, RaceConfig } from '../src/sim/types.ts';
import { bodyGap } from './poscig.ts';

export interface ExitResult {
  /** Najmocniejsze hamowanie w grupie w pobliżu wyjazdu ponad to, co i tak wymusza tor (m/s²). */
  readonly braking: number;
  /** Największa i średnia strata miejsca w grupie (s) 700 m za wyjazdem. */
  readonly worst: number;
  readonly mean: number;
  /** Najdłuższy czas, w którym auto z grupy jechało wolniej niż 5 m/s. */
  readonly still: number;
  readonly contacts: number;
  /** Najmniejszy odstęp nadwozi na torze (m). */
  readonly gap: number;
  /** Czekanie na stanowisku i miejsce wyjeżdżającego auta w grupie: 0 przed nią, 3 za nią. */
  readonly waited: number;
  readonly joined: number;
}

const entry = (driverId: string, slot: number, box: number, more: Partial<GridEntry> = {}): GridEntry => ({
  ...{ driverId, slot, box, pace: 1, tempo: 'normal' },
  ...more,
});
const GROUP = ['g1', 'g2', 'g3'] as const;

/** Najbliższe dwa ruchy tej samej grupy: raz z autem 'ja', które przeszkadza, a raz bez niego. */
function measure(track: string, shift: number, kind: 'wyjazd' | 'opona'): ExitResult {
  const config = (grid: GridEntry[]): RaceConfig => ({ trackId: track, laps: 3, seed: 3, grid, crew: 'sure' });
  const group = GROUP.map((id, k) => entry(id, shift + k * 2, k + 2));
  const run = (other: boolean) => {
    const me = entry('ja', kind === 'wyjazd' ? 0 : shift - 24, 0);
    const race = new Race(config(other ? [me, ...group] : group));
    const { length } = race.track;
    const exit = race.pits!.lane.exit;
    if (other && kind === 'wyjazd') race.submit({ type: 'pit', step: 0, driverId: 'ja', compound: 'M', lap: 1 });
    const car = other ? race.car('ja') : null;
    const speeds = new Map<string, number[]>(GROUP.map((id) => [id, []]));
    const done = new Map<string, number>();
    let [still, gap] = [0, Infinity];
    const slow = new Map<string, number>();
    while (done.size < 3 && race.time < 400) {
      // tuż przed wyjazdem opona pęka przy małej prędkości, więc auto zostaje na torze i zjeżdża na bok
      if (car && kind === 'opona' && !car.burst && car.distance > length + exit - 60 && car.pits.length === 0) {
        car.speed = Math.min(car.speed, BURST.control - 1);
        car.tyres = { ...car.tyres, wear: 1e-12 };
      }
      race.advance();
      for (const id of GROUP) {
        const c = race.car(id);
        const way = c.distance - length - exit;
        if (way > -500 && way < 700) {
          speeds.get(id)!.push(way, c.speed, c.acceleration);
          slow.set(id, c.speed < 5 ? (slow.get(id) ?? 0) + 1 / 60 : 0);
          still = Math.max(still, slow.get(id)!);
          if (car && !car.pit && Math.abs(around(c.distance, car.distance, length)) < 60)
            gap = Math.min(gap, bodyGap(c, car, length));
        }
        if (way >= 700 && !done.has(id)) done.set(id, race.time);
      }
    }
    return { race, speeds, done, still, gap, car };
  };
  const [clean, busy] = [run(false), run(true)];
  let braking = 0;
  for (const id of GROUP) {
    // hamowanie wymuszone przez tor: najmocniejsze w tym samym miejscu bez przeszkody, z zapasem 60 m
    const base = clean.speeds.get(id)!;
    const now = busy.speeds.get(id)!;
    for (let k = 0; k < now.length; k += 3) {
      let usual = 0;
      for (let j = 0; j < base.length; j += 3)
        if (Math.abs(base[j]! - now[k]!) < 60) usual = Math.min(usual, base[j + 2]!);
      braking = Math.max(braking, usual - now[k + 2]!);
    }
  }
  // auta z grupy ścigają się też między sobą, więc porównuje się kolejne miejsca, a nie te same auta: kto w zamieszaniu
  // wyprzedził kolegę, ten niczego grupie nie zabrał
  const times = (done: ReadonlyMap<string, number>): number[] => [...done.values()].sort((a, b) => a - b);
  const [usual, held] = [times(clean.done), times(busy.done)];
  const lost = held.map((t, k) => t - usual[k]!);
  const { race, car } = busy;
  return {
    braking,
    worst: Math.max(...lost),
    mean: lost.reduce((a, b) => a + b, 0) / 3,
    still: busy.still,
    contacts: race.events.filter((e) => e.kind === 'contact').length,
    gap: busy.gap,
    waited: car!.pits[0]?.hold ?? 0,
    joined: GROUP.filter((id) => race.car(id).distance > car!.distance).length,
  };
}

/** Grupa mija wyjazd w różnych chwilach względem auta z alei: od tuż przed nim do tuż za nim. */
export function exits(track: string, tries: number): ExitResult[] {
  // ile metrów za autem z boksu musi jechać grupa, żeby spotkać je na wyjeździe
  const race = new Race({
    trackId: track,
    laps: 3,
    seed: 3,
    crew: 'sure',
    grid: [entry('ja', 0, 0), entry('g1', 1, 2)],
  });
  race.submit({ type: 'pit', step: 0, driverId: 'ja', compound: 'M', lap: 1 });
  const [ja, g1] = [race.car('ja'), race.car('g1')];
  while (!ja.pits.length) race.advance();
  const behind = (g1.distance - ja.distance) / GRID.spacing;
  return Array.from({ length: tries }, (_, k) =>
    measure(track, Math.round(behind + 1 + ((k - (tries - 1) / 2) * 48) / tries), 'wyjazd'),
  );
}
export const slowCar = (track: string, tries: number): ExitResult[] =>
  Array.from({ length: tries }, (_, k) => measure(track, 30 + k, 'opona'));

if (process.argv[1]?.endsWith('wyjazd.ts')) {
  const [track = 'monza', tries = '12'] = process.argv.slice(2);
  const n = (v: number, d = 1): string => v.toFixed(d).replace('.', ',');
  for (const [name, all] of [
    ['wyjazd z alei obok grupy', exits(track, +tries)],
    ['wolne auto z pękniętą oponą i żółta flaga', slowCar(track, +tries)],
  ] as const) {
    const most = (of: (r: ExitResult) => number): number => Math.max(...all.map(of));
    console.log(
      `${track}, ${name}, ${tries} prób: dodatkowe hamowanie najwyżej ${n(most((r) => r.braking))} m/s², strata najwyżej ` +
        `${n(
          most((r) => r.worst),
          2,
        )} s, średnio ${n(all.reduce((s, r) => s + r.mean, 0) / all.length, 2)} s, ` +
        `postój w miejscu ${n(most((r) => r.still))} s, kontakty ${all.reduce((s, r) => s + r.contacts, 0)}, najmniejszy odstęp ` +
        `${n(Math.min(...all.map((r) => r.gap)), 2)} m, czekał na stanowisku ${all.filter((r) => r.waited > 0).length} razy, ` +
        `wjechał na miejsce ${all.map((r) => r.joined).join('')}`,
    );
  }
}
