/**
 * Weekend Grand Prix: z jakich sesji się składa, co przechodzi z jednej do następnej i ile punktów daje każda.
 *
 * Ten sam plik prowadzi weekend w grze solo i na serwerze. Cały stan jest zwykłym obiektem, który przechodzi przez zapis
 * i sieć. Losowe ziarna powstają raz, na początku weekendu, więc wczytanie zapisu nie losuje pogody ani rywali od nowa.
 *
 * Między sesjami przechodzą tylko: kolejność i kary na polach startowych, punkty oraz wnioski z treningu. Auto jest przed
 * każdą sesją sprawne i ma komplet świeżych opon, więc wypadek w sprincie nie zabiera nikomu głównego wyścigu.
 */
import { classification, gridFor, type Attempt, type GridDrop, type GridSlot } from '../rules/qualifying.ts';
import { pointsFor, POINTS, SPRINT_POINTS } from '../rules/points.ts';
import { lockSeed } from '../sim/locks.ts';
import { MODEL_VERSION, type Compound } from '../sim/params.ts';
import { sessionRules, type SessionKind } from '../sim/quali.ts';
import type { Race, SavedRace } from '../sim/race.ts';
import {
  driver,
  DRIVERS,
  FORMAT_CHOICES,
  roster,
  setupConfig,
  skyFor,
  startTyre,
  withOrder,
  type RaceSetup,
  type WeekendFormat,
} from '../sim/setup.ts';
import { trackInfo } from '../sim/track.ts';
import type { RaceConfig } from '../sim/types.ts';
import type { SkyStart } from '../sim/weather.ts';

export type SessionId = 'practice' | 'lap' | 'quali' | 'sprint-lap' | 'sprint' | 'race';
export interface SessionPlan {
  readonly id: SessionId;
  readonly name: string;
  readonly kind: SessionKind | 'race';
  /** Okrążenia wyścigu; w treningu i kwalifikacjach 0, bo tam liczy się czas. */
  readonly laps: number;
  /** Punkty za kolejne miejsca. */
  readonly points: readonly number[];
  /** Orientacyjna długość w sekundach. */
  readonly seconds: number;
}

/** Najkrótszy główny wyścig, przy którym sprint ma sens: krótszy sprint byłby prawie całym Grand Prix. */
export const SPRINT_NEEDS = 6;
const SPRINT_SHORTEST = 3;
export const sprintLaps = (laps: number): number => Math.max(SPRINT_SHORTEST, Math.round(laps / 3));

/** Ustawienia, które da się rozegrać: weekend ze sprintem wydłuża za krótki wyścig zamiast odmawiać. */
export const fitFormat = (setup: RaceSetup): RaceSetup => ({
  ...setup,
  laps: setup.format === 'sprint' ? Math.max(SPRINT_NEEDS, setup.laps) : setup.laps,
  practice: setup.format !== 'race' && setup.practice,
});

/** Światła startowe, okrążenie zjazdowe i chwila na wyniki. */
const RACE_EXTRA = 25;
/** Rywale zjeżdżają do boksu i walczą, więc wyścig trwa dłużej niż same okrążenia. */
const RACE_PACE = 1.04;

/** Program weekendu. Szybki wyścig to po prostu weekend z jedną sesją. */
export function sessionsOf({ format, practice, track, laps, cars }: RaceSetup): readonly SessionPlan[] {
  const { lap } = trackInfo(track);
  const race = (id: SessionId, name: string, n: number, points: readonly number[]): SessionPlan => ({
    ...{ id, name, kind: 'race', laps: n, points: points.slice(0, cars) },
    seconds: Math.round(n * lap * RACE_PACE + RACE_EXTRA),
  });
  const timed = (id: SessionId, name: string, kind: SessionKind): SessionPlan => {
    const { parts } = sessionRules(kind, lap, cars);
    const seconds =
      kind === 'lap' ? lap * 1.3 + cars * 6 : parts.reduce((sum, p) => sum + p.clock + 20, 0) + lap * parts.length;
    return { id, name, kind, laps: 0, points: [], seconds: Math.round(seconds) };
  };
  const first = practice && format !== 'race' ? [timed('practice', 'Trening', 'practice')] : [];
  const gp = race('race', 'Wyścig', laps, POINTS);
  switch (format) {
    case 'race':
      return [gp];
    case 'short':
      return [...first, timed('lap', 'Okrążenie czasowe', 'lap'), gp];
    case 'full':
      return [...first, timed('quali', 'Kwalifikacje', 'quali'), gp];
    case 'sprint':
      return [
        ...first,
        timed('sprint-lap', 'Kwalifikacje do sprintu', 'lap'),
        race('sprint', 'Sprint', sprintLaps(laps), SPRINT_POINTS),
        timed('quali', 'Kwalifikacje', 'quali'),
        gp,
      ];
  }
}

