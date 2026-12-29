/** Dane minimapy, których nie ma w innych polach obrazu gry. Tylko odczyt: niczego nie zmienia w wyścigu. */
import { DT, TEMPO } from '../sim/params.ts';
import { scaled } from '../sim/motion.ts';
import { lapClock, secondsBetween } from '../sim/pit/clock.ts';
import type { PitLane } from '../sim/pit/lane.ts';
import type { Race } from '../sim/race.ts';
import type { CarState } from '../sim/types.ts';
import { safetyCarSpot, type SafetyCarSpot } from './control-view.ts';
import type { PitView } from './pit-view.ts';

export interface MapZone {
  readonly name: string;
  readonly detection: number;
  readonly activation: number;
  readonly end: number;
}

export interface SectorTime {
  /** Ostatni zmierzony czas sektora (s) albo null. */
  readonly last: number | null;
  /** Różnica do własnego najlepszego z wcześniejszych okrążeń: ujemna oznacza poprawę. */
  readonly delta: number | null;
}

export interface MapView {
  /** Strefy DRS tego wyścigu; pusto, gdy dyrekcja wyłączyła system. */
  readonly zones: readonly MapZone[];
  readonly lane: PitLane | null;
  /** Miejsce w alei (m) każdego auta, które w niej jest. */
  readonly inLane: Readonly<Record<string, number>>;
  /** Safety Car, gdy nie stoi na swoim miejscu. */
  readonly safetyCar: SafetyCarSpot | null;
  /** Droga, na którą gracz wróciłby po postoju; null, gdy zjazdu już nie ma. */
  readonly back: number | null;
  readonly sectors: readonly [SectorTime, SectorTime, SectorTime];
}

const NO_ZONES: readonly MapZone[] = [];

/**
 * Pamięć czasów sektorów gracza. Symulacja trzyma tylko sektory bieżącego okrążenia, więc zapisujemy je, zanim znikną.
 * Po powrocie do trwającego wyścigu wcześniejszych okrążeń nie ma i mapa pokazuje kreski.
 */
export class SectorLog {
  private readonly laps: number[][] = [];
  private key = '';

  clear(): void {
    this.laps.length = 0;
  }

  /** race odróżnia kolejne wyścigi w pokoju; powrót do tego samego wyścigu nie kasuje pamięci. */
  read(car: CarState, race: string): void {
    const key = `${race}|${car.driverId}`;
    if (key !== this.key) this.clear();
    this.key = key;
    if (car.lap > 0 && car.finishTime === null) this.laps[car.lap - 1] = [...car.sectors];
    car.lapTimes.forEach((time, k) => {
      const lap = this.laps[k];
      if (lap?.length === 2) lap.push(time - lap[0]! - lap[1]!);
    });
  }

  view(): MapView['sectors'] {
    const one = (k: number): SectorTime => {
      const times = this.laps.flatMap((lap) => (lap?.[k] === undefined ? [] : [lap[k]!]));
      const last = times.pop() ?? null;
      return { last, delta: last === null || !times.length ? null : last - Math.min(...times) };
    };
    return [one(0), one(1), one(2)];
  }
}

/**
 * Miejsce powrotu z boksu: punkt toru, który auto jadące bez postoju mija później o całą szacowaną stratę. Rywale przed
 * tym znakiem będą po wyjeździe z przodu, a za nim z tyłu. W alei znak dochodzi do wyjazdu razem z końcem postoju.
 */
function returnPoint(race: Race, car: CarState, pit: PitView | null): number | null {
  const { pits, track, config } = race;
  const f = pit?.forecast;
  if (!pits || !f || car.finishTime !== null || car.lap === 0) return null;
  const i = race.cars.indexOf(car);
  const clock = lapClock(track, scaled(TEMPO[car.tempo], config.grid[i]!.pace));
  let from = car.distance;
  let behind = f.loss;
  if (car.pit) {
    const { phase, holdFor, entered, stop } = car.pit;
    if (phase === 'out' || holdFor) return null;
    const penalty = stop ? (stop.service - stop.at) * DT : car.penalty;
    const whole = pits.laneTime(i, car.tempo) + f.service + penalty + f.queue;
    behind = whole - (race.step - entered) * DT;
    if (behind <= 0) return null;
    from = Math.round((car.distance - pits.lane.exit) / track.length) * track.length + pits.lane.exit;
  } else if (!f.possible) return null;
  let lo = from - 3 * track.length;
  let hi = from;
  if (secondsBetween(track, clock, lo, from) < behind) return null;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (secondsBetween(track, clock, mid, from) > behind) lo = mid;
    else hi = mid;
  }
  return hi;
}

export function mapView(race: Race, me: string, pit: PitView | null, log: SectorLog): MapView {
  return {
    zones: race.drs.state.enabled ? race.drs.zones : NO_ZONES,
    lane: race.pits?.lane ?? null,
    inLane: Object.fromEntries(race.cars.flatMap((c) => (c.pit ? [[c.driverId, c.pit.u]] : []))),
    safetyCar: safetyCarSpot(race),
    back: returnPoint(race, race.car(me), pit),
    sectors: log.view(),
  };
}
