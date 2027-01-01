/**
 * Wyścig: stan wszystkich aut i jeden krok obliczeń. Działa tak samo w przeglądarce i w Node.js,
 * nie zna grafiki, interfejsu ani klawiatury i nie losuje niczego.
 */
import { puddleGrip, underWheels, wetAt } from './water.ts';
import { WaterState, WATER_EVERY, type SavedWater } from './water-state.ts';
import { cloudNow, nextSky, rainNow, sameSky, skyAt, SKY_EVERY, SkySource, type SkyState } from './weather.ts';
import { textMark } from './mark.ts';
import { compareMoments, forbid, type Moment, type RuleId, type Verdict } from '../rules/types.ts';
import {
  type Choice,
  BattleDriver,
  type Clock,
  type DriverMemory,
  type Intent,
  type Mistake,
  type Orders,
} from './battle/driver.ts';
import { helpedBy } from './battle/help.ts';
import { fromOutside } from './battle/observe.ts';
import type { Situation } from './battle/situation.ts';
import {
  canWait,
  cheapStop,
  plannedTempo,
  rivalStop,
  stopsAfter,
  rivalTempo,
  timeAhead,
  wantsBoost,
  wantsToDefend,
} from './battle/rivals.ts';
import { boostAllowed, boostVerdict, type BoostFacts } from '../rules/energy.ts';
import { impulses, nextStore } from './energy.ts';
import {
  crippled,
  force,
  gradeOf,
  handling,
  harmOf,
  INTACT,
  newWing,
  strike,
  undriveable,
  whole,
  wingBroken,
  type Blow,
  type Place,
} from './damage.ts';
import { levelOf, resolveContacts, stopAtWall, type Body, type Touch } from './contact.ts';
import { crossingTime } from './crossing.ts';
import { pitLane } from './pit/lane.ts';
import { PitSystem, type PitMove } from './pit/system.ts';
import { QualiSession, RUNS, type SessionRules, type SessionState } from './quali.ts';
import { DrsSystem, type DrsState, type DrsView } from './drs.ts';
import { braking, clamp, scaled } from './motion.ts';
import { RaceControl, type ControlState } from './control.ts';
import { Officials, type Announce, type Debt, type DriverFacts } from './officials.ts';
import {
  BURST,
  CAR,
  COMPOUNDS,
  compoundsOn,
  CONTACT,
  COOL_DOWN,
  CRASH,
  DAMAGE,
  DT,
  DYNAMIC,
  ENERGY,
  ERROR,
  LOCK,
  FOLLOW,
  GRID,
  PARKING,
  START,
  STEPS_PER_SECOND,
  TEMPO,
  TEMPOS,
  TROUBLE,
  TYRES,
  WET,
  type Compound,
  type Tempo,
} from './params.ts';
import { gripProfile, speedProfile, type SpeedProfile } from './profile.ts';
import { queueMove, type Move } from './queue.ts';
import { around, type Seen, type Trace } from './seen.ts';
import { Timing } from './timing.ts';
import { getTrack, halfAt, openAt, sample, wallAt, type Track } from './track.ts';
import { neutralSpeed } from './safety-car.ts';
import { escapeSide, halfAcross, recover, restOf, type Trouble } from './trouble.ts';
import { lockEffect, lockSeed, nextLock, nextLuck, nextSlip } from './locks.ts';
import { limp, slideOf, straightOn } from './burst.ts';
import { crashFrom, crashSlide, crashVictim } from './scenario.ts';
import { backOut } from './stuck.ts';
import { lapsAt } from './forecast.ts';
import { crowded, mustStop, suggested, type Worn } from './pit/advice.ts';
import { priceOf, prepareWeather, wetPlan, type Conditions, type WetPlan } from './pit/weather-plan.ts';
import { wingTime } from './pit/crew.ts';
import { wingGain } from './pit/repair.ts';
import { pitForecast } from './pit/forecast.ts';
import { asphaltAt, fitTyres, freshTyres, onWater, tyreGrip, useTyres, type TyreUse } from './tyres.ts';
import { brakingZones, zoneAhead } from './corners.ts';
import {
  drsIn,
  MODES,
  startTyres,
  type CarState,
  type Command,
  type GridEntry,
  type Phase,
  type RaceConfig,
  type RaceEvent,
  type RivalPlan,
} from './types.ts';

/** Krok, w którym gasną światła. Od niego liczy się czas wyścigu. */
export const LIGHTS_OUT_STEP = Math.round((START.lights * START.lightInterval + START.hold) * STEPS_PER_SECOND);

/** Ile ostatnich kroków pamiętamy, żeby kierowca reagował na ruch rywala z opóźnieniem. */
const TRAIL = Math.round(0.3 * STEPS_PER_SECOND) + 1;
/** Jazda gęsiego pamięta dokładnie tyle kroków co wersja 0.1.1. */
const QUEUE_TRAIL = Math.round(FOLLOW.headway * STEPS_PER_SECOND) + 1;

interface CarRuntime {
  readonly entry: GridEntry;
  readonly startDistance: number;
  readonly startLateral: number;
  /** Ruch z ostatnich kroków, najnowszy na początku. */
  readonly trail: Trace[];
  /** Profile linii wyścigowej do jazdy gęsiego. */
  readonly profiles: Readonly<Record<string, SpeedProfile>> | null;
  readonly driver: BattleDriver | null;
}

/** Powód utraty panowania zapisany w zdarzeniu. */
const CAUSE: Readonly<Record<Trouble['cause'], string>> = {
  late: 'za późne hamowanie',
  slide: 'uślizg tyłu',
  contact: 'kontakt',
  burst: 'pęknięta opona',
  crash: 'utrata panowania',
};
const NOTHING: DriverFacts = { claim: null, movedAt: -100 };

/** Pełny stan wyścigu w danym kroku. Razem z konfiguracją wystarcza, żeby liczyć dalej bez odtwarzania od startu. */
export interface SavedRace {
  readonly step: number;
  readonly phase: Phase;
  readonly cars: readonly CarState[];
  readonly trails: ReadonlyArray<readonly Trace[]>;
  readonly drivers: ReadonlyArray<DriverMemory | null>;
  readonly passages: ReadonlyArray<readonly number[]>;
  readonly leads: ReadonlyArray<readonly number[]>;
  readonly pending: readonly Command[];
  readonly log: readonly Command[];
  readonly events: readonly RaceEvent[];
  readonly eventsMark: number;
  readonly finishers: number;
  readonly lastFinish: number;
  readonly drs: DrsState;
  readonly water?: SavedWater;
  readonly sky?: SkyState;
  readonly officials: Officials['state'];
  readonly control: ControlState | null;
  readonly session?: SessionState;
}

/** Auto, które stoi i zostaje dokładnie tam, gdzie jest. */
/** Rywal, który może odłożyć zjazd, decyduje tyle sekund przed ostatnią chwilą. */
const DECIDE_LATE = 5;
/** Tyle sekund przed ostatnią chwilą rywal rozstrzyga zjazd przy zmiennej pogodzie. */
const WEATHER_DECIDE = 2;
const parked = ({ distance, lateral, heldAt }: CarState): Move => ({
  distance,
  lateral,
  lateralSpeed: 0,
  speed: 0,
  acceleration: 0,
  held: false,
  heldAt,
});

export class Race {
  readonly config: RaceConfig;
  readonly track: Track;
  readonly cars: CarState[];
  readonly timing: Timing;
  /** Wykonane polecenia w kolejności działania: razem z config wystarczą do odtworzenia wyścigu. */
  readonly log: Command[] = [];
  /** Rejestr walki: ataki, odpuszczenia, obrony i zmiany pozycji wraz z powodem i przepisem. */
  readonly events: RaceEvent[] = [];
  readonly drs: DrsSystem;
  /** Zmienna pogoda: woda na torze i bieżący opad. Null przy stałej pogodzie. */
  readonly water: WaterState | null;
  sky: SkyState | null;
  /** Zna cały przebieg pogody; ma go tylko strona prowadząca wyścig. */
  private readonly source: SkySource | null;
  readonly officials: Officials;
  /** Dyrekcja: VSC i Safety Car. Null w jeździe gęsiego, w której nikt nie walczy i nic się nie psuje. */
  readonly control: RaceControl | null;
  /** Aleja serwisowa albo null, gdy tor nie ma jej danych. */
  readonly pits: PitSystem | null;
  /** Trening albo kwalifikacje; null w wyścigu. */
  readonly session: QualiSession | null;
  step = 0;
  phase: Phase = 'countdown';
  private readonly runtime: CarRuntime[];
  /** Numery aut w kolejności identyfikatorów. */
  private readonly byId: readonly number[];
  private found: RaceEvent[] = [];
  private pending: Command[] = [];
  private finishers = 0;
  private lastFinish = Infinity;
  /** Lider na torze w tym kroku: po zjeździe Safety Cara to on prowadzi stawkę. */
  private front: CarState | null = null;
  /** Skrót treści wszystkich zdarzeń: dwa wyścigi z tą samą liczbą, ale innymi decyzjami, mają inny. */
  private eventsMark = 0;
  /** passed[i][j] = 1, gdy auto i jest przed j; zmienia się dopiero po pełnym minięciu. */
  private readonly leads: number[][];