/** Jeden kierowca w wynikach sesji. */
export interface SessionRow {
  readonly driverId: string;
  readonly place: number;
  /** Najlepsze okrążenie albo czas całego wyścigu z karami (s); null: bez czasu. */
  readonly time: number | null;
  readonly compound: Compound | null;
  /** Dlaczego nie ma czasu albo gdzie auto odpadło. */
  readonly note: string;
  /** W której części kwalifikacji kierowca skończył: 0 to Q1. */
  readonly part: number;
  /** Ważne okrążenia pomiarowe z treningu, do wniosków inżyniera. */
  readonly laps: ReadonlyArray<{ readonly time: number; readonly compound: Compound }>;
  readonly points: number;
  readonly out: boolean;
}
export interface SessionResult {
  readonly id: SessionId;
  readonly rows: readonly SessionRow[];
  /** Kary na polach startowych najbliższego wyścigu. */
  readonly drops: readonly GridDrop[];
  /** Czasy każdej części kwalifikacji, od Q1. */
  readonly parts: ReadonlyArray<ReadonlyArray<{ driverId: string; time: number | null; note: string }>>;
}

export const WEEKEND_VERSION = 1;
export interface Weekend {
  readonly version: number;
  readonly id: string;
  readonly setup: RaceSetup;
  readonly seed: number;
  /** Ziarno pogody. W pokoju zna je tylko serwer. */
  readonly skySeed: number;
  /** Kto prowadził które auto: identyfikator kierowcy i nazwa gracza. */
  readonly humans: Readonly<Record<string, string>>;
  /** Wyniki zakończonych sesji, w kolejności programu. Ich liczba mówi, która sesja jest następna. */
  readonly results: readonly SessionResult[];
  /** Runda sezonu, której wynik daje ten weekend. */
  readonly round?: { readonly season: string; readonly index: number };
}

export const newWeekend = (
  id: string,
  setup: RaceSetup,
  seed: number,
  skySeed: number,
  humans: Readonly<Record<string, string>>,
): Weekend => ({ version: WEEKEND_VERSION, id, setup: fitFormat(setup), seed, skySeed, humans, results: [] });

/** Następna sesja albo null, gdy weekend jest skończony. */
export const nextSession = (weekend: Pick<Weekend, 'setup' | 'results'>): SessionPlan | null =>
  sessionsOf(weekend.setup)[weekend.results.length] ?? null;
export const resultOf = ({ results }: Pick<Weekend, 'results'>, id: SessionId): SessionResult | null =>
  results.find((r) => r.id === id) ?? null;

/** Kwalifikacje, które ustawiają ten wyścig. */
const SETS_GRID: Readonly<Partial<Record<SessionId, readonly SessionId[]>>> = {
  sprint: ['sprint-lap'],
  race: ['quali', 'lap'],
};
/** Pola startowe tego wyścigu wraz z powodami zmian. Null, gdy nie poprzedziły go kwalifikacje. */
export function gridOf(weekend: Pick<Weekend, 'results'>, id: SessionId): readonly GridSlot[] | null {
  const from = weekend.results.find((r) => SETS_GRID[id]?.includes(r.id));
  return (
    (from &&
      gridFor(
        from.rows.map((r) => r.driverId),
        from.drops,
      )) ??
    null
  );
}

