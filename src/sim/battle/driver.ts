/**
 * Kierowca w walce o pozycję. Co krok: ogląda sąsiadów, wybiera zamiar i tor jazdy, a potem prowadzi auto
 * w granicach przyczepności. Zmienia tylko własną pamięć; o rywalach wie tyle, ile widać na obrazie toru z początku kroku.
 *
 * Tory jazdy pomagają planować prędkość w zakręcie: linia wyścigowa, lewa i prawa część jezdni, ciasna obrona,
 * nurkowanie z szerokim wyjściem, kontra z ciasnym wyjściem i środek. O tym, czy auta się zmieszczą, decyduje zawsze
 * ich rzeczywiste położenie w poprzek toru.
 */
import { GAME, FIA } from '../../rules/fia2025.ts';
import { defenceVerdict, leadNeeded, moveVerdict, roomVerdict, type DefenceFacts } from '../../rules/racecraft.ts';
import type { Verdict } from '../../rules/types.ts';
import { zoneAhead, type ZoneAhead } from '../corners.ts';
import { braking, clamp, lessDrag, limits, press, slipstream } from '../motion.ts';
import { downforce, type Handling } from '../damage.ts';
import { energyUse, support, type EnergyOrder } from '../energy.ts';
import {
  BATTLE,
  COLUMN,
  CAR,
  COOL_DOWN,
  CORNER,
  DT,
  ENERGY,
  ERROR,
  HAZARD,
  LOCK,
  SLIP,
  TEMPO,
  TROUBLE,
  WAY,
  type Tempo,
  type TempoParams,
} from '../params.ts';
import { brakeLimit, gripProfile, lateralLimit, profileSpeed, withGrip, type SpeedProfile } from '../profile.ts';
import type { Move } from '../queue.ts';
import { pitLane } from '../pit/lane.ts';
import { around, type Seen } from '../seen.ts';
import { halfAt, sample, type Lane, type LaneId, type Track } from '../track.ts';
import { approachSpeed, inTheWay } from '../pit/approach.ts';
import { standsOn, stopped } from '../stuck.ts';
import { bestGrip } from '../tyres.ts';
import { canBeWet, mistBehind, puddleGrip, underWheels } from '../water.ts';
import { KERB_USE } from '../kerbs.ts';
import { KERBED, turnsBack } from '../routes.ts';
import type { EventKind, GridEntry, Mode } from '../types.ts';
import type { Neutral } from '../control.ts';
import type { Letting } from '../quali.ts';
import { neutralSpeed } from '../safety-car.ts';
import { nextLuck } from '../locks.ts';
import { arcsOf } from './arcs.ts';
import { CALM, errorChance, errorMetres, errorSize, settle, spinShare, type Nerves, type Trial } from './error.ts';
import { foresee, outsideGrip, timeThrough, type Runner } from './foresee.ts';
import { once, weigh, zoneAfter, type Behaviour, type Body, type Forecast } from './plan.ts';
import { rollout, type Actor } from './rollout.ts';
import { NOTEBOOK, able, type BrakeCause, type Option, type Skill } from './skills.ts';
import { queued, weaknessOf, type Weakness } from './weakness.ts';
import { answered, feintTime, type Feint } from './feint.ts';
import { longTow, type HelpKind } from './help.ts';
import { threats, way, type Escape, type Threat } from './hazard.ts';
import {
  blend,
  digest,
  guardChance,
  habitOf,
  known,
  learned,
  lessonOf,
  recall,
  watchedGuard,
  type Habit,
  type Habits,
} from './rival-memory.ts';
import { caution, laterWorth, type Situation } from './situation.ts';
import {
  NO_COLUMN,
  series,
  seriesTime,
  swayAt,
  type Column,
  type ColumnPhase,
  type ColumnReason,
  type Series,
} from './column.ts';
import { dodge, NO_DODGE, waterOn, type Dodge } from './rain.ts';
import { tacticalSteps, traitsOf, type Traits } from './traits.ts';

type Pace = Tempo | 'coolDown';
const PACES: Readonly<Record<Pace, TempoParams>> = { ...TEMPO, coolDown: COOL_DOWN };

/** Sąsiad widziany z tego auta. */
interface Neighbour {
  readonly car: Seen;
  /** Metry wzdłuż toru; dodatnie, gdy sąsiad jest z przodu. */
  readonly gap: number;
  /**
   * Położenie w poprzek toru przeniesione na wysokość tego auta wzdłuż linii wyścigowej. Bez tego auto jadące
   * w szykanie tym samym śladem kilka metrów dalej wyglądałoby na auto obok.
   */
  readonly lateral: number;
  /** Metry w bok; dodatnie, gdy sąsiad jest po prawej. */
  readonly side: number;
  /** Prędkość zbliżania się (m/s), dodatnia, gdy odległość maleje. */
  readonly closing: number;
  readonly ahead: boolean;
  /** Jedzie obok albo zaraz będzie obok, na osobnym pasie. */
  readonly beside: boolean;
}

export interface Report {
  readonly kind: EventKind;
  readonly rivalId: string | null;
  readonly zone: ZoneAhead;
  readonly inside: boolean;
  readonly lead: number;
  readonly reason: string;
  readonly rule: string | null;
}

/** Ocena z wejścia w zakręt: czy auto z tyłu miało prawo do miejsca. Zostaje do czasu następnej strefy. */
export interface Claim {
  readonly rivalId: string;
  readonly allowed: boolean;
  readonly inside: boolean;
  readonly lead: number;
  /** Prędkość podzielona przez dozwoloną na tym torze jazdy. */
  readonly ratio: number;
  readonly reason: string;
}

/** Co obowiązuje to auto z zewnątrz: decyzje dyrekcji, sędziów i stan skrzydła. */
export interface Orders {
  readonly yellow: boolean;
  /** Rywal, któremu trzeba oddać pozycję. */
  readonly giveTo: string | null;
  readonly drs: boolean;
  /** Zjazd do boksu: strona, po której leży aleja, albo 0, gdy kierowca ma jechać dalej. */
  readonly pit: -1 | 0 | 1;
  /** Metry do wjazdu, gdy pit nie jest zerem. */
  readonly toEntry?: number;
  /** VSC, Safety Car albo restart przed linią: nie wolno wyprzedzać, a pace to wspólne tempo, jeśli obowiązuje. */
  readonly neutral: Neutral | null;
  /** Bateria albo null po mecie: wtedy moc jest typowa. */
  readonly energy: EnergyOrder | null;
  /** Skutki uszkodzeń poza samą przyczepnością, którą kierowca zna z obrazu toru; null, gdy auto jest całe. */
  readonly hurt?: Handling | null;
  /** Meta, zjazd i opony tego auta; null po mecie. */
  readonly situation?: Situation | null;
  /** Wyrównywanie rywalizacji: za kim cień jest teraz dłuższy; null, gdy pomoc jest wyłączona albo nie przysługuje. */
  readonly help?: { readonly rivalId: string; readonly kind: Exclude<HelpKind, 'off'> } | null;
  /** Trening i kwalifikacje poza próbą: którą stroną i jak szybko jechać, żeby szybsze auto miało wolną linię. */
  readonly letting?: Letting | null;
}
export const NO_ORDERS: Orders = { yellow: false, giveTo: null, drs: false, pit: 0, neutral: null, energy: null };

/** Przeliczony atak: o jaką część za szybko auto wjechało w zakręt i kogo atakowało. */
export interface Mistake {
  /** O jaką część za szybko; 0, gdy auto zmieściło się w zakręcie i skończyło się na zablokowanym kole. */
  readonly excess: number;
  readonly rivalId: string | null;
  /** Jak duża była pomyłka (0..1) i dlaczego do niej doszło. */
  readonly size: number;
  readonly why: string;
}

export interface DriverMemory {
  readonly lane: LaneId;
  readonly mode: Mode;
  readonly rivalId: string | null;
  readonly defendUntil: number | null;
  readonly guarding: boolean;
  readonly asked: boolean;
  readonly zone: number;
  readonly moves: number;
  readonly defendZone: number;
  readonly judged: boolean;
  readonly settled: boolean | null;
  readonly declared: boolean;
  readonly gaveUp: boolean;
  readonly held: boolean;
  readonly towNow: number;
  readonly longNow: number;
  readonly late: number;
  readonly lateRival: string | null;
  readonly mistakes: number;
  readonly claim: Claim | null;
  readonly movedAt: number;
  readonly switched: boolean;
  readonly planned: boolean;
  readonly weighedExit: boolean;
  /** Kontra w tym zakręcie już była: drugiej nie będzie, także po odpuszczeniu. */
  readonly countered: boolean;
  readonly probed: boolean;
  readonly foiled: Foiled;
  readonly waited: Waited;
  readonly weak: Weak | null;
  readonly habits: Habits;
  readonly watched: Watched;
  readonly feint: Feint | null;
  readonly pressure: number;
  readonly dodge: Dodge;
  readonly mist: number;
  readonly gentle: boolean;
  readonly nerves: Nerves;
  readonly luck: number;
  readonly braked: boolean;
  readonly error: ErrorNow | null;
  readonly column: Column;
  readonly escape: Escape | null;
  readonly tried: Tried | null;
}

/** Pomyłka w tym hamowaniu: jak duża (0..1), o ile metrów za późno i dlaczego. */
export interface ErrorNow {
  readonly size: number;
  readonly metres: number;
  readonly why: string;
}

/** Tor wybrany na ten zakręt za rywalem i spodziewany odstęp przed następnym hamowaniem (s): z tego kierowca się uczy. */
export interface Tried {
  readonly rivalId: string;
  readonly zone: number;
  readonly route: LaneId;
  readonly shut: boolean;
  readonly expected: number;
  /** Od kiedy ten tor obowiązuje (s). */
  readonly at: number;
}

/** Auto z przodu, którego wejście w zakręt kierowca właśnie obserwuje. */
export interface Watched {
  readonly rivalId: string | null;
  readonly zone: number;
  /** Droga, na której zaczął hamować (m przed zwykłym miejscem), i czy zamknął wewnętrzną; null, dopóki nie wiadomo. */
  readonly brakes: number | null;
  readonly closed: boolean | null;
}
const NOTHING_WATCHED: Watched = { rivalId: null, zone: -1, brakes: null, closed: null };

/** Ile razy z rzędu kierowca odłożył atak na tego rywala do następnego zakrętu. */
export interface Waited {
  readonly rivalId: string | null;
  readonly times: number;
}
const NOT_WAITED: Waited = { rivalId: null, times: 0 };

/** Chwilowa słabość rywala i czas, do którego warto ją wykorzystać. */
export interface Weak {
  readonly rivalId: string;
  readonly kind: Weakness;
  readonly until: number;
}

/** Nieudane ataki na tego samego rywala: po wewnętrznej i po zewnętrznej. */
export interface Foiled {
  readonly rivalId: string | null;
  readonly inside: number;
  readonly outside: number;
}
const NOTHING_FOILED: Foiled = { rivalId: null, inside: 0, outside: 0 };

/** Wybór toru do pokazania w diagnostyce i w pomiarach. Nie należy do stanu wyścigu i nic od niego nie zależy. */
export interface Choice {
  readonly time: number;
  readonly lane: LaneId;
  readonly rivalId: string;
  /** Odstęp w chwili wyboru (m) i przewidywana przewaga na wyjściu względem zwykłej jazdy (s). */
  readonly gap: number;
  readonly gain: number;
  /** Drugi rozważany tor i powód odrzucenia. */
  readonly other: LaneId | null;
  readonly why: string;
}

export interface Clock {
  readonly step: number;
  readonly time: number;
  readonly endTime: number;
  readonly parking: number | null;
}

/** Najmocniejsze wynoszenie przez zablokowane koło (m/s²). */
const SLIDE_MOST = 9;
/**
 * Strona, po której stoi przeszkoda względem jadącego auta. Kto jest już wyraźnie obok niej i ma tam miejsce, zostaje po
 * swojej stronie, zamiast przecinać jej drogę. Na wprost decyduje to, gdzie jest więcej toru.
 */
function passes(o: Neighbour, lateral: number, edge: number): -1 | 1 {
  const left = o.lateral - SIDE >= -edge;
  const right = o.lateral + SIDE <= edge;
  if (left !== right) return left ? 1 : -1;
  const off = lateral - o.lateral;
  return left && Math.abs(off) > 1 ? (off < 0 ? 1 : -1) : standsOn(o.car);
}
const EDGE_ROOM = 1.35;
/** Odległość środków aut obok siebie, której pilnuje kierowca. */
const SIDE = CAR.width + BATTLE.sideGap + BATTLE.sideReserve;
const sign = (v: number): -1 | 1 => (v < 0 ? -1 : 1);
/** Powód w zdarzeniu obrony, gdy auto broni się środkiem toru, a nie przy krawędzi. */
export const MIDDLE_GUARD = 'środkiem';
/** Powód, gdy auto zostaje na linii wyścigowej, bo zjazd na wewnętrzną kosztowałby więcej niż atak rywala. */
export const WIDE_GUARD = 'szeroko';
const guardName = (lane: LaneId): string => (lane === 0 ? WIDE_GUARD : central(lane) ? MIDDLE_GUARD : '');
/** Tory, z których auto nie trzyma się żadnej strony: linia wyścigowa, środek jezdni, późny szczyt i proste wyjście. */
const central = (lane: LaneId): boolean => lane === 0 || WHOLE.has(Math.abs(lane));
const WHOLE: ReadonlySet<number> = new Set([5, 7, 10]);
/** Trasa ułożona na jeden zakręt, a nie stała część jezdni. */
const forCorner = (lane: LaneId): boolean => Math.abs(lane) > 2 && Math.abs(lane) !== 6;
/** Zamiar kierowcy w tej chwili. */
export interface Intent {
  readonly mode: Mode;
  readonly rivalId: string | null;
  readonly guarding: boolean;
  /** Rywal, z którym kierowca czeka na następny zakręt. */
  readonly waits: string | null;
  /** Rywal, który właśnie ma chwilową słabość. */
  readonly weak: string | null;
  readonly feints: boolean;
  /** Ma już plan na ten zakręt z lepszym wyjściem zamiast wewnętrznej. */
  readonly exits: boolean;
  /** Co robi w kolejce za Safety Carem. */
  readonly column: ColumnPhase;
}

/** Strona, po której auto jedzie w całym zakręcie; 0, gdy korzysta z całej szerokości. */
const sideOf = (lane: LaneId): -1 | 0 | 1 => (central(lane) ? 0 : sign(lane));
/** Nazwa toru w dzienniku decyzji. */
const routeName = (lane: LaneId, inside: -1 | 1): string => {
  if (lane === 0) return 'linia wyścigowa';
  const kind = Math.abs(lane);
  const named = {
    3: 'nurkowanie',
    4: 'drugi łuk',
    5: 'środek',
    7: 'późny szczyt',
    8: 'długi łuk',
    10: 'proste wyjście',
  };
  return named[kind as 3] ?? (sign(lane) === inside ? 'po wewnętrznej' : 'po zewnętrznej');
};
/** Kształt samego zakrętu: obrona trzyma się krawędzi tylko do skrętu, a dalej jest zwykłym torem po tej stronie. */
const inCorner = (lane: LaneId): LaneId => (lane === 2 || lane === -2 ? sign(lane) : lane);

export class BattleDriver {
  lane: LaneId = 0;
  mode: Mode = 'free';
  rivalId: string | null = null;
  /** Czas, do którego obowiązuje prośba o obronę: wykonana albo jeszcze czekająca na miejsce. */
  defendUntil: number | null = null;
  /** Obrona jest wykonywana: auto zajęło wewnętrzną albo na nią zjeżdża. Dopiero to kosztuje tempo. */
  guarding = false;
  /** Prośba przyszła w tym kroku i kierowca jeszcze na nią nie odpowiedział. */
  private asked = false;
  private zone = -1;
  /** Ruchy obronne na bieżącej prostej. */
  private moves = 0;
  /** Strefa, w której kończy się obrona. */
  private defendZone = -1;
  /** Prawo do miejsca w tym zakręcie zostało już ocenione. */
  private judged = false;
  /** Auto było obok pasa rywala przed początkiem hamowania: null, dopóki hamowanie się nie zaczęło. */
  private settled: boolean | null = null;
  /** Ten atak gracz zobaczył w komunikacie, więc jego koniec też trzeba podać. */
  private declared = false;
  /** Kierowca odpuścił i nie próbuje drugi raz przed tym samym zakrętem. */
  private gaveUp = false;
  /** Kierowca zmienił już stronę ataku przed tym zakrętem: robi to najwyżej raz. */
  private switched = false;
  /** Kierowca wybrał już na ten zakręt plan wyjścia albo kontrę. */
  private planned = false;
  /** Wyjście z tego zakrętu zostało już przemyślane, także wtedy, gdy nic z tego nie wynikło. */
  private weighedExit = false;
  private countered = false;
  /** Kierowca zajął już przed tym zakrętem środek toru, żeby poszukać miejsca. */
  private probed = false;
  private foiled: Foiled = NOTHING_FOILED;
  private waited: Waited = NOT_WAITED;
  private weak: Weak | null = null;
  private habits: Habits = [];
  private watched: Watched = NOTHING_WATCHED;
  private feint: Feint | null = null;
  /** Presja ze strony auta z tyłu (0..1): rośnie, gdy ktoś długo jedzie blisko, i słabnie, gdy zostaje. */
  pressure = 0;
  /** Ulewa: przesunięcie z powodu wody, mgła wodna przed kierowcą (0..1) i spokojny przejazd przez kałużę, której nie da się ominąć. */
  private dodge: Dodge = NO_DODGE;
  private column: Column = NO_COLUMN;
  /** Odsunięcie od toru jazdy w kolejce za Safety Carem w tym kroku (m). */
  private sway = 0;
  private mist = 0;
  private gentle = false;
  /** Napięcie po długiej presji i długim ataku, ciąg losowy pomyłek, i czy to hamowanie jest już rozstrzygnięte. */
  private nerves: Nerves = CALM;
  luck = 0;
  private braked = false;
  private error: ErrorNow | null = null;
  /** Zjazd na wolną stronę przed autami, które nagle hamują na prostej. */
  private escape: Escape | null = null;
  private tried: Tried | null = null;
  /** Te auta w tym kroku i siła hamowania, z którą trwa zjazd. Powstają w każdym kroku od nowa. */
  private dangers: readonly Threat[] = [];
  private easing = 0;
  /** Ostatni wybór toru do walki, tylko do podglądu. */
  choice: Choice | null = null;
  private now = 0;
  private held = false;
  private towNow = 0;
  /** Cień razem z wyrównywaniem rywalizacji; bez niego równy zwykłemu. */
  private longNow = 0;
  /** O ile metrów później kierowca hamuje w tym ataku. */
  private late = 0;
  /** Rywal, który był z przodu, gdy zaczęło się to późne hamowanie. */
  private lateRival: string | null = null;
  /** Ile razy w tym wyścigu przeliczył się w ataku. */
  private mistakes = 0;
  claim: Claim | null = null;
  /** Czas ostatniego ruchu obronnego. */
  movedAt = -100;
  /** Kierowca nie zmieści się w zakręcie: o jaką część za szybko w niego wjechał. Odbiera to wyścig. */
  private mistake: Mistake | null = null;
  private reports: Report[] = [];
  private orders: Orders = NO_ORDERS;
  private readonly track: Track;
  private readonly id: string;
  private readonly traits: Traits;
  /** Co tyle kroków ocenia walkę od nowa. */
  private readonly every: number;
  private readonly pace: number;
  /** Przyczepność opon w tym kroku. Kierowca zna ją dokładnie, więc na słabszych oponach sam hamuje wcześniej. */
  private grip = 0;
  /** Osiągi i profile dla tej przyczepności: powstają od nowa, gdy się zmieni, więc nie należą do stanu wyścigu. */
  private params!: Readonly<Record<Pace, TempoParams>>;
  private readonly profiles = new Map<string, SpeedProfile>();
  /** Woda przed autem i przyczepność właściwych opon w takich warunkach. Wynikają z obrazu toru, więc nie należą do stanu. */
  private wetNow = 0;
  private holdNow = 1;

  constructor(track: Track, entry: GridEntry, startLateral: number) {
    this.track = track;
    this.lane = startLateral < 0 ? -1 : 1;
    this.id = entry.driverId;
    this.traits = traitsOf(entry.persona);
    this.every = tacticalSteps(this.traits, BATTLE.thinkEvery);
    this.pace = entry.pace;
    this.feel(1);
  }

  private able(skill: Skill): boolean {
    return able(this.id, skill);
  }

  /** Dopasowuje jazdę do przyczepności opon z tego kroku. */
  private feel(grip: number): void {
    if (grip === this.grip) return;
    this.grip = grip;
    const { pace } = this;
    this.params = {
      save: withGrip(PACES.save, pace, grip),
      normal: withGrip(PACES.normal, pace, grip),
      attack: withGrip(PACES.attack, pace, grip),
      coolDown: withGrip(PACES.coolDown, pace, grip),
    };
    this.profiles.clear();
  }