  constructor(config: RaceConfig) {
    if (!Number.isInteger(config.laps) || config.laps < 1) throw new Error('Liczba okrążeń musi być dodatnia.');
    const ids = new Set(config.grid.map((g) => g.driverId));
    const slots = new Set(config.grid.map((g) => g.slot));
    if (ids.size !== config.grid.length || slots.size !== config.grid.length)
      throw new Error('Każdy kierowca może mieć tylko jedno auto i własne pole startowe.');
    this.config = config;
    const road = getTrack(config.trackId, config.weather === 'rain', config.tyreLaps ?? config.laps);
    const { sky } = config;
    const dynamic = config.weather === 'dynamic';
    if (dynamic && !sky) throw new Error('Zmienna pogoda wymaga warunków na starcie.');
    this.water = dynamic ? new WaterState(road, sky!.unit, sky!.wind, config.grid.length, sky!.rain) : null;
    this.sky = dynamic ? skyAt(sky!) : null;
    this.source =
      dynamic && config.skySeed !== undefined
        ? new SkySource(config.trackId, config.skyLaps ?? config.laps, config.skyPlan ?? 'natural', config.skySeed)
        : null;
    this.track = this.water ? { ...road, water: this.water } : road;
    if (this.water) prepareWeather(this.track);
    this.timing = new Timing(this.track, config.grid.length);
    const queue = config.style === 'queue';
    this.runtime = config.grid.map((entry) => {
      const startLateral = entry.slot % 2 ? GRID.lateral : -GRID.lateral;
      return {
        entry,
        startDistance: -(GRID.first + GRID.spacing * entry.slot),
        startLateral,
        trail: [],
        profiles: queue
          ? Object.fromEntries(
              [...Object.entries(TEMPO), ['coolDown', COOL_DOWN] as const].map(([name, p]) => [
                name,
                speedProfile(this.track, scaled(p, entry.pace)),
              ]),
            )
          : null,
        driver: queue ? null : new BattleDriver(this.track, entry, startLateral),
      };
    });
    const seed = config.seed ?? 0;
    for (const { driver, entry } of this.runtime) if (driver) driver.luck = lockSeed(seed, `${entry.driverId}/pomyłki`);
    this.cars = this.runtime.map(({ entry, startDistance, startLateral, driver }) => ({
      driverId: entry.driverId,
      distance: startDistance,
      lateral: startLateral,
      lateralSpeed: 0,
      speed: 0,
      acceleration: 0,
      tempo: entry.tempo,
      lane: driver?.lane ?? 0,
      mode: 'free',
      rivalId: null,
      defendUntil: null,
      guarding: false,
      lap: 0,
      lapStart: 0,
      lapTimes: [],
      sectors: [],
      held: false,
      heldAt: -Infinity,
      finishTime: null,
      finishPlace: 0,
      trouble: null,
      drs: false,
      damage: INTACT,
      hits: [],
      energy: 1,
      boost: 0,
      boostAt: 0,
      boosts: 0,
      spent: 0,
      penalty: 0,
      passPenalty: 0,
      pass: null,
      contacts: 0,
      tyres: freshTyres(startTyres(config, entry), 0, startDistance),
      locked: -1,
      lockLuck: lockSeed(seed, entry.driverId),
      lockCorner: -1,
      lockFor: 0,
      lockForce: 0,
      lockFade: 0,
      slipFor: 0,
      slipForce: 0,
      slipSide: 0,
      slipLuck: lockSeed(seed, `${entry.driverId}/gaz`),
      slipCorner: -1,
      box: null,
      pit: null,
      burst: null,
      out: null,
      pits: [],
      stops: null,
    }));
    this.byId = this.cars.map((_, i) => i).sort((a, b) => (this.cars[a]!.driverId < this.cars[b]!.driverId ? -1 : 1));
    this.drs = new DrsSystem(this.track, this.cars.length, queue ? 'off' : drsIn(config));
    const announce: Announce = (kind, car, extra) =>
      void this.found.push({
        step: this.step,
        time: this.time + DT,
        kind,
        driverId: car.driverId,
        rivalId: extra.rivalId ?? null,
        corner: extra.corner ?? zoneAhead(this.track, car.distance).zone.name,
        lap: car.lap,
        inside: false,
        lead: extra.lead ?? 0,
        reason: extra.reason ?? '',
        rule: extra.rule ?? null,
      });
    this.officials = new Officials(this.track, this.cars.length, announce);
    const lane = queue ? null : pitLane(this.track);
    this.pits =
      lane &&
      new PitSystem(
        this.track,
        lane,
        config.grid,
        {
          ...{ seed: config.seed ?? 0, laps: config.laps, crew: config.crew ?? 'sure' },
          ...{ retry: config.trial?.retry ?? {}, wait: config.session !== undefined },
        },
        announce,
      );
    this.control = queue
      ? null
      : new RaceControl(this.track, this.pits, this.cars.length, config.laps, config.seed ?? 0, announce);
    const { pits } = this;
    if (config.session && !pits) throw new Error('Ta sesja wymaga toru z aleją serwisową.');
    // zjazd możliwy jeszcze na tym albo na następnym okrążeniu, ale nigdy na ostatnim
    if (pits && !config.session)
      this.officials.passUntil = (car) => {
        const next = pits.nextLap(car);
        return next < config.laps ? Math.min(next + 1, config.laps - 1) : null;
      };
    for (const c of this.cars) {
      const seconds = config.trial?.penalties?.[c.driverId];
      const pass = config.trial?.passes?.[c.driverId];
      const damage = config.trial?.damage?.[c.driverId];
      if (damage) c.damage = { ...INTACT, ...damage };
      if (seconds) this.officials.give(c, seconds, 0);
      if (pass) this.officials.give(c, 0, 0, pass);
    }
    this.leads = this.cars.map((a) => this.cars.map((b) => (a.distance > b.distance ? 1 : 0)));
    this.session = config.session ? this.openSession(config.session) : null;
  }

  private openSession(rules: SessionRules): QualiSession {
    this.officials.session = true;
    this.control!.local = true;
    // zgoda na DRS wynika z okrążenia pomiarowego, więc nie ma blokady po starcie
    for (const c of this.drs.state.cars) c.locked = -1;
    const race = this;
    return new QualiSession(rules, {
      ...{ track: this.track, cars: this.cars, entries: this.config.grid, pits: this.pits! },
      seed: this.config.seed ?? 0,
      get conditions() {
        return race.conditions;
      },
      yellow: (distance) => this.officials.yellowAt(distance, this.time),
      announce: (kind, car, extra) =>
        race.say(kind, car, extra.reason ?? '', extra.rule ?? null, extra.lead ?? 0, extra.rivalId ?? null),
      reset: (i, side) => {
        const { trail, driver } = race.runtime[i]!;
        trail.length = 0;
        driver?.fromPits(side);
      },
    });
  }

  /** Czas od zgaśnięcia świateł; ujemny podczas odliczania. */
  get time(): number {
    return (this.step - LIGHTS_OUT_STEP) * DT;
  }

  /** Ile świateł startowych pali się teraz. */
  get lights(): number {
    // trening i kwalifikacje nie mają wspólnego startu
    if (this.session || this.step >= LIGHTS_OUT_STEP) return 0;
    return Math.min(START.lights, Math.floor((this.step * DT) / START.lightInterval) + 1);
  }

  /**
   * Wyścig skończony, wszystkie auta stoją, a służby zabrały ostatni wrak: nie ma już czego liczyć. Wyniki na to nie
   * czekają, bo są gotowe już przy phase „finished”.
   */
  get over(): boolean {
    return this.phase === 'finished' && this.cars.every((c) => c.speed === 0 && !this.cleaning(c));
  }
  /** Rozbite auto, po które służby jeszcze idą. Jazdy gęsiego (wzorzec z 0.1.1) nikt nie nadzoruje. */
  private cleaning({ out }: CarState): boolean {
    return out !== null && !out.cleared && this.config.style !== 'queue';
  }

  /** Dane spoza stanu aut, od których zależy dalszy przebieg: ślad ruchu, oczekujące polecenia i meta. */
  *internals(withPending = true): Generator<number> {
    yield this.finishers;
    yield ['countdown', 'racing', 'finished'].indexOf(this.phase);
    for (const { trail, driver } of this.runtime) {
      for (const t of trail) {
        yield t.distance;
        yield t.speed;
        yield t.acceleration;
      }
      if (driver) yield* driver.internals();
    }
    for (const c of this.cars) {
      yield c.lateralSpeed;
      yield c.lane;
      yield MODES.indexOf(c.mode);
      yield this.cars.findIndex((car) => car.driverId === c.rivalId);
      yield c.defendUntil ?? -1;
      yield c.penalty;
      yield c.passPenalty;
      yield c.contacts;
      yield c.energy;
      yield c.boost;
      yield c.boostAt;
      yield c.boosts;
      yield textMark(JSON.stringify(c.trouble));
      const { compound, set, fittedAt, wear, temperature } = c.tyres;
      yield COMPOUNDS.indexOf(compound);
      yield set;
      yield fittedAt;
      yield wear;
      yield temperature;
      yield c.locked;
      yield c.lockLuck;
      yield c.lockCorner;
      yield c.lockFor;
      yield c.lockForce;
      yield c.lockFade;
      yield c.slipFor;
      yield c.slipForce;
      yield c.slipSide;
      yield c.slipLuck;
      yield c.slipCorner;
      yield textMark(JSON.stringify([c.box, c.pit, c.pits, c.burst, c.out, c.pass, c.damage, c.hits]));
    }
    yield textMark(JSON.stringify(this.drs.state));
    if (this.water) {
      yield* this.water.internals();
      yield textMark(JSON.stringify(this.sky));
    }
    yield this.officials.mark();
    yield this.control?.mark() ?? 0;
    for (const row of this.leads) yield* row;
    yield this.events.length;
    yield this.eventsMark;
    yield this.lastFinish;
    if (this.session) yield this.session.mark();
    if (!withPending) return;
    for (const c of this.pending) {
      yield c.step;
      yield this.cars.findIndex((car) => car.driverId === c.driverId);
      yield textMark(JSON.stringify(c));
    }
  }

  save(): SavedRace {
    return {
      step: this.step,
      phase: this.phase,
      cars: this.cars.map((c) => ({ ...c, lapTimes: [...c.lapTimes], sectors: [...c.sectors] })),
      trails: this.runtime.map(({ trail }) => [...trail]),
      drivers: this.runtime.map(({ driver }) => driver?.save() ?? null),
      passages: this.timing.save(),
      leads: this.leads.map((row) => [...row]),
      pending: [...this.pending],
      log: [...this.log],
      events: [...this.events],
      eventsMark: this.eventsMark,
      finishers: this.finishers,
      lastFinish: this.lastFinish,
      drs: JSON.parse(JSON.stringify(this.drs.state)) as DrsState,
      officials: this.officials.save(),
      control: this.control?.save() ?? null,
      ...(this.session && { session: this.session.save() }),
      ...(this.water && this.sky && { water: this.water.save(), sky: this.sky }),
    };
  }

  /** Wyścig od zapisanego kroku. Dalszy ciąg jest bit w bit taki sam jak w wyścigu, z którego pochodzi zapis. */
  static load(config: RaceConfig, saved: SavedRace): Race {
    const race = new Race(config);
    if (saved.cars.some((c, i) => c.driverId !== race.cars[i]?.driverId) || saved.cars.length !== race.cars.length)
      throw new Error('Stan wyścigu nie pasuje do konfiguracji.');
    race.step = saved.step;
    race.phase = saved.phase;
    saved.cars.forEach((c, i) =>
      Object.assign(race.cars[i]!, c, {
        ...{ lapTimes: [...c.lapTimes], sectors: [...c.sectors] },
        // całe auto ma zawsze ten sam, wspólny opis
        damage: whole(c.damage) ? INTACT : c.damage,
      }),
    );
    race.runtime.forEach(({ trail, driver }, i) => {
      trail.push(...saved.trails[i]!);
      const memory = saved.drivers[i];
      if (memory) driver?.load(memory);
    });
    race.timing.load(saved.passages);
    saved.leads.forEach((row, i) => row.forEach((v, j) => (race.leads[i]![j] = v)));
    race.pending = [...saved.pending];
    race.log.push(...saved.log);
    race.events.push(...saved.events);
    race.eventsMark = saved.eventsMark;
    race.finishers = saved.finishers;
    race.lastFinish = saved.lastFinish;
    race.drs.state = JSON.parse(JSON.stringify(saved.drs)) as DrsState;
    race.officials.load(saved.officials);
    if (saved.control) race.control?.load(saved.control);
    if (race.session) {
      if (!saved.session) throw new Error('Zapis nie zawiera stanu sesji.');
      race.session.load(saved.session);
    }
    if (race.water) {
      if (!saved.water || !saved.sky) throw new Error('Zapis nie zawiera pogody.');
      race.water.load(saved.water);
      race.sky = saved.sky;
    }
    return race;
  }