/** Tyle okrążeń trwa sesja w spokojnym tempie: do niej dopasowany jest przebieg zmiennej pogody. */
const SKY_LAPS: Readonly<Record<SessionKind, number>> = { practice: 6, quali: 14, lap: 3 };

/** Dystans opon i pogody w tej sesji. */
function extraOf({ setup }: Pick<Weekend, 'setup'>, plan: SessionPlan): { tyreLaps?: number; skyLaps?: number } {
  // sprint jedzie na oponach głównego wyścigu, więc żaden postój nie jest potrzebny
  if (plan.kind === 'race') return plan.laps === setup.laps ? {} : { tyreLaps: setup.laps };
  // w kwalifikacjach opony mają wytrzymać drugą próbę także przy krótkim Grand Prix
  const tyreLaps = plan.kind === 'practice' ? setup.laps : trackInfo(setup.track).laps;
  return { ...(tyreLaps !== setup.laps && { tyreLaps }), skyLaps: SKY_LAPS[plan.kind] };
}

/** Warunki na początku tej sesji i jej prognoza. Zależą tylko od ziaren weekendu. */
export function forecastOf(weekend: Pick<Weekend, 'setup' | 'skySeed'>, plan: SessionPlan): SkyStart | null {
  const { setup, skySeed } = weekend;
  if (setup.weather !== 'dynamic') return null;
  const laps = extraOf(weekend, plan).skyLaps ?? plan.laps;
  return skyFor(setup.track, laps, setup.sky, lockSeed(skySeed, plan.id)).sky;
}

/** Opony, które inżynier podpowiada na start tego wyścigu. */
export const adviceFor = (weekend: Pick<Weekend, 'setup'>, plan: SessionPlan, sky: SkyStart | null): Compound =>
  startTyre({ ...weekend.setup, laps: plan.laps }, sky, extraOf(weekend, plan).tyreLaps);

/** Konfiguracja sesji: wszystko, czego potrzebuje symulacja. humans: kto teraz siedzi w autach. */
export function configOf(weekend: Weekend, plan: SessionPlan, humans: ReadonlySet<string>): RaceConfig {
  const { setup, seed, skySeed } = weekend;
  const seeds = [lockSeed(seed, plan.id), humans, lockSeed(skySeed, plan.id)] as const;
  const extra = extraOf(weekend, plan);
  if (plan.kind !== 'race') {
    const { lap } = trackInfo(setup.track);
    return setupConfig({ ...setup, layout: 'close', stops: 'none', scenario: 'none', help: 'off' }, ...seeds, {
      ...extra,
      session: sessionRules(plan.kind, lap, setup.cars),
    });
  }
  const sprint = plan.id === 'sprint';
  const config = setupConfig(
    {
      ...{ ...setup, laps: plan.laps },
      // w sprincie nikt nie musi zjeżdżać, a zaplanowany wypadek należy do głównego wyścigu
      ...(sprint && { stops: setup.stops === 'one' ? 'auto' : setup.stops, scenario: 'none' }),
    },
    ...seeds,
    extra,
  );
  const grid = gridOf(weekend, plan.id);
  return grid
    ? withOrder(
        config,
        grid.map((g) => g.driverId),
      )
    : config;
}

/** Wynik z zakończonej sesji. Dla treningu przerwanego wcześniej to tabela z tej chwili. */
export function readResult(race: Race, plan: SessionPlan): SessionResult {
  const { session } = race;
  if (!session)
    return {
      id: plan.id,
      drops: [],
      parts: [],
      rows: race.order().map((c, i) => ({
        ...{ driverId: c.driverId, place: i + 1, compound: c.tyres.compound, part: 0, laps: [] },
        time: c.finishTime === null ? null : c.finishTime + c.penalty,
        note: c.out ? c.out.corner : '',
        points: pointsFor(plan.points, i + 1, c.out !== null || c.finishTime === null),
        out: c.out !== null,
      })),
    };
  const { state } = session;
  const parts = state.phase === 'run' || state.phase === 'flag' ? [...state.results, session.table()] : state.results;
  const valid = (a: Attempt): boolean => !a.why;
  return {
    id: plan.id,
    drops: [...state.drops],
    parts: parts.map((rows) => rows.map(({ driverId, best, note }) => ({ driverId, time: best?.time ?? null, note }))),
    rows: classification(parts).map((driverId, i) => {
      const part = parts.findLastIndex((rows) => rows.some((r) => r.driverId === driverId));
      const row = parts[part]!.find((r) => r.driverId === driverId)!;
      const runner = state.runners[race.cars.findIndex((c) => c.driverId === driverId)]!;
      return {
        ...{ driverId, place: i + 1, note: row.note, part, points: 0, out: false },
        time: row.best?.time ?? null,
        compound: (row.best?.compound as Compound) ?? null,
        laps:
          plan.kind === 'practice'
            ? runner.attempts.filter(valid).map((a) => ({ time: a.time, compound: a.compound as Compound }))
            : [],
      };
    }),
  };
}

