/**
 * Sezon na tym komputerze: kalendarz z dostępnych torów, wyniki rund i klasyfikacja. Wynik rundy zapisuje się raz,
 * w jej własnym miejscu, więc odświeżenie strony ani powtórzony wyścig nie przyznają punktów drugi raz.
 */
import { POINTS, pointsFor, SPRINT_POINTS } from '../rules/points.ts';
import { CAR_CHOICES, FORMAT_CHOICES, type CarCount, type RaceSetup, type WeekendFormat } from '../sim/setup.ts';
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
  /** Punkty ze sprintu tej rundy i wyścig, z którego pochodzą. */
  readonly sprint?: readonly RoundRow[];
  readonly sprintId?: string;
}
export interface Season {
  readonly id: string;
  readonly name: string;
  readonly at: number;
  readonly laps: number;
  /** Liczba bolidów. Sezony sprzed wersji 0.6.0 jej nie mają i jadą w piątkę, tak jak się zaczęły. */
  readonly cars?: CarCount;
  /** Przebieg każdej rundy. Sezony sprzed wersji 0.7.0 mają sam wyścig. */
  readonly format?: WeekendFormat;
  readonly practice?: boolean;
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
  readonly format: WeekendFormat;
  readonly practice: boolean;
  /** Rundy nocne, w ulewie i ze zmienną pogodą: wszystkie, co któraś albo żadna. Ulewa ma pierwszeństwo. */
  readonly night: Mix;
  readonly rain: Mix;
  readonly changing: Mix;
}
export const ROUND_CHOICES = [2, 4, 6] as const;

export function newSeason(plan: SeasonPlan, at: number): Season {
  const { name, rounds, laps, cars, format, practice, night, rain, changing } = plan;
  const has = (mix: Mix, on: boolean): boolean => mix === 'always' || (mix === 'every' && on);
  return {
    id: newId(),
    name: name.trim() || 'Mój sezon',
    at,
    laps,
    cars,
    ...{ format, practice },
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
  return replaced(season, round, { result: rowsOf(record, POINTS), raceId: record.id });
}
/** Dopisuje punkty ze sprintu tej rundy, też najwyżej raz. */
export function withSprint(season: Season, round: number, record: RaceRecord): Season {
  const target = season.rounds[round];
  if (!target || target.sprint || season.rounds.some((r) => r.sprintId === record.id)) return season;
  return replaced(season, round, { sprint: rowsOf(record, SPRINT_POINTS), sprintId: record.id });
}
const replaced = (season: Season, round: number, change: Partial<Round>): Season => ({
  ...season,
  rounds: season.rounds.map((r, i) => (i === round ? { ...r, ...change } : r)),
});
const rowsOf = ({ rows }: RaceRecord, points: readonly number[]): RoundRow[] =>
  rows.map(({ id, name, number, c1, c2, out }, i) => ({
    ...{ id, name, number, c1, c2 },
    out: out !== null,
    points: pointsFor(points, i + 1, out !== null),
  }));

export interface Standing extends RoundRow {
  /** Miejsca w kolejnych rozegranych rundach. */
  readonly places: ReadonlyArray<{ place: number; out: boolean }>;
}
/** Klasyfikacja: punkty, a przy remisie więcej zwycięstw, drugich miejsc i tak dalej, na końcu lepsza ostatnia runda. */
export function standings({ rounds }: Season): readonly Standing[] {
  const table = new Map<string, Standing>();
  for (const { result, sprint } of rounds) {
    // sprint daje tylko punkty: przy remisie liczą się miejsca w głównych wyścigach
    for (const row of sprint ?? []) {
      const old = table.get(row.id);
      table.set(row.id, { ...row, points: (old?.points ?? 0) + row.points, places: old?.places ?? [] });
    }
    result?.forEach((row, i) => {
      const old = table.get(row.id);
      const places = [...(old?.places ?? []), { place: i + 1, out: row.out }];
      table.set(row.id, { ...row, points: (old?.points ?? 0) + row.points, places });
    });
  }
  const count = (s: Standing, place: number): number => s.places.filter((p) => !p.out && p.place === place).length;
  return [...table.values()].sort((a, b) => {
    if (a.points !== b.points) return b.points - a.points;
    for (let place = 1; place <= table.size; place++) {
      const more = count(b, place) - count(a, place);
      if (more) return more;
    }
    return (a.places.at(-1)?.place ?? 0) - (b.places.at(-1)?.place ?? 0);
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
  (v['result'] === null || (Array.isArray(v['result']) && v['result'].every(rowOk))) &&
  (v['sprint'] === undefined || (Array.isArray(v['sprint']) && v['sprint'].every(rowOk) && text(v['sprintId'])));
export function readCareer(v: unknown = load(KEY)): Career {
  if (!isRecord(v)) return { season: null, past: [] };
  const s = v['season'];
  const ok =
    isRecord(s) &&
    [s['id'], s['name']].every(text) &&
    [s['at'], s['laps']].every(Number.isFinite) &&
    [undefined, ...CAR_CHOICES].includes(s['cars'] as undefined) &&
    [undefined, ...FORMAT_CHOICES].includes(s['format'] as undefined) &&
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