  /** Polecenia przyjęte, ale jeszcze niewykonane. */
  get waiting(): readonly Command[] {
    return this.pending;
  }

  car(driverId: string): CarState {
    const car = this.cars.find((c) => c.driverId === driverId);
    if (!car) throw new Error(`Nie ma kierowcy ${driverId} w tym wyścigu.`);
    return car;
  }

  /** Czy na tym torze wolno założyć takie opony: w czasie ulewy tylko deszczowe, na suchym tylko gładkie. */
  allows(compound: Compound): boolean {
    return compoundsOn(this.track).includes(compound);
  }

  /** Przyjmuje polecenie na bieżący lub przyszły krok. Uprawnienia gracza sprawdza sesja, nie wyścig. */
  submit(command: Command): void {
    this.car(command.driverId);
    const known =
      command.type === 'tempo'
        ? TEMPOS.includes(command.tempo)
        : command.type === 'drs'
          ? ['auto', 'manual', 'press'].includes(command.drs)
          : command.type === 'pit'
            ? (command.compound === null || this.allows(command.compound)) && Number.isInteger(command.lap)
            : command.type === 'serve'
              ? Number.isInteger(command.lap)
              : command.type === 'sky'
                ? this.sky !== null
                : command.type === 'run'
                  ? this.session !== null && RUNS.includes(command.run)
                  : ['defend', 'keep', 'direction', 'boost'].includes(command.type);
    if (!known) throw new Error('Nieznane polecenie.');
    if (!Number.isInteger(command.step) || command.step < this.step)
      throw new Error('Polecenie dotyczy kroku, który już minął.');
    // strona, która sama prowadzi pogodę, nie słucha cudzych decyzji: powtórzyłyby jej własne
    if (command.type === 'sky' && this.source) return;
    this.pending.push(command);
  }

  /** Jeden krok 1/60 s. Po zatrzymaniu się wszystkich aut nic już nie robi. */
  advance(): void {
    if (this.over) return;
    if (this.source && this.step % SKY_EVERY === 0) this.forecast();
    if (this.pending.length) this.applyCommands();
    if (this.phase === 'countdown' && this.step >= LIGHTS_OUT_STEP) this.phase = 'racing';
    if (this.phase !== 'countdown') this.move();
    this.step++;
  }

  /**
   * Klasyfikacja: najpierw ci, którzy minęli metę, według okrążeń i czasu razem z karami, a potem reszta według
   * całkowitej przejechanej drogi. Przy równym czasie decyduje kolejność na mecie. Auta wycofane są na końcu.
   */
  order(): CarState[] {
    if (this.session) return this.session.ranking().map((id) => this.car(id));
    return [...this.cars].sort((a, b) => {
      if (a.out || b.out)
        return a.out && b.out ? b.distance - a.distance || (a.driverId < b.driverId ? -1 : 1) : a.out ? 1 : -1;
      if (a.finishTime !== null && b.finishTime !== null)
        return (
          b.lapTimes.length - a.lapTimes.length ||
          a.finishTime + a.penalty - b.finishTime - b.penalty ||
          a.finishPlace - b.finishPlace
        );
      if (a.finishPlace || b.finishPlace) return a.finishPlace ? -1 : 1;
      return b.distance - a.distance || (a.driverId < b.driverId ? -1 : 1);
    });
  }

  /** Prowadzący wyścig ogłasza pogodę na następne sekundy. Trafia do dziennika poleceń, więc powtórka ją zna. */
  private forecast(): void {
    const change = this.source!.changeAt(this.step, LIGHTS_OUT_STEP);
    if (sameSky(this.sky!, change)) return;
    const command: Command = { type: 'sky', step: this.step, driverId: this.cars[0]!.driverId, ...change };
    this.obey(command);
    this.log.push(command);
  }

  /** Woda na torze: deszcz, odpływ i koła aut. Potem dyrekcja sprawdza, czy DRS jest jeszcze bezpieczny. */
  private pour(): void {
    const { water } = this;
    // na pojedynczym okrążeniu wszyscy mają tę samą nawierzchnię
    if (!water || this.session?.apart || this.step % WATER_EVERY !== 0) return;
    const running = this.cars.filter((c) => !c.pit && !c.out);
    water.advance(rainNow(this.sky!, this.step), running);
    if (drsIn(this.config) === 'off') return;
    const { state } = this.drs;
    const { wettest } = water;
    const wet = state.wet ? wettest > DYNAMIC.drsOn : wettest > DYNAMIC.drsOff;
    if (wet === !!state.wet) return;
    state.wet = wet;
    // przed startem nikt jeszcze nie używał DRS, więc to po prostu warunki, w których wyścig rusza
    if (this.phase === 'racing') this.say(wet ? 'drs-wet' : 'drs-dry', this.cars[0]!, wet ? 'mokry tor' : '', 'DRS-07');
  }

  private applyCommands(): void {
    const later: Command[] = [];
    for (const c of this.pending) {
      if (c.step > this.step) {
        later.push(c);
        continue;
      }
      this.obey(c);
      this.log.push(c);
    }
    this.pending = later;
  }

  private obey(c: Command): void {
    const i = this.cars.findIndex((car) => car.driverId === c.driverId);
    const car = this.cars[i]!;
    switch (c.type) {
      case 'tempo':
        car.tempo = c.tempo;
        this.session?.prefer(i, c.tempo);
        return;
      case 'defend':
        return this.defend(i);
      case 'keep':
        return this.officials.keep(i, c.on);
      case 'boost':
        this.boost(i);
        return this.flush();
      case 'run': {
        const refused = this.session!.order(i, c, this.time);
        if (refused) this.say('run-refused', car, refused, null);
        return this.flush();
      }
      case 'pit':
        if (this.session) return;
        this.pits?.order(car, c.compound, c.lap, this.config.laps, c.wing);
        return this.flush();
      case 'serve':
        if (this.session) return;
        this.pits?.serve(car, c.lap, this.config.laps);
        return this.flush();
      case 'direction':
        this.drs.state.enabled = c.drsEnabled;
        return;
      case 'sky':
        this.sky = nextSky(this.sky!, this.step, c);
        return;
      case 'drs': {
        if (c.drs !== 'press') {
          this.drs.state.cars[i]!.mode = c.drs;
          return;
        }
        const refused =
          car.finishTime !== null || car.trouble || car.burst || car.out || this.phase !== 'racing'
            ? 'teraz nie działa'
            : this.drs.press(i, car.distance, car.lap, this.yellowInZone);
        if (refused)
          this.addEvents([
            {
              step: this.step,
              time: this.time,
              kind: 'drs-refused',
              driverId: car.driverId,
              rivalId: null,
              corner: zoneAhead(this.track, car.distance).zone.name,
              lap: car.lap,
              inside: false,
              lead: 0,
              reason: refused,
              rule: null,
            },
          ]);
      }
    }
  }

  private say(
    kind: RaceEvent['kind'],
    car: CarState,
    reason: string,
    rule: RuleId | null,
    lead = 0,
    rivalId: string | null = null,
  ): void {
    this.found.push({
      step: this.step,
      time: this.time + DT,
      kind,
      driverId: car.driverId,
      rivalId,
      corner: zoneAhead(this.track, car.distance).zone.name,
      lap: car.lap,
      inside: false,
      lead,
      reason,
      rule,
    });
  }

  /** Fakty, od których zależy Boost. Te same dla gracza, rywala i podpowiedzi na ekranie. */
  private boostFacts(i: number): BoostFacts {
    const car = this.cars[i]!;
    const z = zoneAhead(this.track, car.distance);
    return {
      waiting: this.phase === 'countdown' || this.time < CAR.reaction,
      opening: !this.session && car.distance < brakingZones(this.track)[0]!.exit,
      done: car.finishTime !== null || car.out !== null || this.phase === 'finished',
      inPits: car.pit !== null,
      burst: car.burst !== null,
      loose: car.trouble !== null,
      neutral: !!this.control && (this.control.neutral || !!this.control.order(i, car, this.front)),
      yellow: this.officials.yellowAt(car.distance, this.time),
      turning: z.toTurnIn <= 0,
      braking: z.toBrake < car.speed * ENERGY.tooLate || braking(car.speed, car.acceleration),
    };
  }

  /** Czy Boost ruszyłby teraz. Niczego nie zmienia. */
  boostAdvice(driverId: string): Verdict {
    const i = this.cars.findIndex((c) => c.driverId === driverId);
    return boostVerdict({ ...this.boostFacts(i), enough: this.cars[i]!.energy >= ENERGY.impulse });
  }

  /** Nowy impuls z polecenia gracza albo z decyzji rywala. Drugie naciśnięcie w trakcie impulsu nic nie zmienia. */
  private boost(i: number, quiet = false): void {
    const car = this.cars[i]!;
    if (car.boost > 0 || this.config.style === 'queue') return;
    const verdict = this.boostAdvice(car.driverId);
    if (!verdict.allowed) {
      if (!quiet) this.say('boost-refused', car, verdict.reason, verdict.rule);
      return;
    }
    car.boost = ENERGY.impulse;
    car.boostAt = this.time;
    car.boosts++;
    this.say('boost', car, '', verdict.rule, impulses(car.energy) - 1);
  }

  /** Impuls kończy się po wydaniu swojej części baterii. Zakaz albo hamowanie przerywa go i nic go potem nie wznawia. */
  private runBoosts(time: number): void {
    this.cars.forEach((car, i) => {
      if (car.boost <= 0) return;
      const facts = this.boostFacts(i);
      const verdict = boostAllowed(facts);
      if (verdict.allowed && car.energy > 0 && time - car.boostAt < ENERGY.longest) return;
      car.boost = 0;
      if (verdict.allowed) return;
      // hamowanie to zwykły koniec prostej: niewydana reszta zostaje w baterii
      if (!boostAllowed({ ...facts, braking: false, turning: false }).allowed)
        this.say('boost-cut', car, verdict.reason, verdict.rule);
    });
  }

  /** Zdarzenia zebrane poza zwykłym krokiem, na przykład w odpowiedzi na polecenie. */
  private flush(): void {
    if (this.found.length) this.addEvents(this.found);
    this.found = [];
  }

