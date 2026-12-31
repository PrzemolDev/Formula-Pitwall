/** Obsada i ustawienie wyścigu. Drużyny i kierowcy rywali są fikcyjni. */
import { lockSeed } from './locks.ts';
import { SkySource, type SkyPlan, type SkyStart } from './weather.ts';
import { WaterState } from './water-state.ts';
import { wetStarts } from './pit/weather-plan.ts';
import { LOCAL } from '../local.ts';
import type { Persona } from './battle/traits.ts';
import type { Tempo } from './params.ts';
import { getTrack, type Track, trackInfo } from './track.ts';
import { startPlans, timeOf, type StopPlan } from './pit/plan.ts';
import type { CrewStyle } from './pit/crew.ts';
import type { Compound } from './pit/state.ts';
import type { GridEntry, PlannedTempo, RaceConfig, RivalPlan } from './types.ts';
import type { SessionRules } from './quali.ts';

export interface Driver {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly code: string;
  /** Numer drużyny w tabeli barw. */
  readonly team: number;
}

const CARS: readonly Driver[] = [
  { id: 'fer', number: 19, name: 'Ferrand', code: 'FER', team: 4 },
  { id: 'lem', number: 24, name: 'Lemar', code: 'LEM', team: 1 },
  { id: 'prz', number: 17, name: 'Gracz', code: 'GRA', team: 0 },
  { id: 'var', number: 36, name: 'Varga', code: 'VAR', team: 7 },
  { id: 'sor', number: 52, name: 'Sorel', code: 'SOR', team: 3 },
  // druga piątka: jedzie tylko w dziesięciobolidowej stawce
  { id: 'tor', number: 8, name: 'Torvik', code: 'TOR', team: 2 },
  { id: 'kal', number: 41, name: 'Kalnis', code: 'KAL', team: 5 },
  { id: 'mir', number: 68, name: 'Miral', code: 'MIR', team: 6 },
  { id: 'ber', number: 90, name: 'Bergen', code: 'BER', team: 9 },
  { id: 'nov', number: 77, name: 'Novari', code: 'NOV', team: 10 },
];
/** Na własnym komputerze nazwy mogą być inne (src/local.ts). Wyścig ich nie używa, liczą się tylko identyfikatory. */
export const DRIVERS: readonly Driver[] = CARS.map((d) => ({ ...d, ...LOCAL.drivers[d.id] }));
/** Liczba bolidów w wyścigu do wyboru. Mniejsza stawka to zawsze początek pełnej listy kierowców. */
export const CAR_CHOICES = [5, 10] as const;
export type CarCount = (typeof CAR_CHOICES)[number];
/** Skład wyścigu z tyloma bolidami: jedyne miejsce, które decyduje, kto jedzie. */
export const roster = (cars: number): readonly Driver[] => DRIVERS.slice(0, cars);
export const PLAYER_ID = 'prz';
export const RIVAL_ID = 'lem';

export const driver = (id: string): Driver => DRIVERS.find((d) => d.id === id)!;

/**
 * Plan tempa rywala na cały wyścig: ten sam układ powtarza się co cztery okrążenia, dlatego rywal raz ucieka,
 * raz oszczędza i można go dogonić. Liczby to metry od linii startu w czterookrążeniowym układzie na Monzy;
 * na innym torze te same zmiany wypadają w tych samych częściach okrążenia.
 */
const PLAN_LAP = 5793;
const repeat = (pattern: ReadonlyArray<readonly [number, Tempo]>, laps: number, length: number): PlannedTempo[] =>
  Array.from({ length: Math.ceil(laps / 4) }, (_, k) =>
    pattern.map(([from, tempo]) => ({ from: k * length * 4 + (from * length) / PLAN_LAP, tempo })),
  ).flat();