  /** Dane, od których zależy dalszy przebieg wyścigu, do skrótu stanu. */
  *internals(): Generator<number> {
    yield this.zone;
    yield this.moves;
    yield this.defendZone;
    yield (
      (this.judged ? 1 : 0) +
      (this.settled === null ? 0 : this.settled ? 2 : 16) +
      (this.gaveUp ? 4 : 0) +
      (this.held ? 8 : 0) +
      (this.declared ? 32 : 0) +
      (this.guarding ? 64 : 0) +
      (this.asked ? 128 : 0) +
      (this.switched ? 256 : 0) +
      (this.planned ? 512 : 0) +
      (this.probed ? 1024 : 0) +
      (this.weighedExit ? 2048 : 0) +
      (this.countered ? 4096 : 0)
    );
    yield this.foiled.inside * 16 + this.foiled.outside;
    yield this.waited.times;
    yield this.weak?.until ?? 0;
    yield this.pressure;
    yield this.dodge.off + this.dodge.since * 16;
    yield this.mist + (this.gentle ? 2 : 0);
    yield this.column.until + this.column.to * 64 + this.column.from + this.column.count * 4096;
    yield this.feint ? this.feint.since + (this.feint.over ? 0.5 : 0) : 0;
    yield this.escape ? (this.escape.since + 1) * this.escape.side + (this.escape.over ? 0.5 : 0) : 0;
    yield this.tried ? this.tried.zone * 32 + this.tried.route + this.tried.expected + this.tried.at : 0;
    yield* digest(this.habits);
    yield this.late;
    yield this.nerves.strain + this.nerves.push * 2;
    yield this.luck;
    yield (this.braked ? 1 : 0) + (this.error ? 2 + this.error.metres : 0);
    yield this.mistakes;
    yield this.movedAt;
    yield this.claim ? (this.claim.allowed ? 1 : 2) + this.claim.ratio : 0;
  }

  /** Pamięć kierowcy do przeniesienia na inny komputer. Reszta wynika z konfiguracji wyścigu. */
  /** Co kierowca właśnie robi. Tylko dla jego własnego radia i podglądu: rywale tego nie widzą. */
  get intent(): Intent {
    const { mode, rivalId, waited, weak, feint, guarding, gaveUp, lane } = this;
    return {
      ...{ mode, rivalId, guarding, waits: gaveUp ? waited.rivalId : null, weak: weak?.rivalId ?? null },
      feints: feint !== null && !feint.over,
      exits: this.planned && (lane === 4 || lane === 7 || lane === 10),
      column: this.column.phase,
    };
  }

  save(): DriverMemory {
    const { lane, mode, rivalId, defendUntil, guarding, asked, zone, moves, defendZone } = this;
    const { judged, settled, declared, gaveUp, held, towNow, longNow, late, lateRival, mistakes, claim, movedAt } =
      this;
    const {
      switched,
      planned,
      weighedExit,
      countered,
      probed,
      foiled,
      waited,
      weak,
      habits,
      watched,
      feint,
      pressure,
    } = this;
    const { dodge, mist, gentle, column, escape, tried, nerves, luck, braked, error } = this;
    return {
      lane,
      mode,
      rivalId,
      defendUntil,
      guarding,
      asked,
      zone,
      moves,
      defendZone,
      judged,
      settled,
      declared,
      gaveUp,
      held,
      towNow,
      longNow,
      late,
      lateRival,
      mistakes,
      claim,
      movedAt,
      switched,
      planned,
      weighedExit,
      countered,
      probed,
      foiled,
      waited,
      weak,
      habits,
      watched,
      feint,
      pressure,
      dodge,
      mist,
      gentle,
      nerves,
      luck,
      braked,
      error,
      column,
      escape,
      tried,
    };
  }

  load(memory: DriverMemory): void {
    Object.assign(this, memory);
    this.reports = [];
  }

  /** Raporty z ostatniego kroku. */
  takeReports(): Report[] {
    const out = this.reports;
    this.reports = [];
    return out;
  }

  /** O ile za szybko kierowca wjechał w zakręt, jeśli właśnie w tym kroku się przeliczył. */
  takeMistake(): Mistake | null {
    const out = this.mistake;
    this.mistake = null;
    return out;
  }

  /** Auto wypadło z ręki: zamiary przepadają, a powrót zaczyna się od pasa po stronie, po której stoi. */
  lose(side: -1 | 1): void {
    this.endDefence();
    this.setMode('free');
    this.lane = side;
    this.gaveUp = true;
    this.late = 0;
  }

  /** Powrót z alei: kierowca trzyma się swojej strony, dopóki nie ma miejsca na linię wyścigową. */
  fromPits(side: -1 | 1): void {
    this.endDefence();
    this.setMode('free');
    this.lane = side;
    this.gaveUp = false;
    this.late = 0;
    this.claim = null;
  }

  /** Po oddaniu pozycji nie wolno od razu jej odbierać: następna próba dopiero za najbliższym zakrętem. */
  standDown(): void {
    this.gaveUp = true;
    if (this.mode === 'attack') this.setMode('free');
  }

  // ---- obrona ----

  /**
   * Prośba gracza albo rywala o obronę. Przepis odpowiada od razu, a wykonanie to osobna sprawa: kierowca zjeżdża
   * na wewnętrzną, gdy ma miejsce. Powtórzona prośba niczego nie zmienia, w szczególności nie wydłuża obrony.
   */
  requestDefence(seen: readonly Seen[], i: number, time: number): Verdict {
    const me = seen[i]!;
    const z = zoneAhead(this.track, me.distance);
    const verdict = this.mayDefend(seen, i);
    if (this.defendUntil !== null) return verdict;
    if (!verdict.allowed) {
      this.report('refused', null, z, false, 0, verdict.reason, verdict.rule);
      return verdict;
    }
    this.defendUntil = time + GAME.defenceTime;
    this.defendZone = z.toTurnIn > 0 ? z.index : zoneAhead(this.track, me.distance + z.toExit + 1).index;
    if (this.holdsInside(me, z)) {
      this.guarding = true;
      this.lane = (2 * z.zone.inside) as LaneId;
      this.report('hold', nearest(this.look(seen, i), false)?.car.driverId ?? null, z, true, 0, '', verdict.rule);
    } else this.asked = true;
    return verdict;
  }

  /** Odpowiedź przepisu bez żadnych skutków: do podpowiedzi na przycisku. */
  mayDefend(seen: readonly Seen[], i: number): Verdict {
    const me = seen[i]!;
    const z = zoneAhead(this.track, me.distance);
    const facts = this.defenceFacts(me, z, this.look(seen, i));
    // w zakręcie prośba dotyczy następnej prostej, więc to, co działo się przed tym zakrętem, nie ma znaczenia
    if (z.toTurnIn <= 0) return defenceVerdict({ ...facts, moves: 0, alongside: false });
    return defenceVerdict(this.holdsInside(me, z) ? { ...facts, moves: 0 } : facts);
  }

  /** Czy auto już jedzie przy wewnętrznej krawędzi, więc nie musi wykonywać żadnego ruchu. */
  private holdsInside(me: Seen, z: ZoneAhead): boolean {
    if (z.toTurnIn <= 0) return false;
    const inside = this.track.lanes[(2 * z.zone.inside) as LaneId].lat;
    return Math.abs(me.lateral - sample(this.track, inside, me.distance)) < BATTLE.holdsInside;
  }

  private endDefence(): void {
    this.defendUntil = null;
    this.guarding = this.asked = false;
  }

  private defenceFacts(me: Seen, z: ZoneAhead, others: readonly Neighbour[]): DefenceFacts {
    const behind = nearest(others, false);
    return {
      moves: this.moves,
      braking: z.toBrake <= me.speed * GAME.defenceLead && z.toTurnIn > 0,
      alongside: others.some((o) => o.beside),
      gapBehind: behind ? -behind.gap / Math.max(behind.car.speed, 1) : null,
      beingLapped: this.blueFlag(me, others) !== null || (behind !== undefined && this.laps(behind.car, me)),
    };
  }

  /** Czy auto a ma o okrążenie więcej niż b, choć na torze są blisko siebie. */
  private laps(a: Seen, b: Seen): boolean {
    return a.distance - b.distance > this.track.length / 2;
  }

  /** Auto, które właśnie dubluje to auto: dla niego obowiązuje niebieska flaga. */
  private blueFlag(me: Seen, others: readonly Neighbour[]): Neighbour | null {
    if (this.orders.neutral) return null;
    return others.find((o) => !o.ahead && this.laps(o.car, me) && -o.gap < FIA.blueFlagGap * o.car.speed) ?? null;
  }

  // ---- obraz sąsiadów ----

  private look(seen: readonly Seen[], i: number): Neighbour[] {
    const me = seen[i]!;
    const line = this.track.lineLat;
    const here = sample(this.track, line, me.distance);
    const out: Neighbour[] = [];
    for (let j = 0; j < seen.length; j++) {
      if (j === i) continue;
      const car = seen[j]!.outside ?? seen[j]!;
      const gap = around(me.distance, car.distance, this.track.length);
      if (gap > 160 || gap < -160) continue;
      const ahead = gap > 0 || (gap === 0 && car.driverId < me.driverId);
      const closing = ahead ? me.speed - car.speed : car.speed - me.speed;
      // auto, które stoi, nie przesunie się razem z linią wyścigową
      const lateral = stopped(car) ? car.lateral : car.lateral - sample(this.track, line, car.distance) + here;
      const side = lateral - me.lateral;
      const reach = CAR.length + BATTLE.besideMargin + clamp(closing, 0, 8) * BATTLE.besideTime;
      const overlapping = Math.abs(gap) < CAR.length && Math.abs(side) > 0.3;
      const beside = overlapping || (Math.abs(gap) < reach && Math.abs(side) >= 1.9);
      out.push({ car, gap, lateral, side, closing, ahead, beside });
    }
    return out;
  }

  // ---- jeden krok ----

  think(seen: readonly Seen[], i: number, clock: Clock, heldAt: number, orders: Orders = NO_ORDERS): Move {
    const me = seen[i]!;
    this.wetNow = this.track.wet ? 1 : (me.water ?? 0);
    this.holdNow = me.water === undefined ? this.track.hold : bestGrip(me.water);
    this.feel(me.grip);
    this.orders = orders;
    this.now = clock.time;
    const all = this.look(seen, i);
    // Safety Car nie jest rywalem: liczy się tylko w prowadzeniu auta
    const others = all.some((o) => o.car.official) ? all.filter((o) => !o.car.official) : all;
    const z = zoneAhead(this.track, me.distance);
    if (z.index !== this.zone) this.enterZone(z, me);
    const pace = this.paceNow(me, others, clock.time, orders);
    // rywal może zniknąć sprzed auta w jednej chwili (zjazd do alei), ale powietrze zmienia się płynnie
    const most = (BATTLE.tow * DT) / BATTLE.towFade;
    this.towNow += clamp(this.tow(others) - this.towNow, -most, most);
    // pomoc zmienia tylko opór: nie grzeje opon i nie odbiera docisku, bo to nie jest prawdziwe brudne powietrze
    this.longNow += clamp(this.longTow(others) - this.longNow, -most, most);
    if (clock.step % this.every === 0) {
      this.watch(me, others, z);
      this.study(me, others, z);
      this.learn(others, z);
      this.feelPressure(me, others);
      this.nerves = settle(this.nerves, this.pressure > ERROR.pressed, pace === 'attack', this.every * DT);
    }
    // na wyschniętym torze nie ma czego szukać, chyba że auto jeszcze wraca z objazdu
    const puddles = this.track.wet || this.wetNow > BATTLE.dodgeFrom || this.dodge.off !== 0 || this.mist > 0;
    if (puddles && clock.step % this.every === 0) this.readWater(me, others, z);
    this.watchBrakes(me, others, z, pace);
    this.keepColumn(me, all);
    this.updateMode(me, others, z, pace, clock);
    if (pace !== 'coolDown') this.err(me, others, z, pace);
    if (this.late > 0 && z.toTurnIn <= 0) this.checkEntry(me, others, pace);
    this.chooseLane(me, others, z, clock, pace);
    if (this.asked) {
      this.asked = false;
      this.report('waiting', null, z, false, 0, z.toTurnIn <= 0 ? 'za zakrętem' : 'aż będzie miejsce', null);
    }
    return this.drive(me, others, all, z, pace, clock, heldAt);
  }

  private enterZone(z: ZoneAhead, me: Seen): void {
    this.zone = z.index;
    // trasa na poprzedni zakręt już się skończyła: auto zostaje po tej stronie, po której z niego wyjechało
    if (forCorner(this.lane)) this.lane = central(this.lane) ? 0 : sign(me.lateral);
    this.moves = 0;
    this.judged = this.gaveUp = this.switched = this.planned = this.weighedExit = this.probed = false;
    this.countered = false;
    this.settled = null;
    this.late = 0;
    this.braked = false;
    this.error = null;
    this.claim = null;
    this.feint = null;
    if (this.mode === 'beside' || this.mode === 'yield') this.setMode('free');
  }

  /** Wypatruje chwilowej słabości auta z przodu. Okazja przepada, gdy rywal znowu jedzie normalnie. */
  private watch(me: Seen, others: readonly Neighbour[], z: ZoneAhead): void {
    const front = this.able('weakness') ? nearest(others, true) : undefined;
    const kept = this.weak && this.weak.until > this.now && this.weak.rivalId === front?.car.driverId;
    if (
      !front ||
      front.gap > BATTLE.weakRange ||
      this.orders.neutral ||
      this.orders.yellow ||
      this.laps(me, front.car)
    ) {
      this.weak = null;
      return;
    }
    const { car, gap } = front;
    const alone = !others.some((o) => o !== front && (o.car.official || queued(o.gap - gap, car.speed)));
    const there = { ...z, toBrake: z.toBrake - gap, toTurnIn: z.toTurnIn - gap };
    const kind =
      there.toBrake > 0 || z.toExit > gap ? weaknessOf(this.track, car, there, alone && !front.beside) : null;
    if (kind) {
      if (!kept) this.report('chance', car.driverId, z, false, -gap, kind, null);
      this.weak = { rivalId: car.driverId, kind, until: this.now + BATTLE.weakTime };
    } else if (!kept) this.weak = null;
  }

  /**
   * Patrzy, jak rywal przed nim wjeżdża w zakręt, i zapamiętuje to dla tej strefy. Liczy się tylko auto jadące blisko
   * i bez nikogo tuż przed sobą: kto był daleko albo stał w kolejce, niczego o swojej obronie nie powiedział.
   */
  private study(me: Seen, others: readonly Neighbour[], z: ZoneAhead): void {
    if (!this.able('memory')) return;
    const front = nearest(others, true);
    const { watched } = this;
    const same = watched.rivalId === front?.car.driverId && watched.zone === z.index;
    if (
      !front ||
      front.gap > BATTLE.studyRange ||
      aside(front.car) !== 0 ||
      this.orders.neutral ||
      this.orders.yellow
    ) {
      if (watched.rivalId !== null) this.watched = NOTHING_WATCHED;
      return;
    }
    const { car, gap } = front;
    const alone = !others.some((o) => o !== front && queued(o.gap - gap, car.speed));
    if (this.laps(me, car) || !alone) return;
    const his = { brake: z.toBrake - gap, turnIn: z.toTurnIn - gap, exit: z.toExit - gap };
    const now = same ? watched : { ...NOTHING_WATCHED, rivalId: car.driverId, zone: z.index };
    let next = now;
    if (now.brakes === null && his.turnIn > 0 && his.brake < car.speed && braking(car.speed, car.acceleration))
      next = { ...next, brakes: his.brake };
    // kto dojechał do rywala dopiero w ostatniej części jego hamowania, widzi już ruch do szczytu, a nie wybraną stronę
    if (
      now.closed === null &&
      his.turnIn > Math.max(car.speed * 0.5, -his.brake * 0.5) &&
      his.brake < car.speed * 0.2
    ) {
      const closed = [1, 2, 5].includes(car.lane * z.zone.inside);
      const weigh = 1 + this.traits.adaptation / 2;
      next = { ...next, closed };
      const weight = known(habitOf(this.habits, car.driverId, z.index));
      this.remember(car, z.index, (h) => ({
        ...watchedGuard(h, closed, weigh),
        ...(next.brakes !== null && { brakes: blend(h.brakes, next.brakes, weight) }),
      }));
    }
    // prędkość na wyjściu porównuje się ze zwykłą w tym miejscu
    if (now.closed !== null && his.exit <= 0 && his.exit > -car.speed * 0.2) {
      const usual = profileSpeed(this.track, gripProfile(this.track, PACES.normal, car.pace, car.grip), car.distance);
      const weight = known(habitOf(this.habits, car.driverId, z.index));
      this.remember(car, z.index, (h) => ({ exit: blend(h.exit, Math.min(car.speed / usual, 1), weight) }));
      next = { ...next, closed: null, zone: -1 };
    }
    if (next !== watched) this.watched = next;
  }

  private remember(car: Seen, zone: number, change: (h: Habit) => Partial<Habit>): void {
    this.habits = recall(this.habits, car.driverId, zone, this.now, car.grip, change);
  }

  /** Przed następnym hamowaniem widać, co naprawdę dał tor wybrany na poprzedni zakręt. */
  private learn(others: readonly Neighbour[], z: ZoneAhead): void {
    const { tried } = this;
    if (!tried) return;
    const rival = others.find((o) => o.car.driverId === tried.rivalId);
    const { neutral, yellow, giveTo, pit } = this.orders;
    if (!rival || aside(rival.car) !== 0 || neutral || yellow || giveTo !== null || pit !== 0) {
      this.tried = null;
      return;
    }
    if (z.index === tried.zone || z.toBrake > Math.max(rival.gap, 0)) return;
    const got = -rival.gap / Math.max(rival.car.speed, 20);
    this.remember(rival.car, tried.zone, (h) => ({
      lessons: learned(h.lessons, tried.route, tried.shut, got - tried.expected, 1 + this.traits.adaptation / 2),
    }));
    this.tried = null;
  }

  /** Jak prawdopodobne jest, że ten rywal zamknie tu wewnętrzną. */
  private guardOdds(rivalId: string, zone: number, usual: number): number {
    return this.able('memory') ? guardChance(habitOf(this.habits, rivalId, zone), usual) : usual;
  }

  /**
   * Presja: jak długo i jak blisko ktoś jedzie z tyłu i czy pokazuje się obok. Wpływa tylko na to, kiedy i jak kierowca
   * szykuje obronę. Nie zmienia przyczepności ani nie dodaje błędów.
   */
  private feelPressure(me: Seen, others: readonly Neighbour[]): void {
    const step = this.every * DT;
    const behind = nearest(others, false);
    const calm =
      !this.able('pressure') || !behind || this.orders.neutral !== null || this.orders.pit !== 0 || me.finished;
    if (calm) {
      this.pressure = 0;
      return;
    }
    const { car, gap, side, closing } = behind;
    const time = (-gap - CAR.length) / Math.max(car.speed, 1);
    const near = time < BATTLE.pressureGap && !this.laps(car, me) && aside(car) === 0 && !car.calm;
    const shown = Math.abs(side) > 1.5 && time < BATTLE.pressureGap / 2 ? 1 : 0;
    const rise = near ? (1 + shown + clamp(closing / 4, 0, 1)) / BATTLE.pressureRise : -1 / BATTLE.pressureFall;
    this.pressure = clamp(this.pressure + rise * step, 0, 1);
  }

  /** Ulewa: ile widać, gdzie na prostej jest mniej wody i czy da się tam zjechać bez wjeżdżania komuś pod koła. */
  private readWater(me: Seen, others: readonly Neighbour[], z: ZoneAhead): void {
    if (!this.able('rain') || me.finished) {
      [this.dodge, this.mist, this.gentle] = [NO_DODGE, 0, false];
      return;
    }
    const { track } = this;
    const lane = track.lanes[this.lane];
    const here = sample(track, lane.lat, me.distance);
    const fog = (off: number): number => {
      let most = 0;
      for (const o of others)
        if (o.ahead && !o.beside)
          most = Math.max(most, mistBehind(track, o.car.distance, o.car.speed, o.gap, o.lateral - here - off));
      return most;
    };
    this.mist = fog(me.lateral - here);
    const fighting = this.mode === 'attack' || this.mode === 'beside' || this.mode === 'yield' || this.guarding;
    // w zakręcie i tuż przed hamowaniem liczy się własny tor, a nie sucha strona
    const straight = z.toBrake > me.speed * BATTLE.dodgeUntil && sample(track, lane.curvature, me.distance) < CORNER;
    if (fighting || !straight || this.feint?.over === false || this.orders.pit !== 0) {
      if (this.dodge.off !== 0) this.dodge = { off: 0, since: this.now };
      this.gentle = false;
      return;
    }
    const free = (off: number): boolean => {
      const at = here + off;
      const [low, high] = [Math.min(me.lateral, at) - SIDE, Math.max(me.lateral, at) + SIDE];
      return !others.some((o) => {
        if (o.lateral < low || o.lateral > high) return false;
        // auto jadące dokładnie z przodu nie zagradza drogi w bok, a tego z tyłu nie wolno zaskoczyć
        if (o.ahead) return o.gap < CAR.length + 2 + clamp(o.closing, 0, 12);
        return Math.abs(o.side) > 1.2 && -o.gap < CAR.length + 2 + clamp(o.closing, 0, 12) * 1.5;
      });
    };
    const share = 1 + this.traits.rain / 2;
    // przed hamowaniem widoczność jest ważniejsza niż cień aerodynamiczny
    const need = share * (z.toBrake < me.speed * BATTLE.mistNear ? 1 : BATTLE.mistFar);
    const edge = halfAt(track, me.distance) - EDGE_ROOM;
    const found = dodge(track, lane, me.distance, me.speed, this.dodge, this.now, edge, free, (off) => fog(off) * need);
    if (found.to !== this.dodge) {
      const out = fog(this.dodge.off) - fog(found.to.off);
      if (out > BATTLE.mistNoted && found.to.off !== 0) {
        const front = nearest(others, true);
        if (front) this.report('spray', front.car.driverId, z, false, -front.gap, '', null);
      }
      this.dodge = found.to;
    }
    this.gentle = found.blocked;
  }

