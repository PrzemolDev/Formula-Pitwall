/**
 * Stawka za Safety Carem: ten sam wypadek i ta sama grupa z dogrzewaniem opon i bez niego.
 *
 *   npm run kolejka-sc -- [--tor monza] [--ulewa] [--zapis wyniki.jsonl] [--przebieg]
 *
 * Mierzy odstępy, kontakty, zmiany kolejności, opony przy restarcie oraz powody, z których serie się nie zaczęły albo
 * zostały przerwane. --przebieg wypisuje kolejne zmiany zachowania każdego kierowcy.
 */
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NOTEBOOK, WITHOUT, type ColumnNote } from '../src/sim/battle/skills.ts';
import type { Persona } from '../src/sim/battle/traits.ts';
import { Race } from '../src/sim/race.ts';
import { sample } from '../src/sim/track.ts';
import { tyreGrip } from '../src/sim/tyres.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { bodyGap } from './poscig.ts';

export interface ColumnJob {
  readonly track: string;
  readonly weather: 'dry' | 'rain';
  readonly seed: number;
  readonly warming: boolean;
  /** Ile aut jedzie za Safety Carem. */
  readonly cars?: number;
}

const PERSONAS: readonly Persona[] = ['balanced', 'aggressive', 'patient', 'defender'];
const ids = ['ala', 'bob', 'cel', 'dan', 'ewa', 'fil', 'gus', 'hen', 'iga', 'jan', 'kai', 'leo'];

export function columnRace({ track, weather, seed, cars = 4 }: Omit<ColumnJob, 'warming'>): Race {
  const config: RaceConfig = {
    ...{ trackId: track, laps: 12, seed, weather },
    grid: [
      ...Array.from({ length: cars }, (_, slot) => ({
        ...{ driverId: ids[slot]!, slot, pace: 1.003 - slot * 0.0008, tempo: 'normal' as const },
        persona: PERSONAS[(slot + seed) % 4]!,
      })),
      { driverId: 'wrak', slot: cars, pace: 0.99, tempo: 'normal' },
    ],
  };
  return new Race(config);
}

/** Rozbija auto na linii jazdy: służby muszą wejść na tor, więc wyjeżdża Safety Car. */
export function crash(race: Race, id = 'wrak'): void {
  const car = race.car(id);
  const lateral = sample(race.track, race.track.lineLat, car.distance);
  const side = lateral > 0 ? 1 : -1;
  const trouble = {
    ...{ kind: 'spin', cause: 'burst', since: race.time, side, from: lateral, entry: 0, push: 0 },
    ...{ zone: 0, ahead: [], yaw: 1, turning: null },
  };
  Object.assign(car, { trouble, burst: null, box: null, speed: 0, acceleration: 0, lateralSpeed: 0, lateral });
  car.out = { at: race.time, corner: 'próba', hit: 9, cleared: false };
}