const PLANS: Readonly<Record<string, { defends: boolean; tempos: ReadonlyArray<readonly [number, Tempo]> }>> = {
  fer: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [7200, 'save'],
      [11200, 'normal'],
      [18500, 'attack'],
    ],
  },
  lem: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [3000, 'save'],
      [8200, 'normal'],
      [13000, 'attack'],
      [19000, 'save'],
    ],
  },
  var: {
    defends: false,
    tempos: [
      [0, 'normal'],
      [4200, 'attack'],
      [9800, 'normal'],
      [15000, 'attack'],
      [20500, 'normal'],
    ],
  },
  sor: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [5400, 'attack'],
      [10600, 'save'],
      [14200, 'normal'],
      [19800, 'attack'],
    ],
  },
  // tylko w pokoju, w którym nikt nie wziął tego bolidu: gracz solo prowadzi go sam
  prz: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [5900, 'save'],
      [9200, 'normal'],
      [13600, 'attack'],
      [18200, 'normal'],
    ],
  },
  tor: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [6300, 'save'],
      [9600, 'attack'],
      [14800, 'normal'],
      [21000, 'save'],
    ],
  },
  kal: {
    defends: false,
    tempos: [
      [0, 'normal'],
      [3600, 'attack'],
      [8600, 'normal'],
      [16200, 'save'],
      [20000, 'attack'],
    ],
  },
  mir: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [8800, 'save'],
      [12600, 'attack'],
      [17400, 'normal'],
    ],
  },
  ber: {
    defends: false,
    tempos: [
      [0, 'normal'],
      [4800, 'save'],
      [7600, 'normal'],
      [11600, 'attack'],
      [16800, 'normal'],
    ],
  },
  nov: {
    defends: true,
    tempos: [
      [0, 'normal'],
      [6900, 'attack'],
      [12000, 'normal'],
      [15600, 'save'],
      [18900, 'attack'],
    ],
  },
};
const plan = (id: string, laps: number, length: number): RivalPlan | undefined => {
  const found = PLANS[id];
  return found && { defends: found.defends, tempos: repeat(found.tempos, laps, length) };
};

/**
 * Charaktery, gdy gospodarz je włączy: wszyscy mają te same auta, a różnią się tym, jak ważą decyzje. Charakter należy do
 * kierowcy, więc widać go przed startem przy wyborze bolidu i nie zmienia go nazwa gracza ani malowanie.
 */
export const CHARACTERS: Readonly<Record<string, Persona>> = {
  fer: 'patient',
  lem: 'defender',
  prz: 'balanced',
  var: 'aggressive',
  sor: 'balanced',
  tor: 'defender',
  kal: 'aggressive',
  mir: 'patient',
  ber: 'balanced',
  nov: 'aggressive',
};

/** Ustawienie na starcie: ciasne pola co 8 m albo luźne, w którym najpierw widać samo tempo. */
export type StartLayout = 'close' | 'spread';
/**
 * Pola luźnego startu: pięć aut stoi co 48-64 m, a większa stawka mieści się na tym samym odcinku, czyli co 24 m.
 * Dłuższy rząd zaczynałby się w Monako już za ostatnim zakrętem.
 */
const SPREAD_SLOTS = [0, 6, 14, 21, 28];
const SPREAD_STEP = 3;
const slotOf = (layout: StartLayout, i: number, cars: number): number =>
  layout === 'close' ? i : cars <= SPREAD_SLOTS.length ? SPREAD_SLOTS[i]! : i * SPREAD_STEP;
const PACE: Readonly<Record<string, number>> = {
  ...{ fer: 1.003, lem: 1, prz: 1, var: 0.998, sor: 1 },
  ...{ tor: 1.002, kal: 0.999, mir: 1.001, ber: 0.998, nov: 1 },
};

/** Jaka część różnicy od wspólnej bazy zostaje przy każdym ustawieniu osiągów. */
const SPREAD: Readonly<Record<RaceSetup['carPace'], number>> = { equal: 0, near: 0.5, varied: 1 };

/** Plan do zaproponowania: najszybszy, a gdy postój niepotrzebny, zwykłe pośrednie, o ile są prawie tak samo szybkie. */
const USUAL_MARGIN = 1;
export const firstPlan = (plans: readonly StopPlan[]): StopPlan | undefined => {
  const best = plans[0];
  if (!best || best.stops.length) return best;
  return plans.find((p) => p.first === 'M' && !p.stops.length && p.time <= best.time + USUAL_MARGIN) ?? best;
};
/** Opony na start dopasowane do toru, dystansu i pogody: dostaje je każdy, kto sam nie wybrał innych. */
export const startTyre = (
  { track, laps, weather }: Pick<RaceSetup, 'track' | 'laps' | 'weather'>,
  sky: SkyStart | null = null,
  tyreLaps = laps,
): Compound =>
  (weather === 'dynamic' && sky ? skyStarts(track, laps, sky, tyreLaps)[0]?.first : undefined) ??
  firstPlan(startPlans(getTrack(track, weather === 'rain', tyreLaps), laps))?.first ??
  (weather === 'rain' ? 'W' : 'M');

