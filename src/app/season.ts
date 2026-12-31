/**
 * Sezon na tym komputerze: kalendarz z dostępnych torów, wyniki rund i klasyfikacja. Wynik rundy zapisuje się raz,
 * w jej własnym miejscu, więc odświeżenie strony ani powtórzony wyścig nie przyznają punktów drugi raz.
 */
import { POINTS } from '../rules/points.ts';
import { CAR_CHOICES, type CarCount, type RaceSetup } from '../sim/setup.ts';
import { TRACKS } from '../sim/track.ts';
import type { RaceRecord } from './history.ts';
import { isRecord, load, newId, save } from './storage.ts';

export { POINTS } from '../rules/points.ts';

export interface RoundRow {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly c1: string;
  readonly c2: string;
  readonly points: number;
  readonly out: boolean;
}
export interface Round {
  readonly track: string;
  readonly timeOfDay: RaceSetup['timeOfDay'];
  readonly weather: RaceSetup['weather'];
  /** W kolejności na mecie, po karach. null: runda jeszcze przed nami. */
  readonly result: readonly RoundRow[] | null;
  readonly raceId: string | null;
}
export interface Season {
  readonly id: string;
  readonly name: string;
  readonly at: number;
  readonly laps: number;
  /** Liczba bolidów. Sezony sprzed wersji 0.6.0 jej nie mają i jadą w piątkę, tak jak się zaczęły. */
  readonly cars?: CarCount;
  readonly rounds: readonly Round[];
}
/** Zakończony sezon. */
export interface PastSeason {
  readonly id: string;
  readonly name: string;
  readonly at: number;
  readonly rounds: number;
  readonly champion: string;
  readonly place: number;
  readonly points: number;
}
export interface Career {
  readonly season: Season | null;
  readonly past: readonly PastSeason[];
}
const KEY = 'pitwall-sezon';
const MOST_PAST = 50;

export type Mix = 'always' | 'every' | 'never';
export interface SeasonPlan {
  readonly name: string;
  readonly rounds: number;
  readonly laps: number;
  readonly cars: CarCount;
  /** Rundy nocne, w ulewie i ze zmienną pogodą: wszystkie, co któraś albo żadna. Ulewa ma pierwszeństwo. */
  readonly night: Mix;
  readonly rain: Mix;
  readonly changing: Mix;
}
export const ROUND_CHOICES = [2, 4, 6] as const;

export function newSeason({ name, rounds, laps, cars, night, rain, changing }: SeasonPlan, at: number): Season {
  const has = (mix: Mix, on: boolean): boolean => mix === 'always' || (mix === 'every' && on);
  return {
    id: newId(),
    name: name.trim() || 'Mój sezon',
    at,
    laps,
    cars,
    rounds: Array.from({ length: rounds }, (_, i) => ({
      track: TRACKS[i % TRACKS.length]!.id,
      // przy dwóch torach zwykłe „co druga” dawałoby noc zawsze na tym samym, więc noc zmienia się co cały obieg torów
      timeOfDay: has(night, Math.floor(i / TRACKS.length) % 2 === 1) ? 'night' : 'day',
      weather: has(rain, i % 3 === 2) ? 'rain' : has(changing, i % 2 === 1) ? 'dynamic' : 'dry',
      result: null,
      raceId: null,
    })),
  };
}

/** Ile bolidów jedzie w tym sezonie. */
export const carsIn = ({ cars }: Season): CarCount => cars ?? 5;

/** Numer następnej rundy albo null, gdy wszystkie są za nami. */
export function nextRound({ rounds }: Season): number | null {
  const i = rounds.findIndex((r) => !r.result);
  return i < 0 ? null : i;
}

