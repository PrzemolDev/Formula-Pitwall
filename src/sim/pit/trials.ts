/**
 * Próby: powtarzalne wyścigi do obejrzenia jednej sytuacji. Próby postoju zaczynają się kilkanaście sekund przed ostatnią
 * chwilą na wezwanie i gracz sam naciska BOX. Próby wypadku zaczynają się kilka sekund przed pęknięciem opony rywala,
 * a dalej o wszystkim decyduje gra. Ta sama próba daje zawsze ten sam układ aut i te same losy.
 */
import { Race } from '../race.ts';
import { PLAYER_ID } from '../setup.ts';
import type { GridEntry, RaceConfig } from '../types.ts';

export type TrialId =
  | ('czysty' | 'ruch' | 'kara' | 'kolejka' | 'kolo' | 'vsc' | 'safety-car')
  | ('przejazd' | 'stop-go' | 'skrzydlo' | 'zawieszenie');

export interface Trial {
  readonly id: TrialId;
  readonly name: string;
  readonly note: string;
  readonly config: RaceConfig;
  /** Droga gracza, na której próba oddaje mu sterowanie. Bez niej liczy się wjazd do alei. */
  readonly from?: number;
}

/** Okrążenie, na którego końcu gracz ma zjechać. */
export const TRIAL_LAP = 2;
/** Tyle sekund przed ostatnią chwilą na wezwanie zaczyna się próba. */
const EARLY = 13;

const entry = (driverId: string, slot: number, box: number, more: Partial<GridEntry> = {}): GridEntry => ({
  driverId,
  slot,
  pace: 1,
  tempo: 'normal',
  box,
  ...more,
});
const stop = (lap: number, compound: 'S' | 'M' | 'H') => ({ tempos: [], defends: false, stops: [{ lap, compound }] });
const race = (grid: readonly GridEntry[], more: Partial<RaceConfig> = {}): RaceConfig => ({
  trackId: 'monza',
  laps: 4,
  grid,
  drs: 'on',
  contacts: 'full',
  crew: 'sure',
  seed: 7,
  ...more,
});

/** Wypadek: autu jadącemu przed graczem pęka opona na wskazanej drodze. Rozstrzygnięcie nie jest wpisane w próbę. */
const crash = (fault: number): readonly GridEntry[] => [
  entry('fer', 0, 4),
  entry('lem', 26, 1, { rival: { tempos: [], defends: false, stops: [], fault } }),
  entry('prz', 70, 0),
  entry('var', 100, 7),
  entry('sor', 110, 3),
];
/** Tyle metrów przed miejscem pęknięcia jest gracz na początku próby wypadku. */
const BEFORE_CRASH = 620;

export const TRIALS: readonly Trial[] = [
  {
    id: 'czysty',
    name: 'Czysty postój',
    note: 'droga wolna, zielone światło od razu',
    config: race([
      entry('fer', 0, 4),
      entry('prz', 8, 0),
      entry('lem', 30, 1),
      entry('var', 44, 7),
      entry('sor', 54, 3),
    ]),
  },
  {
    id: 'ruch',
    name: 'Rywal w alei',
    note: 'mechanicy skończyli, ale nadjeżdża auto: czekaj',
    config: race([
      entry('fer', 0, 4),
      entry('prz', 3, 0),
      entry('lem', 48, 5, { rival: stop(TRIAL_LAP, 'H') }),
      entry('var', 54, 7),
      entry('sor', 64, 3),
    ]),
  },
  {
    id: 'kara',
    name: 'Kara 5 sekund',
    note: 'najpierw kara na stanowisku, potem opony',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        trial: { penalties: { prz: 5 } },
      },
    ),
  },
  {
    id: 'przejazd',
    name: 'Przejazd karny',
    note: 'przez aleję bez zatrzymania i bez zmiany opon',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        trial: { passes: { prz: 'drive' } },
      },
    ),
  },
  {
    id: 'stop-go',
    name: 'Stop & Go',
    note: '10 sekund postoju, nikt nie dotyka auta',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        trial: { passes: { prz: 'stop' } },
      },
    ),
  },
  {
    id: 'skrzydlo',
    name: 'Złamane skrzydło',
    note: 'mechanicy wymieniają przednie skrzydło',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        laps: 10,
        trial: { damage: { prz: { wing: [0.15, 0.8], paint: [0.3, 1] } } },
      },
    ),
  },
  {
    id: 'zawieszenie',
    name: 'Uszkodzony bok',
    note: 'zawieszenie i podłoga: tego w boksie nie naprawią',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        trial: { damage: { prz: { arm: [0.45, 0], floor: [0.75, 0], rear: [0.5, 0], paint: [1, 0] } } },
      },
    ),
  },
  {
    id: 'kolejka',
    name: 'Dwa auta zespołu',
    note: 'drugie auto stoi na Twoim stanowisku',
    config: race([
      entry('lem', 0, 0, { rival: stop(TRIAL_LAP, 'S') }),
      entry('prz', 28, 0),
      entry('fer', 50, 4),
      entry('var', 60, 7),
      entry('sor', 70, 3),
    ]),
  },
  {
    id: 'kolo',
    name: 'Kłopot z kołem',
    note: 'jedno koło trzeba dokręcić drugi raz',
    config: race(
      [entry('fer', 0, 4), entry('prz', 8, 0), entry('lem', 30, 1), entry('var', 44, 7), entry('sor', 54, 3)],
      {
        trial: { retry: { prz: 3 } },
      },
    ),
  },
  {
    id: 'vsc',
    name: 'Wypadek i VSC',
    note: 'Monza: rywalowi pęka opona, gra ogłasza VSC',
    config: race(crash(8747), { laps: 6, seed: 114 }),
    from: 8747 - BEFORE_CRASH,
  },
  {
    id: 'safety-car',
    name: 'Wypadek i Safety Car',
    note: 'Monako: auto zostaje przy torze, wyjeżdża Safety Car',
    config: race(crash(5040), { trackId: 'monaco', laps: 6, seed: 113 }),
    from: 5040 - BEFORE_CRASH,
  },
];
export const trial = (id: string): Trial | undefined => TRIALS.find((t) => t.id === id);

/** Droga gracza, na której próba oddaje mu sterowanie. */
export function trialStart(race: Race, from?: number): number {
  const { pits } = race;
  if (from !== undefined) return from;
  if (!pits) return 0;
  // na prostej przed ostatnim zakrętem auto jedzie około 80 m/s
  return pits.entryOn(TRIAL_LAP) - pits.lane.decide - EARLY * 78;
}

/** Przewija wyścig do początku próby. Liczy te same kroki co zwykła jazda, więc wynik jest powtarzalny. */
export function skipToTrial(race: Race, from?: number): void {
  const start = trialStart(race, from);
  const car = race.car(PLAYER_ID);
  while (car.distance < start && !race.over) race.advance();
}