  private readonly yellowInZone = (zone: number): boolean => {
    const { activation, end } = this.drs.zones[zone]!;
    return this.officials.yellowBetween(activation, end, this.time);
  };

  /** Stan DRS do pokazania graczowi i w diagnostyce. */
  drsView(driverId: string): DrsView {
    const i = this.cars.findIndex((c) => c.driverId === driverId);
    const { distance, lap } = this.cars[i]!;
    return this.drs.view(i, distance, lap, this.yellowInZone);
  }

  /** Pozycje, które to auto ma oddać. */
  dutyOf(driverId: string): readonly Debt[] {
    return this.officials.state.duties[this.cars.findIndex((c) => c.driverId === driverId)] ?? [];
  }

  /**
   * Jeden krok ruchu w stałej kolejności: obraz toru, decyzje wszystkich kierowców, zapis nowych położeń,
   * pomiary, a na końcu rozstrzygnięcie zdarzeń. Nikt nie widzi decyzji podjętej w tym samym kroku.
   */
  private move(): void {
    const { session } = this;
    session?.prepare(this.step, this.time);
    if (session)
      this.cars.forEach((car, i) => {
        car.tempo = session.tempo(i) ?? car.tempo;
      });
    this.runtime.forEach(({ entry }, i) => {
      if (session) return;
      // tempo rywala wchodzi przed obrazem toru, tak samo jak polecenia graczy; opony sprawdza on raz na sekundę
      const car = this.cars[i]!;
      if (!entry.rival || car.out) return;
      if (this.config.style === 'queue') car.tempo = plannedTempo(entry.rival, car.distance, entry.tempo);
      else if (this.step % STEPS_PER_SECOND === 0 && car.finishTime === null)
        car.tempo = rivalTempo(
          ...([this.track, this.config.laps, entry.rival, car, entry.tempo] as const),
          timeAhead(this.cars, i, this.track.length),
        );
    });
    this.pour();
    this.front = this.control?.leader(this.cars) ?? null;
    const seen = this.look();
    if (!session) {
      this.rivals(seen);
      this.plannedStops();
    }
    const clock: Clock = {
      step: this.step,
      time: this.time,
      endTime: this.time + DT,
      parking: this.time > this.lastFinish + PARKING.delay ? PARKING.braking : null,
    };
    // Safety Car liczy swój ruch z tego samego obrazu toru co wszyscy
    const { control } = this;
    const safetyCar = control?.drive(this.cars, this.time) ?? null;
    const marshal = control?.seen() ?? null;
    // auta w alei prowadzi aleja, a na torze widać tylko te, które są przy jezdni
    const active = control && control.state.phase !== 'none' ? control.state.safetyCar : null;
    const inLane = this.pits?.advance(this.cars, clock, active);
    const away = (inLane?.size ?? 0) > 0 || this.cars.some((c) => c.out?.cleared);
    const visible = away ? seen.filter((_, i) => !this.hidden(i)) : seen;
    const road = marshal ? [...visible, marshal] : visible;
    const moves: Array<Move & Body> = this.cars.map((_, i) => ({
      ...(inLane?.get(i)?.move ?? this.planned(road, seen, i, clock)),
    }));
    if (control && safetyCar) control.state.safetyCar = safetyCar;
    this.collectReports();
    const before = this.cars.map((c) => c.distance);
    if (this.config.style === 'queue') this.cars.forEach((_, i) => this.apply(i, moves[i]!, clock));
    else {
      // hamowanie zamyka skrzydło w tym samym kroku
      this.cars.forEach((c, i) => {
        if (c.drs && braking(c.speed, moves[i]!.acceleration)) this.drs.close(i);
      });
      const facts = this.facts();
      const wall = (s: number, side: -1 | 1): number => wallAt(this.track, s, side);
      const hits = moves.map((m, i) => {
        if (inLane?.has(i)) return 0;
        // bandy dotyka narożnik obróconego auta, a nie jego środek
        const { trouble } = this.cars[i]!;
        const corner = halfAcross(trouble?.yaw ?? 0) - halfAcross(0);
        const hit = stopAtWall(m, {
          limit: (s, side) => wall(s, side) - corner,
          open: (s, side) => openAt(this.track, s, side),
        });
        // bolid ze scenariusza może na początku otrzeć tyłem o bandę po drugiej stronie, ale rozbija się na tej właściwej
        const aside = trouble?.cause === 'crash' && trouble.push > 0 && m.lateral * trouble.side < 0;
        return aside ? 0 : hit;
      });
      const drivers = away ? this.byId.filter((i) => !inLane?.has(i) && !this.cars[i]!.out?.cleared) : this.byId;
      const touches = resolveContacts(this.cars, moves, session?.apart ? [] : drivers, this.track.length, wall);
      this.cars.forEach((_, i) => this.apply(i, moves[i]!, clock));
      this.mistakes(clock.endTime);
      for (const t of touches) this.collide(t, facts, clock.endTime);
      hits.forEach((hit, i) => hit >= CONTACT.wallHit && this.hitWall(i, hit, clock.endTime));
      this.harm(touches, hits, clock.endTime);
      // auto rozbite wcześniej przez rywala dosunęło się do bandy dopiero teraz
      hits.forEach(
        (hit, i) => hit > 0 && this.cars[i]!.out && this.cars[i]!.speed > CRASH.rolling && this.bounce(this.cars[i]!),
      );
    }
    this.crossLines(before, clock.endTime);
    if (inLane) this.serve(inLane);
    this.faults(before, clock.endTime);
    this.staged(clock.endTime);
    this.broken();
    if (!session) this.recordPasses();
    const known = session ? [...this.officials.state.limits] : [];
    const finished =
      this.phase === 'racing' && (session ? session.over : this.cars.every((c) => c.finishTime !== null || c.out));
    if (this.config.style !== 'queue') this.supervise(clock.endTime, finished);
    if (session) {
      const { limits, penalties } = this.officials.state;
      session.after(
        this.step,
        clock.endTime,
        limits,
        known,
        this.cars.map((c) => c.held),
      );
      session.punish(penalties);
      this.flush();
    }
    if (finished) {
      this.phase = 'finished';
      this.lastFinish = clock.endTime;
    }
  }

  private planned(road: readonly Seen[], seen: readonly Seen[], i: number, clock: Clock): Move {
    if (!this.session) return this.plan(road, road.indexOf(seen[i]!), i, clock);
    const sight = this.session.sight(road, i);
    return this.plan(
      sight,
      sight.findIndex((s) => s.driverId === seen[i]!.driverId),
      i,
      clock,
    );
  }

  /** Auto za krawędzią toru, w alei albo zabrane przez służby: jadący po torze go nie uwzględniają. */
  private hidden(i: number): boolean {
    const { pit, out } = this.cars[i]!;
    if (out?.cleared) return true;
    const lane = this.pits?.lane;
    return !!pit && !!lane && pit.u > lane.hiddenFrom && pit.u < lane.hiddenTo;
  }

  /** Aleja po ruchu wszystkich aut: postoje, kary, opony, powroty na tor i nowe wjazdy. */
  private serve(inLane: ReadonlyMap<number, PitMove>): void {
    const pits = this.pits!;
    const before = this.cars.map((c) => c.pit);
    for (const [i, { pit }] of inLane) this.cars[i]!.pit = pit;
    const back = pits.settle(this.cars, before, this.step, {
      serve: (i) => {
        const car = this.cars[i]!;
        this.officials.serve(car, car.pit!.stop!.penalty * DT, this.time + DT);
      },
      passed: (i) => this.officials.passServed(this.cars[i]!, this.time + DT),
      fit: (i, compound) => this.fitTyres(this.cars[i]!, compound),
      wing: (i) => {
        const car = this.cars[i]!;
        car.damage = newWing(car.damage);
        this.found.push({
          ...{ step: this.step, time: this.time + DT, kind: 'repaired', driverId: car.driverId, rivalId: null },
          ...{ corner: '', lap: car.lap, inside: false, lead: 0, reason: 'wing', rule: null },
        });
      },
    });
    for (const i of back) this.runtime[i]!.driver?.fromPits(pits.lane.side);
    pits.enter(this.cars, this.config.laps, this.step + 1);
  }

  /** Jedyne miejsce, w którym auto dostaje nowy komplet opon. */
  private fitTyres(car: CarState, compound: Compound): void {
    fitTyres(car, compound);
    const { rival } = this.runtime[this.cars.indexOf(car)]!.entry;
    if (rival) car.stops = stopsAfter(this.track, this.config.laps, rival, car);
    // auto stoi na podnośnikach: stary poślizg nie może dokończyć się na nowych oponach
    Object.assign(car, { burst: null, trouble: null });
  }

  /**
   * Wzywa auto do boksu z wnętrza symulacji, bez polecenia gracza: na przykład gdy pęknie opona. Wołać tylko w trakcie
   * kroku, tak samo na każdym komputerze. Zwraca okrążenie, na którego końcu auto zjedzie, albo null.
   */
  callToBox(driverId: string, compound: Compound): number | null {
    return this.pits?.summon(this.car(driverId), compound, this.config.laps) ?? null;
  }

  /** Zjazdy rywali prowadzonych przez grę: według planu z konfiguracji albo wcześniej, gdy opony nie dotrwają. */
  private plannedStops(): void {
    if (!this.pits || this.step % STEPS_PER_SECOND !== 0 || this.phase !== 'racing') return;
    this.runtime.forEach(({ entry }, i) => {
      const car = this.cars[i]!;
      if (!entry.rival || car.burst || car.out || car.box || car.pit || car.finishTime !== null || this.pits!.late(car))
        return;
      const cheap = this.control?.cheapStop(this.pits!.entryOn(car.lap) - car.distance, this.time) ?? false;
      if (this.water) return this.weatherStop(i, entry.rival, cheap);
      const next =
        rivalStop(this.track, this.config.laps, entry.rival, car, car.tempo) ??
        (cheap
          ? cheapStop(this.track, this.config.laps, car, pitForecast(this, car.driverId)?.loss ?? Infinity)
          : null);
      if (!next && this.repairPays(car)) {
        const lap = this.pits!.nextLap(car);
        const compound = suggested(this.track, this.config.laps - lap, car.tempo);
        this.pits!.order(car, compound, lap, this.config.laps);
        return;
      }
      if (!next) {
        // rywal odbywa karę przy pierwszej okazji, chyba że woła go coś pilniejszego
        if (car.pass && !this.pits!.neutral) this.pits!.serve(car, this.pits!.nextLap(car), this.config.laps);
        return;
      }
      if (!cheap && canWait(this.track, this.config.laps, entry.rival, car, car.tempo)) {
        // zjazd z planu można odłożyć, więc o wyjeździe w korek rozstrzyga świeża prognoza, tuż przed ostatnią chwilą
        const forecast = pitForecast(this, car.driverId);
        if (!forecast || (forecast.toDecide ?? 0) > DECIDE_LATE || crowded(forecast)) return;
      }
      this.pits!.order(car, next.compound, next.lap, this.config.laps);
    });
  }