  /** Za Safety Carem: kiedy dogrzać opony, kiedy zrobić przerwę, a kiedy od razu wrócić na swój tor jazdy. */
  private keepColumn(me: Seen, all: readonly Neighbour[]): void {
    const { column: c, now } = this;
    this.sway = swayAt(c, now);
    const turn = (next: Column, why: ColumnReason | ''): void => {
      this.column = next;
      if (next.phase !== c.phase || next.count !== c.count)
        NOTEBOOK.column?.({ time: now, driverId: me.driverId, phase: next.phase, why });
    };
    const heat = this.orders.situation?.heat ?? 99;
    let plan = series(me.driverId, c.count, heat, this.traits);
    // na krótszej prostej robi mniej skrętów, a gdy nie zmieści się żaden, jedzie prosto
    const room = (this.straightFor(me) - COLUMN.beforeZone) / COLUMN.faster;
    if (c.phase !== 'sway')
      while (plan.swings > 1 && seriesTime(plan) > room) plan = { ...plan, swings: plan.swings - 1 };
    // wraca spokojnie, ale tym szybciej, im bliżej toru jazdy już jest
    const rest = (why: ColumnReason): void => {
      if (c.phase === 'rest') return;
      const next = { ...c, left: 0, count: c.count + 1, from: this.sway, to: 0, since: now };
      const time = Math.max(COLUMN.backLeast, COLUMN.back * Math.min(1, Math.abs(this.sway)));
      if (Math.abs(this.sway) < 0.05) turn({ ...next, phase: 'rest', from: 0, until: now }, why);
      else turn({ ...next, phase: 'back', until: now + time }, why);
    };
    if (c.phase === 'back') {
      if (now >= c.until) turn({ ...c, phase: 'rest', from: 0, to: 0, since: now, until: now }, 'przerwa');
      return;
    }
    if (!this.orders.neutral?.column || !this.able('column')) {
      // pierwsza przerwa liczy się od dogonienia kolejki
      if (this.orders.neutral && c.phase === 'rest') this.column = { ...c, since: now, until: now };
      return rest('koniec kolejki');
    }
    // skręca od toru jazdy ku środkowi drogi i z powrotem, a gdy jedzie środkiem, w stronę, którą sam wybrał
    const line = sample(this.track, this.track.lanes[0].lat, me.distance);
    const side = Math.abs(line) > COLUMN.middle ? (line > 0 ? -1 : 1) : plan.side;
    const wide = plan.reach * 2 * side;
    const stop = this.columnStop(me, all, c.phase === 'sway' ? 0 : wide, plan, c);
    switch (c.phase) {
      case 'rest':
        if (heat > COLUMN.wantBelow || now < c.until + plan.wait) return;
        // odstęp może odbudować także w zakręcie, zanim zacznie się prosta
        if (plan.gap > 0 && (!stop || stop === 'zakręt') && this.straightSoon(me, seriesTime({ ...plan, swings: 2 })))
          return turn({ ...c, phase: 'gap', since: now, until: now + plan.gap }, '');
        if (stop) {
          this.column = { ...c, since: now };
          return;
        }
        if (now < c.since + plan.delay) return;
        return turn(this.nextSwing({ ...c, left: plan.swings + 1 }, wide, plan.swing), '');
      case 'gap':
        if (!stop && now >= c.until) return turn(this.nextSwing({ ...c, left: plan.swings + 1 }, wide, plan.swing), '');
        if (stop && stop !== 'zakręt' && stop !== 'mało miejsca') return rest(stop);
        return stop && now > c.until + COLUMN.patience ? rest(stop) : undefined;
      case 'sway':
        if (stop) return rest(stop);
        if (now < c.until) return;
        if (c.left <= 1) return rest('przerwa');
        return turn(this.nextSwing(c, c.to === 0 ? wide : 0, plan.swing), '');
    }
  }

  /** Ile sekund obecnej jazdy droga przed autem jest prosta. Sprawdza zawsze te same miejsca toru, co 10 m. */
  private straightFor({ distance, speed }: Seen): number {
    const from = Math.floor(distance / 10) * 10;
    const most = speed * COLUMN.looks;
    let s = 0;
    while (s < most && this.straightAt(from + s)) s += 10;
    return s / Math.max(1, speed);
  }

  private straightAt(distance: number): boolean {
    const { track } = this;
    return Math.abs(sample(track, track.lanes[0].curvature, distance)) < COLUMN.bend;
  }

  /** Czy niedługo zacznie się prosta, na której zmieści się seria trwająca tyle sekund: tylko wtedy warto robić miejsce. */
  private straightSoon({ distance, speed }: Seen, time: number): boolean {
    const need = (time * COLUMN.faster + COLUMN.beforeZone) * speed;
    const most = (COLUMN.gapTime + COLUMN.patience / 2) * speed + need;
    let run = 0;
    for (let s = 0; s < most && run < need; s += 10) run = this.straightAt(distance + s) ? run + 10 : 0;
    return run >= need;
  }

  private nextSwing(c: Column, to: number, swing: number): Column {
    return { ...c, phase: 'sway', left: c.left - 1, from: this.sway, to, since: this.now, until: this.now + swing };
  }

  /** Co nie pozwala teraz skręcać. wide: jak daleko od toru jazdy i w którą stronę sięgnie seria, która dopiero ma się zacząć, albo 0. */
  private columnStop(me: Seen, all: readonly Neighbour[], wide: number, plan: Series, c: Column): ColumnReason | null {
    const { track, orders } = this;
    const starts = c.phase !== 'sway';
    const v = me.speed;
    if (this.wetNow > BATTLE.columnWet) return 'ulewa';
    if (orders.pit !== 0 || me.finished) return 'aleja';
    if (orders.giveTo !== null || (this.mode !== 'free' && this.mode !== 'tow')) return 'przeszkoda';
    if (v < COLUMN.slowest || this.lane !== 0 || this.escaping || this.dangers.length > 0) return 'mało miejsca';
    // cała droga aż do powrotu na tor jazdy: prosta, bez wjazdu i wyjazdu z alei
    const time = starts ? seriesTime(plan) : c.until - this.now + COLUMN.back;
    const edge = halfAt(track, me.distance) - EDGE_ROOM;
    const { lat } = track.lanes[0];
    // przed serią liczy, że auto jeszcze się rozpędzi
    if (this.straightFor(me) < time * (starts ? COLUMN.faster : 1) + COLUMN.beforeZone) return 'zakręt';
    for (let t = 0; t <= time; t += 0.4) {
      const at = me.distance + v * t;
      if (Math.abs(sample(track, lat, at) + wide) > edge) return 'mało miejsca';
    }
    const lane = pitLane(track);
    if (lane)
      for (const mouth of [lane.entry, lane.exit]) {
        const gap = around(me.distance, mouth, track.length);
        if (gap > -COLUMN.pitMouth && gap < COLUMN.pitMouth + v * time) return 'aleja';
      }
    const [far, more] = starts ? [COLUMN.startGap, COLUMN.startTime] : [COLUMN.keepGap, COLUMN.keepTime];
    let front: Neighbour | null = null;
    for (const o of all) {
      if (o.beside) return 'auto obok';
      if (o.ahead && o.gap < COLUMN.wreck && (stopped(o.car) || aside(o.car) !== 0)) return 'przeszkoda';
      if (o.ahead && (!front || o.gap < front.gap)) front = o;
      if (!o.ahead && -o.gap < COLUMN.behind + Math.max(0, o.closing) * 2) return 'mało miejsca';
    }
    if (!front || front.gap > COLUMN.joined) return 'koniec kolejki';
    if (front.car.acceleration < -COLUMN.ease || front.closing > COLUMN.closing) return 'poprzednik hamuje';
    return front.gap < far + v * more ? 'mało miejsca' : null;
  }

  /**
   * Ktoś z przodu nagle hamuje na prostej. Kierowca szuka strony, po której zmieści się obok całej grupy, a rozpoczętego
   * zjazdu trzyma się tak długo, jak długo okno zostaje otwarte. Gdy się zamknie, zostaje za nimi i nie przecina im drogi.
   */
  private watchBrakes(me: Seen, others: readonly Neighbour[], z: ZoneAhead, pace: Pace): void {
    this.easing = 0;
    this.dangers = [];
    if (!this.able('hazard') || me.finished || pace === 'coolDown' || this.orders.pit !== 0) return;
    const ahead = others
      .filter((o) => o.ahead && !o.beside && aside(o.car) === 0 && !o.car.open)
      .sort((a, b) => a.gap - b.gap)
      .map((o) => ({
        ...o,
        crosses: Math.abs(o.side) < HAZARD.inWay || (!this.escaping && this.meets(o)),
        usual: this.usualSpeed(o.car, z),
      }));
    const fast = me.speed > HAZARD.slowest && ahead.length > 0;
    this.dangers = fast ? threats(ahead, me.speed, z.toBrake) : [];
    const { escape } = this;
    if (this.dangers.length === 0) {
      // manewr skończony dopiero wtedy, gdy nikt z tej grupy nie jest już zagrożeniem
      if (escape && this.now - escape.since > 1) this.escape = null;
      return;
    }
    const most = brakeLimit(me.speed) * this.grip;
    const need = Math.max(...this.dangers.map((d) => d.need));
    const { yellow, giveTo, neutral } = this.orders;
    // pod żółtą flagą i podczas neutralizacji wolno tylko uniknąć zderzenia, którego hamulec już nie powstrzyma
    const barred = (yellow || giveTo !== null || neutral !== null) && need < most;
    if (escape?.over || (!escape && (need < HAZARD.escapeFrom * most || barred))) return;
    const edge = halfAt(this.track, me.distance) - EDGE_ROOM;
    const sides: readonly (-1 | 1)[] = escape ? [escape.side] : [z.zone.inside, -z.zone.inside as -1 | 1];
    let best: ReturnType<typeof way> = null;
    for (const side of sides) {
      const found = way(this.track, me, this.dangers, others, side, edge, SIDE, most, need > most * HAZARD.urgent);
      if (found && (!best || found.brake < best.brake)) best = found;
    }
    if (escape) {
      if (best) this.easing = best.brake;
      else this.escape = { ...escape, over: true };
      return;
    }
    if (!best || best.brake > need * HAZARD.worth) return;
    this.escape = { side: best.side, since: this.now, over: false };
    this.easing = best.brake;
    this.lane = best.side;
    const front = ahead[0]!;
    this.chose(best.side, front, 0, 0, 'wolna strona obok hamujących aut');
    this.report('probe', front.car.driverId, z, best.side === z.zone.inside, -front.gap, 'hamują', null);
  }

  /**
   * Auto z przodu jedzie innym śladem, ale przed zakrętem albo w nim nikt już nie zdąży się z nim zrównać. To jeszcze nie
   * jest jazda obok: kto zająłby wtedy swoją połowę jezdni, straciłby dobre wyjście za nic.
   */
  private trails(o: Neighbour, z: ZoneAhead): boolean {
    return this.able('patience') && this.farEnough(o) && z.toBrake < 0 && z.toExit > 0;
  }

  private farEnough({ gap, ahead, closing }: Neighbour): boolean {
    return ahead && gap > CAR.length + BATTLE.trailGap + clamp(closing, 0, 8) * BATTLE.trailTime;
  }

  /** Prędkość, z którą to auto i tak musiałoby tędy jechać przed zakrętem: najniższa z torów, na które może zjeżdżać. */
  private usualSpeed(car: Seen, z: ZoneAhead): number {
    const { lanes, lineCurvature } = this.track;
    // w łuku i tuż przed nim każdy koryguje prędkość, więc krótkie hamowanie niczego jeszcze nie znaczy
    if ([0, 0.4, 0.8].some((t) => sample(this.track, lineCurvature, car.distance + car.speed * t) > CORNER)) return 0;
    const roads = new Set<LaneId>([0, car.lane, z.zone.inside, (2 * z.zone.inside) as LaneId]);
    let least = Infinity;
    for (const id of roads)
      least = Math.min(
        least,
        profileSpeed(this.track, gripProfile(this.track, PACES.save, car.pace, car.grip, lanes[id]), car.distance),
      );
    return least;
  }

  /** Trwa zjazd na wolną stronę. */
  private get escaping(): boolean {
    return this.escape !== null && !this.escape.over;
  }

  private weakened(rival: Neighbour): boolean {
    return this.weak !== null && this.weak.rivalId === rival.car.driverId;
  }

  private setMode(mode: Mode, rivalId: string | null = null): void {
    this.mode = mode;
    this.rivalId = rivalId;
  }

  private defending(time: number): boolean {
    return this.guarding && this.defendUntil !== null && time < this.defendUntil;
  }

  private paceNow(me: Seen, others: readonly Neighbour[], time: number, orders: Orders): Pace {
    if (me.finished) return 'coolDown';
    if (orders.yellow || orders.giveTo !== null || (orders.neutral && orders.neutral.pace !== null)) return 'save';
    // auto dublowane nie broni się tempem: ułatwia przejazd przy pierwszej okazji
    if (this.blueFlag(me, others)) return 'save';
    // obrona zawiesza późne hamowanie
    return this.defending(time) && me.tempo === 'attack' ? 'normal' : me.tempo;
  }

  // ---- zamiar ----

  private updateMode(me: Seen, others: readonly Neighbour[], z: ZoneAhead, pace: Pace, clock: Clock): void {
    if (this.defendUntil !== null) {
      const flagged = this.blueFlag(me, others) !== null;
      const reached = z.index === this.defendZone && (this.guarding ? z.toTurnIn : z.toBrake) <= 0;
      if (reached || clock.time >= this.defendUntil || flagged || me.finished) {
        // prośba, która nie doczekała się miejsca, kończy się wyjaśnieniem
        if (!this.guarding && !me.finished)
          this.report(
            'refused',
            null,
            z,
            false,
            0,
            flagged ? 'musisz przepuścić auto, które dubluje' : 'nie było miejsca przed zakrętem',
            flagged ? 'WALKA-11' : null,
          );
        this.endDefence();
      }
    }
    if (me.finished || this.orders.pit !== 0 || this.orders.letting?.side) {
      // kto zjeżdża do boksu, ten już z nikim nie walczy
      if (this.orders.pit !== 0) this.endDefence();
      this.setMode('free');
      this.late = 0;
      return;
    }
    let rival = others.find((o) => o.car.driverId === this.rivalId);
    const fighting = this.mode === 'attack' || this.mode === 'beside' || this.mode === 'yield';
    if (
      fighting &&
      (!rival ||
        aside(rival.car) !== 0 ||
        rival.gap > BATTLE.attackRange * 1.4 ||
        rival.gap < -0.5 ||
        rival.car.finished)
    ) {
      this.setMode('free');
      rival = undefined;
    }
    // auto, które ma kogoś obok i jest z tyłu tej pary, zawsze jest stroną atakującą
    // auto, które wypadło albo oddaje pozycję, nie jest rywalem, tylko przeszkodą do ominięcia
    const front = nearest(
      // auto, które zeszło z linii na wolnym okrążeniu, nie jest ani rywalem, ani przeszkodą
      others.filter((o) => aside(o.car) === 0 && !o.car.open),
      true,
    );
    const besideFront =
      front?.beside && front.gap > 0.5 && !front.car.finished && !this.trails(front, z) ? front : undefined;
    if (besideFront && !(this.mode === 'yield' || this.mode === 'attack' || this.mode === 'beside')) {
      this.setMode(z.toApex < 0 ? 'beside' : this.gaveUp ? 'yield' : 'attack', besideFront.car.driverId);
      this.declared = false;
      this.lane = sideLane(-besideFront.side, this.lane);
      rival = besideFront;
    }
    const { yellow, giveTo, neutral } = this.orders;
    const stop = yellow || giveTo !== null || neutral !== null;
    if (rival && stop && this.mode === 'attack' && rival.gap > 0.5 && z.toTurnIn > 0)
      this.giveUp(
        rival,
        z,
        false,
        neutral ? 'neutralizacja' : yellow ? 'żółta flaga' : 'najpierw oddajesz pozycję',
        neutral ? 'SC-03' : yellow ? 'FLAG-02' : 'WALKA-09',
      );
    if (rival && this.mode === 'attack') this.continueAttack(me, others, rival, z, pace, clock);
    else if (rival && this.mode === 'yield') {
      // za szczytem nie ma już czego odpuszczać: kierowca jedzie swoim torem i szuka miejsca na wyjściu
      if (z.toApex < 0) this.setMode(rival.beside ? 'beside' : 'free', rival.beside ? rival.car.driverId : null);
      else if (central(this.lane) && !rival.beside) this.setMode('free');
    }
    if (this.mode === 'free' || this.mode === 'tow' || this.mode === 'defend') {
      // rywal, przed którym trwała obrona, jest już z przodu: nie ma czego bronić, liczy się wyjście z zakrętu
      if (this.able('guard') && this.mode === 'defend' && others.some((o) => this.overtaken(o))) this.endDefence();
      if (this.defending(clock.time)) this.setMode('defend', nearest(others, false)?.car.driverId ?? null);
      else {
        const towing = front && front.gap < BATTLE.towEnd && Math.abs(front.side) < BATTLE.clearLateral;
        this.setMode(towing ? 'tow' : 'free', towing ? front.car.driverId : null);
        // kto nie jedzie na czas, sam zrobi miejsce: atak na niego zepsułby tylko okrążenie
        if (front && !front.car.calm && !stop && this.defendUntil === null && clock.step % this.every === 0) {
          this.considerAttack(me, others, front, z, pace);
          // rywal odjechał w bok: środek przestaje się opłacać, więc auto wraca w jego cień
          if (
            this.mode === 'tow' &&
            Math.abs(this.lane) === 5 &&
            !this.laps(me, front.car) &&
            !this.shaded(front, this.lane)
          )
            this.lane = 0;
        }
      }
    }
    if (front && !stop && !this.planned && !this.weighedExit && clock.step % this.every === 0)
      this.planExit(me, others, front, z, pace);
  }

  private overtaken({ car, gap }: Neighbour): boolean {
    return car.driverId === this.rivalId && gap > CAR.length;
  }

  /**
   * Auto tak szybko przecina jezdnię po swoim torze jazdy, że po zmianie zamiaru nie zdążyłoby wytracić tego ruchu przed
   * krawędzią. Dopóki trzyma się swojego toru, wraca razem z nim.
   */
  private sweeping(me: Seen): boolean {
    const across = me.lateralSpeed;
    const room = halfAt(this.track, me.distance) - EDGE_ROOM - me.lateral * sign(across);
    return across * across > 2 * BATTLE.sweepStop * Math.max(room, 0);
  }

  /** Tempo, z którego wynika odstęp: za wyraźnie wolniejszym autem także „Oszczędzaj” podjeżdża na zwykłą odległość. */
  private near(pace: Pace, car: Seen): Pace {
    const { yellow, giveTo, neutral } = this.orders;
    const calm = !yellow && giveTo === null && neutral === null;
    return pace === 'save' && calm && this.slower(car) ? 'normal' : pace;
  }

  /** Czy auto przed kierowcą jest wyraźnie wolniejsze także od jego spokojnego tempa. */
  private slower(car: Seen): boolean {
    return !car.official && this.pace * this.grip > car.pace * car.grip * BATTLE.slowerBy;
  }

  /** Czy to auto wlecze się, bo ma pękniętą oponę albo ciężką szkodę: mija się je tam, gdzie się da, bez planowania zakrętu. */
  private crawls({ car, ahead, gap }: Neighbour, reach: number = BATTLE.planRange): boolean {
    if (!ahead || gap > reach) return false;
    const usual = profileSpeed(this.track, gripProfile(this.track, PACES.save, car.pace, car.grip), car.distance);
    return car.speed < usual * BATTLE.crawls;
  }

  /**
   * Kierowca wybrał już tor na cały ten zakręt. Trzyma się go do wyjścia, bo atak, odpuszczenie i powrót w jednym zakręcie
   * kosztują więcej niż każdy z tych torów z osobna. Rozstrzyga na nowo, gdy obok pojawi się ktoś inny albo sam się broni.
   */
  private resolved(others: readonly Neighbour[], z: ZoneAhead): boolean {
    const { tried } = this;
    if (!this.able('patience') || !tried || tried.zone !== z.index || z.toExit <= 0) return false;
    if (this.defendUntil !== null || this.now - tried.at > BATTLE.settledMost) return false;
    const { yellow, giveTo, neutral } = this.orders;
    if (yellow || giveTo !== null || neutral !== null) return false;
    return !others.some((o) => (o.beside && o.car.driverId !== tried.rivalId) || this.crawls(o));
  }

