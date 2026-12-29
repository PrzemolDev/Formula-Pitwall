/**
 * Jeden wyścig bez obrazu, dźwięku i czekania: ten sam kod symulacji i ten sam krok co w grze. Po każdym kroku pilnuje
 * zasad, których żaden wyścig nie może złamać, i zapamiętuje pierwszy krok, w którym któraś pękła.
 */
import { DT, STEPS_PER_SECOND } from '../../src/sim/params.ts';
import { Race } from '../../src/sim/race.ts';
import { record, stateHash, type Recording } from '../../src/sim/replay.ts';
import { PLAYER_ID } from '../../src/sim/setup.ts';
import type { CarState, Command } from '../../src/sim/types.ts';
import { Player } from '../gracz.ts';
import { bodyGap } from '../poscig.ts';
import { configOf, missingIn, type Expectations, type Scenario } from './scenario.ts';

export type Status = 'PASS' | 'FAIL' | 'SKIP' | 'ERROR';

/** Złamana zasada: co, u kogo, kiedy oraz co było, a co powinno być. */
export interface Problem {
  readonly rule: string;
  readonly step: number;
  readonly time: number;
  readonly driverId: string | null;
  readonly expected: string;
  readonly actual: string;
}

export interface RaceResult {
  readonly scenario: string;
  readonly version: number;
  readonly seed: number;
  readonly status: Status;
  /** Powód pominięcia albo błędu. */
  readonly note: string;
  readonly problems: readonly Problem[];
  readonly steps: number;
  readonly raceTime: number;
  readonly wallMs: number;
  readonly hash: string;
  /** Skróty stanu po drodze, co 1800 kroków: pokazują, gdzie zaczęła się różnica. */
  readonly marks: readonly (readonly [number, string])[];
  readonly facts: Readonly<Record<string, number>>;
  readonly table: ReadonlyArray<Readonly<Record<string, string | number | null>>>;
  /** Konfiguracja i polecenia: wystarczą do odtworzenia wyścigu co do bitu. */
  readonly recording: Recording | null;
  /** Ostatnie sekundy przed pierwszym problemem. */
  readonly history: ReadonlyArray<Readonly<Record<string, unknown>>>;
}

/** Granice, których nie wolno przekroczyć. Wartości z zapasem ponad to, co wychodzi w poprawnych wyścigach. */
export const LIMITS = {
  /** Najwyższa prędkość (m/s): 400 km/h. */
  speed: 400 / 3.6,
  /** Tyle sekund auto może stać na torze, zanim uznamy je za zablokowane. Postój w alei i wycofanie się nie liczą. */
  standing: 60,
  /** Nadwozia mogą się dotykać, ale nie nachodzić na siebie głębiej (m). */
  overlap: 0.001,
  /** Najdłuższy wyścig: tyle sekund na okrążenie i tyle na neutralizacje. */
  lapSeconds: 200,
  extraSeconds: 900,
} as const;

export const MARK_EVERY = 1800;
const HISTORY = 10 * STEPS_PER_SECOND;

const brief = (c: CarState): Record<string, unknown> => ({
  auto: c.driverId,
  droga: +c.distance.toFixed(2),
  wBok: +c.lateral.toFixed(2),
  kmh: +(c.speed * 3.6).toFixed(1),
  tempo: c.tempo,
  stan: c.mode,
  rywal: c.rivalId,
  opony: `${c.tyres.compound} ${(c.tyres.wear * 100).toFixed(0)}%`,
  bateria: +c.energy.toFixed(2),
  aleja: c.pit?.phase ?? null,
  odpadl: !!c.out,
});

/** Porównuje liczby z wyniku z oczekiwaniami scenariusza. */
export function compare(facts: Readonly<Record<string, number>>, expect: Expectations, at: Race): Problem[] {
  return Object.entries(expect).flatMap(([name, { min, max, eq }]) => {
    // zdarzenie, którego nie było, to zero, a nie błąd nazwy
    const value = facts[name] ?? (name.startsWith('events.') ? 0 : NaN);
    const parts = [
      eq !== undefined && value !== eq && `równo ${eq}`,
      min !== undefined && !(value >= min) && `co najmniej ${min}`,
      max !== undefined && !(value <= max) && `najwyżej ${max}`,
    ].filter(Boolean);
    const actual = Number.isNaN(value) ? 'nie ma takiej liczby w wyniku' : String(value);
    return parts.map((p) => ({
      ...{ rule: `oczekiwanie: ${name}`, step: at.step, time: at.time, driverId: null },
      ...{ expected: String(p), actual },
    }));
  });
}

