/**
 * Scenariusze prób: pliki JSON w folderze scenariusze/. Scenariusz mówi, jaki wyścig uruchomić i czego oczekiwać.
 * Nazwy ustawień są takie same jak w konfiguracji wyścigu (RaceSetup), więc nowe pole w grze działa tu bez zmian w kodzie.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trial } from '../../src/sim/pit/trials.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig, startTyre, withTyres, type RaceSetup } from '../../src/sim/setup.ts';
import { TRACKS } from '../../src/sim/track.ts';
import { TEMPOS, type Tempo } from '../../src/sim/params.ts';
import type { RaceConfig } from '../../src/sim/types.ts';
import { randomRace } from '../losowy-wyscig.ts';
import { grid22 } from '../stawka.ts';

/** Warunek na jednej liczbie z wyniku wyścigu, na przykład { "events.pit-stop": { "min": 1 } }. */
export interface Expected {
  readonly min?: number;
  readonly max?: number;
  readonly eq?: number;
}
export type Expectations = Readonly<Record<string, Expected>>;

export interface Scenario {
  readonly id: string;
  /** Rośnie przy każdej zmianie scenariusza, żeby raporty z różnych dni dało się porównać. */
  readonly version: number;
  readonly about: string;
  readonly track: string;
  readonly laps: number;
  readonly seed: number;
  /**
   * 'gra': zwykła czwórka z gry, autem gracza kieruje autopilot, który słucha rad inżyniera.
   * 'losowa': numer wyścigu wyznacza osiągi, tempa i obronę (jak npm run losowe). 'duza': stawka 22 aut.
   * 'proba': gotowa próba z gry o nazwie z pola trial, na przykład wypadek z Safety Carem.
   */
  readonly field: 'gra' | 'losowa' | 'duza' | 'proba';
  readonly trial: string | null;
  readonly cars: number;
  /** Pozostałe pola RaceSetup: drs, contacts, stops, crew, layout, timeOfDay, weather, scenario. */
  readonly setup: Readonly<Record<string, string>>;
  readonly tempo: Tempo;
  /** Każde auto przez cały wyścig na tej mieszance, także po zjeździe. */
  readonly tyresAlways: string | null;
  readonly expect: Expectations;
  /** Zestawy, do których należy scenariusz. */
  readonly sets: readonly string[];
}

const FIELDS = ['gra', 'losowa', 'duza', 'proba'];
const KEYS = [
  'id',
  'version',
  'about',
  'track',
  'laps',
  'seed',
  'field',
  'cars',
  'setup',
  'tempo',
  'tyresAlways',
  'trial',
];

/** Sprawdza plik i uzupełnia wartości domyślne. Literówka w nazwie pola jest błędem, a nie cichym pominięciem. */
export function readScenario(raw: Record<string, unknown>, file: string): Scenario {
  const wrong = (what: string): never => {
    throw new Error(`Scenariusz ${file}: ${what}`);
  };
  for (const key of Object.keys(raw)) if (![...KEYS, 'expect', 'sets'].includes(key)) wrong(`nieznane pole „${key}”`);
  const s = {
    ...{ version: 1, about: '', track: 'monza', laps: 3, seed: 1, field: 'gra', cars: 4, setup: {} },
    ...{ tempo: 'normal', tyresAlways: null, trial: null, expect: {}, sets: [] },
    ...raw,
  } as unknown as Scenario;
  if (!/^[a-z0-9-]+$/.test(s.id ?? '')) wrong('pole id musi mieć same małe litery, cyfry i myślniki');
  if (!TRACKS.some((t) => t.id === s.track)) wrong(`nie ma toru „${s.track}”`);
  for (const [name, from] of [
    ['laps', 1],
    ['seed', 0],
    ['cars', 1],
    ['version', 1],
  ] as const)
    if (!Number.isInteger(s[name]) || s[name] < from) wrong(`${name} musi być liczbą całkowitą od ${from}`);
  if (!FIELDS.includes(s.field)) wrong(`field to jedno z: ${FIELDS.join(', ')}`);
  if ((s.field === 'proba') !== !!trial(s.trial ?? ''))
    wrong('field „proba” wymaga nazwy istniejącej próby w polu trial');
  if (!(TEMPOS as readonly string[]).includes(s.tempo)) wrong(`tempo to jedno z: ${TEMPOS.join(', ')}`);
  for (const [name, e] of Object.entries(s.expect))
    for (const [k, v] of Object.entries(e))
      if (!['min', 'max', 'eq'].includes(k) || typeof v !== 'number') wrong(`niepoprawne oczekiwanie ${name}.${k}`);
  return s;
}

/** Nazwy scenariuszy w folderze, bez czytania plików. */
export const scenarioNames = (dir: string): string[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !['kamery.json', 'sekwencje.json'].includes(f))
    .map((f) => f.slice(0, -5));

/**
 * only: tylko te scenariusze. Audyt puszcza nowe scenariusze także na starszej grze, a ta może nie znać nowego toru,
 * więc plik, o który nikt nie prosił, nie może zatrzymać porównania. Bez only sprawdzane są wszystkie pliki.
 */
export function loadScenarios(dir: string, only?: readonly string[]): Scenario[] {
  const all = scenarioNames(dir)
    .filter((name) => !only || only.includes(name))
    .map((name) => `${name}.json`)
    .sort()
    .map((f) => {
      const s = readScenario(JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>, f);
      if (`${s.id}.json` !== f) throw new Error(`Scenariusz ${f}: id „${s.id}” nie zgadza się z nazwą pliku`);
      return s;
    });
  if (!all.length) throw new Error(`Brak scenariuszy w ${dir}`);
  return all;
}

/** Wartości, które oznaczają dotychczasową grę: dopóki gra nie ma pola, można je poprosić bez skutku. */
const AS_BEFORE: Readonly<Record<string, string>> = {
  timeOfDay: 'day',
  weather: 'dry',
  scenario: 'none',
  characters: 'equal',
};

/** Ustawienia, których ta wersja gry jeszcze nie zna. Taki scenariusz jest pomijany z nazwą brakującej funkcji. */
export const missingIn = (setup: Readonly<Record<string, unknown>>): string[] =>
  Object.entries(setup)
    .filter(([key, value]) => !(key in DEFAULT_SETUP) && AS_BEFORE[key] !== value)
    .map(([key, value]) => `${key}=${value}`);

export const setupOf = (s: Scenario): RaceSetup => {
  const known = Object.fromEntries(Object.entries(s.setup).filter(([key]) => key in DEFAULT_SETUP));
  // scenariusze sprzed wersji 0.6.0 i wzorce obrazu powstały dla pięciu aut, więc większą stawkę trzeba podać wprost
  const cars = Number(s.setup.cars ?? 5);
  return { ...DEFAULT_SETUP, ...known, cars, track: s.track, laps: s.laps } as RaceSetup;
};

/** Konfiguracja wyścigu dla podanego ziarna: ta sama w Node.js i w oknie gry. */
export function configOf(s: Scenario, seed: number): RaceConfig {
  if (s.field === 'proba') return { ...trial(s.trial!)!.config, seed };
  // gracz rusza na oponach z pierwszej propozycji, tak jak w oknie gry
  const setup = setupOf(s);
  const base = withTyres(setupConfig(setup, seed), { [PLAYER_ID]: startTyre(setup) });
  if (s.field === 'gra') return base;
  const grid = s.field === 'duza' ? grid22(s.cars) : randomRace(s.cars, seed, s.track).config.grid;
  return { ...base, grid };
}