/** Plany od startu przy tych warunkach i tej prognozie, od najszybszego. tyreLaps: dystans, na który dobrano opony. */
export function skyStarts(trackId: string, laps: number, sky: SkyStart, tyreLaps = laps): readonly StopPlan[] {
  const { rain, outlook, unit } = sky;
  const { road, level } = skyRoad(trackId, tyreLaps, sky);
  return wetStarts(road, laps, { time: 0, rain, over: rain, water: level, outlook, unit });
}
/** Tor taki, jaki będzie na starcie przy zmiennej pogodzie, i średnia woda na linii jazdy. */
export function skyRoad(
  trackId: string,
  laps: number,
  sky: SkyStart,
): { readonly road: Track; readonly level: number } {
  const track = getTrack(trackId, false, laps);
  const water = new WaterState(track, sky.unit, sky.wind, 1, sky.rain);
  return { road: { ...track, water }, level: water.level };
}

/** Kolejność, w jakiej rywale wybierają spośród równie dobrych planów. Ziarno wyścigu ją przesuwa, więc nikt nie ma stale lepszego. */
const PLANNERS = [...DRIVERS.map((d) => d.id).filter((id) => id !== PLAYER_ID), PLAYER_ID];
/** O tyle sekund i taką część całego czasu plan rywala może być wolniejszy od najlepszego: dalej różnica jest mniejsza niż wpływ walki. */
const PLAN_MARGIN = 2;
const PLAN_PART = 0.0008;
/**
 * Plan opon rywala: jeden z równie dobrych, bez postoju, z jednym albo z dwoma. W suchym wyścigu z postojem rywale, jak w
 * prawdziwym Grand Prix, używają dwóch różnych mieszanek. Gracza to nie obowiązuje.
 */
function planOf(
  id: string,
  trackId: string,
  laps: number,
  stops: RaceSetup['stops'],
  seed: number,
  rain: boolean,
  sky: SkyStart | null,
  tyreLaps: number,
): Pick<StopPlan, 'first' | 'stops'> | null {
  const k = PLANNERS.indexOf(id);
  if (k < 0 || stops === 'none') return null;
  if (sky) {
    // przy zmiennej pogodzie zjazdy rozstrzygają się w wyścigu, a przed startem tylko opony na pierwsze okrążenia
    const plans = skyStarts(trackId, laps, sky, tyreLaps);
    const near = plans.filter((p) => p.time <= plans[0]!.time + PLAN_MARGIN);
    return near[(k + ((Math.imul(seed + 1, 2654435761) >>> 0) >>> 8)) % near.length]!;
  }
  const track = getTrack(trackId, rain, tyreLaps);
  const fair = startPlans(track, laps).filter(
    (p) =>
      (stops === 'auto' || p.stops.length === 1) &&
      (rain || p.stops.length === 0 || p.stops.some((s) => s.compound !== p.first)),
  );
  const best = fair[0];
  if (!best) return null;
  const most = best.time * (1 + PLAN_PART) + PLAN_MARGIN;
  const close = fair.filter((p) => p.time <= most);
  // gdy postój nikomu się nie opłaca, rywale ruszają na tych samych oponach, które gra podpowiada graczowi
  if (close.every((p) => p.stops.length === 0)) return firstPlan(fair) ?? null;
  // gospodarz losuje ziarno raz na wyścig i trafia ono do zapisu, więc po powrocie do gry plan jest ten sam
  const dice = Math.imul(seed + 1, 2654435761) >>> 0;
  const plan = close[(k + (dice >>> 8)) % close.length]!;
  // sąsiednie okrążenia są zwykle równie dobre, więc auta z tym samym planem nie zjeżdżają wszystkie naraz
  const shift = ((dice >>> ((24 + k) % 32)) & 1) === 1 ? 1 : 0;
  const moved = { first: plan.first, stops: plan.stops.map((s) => ({ ...s, lap: s.lap + shift })) };
  const time = timeOf(track, laps, moved);
  return time !== null && time <= most ? moved : plan;
}
/** Numer stanowiska w alei to numer drużyny, bo każda drużyna ma jedno. */
const boxOf = (id: string): number => DRIVERS.find((d) => d.id === id)!.team;