  private considerAttack(me: Seen, others: readonly Neighbour[], front: Neighbour, z: ZoneAhead, pace: Pace): void {
    if (this.sweeping(me) || !this.able('attack')) return;
    // auta z przodu nagle hamują: to nie jest okazja, dopóki nie ma wolnej strony
    const enough = brakeLimit(me.speed) * this.grip * HAZARD.escapeFrom;
    if (this.escaping || this.dangers.some((d) => d.need > enough)) return;
    if (this.gaveUp || z.toBrake < me.speed * 0.4 || front.gap > BATTLE.attackRange || front.car.finished) return;
    if (pace === 'coolDown' || me.speed < 30) return;
    if (this.blueFlag(me, others)) return;
    // dwa auta obok siebie: trzecie ustawia się za luką między nimi i czeka na wyjście z zakrętu
    const partner = this.paired(others, front);
    if (partner) {
      if (this.able('pack') && this.aroundBoth(me, others, front, partner, z, pace)) return;
      return this.probe(me, others, front, z, true, 'za luką');
    }
    const blocker = this.blocker(others, front);
    // rywal, który w tej strefie zwykle się broni, pewnie zaraz zamknie wewnętrzną; im bliżej hamowania, tym mniej ma na to czasu
    const open = central(front.car.lane) && known(habitOf(this.habits, front.car.driverId, z.index)) >= 1;
    const time = clamp(z.toBrake / me.speed - BATTLE.memoryLate, 0, 1);
    const guards = open ? this.guardOdds(front.car.driverId, z.index, BATTLE.guardLikely) - BATTLE.guardLikely : 0;
    const closes = guards > 0 ? guards * time * BATTLE.memoryMetres : 0;
    let best: { side: -1 | 1; margin: number } | null = null;
    for (const side of [z.zone.inside, -z.zone.inside as -1 | 1]) {
      if (Math.abs(front.side) >= 1.9 && side === sign(front.side)) continue;
      if (!this.hasRoom(front, side, z) || this.occupied(others, front, side)) continue;
      // po tej stronie wlecze się dalej uszkodzone auto, więc atak skończyłby się hamowaniem za nim
      if (others.some((o) => o !== front && o.lateral * side > 1 && this.crawls(o, BATTLE.crawlsFrom))) continue;
      // to samo miejsce, w którym ten rywal już się obronił, musi teraz wyglądać lepiej niż ostatnio
      const margin =
        this.predict(me, front, side, z, pace, blocker) -
        leadNeeded(side === z.zone.inside) -
        this.weary(front, side === z.zone.inside) -
        (side === z.zone.inside ? closes : 0) -
        this.wetness(me, side, z);
      if (!best || margin > best.margin + 0.5) best = { side, margin };
    }
    const lapping = this.laps(me, front.car);
    const weak = !lapping && this.weakened(front);
    const courage = lapping
      ? -4
      : Math.min(
          -this.risk(pace, -BATTLE.courage[pace]),
          me.drs ? BATTLE.drsCourage : 99,
          // „Oszczędzaj” nie szuka walki, ale za wyraźnie wolniejszym autem traciłoby więcej, niż oszczędza
          pace === 'save' && this.slower(front.car) ? BATTLE.slowerCourage : 99,
        ) -
        (weak ? BATTLE.weakCourage[pace] : 0) +
        this.caution(me, others, z, pace) -
        (pace === 'save' ? 0 : this.traits.aggression * BATTLE.boldness) +
        this.mist * BATTLE.mistCaution;
    if (this.feint && this.playFeint(me, others, front, z, best !== null && best.margin >= courage)) return;
    if (!best) return;
    if (best.margin < courage) {
      if (this.evade(me, others, front, z, blocker)) return;
      if (!lapping && this.startFeint(me, others, front, z, pace)) return;
      if (best.margin > courage - BATTLE.probeShort) this.probe(me, others, front, z, lapping, '', guards);
      return;
    }
    // z cienia wychodzi się jak najpóźniej: dopiero gdy rywal już przeszkadza albo zbliża się hamowanie
    // im większa przewaga prędkości, tym wcześniej trzeba wyjść, żeby jej nie stracić za rywalem
    const closest =
      BATTLE.minDistance + 2 + me.speed * BATTLE.straightHeadway[pace] + clamp(front.closing, 0, 10) * BATTLE.pullOut;
    // z otwartym skrzydłem przewaga prędkości przepada za plecami rywala, więc kierowca wychodzi od razu
    if (!me.drs && !weak && front.gap > closest && z.toBrake > me.speed * BATTLE.lastCall) {
      this.probe(me, others, front, z, lapping, '', guards);
      return;
    }
    if (this.able('plan') && !lapping && !weak && this.waits(me, others, front, z, pace, best)) return;
    this.waited = NOT_WAITED;
    this.setMode('attack', front.car.driverId);
    this.declared = true;
    this.lane = best.side;
    const inside = best.side === z.zone.inside;
    // rywal zwolni za autem przed sobą i to ono daje tę okazję
    const stuck =
      blocker !== null &&
      best.margin - this.predict(me, front, best.side, z, pace) + leadNeeded(inside) > BATTLE.stuckGain;
    this.report(
      'attack',
      front.car.driverId,
      z,
      inside,
      -front.gap,
      (inside ? 'po wewnętrznej' : 'po zewnętrznej') + (stuck ? `|${blocker.car.driverId}` : ''),
      null,
    );
  }

  /**
   * Atak jeszcze się nie opłaca albo jest na niego za wcześnie: kierowca wychyla się na środek toru, skąd ma blisko
   * na obie strony. Robi to tylko wtedy, gdy nie traci przez to cienia za rywalem.
   */
  private probe(
    me: Seen,
    others: readonly Neighbour[],
    front: Neighbour,
    z: ZoneAhead,
    lapping: boolean,
    reason = '',
    /** O ile częściej niż zwykle ten rywal zamyka tu wewnętrzną. */
    guards = 0,
  ): void {
    // przy rywalu, który i tak zjedzie do środka, zostaje na zewnątrz: stamtąd ma szerokie wejście i kontrę
    if (guards > BATTLE.memorySure) return;
    const middle = (5 * z.zone.inside) as LaneId;
    if (this.probed || this.lane !== 0 || z.toBrake < me.speed * BATTLE.probeUntil || front.gap > BATTLE.probeRange)
      return;
    if (!lapping && !this.shaded(front, middle)) return;
    if (!this.clearTo(me, others, middle)) return;
    this.probed = true;
    this.lane = middle;
    this.report('probe', front.car.driverId, z, false, -front.gap, reason, null);
  }

  /** O ile metrów pogorszy się hamowanie na tej stronie jezdni, gdy stoi na niej woda. */
  private wetness(me: Seen, side: -1 | 1, z: ZoneAhead): number {
    if (!canBeWet(this.track) || !this.able('rain')) return 0;
    const [from, to] = [me.distance + z.toBrake, me.distance + z.toTurnIn];
    const lost = (lane: LaneId): number => waterOn(this.track, this.track.lanes[lane], from, to, 0, me.speed);
    // przy zmiennej pogodzie liczy się, o ile bardziej mokro jest tam niż na zwykłej linii
    const more = this.track.water ? Math.max(0, lost(side) - lost(0)) : lost(side);
    return more * (to - from) * BATTLE.wetBraking;
  }

  /** O ile pewniejsza musi być okazja w tej sytuacji wyścigowej. */
  private caution(me: Seen, others: readonly Neighbour[], z: ZoneAhead, pace: Pace): number {
    const { situation } = this.orders;
    if (!situation || pace === 'coolDown' || !this.able('situation')) return 0;
    const behind = nearest(others, false);
    const chased = behind !== undefined && -behind.gap < CAR.length + me.speed * BATTLE.chasedGap;
    return caution(situation, pace, z.toExit, this.track.length, chased);
  }

  /** Położenie auta w bok, licząc od linii wyścigowej w stronę wewnętrznej. */
  private towardsInside({ car }: Neighbour, z: ZoneAhead): number {
    return (car.lateral - sample(this.track, this.track.lineLat, car.distance)) * z.zone.inside;
  }

  /** Zwód: na prawdziwy atak jest za mało, ale rywal, który odpowie obroną, pogorszy sobie wejście i wyjście. */
  private startFeint(me: Seen, others: readonly Neighbour[], front: Neighbour, z: ZoneAhead, pace: Pace): boolean {
    if (!this.able('feint') || pace !== 'attack' || this.feint || this.probed || this.lane !== 0) return false;
    const { inside } = z.zone;
    const slowest = profileSpeed(this.track, this.profile(pace, 0), me.distance + z.toApex);
    if (!feintTime(z, me.speed, slowest, front.gap, front.closing) || !central(front.car.lane)) return false;
    // droga powrotu musi być wolna: nikogo obok, nikogo tuż z tyłu i nikogo przed rywalem
    if (others.some((o) => o !== front && o.gap > -BATTLE.feintBehind && o.gap < front.gap + BATTLE.feintBehind))
      return false;
    const lane = (9 * inside) as LaneId;
    if (!this.hasRoom(front, inside, z) || !this.clearTo(me, others, lane)) return false;
    const from = this.towardsInside(front, z);
    this.feint = { rivalId: front.car.driverId, zone: z.index, from, since: this.now, over: false };
    this.probed = true;
    this.lane = lane;
    this.chose(lane, front, 0, 0, 'zwód po wewnętrznej');
    this.report('feint', front.car.driverId, z, true, -front.gap, '', null);
    return true;
  }

  /**
   * Dalszy ciąg zwodu. Prawdziwy atak zostaje możliwy, dopóki rywal nie zamknie drogi; gdy zamknie albo gdy zbliża się
   * hamowanie, kierowca raz wraca na swoją linię, o ile ma na niej miejsce. Zwraca, czy ten krok należy do zwodu.
   */
  private playFeint(me: Seen, others: readonly Neighbour[], front: Neighbour, z: ZoneAhead, works: boolean): boolean {
    const f = this.feint!;
    if (f.over) return false;
    const fooled = f.rivalId === front.car.driverId && answered(f, this.towardsInside(front, z));
    const late = z.toBrake < me.speed * BATTLE.feintBack;
    if (!fooled && works && late) {
      this.feint = { ...f, over: true };
      return false;
    }
    if (!fooled && !late && f.rivalId === front.car.driverId) return true;
    if (!this.clearTo(me, others, 0)) return true;
    this.feint = { ...f, over: true };
    this.lane = 0;
    this.chose(0, front, 0, 9, fooled ? 'rywal zjechał bronić, zostaje szerokie wejście' : 'rywal nie zareagował');
    if (fooled) this.report('feint', front.car.driverId, z, false, -front.gap, 'rywal zjechał', null);
    return true;
  }

  /** Auto, które tuż z przodu jedzie obok najbliższego rywala. */
  private paired(others: readonly Neighbour[], front: Neighbour): Neighbour | undefined {
    return others.find(
      (o) =>
        o !== front &&
        o.ahead &&
        Math.abs(o.gap - front.gap) < CAR.length + 1.5 &&
        Math.abs(o.side - front.side) > 1.9 &&
        aside(o.car) === 0,
    );
  }

  /**
   * Dwa auta walczą obok siebie. W zakręcie nie ma miejsca dla trzeciego, więc kierowca objeżdża oba tylko wtedy, gdy
   * z jednej strony jest wolna jezdnia i jeszcze przed skrętem będzie cały przed nimi.
   */
  private aroundBoth(
    me: Seen,
    others: readonly Neighbour[],
    front: Neighbour,
    partner: Neighbour,
    z: ZoneAhead,
    pace: Pace,
  ): boolean {
    if (pace === 'save' || z.toBrake < me.speed * BATTLE.packUntil) return false;
    for (const side of [z.zone.inside, -z.zone.inside as -1 | 1]) {
      const outer = (front.lateral - partner.lateral) * side > 0 ? front : partner;
      if (!this.hasRoom(outer, side, z) || this.occupied(others, outer, side)) continue;
      if (!this.clearsBoth(me, front, partner, side, z, pace)) continue;
      this.setMode('attack', outer.car.driverId);
      this.declared = true;
      this.lane = side;
      this.report('attack', outer.car.driverId, z, side === z.zone.inside, -outer.gap, 'obok dwóch aut', null);
      return true;
    }
    return false;
  }

  /** Czy jadąc po tej stronie, auto minie oba walczące auta, zanim zacznie się skręt. */
  private clearsBoth(me: Seen, front: Neighbour, partner: Neighbour, side: -1 | 1, z: ZoneAhead, pace: Pace): boolean {
    const legs = once(side, z.toExit);
    const kept = ({ car }: Neighbour): Actor['legs'] => once(car.lane, z.toExit);
    const actors = [{ ...this.own(me, pace), legs }, ...[front, partner].map((o) => ({ ...body(o), legs: kept(o) }))];
    const { marks, tight } = rollout(this.track, me.distance, actors, [z.toTurnIn], z.toTurnIn);
    return tight > BATTLE.sideGap / 2 && marks[0]!.leads.every((lead) => lead > CAR.length + BATTLE.packClear);
  }

  /**
   * Atak jest możliwy, ale może się nie utrzymać: rywal odpowie na wyjściu i na następnej prostej będzie z powrotem
   * z przodu. Kierowca odkłada go tylko wtedy, gdy przygotowanie następnego zakrętu wyraźnie częściej się udaje,
   * i najwyżej kilka razy z rzędu.
   */
  private waits(
    me: Seen,
    others: readonly Neighbour[],
    front: Neighbour,
    z: ZoneAhead,
    pace: Pace,
    { side, margin }: { side: -1 | 1; margin: number },
  ): boolean {
    const { driverId } = front.car;
    const times = this.waited.rivalId === driverId ? this.waited.times : 0;
    if (margin > BATTLE.sureMargin || times >= BATTLE.waitMost + Math.round(this.traits.racecraft) || me.drs)
      return false;
    const { inside } = z.zone;
    const next = zoneAfter(this.track, z);
    const situation = (this.able('situation') && this.orders.situation) || null;
    const worth = laterWorth(situation, next.toExit);
    if (worth === 0) return false;
    const release = z.toApex + BATTLE.releaseRun;
    const run = z.toExit + BATTLE.exitRun;
    // rywal zostaje po swojej stronie albo odpowiada kontrą na wyjściu
    const { lane } = front.car;
    const tight = lane === -2 * side ? [{ until: z.toTurnIn, lane }] : [];
    const answers: Behaviour[] = [
      { share: 0.5, legs: [...tight, ...once(-side as LaneId, release)] },
      { share: 0.5, legs: [...tight, ...once(side === inside ? ((-7 * inside) as LaneId) : inside, run)] },
    ];
    const now = this.weighed(me, others, front, z, pace, once(side, z.toExit), answers, next.toBrake, 0, true);
    // rywal, który broni się tutaj, w następnym zakręcie najpewniej też stanie po wewnętrznej, a wtedy zostaje zewnętrzna
    const guards = Math.max(
      this.guardOdds(driverId, next.index, BATTLE.guardLikely),
      sideOf(lane) === inside ? BATTLE.guardAgain : 0,
    );
    const kept = central(lane) ? 0 : inCorner(lane);
    const turn = next.toBrake - 2 * me.speed;
    const later = [0, -7 * inside, -10 * inside].map((route) => {
      const reach = (there: 1 | -1, his: Behaviour['legs']): Forecast => {
        const legs = [
          { until: run, lane: route as LaneId },
          { until: turn, lane: 0 as LaneId },
          { until: Infinity, lane: (there * next.zone.inside) as LaneId },
        ];
        const needed = leadNeeded(there === 1);
        return this.weighed(
          me,
          others,
          front,
          z,
          pace,
          legs,
          [{ share: 1, legs: his }],
          next.toTurnIn,
          needed,
          false,
          z.toExit,
        );
      };
      const free = reach(1, once(kept, release));
      const shut = reach(-1, [
        { until: release, lane: kept },
        { until: turn, lane: 0 },
        { until: Infinity, lane: next.zone.inside },
      ]);
      const mix = (a: number, b: number): number => a * (1 - guards) + b * guards;
      return {
        lane: route as LaneId,
        name: `przygotowanie: ${routeName(route as LaneId, inside)}`,
        lead: mix(free.lead, shut.lead),
        time: mix(free.time, shut.time),
        chance: mix(free.chance, shut.chance),
        worst: Math.min(free.worst, shut.worst),
      };
    });
    let best = later[0]!;
    for (const l of later) if (l.chance > best.chance) best = l;
    const waits =
      best.chance * worth * (1 + this.traits.racecraft / 10 - this.traits.aggression / 5) >
      BATTLE.attackLuck + (1 - BATTLE.attackLuck) * now.chance;
    const attack = {
      lane: side as LaneId,
      name: `atak ${side === inside ? 'po wewnętrznej' : 'po zewnętrznej'}`,
      ...now,
    };
    this.note(
      me,
      front,
      z,
      [attack, ...later],
      waits ? best : attack,
      waits ? 'ten atak wróciłby do rywala na wyjściu' : 'atak teraz jest nie gorszy niż czekanie',
    );
    if (!waits) return false;
    this.gaveUp = true;
    this.waited = { rivalId: driverId, times: times + 1 };
    this.report('plan', driverId, z, false, -front.gap, 'atak w następnym zakręcie', null);
    return true;
  }

  /**
   * Dojazd do wolniejszej grupy: zanim zacznie się hamowanie, kierowca przesuwa się na wolną, wewnętrzną stronę, żeby
   * nie hamować razem z kolejką. Decyzja o ataku zapada później, już z miejsca obok.
   */
  private evade(
    me: Seen,
    others: readonly Neighbour[],
    front: Neighbour,
    z: ZoneAhead,
    blocker: Neighbour | null,
  ): boolean {
    const { inside } = z.zone;
    if (this.probed || !central(this.lane) || z.toBrake < me.speed * BATTLE.earlyUntil) return false;
    if (front.closing < (blocker ? BATTLE.earlyQueue : BATTLE.earlyClosing)) return false;
    const early = (9 * inside) as LaneId;
    if (!this.hasRoom(front, inside, z) || this.occupied(others, front, inside)) return false;
    // przed zakrętem albo w nim powoli jedzie ktoś zepchnięty na bok, na przykład z pękniętą oponą: kolejka omija go razem
    if (cripple(others, z)) return false;
    if (!this.clearTo(me, others, early)) return false;
    this.probed = true;
    this.lane = early;
    this.chose(early, front, 0, null, 'wolna strona przed hamowaniem');
    this.report('probe', front.car.driverId, z, true, -front.gap, 'wolna strona', null);
    return true;
  }

  /** Ile metrów więcej kierowca wymaga po nieudanych atakach na tego rywala z tej samej strony. */
  private weary(rival: Neighbour, inside: boolean): number {
    const { foiled } = this;
    if (foiled.rivalId !== rival.car.driverId) return 0;
    return Math.min(inside ? foiled.inside : foiled.outside, BATTLE.wearyMost) * BATTLE.weary;
  }

  private chose(lane: LaneId, rival: Neighbour, gain: number, other: LaneId | null, why: string): void {
    this.choice = { time: this.now, lane, rivalId: rival.car.driverId, gap: rival.gap, gain, other, why };
  }

  /** Czy na danym torze jazdy auto przez najbliższą chwilę zostanie w cieniu rywala. */
  private shaded({ car }: Neighbour, lane: LaneId): boolean {
    const { lanes } = this.track;
    const offset = car.lateral - sample(this.track, lanes[car.lane].lat, car.distance);
    return [0, 0.6, 1.2].every((t) => {
      const at = car.distance + car.speed * t;
      const his = sample(this.track, lanes[car.lane].lat, at) + offset * Math.max(0, 1 - t);
      return Math.abs(sample(this.track, lanes[lane].lat, at) - his) <= BATTLE.probeShade;
    });
  }

  /** Auto jadące tuż przed rywalem, za którym rywal będzie musiał zwolnić. */
  private blocker(others: readonly Neighbour[], rival: Neighbour): Neighbour | null {
    let best: Neighbour | null = null;
    for (const o of others) {
      const between = o.gap - rival.gap;
      if (o === rival || between < CAR.length || between > BATTLE.blockerRange || aside(o.car) !== 0) continue;
      if (!best || o.gap < best.gap) best = o;
    }
    return best;
  }

  /**
   * Rywal zamknął stronę, po której miał iść atak. Zanim zacznie się hamowanie, kierowca może raz przejść za jego
   * plecami na drugą stronę, o ile jest tam miejsce i ma to sens. Zwraca, czy zmienił stronę.
   */
  private changeSide(me: Seen, others: readonly Neighbour[], rival: Neighbour, z: ZoneAhead, pace: Pace): boolean {
    const side = sign(this.lane);
    const closed = rival.car.lane === 2 * side || !this.hasRoom(rival, side, z);
    if (!closed || this.switched || rival.beside || rival.gap < CAR.length + BATTLE.crossGap) return false;
    if (z.toBrake < me.speed * BATTLE.lastSwitch) return false;
    const other = -side as -1 | 1;
    if (!this.hasRoom(rival, other, z) || this.occupied(others, rival, other)) return false;
    const lead = this.predict(me, rival, other, z, pace, this.blocker(others, rival));
    const inside = other === z.zone.inside;
    if (lead < leadNeeded(inside) - this.risk(pace, pace === 'coolDown' ? 0 : -BATTLE.courage[pace])) return false;
    this.switched = true;
    this.lane = other;
    this.report(
      'switch',
      rival.car.driverId,
      z,
      inside,
      -rival.gap,
      inside ? 'po wewnętrznej' : 'po zewnętrznej',
      null,
    );
    return true;
  }