interface Options {
  readonly expect?: Expectations;
  /** Zatrzymaj się po tylu krokach, do porównania z obrazem. */
  readonly stopAt?: number;
  /** Zamiast autopilota: polecenia z zapisu. */
  readonly commands?: readonly Command[];
  readonly onStep?: (race: Race) => void;
}

export function runRace(s: Scenario, seed: number, options: Options = {}): RaceResult {
  const from = performance.now();
  const missing = missingIn(s.setup);
  const empty = { scenario: s.id, version: s.version, seed, problems: [], steps: 0, raceTime: 0, wallMs: 0, hash: '' };
  const nothing = { ...empty, marks: [], facts: {}, table: [], recording: null, history: [] };
  if (missing.length) return { ...nothing, status: 'SKIP', note: `Gra nie ma jeszcze: ${missing.join(', ')}` };

  const race = new Race(configOf(s, seed));
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const marks: Array<readonly [number, string]> = [];
  const past: Array<Record<string, unknown>> = [];
  let history: ReadonlyArray<Record<string, unknown>> = [];
  const fail = (rule: string, driverId: string | null, expected: string, actual: string): void => {
    // zapisujemy pierwsze złamanie danej zasady przez dane auto, dalsze kroki niczego by nie dodały
    const key = `${rule} ${driverId}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (!problems.length) history = [...past];
    problems.push({ rule, step: race.step, time: +race.time.toFixed(3), driverId, expected, actual });
  };

  const player =
    (s.field === 'gra' || s.field === 'proba') && !options.commands ? new Player(race, PLAYER_ID, s.tempo) : null;
  if (options.commands) for (const c of options.commands) race.submit(c);
  else player?.set(s.tempo);
  const standing = new Map(race.cars.map((c) => [c.driverId, 0]));
  const { length } = race.track;
  const last = Math.round((race.config.laps * LIMITS.lapSeconds + LIMITS.extraSeconds) * STEPS_PER_SECOND);
  let longest = 0;
  let fastest = 0;
  let deepest = 0;

  const guard = (): void => {
    for (const c of race.cars) {
      const { driverId: id, tyres } = c;
      const numbers = [c.distance, c.lateral, c.lateralSpeed, c.speed, c.acceleration, c.energy, c.penalty, tyres.wear];
      if (!numbers.every(Number.isFinite) || !Number.isFinite(tyres.temperature))
        fail('liczby są poprawne', id, 'skończone liczby', JSON.stringify([...numbers, tyres.temperature].map(String)));
      fastest = Math.max(fastest, c.speed);
      if (c.speed > LIMITS.speed || c.speed < -10)
        fail('prędkość jest możliwa', id, `do ${(LIMITS.speed * 3.6).toFixed(0)} km/h`, (c.speed * 3.6).toFixed(1));
      if (tyres.wear < 0 || tyres.wear > 1) fail('kondycja opon 0..1', id, '0..1', String(tyres.wear));
      if (c.energy < 0 || c.energy > 1) fail('bateria 0..1', id, '0..1', String(c.energy));
      if (s.tyresAlways && tyres.compound !== s.tyresAlways)
        fail(`przez cały wyścig opony ${s.tyresAlways}`, id, s.tyresAlways, tyres.compound);
      const still = race.phase === 'racing' && c.finishTime === null && !c.pit && !c.out && Math.abs(c.speed) < 0.5;
      const time = still ? standing.get(id)! + DT : 0;
      standing.set(id, time);
      longest = Math.max(longest, time);
      if (time > LIMITS.standing)
        fail(
          'nikt nie jest zablokowany',
          id,
          `najwyżej ${LIMITS.standing} s postoju na torze`,
          `stoi ${time.toFixed(0)} s`,
        );
    }
    for (let i = 0; i < race.cars.length; i++)
      for (let j = i + 1; j < race.cars.length; j++) {
        const [a, b] = [race.cars[i]!, race.cars[j]!];
        if (a.pit || b.pit || a.out?.cleared || b.out?.cleared) continue;
        const gap = bodyGap(a, b, length);
        deepest = Math.min(deepest, gap);
        if (gap < -LIMITS.overlap)
          fail('nadwozia nie nachodzą na siebie', a.driverId, 'odstęp od 0 m', `${gap.toFixed(3)} m z ${b.driverId}`);
      }
  };

  const stopAt = options.stopAt ?? Infinity;
  while (!race.over && race.step < stopAt) {
    player?.look();
    race.advance();
    guard();
    options.onStep?.(race);
    if (race.step % MARK_EVERY === 0) marks.push([race.step, stateHash(race, false)]);
    if (race.step % 6 === 0) {
      past.push({ krok: race.step, czas: +race.time.toFixed(2), auta: race.cars.map(brief) });
      if (past.length > HISTORY / 6) past.shift();
    }
    if (race.step > last) {
      fail('wyścig się kończy', null, `meta przed krokiem ${last}`, `faza ${race.phase} w kroku ${race.step}`);
      break;
    }
  }

  const events: Record<string, number> = {};
  for (const e of race.events) events[`events.${e.kind}`] = (events[`events.${e.kind}`] ?? 0) + 1;
  const finished = race.cars.filter((c) => c.finishTime !== null);
  const retired = race.cars.filter((c) => c.out);
  const facts: Record<string, number> = {
    finished: finished.length,
    retired: retired.length,
    pits: race.cars.reduce((sum, c) => sum + c.pits.length, 0),
    penaltySeconds: race.cars.reduce((sum, c) => sum + c.penalty, 0),
    raceTime: +race.time.toFixed(3),
    longestStanding: +longest.toFixed(2),
    topSpeedKmh: +(fastest * 3.6).toFixed(1),
    smallestGap: +deepest.toFixed(4),
    ...events,
  };
  const order = race.order();
  if (stopAt === Infinity) {
    for (const c of race.cars)
      if (c.finishTime === null && !c.out) fail('każdy dojeżdża albo się wycofuje', c.driverId, 'meta', 'brak mety');
    // klasyfikacja: miejsca bez powtórzeń, zwycięzca ma komplet okrążeń, a suma okrążeń daje czas na mecie
    const places = finished.map((c) => c.finishPlace).sort((a, b) => a - b);
    if (places.some((p, i) => p !== i + 1)) fail('miejsca na mecie są kolejne', null, '1..n', places.join());
    const winner = order[0]!;
    if (finished.length && winner.lapTimes.length !== race.config.laps)
      fail('zwycięzca ma komplet okrążeń', winner.driverId, String(race.config.laps), String(winner.lapTimes.length));
    for (const c of finished) {
      const sum = c.lapTimes.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - c.finishTime!) > 0.01)
        fail('suma okrążeń to czas na mecie', c.driverId, c.finishTime!.toFixed(3), sum.toFixed(3));
    }
    problems.push(...compare(facts, options.expect ?? s.expect, race));
  }
  const failed = problems.length > 0;
  return {
    ...{ scenario: s.id, version: s.version, seed, status: failed ? 'FAIL' : 'PASS', note: '' },
    problems,
    steps: race.step,
    raceTime: +race.time.toFixed(3),
    wallMs: Math.round(performance.now() - from),
    hash: stateHash(race, false),
    marks,
    facts,
    table: order.map((c, i) => ({
      miejsce: i + 1,
      auto: c.driverId,
      czas: c.finishTime === null ? null : +(c.finishTime + c.penalty).toFixed(3),
      okrazenia: c.lapTimes.length,
      kary: c.penalty,
      postoje: c.pits.length,
      opony: [
        race.config.grid.find((g) => g.driverId === c.driverId)!.tyres ?? 'M',
        ...c.pits.map((p) => p.compound),
      ].join(' '),
      wycofany: c.out ? 'tak' : 'nie',
    })),
    recording: record(race),
    history,
  };
}