export function columnRun(job: ColumnJob, onStep?: (race: Race) => void) {
  const notes: ColumnNote[] = [];
  WITHOUT.clear();
  if (!job.warming) WITHOUT.set('column', new Set(ids));
  const listener = NOTEBOOK.column;
  NOTEBOOK.column = (n) => notes.push(n);
  try {
    const race = columnRace(job);
    const { length } = race.track;
    // rozjechana stawka po okrążeniu z kawałkiem
    while (race.car('wrak').distance < length * (1.15 + (job.seed % 5) * 0.12)) race.advance();
    crash(race);
    const cars = race.cars.filter((c) => c.driverId !== 'wrak');
    const from = race.events.length;
    const phase = () => race.control!.state.phase;
    const column = new Map(cars.map((c) => [c.driverId, { sway: 0, hard: 0, brake: 0 }]));
    let [least, moved, steps, order] = [Infinity, 0, 0, ''];
    let joined = false;
    let green: { time: number; cars: { id: string; temperature: number; wear: number; grip: number }[] } | null = null;
    while (race.time < 900 && (!green || race.time < green.time + 12) && race.phase !== 'finished') {
      race.advance();
      onStep?.(race);
      const now = phase();
      if (now === 'none' && !joined) continue;
      if (now !== 'none') joined = true;
      if (race.control!.state.caughtAt !== null || now === 'sc-in') {
        steps++;
        for (const c of cars) {
          const known = column.get(c.driverId)!;
          if (Math.abs(c.lateralSpeed) > 0.4) known.sway++;
          if (c.acceleration < -15) known.hard++;
          if (c.acceleration < known.brake) known.brake = c.acceleration;
        }
        // kolejność przed zieloną flagą nie może się zmienić
        const line = [...cars]
          .filter((c) => !c.pit)
          .sort((a, b) => b.distance - a.distance)
          .map((c) => c.driverId)
          .join(' ');
        if (order && line !== order) moved++;
        order = line;
      }
      if (joined)
        for (const [k, a] of cars.entries())
          for (const b of cars.slice(k + 1)) if (!a.pit && !b.pit) least = Math.min(least, bodyGap(a, b, length));
      if (now === 'none' && !green)
        green = {
          time: race.time,
          cars: cars.map((c) => ({
            id: c.driverId,
            ...{ temperature: c.tyres.temperature, wear: c.tyres.wear, grip: tyreGrip(c.tyres) },
          })),
        };
    }
    const events = race.events.slice(from).filter((e) => e.driverId !== 'wrak' && e.rivalId !== 'wrak');
    return {
      ...job,
      ...{ least, moved, green, notes, steps },
      contacts: events.filter((e) => e.kind === 'contact').length,
      givebacks: events.filter((e) => e.kind === 'giveback').length,
      drivers: Object.fromEntries(column),
      race,
    };
  } finally {
    NOTEBOOK.column = listener;
    WITHOUT.clear();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name: string): string | undefined => {
    const at = args.indexOf(`--${name}`);
    return at < 0 ? undefined : args[at + 1];
  };
  const tracks = option('tor') ? [option('tor')!] : ['monza', 'spielberg', 'monaco'];
  const weather = args.includes('--ulewa') ? 'rain' : 'dry';
  const file = option('zapis');
  for (const track of tracks)
    for (const seed of Array.from({ length: Number(option('ile') ?? 3) }, (_, k) => k + 1))
      for (const warming of [false, true]) {
        const {
          race: _,
          notes,
          ...run
        } = columnRun({ track, weather, seed, warming, cars: Number(option('auta') ?? 4) });
        const mean = (f: (c: { temperature: number; wear: number; grip: number }) => number): string =>
          (run.green!.cars.reduce((a, c) => a + f(c), 0) / run.green!.cars.length).toFixed(3);
        const starts = notes.filter((n) => n.phase === 'sway').length;
        const why = new Map<string, number>();
        for (const n of notes) if (n.why) why.set(n.why, (why.get(n.why) ?? 0) + 1);
        console.log(
          `${track} ${weather} ${seed} ${warming ? 'z dogrzewaniem ' : 'bez dogrzewania'} odstęp ${run.least.toFixed(2)} m, kontakty ${run.contacts}, zmiany kolejności ${run.moved}, serie ${starts}, opony ${mean((c) => c.temperature)} °C, kondycja ${mean((c) => c.wear)}, przyczepność ${mean((c) => c.grip)}, hamowanie ${Math.min(...Object.values(run.drivers).map((d) => d.brake)).toFixed(1)}, mocne hamowanie ${(Object.values(run.drivers).reduce((a, d) => a + d.hard, 0) / 60).toFixed(1)} s`,
        );
        if (starts) console.log('   ', [...why].map(([k, n]) => `${k}: ${n}`).join(', '));
        if (args.includes('--przebieg') && warming)
          for (const n of notes) console.log(`    ${n.time.toFixed(1)} ${n.driverId} ${n.phase} ${n.why}`);
        if (file) appendFileSync(file, `${JSON.stringify({ ...run, notes })}\n`);
      }
}