  /** Warunki, które widzi każdy: opad, woda na linii jazdy i prognoza. */
  get conditions(): Conditions | null {
    const { sky, water } = this;
    if (!sky || !water) return null;
    const rain = rainNow(sky, this.step);
    return {
      time: this.time,
      rain,
      over: water.over,
      water: water.level,
      outlook: sky.outlook,
      unit: this.config.sky!.unit,
    };
  }

  /** Pogoda w tej chwili dla obrazu i dźwięku. */
  get skyView(): { readonly rain: number; readonly cloud: number; readonly water: WaterState } | null {
    const { sky, water, step } = this;
    return sky && water ? { rain: rainNow(sky, step), cloud: cloudNow(sky, step), water } : null;
  }

  /** Rada dla tego auta przy zmiennej pogodzie: ten sam rachunek dla rywala, inżyniera i ekranu strategii. */
  weatherPlan(car: Worn, loss: number | null = null): WetPlan | null {
    const { conditions, track, config } = this;
    return conditions && wetPlan(track, config.laps, car, conditions, loss === null ? priceOf(track) : loss + 1);
  }

  /** Najlepsze opony na wyjazd z alei po tym okrążeniu, także gdy zjazd wymusiła usterka. */
  bestTyres(car: CarState, lap: number, tempo: Tempo): Compound {
    return this.weatherPlan(car)?.compound ?? suggested(this.track, this.config.laps - lap, tempo);
  }

  /**
   * Zjazd rywala przy zmiennej pogodzie. Decyzja zapada tuż przed ostatnią chwilą, z tej samej prognozy, którą widzi
   * gracz. Każdy ma trochę inną śmiałość, a świeży komplet trzyma dłużej, więc nikt nie wraca po kilku sekundach wahań.
   */
  private weatherStop(i: number, plan: RivalPlan, cheap: boolean): void {
    const car = this.cars[i]!;
    const pits = this.pits!;
    const lap = Math.max(car.lap, 1);
    if (plan.stops === undefined || lap >= this.config.laps) return;
    const left = pits.entryOn(lap) - pits.lane.decide - car.distance;
    if (left > car.speed * WEATHER_DECIDE) return;
    const best = this.weatherPlan(car, cheap ? (pitForecast(this, car.driverId)?.loss ?? null) : null);
    if (!best) return;
    car.stops = best.stops;
    const worn = mustStop(this.track, this.config.laps, car, car.tempo);
    const since = lap - Math.round(car.tyres.fittedAt / this.track.length);
    // nowe opony dostają szansę, chyba że zupełnie nie pasują
    const settled = car.tyres.set > 0 && since < DYNAMIC.keepLaps ? DYNAMIC.keepMargin : 0;
    const nerve = (lockSeed(this.config.seed ?? 0, `${car.driverId}/pogoda`) % 1000) / 1000;
    const need = DYNAMIC.callMargin[0] + (DYNAMIC.callMargin[1] - DYNAMIC.callMargin[0]) * nerve + settled;
    if (worn || best.gain > need) return pits.order(car, best.compound, lap, this.config.laps);
    if (this.repairPays(car)) return pits.order(car, best.compound, pits.nextLap(car), this.config.laps);
    if (car.pass && !pits.neutral) pits.serve(car, pits.nextLap(car), this.config.laps);
  }

  /** Osobny zjazd po nowe skrzydło: tylko gdy do mety odda więcej niż cały postój. Ten sam rachunek widzi gracz. */
  private repairPays(car: CarState): boolean {
    if (!wingBroken(car.damage)) return false;
    const forecast = pitForecast(this, car.driverId);
    if (!forecast?.possible) return false;
    const gain = wingGain(this.track, this.config.laps, car.damage, forecast.lap, car.tempo);
    return gain > 0 && gain + wingTime > forecast.loss;
  }

  /** Usterka opony rywala, zapisana w konfiguracji przed startem: pęka tam, gdzie auto właśnie przejechało. */
  private faults(before: readonly number[], time: number): void {
    this.runtime.forEach(({ entry }, i) => {
      const at = entry.rival?.fault;
      const car = this.cars[i]!;
      if (at === undefined || before[i]! >= at || car.distance < at) return;
      if (car.pit || car.burst || car.out || car.trouble || car.finishTime !== null) return;
      this.finishTyres(car, time, 'usterka');
    });
  }

  /** Scenariusz „Wypadek w połowie”: jeden z bolidów gry traci panowanie i wypada z trasy. */
  private staged(time: number): void {
    const { config, track } = this;
    if (config.scenario !== 'crash' || this.phase !== 'racing' || config.style === 'queue') return;
    const i = crashVictim(config, track, this.cars, (this.crashAt ??= crashFrom(config, track)));
    if (i === null) return;
    const { side, angle } = crashSlide(config, track, this.cars[i]!.distance);
    this.lose(i, 'spin', 'crash', side, angle, time);
  }
  private crashAt: number | null = null;

  private facts(): DriverFacts[] {
    return this.runtime.map(({ driver }) => (driver ? { claim: driver.claim, movedAt: driver.movedAt } : NOTHING));
  }

  /** Linia mety i linie pomiaru DRS, w kolejności czasu także wewnątrz jednego kroku; remis rozstrzyga identyfikator. */
  private crossLines(before: readonly number[], endTime: number): void {
    const { length } = this.track;
    const moments: Array<Moment & { car: number; zone: number | null }> = [];
    this.cars.forEach((c, car) => {
      const from = before[car]!;
      if (c.distance === from) return;
      const check = (at: number, zone: number | null): void => {
        const line = Math.floor((c.distance - at) / length) * length + at;
        const time = crossingTime(from, c.distance, line, endTime - DT, DT);
        if (time !== null) moments.push({ car, zone, time, priority: zone === null ? 0 : 1, driverId: c.driverId });
      };
      check(0, null);
      this.drs.zones.forEach((z, k) => check(z.detection, k));
    });
    moments.sort(compareMoments);
    for (const { car, zone, time } of moments) {
      const c = this.cars[car]!;
      if (zone === null) this.crossLine(c, time);
      // na polu startowym linię pomiaru ma się za plecami, więc pierwszy przejazd jest już prawdziwym okrążeniem
      else if (c.lap > 0 && !c.pit) {
        const yellow = this.yellowInZone(zone);
        if (this.session) this.drs.grant(zone, car, c.lap, this.session.timed(car), yellow);
        else this.drs.detect(zone, car, time, c.lap, yellow);
      }
    }
  }

  // ---- skutki walki ----

  /** Kierowca, który zahamował za późno, nie mieści się w zakręcie: wynosi go na zewnątrz. */
  private mistakes(time: number): void {
    this.runtime.forEach(({ driver }, i) => {
      const mistake = driver?.takeMistake() ?? null;
      const car = this.cars[i]!;
      if (mistake === null || car.finishTime !== null || car.trouble || car.burst) return;
      if (mistake.excess === 0) return this.lockUp(car, mistake, time);
      const { zone } = zoneAhead(this.track, car.distance);
      const side = -zone.inside as -1 | 1;
      const push = Math.min(TROUBLE.widePushMost, TROUBLE.widePush + mistake.excess * TROUBLE.wideExcess);
      // największej pomyłki nie da się już uratować: tył wyprzedza przód jeszcze przy dużej prędkości
      if (mistake.why && mistake.size > ERROR.snap)
        return this.lose(i, 'spin', 'slide', side, this.spinAway(car), time, null, mistake.why);
      this.lose(i, 'wide', 'late', side, push, time, mistake.rivalId, mistake.why);
      if (mistake.why) car.trouble = { ...car.trouble!, rough: mistake.size };
    });
  }

  /** Mała pomyłka: auto zostaje na torze, ale koło się blokuje, a wyjście z zakrętu jest gorsze. */
  private lockUp(car: CarState, { size, why }: Mistake, time: number): void {
    const lockForce = ERROR.lock + ((1 - ERROR.lock) * Math.min(size, ERROR.wide)) / ERROR.wide;
    if (car.locked >= 0 && car.lockForce >= lockForce) return;
    const { zone } = zoneAhead(this.track, car.distance);
    Object.assign(car, {
      ...{ locked: zone.inside > 0 ? 1 : 0, lockForce, lockFade: lockEffect(lockForce) },
      lockFor: LOCK.shortest + (LOCK.longest - LOCK.shortest) * lockForce,
    });
    this.lockedUp(car, time, why);
  }

  private lose(
    i: number,
    kind: Trouble['kind'],
    cause: Trouble['cause'],
    side: -1 | 1,
    push: number,
    time: number,
    attacked: string | null = null,
    why = '',
  ): void {
    const car = this.cars[i]!;
    const ahead = this.cars
      .filter((c) => (c.distance > car.distance || c.driverId === attacked) && c.finishTime === null)
      .map((c) => c.driverId);
    car.trouble = {
      kind,
      cause,
      since: time,
      side,
      from: car.lateral,
      entry: car.speed,
      push,
      zone: zoneAhead(this.track, car.distance).index,
      // auto, które już jechało poza torem, nadal odpowiada za to, co zyskało wcześniej
      ahead: cause === 'late' ? ahead : (car.trouble?.ahead ?? []),
      yaw: 0,
      turning: null,
    };
    this.runtime[i]!.driver?.lose(side);
    this.found.push({
      step: this.step,
      time,
      kind,
      driverId: car.driverId,
      rivalId: null,
      corner: zoneAhead(this.track, car.distance).zone.name,
      lap: car.lap,
      inside: false,
      lead: 0,
      reason: why ? `${CAUSE[cause]}: ${why}` : CAUSE[cause],
      rule: null,
    });
  }

  private hitWall(i: number, hit: number, time: number): void {
    this.slam(this.cars[i]!, hit, time);
    const { driverId, distance, lap } = this.cars[i]!;
    this.found.push({
      step: this.step,
      time,
      kind: 'wall',
      driverId,
      rivalId: null,
      corner: zoneAhead(this.track, distance).zone.name,
      lap,
      inside: false,
      lead: levelOf(false, hit),
      reason: '',
      rule: null,
    });
  }