/** Dopisuje wynik rundy. Druga próba dla tej samej rundy albo tego samego wyścigu nic nie zmienia. */
export function withResult(season: Season, round: number, record: RaceRecord): Season {
  const target = season.rounds[round];
  if (!target || target.result || season.rounds.some((r) => r.raceId === record.id)) return season;
  const result = record.rows.map(({ id, name, number, c1, c2, out }, i): RoundRow => ({
    ...{ id, name, number, c1, c2 },
    out: out !== null,
    points: out === null ? (POINTS[i] ?? 0) : 0,
  }));
  return {
    ...season,
    rounds: season.rounds.map((r, i) => (i === round ? { ...r, result, raceId: record.id } : r)),
  };
}

export interface Standing extends RoundRow {
  /** Miejsca w kolejnych rozegranych rundach. */
  readonly places: ReadonlyArray<{ place: number; out: boolean }>;
}
/** Klasyfikacja: punkty, a przy remisie więcej zwycięstw, drugich miejsc i tak dalej, na końcu lepsza ostatnia runda. */
export function standings({ rounds }: Season): readonly Standing[] {
  const table = new Map<string, Standing>();
  for (const { result } of rounds)
    result?.forEach((row, i) => {
      const old = table.get(row.id);
      const places = [...(old?.places ?? []), { place: i + 1, out: row.out }];
      table.set(row.id, { ...row, points: (old?.points ?? 0) + row.points, places });
    });
  const count = (s: Standing, place: number): number => s.places.filter((p) => !p.out && p.place === place).length;
  return [...table.values()].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    for (let place = 1; place <= table.size; place++) {
      const more = count(b, place) - count(a, place);
      if (more) return more;
    }
    return a.places.at(-1)!.place - b.places.at(-1)!.place;
  });
}

/** Zamyka sezon. Tytuł liczy się tylko po rozegraniu wszystkich rund. */
export function closeSeason({ season, past }: Career, me: string, at: number): Career {
  if (!season) return { season, past };
  const table = standings(season);
  const mine = table.findIndex((r) => r.id === me);
  const full = nextRound(season) === null;
  if (!full || !table.length || past.some((p) => p.id === season.id)) return { season: null, past };
  const entry: PastSeason = {
    ...{ id: season.id, name: season.name, at, rounds: season.rounds.length },
    champion: table[0]!.name,
    place: mine + 1,
    points: table[mine]?.points ?? 0,
  };
  return { season: null, past: [entry, ...past].slice(0, MOST_PAST) };
}
export const titles = ({ past }: Career): number => past.filter((p) => p.place === 1).length;

const text = (v: unknown): v is string => typeof v === 'string' && v.length < 200;
const rowOk = (v: unknown): boolean =>
  isRecord(v) &&
  [v['id'], v['name'], v['c1'], v['c2']].every(text) &&
  [v['number'], v['points']].every(Number.isFinite) &&
  typeof v['out'] === 'boolean';
const roundOk = (v: unknown): boolean =>
  isRecord(v) &&
  TRACKS.some((t) => t.id === v['track']) &&
  ['day', 'night'].includes(String(v['timeOfDay'])) &&
  ['dry', 'rain', 'dynamic'].includes(String(v['weather'])) &&
  (v['raceId'] === null || text(v['raceId'])) &&
  (v['result'] === null || (Array.isArray(v['result']) && v['result'].every(rowOk)));
export function readCareer(v: unknown = load(KEY)): Career {
  if (!isRecord(v)) return { season: null, past: [] };
  const s = v['season'];
  const ok =
    isRecord(s) &&
    [s['id'], s['name']].every(text) &&
    [s['at'], s['laps']].every(Number.isFinite) &&
    [undefined, ...CAR_CHOICES].includes(s['cars'] as undefined) &&
    Array.isArray(s['rounds']) &&
    s['rounds'].length > 0 &&
    s['rounds'].every(roundOk);
  const past = (Array.isArray(v['past']) ? v['past'] : []).filter(
    (p) =>
      isRecord(p) &&
      [p['id'], p['name'], p['champion']].every(text) &&
      [p['at'], p['rounds'], p['place'], p['points']].every(Number.isFinite),
  ) as PastSeason[];
  return { season: ok ? (s as unknown as Season) : null, past };
}
export const saveCareer = (c: Career): boolean => save(KEY, c);