/** Dopisuje wynik. Liczy się tylko wynik sesji, na którą czeka weekend, więc drugi raz nic nie zmienia. */
export const withSession = (weekend: Weekend, result: SessionResult): Weekend =>
  nextSession(weekend)?.id === result.id ? { ...weekend, results: [...weekend.results, result] } : weekend;

export interface PointsRow {
  readonly driverId: string;
  readonly sprint: number;
  readonly race: number;
  readonly total: number;
}
/** Punkty weekendu. Przy równej liczbie wyżej jest ten, kto był wyżej w głównym wyścigu, a przed nim w sprincie. */
export function pointsOf({ results }: Pick<Weekend, 'results'>): readonly PointsRow[] {
  const of = (id: SessionId, driverId: string) => resultOf({ results }, id)?.rows.find((r) => r.driverId === driverId);
  const last = resultOf({ results }, 'race') ?? resultOf({ results }, 'sprint');
  return (last?.rows ?? [])
    .map(({ driverId, place }) => {
      const sprint = of('sprint', driverId)?.points ?? 0;
      const race = of('race', driverId)?.points ?? 0;
      return { driverId, sprint, race, total: sprint + race, place };
    })
    .sort((a, b) => b.total - a.total || a.place - b.place)
    .map(({ place: _, ...row }) => row);
}

/** Wnioski z treningu: najlepszy czas na każdej mieszance i to, ile traci się na okrążeniu jej zużycia. */
export interface PracticeNote {
  readonly compound: Compound;
  readonly best: number;
  readonly laps: number;
  readonly fade: number | null;
}
export function practiceNotes({ rows }: SessionResult, driverId: string): readonly PracticeNote[] {
  const mine = rows.find((r) => r.driverId === driverId)?.laps ?? [];
  // kto prawie nie jeździł, korzysta z danych całej stawki
  const laps = mine.length >= 2 ? mine : rows.flatMap((r) => r.laps);
  const found: PracticeNote[] = [];
  for (const compound of new Set(laps.map((l) => l.compound))) {
    const times = laps.filter((l) => l.compound === compound).map((l) => l.time);
    const best = Math.min(...times);
    const worst = Math.max(...times);
    found.push({
      compound,
      best,
      laps: times.length,
      fade: times.length > 2 ? (worst - best) / (times.length - 1) : null,
    });
  }
  return found.sort((a, b) => a.best - b.best);
}

/** Zapis w przerwie między częściami kwalifikacji: wraca się do niego zamiast zaczynać sesję od nowa. */
export interface LiveSession {
  readonly id: SessionId;
  readonly model: number;
  /** Część, od której zaczyna się dalszy ciąg, na przykład Q2. */
  readonly from: string;
  readonly saved: SavedRace;
}
export interface SavedWeekend {
  readonly weekend: Weekend;
  readonly live: LiveSession | null;
}
/** Czy w tej chwili warto zapisać sesję: właśnie skończyła się część, a po niej jest następna. */
export const atBreak = (race: Race): boolean => {
  const { session } = race;
  return session !== null && session.state.phase === 'break' && session.state.part + 1 < session.rules.parts.length;
};
export const liveOf = (race: Race, plan: SessionPlan): LiveSession => ({
  ...{ id: plan.id, model: MODEL_VERSION, saved: race.save() },
  from: race.session!.rules.parts[race.session!.state.part + 1]!.name,
});
/** Stan do wznowienia. Za graczy, którzy nie wrócili, decyduje inżynier, tak jak za rywali. */
export function resumed({ saved }: LiveSession, humans: ReadonlySet<string>): SavedRace {
  const { session } = saved;
  if (!session) return saved;
  const runners = session.runners.map((r, i) =>
    humans.has(saved.cars[i]!.driverId) ? r : { ...r, auto: true, quit: false },
  );
  return { ...saved, session: { ...session, runners } };
}