  /**
   * Ataku na wejściu nie ma, więc liczy się to, gdzie auto będzie przed następnym hamowaniem. Kierowca przejeżdża w głowie
   * ten zakręt linią wyścigową, z późnym szczytem, z prostym wyjściem, po zewnętrznej i w szykanie z drugim łukiem, za
   * każdym razem przeciw kilku zachowaniom rywala. Do prognozy dolicza to, co na tych torach za tym samym rywalem już mu
   * wyszło, więc nie powtarza w kółko sposobu, który się nie sprawdza.
   */
  private planExit(me: Seen, others: readonly Neighbour[], front: Neighbour, z: ZoneAhead, pace: Pace): void {
    const calm =
      this.mode === 'free' ||
      this.mode === 'tow' ||
      (this.mode === 'yield' && (!front.beside || this.trails(front, z)));
    if (!this.able('plan') || !calm || (pace !== 'normal' && pace !== 'attack')) return;
    if (this.defendUntil !== null || front.car.finished || this.laps(me, front.car) || this.escaping) return;
    const patient = this.able('patience');
    if (z.toBrake > me.speed * BATTLE.planFrom) return;
    if (z.toTurnIn < me.speed * (patient ? BATTLE.planLast : BATTLE.planLastPlain)) return;
    if (front.gap > BATTLE.planRange || this.blueFlag(me, others)) return;
    // rywal właśnie dał się nabrać na zwód: najpierw atak po stronie, którą zwolnił
    if (patient && this.feint?.zone === z.index && this.mode !== 'yield') return;
    // ktoś z przodu nagle hamuje: dopóki to trwa, prognoza całego zakrętu nic nie znaczy
    const early = z.toBrake - front.gap > front.car.speed * HAZARD.beforeZone;
    if (patient && early && braking(front.car.speed, front.car.acceleration)) return;
    if (patient && this.crawls(front)) return;
    this.weighedExit = true;
    const { inside } = z.zone;
    const { car } = front;
    if (!patient && this.lane !== 0) return;
    const learns = patient && this.able('memory');
    const kinds = [7, 10, ...(learns ? [1, ...(turnsBack(this.track, z.zone) ? [4] : [])] : [])];
    const routes: LaneId[] = [0];
    for (const kind of kinds) {
      const lane = (-kind * inside) as LaneId;
      if (this.crossesTo(me, others, front, lane)) routes.push(lane);
    }
    if (routes.length === 1) return;
    const behaviours = this.behaviours(front, z, false);
    const next = zoneAfter(this.track, z);
    const habit = learns ? habitOf(this.habits, car.driverId, z.index) : undefined;
    const shut = sideOf(car.lane) === inside || car.lane === 5 * inside;
    // na prostej za zakrętem atak pójdzie tą stroną, której ten rywal zwykle nie zamyka
    const closes = this.guardOdds(car.driverId, next.index, BATTLE.guardLikely) > 0.5;
    const pass = (closes ? -next.zone.inside : next.zone.inside) as LaneId;
    const found = routes.map((lane) => {
      const run = (legs: Actor['legs']): Forecast =>
        this.weighed(me, others, front, z, pace, legs, behaviours, next.toBrake);
      const follows = run(once(lane, z.toExit + BATTLE.exitRun));
      if (!patient) return { lane, ...follows, expected: follows.time };
      const attacks = run([
        { until: z.toExit + BATTLE.planPass, lane },
        { until: Infinity, lane: pass },
      ]);
      const best = attacks.time > follows.time ? attacks : follows;
      return { lane, ...best, expected: best.time, time: best.time + lessonOf(habit, lane, shut) };
    });
    const plain = found[0]!;
    const least = (patient ? BATTLE.planGain : BATTLE.planGainPlain)[pace] * (1 - this.traits.racecraft / 3);
    // cierpliwy chętniej szykuje wyjście, agresywny odchodzi od linii tylko dla wyraźnej korzyści
    const sure = patient ? least + (this.traits.aggression - this.traits.racecraft / 2) * BATTLE.planNerve : least;
    let best = plain;
    for (const f of found) if (f.time > best.time + (best === plain ? sure : 0)) best = f;
    // plan wyjścia nie może uprzedzić ataku, który jest jeszcze przed nim i daje więcej
    if (patient && best !== plain && !shut && !this.gaveUp && front.gap < BATTLE.attackRange) {
      const release = z.toExit + BATTLE.exitRun;
      const [legs, chances] = [once(inside, release), this.behaviours(front, z, true)];
      if (this.weighed(me, others, front, z, pace, legs, chances, next.toBrake).time > best.time) best = plain;
    }
    this.note(me, front, z, found, best, best === plain ? 'inny tor nic nie daje' : 'szybciej na prostej');
    if (learns)
      this.tried = {
        ...{ rivalId: car.driverId, zone: z.index, route: best.lane, shut },
        ...{ expected: best.expected, at: this.now },
      };
    if (best === plain || best.lead < -BATTLE.planReach) {
      // po odpuszczonym ataku wraca na linię wyścigową, zamiast tracić wyjście na swojej połowie jezdni
      if (patient && this.lane !== 0 && this.crossesTo(me, others, front, 0)) this.lane = 0;
      return;
    }
    this.planned = true;
    this.lane = best.lane;
    const gain = best.time - plain.time;
    this.chose(best.lane, front, gain, 0, `przed następnym hamowaniem o ${gain.toFixed(2)} s bliżej`);
    // szerokie wejście w szykanę, po którym drugi łuk ma się po wewnętrznej, to ta sama kontra, tylko obmyślona wcześniej
    this.countered = best.lane === -4 * inside;
    if (this.countered) this.report('cutback', car.driverId, z, false, -front.gap, '', null);
    else this.report('plan', car.driverId, z, false, -front.gap, 'lepsze wyjście', null);
  }

  /** Czy za plecami tego rywala da się jeszcze przejść na podany tor. Reszcie aut nie wolno przy tym zajechać drogi. */
  private crossesTo(me: Seen, others: readonly Neighbour[], front: Neighbour, lane: LaneId): boolean {
    if (this.clearTo(me, others, lane)) return true;
    const rest = others.filter((o) => o !== front);
    return this.farEnough(front) && this.clearTo(me, rest, lane);
  }

  /** Co może zrobić rywal, na którego patrzy kierowca, i jak bardzo jest to prawdopodobne. */
  private behaviours(rival: Neighbour, z: ZoneAhead, attacked: boolean): Behaviour[] {
    const { inside } = z.zone;
    const { car } = rival;
    const release = z.toApex + BATTLE.releaseRun;
    const kept = central(car.lane) ? 0 : inCorner(car.lane);
    const usual = attacked ? BATTLE.guardLikely : BATTLE.guardUnlikely;
    const guards = sideOf(car.lane) === inside ? 0 : this.guardOdds(car.driverId, z.index, usual) * 0.9;
    return [
      { share: 1 - guards - BATTLE.liftLikely, legs: once(kept, release) },
      { share: guards, legs: once(inside, release) },
      { share: BATTLE.liftLikely, legs: once(kept, release), slow: { share: BATTLE.liftPace, time: BATTLE.liftTime } },
    ];
  }

  /** Wynik jednego sposobu jazdy w podanym miejscu, razem z autami, które jadą tuż przed rywalem albo obok niego. */
  private weighed(
    me: Seen,
    others: readonly Neighbour[],
    rival: Neighbour,
    z: ZoneAhead,
    pace: Pace,
    legs: Actor['legs'],
    behaviours: readonly Behaviour[],
    mark: number,
    needed = 0,
    close = false,
    behind?: number,
  ): Forecast {
    const third = this.blocker(others, rival);
    const rest: Actor[] = third ? [{ ...body(third), legs: once(third.car.lane, z.toExit) }] : [];
    return weigh(
      this.track,
      me.distance,
      { ...this.own(me, pace), ...(behind !== undefined && { behind }) },
      legs,
      body(rival),
      behaviours,
      rest,
      mark,
      z.toExit,
      needed,
      close,
    );
  }

  private own(me: Seen, pace: Pace): Body {
    const { speed, lateral, drs } = me;
    return { at: 0, speed, lateral, tempo: PACES[pace], pace: this.pace, grip: this.grip, drs };
  }

  /** Wpis do dziennika decyzji; bez odbiorcy nic nie robi. */
  private note(
    me: Seen,
    rival: Neighbour,
    z: ZoneAhead,
    found: readonly (Forecast & { lane: LaneId; name?: string })[],
    best: Forecast & { lane: LaneId; name?: string },
    why: string,
  ): void {
    if (!NOTEBOOK.write) return;
    const nameOf = (f: { lane: LaneId; name?: string }): string => f.name ?? routeName(f.lane, z.zone.inside);
    NOTEBOOK.write({
      time: this.now,
      driverId: me.driverId,
      corner: z.zone.name,
      tempo: me.tempo,
      rivalId: rival.car.driverId,
      seen: {
        gap: rival.gap,
        closing: rival.closing,
        lane: rival.car.lane,
        braking: braking(rival.car.speed, rival.car.acceleration),
      },
      options: found.map((f): Option => ({
        name: nameOf(f),
        lane: f.lane,
        lead: f.lead,
        chance: f.chance,
        ...(f !== best && {
          out:
            f.lead < best.lead
              ? `przed następnym hamowaniem o ${(best.lead - f.lead).toFixed(1)} m gorzej`
              : 'za mały zysk, żeby zmieniać zamiar',
        }),
      })),
      choice: nameOf(best),
      why,
    });
  }

  /** O ile sekund krócej to auto przejedzie dany odcinek podanym torem niż rywal torem, na którym teraz jedzie. */
  private exitGain(
    me: Seen,
    rival: Neighbour,
    [from, to]: readonly [number, number],
    pace: Pace,
    route: LaneId,
    /** Ile metrów przede mną rywal wraca na linię wyścigową; bez tego trzyma swój tor do końca odcinka. */
    release?: number,
  ): number {
    const { lanes } = this.track;
    const { car } = rival;
    const theirs = withGrip(PACES[car.shown], car.pace, car.grip);
    // broniący się środkiem wychodzi z zakrętu tak samo dobrze jak z linii wyścigowej
    const lane = central(car.lane) ? 0 : inCorner(car.lane);
    const { distance } = me;
    const profile = gripProfile(this.track, PACES[car.shown], car.pace, car.grip, lanes[lane]);
    const line = gripProfile(this.track, PACES[car.shown], car.pace, car.grip, lanes[0]);
    const then = release === undefined ? undefined : { at: release, lane: lanes[0], profile: line };
    const his = timeThrough(this.track, { distance, params: theirs, profile, lane: lanes[lane] }, from, to, then);
    const mine = timeThrough(
      this.track,
      { distance, params: this.params[pace], profile: this.profile(pace, route), lane: lanes[route] },
      from,
      to,
    );
    return his - mine;
  }

  /** Ile metrów kierowca zaryzykuje. Każdy własny błąd studzi tempo „Atakuj”, więc nie powtarza go co okrążenie. */
  private risk(pace: Pace, base: number): number {
    return pace === 'attack' ? Math.max(base - BATTLE.lesson * this.mistakes, BATTLE.calmest) : base;
  }

  private continueAttack(
    me: Seen,
    others: readonly Neighbour[],
    rival: Neighbour,
    z: ZoneAhead,
    pace: Pace,
    clock: Clock,
  ): void {
    if (!rival.beside && !this.declared && rival.gap > BATTLE.minDistance + 5) {
      this.setMode('free');
      return;
    }
    const side = sideOf(this.lane) || (rival.side > 0 ? -1 : 1);
    const inside = side === z.zone.inside;
    if (z.toBrake <= 0 && this.settled === null) {
      this.settled = Math.abs(rival.side) >= 1.9;
      // brakuje kilku metrów: kierowca z tempem „Atakuj” próbuje je zyskać późniejszym hamowaniem
      const missing = leadNeeded(inside) - this.predict(me, rival, side, z, pace, this.blocker(others, rival));
      if (pace === 'attack' && inside && this.settled && missing > 0) {
        // na słabszych oponach ten sam metr spóźnienia kosztuje więcej, więc kierowca ryzykuje mniej
        const nerve = clamp(1 - (1 - this.grip / this.holdNow) * BATTLE.lateWorn, 0, 1);
        const wanted = missing + BATTLE.lateReserve * (1 - this.traits.precision / 2);
        // rywal jedzie obok po zewnętrznej, dokładnie tam, dokąd wyniosłoby auto po za długim opóźnieniu: kierowca bierze
        // tylko tyle, ile jeszcze zmieści się w zakręcie, a gdy to nie wystarczy, nie ryzykuje wcale
        const plan = this.able('plan');
        const most = (plan ? BATTLE.lateSure - this.traits.precision * BATTLE.lateBold : BATTLE.lateMost) * nerve;
        if (!plan || wanted <= most) this.late = Math.min(wanted, most);
        if (this.late > 0) this.lateRival = rival.car.driverId;
      }
      // na szczycie będzie już całe przed rywalem, więc na wyjściu może otworzyć zakręt na całą szerokość
      const { apex } = this.forecast(me, rival, side, z, pace, this.blocker(others, rival));
      if (inside && apex >= CAR.length + BATTLE.clearAtApex) this.dive(rival, z);
      if (!inside) this.goLong(me, others, rival, z, pace);
    }
    const abreast =
      2 + others.filter((o) => o !== rival && o.ahead && o.beside && Math.abs(o.gap - rival.gap) < 6).length;
    if (z.toTurnIn <= 0) {
      if (this.judged && z.toApex < 0) {
        this.setMode('beside', rival.car.driverId);
        return;
      }
      // po zewnętrznej liczy się położenie na szczycie, więc do tego miejsca kierowca jeszcze walczy
      if (!inside && z.toApex > 0 && rival.beside && this.predict(me, rival, side, z, pace) > 0) return;
      this.judge(me, rival, z, pace, inside, abreast);
      return;
    }
    // hamowanie trwa, a auto jest jeszcze za rywalem po niewłaściwej stronie: przechodząc za nim, wjechałoby mu w tył
    if (z.toBrake <= 0 && rival.gap > CAR.length && rival.side * side > 0 && this.able('plan')) {
      this.giveUp(rival, z, inside, 'za mało, by skręcić obok', null);
      return;
    }
    // hamowanie trwa, a przy tej różnicy prędkości nos nie zdąży zrównać się z tyłem rywala przed skrętem: jedzie za nim
    const left = z.toTurnIn / Math.max(me.speed, 1);
    if (z.toBrake <= 0 && rival.gap - Math.max(rival.closing, 0) * left > CAR.length - BATTLE.overlapLeast) {
      this.giveUp(rival, z, inside, 'za mało, by skręcić obok', null);
      return;
    }
    if (clock.step % this.every !== 0 || pace === 'coolDown') return;
    if (this.declared && this.changeSide(me, others, rival, z, pace)) return;
    const toBrake = z.toBrake / Math.max(me.speed, 1);
    if (toBrake > 2.2) return;
    const lead = this.predict(me, rival, side, z, pace, this.blocker(others, rival));
    const lapped = this.laps(rival.car, me);
    const partner = abreast > GAME.abreastInCorner ? this.paired(others, rival) : undefined;
    const crowded =
      abreast > GAME.abreastInCorner &&
      !(this.able('pack') && partner && abreast === 3 && this.clearsBoth(me, rival, partner, side, z, pace));
    if (lead < leadNeeded(inside) - this.risk(pace, BATTLE.patience[pace]) || crowded || lapped) {
      const defended = !inside && [2, 5].includes(rival.car.lane * z.zone.inside);
      const reason = lapped
        ? 'przepuszcza auto z przodu'
        : crowded
          ? 'nie ma miejsca dla trzeciego auta'
          : defended
            ? 'rywal obronił wewnętrzną'
            : rival.beside
              ? 'za mało, by skręcić obok'
              : 'za daleko przed hamowaniem';
      this.giveUp(rival, z, inside, reason, null);
    }
  }

  /**
   * Jazda obok po zewnętrznej: długi, płynny łuk z miejscem dla rywala zostawionym z góry, o ile na szczycie da więcej
   * niż zwykły tor po tej stronie.
   */
  private goLong(me: Seen, others: readonly Neighbour[], rival: Neighbour, z: ZoneAhead, pace: Pace): void {
    const side = -z.zone.inside as -1 | 1;
    if (this.lane !== side) return;
    const long = (8 * side) as LaneId;
    const blocker = this.blocker(others, rival);
    const plain = this.forecast(me, rival, side, z, pace, blocker).apex;
    const wide = this.forecast(me, rival, side, z, pace, blocker, long).apex;
    if (wide < plain + BATTLE.betterMetres) return;
    this.lane = long;
    this.chose(long, rival, 0, side, `na szczycie o ${(wide - plain).toFixed(1)} m mniej`);
  }

  private dive(rival: Neighbour, z: ZoneAhead): void {
    this.lane = (3 * z.zone.inside) as LaneId;
    this.chose(this.lane, rival, 0, z.zone.inside, 'na szczycie będzie już cały z przodu');
    this.report('dive', rival.car.driverId, z, true, -rival.gap, '', null);
  }

  /** Wejście w zakręt: przepis rozstrzyga, czy autu z tyłu należy się miejsce. */
  private judge(me: Seen, rival: Neighbour, z: ZoneAhead, pace: Pace, inside: boolean, abreast: number): void {
    this.judged = true;
    const allowed = profileSpeed(this.track, this.profile(pace, this.lane), me.distance);
    const ratio = me.speed / allowed;
    const verdict = roomVerdict({
      lead: -rival.gap,
      inside,
      speedRatio: ratio,
      withinTrack: Math.abs(me.lateral) <= halfAt(this.track, me.distance) - CAR.width / 2,
      settled: this.settled ?? true,
      abreast,
      beingLapped: this.laps(rival.car, me),
    });
    const { allowed: fair, reason } = verdict;
    this.claim = { rivalId: rival.car.driverId, allowed: fair, inside, lead: -rival.gap, ratio, reason };
    if (verdict.allowed) {
      this.setMode('beside', rival.car.driverId);
      this.report('beside', rival.car.driverId, z, inside, -rival.gap, verdict.reason, verdict.rule);
    } else this.giveUp(rival, z, inside, verdict.reason, verdict.rule);
  }

  /** Co utrudnia kierowcy najbliższe hamowanie i wyjście z zakrętu. */
  private trial(others: readonly Neighbour[]): Trial {
    const close = others.filter((o) => o.beside || Math.abs(o.gap) < CAR.length * 2.5).length;
    const beside = others.some((o) => o.beside);
    return {
      ...this.nerves,
      fight: beside ? (close > 1 ? 1 : 0.6) : close > 1 ? 0.4 : 0,
      spray: this.mist,
      wet: this.wetNow,
      worn: clamp((1 - this.grip / this.holdNow) * BATTLE.lateWorn, 0, 1),
    };
  }

  /** Jedno losowanie na początku mocnego hamowania: czy kierowca się pomyli i o ile metrów. */
  private err(me: Seen, others: readonly Neighbour[], z: ZoneAhead, tempo: Tempo): void {
    const { error } = this;
    if (error?.metres === 0 && z.toTurnIn <= ERROR.lockAt) {
      this.error = null;
      this.mistake = { excess: 0, rivalId: null, size: error.size, why: error.why };
    }
    if (this.braked || z.toBrake > 0) return;
    this.braked = true;
    const { orders } = this;
    if (z.toTurnIn < ERROR.braking || this.late > 0 || me.distance < this.track.length / 4) return;
    if (orders.neutral || orders.yellow || orders.pit !== 0 || me.finished || this.mode === 'yield') return;
    this.luck = nextLuck(this.luck);
    const { chance, why } = errorChance(this.trial(others), this.traits, tempo);
    const size = errorSize(this.luck / 4294967296, chance);
    if (size === null) return;
    this.error = { size, metres: errorMetres(size), why };
    // z własnej pomyłki nie uczy się niczego o torze ani o rywalu
    this.tried = null;
    if (this.error.metres === 0) return;
    this.late = this.error.metres;
    this.lateRival = nearest(others, true)?.car.driverId ?? null;
  }

  /** Jaka część mocnych uślizgów tyłu skończy się teraz obrotem. */
  slideRisk(): number {
    if (this.orders.neutral || this.orders.yellow) return 0;
    const worn = clamp((1 - this.grip / this.holdNow) * BATTLE.lateWorn, 0, 1);
    return spinShare({ ...this.nerves, wet: this.wetNow, worn }, this.traits);
  }

  /** Koniec późnego hamowania: albo prędkość mieści się w granicach panowania nad autem, albo kierowca się przeliczył. */
  private checkEntry(me: Seen, others: readonly Neighbour[], pace: Pace): void {
    const ratio = me.speed / profileSpeed(this.track, this.profile(pace, this.lane), me.distance);
    this.late = 0;
    const { error } = this;
    this.error = null;
    if (ratio <= BATTLE.lateEntry) {
      if (error) this.mistake = { excess: 0, rivalId: this.lateRival, size: error.size, why: error.why };
      return;
    }
    this.mistakes++;
    this.mistake = {
      excess: ratio - BATTLE.lateEntry,
      rivalId: this.lateRival,
      size: error?.size ?? 1,
      why: error?.why ?? '',
    };
    const rival = nearest(others, false);
    // auto, które wyszło przed rywala samym późnym hamowaniem, nie ma prawa do miejsca, którego nie utrzyma
    if (!this.claim && rival)
      this.claim = {
        rivalId: rival.car.driverId,
        allowed: false,
        inside: true,
        lead: -rival.gap,
        ratio,
        reason: 'za szybko na wejściu',
      };
  }

