/**
 * Zapis zakończonych wyścigów gracza. Każdy wyścig ma własny identyfikator, więc odświeżenie strony ani powrót
 * do pokoju nie dopisze go drugi raz. Wynik pochodzi prosto z symulacji, razem z karami.
 */
import type { Compound } from '../sim/pit/state.ts';
import type { Race } from '../sim/race.ts';
import { startTyres, type RaceConfig } from '../sim/types.ts';
import { trackInfo } from '../sim/track.ts';
import type { People } from './people.ts';
import { WEATHER_CHOICES, type RaceSetup } from '../sim/setup.ts';
import { isRecord, load, save } from './storage.ts';

export interface ResultRow {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly team: string;
  readonly c1: string;
  readonly c2: string;
  /** Prowadził człowiek, a nie gra. */
  readonly human: boolean;
  /** Pole startowe, licząc od 1. */
  readonly grid: number;
  /** Czas z karami (s) albo null, gdy auto jeszcze jedzie lub odpadło. */
  readonly time: number | null;
  /** Zakręt, w którym auto odpadło. */
  readonly out: string | null;
  /** Bieżące okrążenie, do opisu aut, które jeszcze jadą. */
  readonly lap: number;
  readonly laps: readonly number[];
  readonly penalty: number;
  readonly served: number;
  readonly passes: number;
  readonly contacts: number;
  readonly tyres: readonly Compound[];
}
/** Ważna chwila wyścigu z rejestru zdarzeń. */
export interface Moment {
  readonly kind: 'pass' | 'retired' | 'sc' | 'vsc';
  readonly lap: number;
  readonly corner: string;
  readonly who: string;
  readonly other: string | null;
}
export interface RaceRecord {
  readonly id: string;
  /** Kiedy się skończył (ms). */
  readonly at: number;
  readonly where: 'solo' | 'siec' | 'sezon';
  /** Wyścig z weekendu: sprint albo główny. Szybkie wyścigi tego nie mają. */
  readonly session?: 'sprint' | 'race';
  readonly track: string;
  readonly trackName: string;
  readonly laps: number;
  readonly timeOfDay: 'day' | 'night';
  readonly weather: RaceSetup['weather'];
  /** Osiągi bolidów i wyrównywanie rywalizacji. Starsze wpisy ich nie mają. */
  readonly carPace?: RaceConfig['carPace'];
  readonly help?: RaceConfig['help'];
  readonly me: string;
  /** W kolejności na mecie. */
  readonly rows: readonly ResultRow[];
  readonly moments: readonly Moment[];
}

const KEY = 'pitwall-historia';
const MOST = 150;
const MOMENTS = 6;

export interface RecordContext {
  readonly id: string;
  readonly at: number;
  readonly where: RaceRecord['where'];
  readonly session?: RaceRecord['session'];
  readonly me: string;
  readonly people: People;
  readonly humans: ReadonlySet<string>;
}