  private collide(t: Touch, facts: readonly DriverFacts[], time: number): void {
    const full = this.config.contacts !== 'light';
    const level = this.officials.touch(t, this.cars, facts, this.step, time, full);
    if (!level || !full) return;
    const striker = this.cars[t.striker]!;
    const struck = this.cars[t.struck]!;
    const slow = (c: CarState, by: number): void => {
      c.speed = Math.max(0, c.speed - by);
    };
    slow(striker, level === 1 ? CONTACT.scrub : level === 2 ? CONTACT.strikerLoss : CONTACT.strikerLoss * 2);
    if (level === 1) slow(struck, CONTACT.scrub);
    if (level === 1 || struck.finishTime !== null || striker.finishTime !== null || struck.speed < 12) return;
    if (struck.trouble?.kind === 'spin') return;
    const side = escapeSide(struck.lateral, -t.from as -1 | 1);
    if (level === 3) this.lose(t.struck, 'spin', 'contact', side, 9, time);
    else if (!struck.trouble) this.lose(t.struck, 'wide', 'contact', side, 9, time);
  }

  /** Szkody ze wszystkich uderzeń tego kroku. Nie zależą od decyzji sędziów ani od kolejności aut. */
  private harm(touches: readonly Touch[], hits: readonly number[], time: number): void {
    if (this.config.damage === false || this.config.contacts === 'light') return;
    for (const t of touches) {
      const [a, b] = [this.cars[t.striker]!, this.cars[t.struck]!];
      const kind = t.rear ? 'rear' : 'side';
      // dodatnie: uderzone auto jest z przodu; po stronie, po której jest drugie auto, szkoda jest większa
      const ahead = around(a.distance, b.distance, this.track.length);
      const across = b.lateral - a.lateral;
      const place = (forward: number): Place =>
        t.rear
          ? forward > 0
            ? 'nose'
            : 'tail'
          : forward > DAMAGE.end
            ? 'nose'
            : forward < -DAMAGE.end
              ? 'tail'
              : 'middle';
      const left = (side: number): number => (t.rear ? clamp(0.5 - side / CAR.width, 0, 1) : side < 0 ? 1 : 0);
      this.batter(a, b.driverId, { place: place(ahead), left: left(across), kind, closing: t.closing }, time);
      this.batter(b, a.driverId, { place: place(-ahead), left: left(-across), kind, closing: t.closing }, time);
    }
    hits.forEach((closing, i) => {
      if (closing <= 0) return;
      const car = this.cars[i]!;
      const left = car.lateral < 0 ? 1 : 0;
      // auto obrócone tyłem uderza tyłem
      const yaw = Math.abs(car.trouble?.yaw ?? 0);
      const backwards = yaw > 1.6 && yaw < 4.7;
      this.batter(car, 'bariera', { place: backwards ? 'tail' : 'nose', left, kind: 'wall', closing }, time);
    });
  }

  /** Jedno uderzenie w jedno auto. To samo zetknięcie liczy się raz: dokłada się tylko nadwyżka ponad policzoną siłę. */
  private batter(car: CarState, by: string, blow: Blow, time: number): void {
    if (car.finishTime !== null || car.out) return;
    const recent = car.hits.filter((h) => time - h.time < CONTACT.episode);
    const known = recent.find((h) => h.by === by);
    const hardest = Math.max(known?.hardest ?? 0, blow.closing);
    car.hits = [...recent.filter((h) => h !== known), { by, time, hardest }];
    if (blow.closing <= (known?.hardest ?? 0)) return;
    const before = car.damage;
    car.damage = strike(before, blow, known?.hardest ?? 0);
    if (car.damage === before) return;
    const strength = force(blow);
    const over = blow.kind !== 'rear' && strength >= DAMAGE.wreck;
    // tak mocne uderzenie z boku zawsze łamie zawieszenie po tej stronie
    if (over) car.damage = { ...car.damage, arm: blow.left >= 0.5 ? [1, car.damage.arm[1]] : [car.damage.arm[0], 1] };
    // uderzenie w koło: opona traci kondycję, a co dalej, rozstrzyga jej zwykła logika
    if (blow.kind !== 'rear' && strength > 0) {
      const { wear } = car.tyres;
      const lost = DAMAGE.tyre * (strength - force({ ...blow, closing: known?.hardest ?? 0 }));
      car.tyres = { ...car.tyres, wear: Math.max(Math.min(wear, DAMAGE.tyreLeft), wear - lost) };
    }
    for (const part of ['wing', 'rear', 'floor', 'arm'] as const) {
      const grade = gradeOf(car.damage[part]);
      if (grade === gradeOf(before[part])) continue;
      const [l, r] = car.damage[part];
      const side = Math.abs(l - r) < 0.12 ? 0 : l > r ? -1 : 1;
      this.found.push({
        ...{ step: this.step, time, kind: 'damage', driverId: car.driverId, rivalId: by === 'bariera' ? null : by },
        ...{ corner: zoneAhead(this.track, car.distance).zone.name, lap: car.lap, inside: false },
        ...{ lead: Math.round(harmOf(car.damage[part]) * 100), reason: `${part}|${side}|${grade}`, rule: null },
      });
    }
    if (over || (blow.kind !== 'rear' && undriveable(car.damage)))
      this.wreck(car, blow.closing, time, blow.kind === 'wall');
  }

  /** Auto nie da się prowadzić: odpada, a o fladze, VSC i Safety Carze decyduje jak zwykle dyrekcja. */
  private wreck(car: CarState, hit: number, time: number, atWall: boolean): void {
    const i = this.cars.indexOf(car);
    if (car.trouble?.kind !== 'spin') this.lose(i, 'spin', 'contact', car.lateral < 0 ? -1 : 1, 9, time);
    this.retire(car, hit, 'uszkodzone zawieszenie', time, atWall);
  }

  /** Dyrekcja, sędziowie i DRS: raz na krok, gdy wszystkie położenia są już znane. */
  private supervise(time: number, final: boolean): void {
    for (const i of this.officials.update(this.cars, this.facts(), this.step, time, final))
      this.runtime[i]!.driver?.standDown();
    const control = this.control!;
    for (const id of control.update(this.cars, time)) {
      const car = this.car(id);
      car.out = { ...car.out!, cleared: true };
    }
    this.drs.state.neutral = control.neutral;
    this.runBoosts(time);
    this.passes();
    const yellow = this.yellowInZone;
    this.cars.forEach((c, i) => {
      const stop = c.finishTime !== null || c.trouble !== null || c.pit !== null || c.burst !== null;
      const opened = this.drs.update(i, c.distance, c.lap, yellow, stop);
      c.drs = this.drs.open(i);
      if (!opened) return;
      const grant = this.drs.view(i, c.distance, c.lap, yellow);
      this.found.push({
        step: this.step,
        time,
        kind: 'drs',
        driverId: c.driverId,
        rivalId: null,
        corner: grant.zone ?? '',
        lap: c.lap,
        inside: false,
        lead: grant.gap ?? 0,
        reason: '',
        rule: 'DRS-05' satisfies RuleId,
      });
    });
    this.flush();
  }

  /** Terminy kar odbywanych w alei. Neutralizacja przesuwa je o tyle okrążeń, ile trwa. */
  private passes(): void {
    const { pits } = this;
    if (!pits) return;
    for (const car of this.cars) {
      if (pits.neutral) pits.postpone(car);
      const { pass } = car;
      if (!pass || car.pit) continue;
      if (car.out) car.pass = null;
      if (car.finishTime !== null || car.out) {
        this.officials.passMissed(car);
        continue;
      }
      if (pits.neutral) {
        const until = Math.min(Math.max(pass.until, pits.nextLap(car)), this.config.laps - 1);
        if (until !== pass.until) car.pass = { ...pass, until };
      }
      if (car.lap > car.pass!.until) this.officials.passMissed(car);
    }
  }

  private look(): Seen[] {
    const length = this.config.style === 'queue' ? QUEUE_TRAIL : TRAIL;
    return this.cars.map((car, i) => {
      const { trail, entry } = this.runtime[i]!;
      trail.unshift({ distance: car.distance, speed: car.speed, acceleration: car.acceleration });
      if (trail.length > length) trail.pop();
      return this.seenCar(car, entry, trail);
    });
  }

  private seenCar(car: CarState, entry: GridEntry, trail: readonly Trace[]): Seen {
    const { driverId, distance, speed, acceleration, tempo, lane, mode, rivalId, trouble, burst } = car;
    const unseen = trouble !== null && this.time - trouble.since < TROUBLE.surprise;
    const lateral = unseen ? trouble.from : car.lateral;
    const lateralSpeed = unseen ? 0 : car.lateralSpeed;
    const finished = car.finishTime !== null;
    const { pace } = entry;
    const { water } = this;
    const wet = water ? this.waterAhead(car, water) : 0;
    const own: Seen = {
      driverId,
      distance,
      lateral,
      lateralSpeed,
      speed,
      acceleration,
      // z poważną szkodą kierowca wraca ostrożnie, niezależnie od wybranego tempa, i inni to widzą
      tempo: crippled(car.damage) ? 'save' : tempo,
      shown: crippled(car.damage) ? 'save' : 'normal',
      pace,
      // jazda gęsiego to wzorzec z wersji 0.1.1, sprzed opon
      grip:
        this.config.style === 'queue'
          ? 1
          : tyreGrip(car.tyres) *
            handling(car.damage).hold *
            (water ? onWater(car.tyres.compound, wet) : 1) *
            (this.session?.form(this.cars.indexOf(car)) ?? 1),
      ...(water && { water: wet }),
      lane,
      mode,
      rivalId,
      finished,
      // rozbite auto omija się od strony toru, niezależnie od tego, w którą stronę wypadło
      loose: unseen ? 0 : car.out && trouble ? (car.lateral < 0 ? -1 : 1) : (trouble?.side ?? burst?.side ?? 0),
      drs: car.drs,
      lock: car.locked < 0 ? 0 : lockEffect(car.lockForce),
      scrub: car.lockFade,
      slip: car.slipFor > 0 ? car.slipForce : 0,
      givingBack: this.runtime.length > 0 && this.dutyOf(driverId).some((d) => !d.keep),
      trail,
    };
    return this.config.style === 'queue'
      ? own
      : { ...own, outside: fromOutside(this.track, own, car.tyres, car.damage) };
  }

  /**
   * Najwięcej wody na drodze, na której auto może zaraz hamować. Kierowca widzi ją przed sobą, więc zwalnia przed mokrym
   * odcinkiem, a nie dopiero w nim.
   */
  private waterAhead(car: CarState, water: WaterState): number {
    const { distance, speed, lane } = car;
    const { lat } = this.track.lanes[lane];
    const aside = car.lateral - sample(this.track, lat, distance);
    let most = water.at(distance, car.lateral);
    const reach = 30 + (speed * speed) / DYNAMIC.look;
    for (let d = 40; d < reach + 40; d += 40) {
      const at = distance + (d < reach ? d : reach);
      // auto wraca z odchylenia na swój tor jazdy w ciągu mniej więcej dwóch sekund
      const left = 1 - d / (40 + speed * 2);
      const w = water.at(at, sample(this.track, lat, at) + (left > 0 ? aside * left : 0));
      if (w > most) most = w;
    }
    return most;
  }