/** Bez pokoju człowiek prowadzi zawsze ten sam bolid. */
const SOLO: ReadonlySet<string> = new Set([PLAYER_ID]);

const grid = (
  trackId: string,
  laps: number,
  layout: StartLayout,
  withPlans: boolean,
  rivalStops: RaceSetup['stops'] = 'none',
  seed = 0,
  rain = false,
  characters: RaceSetup['characters'] = 'equal',
  carPace: RaceSetup['carPace'] = 'varied',
  cars = 5,
  humans: ReadonlySet<string> = SOLO,
  sky: SkyStart | null = null,
  tyreLaps = laps,
): GridEntry[] =>
  roster(cars).map(({ id }, i) => {
    const own =
      withPlans && !(id === PLAYER_ID && humans.has(id)) ? plan(id, laps, trackInfo(trackId).length) : undefined;
    const chosen = own ? planOf(id, trackId, laps, rivalStops, seed, rain, sky, tyreLaps) : null;
    const rival = own && chosen ? { ...own, stops: chosen.stops } : own;
    const entry = {
      driverId: id,
      slot: slotOf(layout, i, cars),
      pace: 1 + (PACE[id]! - 1) * SPREAD[carPace],
      tempo: 'normal' as const,
      box: boxOf(id),
      ...(chosen && { tyres: chosen.first }),
      ...(characters === 'varied' && { persona: CHARACTERS[id]! }),
    };
    return rival ? { ...entry, rival } : entry;
  });

/**
 * Obsada po zajęciu miejsc: auto prowadzone przez człowieka nie ma planu rywala, więc nikt poza graczem nie zmienia
 * mu tempa ani nie włącza obrony. Także wtedy, gdy gracz się rozłączy.
 */
export const withPlayers = (config: RaceConfig, drivers: ReadonlySet<string>): RaceConfig => ({
  ...config,
  grid: config.grid.map((entry) => {
    if (!drivers.has(entry.driverId)) return entry;
    const { rival: _, ...own } = entry;
    return own;
  }),
});

/** Opony graczy na start: wybrane albo podpowiedziane (startTyre). */
export const withTyres = (config: RaceConfig, tyres: Readonly<Record<string, Compound>>): RaceConfig => ({
  ...config,
  grid: config.grid.map((entry) => {
    const chosen = tyres[entry.driverId];
    return chosen ? { ...entry, tyres: chosen } : entry;
  }),
});

/** Pole startowe gracza w grze solo, jeśli sam go nie zmieni (od 1). */
export const PLAYER_PLACE = DRIVERS.findIndex((d) => d.id === PLAYER_ID) + 1;
/** Kolejność na polach, gdy kierowca rusza z wybranego miejsca (od 1). Pozostali zachowują kolejność między sobą. */
export const startOrder = (
  driverId = PLAYER_ID,
  place = PLAYER_PLACE,
  ids: readonly string[] = roster(DEFAULT_SETUP.cars).map((d) => d.id),
): readonly string[] => {
  const rest = ids.filter((id) => id !== driverId);
  return rest.length === ids.length ? ids : rest.toSpliced(place - 1, 0, driverId);
};
/** Ten sam wyścig, w którym kierowca rusza z wybranego miejsca. Pola zostają te same, zmieniają się tylko auta na nich. */
export const withPlace = (config: RaceConfig, driverId: string, place: number): RaceConfig => {
  const old = [...config.grid].sort((a, b) => a.slot - b.slot);
  const order = startOrder(
    driverId,
    place,
    old.map((g) => g.driverId),
  );
  return {
    ...config,
    grid: order.map((id, i) => ({ ...old.find((g) => g.driverId === id)!, slot: old[i]!.slot })),
  };
};

