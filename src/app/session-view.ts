/**
 * Trening i kwalifikacje oczami gracza: czas, tabela, granica awansu i własne okrążenie. Tylko czyta stan sesji, a o rywalach
 * mówi to, co widać z zewnątrz: czy stoją w garażu, jadą próbę i jaki mają czas. Ich planów nie pokazuje.
 */
import { SESSION, compoundsOn, type Compound, type Tempo } from '../sim/params.ts';
import type { Programme, SessionKind, SessionPhase, Stage } from '../sim/quali.ts';
import { around } from '../sim/seen.ts';
import type { Race } from '../sim/race.ts';

export type SectorMark = 'best' | 'own' | 'plain';
export interface SessionRowView {
  readonly id: string;
  readonly place: number;
  readonly time: number | null;
  /** Strata do najlepszego (s). */
  readonly gap: number | null;
  readonly note: string;
  readonly compound: Compound | null;
  readonly stage: Stage;
  /** Odpadł w jednej z poprzednich części: jej nazwa. */
  readonly out: string | null;
  /** Przy tym czasie przechodzi dalej. */
  readonly through: boolean;
}
export interface SectorView {
  readonly time: number | null;
  /** Różnica do sektora z mojego najlepszego okrążenia (s). */
  readonly delta: number | null;
  readonly mark: SectorMark | null;
}
export interface MyRun {
  /** Jadę w tej części. */
  readonly active: boolean;
  readonly stage: Stage;
  readonly auto: boolean;
  readonly again: boolean;
  readonly quit: boolean;
  /** Dlaczego bieżące okrążenie się nie liczy. */
  readonly bad: string;
  /** Za ile sekund wyjadę, gdy wyjazd jest już ustalony. */
  readonly leaves: number | null;
  /** Ile sekund zostało na wyjazd, po którym zdążę jeszcze zacząć próbę. */
  readonly latest: number | null;
  /** Dlaczego nie można teraz wyjechać albo null, gdy można. */
  readonly blocked: string | null;
  readonly tyres: readonly Compound[];
  readonly advised: Compound;
  /** Opony wybrane na najbliższy wyjazd. */
  readonly chosen: Compound | null;
  readonly place: number;
  readonly best: number | null;
  /** Czas bieżącego okrążenia pomiarowego. */
  readonly running: number | null;
  readonly sectors: readonly SectorView[];
  readonly tries: number;
  /** Tempo następnej albo bieżącej próby i program treningu. */
  readonly push: Tempo;
  readonly program: Programme;
  /** Co kierowca robi teraz dla szybkich aut albo przed swoją próbą. Znika razem z przyczyną. */
  readonly road: string | null;
}
export interface SessionView {
  readonly kind: SessionKind;
  /** Nazwa bieżącej części, na przykład Q2. */
  readonly name: string;
  readonly part: number;
  readonly parts: readonly string[];
  readonly phase: SessionPhase;
  /** Ile sekund zostało do końca czasu części albo przerwy. null: sesja bez zegara. */
  readonly left: number | null;
  readonly rows: readonly SessionRowView[];
  /** Ilu kierowców przechodzi dalej; 0, gdy nikt nie odpada. */
  readonly go: number;
  /** Granica awansu słowami albo null. */
  readonly line: { readonly text: string; readonly good: boolean } | null;
  readonly mine: MyRun;
  /** Najlepsze sektory tej części. */
  readonly bests: readonly (number | null)[];
}

const NEAR = 5e-4;
const decimals = (s: number): string => s.toFixed(3).replace('.', ',');