  /** Obrona rywali prowadzonych przez grę: raz na sekundę i tylko wtedy, gdy przepis na nią pozwala. */
  private rivals(seen: readonly Seen[]): void {
    if (this.step % STEPS_PER_SECOND !== 0) return;
    this.runtime.forEach(({ entry, driver }, i) => {
      const car = this.cars[i]!;
      if (!entry.rival || !driver || car.defendUntil !== null || car.pit || car.burst || car.out) return;
      if (wantsToDefend(this.track, seen, i, entry.rival, driver.pressure) && driver.mayDefend(seen, i).allowed)
        this.defend(i, seen);
      if (wantsBoost(this.track, this.config.laps, seen, i, entry.rival, car)) this.boost(i, true);
    });
  }

  private defend(i: number, seen?: readonly Seen[]): void {
    const { driver } = this.runtime[i]!;
    const car = this.cars[i]!;
    if (!driver || car.finishTime !== null || car.pit || car.burst || car.out || this.phase !== 'racing') return;
    const barred = this.barred(i);
    if (barred) {
      // gracz dostaje odpowiedź, a rywal prowadzony przez grę po prostu się nie broni
      if (!seen) {
        this.say('refused', car, barred.reason, barred.rule);
        this.flush();
      }
      return;
    }
    driver.requestDefence(seen ?? this.picture(), i, this.time);
    car.defendUntil = driver.defendUntil;
    car.guarding = driver.guarding;
  }

  /** Podczas neutralizacji nikt nie atakuje, więc nie ma się przed czym bronić. */
  private barred(i: number): Verdict | null {
    if (this.session) return forbid('WALKA-01', 'w tej sesji liczy się czas, a nie pozycja na torze');
    if (!this.control?.order(i, this.cars[i]!, this.front)) return null;
    return forbid('SC-03', 'podczas neutralizacji nikt nie wyprzedza');
  }

  /** Obraz toru bez śladu ruchu: wystarcza do pytania o obronę. */
  private picture(): Seen[] {
    return this.cars.map((c, j) =>
      this.seenCar(c, this.runtime[j]!.entry, [{ distance: c.distance, speed: c.speed, acceleration: c.acceleration }]),
    );
  }

  /** Ostatni wybór toru do walki tego kierowcy, tylko do podglądu. */
  choiceOf(driverId: string): Choice | null {
    return this.runtime[this.cars.findIndex((c) => c.driverId === driverId)]?.driver?.choice ?? null;
  }

  /** Zamiar tego kierowcy, tylko dla jego własnego radia. */
  intentOf(driverId: string): Intent | null {
    return this.runtime[this.cars.findIndex((c) => c.driverId === driverId)]?.driver?.intent ?? null;
  }

  /** Czy polecenie obrony zostałoby teraz przyjęte. Niczego nie zmienia, służy podpowiedzi w interfejsie. */
  defenceAdvice(driverId: string): Verdict | null {
    const i = this.cars.findIndex((c) => c.driverId === driverId);
    const driver = this.runtime[i]?.driver;
    const { finishTime, pit, burst, out } = this.cars[i]!;
    if (!driver || this.phase !== 'racing' || finishTime !== null || pit || burst || out) return null;
    return this.barred(i) ?? driver.mayDefend(this.picture(), i);
  }

  /** seen: auta widoczne z toru, at: miejsce tego auta na tej liście, i: jego numer w wyścigu. */
  private plan(seen: readonly Seen[], at: number, i: number, clock: Clock): Move {
    const { driver, profiles, entry, startDistance, startLateral } = this.runtime[i]!;
    const car = this.cars[i]!;
    // rozbite auto po zabraniu z toru już nic nie robi
    if (car.out?.cleared) return parked(car);
    if (driver && !car.trouble && !car.out && car.finishTime === null && clock.parking === null) {
      const wrecks = new Set(this.cars.filter((c) => c.out && !c.out.cleared).map((c) => c.driverId));
      const free = backOut(this.track, seen[at]!, seen, wrecks);
      if (free) return { ...free, heldAt: car.heldAt };
    }
    if (driver && car.trouble) {
      const me = { ...seen[at]!, lateral: car.lateral, lateralSpeed: car.lateralSpeed };
      // spokojny profil linii wyścigowej, według którego jedzie auto wyniesione poza tor
      const calm = gripProfile(this.track, TEMPO.save, entry.pace, me.grip);
      const { move, trouble } = recover(this.track, me, seen, car.trouble, calm, clock.endTime, car.out !== null);
      car.trouble = trouble;
      return { ...move, heldAt: car.heldAt };
    }
    if (driver && car.burst) {
      const toBox = this.pits?.heading(car) ? this.pits.lane.side : 0;
      const pace = this.control?.order(i, car, this.front)?.pace ?? null;
      const most = pace === null ? Infinity : neutralSpeed(this.track, car.distance + car.speed * 0.3, pace);
      const { move, side } = limp(this.track, seen[at]!, seen, car.burst, toBox, clock.parking, most);
      car.burst = { ...car.burst, side };
      return move;
    }
    if (driver) {
      const yellow = car.finishTime === null && this.officials.yellowAt(car.distance, clock.time);
      const giveTo = this.officials.giveTo(i, this.cars);
      const pit = this.pits?.heading(car) ? this.pits.lane.side : 0;
      const { session } = this;
      // na wolnym okrążeniu nikt się nie ściga: kierowca pilnuje odstępu i robi miejsce szybszym
      const calm = session && !session.timed(i) ? { pace: null } : null;
      const neutral = this.control?.order(i, car, this.front) ?? calm;
      const energy =
        car.finishTime !== null
          ? null
          : {
              store: car.energy,
              boosting: car.boost > 0,
              last: session ? session.timed(i) : car.lap >= this.config.laps,
            };
      return driver.think(seen, at, clock, car.heldAt, {
        yellow,
        giveTo,
        drs: car.drs,
        pit,
        ...(pit !== 0 && { toEntry: this.pits!.entryOn(car.box!.lap) - car.distance }),
        neutral,
        energy,
        hurt: car.damage === INTACT ? null : handling(car.damage),
        situation: car.finishTime === null && !session ? this.situation(car) : null,
        help: this.helped(i, neutral !== null || yellow),
        letting: session?.driving(i) ?? null,
      });
    }
    const finished = car.finishTime !== null;
    return queueMove(
      this.track,
      seen,
      at,
      {
        params: scaled(finished ? COOL_DOWN : TEMPO[car.tempo], entry.pace),
        profile: profiles![finished ? 'coolDown' : car.tempo]!,
        startDistance,
        startLateral,
        heldAt: car.heldAt,
      },
      clock,
    );
  }

  /** Dłuższy cień z wyrównywania rywalizacji. Pod flagami i w czasie neutralizacji nie działa. */
  private helped(i: number, flags: boolean): Orders['help'] {
    const { help = 'off' } = this.config;
    if (this.session || help === 'off' || flags || this.control?.neutral) return null;
    const rivalId = helpedBy(this.cars, i, this.track, help);
    return rivalId === null ? null : { rivalId, kind: help };
  }

  /** To, co kierowca wie o własnym wyścigu: meta, zaplanowany zjazd i opony. */
  private situation(car: CarState): Situation {
    const { length } = this.track;
    const stops = car.box !== null && car.box.lap === car.lap;
    return {
      toFinish: this.config.laps * length - car.distance,
      toBox: stops ? car.lap * length - car.distance : null,
      wear: car.tyres.wear,
      heat: car.tyres.temperature - TYRES.compounds[car.tyres.compound].cold,
    };
  }

  /** Zapisuje nowe położenie i pomiary jednego auta. */
  private apply(i: number, { bend = 0, dirty = 0, spent = 0, gained = 0, ...move }: Move, { endTime }: Clock): void {
    const car = this.cars[i]!;
    car.spent = spent;
    if (spent > 0 || gained > 0) {
      car.energy = nextStore(car.energy, { spent, gained: gained * this.recovery });
      if (car.boost > 0) car.boost = Math.max(0, car.boost - (spent * DT) / ENERGY.capacity);
    }
    const { driver } = this.runtime[i]!;
    const before = car.distance;
    if (driver) this.useTyres(car, { ...move, bend, dirty }, endTime);
    Object.assign(car, move);
    if (driver) {
      car.lane = driver.lane;
      car.mode = driver.mode;
      car.rivalId = driver.rivalId;
      car.defendUntil = driver.defendUntil;
      car.guarding = driver.guarding;
    }
    if (car.finishTime === null && !this.session) this.timing.record(i, before, car.distance, endTime - DT, DT);
    this.updateSectors(car, before, endTime);
  }

  /** Na mokrym torze hamulce są słabsze, więc do baterii wraca mniej energii. */
  private get recovery(): number {
    const { recovery, water } = this.track;
    return water ? recovery * (1 + (WET.recovery - 1) * water.level) : recovery;
  }

  /** Praca opon w tym kroku: blokada koła, zużycie i temperatura z tego, co auto naprawdę zrobiło. Po mecie już się nie liczy. */
  private useTyres(car: CarState, move: TyreUse & Move, time: number): void {
    const { tyres } = car;
    const free = car.locked < 0;
    const felt = handling(car.damage);
    const { compound } = tyres;
    // przy zmiennej pogodzie woda pod kołami zmienia przyczepność i chłodzi opony, a w stałej ulewie robi to już sam tor
    const water = this.water ? this.water.at(car.distance, car.lateral) : 0;
    const hold = this.water ? onWater(compound, water) : 1;
    const road = this.water ? { asphalt: asphaltAt(this.track.asphalt, compound, water) } : this.track;
    const wet = puddleGrip(underWheels(this.track, car.distance, car.lateral), car.speed) * hold;
    const slipping = car.slipFor > 0;
    Object.assign(car, nextLock(this.track, car, move, wet), nextSlip(this.track, car, move, felt, wet));
    if (!slipping && car.slipFor > 0) this.spinOut(car, time);
    if (free && car.locked >= 0 && car.lockForce >= LOCK.mistake && car.finishTime === null) this.lockedUp(car, time);
    if (car.finishTime !== null || car.burst) return;
    car.tyres = useTyres(tyres, move, road, felt.tyres * hold);
    if (car.tyres.wear === 0 && tyres.wear > 0) return this.finishTyres(car, time);
    for (const mark of TYRES.marks) if (car.tyres.wear <= mark && tyres.wear > mark) this.worn(car, mark, time);
  }

  /** Jaką część prędkości obrócone auto oddaje w bok. Hamujące przed zakrętem wylatuje prosto, więc liczy się łuk przed nim. */
  private spinAway(car: CarState): number {
    const ahead = Math.max(
      straightOn(this.track, car.distance),
      straightOn(this.track, car.distance + car.speed * 0.5),
    );
    return ERROR.spinAway + ahead;
  }