  private giveUp(rival: Neighbour, z: ZoneAhead, inside: boolean, reason: string, rule: string | null): void {
    this.gaveUp = true;
    // ataku nie będzie, więc kierowca od nowa wybiera tor na ten zakręt, ale kontrę ma tylko jedną
    if (this.able('patience') && !this.countered) this.weighedExit = this.planned = false;
    this.setMode('yield', rival.car.driverId);
    // zapamiętuje tylko próby przegrane z rywalem, a nie przerwane przez flagę albo oddanie pozycji
    // i tylko te, które odparła obrona: kto był za daleko, ten o obronie rywala niczego się nie dowiedział
    const defended =
      !this.able('memory') ||
      rival.beside ||
      sideOf(rival.car.lane) === z.zone.inside ||
      rival.car.lane === 5 * z.zone.inside;
    if (this.declared && rule === null && defended) {
      const { driverId } = rival.car;
      if (this.able('memory')) this.remember(rival.car, z.index, (h) => ({ foiled: h.foiled + 1 }));
      const before = this.foiled.rivalId === driverId ? this.foiled : { ...NOTHING_FOILED, rivalId: driverId };
      this.foiled = inside ? { ...before, inside: before.inside + 1 } : { ...before, outside: before.outside + 1 };
    }
    if (this.declared || rival.beside) this.report('yield', rival.car.driverId, z, inside, -rival.gap, reason, rule);
  }

  private report(
    kind: EventKind,
    rivalId: string | null,
    zone: ZoneAhead,
    inside: boolean,
    lead: number,
    reason: string,
    rule: string | null,
  ): void {
    this.reports.push({ kind, rivalId, zone, inside, lead, reason, rule });
  }

  private predict(
    me: Seen,
    rival: Neighbour,
    side: -1 | 1,
    z: ZoneAhead,
    pace: Pace,
    blocker: Neighbour | null = null,
  ): number {
    const { turnIn, apex } = this.forecast(me, rival, side, z, pace, blocker);
    // po wewnętrznej liczy się wejście i szczyt, po zewnętrznej sam szczyt
    return side === z.zone.inside ? Math.min(turnIn, apex) : apex;
  }

  /** Przewaga nad rywalem w skręcie i na szczycie. side 0: jazda za nim swoim najszybszym torem. */
  private forecast(
    me: Seen,
    rival: Neighbour,
    side: -1 | 0 | 1,
    z: ZoneAhead,
    pace: Pace,
    blocker: Neighbour | null,
    route: LaneId = side,
  ): { turnIn: number; apex: number } {
    const { lanes } = this.track;
    const other = rival.car;
    const lane: LaneId =
      side === 0 ? other.lane : sideOf(other.lane) === -side ? inCorner(other.lane) : (-side as LaneId);
    const runner = (distance: number, speed: number, profile: SpeedProfile, id: LaneId): Runner => ({
      distance,
      speed,
      params: profile.params,
      profile,
      lane: lanes[id],
    });
    return foresee(
      this.track,
      {
        ...runner(me.distance, me.speed, this.profile(pace, route), route),
        tow: Math.max(this.towNow, this.longNow),
        drs: me.drs ? BATTLE.drs : 0,
      },
      {
        ...runner(me.distance + rival.gap, other.speed, profileOf(this.track, other, lanes[lane]), lane),
        drs: other.drs ? BATTLE.drs : 0,
      },
      z.toTurnIn,
      z.toApex,
      side,
      blocker && this.leaderOf(me, blocker),
      // auto z przodu jedzie po tej samej stronie; na linii wyścigowej przed hamowaniem jest na zewnątrz
      blocker !== null && (sideOf(blocker.car.lane) || -z.zone.inside) === side,
    );
  }

  private leaderOf(me: Seen, { car, gap }: Neighbour): Runner {
    const lane = this.track.lanes[car.lane];
    const profile = profileOf(this.track, car, lane);
    const { params } = profile;
    return { distance: me.distance + gap, speed: car.speed, params, profile, lane, drs: car.drs ? BATTLE.drs : 0 };
  }

  /** Czy między rywalem a krawędzią toru zmieści się auto. */
  private hasRoom(rival: Neighbour, side: -1 | 1, z: ZoneAhead): boolean {
    const { lanes } = this.track;
    const edgeAt = (s: number): number => halfAt(this.track, s) - EDGE_ROOM;
    const ahead = rival.car.distance + rival.car.speed;
    const next = sample(this.track, lanes[rival.car.lane].lat, ahead);
    // rywal ustąpi miejsca dopiero wtedy, gdy ktoś będzie obok, więc miejsce musi być już teraz i za chwilę
    const { lane, lateral } = rival.car;
    if (edgeAt(rival.car.distance) - lateral * side < SIDE || edgeAt(ahead) - next * side < SIDE) return false;
    // rywal na linii wyścigowej podjedzie przed hamowaniem do zewnętrznej krawędzi i zamknie tę stronę
    return !central(lane) || edgeAt(z.zone.brake) - sample(this.track, lanes[lane].lat, z.zone.brake) * side >= SIDE;
  }

  /** Czy ktoś inny zajmuje pas po tej stronie rywala. */
  private occupied(others: readonly Neighbour[], rival: Neighbour, side: -1 | 1): boolean {
    return others.some((o) => {
      if (o === rival) return false;
      const reach = CAR.length + 2 + clamp(o.closing, 0, 10);
      if (Math.abs(o.gap) >= reach && Math.abs(o.gap - rival.gap) >= CAR.length + 2) return false;
      return (o.lateral - rival.lateral) * side > 1.5;
    });
  }

  // ---- tor jazdy ----

  /** Nurkowanie i kontra: kiedy kierowca z nich rezygnuje, a kiedy odpowiada kontrą na czyjeś wejście po wewnętrznej. */
  private pickRoute(me: Seen, others: readonly Neighbour[], z: ZoneAhead, pace: Pace): void {
    const { inside } = z.zone;
    if (this.lane === 3 * inside) {
      // auto obok po zewnętrznej ma prawo do miejsca, więc wyjście zostaje wąskie
      if (z.toTurnIn <= 0 && others.some((o) => o.beside && o.side * inside < 0)) this.lane = inside;
      return;
    }
    // jeden plan albo jedna kontra na zakręt; sam namysł nad planem niczego nie przesądza
    if ((this.planned && this.lane !== 0) || z.toTurnIn <= 0 || z.toBrake > 0) return;
    if ((this.defendUntil !== null && !(this.able('guard') && this.guarding)) || me.finished) return;
    // „Oszczędzaj” nie szuka okazji: wolniejszy tor kosztowałby więcej, niż daje walka
    if (sideOf(this.lane) === inside || (pace !== 'normal' && pace !== 'attack')) return;
    // ktoś jest po wewnętrznej i na szczycie będzie cały z przodu: jazda obok niego nic już nie da
    const divers = others.filter((o) => sideOf(o.car.lane) === inside && aside(o.car) === 0 && Math.abs(o.gap) < 25);
    const diver = nearest(divers, true) ?? nearest(divers, false);
    // o tym rywalu kierowca już zdecydował, wybierając tor na cały zakręt
    if (!diver || (this.tried?.zone === z.index && this.tried.rivalId === diver.car.driverId)) return;
    const { apex } = this.forecast(me, diver, -inside as -1 | 1, z, pace, null);
    // dopóki na szczycie auta będą obok siebie, przecięcie linii skończyłoby się kontaktem: lepiej jechać dalej obok
    if (apex > -CAR.length - BATTLE.clearAtApex) return;
    // ktoś trzeci tuż przy wewnętrznej zająłby miejsce, w które prowadzi przecięcie
    if (others.some((o) => o !== diver && sideOf(o.car.lane) === inside && o.gap < CAR.length && o.gap > -15)) return;
    // auto tuż przed kierowcą albo obok niego mogłoby w tej samej chwili wybrać tę samą drogę
    if (this.able('plan') && others.some((o) => o !== diver && Math.abs(o.gap) < BATTLE.counterClear)) return;
    const back = turnsBack(this.track, z.zone);
    // w szykanie zewnętrzna z wejścia jest wewnętrzną na wyjściu, a w pojedynczym łuku liczy się prosta za nim
    const routes: readonly (readonly [LaneId, number, number])[] = back
      ? [
          [(-4 * inside) as LaneId, BATTLE.counterRun, BATTLE.counterReach],
          [(-7 * inside) as LaneId, BATTLE.exitRun, BATTLE.counterReach],
        ]
      : [[(-7 * inside) as LaneId, BATTLE.exitRun, BATTLE.straightReach]];
    const speed = profileSpeed(this.track, this.profile(pace, 0), me.distance + z.toExit);
    const found = routes.map(([lane, run, reach]) => {
      const gain = this.exitGain(me, diver, [z.toApex, z.toExit + run], pace, lane);
      // o ile metrów bliżej, niż trzeba, żeby na wyjściu znów być tuż przy rywalu
      return { lane, gain, spare: apex + gain * speed + CAR.length + reach };
    });
    let best = found[0]!;
    for (const f of found) if (f.spare > best.spare + BATTLE.betterMetres) best = f;
    if (best.spare <= 0) return;
    // samo „będę bliżej” nie wystarczy: na przejeździe z rywalem przed sobą kontra musi naprawdę wyjść na plus
    if (this.able('plan')) {
      const behaviours = this.behaviours(diver, z, false);
      const mark = zoneAfter(this.track, z).toBrake;
      const time = (lane: LaneId): number =>
        this.weighed(me, others, diver, z, pace, once(lane, z.toExit + BATTLE.exitRun), behaviours, mark).time;
      if (time(best.lane) < time(this.lane) + BATTLE.betterRoute) return;
    }
    const other = found.find((f) => f !== best);
    this.counter(me, others, diver, z, best.lane, () =>
      this.chose(
        best.lane,
        diver,
        best.gain,
        other?.lane ?? (-inside as LaneId),
        other ? `zysk ${other.gain.toFixed(2)} s zamiast ${best.gain.toFixed(2)} s` : 'obok rywala nic już nie da',
      ),
    );
  }

  /**
   * Kontra: szerokie wejście za rywalem, który wjechał po wewnętrznej. W szykanie to auto ma potem wewnętrzną drugiego
   * łuku, a w pojedynczym zakręcie późniejszy szczyt i wcześniejszy gaz na prostą.
   */
  private counter(
    me: Seen,
    others: readonly Neighbour[],
    rival: Neighbour,
    z: ZoneAhead,
    route: LaneId,
    noted: () => void,
  ): void {
    if (sideOf(this.lane) !== -z.zone.inside && !this.clearTo(me, others, route)) return;
    this.planned = this.countered = true;
    this.endDefence();
    this.lane = route;
    noted();
    this.report('cutback', rival.car.driverId, z, false, -rival.gap, Math.abs(route) === 7 ? 'późny szczyt' : '', null);
  }

  /**
   * Którym torem się bronić: przy samej krawędzi, środkiem jezdni czy szeroko, z linii wyścigowej, żeby odpowiedzieć
   * kontrą. Kierowca sprawdza każdy z nich przeciw atakowi po wewnętrznej, po zewnętrznej i na wyjściu i wybiera ten,
   * w którym najgorszy z ataków daje mu największą szansę, że przed następnym hamowaniem nadal będzie z przodu.
   */
  private guardLane(me: Seen, others: readonly Neighbour[], z: ZoneAhead, pace: Pace): LaneId {
    const { inside } = z.zone;
    const [tight, middle] = [(2 * inside) as LaneId, (5 * inside) as LaneId];
    const at = me.distance + z.toBrake;
    const edge = halfAt(this.track, at) - EDGE_ROOM;
    const narrow = edge + Math.abs(sample(this.track, this.track.lanes[middle].lat, at)) < SIDE;
    const behind = nearest(others, false);
    if (!behind) return narrow ? middle : tight;
    const usual = narrow || this.threat(me, behind, z, pace) < BATTLE.mildThreat ? middle : tight;
    if (!this.able('guard') || -behind.gap > BATTLE.planRange) return usual;
    const next = zoneAfter(this.track, z);
    const release = z.toApex + BATTLE.releaseRun;
    const mine: readonly (readonly [LaneId, Actor['legs']])[] = [
      [0, once(0, 0)],
      [middle, once(middle, release)],
      ...(narrow
        ? []
        : [[tight, [{ until: z.toTurnIn, lane: tight }, ...once(inside, release)]] as [LaneId, Actor['legs']]]),
    ];
    const found = mine.map(([lane, legs]) => {
      const attacks: Behaviour[] = [
        { share: 0.3, legs: once(-inside as LaneId, release) },
        { share: 0.3, legs: once((-10 * inside) as LaneId, z.toExit + BATTLE.exitRun) },
      ];
      if (lane === 0) attacks.push({ share: 0.4, legs: once(inside, release) });
      const results = attacks.map((a) => this.weighed(me, others, behind, z, pace, legs, [a], next.toBrake, 0, true));
      let worst = results[0]!;
      for (const r of results) if (r.chance < worst.chance) worst = r;
      return { lane, ...worst };
    });
    let best = found.find((f) => f.lane === usual) ?? found[0]!;
    for (const f of found)
      if (
        f.chance >
        best.chance +
          BATTLE.guardBetter * (1 + 2 * this.pressure * (1 - this.traits.composure / 2)) * (1 - this.traits.defence / 2)
      )
        best = f;
    this.note(me, behind, z, found, best, 'w najgorszym wypadku traci najmniej');
    return best.lane;
  }

  /** O ile metrów auto z tyłu przekroczy położenie potrzebne do ataku po wewnętrznej; ujemne, gdy mu zabraknie. */
  private threat(me: Seen, { car, gap }: Neighbour, z: ZoneAhead, pace: Pace): number {
    const { inside } = z.zone;
    const { lanes } = this.track;
    const theirs = gripProfile(this.track, PACES[car.shown], car.pace, car.grip, lanes[inside]);
    const outside = lanes[-inside as LaneId];
    const { turnIn, apex } = foresee(
      this.track,
      {
        distance: me.distance + gap,
        speed: car.speed,
        params: theirs.params,
        profile: theirs,
        lane: lanes[inside],
        tow: BATTLE.tow,
        drs: car.drs ? BATTLE.drs : 0,
      },
      {
        distance: me.distance,
        speed: me.speed,
        params: this.params[pace],
        profile: this.profile(pace, -inside as LaneId),
        lane: outside,
      },
      z.toTurnIn - gap,
      z.toApex - gap,
      inside,
    );
    return Math.min(turnIn, apex) - leadNeeded(true);
  }

  private chooseLane(me: Seen, others: readonly Neighbour[], z: ZoneAhead, clock: Clock, pace: Pace): void {
    // obrona trzyma się krawędzi tylko do skrętu; w samym zakręcie auto jedzie zwykłym torem po swojej stronie
    if (z.toTurnIn <= 0 && z.toApex > 0) this.lane = inCorner(this.lane);
    if (this.orders.pit !== 0) {
      const entry = (6 * this.orders.pit) as LaneId;
      if (this.lane === entry || this.clearTo(me, others, entry)) this.lane = entry;
      // kto już jedzie od strony alei, ten tam zostaje, a nie wraca na drugą stronę razem z linią wyścigową
      else if (!others.some((o) => inTheWay(o, sign(entry))) && this.clearTo(me, others, sign(entry)))
        this.lane = sign(entry);
      else this.lane = sign(me.lateral);
      return;
    }
    if (this.escaping) {
      this.lane = this.escape!.side;
      return;
    }
    const { letting } = this.orders;
    if (letting?.side) {
      if (this.lane !== letting.side && this.clearTo(me, others, letting.side)) this.lane = letting.side;
      return;
    }
    if (this.mode !== 'attack' && this.resolved(others, z)) {
      this.planned = true;
      this.lane = this.tried!.route;
      return;
    }
    this.pickRoute(me, others, z, pace);
    if (this.mode === 'attack' || this.mode === 'beside') return;
    if (this.orders.giveTo !== null && z.toBrake > me.speed * 1.2) {
      // rywal dostaje wewnętrzną przed najbliższym zakrętem
      const outside = -z.zone.inside as LaneId;
      if (this.lane !== outside && this.clearTo(me, others, outside)) this.lane = outside;
      return;
    }
    const left = others.some((o) => o.beside && o.side < 0 && !o.car.open && !this.trails(o, z));
    const right = others.some((o) => o.beside && o.side > 0 && !o.car.open && !this.trails(o, z));
    if (left || right) {
      // komuś trzeba zostawić miejsce; przy aucie z obu stron zostaje na swoim pasie
      if (left === right) return;
      const lane = sideLane(left ? 1 : -1, this.lane);
      // po rozpoczęciu hamowania nie usuwa się pod koła komuś, kto dojeżdża z drugiej strony, dopóki obok i tak jest miejsce
      const room = others.every((o) => !o.beside || Math.abs(o.side) > SIDE);
      if (lane === this.lane || z.toBrake > 0 || !room || this.clearTo(me, others, lane)) this.lane = lane;
      return;
    }
    if (z.toTurnIn <= 0 && z.toApex > 0) return;
    if (this.defendUntil !== null && z.index === this.defendZone) {
      if (this.guarding || (!this.asked && clock.step % this.every !== 0)) return;
      const inside = this.guardLane(me, others, z, pace);
      if (this.lane === inside) {
        // auto już tam jedzie: broni się, ale nie wykonuje ruchu
        this.guarding = true;
        this.asked = false;
        this.report('hold', nearest(others, false)?.car.driverId ?? null, z, true, 0, guardName(inside), 'WALKA-05');
        return;
      }
      // w szybkim wyjściu z zakrętu nagły ruch w bok zabrałby prędkość: kierowca broni się dopiero, gdy auto się prostuje
      if (this.able('hazard') && z.toBrake > me.speed * HAZARD.unhurried && !this.keepsPace(me, inside, pace)) return;
      if (moveVerdict(this.defenceFacts(me, z, others)).allowed && this.clearTo(me, others, inside)) {
        this.lane = inside;
        this.moves++;
        this.movedAt = clock.time;
        this.guarding = true;
        this.asked = false;
        this.report('defend', nearest(others, false)?.car.driverId ?? null, z, true, 0, guardName(inside), 'WALKA-05');
      }
      return;
    }
    if (this.lane === 0 || (this.planned && this.tried?.zone === z.index && this.tried.route === this.lane)) return;
    // trasa wybrana na ten zakręt obowiązuje do jego końca
    const route = Math.abs(this.lane);
    // chyba że dopiero teraz widać w tym zakręcie auto zepchnięte na bok: obok niego nie ma miejsca na wolną stronę
    const early = route === 9 && !cripple(others, z);
    const chosen = (this.planned && (route === 7 || route === 10)) || (this.probed && (early || this.mode === 'tow'));
    if (forCorner(this.lane) && (z.toBrake <= 0 || chosen)) return;
    // po obronie nie wraca się rywalowi przed nos: to byłby drugi ruch na tej samej prostej
    // za szczytem zakrętu prosta z obroną już się skończyła
    if (this.moves > 0 && z.toApex > 0 && others.some((o) => !o.ahead && -o.gap < me.speed * 1.2)) return;
    // podczas hamowania nie zmienia się toru jazdy, gdy ktoś jedzie blisko
    const braking = z.toBrake < me.speed * 0.4 && z.toTurnIn > 0;
    if (braking && others.some((o) => Math.abs(o.gap) < 30)) return;
    if (this.clearTo(me, others, 0)) this.lane = 0;
  }

  /** Czy da się przejść na dany tor jazdy bez zajechania komuś drogi. */
  private clearTo(me: Seen, others: readonly Neighbour[], lane: LaneId): boolean {
    if (!this.fitsTrack(me, lane)) return false;
    const target = sample(this.track, this.track.lanes[lane].lat, me.distance + me.speed);
    const low = Math.min(me.lateral, target) - BATTLE.clearLateral;
    const high = Math.max(me.lateral, target) + BATTLE.clearLateral;
    return !others.some((o) => {
      const { gap, side, closing, ahead } = o;
      if (o.lateral < low || o.lateral > high) return false;
      // auto jadące dokładnie z tyłu nie przeszkadza: zmiana toru nie zajeżdża mu drogi
      if (!ahead && Math.abs(side) < 1.2) return false;
      // po zmianie toru nikt nie powinien musieć hamować: ani rywal z tyłu, ani to auto
      const reserve = 1 + me.speed * BATTLE.headway.attack + clamp(closing, 0, 12) * (ahead ? 1.2 : 1.5);
      return Math.abs(gap) < BATTLE.minDistance + reserve;
    });
  }