/** Składa zapis z bieżącego stanu wyścigu. Tego samego opisu używa ekran wyników i historia. */
export function recordOf(race: Race, x: RecordContext): RaceRecord {
  const { config, events } = race;
  const slots = [...config.grid].sort((a, b) => a.slot - b.slot).map((g) => g.driverId);
  const passes = (id: string): number => events.filter((e) => e.kind === 'pass' && e.driverId === id).length;
  const found = events.flatMap(({ kind, lap, corner, driverId: who, rivalId: other }): Moment[] =>
    kind === 'pass' || kind === 'retired' || kind === 'sc' || kind === 'vsc' ? [{ kind, lap, corner, who, other }] : [],
  );
  // najpierw to, co dotyczy gracza i neutralizacji, a reszta tylko, gdy jest na nią miejsce
  const mine = (m: Moment): boolean => m.kind !== 'pass' || m.who === x.me || m.other === x.me;
  const kept = new Set([...found.filter(mine).slice(-MOMENTS), ...found.filter((m) => !mine(m))].slice(0, MOMENTS));
  return {
    id: x.id,
    at: x.at,
    where: x.where,
    ...(x.session && { session: x.session }),
    track: config.trackId,
    trackName: trackInfo(config.trackId).name,
    laps: config.laps,
    timeOfDay: config.timeOfDay ?? 'day',
    weather: config.weather ?? 'dry',
    ...(config.carPace && { carPace: config.carPace }),
    ...(config.help && { help: config.help }),
    me: x.me,
    rows: race.order().map((c) => {
      const { name, number, team, look } = x.people[c.driverId]!;
      const entry = config.grid.find((g) => g.driverId === c.driverId)!;
      return {
        ...{ id: c.driverId, name, number, team, c1: look.c1, c2: look.c2 },
        human: x.humans.has(c.driverId),
        grid: slots.indexOf(c.driverId) + 1,
        time: c.finishTime === null ? null : c.finishTime + c.penalty,
        out: c.out?.corner ?? null,
        lap: c.lap,
        laps: [...c.lapTimes],
        penalty: c.penalty,
        served: c.pits.reduce((sum, p) => sum + p.penalty, 0),
        passes: passes(c.driverId),
        contacts: c.contacts,
        tyres: [startTyres(config, entry), ...c.pits.flatMap((p) => p.compound ?? [])],
      };
    }),
    moments: found.filter((m) => kept.has(m)),
  };
}

const text = (v: unknown): v is string => typeof v === 'string' && v.length < 200;
const finite = (v: unknown): v is number => Number.isFinite(v);
const list = (v: unknown, ok: (x: unknown) => boolean): boolean => Array.isArray(v) && v.length < 200 && v.every(ok);
const color = (v: unknown): boolean => text(v) && /^#[0-9a-f]{6}$/.test(v);
const rowOk = (v: unknown): boolean =>
  isRecord(v) &&
  [v['id'], v['name'], v['team']].every(text) &&
  [v['c1'], v['c2']].every(color) &&
  [v['number'], v['grid'], v['lap'], v['penalty'], v['served'], v['passes'], v['contacts']].every(finite) &&
  (v['time'] === null || finite(v['time'])) &&
  (v['out'] === null || text(v['out'])) &&
  typeof v['human'] === 'boolean' &&
  list(v['laps'], finite) &&
  list(v['tyres'], (t) => text(t) && /^[SMHIW]$/.test(t));
const momentOk = (v: unknown): boolean =>
  isRecord(v) &&
  [v['kind'], v['corner'], v['who']].every(text) &&
  finite(v['lap']) &&
  (v['other'] === null || text(v['other']));
/** Uszkodzony wpis znika sam, a reszta historii zostaje. */
export const readRecord = (v: unknown): RaceRecord | null =>
  isRecord(v) &&
  [v['id'], v['track'], v['trackName'], v['me']].every(text) &&
  [v['at'], v['laps']].every(finite) &&
  ['solo', 'siec', 'sezon'].includes(String(v['where'])) &&
  [undefined, 'sprint', 'race'].includes(v['session'] as undefined) &&
  ['day', 'night'].includes(String(v['timeOfDay'])) &&
  (WEATHER_CHOICES as readonly string[]).includes(String(v['weather'])) &&
  [undefined, 'equal', 'near', 'varied'].includes(v['carPace'] as undefined) &&
  [undefined, 'off', 'light', 'friendly'].includes(v['help'] as undefined) &&
  list(v['rows'], rowOk) &&
  (v['rows'] as ResultRow[]).some((r) => r.id === v['me']) &&
  list(v['moments'], momentOk)
    ? (v as unknown as RaceRecord)
    : null;

/** Od najnowszego. */
export const readHistory = (v: unknown = load(KEY)): readonly RaceRecord[] =>
  Array.isArray(v) ? v.flatMap((x) => readRecord(x) ?? []).slice(0, MOST) : [];