/** To, co o weekendzie wolno wiedzieć każdemu: bez ziaren, które zdradzają przyszłą pogodę. */
export interface WeekendInfo extends Pick<Weekend, 'id' | 'setup' | 'humans' | 'results'> {
  /** Warunki i prognoza następnej sesji. */
  readonly forecast: SkyStart | null;
  /** Następna sesja była już częściowo rozegrana: nazwa części, od której się zaczyna. */
  readonly from: string | null;
}
export function infoOf(weekend: Weekend, live: LiveSession | null): WeekendInfo {
  const { id, setup, humans, results } = weekend;
  const next = nextSession(weekend);
  return {
    ...{ id, setup, humans, results },
    forecast: next && forecastOf(weekend, next),
    from: next && live?.id === next.id ? live.from : null,
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): boolean => Number.isFinite(v);
const text = (v: unknown, most = 200): v is string => typeof v === 'string' && v.length <= most;
const known = (v: unknown): boolean => DRIVERS.some((d) => d.id === v);

/** Sprawdza zapis. Zwraca weekend albo powód po polsku; niezgodnego pliku nikt nie kasuje. */
export function checkWeekend(v: unknown): { readonly ok: SavedWeekend } | { readonly problem: string } {
  const bad = { problem: 'Zapis weekendu jest uszkodzony, więc nie da się go wznowić. Plik zostaje bez zmian.' };
  if (!isRecord(v) || !isRecord(v['weekend'])) return bad;
  const w = v['weekend'];
  if (w['version'] !== WEEKEND_VERSION)
    return {
      problem: 'Zapis weekendu pochodzi z innej wersji gry, więc nie da się go wznowić. Plik zostaje bez zmian.',
    };
  const { setup, results, humans } = w;
  if (!text(w['id']) || !finite(w['seed']) || !finite(w['skySeed'])) return bad;
  if (!isRecord(setup) || !isRecord(humans) || !Array.isArray(results)) return bad;
  if (!FORMAT_CHOICES.includes(setup['format'] as WeekendFormat) || !finite(setup['laps'])) return bad;
  let programme: readonly SessionPlan[];
  try {
    programme = sessionsOf(setup as unknown as RaceSetup);
  } catch {
    return bad;
  }
  const cars = roster(Number(setup['cars'])).map((d) => d.id);
  const rowOk = (r: unknown): boolean =>
    isRecord(r) && known(r['driverId']) && finite(r['points']) && (r['time'] === null || finite(r['time']));
  const fits = (r: unknown, i: number): boolean =>
    isRecord(r) &&
    r['id'] === programme[i]?.id &&
    Array.isArray(r['rows']) &&
    r['rows'].length === cars.length &&
    r['rows'].every(rowOk) &&
    new Set(r['rows'].map((x: Record<string, unknown>) => x['driverId'])).size === cars.length &&
    Array.isArray(r['drops']) &&
    Array.isArray(r['parts']);
  if (!results.every(fits) || !Object.keys(humans).every(known)) return bad;
  const live = v['live'];
  // przerwana sesja z innego modelu wyścigu zaczyna się od nowa, a wyniki zostają
  const usable =
    isRecord(live) &&
    live['model'] === MODEL_VERSION &&
    live['id'] === programme[results.length]?.id &&
    isRecord(live['saved']);
  return { ok: { weekend: w as unknown as Weekend, live: usable ? (live as unknown as LiveSession) : null } };
}

/** Nazwa kierowcy bez gracza, do dzienników. */
export const nameIn = ({ humans }: Pick<Weekend, 'humans'>, id: string): string => humans[id] ?? driver(id).name;