  /**
   * Czy na dany tor jazdy da się teraz przejść bez straty prędkości: droga się prostuje, tor nie ucieka w bok inaczej niż
   * auto, a w najbliższej chwili pozwala jechać tak szybko jak teraz.
   */
  private keepsPace(me: Seen, lane: LaneId, pace: Pace): boolean {
    return [0, 0.4, 0.8, 1.2].every((t) => {
      const at = me.distance + me.speed * t;
      const { curvature, slope } = this.track.lanes[0];
      if (sample(this.track, curvature, at) > HAZARD.straight) return false;
      const parts = sample(this.track, this.track.lanes[lane].slope, at) - sample(this.track, slope, at);
      if (Math.abs(parts) * me.speed > HAZARD.partsAt) return false;
      return profileSpeed(this.track, this.profile(pace, lane), at) > me.speed;
    });
  }

  /** Czy przejście na dany tor jazdy nie wyniesie auta poza krawędź, gdy ten tor sam szybko się przesuwa. */
  private fitsTrack(me: Seen, lane: LaneId): boolean {
    const { lat } = this.track.lanes[lane];
    const offset = me.lateral - sample(this.track, lat, me.distance);
    // w zakręcie zostaje mało przyczepności na ruch w bok, więc duże przesunięcie znika powoli
    const needed = Math.max(1.8, Math.abs(offset) * 0.6);
    for (const t of [0.3, 0.6, 0.9, 1.2, 1.6, 2]) {
      const left = offset * Math.max(0, 1 - t / needed);
      const at = me.distance + me.speed * t;
      if (Math.abs(sample(this.track, lat, at) + left) > halfAt(this.track, at) - EDGE_ROOM) return false;
    }
    return true;
  }

  // ---- prowadzenie ----

  private profile(pace: Pace, lane: LaneId): SpeedProfile {
    const key = `${pace}${lane}`;
    let known = this.profiles.get(key);
    if (!known) {
      known = gripProfile(this.track, PACES[pace], this.pace, this.grip, this.track.lanes[lane]);
      this.profiles.set(key, known);
    }
    return known;
  }

  /** others: rywale, all: rywale razem z Safety Carem, jeśli jest na torze. */
  private drive(
    me: Seen,
    others: readonly Neighbour[],
    all: readonly Neighbour[],
    z: ZoneAhead,
    pace: Pace,
    clock: Clock,
    heldAt: number,
  ): Move {
    const { track } = this;
    const { neutral } = this.orders;
    const params = this.params[pace];
    const lane = track.lanes[this.lane];
    const s = me.distance;
    const v = me.speed;
    const laneLat = sample(track, lane.lat, s);
    const curvature = sample(track, lane.curvature, s);

    // 1. ruch w bok: do swojego toru jazdy, ale nie bliżej sąsiada niż bezpieczny odstęp
    const kerb = KERBED.has(Math.abs(this.lane)) && !track.wet ? KERB_USE : 0;
    const edge = halfAt(track, s) - EDGE_ROOM + kerb;
    let low = -edge;
    let high = edge;
    // prędkość w bok sąsiada, który wyznacza daną granicę
    let lowSpeed = 0;
    let highSpeed = 0;
    for (const o of all) {
      // atakujący wychodzi zza rywala tak daleko, żeby zmieścić się obok niego
      const around = this.escaping && this.dangers.some((d) => d.car === o.car);
      const passing = around || (this.mode === 'attack' && o.car.driverId === this.rivalId);
      if (!o.beside && !passing) continue;
      const sideways = me.lateralSpeed - o.car.lateralSpeed;
      if (passing && !this.crossed(o) ? this.lane < 0 : o.side > 0) {
        const at = Math.max(o.lateral - SIDE - clamp(sideways, 0, 6) * BATTLE.sideReaction, -edge);
        if (at < high) [high, highSpeed] = [at, at === -edge ? 0 : o.car.lateralSpeed];
      } else {
        const at = Math.min(o.lateral + SIDE + clamp(-sideways, 0, 6) * BATTLE.sideReaction, edge);
        if (at > low) [low, lowSpeed] = [at, at === edge ? 0 : o.car.lateralSpeed];
      }
    }
    // auto, które wypadło albo oddaje pozycję, omija się po stronie, z której ono zjeżdża
    let standing = false;
    for (const o of all) {
      const side = stopped(o.car) ? passes(o, me.lateral, edge) : aside(o.car);
      if (!o.ahead || side === 0 || o.gap > 60 + v * 1.5 || o.beside) continue;
      standing ||= stopped(o.car) || v - o.car.speed > BATTLE.crawl;
      if (side > 0) {
        const at = Math.max(o.lateral - SIDE, -edge);
        if (at < high) [high, highSpeed] = [at, 0];
      } else {
        const at = Math.min(o.lateral + SIDE, edge);
        if (at > low) [low, lowSpeed] = [at, 0];
      }
    }
    // obok auta, które na wolnym okrążeniu stoi już z boku, szybszy przejeżdża z zapasem, także tam, gdzie jest wąsko
    let passing = false;
    for (const { car, ahead, beside, gap, closing } of all) {
      if (!ahead || beside || car.place === undefined || !car.lets || !car.open) continue;
      if (gap - CAR.length > 10 + Math.max(closing, 0) * WAY.seen) continue;
      passing = true;
      const at = clamp(car.place - car.lets * SIDE, -edge, edge);
      if (car.lets > 0 && at < high) [high, highSpeed] = [at, 0];
      if (car.lets < 0 && at > low) [low, lowSpeed] = [at, 0];
    }
    // gdy tor jazdy sam przesuwa się w stronę krawędzi, a auto jest już po tej stronie, kierowca nie kopiuje
    // jego kształtu, tylko celuje w punkt przed sobą
    const offset = me.lateral - laneLat;
    const wet = puddleGrip(underWheels(track, s, me.lateral), v);
    // oddając pozycję, trzyma się samej krawędzi, żeby rywal miał wolną resztę toru
    const giving = this.orders.giveTo !== null && z.toBrake > v * 1.2;
    // wolne okrążenie: stałe położenie obok linii wyścigowej, dopóki szybsze auto nie przejedzie
    const { letting = null } = this.orders;
    const place = letting !== null && letting.lat !== null && this.lane === letting.side ? letting.lat : null;
    // przed stojącym albo ledwo jadącym autem nie jedzie dalej po swoim łuku, jeśli ten zaraz przetnie granicę: ruchu w bok nie da się urwać
    const cut =
      giving ||
      place !== null ||
      ((standing || passing) && low <= high && this.wouldCross(s, v, offset, low, high)) ||
      (Math.abs(offset) > 0.5 &&
        (this.wouldRunWide(s, v, offset, edge) || this.wouldTouch(s, v, offset, low, lowSpeed, high, highSpeed)));
    const aim =
      place !== null
        ? place
        : giving
          ? (sideOf(this.lane) || sign(me.lateral)) * edge
          : cut
            ? sample(track, lane.lat, s + v * BATTLE.preview)
            : laneLat + this.dodge.off + this.sway;
    const target = low > high ? (low + high) / 2 : clamp(aim, low, high);
    const advance = v / this.scale(lane.scale, s, offset);
    const drift = sample(track, lane.slope, s) * advance;
    // Na swoim torze jazdy auto porusza się razem z nim. Przy granicy wyznaczonej przez sąsiada też, o ile tor
    // odsuwa je od sąsiada; w przeciwnym razie auto porusza się w bok tak jak sąsiad.
    const bound = low > high ? 0 : target > aim ? lowSpeed : target < aim ? highSpeed : 0;
    const away = target > aim ? drift >= bound : drift <= bound;
    const onLane = !cut && (target === aim || (low <= high && away));
    const path = onLane ? lane.signed : track.curvature;
    const error = me.lateral - target;
    const rate = me.lateralSpeed - (onLane ? drift : bound);
    // Przyczepność boczna dzieli się na utrzymanie auta w łuku i ruch w bok: w prawym zakręcie zostaje jej mało
    // na ruch w prawo, a dużo na ruch w lewo. Ruch trzeba też wyhamować, więc liczy się łuk kawałek dalej.
    const grip = lateralLimit(v) * params.lateral * wet;
    const wide = Math.abs(me.lateral + me.lateralSpeed * 0.4) > edge;
    const least = wide ? 5 : 1;
    let toRight = grip;
    let toLeft = grip;
    for (const t of [0, 0.25, 0.5]) {
      const need = v * v * sample(track, path, s + v * t);
      toRight = Math.min(toRight, grip - need);
      toLeft = Math.min(toLeft, grip + need);
    }
    // Czy ruch w bok, który auto już ma, wyniesie je za krawędź, jeśli kierowca skontruje go z podanym przyspieszeniem.
    // Tor jazdy sam się w tym czasie przesuwa, a auto razem z nim.
    const across = me.lateralSpeed - (onLane ? drift : 0);
    const out = sign(across);
    const runsOut = (counter: number): boolean => {
      const time = Math.abs(across) / counter;
      const shift = onLane ? sample(track, lane.lat, s + v * time) - laneLat : 0;
      return (me.lateral + shift) * out + (across * across) / (2 * counter) > edge + BATTLE.wideReserve;
    };
    const leaving =
      Math.abs(across) > 1 && runsOut(clamp((out > 0 ? toLeft : toRight) * 0.9, least, BATTLE.lateralMove));
    // wtedy nie oszczędza przyczepności na dalszą część łuku, tylko używa wszystkiego, co opony dają teraz
    const everything = clamp((grip + out * v * v * sample(track, path, s)) * 0.9, least, BATTLE.lateralAvoid);
    if (leaving && out > 0) toLeft = everything / 0.9;
    if (leaving && out < 0) toRight = everything / 0.9;
    const tooFast = leaving && runsOut(everything);
    // żeby nie dotknąć sąsiada i nie wyjechać poza tor, kierowca skręca mocniej niż przy zwykłej zmianie toru jazdy
    const strongest = target === aim && !wide && !leaving ? BATTLE.lateralMove : BATTLE.lateralAvoid;
    toRight = clamp(toRight * 0.9, least, strongest);
    toLeft = clamp(toLeft * 0.9, least, strongest);
    const far = Math.abs(error);
    const stopping = error > 0 ? toRight : toLeft;
    // za mały odstęp od sąsiada kierowca poprawia szybciej niż zwykłe odchylenie od toru jazdy
    const urgency = target === aim ? 1.7 : 3.2;
    const fastest = Math.min(
      urgency * far,
      Math.sqrt(1.1 * stopping * far),
      BATTLE.lateralSpeed,
      v * (target === aim ? 0.22 : 0.3),
    );
    let sideways = error > 0 ? -fastest : fastest;
    if (!onLane && bound * sideways > 0) {
      // za rywalem, który sam ucieka w bok, kierowca nie rozpędza się w bok szybciej, niż zdąży wyhamować przed krawędzią
      const rest = Math.max(edge - me.lateral * sign(bound), 0);
      const most = Math.max(Math.sqrt(1.1 * (bound > 0 ? toLeft : toRight) * rest) - Math.abs(bound), 0);
      sideways = clamp(sideways, -most, most);
    }
    let push = clamp((sideways - rate) * 6, -toLeft, toRight);
    const moving = far > 0.02 || Math.abs(rate) > 0.02;
    const bend = sample(track, path, s);
    // zablokowane koło nie skręca, a ślizgający się tył wypycha: auto płynie na zewnątrz łuku, dopóki ma tam miejsce
    const slide =
      me.scrub > 0
        ? Math.min(
            Math.max(v * v * Math.abs(bend) - lateralLimit(v) * this.grip * (1 - LOCK.turnLoss * me.scrub), 0),
            SLIDE_MOST,
          )
        : SLIP.drift * me.slip * (Math.abs(bend) > SLIP.bend ? 1 : 0);
    if (slide > 0 && bend !== 0) {
      const out = bend > 0 ? -1 : 1;
      const rest = Math.max(edge - me.lateral * out, 0);
      // przy samej krawędzi kierowca odpuszcza hamulec albo gaz na tyle, żeby zostać na torze
      const speed = me.lateralSpeed * out;
      if (rest > 0.1 && speed < Math.sqrt(least * rest)) push = out * Math.max(slide, push * out);
    }
    const turning = Math.abs(bend + (moving ? push / Math.max(v * v, 25) : 0));
    const load = onLane ? Math.max(curvature, turning) : turning;

    // 2. prędkość: profil własnego toru jazdy, a w trakcie przejścia także toru, z którego auto zjeżdża
    const tow = this.towNow;
    const less = Math.max(tow, this.longNow);
    const off = Math.abs(me.lateral) > halfAt(track, s) + CAR.width / 2;
    // wsparcie z baterii: bez niego moc jest trochę mniejsza od typowej
    const { energy } = this.orders;
    const fighting = this.mode === 'attack' || this.guarding;
    const given = energy && !this.orders.yellow && !neutral ? support(energy, v, z.toBrake, fighting) : 0;
    const extra = energy ? given - ENERGY.base : 0;
    let limit = limits(v, load, params, lessDrag(less, me.drs ? BATTLE.drs : 0), this.grip, extra);
    const { hurt = null } = this.orders;
    if (hurt && hurt.traction < 1)
      limit = limits(
        v,
        load,
        { ...params, traction: params.traction * hurt.traction },
        lessDrag(less, me.drs ? BATTLE.drs : 0),
        this.grip,
        extra,
      );
    if (off) limit = { accel: limit.accel * TROUBLE.offGrip, brake: limit.brake };
    if (wet < 1) limit = { accel: limit.accel > 0 ? limit.accel * wet : limit.accel, brake: limit.brake * wet };
    const between = Math.abs(me.lateral - laneLat) > 0.8;
    const outside = this.outside(others);
    const { pit, toEntry } = this.orders;
    const entry = pit !== 0 && toEntry !== undefined ? { side: pit, left: toEntry } : null;
    const allowed = (at: number): number => {
      const from = z.toTurnIn > 0 ? Math.max(at - this.late, s) : at;
      let top = profileSpeed(track, this.profile(pace, this.lane), from);
      // poza swoim torem jazdy trzeba zostawić część przyczepności na powrót
      if (between) top = Math.min(top, profileSpeed(track, this.profile(pace, 0), at)) * 0.97;
      if (outside) top *= 1 - (1 - outsideGrip(this.lane)) * sample(track, outside, at);
      if (tow > 0.03 && v > 45 && sample(track, lane.curvature, at) > CORNER)
        top *= 1 - BATTLE.dirtyAir * (tow / BATTLE.tow);
      // po zablokowaniu koła przód nie trzyma, więc kierowca musi wejść w zakręt wolniej
      if (me.scrub > 0 && sample(track, lane.curvature, at) > CORNER) top *= 1 - LOCK.paceLoss * me.scrub;
      if (hurt && hurt.fast > 0 && sample(track, lane.curvature, at) > CORNER) top *= 1 - hurt.fast * downforce(top);
      // kałuża na własnym torze w łuku: kierowca widzi ją z daleka i zwalnia przed nią, a nie w niej
      if (this.wetNow > 0 && sample(track, lane.curvature, at) > CORNER) {
        const hold = puddleGrip(underWheels(track, at, sample(track, lane.lat, at)), top);
        top *= (1 + hold) / 2;
      }
      if (this.orders.yellow || off) top *= BATTLE.yellowPace;
      if (entry) top = approachSpeed(track, lane, me, entry, at, params.lateral * wet, top);
      if (neutral && neutral.pace !== null) top = Math.min(top, neutralSpeed(track, at, neutral.pace));
      return top;
    };
    const ahead = s + v * CAR.lookAhead;
    const v1 = allowed(ahead);
    const v2 = allowed(ahead + track.ds);
    const slope = (v2 * v2 - v1 * v1) / (2 * track.ds);
    let wanted = (v1 - v) * 8 + (slope < 0 ? slope : 0);
    if (wanted > limit.accel) wanted = limit.accel;
    // przez wodę, której nie da się ominąć, przejeżdża z lżejszym gazem
    if (
      wanted > 0 &&
      (wet < 1 || this.gentle) &&
      this.able('rain') &&
      underWheels(track, ahead, laneLat + this.dodge.off) > 0
    )
      wanted *= 1 - BATTLE.gentleGas * (1 + this.traits.rain / 2);
    const planned = wanted;
    // niebieska flaga: na prostej auto dublowane zdejmuje nogę z gazu, aż lider będzie z przodu; nie zwalnia jednak
    // bez końca razem z kimś, kto nie może go teraz minąć, na przykład pod żółtą flagą
    const lapping = this.orders.yellow ? null : this.blueFlag(me, others);
    if (lapping && z.toBrake > v)
      wanted = Math.min(wanted, clamp((Math.max(lapping.car.speed - 9, v1 * 0.55) - v) * 1.5, -9, 9));
    // żółta flaga: kierowca zwalnia w widoczny sposób także na prostej
    if (this.orders.yellow) wanted = Math.min(wanted, clamp((BATTLE.yellowTop - v) * 1.5, -12, 9));
    // wolne okrążenie: odpuszcza gaz dopiero wtedy, gdy zwolnił linię, i bez hamowania, które zaskoczyłoby auto z tyłu
    if (letting !== null && letting.top !== null)
      wanted = Math.min(wanted, clamp((letting.top - v) * 1.5, -WAY.coast, 9));
    // oddanie pozycji: na prostej auto zjeżdża z drogi i zdejmuje nogę z gazu, aż rywal będzie z przodu
    const taker = others.find((o) => o.car.driverId === this.orders.giveTo);
    if (taker && z.toBrake > v * 1.2 && taker.gap < CAR.length + 1 && taker.gap > -160)
      wanted = Math.min(wanted, clamp((Math.max(taker.car.speed - 9, v1 * 0.55) - v) * 1.5, -12, 9));
    // zjazd do boksu: gdy ktoś jedzie po stronie alei, kierowca wpuszcza go przed siebie i wjeżdża za nim
    if (pit !== 0) {
      const inWay = others.find((o) => inTheWay(o, pit));
      // nie zwalnia jednak bez końca razem z kimś, kto też czeka: po chwili wjeżdża tuż przed nim albo za nim
      if (inWay) wanted = Math.min(wanted, clamp((Math.max(inWay.car.speed - 9, v1 * 0.7) - v) * 1.5, -14, 9));
    }
    if (clock.parking !== null && wanted > -clock.parking) wanted = -clock.parking;
    // powód hamowania służy tylko dziennikowi: jazda go nie czyta
    let cause: BrakeCause = wanted < planned ? 'przepis' : 'zakręt';
    let causedBy: string | null = null;
    let lowest = wanted;
    const because = (why: BrakeCause, who: string | null): void => {
      if (wanted < lowest) [cause, causedBy, lowest] = [why, who, wanted];
    };

    // 3. auta z przodu
    let near = heldAt;
    let held = false;
    const own = wanted;
    // w gęstej kolejce hamowanie narasta od auta do auta, więc tam zostaje pełny zapas
    const dense = others.filter((o) => o.ahead && o.gap < BATTLE.queueReach).length >= 3;
    const tailed = others.some((o) => !o.ahead && -o.gap < BATTLE.tail);
    for (const o of all) {
      if (!o.ahead) continue;
      const danger = this.dangers.find((d) => d.car === o.car);
      // obok tych aut jest wolna strona: wystarcza tyle hamulca, ile potrzeba, żeby zdążyć na nią zjechać
      if (danger && this.escaping) {
        if (this.easing > 0) wanted = Math.min(wanted, -this.easing);
        because('zagrożenie', o.car.driverId);
        continue;
      }
      if (danger && danger.need > HAZARD.from * brakeLimit(v) * this.grip)
        wanted = Math.min(wanted, -danger.need * HAZARD.extra);
      because('zagrożenie', o.car.driverId);
      let follow = this.follow(me, o, z, pace, tailed);
      // rywal już odpuszcza hamulec albo jest dość daleko: własny plan na zakręt wystarcza, więc nie ma na co hamować
      // auta, które wypadło z ręki albo jedzie obok kogoś i może mu zaraz ustąpić, nie da się przewidzieć: zostaje pełny zapas
      const steady = !dense && !o.car.official && o.car.loose === 0 && !squeezed(others, o);
      if (follow !== null && follow < own && steady && z.toBrake < v)
        follow += (own - follow) * this.spareRoom(me, o, z, pace);
      const stop = o.car.open ? null : this.stopsAhead(me, o);
      if (stop !== null && (follow === null || stop < follow)) follow = stop;
      if (follow !== null && follow < wanted) {
        wanted = follow;
        if (v > 5 && this.mode !== 'yield') near = clock.endTime;
      }
      because(wanted < -0.9 * limit.brake ? 'ratunek' : 'odstęp', o.car.driverId);
      // brakuje miejsca z obu stron: auto z tyłu odpuszcza, zanim boki się zetkną
      if (low > high && o.beside && o.gap > 0.5)
        wanted = Math.min(wanted, Math.max(o.car.acceleration + (o.car.speed - 5 - v) * 5, -16));
      because('ratunek', o.car.driverId);
      // auto na próbie, które właśnie minęło to wolne, odjeżdża samo: nie ma po co przed nim hamować
      if (neutral && o.gap > 0.5 && aside(o.car) === 0 && !(letting && this.laps(o.car, me))) {
        // podczas neutralizacji auto z tyłu tej pary chowa się za to z przodu, nawet gdy jechały już obok siebie
        if (o.beside) wanted = Math.min(wanted, clamp((o.car.speed - 4 - v) * 1.5, -9, 9));
        else {
          // i trzyma odstęp także wtedy, gdy w wolnym zakręcie jadą innymi śladami, więc nigdy się z nim nie zrówna
          const short = BATTLE.minDistance + 3 + v * 0.3 - o.gap;
          // przed dogrzewaniem opon odpuszcza gaz odrobinę wcześniej, bez hamowania, które poszłoby dalej w kolejkę
          if (this.column.phase === 'gap' && short > -COLUMN.gapMore)
            wanted = Math.min(wanted, clamp(o.car.speed - COLUMN.gapSlower - v, -COLUMN.gapBrake, 9));
          // odrabia odstęp tym spokojniej, im jest mniejszy, więc cofnięcie się o kilka metrów nie robi harmonijki
          else if (neutral.column && this.able('column') && o.car.acceleration > -COLUMN.ease)
            wanted = Math.min(
              wanted,
              Math.max(o.car.acceleration + (o.car.speed + COLUMN.catches - short * COLUMN.catchesFar - v) * 1.5, -1),
            );
          if (short > 0) wanted = Math.min(wanted, Math.max(o.car.acceleration + (o.car.speed - v) * 2 - short, -12));
        }
      }
      because('przepis', o.car.driverId);
      if (o.gap < BATTLE.minDistance + 3 + v * 0.36 && Math.abs(o.side) < BATTLE.clearLateral) held = true;
    }
    // na drodze coś stoi, a na zjechanie w bok jest za mało czasu: kierowca zwalnia tyle, żeby zdążyć je ominąć
    for (const o of all) {
      if (!o.ahead || o.beside || !stopped(o.car)) continue;
      const free = Math.max(o.gap - CAR.length - 0.5, 0);
      const missing = SIDE * 0.95 - Math.abs(me.lateral - o.lateral);
      if (missing <= 0) continue;
      const most = free / (missing / BATTLE.dodgeRate + BATTLE.dodgeStart);
      if (v > most) wanted = Math.min(wanted, (most - v) * 6);
      because('ratunek', o.car.driverId);
    }
    // wynosi go na zewnątrz i sam skręt nie wystarczy: hamuje, aż łuk znowu się zmieści
    if (tooFast) wanted = Math.min(wanted, -BATTLE.wideBrake);
    because('opony', null);
    held &&= clock.endTime - near < 1.5;
    this.held = held;

    // 4. pedały i położenie
    // Prędkość w miejscu, do którego auto dojedzie, też ma się mieścić w przyczepności. Kierowca hamuje na to
    // zawczasu, tym samym pedałem i z tą samą szybkością co zwykle: prędkość nigdy nie jest obcinana z zewnątrz.
    const cap = allowed(s + v * CAR.limitAhead) * 0.998;
    if (v > cap - 0.5) wanted = Math.min(wanted, (cap - v) * CAR.limitGain + (slope < 0 ? slope : 0));
    because('zakręt', null);
    // ślizgające się koło słabiej hamuje, a przy uślizgu tyłu kierowca sam odejmuje gaz
    if (me.lock > 0 && wanted < 0) wanted = Math.max(wanted, -limit.brake) * (1 - LOCK.brakeLoss * me.lock);
    if (me.slip > 0 && wanted > 0) wanted = Math.min(wanted, limit.accel) * (1 - SLIP.throttleLoss * me.slip);
    let next = press(clock.time < CAR.reaction ? 0 : wanted, v, me.acceleration, limit);
    // pierwsze hamowanie zamyka skrzydło w tym samym kroku, więc hamulec nigdy nie działa z otwartym
    if (me.drs && braking(v, next.acceleration))
      next = press(
        clock.time < CAR.reaction ? 0 : wanted,
        v,
        me.acceleration,
        limits(v, load, params, tow, this.grip, extra),
      );
    if (NOTEBOOK.brakes && braking(v, next.acceleration))
      NOTEBOOK.brakes({
        ...{ time: clock.endTime, driverId: me.driverId, cause, rivalId: causedBy },
        ...{ force: -next.acceleration, speed: v, share: -next.acceleration / limit.brake },
      });
    const moved = ((v + next.speed) / 2) * DT;
    const distance = s + moved / this.scale(lane.scale, s, me.lateral - laneLat);
    const newLat = sample(track, lane.lat, distance);
    const relative = me.lateral - laneLat;
    const still = v < 0.5;
    const settledRate = still ? 0 : me.lateralSpeed - (onLane ? drift : 0) + push * DT;
    const lateral = still ? me.lateral : (onLane ? newLat + relative : me.lateral) + settledRate * DT;
    const newDrift = onLane
      ? (sample(track, lane.slope, distance) * next.speed) / this.scale(lane.scale, distance, lateral - newLat)
      : 0;
    return {
      ...next,
      distance,
      lateral,
      lateralSpeed: still ? 0 : settledRate + newDrift,
      held,
      heldAt: near,
      bend: load,
      dirty: tow / BATTLE.tow,
      ...(energy &&
        energyUse(
          v,
          next.acceleration,
          lessDrag(tow, me.drs ? BATTLE.drs : 0),
          params.power * CAR.power - ENERGY.base,
          given,
        )),
    };
  }