export function sessionView(race: Race, me: string): SessionView | null {
  const { session, time } = race;
  if (!session) return null;
  const { state, rules, part } = session;
  const i = race.cars.findIndex((c) => c.driverId === me);
  const car = race.cars[i]!;
  const runner = state.runners[i]!;
  const table = session.table();
  const first = table[0]?.best?.time ?? null;
  const rows: SessionRowView[] = session.ranking().map((id, k) => {
    const r = table.find((x) => x.driverId === id);
    const dropped = state.results.findLastIndex((t) => t.some((x) => x.driverId === id));
    const row = r ?? state.results[dropped]!.find((x) => x.driverId === id)!;
    const best = row.best?.time ?? null;
    return {
      ...{ id, place: k + 1, time: best, note: row.note },
      gap: r && best !== null && first !== null ? best - first : null,
      compound: (row.best?.compound as Compound | undefined) ?? null,
      stage: state.runners[race.cars.findIndex((c) => c.driverId === id)]!.stage,
      out: r ? null : rules.parts[dropped]!.name,
      through: !!r && part.go > 0 && r.place <= part.go,
    };
  });
  const active = session.active(i) && !session.over;
  const my = table.find((r) => r.driverId === me);
  const best = my?.best ?? null;
  const timed = runner.stage === 'timed';
  // po mecie próby jej sektory zostają na ekranie, dopóki auto nie zacznie następnej
  const last = runner.attempts.at(-1);
  const shown = timed ? car.sectors : (last?.sectors ?? []);
  const against = timed
    ? best
    : (runner.attempts
        .slice(0, -1)
        .filter((a) => !a.why)
        .sort((a, b) => a.time - b.time)[0] ?? null);
  const sectors = [0, 1, 2].map((k): SectorView => {
    const s = shown[k];
    if (s === undefined) return { time: null, delta: null, mark: null };
    const top = state.sectors[k] ?? null;
    const delta = against ? s - against.sectors[k]! : null;
    return {
      time: s,
      delta,
      mark: top === null || s <= top + NEAR ? 'best' : delta === null || delta < 0 ? 'own' : 'plain',
    };
  });
  const until = session.apart ? null : session.deadline - time - session.needs(i);
  const blocked = !active
    ? 'ta część jest już bez Ciebie'
    : runner.stage === 'done'
      ? 'na dziś koniec prób'
      : session.apart
        ? 'wyjazd jest ustalony'
        : runner.stage !== 'garage'
          ? 'auto jest na torze'
          : state.phase !== 'run'
            ? 'czas minął'
            : until !== null && until < 0
              ? 'za mało czasu na próbę'
              : null;
  const left =
    state.phase === 'run'
      ? session.apart
        ? null
        : Math.max(0, session.deadline - time)
      : state.phase === 'break'
        ? Math.max(0, state.since + (state.part + 1 < rules.parts.length ? SESSION.pause : SESSION.end) - time)
        : 0;
  return {
    ...{ kind: rules.kind, name: part.name, part: state.part, parts: rules.parts.map((p) => p.name) },
    ...{ phase: state.phase, left, rows, go: part.go, bests: [...state.sectors] },
    line: active ? lineOf() : null,
    mine: {
      ...{ active, stage: runner.stage, auto: runner.auto, again: runner.again, quit: runner.quit, bad: runner.bad },
      leaves: runner.stage === 'garage' && runner.go !== null ? Math.max(0, runner.go - time) : null,
      ...{ latest: until, blocked, tyres: compoundsOn(race.track), advised: session.advisedTyres(i) },
      chosen: runner.tyres,
      place: rows.findIndex((r) => r.id === me) + 1,
      best: best?.time ?? null,
      running: timed ? time - car.lapStart : null,
      ...{ sectors, tries: runner.attempts.length, push: session.nextTempo(i), program: runner.program },
      road: active ? roadNote(race, i) : null,
    },
  };

  function lineOf(): SessionView['line'] {
    const { go } = part;
    if (go === 0 || !my) return null;
    const lastIn = table[go - 1]?.best ?? null;
    const firstOut = table[go]?.best ?? null;
    if (!best)
      return { text: lastIn ? `Bez czasu. Granica awansu: ${clockText(lastIn.time)}` : 'Bez czasu', good: false };
    if (my.place > go)
      return {
        text: lastIn ? `Do awansu brakuje ${decimals(best.time - lastIn.time)} s` : 'Poza awansem',
        good: false,
      };
    return {
      text: firstOut ? `Zapas nad odpadnięciem: ${decimals(firstOut.time - best.time)} s` : 'Na razie w awansie',
      good: true,
    };
  }
}

/** Tyle sekund przed linią warto już mówić, czy tor przed autem jest wolny. */
const NEAR_LINE = 12;
/** Zdanie o ruchu wokół własnego auta poza próbą albo null. */
function roadNote({ session, cars, track }: Race, i: number): string | null {
  const { stage, way, space } = session!.state.runners[i]!;
  const me = cars[i]!;
  if (me.pit || me.out || stage === 'timed') return null;
  if (way) {
    if (way.side === 0) return 'Szybkie auto za nami. Zjedziemy, gdy będzie miejsce.';
    const rival = cars.find((c) => c.driverId === way.rivalId);
    // pierwsze już jest obok, a za nim jedzie następne
    if (way.count > 1 && rival && around(me.distance, rival.distance, track.length) > -LEVEL)
      return 'Jeszcze jeden za nim. Trzymamy linię.';
    return `Szybkie auto za nami. Zostajemy po ${way.side > 0 ? 'prawej' : 'lewej'}.`;
  }
  if (stage !== 'prep') return null;
  if (space < 1) return 'Auto przed nami. Robimy sobie miejsce.';
  const line = track.length - (((me.distance % track.length) + track.length) % track.length);
  return line / Math.max(me.speed, 20) < NEAR_LINE ? 'Tor wolny. Możesz zaczynać próbę.' : null;
}
/** Tak blisko (m) szybkie auto jest już praktycznie obok. */
const LEVEL = 8;

const clockText = (s: number): string => {
  const m = Math.floor(s / 60);
  const rest = decimals(s - m * 60);
  return m ? `${m}:${rest.padStart(6, '0')}` : rest;
};

/** Co robi to auto, jednym słowem. */
export const STAGE_TEXT: Readonly<Record<Stage, string>> = {
  garage: 'garaż',
  out: 'wyjazd',
  timed: 'próba',
  prep: 'rozgrzewa',
  cool: 'chłodzenie',
  abort: 'przerwana',
  in: 'zjazd',
  done: 'koniec',
};