/** Ten sam wyścig z podaną kolejnością na polach: każdy kierowca stoi dokładnie na jednym. */
export const withOrder = (config: RaceConfig, order: readonly string[]): RaceConfig => {
  const slots = config.grid.map((g) => g.slot).sort((a, b) => a - b);
  return {
    ...config,
    grid: order.map((id, i) => ({ ...config.grid.find((g) => g.driverId === id)!, slot: slots[i]! })),
  };
};

/** Szybki wybór dystansu. Poza nim można podać każdą liczbę do długości prawdziwego Grand Prix (TrackInfo.laps). */
export const LAP_CHOICES = [3, 5, 10] as const;
export const lapsOn = (track: string, laps: number): number =>
  Math.min(trackInfo(track).laps, Math.max(1, Math.round(laps) || 1));

/**
 * race: sam wyścig, od razu na starcie. short: jedno okrążenie czasowe i wyścig. full: Q1, Q2, Q3 i wyścig.
 * sprint: krótkie kwalifikacje do sprintu, sprint, osobne kwalifikacje i główny wyścig.
 */
export type WeekendFormat = 'race' | 'short' | 'full' | 'sprint';
export const FORMAT_CHOICES: readonly WeekendFormat[] = ['race', 'short', 'full', 'sprint'];

/** Wszystko, co można wybrać przed wyścigiem. Ten sam zestaw wybiera gracz solo i gospodarz pokoju. */
export interface RaceSetup {
  readonly format: WeekendFormat;
  /** Trening przed kwalifikacjami. Bez weekendu nic nie znaczy. */
  readonly practice: boolean;
  readonly track: string;
  readonly laps: number;
  /** Ile bolidów jedzie, razem z ludźmi. Wolnymi prowadzi komputer. */
  readonly cars: CarCount;
  readonly layout: StartLayout;
  readonly drs: NonNullable<RaceConfig['drs']>;
  readonly contacts: NonNullable<RaceConfig['contacts']>;
  /**
   * Zjazdy rywali prowadzonych przez grę. 'auto': jeden w środku wyścigu, gdy jest dość długi, żeby był potrzebny,
   * 'one': jeden zawsze, 'none': do boksów zjeżdżają tylko gracze.
   */
  readonly stops: 'auto' | 'one' | 'none';
  readonly crew: CrewStyle;
  /** Pora dnia i pogoda: dwa niezależne wybory, stałe przez cały wyścig. */
  readonly timeOfDay: NonNullable<RaceConfig['timeOfDay']>;
  readonly weather: NonNullable<RaceConfig['weather']>;
  /** Przebieg zmiennej pogody: losowany albo powtarzalna próba. Przy stałej pogodzie nic nie znaczy. */
  readonly sky: SkyPlan;
  /** Co ma się wydarzyć: zwykły wyścig albo wypadek jednego z bolidów gry w połowie dystansu. */
  readonly scenario: NonNullable<RaceConfig['scenario']>;
  /** Kierowcy równi albo z różnymi charakterami. Domyślnie równi, żeby o wyniku nie decydował wybór bolidu. */
  readonly characters: 'equal' | 'varied';
  /** Osiągi bolidów: równe, z połową różnic albo z całymi. Domyślnie równe, bo różnica 0,5% rozstrzygała prawie każdy wyścig. */
  readonly carPace: NonNullable<RaceConfig['carPace']>;
  /** Wyrównywanie rywalizacji, domyślnie wyłączone. */
  readonly help: NonNullable<RaceConfig['help']>;
}
export const LAYOUT_CHOICES: readonly StartLayout[] = ['close', 'spread'];
export const DRS_CHOICES: ReadonlyArray<RaceSetup['drs']> = ['on', 'long', 'off'];
export const CONTACT_CHOICES: ReadonlyArray<RaceSetup['contacts']> = ['full', 'light'];
export const STOP_CHOICES: ReadonlyArray<RaceSetup['stops']> = ['auto', 'one', 'none'];
export const CREW_CHOICES: readonly CrewStyle[] = ['sure', 'real'];
export const TIME_CHOICES: ReadonlyArray<RaceSetup['timeOfDay']> = ['day', 'night'];
export const WEATHER_CHOICES: ReadonlyArray<RaceSetup['weather']> = ['dry', 'rain', 'dynamic'];
export const SCENARIO_CHOICES: ReadonlyArray<RaceSetup['scenario']> = ['none', 'crash'];
export const CHARACTER_CHOICES: ReadonlyArray<RaceSetup['characters']> = ['equal', 'varied'];
export const CAR_PACE_CHOICES: ReadonlyArray<RaceSetup['carPace']> = ['equal', 'near', 'varied'];
/** Bez 'light': w pomiarach nic nie zmieniało, więc nie udaje w menu działającego wyboru. */
export const HELP_CHOICES: ReadonlyArray<RaceSetup['help']> = ['off', 'friendly'];
export const DEFAULT_SETUP: RaceSetup = {
  format: 'race',
  practice: false,
  track: 'monza',
  laps: 3,
  cars: 10,
  layout: 'close',
  drs: 'on',
  contacts: 'full',
  stops: 'auto',
  crew: 'sure',
  timeOfDay: 'day',
  weather: 'dry',
  sky: 'natural',
  scenario: 'none',
  characters: 'equal',
  carPace: 'equal',
  help: 'off',
};
/** Same wybory, bez niczego, co przyszło razem z nimi: wspólne dla przeglądarki i serwera. */
export const setupOf = (from: RaceSetup): RaceSetup => {
  const { track, laps, cars, layout, drs, contacts, stops, crew, timeOfDay, weather, scenario } = from;
  const { characters, carPace, help, sky, format, practice } = from;
  return {
    ...{ format, practice },
    ...{ track, laps, cars, layout, drs, contacts, stops, crew, timeOfDay, weather, scenario },
    ...{ characters, carPace, help, sky },
  };
};