/** Dopisuje wyścig najwyżej raz. Gdy pamięć przeglądarki jest pełna, ustępują najstarsze wpisy. */
export function addRecord(history: readonly RaceRecord[], record: RaceRecord): readonly RaceRecord[] {
  if (history.some((r) => r.id === record.id)) return history;
  let next = [record, ...history].slice(0, MOST);
  while (!save(KEY, next) && next.length > 1) next = next.slice(0, Math.ceil(next.length / 2));
  return next;
}
export const saveHistory = (history: readonly RaceRecord[]): boolean => save(KEY, history);

export const placeOf = (r: RaceRecord, id = r.me): number => r.rows.findIndex((x) => x.id === id) + 1;
export const bestLap = (row: ResultRow): number | null => (row.laps.length ? Math.min(...row.laps) : null);
export const fastestOf = (r: RaceRecord): number => Math.min(...r.rows.flatMap((x) => x.laps));

export interface Stats {
  readonly races: number;
  readonly wins: number;
  readonly podiums: number;
  readonly fastest: number;
  /** Najlepsze okrążenie gracza na każdym torze: na sucho i w ulewie osobno. */
  readonly best: ReadonlyArray<{
    track: string;
    name: string;
    weather: RaceRecord['weather'];
    lap: number;
    at: number;
  }>;
}
export function statsOf(history: readonly RaceRecord[]): Stats {
  const best = new Map<string, Stats['best'][number]>();
  let [wins, podiums, fastest] = [0, 0, 0];
  for (const r of history) {
    const row = r.rows.find((x) => x.id === r.me)!;
    const place = placeOf(r);
    if (!row.out && place === 1) wins++;
    if (!row.out && place <= 3) podiums++;
    const lap = bestLap(row);
    if (lap === null) continue;
    if (lap === fastestOf(r)) fastest++;
    const key = `${r.track} ${r.weather}`;
    if (!(best.get(key)?.lap! <= lap))
      best.set(key, { track: r.track, name: r.trackName, weather: r.weather, lap, at: r.at });
  }
  return { races: history.length, wins, podiums, fastest, best: [...best.values()] };
}

/** Pojedynek z tego wyścigu: najpierw z najbliższym na mecie człowiekiem, a bez ludzi z najbliższym autem gry. */
export interface Duel {
  readonly me: ResultRow;
  readonly rival: ResultRow;
  /** Ile razy każdy był wyżej w zapisanych wyścigach, w których jechali obaj. */
  readonly score: readonly [number, number];
  /** Ile okrążeń skończyli w odstępie poniżej 1,5 s. */
  readonly close: number;
}
export function duelOf(record: RaceRecord, history: readonly RaceRecord[]): Duel | null {
  const me = record.rows.find((r) => r.id === record.me)!;
  const mine = placeOf(record);
  const others = record.rows.filter((r) => r.id !== record.me);
  const people = others.filter((r) => r.human);
  const far = (r: ResultRow): number => Math.abs(placeOf(record, r.id) - mine);
  const rival = (people.length ? people : others).reduce<ResultRow | null>(
    (a, b) => (!a || far(b) < far(a) ? b : a),
    null,
  );
  if (!rival) return null;
  const all = history.some((r) => r.id === record.id) ? history : [record, ...history];
  let [won, lost] = [0, 0];
  for (const r of all) {
    // przeciwnika rozpoznaje nazwa, bo w pokoju mógł wziąć inny bolid
    const found = r.rows.find((x) => x.id !== r.me && x.name === rival.name);
    if (!found) continue;
    if (placeOf(r) < placeOf(r, found.id)) won++;
    else lost++;
  }
  let [a, b, close] = [0, 0, 0];
  for (let i = 0; i < Math.min(me.laps.length, rival.laps.length); i++) {
    a += me.laps[i]!;
    b += rival.laps[i]!;
    if (Math.abs(a - b) < 1.5) close++;
  }
  return { me, rival, score: [won, lost], close };
}