  /** Najmocniejszy uślizg tyłu, którego kierowca nie zdążył opanować. Prawie zawsze zdąży. */
  private spinOut(car: CarState, time: number): void {
    const i = this.cars.indexOf(car);
    const { driver } = this.runtime[i]!;
    if (!driver || car.finishTime !== null || car.pit || car.trouble || car.burst || car.lap < 1) return;
    if (1 - car.slipForce >= driver.slideRisk()) return;
    const side = car.slipSide < 0 ? -1 : 1;
    car.slipFor = 0;
    this.lose(
      i,
      'spin',
      'slide',
      side,
      this.spinAway(car),
      time,
      null,
      wetAt(this.track, car.distance, car.lateral) > DYNAMIC.words[1] ? 'mokry tor' : 'za wcześnie gaz',
    );
  }

  private lockedUp(car: CarState, time: number, why = ''): void {
    this.found.push({
      ...{ step: this.step, time, kind: 'lockup', driverId: car.driverId, rivalId: null },
      ...{ corner: zoneAhead(this.track, car.distance).zone.name, lap: car.lap, inside: false },
      ...{ lead: Math.round(car.lockForce * 100), reason: why, rule: null },
    });
  }

  /** Opony spadły do progu, o którym mówi inżynier. */
  private worn(car: CarState, mark: number, time: number): void {
    const { laps } = this.config;
    const toGo = laps - car.distance / this.track.length;
    const reason =
      lapsAt(this.track, car, car.tempo) >= toGo
        ? 'enough'
        : car.box || car.pit
          ? 'boxed'
          : !this.pits || this.pits.nextLap(car) >= laps
            ? 'last'
            : 'stop';
    this.found.push({
      step: this.step,
      time,
      kind: 'tyres-low',
      driverId: car.driverId,
      rivalId: null,
      corner: '',
      lap: car.lap,
      inside: false,
      lead: Math.round(mark * 100),
      reason,
      rule: null,
    });
  }

  /** Kondycja kompletu właśnie spadła do zera. Zdarza się raz na komplet i tylko podczas jazdy przed metą. */
  private finishTyres(car: CarState, time: number, reason = ''): void {
    const { driverId, distance, lap, tyres } = car;
    const first = nextLuck(car.lockLuck);
    const second = nextLuck(first);
    car.lockLuck = second;
    // w alei auto prowadzi aleja i ogranicznik: opona pęka, ale obrotu, który miałby się skończyć już na torze, nie ma
    const slide = car.pit ? null : slideOf(this.track, car, [first / 4294967296, second / 4294967296]);
    this.found.push({
      step: this.step,
      time,
      kind: this.pits ? 'burst' : 'tyres-gone',
      driverId,
      rivalId: null,
      corner: zoneAhead(this.track, distance).zone.name,
      lap,
      inside: false,
      lead: this.pits ? Number(slide !== null) : tyres.set,
      reason,
      rule: null,
    });
    if (!this.pits) return;
    car.burst = { at: time, side: slide?.side ?? (car.lateral < 0 ? -1 : 1), wheel: second % 4 };
    if (!slide || car.trouble) return;
    this.lose(this.cars.indexOf(car), 'spin', 'burst', slide.side, slide.angle, time);
  }

  /** Pęknięte opony raz na sekundę: wezwanie do boksu, gdy tylko się da. */
  private broken(): void {
    if (this.step % STEPS_PER_SECOND !== 0) return;
    for (const car of this.cars) {
      const { out, burst, pit, lap } = car;
      if (!burst || out || pit || car.finishTime !== null || this.phase !== 'racing') continue;
      this.callToBox(car.driverId, this.bestTyres(car, Math.max(lap, 1), car.tempo));
    }
  }

  /** Auto z pękniętą oponą albo w obrocie uderzyło w barierę: mocno i odpada albo lekko i kierowca wraca na tor. */
  private slam(car: CarState, hit: number, time: number): void {
    const { trouble } = car;
    const { cause = 'late', push = 0 } = trouble ?? {};
    if (!trouble || (cause !== 'burst' && cause !== 'crash' && cause !== 'slide') || push === 0) return;
    // dalej auto sunie wzdłuż bariery
    car.trouble = { ...trouble, push: 0 };
    if (cause === 'crash') return this.smash(car, trouble, hit, time);
    if (hit < BURST.crash || car.out || car.finishTime !== null) return;
    this.retire(car, hit, cause === 'burst' ? 'pęknięta opona' : 'utrata panowania', time, true);
  }

  /** Koniec scenariusza: uderzenie łamie skrzydło i zawieszenie, a koło od strony bariery odpada. */
  private smash(car: CarState, { side, yaw }: Trouble, hit: number, time: number): void {
    if (car.out || car.finishTime !== null) return;
    const left = side < 0 ? 1 : 0;
    const backwards = yaw * side > 1.6 && yaw * side < 4.7;
    const place = backwards ? 'tail' : 'nose';
    const damage = strike(car.damage, { place, left, kind: 'wall', closing: Math.max(hit, CRASH.force) });
    car.damage = { ...damage, arm: left ? [1, damage.arm[1]] : [damage.arm[0], 1] };
    const { distance, lateral, speed } = car;
    const torn = { wheel: (backwards ? 2 : 0) + (left ? 0 : 1), distance, lateral, speed };
    car.speed *= CRASH.left;
    this.retire(car, hit, 'utrata panowania', time, true);
    car.out = { ...car.out!, torn };
  }

  private retire(car: CarState, hit: number, reason: string, time: number, atWall: boolean): void {
    const corner = zoneAhead(this.track, car.distance).zone.name;
    Object.assign(car, { out: { at: time, corner, hit, cleared: false }, box: null, defendUntil: null });
    if (atWall) this.bounce(car);
    this.found.push({
      step: this.step,
      time,
      kind: 'retired',
      driverId: car.driverId,
      rivalId: null,
      corner,
      lap: car.lap,
      inside: false,
      lead: Math.round(hit),
      reason,
      rule: null,
    });
  }

  /** Rozbite auto odbija się od bandy, której właśnie dotknęło: na szerokim poboczu dalej, na wąskiej ulicy bliżej. */
  private bounce(car: CarState): void {
    const { trouble } = car;
    if (trouble?.kind !== 'spin' || trouble.rest) return;
    const side = car.lateral < 0 ? -1 : 1;
    const room = Math.max(0, wallAt(this.track, car.distance, side) - halfAt(this.track, car.distance));
    car.lateralSpeed = -side * Math.min(CRASH.bounce, CRASH.bounceFrom + CRASH.bounceRoom * room);
    car.trouble = { ...trouble, rest: restOf(trouble.yaw, car.speed) };
  }

  private collectReports(): void {
    const found: RaceEvent[] = [];
    this.runtime.forEach(({ driver }, i) => {
      for (const r of driver?.takeReports() ?? []) {
        const { kind, rivalId, inside, lead, reason, rule } = r;
        const { driverId, lap } = this.cars[i]!;
        const corner = r.zone.zone.name;
        found.push({
          step: this.step,
          time: this.time,
          kind,
          driverId,
          rivalId,
          corner,
          lap,
          inside,
          lead,
          reason,
          rule,
        });
      }
    });
    this.addEvents(found);
  }

  /** Zdarzenia z jednego kroku mają stałą kolejność, niezależną od miejsca auta w tablicy. */
  private addEvents(found: RaceEvent[]): void {
    found.sort((a, b) => compareMoments({ ...a, priority: 0 }, { ...b, priority: 0 }));
    for (const e of found) this.eventsMark = textMark(Object.values(e).join('|'), this.eventsMark);
    this.events.push(...found);
  }

  /** Zmiana pozycji liczy się dopiero wtedy, gdy auto minie rywala całą długością. */
  private recordPasses(): void {
    const found: RaceEvent[] = [];
    this.cars.forEach((a, i) =>
      this.cars.forEach((b, j) => {
        if (i === j) return;
        const lead = a.distance - b.distance;
        if (lead > CAR.length && !this.leads[i]![j]) {
          this.leads[i]![j] = 1;
          this.leads[j]![i] = 0;
          if (b.finishTime !== null || a.finishTime !== null) return;
          // zmiana kolejności przez zjazd do boksu nie jest wyprzedzaniem
          if (a.pit || b.pit || a.out || b.out) return;
          // podczas neutralizacji kierowcy sami się nie wyprzedzają, więc nie ma komu oddawać pozycji
          if (this.control && !this.control.neutral)
            this.officials.passed(i, j, this.cars, this.facts(), this.step, this.time + DT);
          const { zone, toExit } = zoneAhead(this.track, a.distance);
          found.push({
            step: this.step,
            time: this.time + DT,
            kind: 'pass',
            driverId: a.driverId,
            rivalId: b.driverId,
            corner: zone.name,
            lap: a.lap,
            inside: toExit > 0,
            lead,
            reason: '',
            rule: null,
          });
        }
      }),
    );
    if (found.length) this.addEvents(found);
  }

  /** Odległość wzdłuż toru od auta a do b: dodatnia, gdy b jest z przodu, także przy dublowaniu. */
  distanceBetween(a: string, b: string): number {
    return around(this.car(a).distance, this.car(b).distance, this.track.length);
  }

  private updateSectors(car: CarState, before: number, endTime: number): void {
    if (car.lap === 0 || car.finishTime !== null || car.sectors.length > 1) return;
    const end = this.track.sectorEnds[car.sectors.length]! + (car.lap - 1) * this.track.length;
    const at = crossingTime(before, car.distance, end, endTime - DT, DT);
    if (at !== null) car.sectors.push(at - car.lapStart - car.sectors.reduce((x, y) => x + y, 0));
  }

  private crossLine(car: CarState, time: number): void {
    if (this.session) return this.session.crossed(this.cars.indexOf(car), time);
    if (car.finishTime !== null || car.out) return;
    if (car.lap === 0) {
      // przejazd z pola startowego przez linię tylko zaczyna pierwsze okrążenie, liczone od zgaśnięcia świateł
      car.lap = 1;
      car.lapStart = 0;
      return;
    }
    car.lapTimes.push(time - car.lapStart);
    // po zwycięzcy każdy kończy na najbliższym przejeździe przez linię, jak pod flagą w szachownicę
    if (car.lap >= this.config.laps || this.finishers > 0) {
      car.finishTime = time;
      car.finishPlace = ++this.finishers;
      // meta w alei podczas przejazdu karnego: kara jest odbyta, bo auto jechało już z ogranicznikiem
      if (car.pit?.penalty === 'drive') this.officials.passServed(car, time);
      return;
    }
    car.lap++;
    car.lapStart = time;
    car.sectors = [];
    const i = this.cars.indexOf(car);
    // po restarcie za Safety Carem DRS wraca dopiero po pełnym okrążeniu
    if (this.control?.crossed(i)) this.drs.lock(i, car.lap);
  }
}