/** Sesja weekendu zamiast zwykłego wyścigu: dystans opon i pogody oraz przepisy treningu albo kwalifikacji. */
export interface SessionExtra {
  readonly tyreLaps?: number;
  readonly skyLaps?: number;
  readonly session?: SessionRules;
}

/** Pogoda wyścigu: co widać przed startem i ziarno całego przebiegu, które zna tylko strona prowadząca wyścig. */
export function skyFor(
  track: string,
  laps: number,
  skyPlan: SkyPlan,
  skySeed: number,
): Required<Pick<RaceConfig, 'sky' | 'skyPlan' | 'skySeed'>> {
  return { sky: new SkySource(track, laps, skyPlan, skySeed).start, skyPlan, skySeed };
}

/**
 * seed: ziarno losów wyścigu: blokady kół i czasy pracy mechaników. Losuje je gra albo serwer raz na wyścig i trafia ono do
 * zapisu. skySeed: osobne ziarno zmiennej pogody; w pokoju zna je tylko serwer. humans: kierowcy prowadzeni przez ludzi. Wolny bolid gracza dostaje w pokoju plan tak jak każdy inny.
 */
export function setupConfig(
  setup: RaceSetup,
  seed = 0,
  humans: ReadonlySet<string> = SOLO,
  skySeed = lockSeed(seed, 'pogoda'),
  extra: SessionExtra = {},
): RaceConfig {
  const { track, laps, layout, drs, contacts, stops, crew, timeOfDay, weather, scenario, characters, carPace } = setup;
  const sky = weather === 'dynamic' ? skyFor(track, extra.skyLaps ?? laps, setup.sky, skySeed) : null;
  return {
    ...{ trackId: track, laps, timeOfDay, weather, scenario },
    grid: grid(
      ...([track, laps, layout, true, stops, seed, weather === 'rain'] as const),
      ...([characters, carPace, setup.cars, humans, sky?.sky, extra.tyreLaps] as const),
    ),
    ...{ carPace, help: setup.help, drs, contacts, crew, seed },
    ...sky,
    ...extra,
  };
}
export const raceConfig = (laps: number, layout: StartLayout = 'close', trackId = 'monza'): RaceConfig => ({
  trackId,
  laps,
  grid: grid(trackId, laps, layout, true),
});
/** Ci sami kierowcy bez planu rywali: każdy trzyma tempo, które dostał. Do pomiarów i testów. */
export const steadyConfig = (laps: number, layout: StartLayout = 'spread', trackId = 'monza'): RaceConfig => ({
  trackId,
  laps,
  grid: grid(trackId, laps, layout, false),
});