  /**
   * Gdzie na torze to auto jest na zewnątrz rywala jadącego obok: poza czystym śladem i z miejscem zostawionym
   * po wewnętrznej. Null, gdy nikt nie jedzie obok.
   */
  private outside(others: readonly Neighbour[]): Float64Array | null {
    if (central(this.lane)) return null;
    const side = -sign(this.lane);
    if (!others.some((o) => o.beside && sign(o.side) === side)) return null;
    const arcs = arcsOf(this.track);
    return side > 0 ? arcs.right : arcs.left;
  }

  /**
   * Rywal przeszedł na stronę, po której miało go minąć to auto, i jest za blisko, żeby przeciąć jego ślad: przejście za
   * nim skończyłoby się uderzeniem w bok. Atakujący zostaje wtedy tam, gdzie naprawdę jest.
   */
  private crossed(o: Neighbour): boolean {
    if (this.lane === 0 || !o.ahead || Math.abs(o.side) < BATTLE.crossed || o.side > 0 === this.lane < 0) return false;
    const missing = SIDE + Math.abs(o.side);
    return Math.max(o.gap - CAR.length, 0) * BATTLE.crossRate < missing * Math.max(o.closing, 1);
  }

  /** To samo względem sąsiada, który sam też porusza się w bok. */
  private wouldTouch(
    s: number,
    v: number,
    offset: number,
    low: number,
    lowSpeed: number,
    high: number,
    highSpeed: number,
  ): boolean {
    const { lat } = this.track.lanes[this.lane];
    for (const t of [0.2, 0.4]) {
      const then = sample(this.track, lat, s + v * t) + offset;
      if (offset > 0 ? then > high + highSpeed * t : then < low + lowSpeed * t) return true;
    }
    return false;
  }

  private wouldCross(s: number, v: number, offset: number, low: number, high: number): boolean {
    const { lat } = this.track.lanes[this.lane];
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const then = sample(this.track, lat, s + v * t) + offset;
      if (then > high || then < low) return true;
    }
    return false;
  }

  private wouldRunWide(s: number, v: number, offset: number, edge: number): boolean {
    const { lat } = this.track.lanes[this.lane];
    for (const t of [0.3, 0.6, 0.9, 1.2]) if (Math.abs(sample(this.track, lat, s + v * t) + offset) > edge) return true;
    return false;
  }

  /** Metry drogi auta na metr środka jezdni, gdy auto jest odsunięte od swojego toru jazdy. */
  private scale(lane: Float64Array, s: number, offset: number): number {
    return clamp(sample(this.track, lane, s) - sample(this.track, this.track.curvature, s) * offset, 0.6, 1.5);
  }

  private tow(others: readonly Neighbour[]): number {
    let best = 0;
    for (const { ahead, gap, side } of others) if (ahead) best = Math.max(best, slipstream(gap, side));
    return best * BATTLE.tow;
  }

  private longTow(others: readonly Neighbour[]): number {
    const { help } = this.orders;
    const rival = help && others.find((o) => o.ahead && o.car.driverId === help.rivalId);
    return rival ? longTow(rival.gap, rival.side, help.kind) * BATTLE.tow : 0;
  }

  /**
   * Czy w chwili zetknięcia nos zahaczy o tył auta z przodu. Odstęp na boki liczy się względem linii wyścigowej, a między
   * łukami szykany linia ucieka w bok o kilka metrów na długości auta, więc przed samym zetknięciem liczą się nadwozia.
   */
  private nips(me: Seen, { car, gap, closing }: Neighbour): boolean {
    const free = gap - CAR.length;
    if (free <= 0 || closing <= 0 || free > closing * BATTLE.nipTime) return false;
    // przy aucie, które stoi już na swoim miejscu z boku, kierowca sam pilnuje odstępu: groźny byłby tylko ruch tamtego
    const mine = car.open && car.place !== undefined ? 0 : me.lateralSpeed;
    const side = car.lateral - me.lateral + (car.lateralSpeed - mine) * (free / closing);
    return Math.abs(side) < CAR.width + BATTLE.nipRoom;
  }

  /** Czy za chwilę to auto znajdzie się na torze jazdy kierowcy. */
  private meets({ car }: Neighbour, off = 0): boolean {
    const { lanes } = this.track;
    const theirs = lanes[car.lane].lat;
    const offset = car.lateral - sample(this.track, theirs, car.distance);
    return [0.35, 0.7].some((t) => {
      const at = car.distance + car.speed * t;
      const his = sample(this.track, theirs, at) + offset * (1 - t);
      return Math.abs(sample(this.track, lanes[this.lane].lat, at) + off * (1 - t) - his) < BATTLE.clearLateral;
    });
  }

  /** Przyspieszenie, przy którym auto nie wjedzie w to z przodu, albo null, gdy nie wchodzą sobie w drogę. */
  private follow(me: Seen, o: Neighbour, z: ZoneAhead, pace: Pace, tailed: boolean): number | null {
    const { track } = this;
    const { car, gap } = o;
    // wolna linia: sam mały odstęp wzdłuż toru nie jest powodem do hamowania, dopóki nadwozia się nie zbliżają
    if (car.open && !this.nips(me, o)) return null;
    const v = me.speed;
    const now = Math.abs(o.side) < BATTLE.clearLateral || this.nips(me, o);
    const theirs = track.lanes[car.lane].lat;
    const offset = car.lateral - sample(track, theirs, car.distance);
    // auto po wewnętrznej ma krótszą drogę, więc żeby jechać równo z rywalem, musi jechać wolniej
    const mine = track.lanes[this.lane];
    const myScale = this.scale(mine.scale, me.distance, me.lateral - sample(track, mine.lat, me.distance));
    const shorter = myScale / this.scale(track.lanes[car.lane].scale, car.distance, offset);
    // blisko hamowania liczy się też to, że to auto samo jeszcze nie zdążyło dojechać na swój tor
    const lag = z.toBrake < v ? me.lateral - sample(track, mine.lat, me.distance) : 0;
    const later = this.meets(o, now ? lag : 0);
    if (this.mode === 'yield' && car.driverId === this.rivalId && !now) {
      // odpuszczenie: spokojne cofnięcie się za rywala przed skrętem, bez szarpnięcia hamulcem
      const time = Math.max(1.1, (z.toTurnIn / Math.max(v, 1)) * 0.8);
      // żeby wrócić na linię wyścigową, potrzebuje więcej miejsca, ale nie robi go kosztem auta, które jedzie tuż za nim
      const back = this.lane === 0 || tailed ? 0 : BATTLE.minDistance + 1.2 + v * BATTLE.headway.attack;
      const lose = clamp((Math.max(CAR.length + 2.6, back) - gap) / time, -4, 7);
      return Math.max(car.acceleration + (car.speed * shorter - lose - v) * 4, car.acceleration - 14);
    }
    if (!now && (!later || aside(car) !== 0)) return null;
    // w strefie hamowania obaj hamują prawie z całych sił, więc zapasu na wytracenie różnicy prędkości jest mało
    // daleko za rywalem zapas jest większy, żeby samo widzenie auta z przodu nie kosztowało czasu
    const most = clamp(gap * 0.4, 9, 14);
    const spare = z.toBrake > v * 0.5 ? 9 : clamp(brakeLimit(v) * this.grip * 0.95 + car.acceleration, 1.5, most);
    if (now && later) {
      const past =
        car.trail[Math.min(car.trail.length - 1, this.delay(this.near(pace, car), z.toBrake / Math.max(v, 1)))]!;
      const free = gap - (car.trail[0]!.distance - past.distance) - BATTLE.minDistance;
      // prędkość sprzed chwili trzeba przeliczać tam, gdzie rywal wtedy był: w szykanie kilka metrów dalej łuk jest inny
      const then = myScale / this.scale(track.lanes[car.lane].scale, past.distance, offset);
      let hold = approach(free, past.speed * then, past.acceleration, v, 9, spare);
      // rywal już odjeżdża, więc odstęp wróci sam: wystarczy odjąć gaz, mocne hamowanie tylko zabrałoby rozpęd
      if (car.speed * shorter > v && car.acceleration > 0 && gap > CAR.length + BATTLE.leaveGap)
        hold = Math.max(hold, -BATTLE.leaveEase);
      const calm = clamp(z.toBrake / Math.max(v, 1) - 1, 0, 1);
      if (calm === 0) return hold;
      // gdy na prostej ktoś zjedzie przed to auto, odstęp wraca przez odjęcie gazu; mocniej tylko wtedy,
      // gdy naprawdę grozi najechanie albo zaraz zacznie się hamowanie
      const faster = Math.max(0, v - car.speed * shorter);
      const needed = (faster * faster) / (2 * Math.max(gap - CAR.length - 1, 0.5));
      return Math.max(hold, car.acceleration - Math.max(7 + 30 * (1 - calm), needed * 1.6));
    }
    // auta dopiero się rozjeżdżają albo dopiero zjeżdżają: liczy się miejsce między zderzakami
    const follow = approach(gap - CAR.length - (now ? 0.8 : 1.4), car.speed * shorter, car.acceleration, v, 9, spare);
    // auto, które prawie stoi na drodze przejazdu, samo z niej nie zjedzie, więc hamulca nie wolno ograniczać
    const blocks =
      car.speed < v * BATTLE.standing &&
      [0, CAR.length + 1].some(
        (back) => Math.abs(sample(track, mine.lat, car.distance - back) - car.lateral) < BATTLE.clearLateral,
      );
    return now || blocks ? follow : Math.max(follow, car.acceleration - 16);
  }

  /**
   * Czy można jechać własnym planem mimo auta z przodu: 1, gdy zapas zostaje przez całą prognozę, 0, gdy go brakuje.
   * Prognoza rywala jest ostrożna: hamuje dalej tak jak teraz, aż do spokojnej prędkości w tym miejscu, i sam nie przyspiesza.
   * Osobno liczy się najgorszy przypadek, czyli hamowanie rywala od tej chwili z całych sił.
   */
  private spareRoom(me: Seen, { car, gap }: Neighbour, z: ZoneAhead, pace: Pace): number {
    const { track } = this;
    const mine = track.lanes[this.lane];
    const his = track.lanes[car.lane];
    const own = this.profile(pace, this.lane);
    const calm = gripProfile(track, PACES.save, car.pace, car.grip, his);
    let [x, y, v, u] = [me.distance, me.distance + gap, me.speed, car.speed];
    // auto, które przy mnie prawie stoi, ma kłopoty: przed nim zwalnia się od razu
    if (u < v * BATTLE.standing) return 0;
    const { roomStep, roomSteps } = BATTLE;
    // kto przed zakrętem puścił hamulec, a jedzie dużo wolniej, niż tu można, zaraz odjedzie: kierowca od razu wraca do
    // swojego planu; w samym zakręcie większy zapas pozwala wcześniej dodać gazu na wyjściu
    const slowed = z.toTurnIn > gap && u < profileSpeed(track, calm, y) * BATTLE.roomSlowed;
    const delay = car.acceleration < 0 ? BATTLE.roomDelay : slowed ? BATTLE.roomFree : BATTLE.roomExit;
    const late = v * delay + Math.max(0, v * v - u * u) / (2 * brakeLimit(v) * this.grip);
    let room = gap - CAR.length - late - BATTLE.roomLeast;
    for (let k = 0; k < roomSteps; k++) {
      const top = profileSpeed(track, calm, y);
      u = Math.min(u, Math.max(u + Math.min(car.acceleration, 0) * roomStep, Math.min(u, top)));
      v = Math.min(v + 6 * roomStep, profileSpeed(track, own, x));
      x += (v * roomStep) / sample(track, mine.scale, x);
      y += (u * roomStep) / sample(track, his.scale, y);
      room = Math.min(room, y - x - BATTLE.minDistance);
    }
    return clamp(room + 1, 0, 1);
  }

  /**
   * Rywal mocno zwalnia w samym zakręcie, na przykład gdy czeka na auto przed sobą. Wzdłuż osi toru może być jeszcze
   * daleko, ale po wewnętrznej łuku te same metry są krótsze, dlatego liczy się prawdziwa droga między zderzakami.
   */
  private stopsAhead(me: Seen, { car, gap, side }: Neighbour): number | null {
    const closing = me.speed - car.speed;
    if (closing <= 0 || car.acceleration > -BATTLE.stopsFrom || Math.abs(side) > CAR.width) return null;
    // zwykłe hamowanie do zakrętu przewiduje reguła odstępu; tu chodzi o auto wolniejsze, niż w tym miejscu się jeździ
    const calm = gripProfile(this.track, PACES.save, car.pace, car.grip, this.track.lanes[car.lane]);
    if (car.speed > profileSpeed(this.track, calm, car.distance) * BATTLE.stopsBelow) return null;
    const { scale } = this.track.lanes[this.lane];
    const [here, there] = [me, car].map((c) => this.scale(scale, c.distance, 0)) as [number, number];
    if (Math.min(here, there) > BATTLE.stopsScale) return null;
    const room = Math.max((gap * (here + there)) / 2 - CAR.length - BATTLE.stopsRoom, 0.2);
    return car.acceleration - (closing * closing) / (2 * room);
  }

  /** Na prostej kierowca podjeżdża bliżej, żeby rozpędzić się w cieniu, a przed hamowaniem zostawia zapas. */
  private delay(pace: Pace, toBrake: number): number {
    if (pace === 'coolDown') return Math.round(0.22 / DT);
    const straight = clamp(toBrake - 0.8, 0, 3) / 3;
    const { headway, straightHeadway } = BATTLE;
    // gdy przed hamowaniem nic nie widać, kierowca zostawia więcej miejsca
    const blind = this.mist * BATTLE.mistDelay * (1 - straight);
    return Math.round((headway[pace] + (straightHeadway[pace] - headway[pace]) * straight + blind) / DT);
  }
}

/** Widziane auto w prognozie. */
const body = ({ car, gap }: Neighbour): Body => ({
  at: gap,
  speed: car.speed,
  lateral: car.lateral,
  tempo: PACES[car.finished ? 'coolDown' : car.shown],
  pace: car.pace,
  grip: car.grip,
  drs: car.drs,
});

/** Profil widzianego auta na danym torze jazdy, z jego tempem i przyczepnością opon. */
const profileOf = (track: Track, car: Seen, lane: Lane): SpeedProfile =>
  gripProfile(track, PACES[car.finished ? 'coolDown' : car.shown], car.pace, car.grip, lane);

/** Dogania na tyle szybko, żeby zawsze zdążyć zrównać prędkość. */
function approach(free: number, speed: number, acceleration: number, v: number, gain: number, spare = 9): number {
  const closing = free > 0 ? Math.min(Math.sqrt(2 * spare * free), free * 2.5) : free * 2;
  return acceleration + (speed + closing - v) * gain;
}

function nearest(others: readonly Neighbour[], ahead: boolean): Neighbour | undefined {
  let best: Neighbour | undefined;
  for (const o of others) {
    if (o.ahead !== ahead) continue;
    const d = Math.abs(o.gap) - (best ? Math.abs(best.gap) : Infinity);
    if (d < 0 || (d === 0 && o.car.driverId < best!.car.driverId)) best = o;
  }
  return best;
}

/** Czy to auto jedzie obok innego i jest z tyłu tej pary, więc przed zakrętem może się za nie schować. */
const squeezed = (others: readonly Neighbour[], car: Neighbour): boolean =>
  others.some(
    (o) => o !== car && o.gap > car.gap && o.gap - car.gap < 2 * CAR.length && Math.abs(o.lateral - car.lateral) > 1.5,
  );

/** Czy przed wyjściem z zakrętu powoli jedzie ktoś zepchnięty na bok. */
const cripple = (others: readonly Neighbour[], z: ZoneAhead): boolean =>
  others.some((o) => o.ahead && aside(o.car) !== 0 && o.gap < z.toExit);

/** Tor jazdy po danej stronie; auto, które już ma tor po tej stronie, na nim zostaje. */
function sideLane(side: number, current: LaneId): LaneId {
  const s = sign(side);
  return sideOf(current) === s ? current : s;
}

/** Strona, na którą zjeżdża auto do ominięcia: wypadło z ręki albo oddaje pozycję. 0: jedzie normalnie. */
function aside(car: Seen): -1 | 0 | 1 {
  if (car.loose !== 0) return car.loose;
  if (!car.givingBack) return 0;
  return sideOf(car.lane) || sign(car.lateral);
}
