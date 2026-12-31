/**
 * Scena walki: kilka aut w pełnym biegu na wybranym torze, przed wybraną strefą hamowania, każde ze swoim odstępem,
 * stroną jezdni i tempem. Stan początkowy pochodzi z samotnego okrążenia. Służy testom i pomiarom.
 */
import { brakingZones } from '../src/sim/corners.ts';
import { DT, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import type { CarState, GridEntry, RaceConfig } from '../src/sim/types.ts';
import { inMotion } from './poscig.ts';

export interface Placed {
  readonly id: string;
  /** Sekundy za pierwszym autem sceny. */
  readonly back: number;
  /** Położenie w poprzek jezdni zamiast tego z samotnego okrążenia (m). */
  readonly lateral?: number;
  /** Mnożnik prędkości na początku. */
  readonly faster?: number;
  readonly tempo?: Tempo;
  readonly pace?: number;
  readonly entry?: Partial<GridEntry>;
}
export interface Scene {
  readonly track: string;
  /** Numer strefy hamowania i ile sekund przed nią zaczyna pierwsze auto. */
  readonly zone: number;
  readonly before: number;
  readonly cars: readonly Placed[];
  readonly config?: Partial<RaceConfig>;
}

type State = Pick<CarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration' | 'tyres'>;
const laps = new Map<string, State[]>();
function solo(track: string, weather: 'dry' | 'rain'): State[] {
  const key = track + weather;
  const known = laps.get(key);
  if (known) return known;
  const grid = [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' as const }];
  const race = new Race({ trackId: track, laps: 3, weather, grid });
  const car = race.car('solo');
  const out: State[] = [];
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    const { distance, lateral, lateralSpeed, speed, acceleration, tyres } = car;
    out.push({ distance, lateral, lateralSpeed, speed, acceleration, tyres });
  }
  laps.set(key, out);
  return out;
}

/** Najmniejszy odstęp między nadwoziami w tej chwili; ujemny oznacza nałożenie. */
export function closest(race: Race): number {
  let least = Infinity;
  for (const [i, a] of race.cars.entries())
    for (const b of race.cars.slice(i + 1))
      if (!a.pit && !b.pit)
        least = Math.min(least, Math.max(Math.abs(a.distance - b.distance) - 5.4, Math.abs(a.lateral - b.lateral) - 2));
  return least;
}

export interface Staged {
  readonly race: Race;
  readonly config: RaceConfig;
  readonly zone: ReturnType<typeof brakingZones>[number];
  /** Położenie, od którego liczą się metry strefy (początek okrążenia sceny). */
  readonly from: number;
}

export function stage({ track, zone: index, before, cars, config: x }: Scene): Staged {
  const config: RaceConfig = {
    ...{ trackId: track, laps: 9, drs: 'off', contacts: 'full', seed: 1 },
    grid: cars.map(({ id, tempo = 'normal', pace = 1, entry }, slot) => ({
      ...{ driverId: id, slot, pace, tempo },
      ...entry,
    })),
    ...x,
  };
  const race = new Race(config);
  const zone = brakingZones(race.track)[index]!;
  const history = solo(track, config.weather === 'rain' ? 'rain' : 'dry');
  const { length } = race.track;
  const at = history.findIndex((s) => s.distance >= length + zone.brake) - Math.round(before / DT);
  inMotion(
    race,
    new Map(
      cars.map(({ id, back, lateral, faster = 1 }) => {
        const s = history[at - Math.round(back / DT)]!;
        return [id, { ...s, speed: s.speed * faster, lateral: lateral ?? s.lateral }];
      }),
    ),
  );
  return { race, config, zone, from: length };
}

/** Jedzie, aż pierwsze auto minie to miejsce okrążenia sceny (m), i podaje najmniejszy odstęp po drodze. */
export function until({ race, from }: Staged, metres: number, watch?: (race: Race) => void): number {
  let least = Infinity;
  while (race.phase !== 'finished' && !race.cars.every((c) => c.out || c.distance >= from + metres)) {
    race.advance();
    least = Math.min(least, closest(race));
    watch?.(race);
  }
  return least;
}
