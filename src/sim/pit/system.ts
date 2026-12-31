/**
 * Aleja serwisowa w wyścigu: wezwania, wjazd, ogranicznik, kolejka do stanowiska, postój, bezpieczne wypuszczenie
 * i powrót na tor. Auto w alei prowadzi ten moduł, a na torze zwykły kierowca.
 *
 * Tak jak w reszcie wyścigu wszyscy decydują na podstawie stanu z początku kroku, więc kolejność aut w tablicy
 * nikomu nie pomaga. Cały stan jest w aucie (car.box, car.pit, car.pits, car.tyres) i składa się ze zwykłych obiektów.
 */
import { boxVerdict, cancelVerdict, releaseVerdict, serveVerdict, type BoxFacts } from '../../rules/pit.ts';
import { FIA } from '../../rules/fia2025.ts';
import type { RuleId, Verdict } from '../../rules/types.ts';
import { clamp, limits, scaled } from '../motion.ts';
import { CAR, compoundsOn, COOL_DOWN, DT, NEUTRAL, SAFETY_CAR, type Tempo, type TempoParams } from '../params.ts';
import { brakeLimit, roadTempo } from '../profile.ts';
import type { Move } from '../queue.ts';
import { around, SAFETY_CAR_ID } from '../seen.ts';
import { sample, type Track } from '../track.ts';
import type { CarState, EventKind, GridEntry } from '../types.ts';
import { lapClock, secondsBetween, speedAt } from './clock.ts';
import { INTACT, wingBroken } from '../damage.ts';
import { lapsAt } from '../forecast.ts';
import { planPenalty, planStop, planWait, type CrewStyle, type Stop } from './crew.ts';
import { along, relative, uOf, type PitLane } from './lane.ts';
import { PIT_MISS } from './names.ts';
import { PIT } from './params.ts';
import { wingGain } from './repair.ts';
import type { BoxOrder, Compound, PitRecord, PitState, Shift } from './state.ts';

export interface PitOptions {
  /** Ziarno wyścigu: inne ziarno to inne, ale tak samo powtarzalne czasy postojów. */
  readonly seed: number;
  readonly crew: CrewStyle;
  readonly laps: number;
  /** Trening i kwalifikacje: auto po zjeździe czeka na stanowisku, aż dostanie zgodę na następny wyjazd. */
  readonly wait?: boolean;
  /** Próba: koło, przy którym pierwszy postój tego kierowcy wymaga poprawki. */
  readonly retry: Readonly<Record<string, number>>;
}

export type PitAnnounce = (
  kind: EventKind,
  car: CarState,
  extra: { rivalId?: string | null; lead?: number; reason?: string; rule?: RuleId | null },
) => void;

export interface PitClock {
  readonly step: number;
  readonly time: number;
  readonly parking: number | null;
}

/** To, co aleja musi wiedzieć o każdym aucie w pobliżu, także o Safety Carze. */
export type Traffic = Pick<CarState, 'driverId' | 'distance' | 'lateral' | 'speed' | 'lane' | 'pit' | 'trouble'>;
/** Ruch jednego auta wzdłuż alei. */
type Glide = Pick<PitState, 'u' | 'w' | 'slope'> & { readonly speed: number; readonly arrived: boolean };

/** Wynik kroku jednego auta w alei. */
export interface PitMove {
  readonly move: Move;
  readonly pit: PitState;
}

type Escorted = Pick<CarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration'>;

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Położenie w bok na torze przejścia. */
export const shiftAt = ({ u0, w0, u1, w1 }: Shift, u: number): number => w0 + (w1 - w0) * smooth((u - u0) / (u1 - u0));
const slopeAt = ({ u0, w0, u1, w1 }: Shift, u: number): number => {
  const t = (u - u0) / (u1 - u0);
  return t <= 0 || t >= 1 ? 0 : ((w1 - w0) * 6 * t * (1 - t)) / (u1 - u0);
};

/** Boki aut bliżej niż tyle metrów między środkami to już wspólny tor jazdy. */
const CLEAR = CAR.width + 0.3;
/** Czy auto na torze przejścia zahaczy bokiem o inne, zanim całe je minie albo do niego dojedzie. */
const touches = (path: (u: number) => number, other: PitState): boolean => {
  const from = path(other.u - CAR.length - 0.4) - other.w;
  const to = path(other.u) - other.w;
  return Math.min(from, to) < CLEAR && Math.max(from, to) > -CLEAR;
};

export class PitSystem {
  readonly lane: PitLane;
  readonly options: PitOptions;
  /** Stanowisko każdego auta: numer w lane.stalls. */
  readonly boxes: readonly number[];
  /**
   * Czerwone światło na końcu alei, gdy przejeżdża Safety Car ze stawką: obowiązuje auta przed tym miejscem alei (u).
   * Zero to światło zielone, nieskończoność czerwone dla wszystkich.
   */
  closedTo = 0;
  /** Trwa neutralizacja: reszta stawki jedzie wolniej, więc ten sam postój kosztuje mniej. Też ustawiane co krok. */
  neutral = false;
  /** Miejsce Safety Cara w alei: za ostatnim stanowiskiem, przed końcem ogranicznika. */
  readonly parking: number;
  private readonly track: Track;
  private readonly entries: readonly GridEntry[];
  private readonly announce: PitAnnounce;
  private readonly solo = new Map<string, number>();

  constructor(track: Track, lane: PitLane, entries: readonly GridEntry[], options: PitOptions, announce: PitAnnounce) {
    this.track = track;
    this.lane = lane;
    this.entries = entries;
    this.options = options;
    this.announce = announce;
    this.boxes = entries.map((e) => (e.box ?? e.slot) % lane.stalls.length);
    this.parking = (lane.stalls.at(-1)! + lane.limitTo) / 2;
  }

  // ---- wezwanie ----

  /** Droga, na której auto wjeżdża do alei na końcu podanego okrążenia. */
  entryOn(lap: number): number {
    return (Math.max(lap, 1) - 1) * this.track.length + this.lane.entry;
  }

  /** Czy na bieżącym okrążeniu jest już za późno na nowe wezwanie. */
  late(car: CarState): boolean {
    return this.entryOn(car.lap) - car.distance < this.lane.decide;
  }

  /** Czy zjazdu nie da się już odwołać ani zmienić. */
  committed(car: CarState): boolean {
    if (car.pit) return car.pit.phase !== 'out';
    if (!car.box) return false;
    return this.entryOn(car.box.lap) - car.distance < Math.max(car.speed, 20) * PIT.commitTime;
  }

  /** Najbliższe okrążenie, na którym można jeszcze zjechać. */
  nextLap(car: CarState): number {
    return Math.max(car.lap, 1) + (this.late(car) ? 1 : 0);
  }

  verdict(car: CarState, lap: number, laps: number): Verdict {
    return boxVerdict(this.facts(car, lap, laps));
  }

  private facts(car: CarState, lap: number, laps: number): BoxFacts {
    const same = car.box?.lap === lap;
    return {
      lap,
      current: car.lap,
      laps,
      // zmiana opon w przyjętym już wezwaniu jest możliwa dłużej niż nowe wezwanie
      late: !same && this.late(car),
      committed: this.committed(car),
      finished: car.finishTime !== null || car.out !== null,
    };
  }

  /** Zjazd po karę przejazdu albo Stop & Go. Nie łączy się ze zmianą opon. */
  serve(car: CarState, lap: number, laps: number): void {
    const verdict = serveVerdict({ ...this.facts(car, lap, laps), owed: car.pass !== null, neutral: this.neutral });
    if (!verdict.allowed) return this.announce('pit-refused', car, { reason: verdict.reason, rule: verdict.rule });
    const { kind } = car.pass!;
    if (car.box?.penalty === kind && car.box.lap === lap) return;
    car.box = { compound: car.tyres.compound, lap, penalty: kind };
    this.announce('serve-order', car, { reason: kind, lead: lap, rule: 'KARA-03' });
  }

  /** Początek neutralizacji odwołuje zjazd po karę, o ile auto nie jest już tuż przed wjazdem (art. 54.4). */
  postpone(car: CarState): void {
    if (!car.box?.penalty || this.committed(car)) return;
    car.box = null;
    this.announce('pit-refused', car, { reason: 'neutralizacja, karę odbędziesz później', rule: 'KARA-03' });
  }

  order(car: CarState, compound: Compound | null, lap: number, laps: number, wing?: boolean): void {
    if (compound === null) {
      if (!car.box) return;
      const verdict = cancelVerdict(this.committed(car));
      if (!verdict.allowed) return this.announce('pit-refused', car, { reason: verdict.reason, rule: verdict.rule });
      car.box = null;
      return this.announce('pit-cancel', car, { rule: verdict.rule });
    }
    const verdict = this.verdict(car, lap, laps);
    if (!verdict.allowed) return this.announce('pit-refused', car, { reason: verdict.reason, rule: verdict.rule });
    const known = car.box && !car.box.penalty ? car.box : null;
    if (known?.compound === compound && known.lap === lap && known.wing === wing) return;
    // sama zmiana decyzji o skrzydle to nadal ten sam zjazd, więc nikt nie ogłasza go drugi raz
    const same = known?.compound === compound && known.lap === lap;
    car.box = { compound, lap, ...(wing === undefined ? {} : { wing }) };
    if (!same) this.announce('pit-order', car, { reason: compound, lead: lap, rule: verdict.rule });
  }

  /**
   * Zjazd bez decyzji gracza, na przykład z pękniętą oponą: na najbliższym okrążeniu, na którym auto zdąży. Wolne auto
   * zdąży także po ostatniej chwili na zwykłe wezwanie, bo nie hamuje już przed zakrętem. Istniejące wezwanie zostaje,
   * tylko zjazd może być wcześniejszy. Zwraca okrążenie zjazdu albo null, gdy przed metą nie ma już zjazdu.
   */
  summon(car: CarState, compound: Compound, laps: number): number | null {
    if (car.pit || car.finishTime !== null || car.out) return null;
    const lap = Math.max(car.lap, 1);
    const ahead = this.entryOn(lap) - car.distance;
    const slow = car.speed < PIT.slow && ahead > PIT.slowNeeds;
    const next = this.late(car) && !slow ? lap + 1 : lap;
    if (next >= laps) return null;
    // pęknięta opona jest ważniejsza niż kara: tę można odbyć później
    const order = car.box?.penalty ? null : car.box;
    if (order && order.lap <= next) return order.lap;
    const tyre = order?.compound ?? compound;
    car.box = { compound: tyre, lap: next };
    this.announce('pit-order', car, { reason: tyre, lead: next, rule: 'BOX-01' });
    return next;
  }

  /** Czy kierowca jedzie już tylko po to, żeby zjechać. */
  heading(car: CarState): boolean {
    if (!car.box || car.pit || car.finishTime !== null) return false;
    return this.entryOn(car.box.lap) - car.distance < this.lane.settle;
  }

  // ---- wjazd ----

  /** Po ruchu wszystkich aut: kto minął wjazd z ważnym wezwaniem, ten przechodzi do alei. */
  enter(cars: readonly CarState[], laps: number, step: number): void {
    const { lane, track } = this;
    cars.forEach((car, i) => {
      const { box } = car;
      if (!box || car.pit || car.finishTime !== null) return;
      const past = car.distance - this.entryOn(box.lap);
      if (past < 0) return;
      const u = uOf(lane, relative(track, car.distance));
      const w = lane.garages * (car.lateral - along(lane, lane.lateral, u));
      if (!car.trouble && Math.abs(w) < PIT.miss) {
        const shift: Shift = { u0: u, w0: w, u1: u + PIT.settle, w1: 0 };
        car.box = null;
        car.pit = {
          u,
          w,
          slope: 0,
          phase: 'in',
          shift,
          box: this.boxes[i]!,
          compound: box.penalty === 'drive' ? null : box.compound,
          penalty: box.penalty ?? null,
          wing: box.wing ?? null,
          entered: step,
          queued: null,
          limiter: false,
          stop: null,
          holdFor: null,
          place: 1 + cars.filter((c) => c !== car && c.distance > car.distance).length,
        };
        this.announce('pit-entry', car, { reason: box.penalty ?? box.compound, rule: 'BOX-01' });
        return;
      }
      // jeszcze chwila na wyrównanie, a potem wjazd przepada i wezwanie przechodzi na następne okrążenie
      const blocked = box.blocked || this.blocked(car, cars);
      if (past < 30 && !car.trouble) {
        if (blocked && !box.blocked) car.box = { ...box, blocked };
        return;
      }
      const { blocked: _, ...order } = box;
      const next: BoxOrder | null = box.lap + 1 < laps ? { ...order, lap: box.lap + 1 } : null;
      car.box = next;
      // prawdziwy powód: gracz ma wiedzieć, czy przeszkodził rywal, czy zawiodło ustawienie auta
      const why = car.trouble ? PIT_MISS.lost : blocked ? PIT_MISS.blocked : PIT_MISS.wide;
      const reason = next ? `${why}, następna próba za okrążenie` : why;
      this.announce('pit-refused', car, { reason, lead: next ? this.risk(car, next.lap) : 0, rule: 'BOX-02' });
    });
  }

  /** Czy ktoś jedzie obok, dokładnie tam, gdzie jest wjazd. */
  private blocked(car: CarState, cars: readonly CarState[]): boolean {
    const { lane, track } = this;
    return cars.some((o) => {
      if (o === car || o.out || (o.pit && o.pit.u > lane.hiddenFrom)) return false;
      const side = (o.lateral - car.lateral) * lane.side;
      return side > 1 && Math.abs(around(car.distance, o.distance, track.length)) < CAR.length + 3;
    });
  }

  /** Czy opony dotrwają do następnego wjazdu: 0 tak, 1 tylko w tempie Oszczędzaj, 2 raczej nie. */
  private risk(car: CarState, lap: number): 0 | 1 | 2 {
    const need = (this.entryOn(lap) - car.distance) / this.track.length + PIT.tyreReserve;
    if (lapsAt(this.track, car, car.tempo) >= need) return 0;
    return lapsAt(this.track, car, 'save') >= need ? 1 : 2;
  }

  // ---- ruch w alei ----

  /** Nowe położenia wszystkich aut w alei. Niczego jeszcze nie zapisuje. official: Safety Car, gdy jest w ruchu. */
  advance(cars: readonly CarState[], clock: PitClock, official: Traffic | null = null): Map<number, PitMove> {
    const out = new Map<number, PitMove>();
    const traffic = official ? [...cars, official] : cars;
    cars.forEach((car, i) => {
      if (car.pit) out.set(i, this.one(car, i, traffic, clock));
    });
    return out;
  }

  private params(i: number, tempo: Tempo, finished: boolean): TempoParams {
    return scaled(finished ? COOL_DOWN : roadTempo(this.track, tempo), this.entries[i]!.pace);
  }

  private one(car: CarState, i: number, cars: readonly Traffic[], clock: PitClock): PitMove {
    const pit = car.pit!;
    if (pit.phase === 'stop') return this.standing(car, pit, cars, clock);
    const plan = this.route(car, pit, cars);
    return this.drive(car, i, plan, cars, clock);
  }

  /** Stanowisko zajęte przez drugie auto zespołu, które jest przed tym autem. */
  private taken(car: CarState, pit: PitState, cars: readonly Traffic[]): boolean {
    const stall = this.lane.stalls[pit.box]!;
    return cars.some((o) => {
      const p = o.pit;
      if (o === car || !p || p.box !== pit.box) return false;
      if (p.phase === 'stop') return true;
      if (p.phase === 'out') return p.stop !== null && p.u >= stall - 1 && p.u < stall + CAR.length + 1.5;
      return p.compound !== null && (p.u > pit.u || (p.u === pit.u && o.driverId < car.driverId));
    });
  }

  /** Wybór drogi: stanowisko, kolejka albo przejazd. Zwraca stan z nowym torem przejścia. */
  private route(car: CarState, pit: PitState, cars: readonly Traffic[]): PitState {
    if (pit.phase === 'out') return pit;
    const { u, w } = pit;
    const stall = this.lane.stalls[pit.box]!;
    // po mecie nie ma już po co stawać
    if (car.finishTime !== null)
      return { ...pit, phase: 'out', compound: null, shift: { u0: u, w0: w, u1: u + 15, w1: 0 } };
    // przejazd karny nie ma stanowiska: cały czas zostaje na szybkim pasie
    if (!pit.compound) return pit;
    const taken = this.taken(car, pit, cars);
    if (pit.phase === 'queue') {
      if (taken) return pit;
      const u1 = Math.max(stall - PIT.straighten, u + 3);
      return { ...pit, phase: 'in', shift: { u0: u, w0: w, u1, w1: PIT.stall } };
    }
    if (pit.shift.w1 === PIT.stall) return pit;
    if (taken && u >= stall - PIT.queueBack - PIT.queueTurn) {
      const u1 = stall - PIT.queueBack - 1;
      return { ...pit, phase: 'queue', shift: { u0: u, w0: w, u1, w1: PIT.queueSide } };
    }
    if (!taken && u >= stall - this.lane.turnIn)
      return { ...pit, shift: { u0: u, w0: w, u1: stall - PIT.straighten, w1: PIT.stall } };
    return pit;
  }

  /** Gdzie w bok będzie auto, gdy dojedzie do miejsca u. */
  private future(pit: PitState, u: number): number {
    if (pit.phase === 'in' && pit.compound && pit.shift.w1 !== PIT.stall) {
      const stall = this.lane.stalls[pit.box]!;
      const from = stall - this.lane.turnIn;
      if (u > from) return shiftAt({ u0: from, w0: 0, u1: stall - PIT.straighten, w1: PIT.stall }, u);
    }
    return shiftAt(pit.shift, u);
  }

  private drive(car: CarState, i: number, pit: PitState, cars: readonly Traffic[], clock: PitClock): PitMove {
    const { lane } = this;
    const { u } = pit;
    const v = car.speed;
    const stall = lane.stalls[pit.box]!;
    const target = pit.phase === 'queue' ? stall - PIT.queueBack : pit.phase === 'in' && pit.compound ? stall : null;

    const params = this.params(i, car.tempo, car.finishTime !== null);
    const { u: to, w, slope, speed, arrived } = this.glide(car, pit, target, params, cars, clock.parking);
    let { phase, queued, stop } = pit;
    if (arrived) {
      if (phase === 'queue') queued ??= clock.step + 1;
      else {
        phase = 'stop';
        stop = this.plan(car, clock.step + 1);
      }
    }
    const lateral = along(lane, lane.lateral, to) + lane.garages * w;
    const inZone = to >= lane.limitFrom && to <= lane.limitTo;
    return {
      move: {
        distance: this.distanceAt(car, u, to),
        lateral,
        lateralSpeed: speed === 0 ? 0 : (lateral - car.lateral) / DT,
        speed,
        acceleration: speed === 0 ? 0 : (speed - v) / DT,
        held: false,
        heldAt: car.heldAt,
      },
      pit: { ...pit, u: to, w, slope, phase, queued, stop, limiter: inZone },
    };
  }

  /**
   * Jeden krok jazdy wzdłuż alei: ogranicznik, auta z przodu, czerwone światło na końcu i miejsce zatrzymania (target).
   * Tak samo jadą auta kierowców i Safety Car.
   */
  private glide(
    car: Traffic & Pick<CarState, 'acceleration'>,
    pit: PitState,
    target: number | null,
    params: TempoParams,
    cars: readonly Traffic[],
    parking: number | null,
    top = Infinity,
  ): Glide {
    const { lane } = this;
    const { u } = pit;
    const v = car.speed;
    // 1. dozwolona prędkość: aleja, miejsce zatrzymania i auta z przodu
    let allowed = Math.min(top, along(lane, lane.top, u + v * DT));
    if (target !== null) allowed = Math.min(allowed, Math.sqrt(2 * PIT.stopping * Math.max(0, target - u)));
    const light = lane.limitTo + PIT.light;
    if (u < Math.min(light, this.closedTo) && car.driverId !== SAFETY_CAR_ID)
      allowed = Math.min(allowed, Math.sqrt(2 * PIT.stopping * Math.max(0, light - u - 0.5)));
    for (const o of cars) {
      if (o.driverId === car.driverId) continue;
      allowed = Math.min(allowed, o.pit ? this.behind(car, pit, o, o.pit) : this.merging(car, pit, o));
    }
    if (parking !== null) allowed = Math.min(allowed, Math.max(0, v - parking * DT));

    // 2. pedały
    const { accel } = limits(v, 0, params);
    const push = v < lane.limit + 1 ? Math.min(accel, PIT.launch) : accel;
    const eager = Math.min(push, Math.max(car.acceleration, 0) + CAR.throttleRate * DT);
    let speed = clamp(allowed, Math.max(0, v - brakeLimit(v) * DT), v + eager * DT);

    // 3. położenie: droga wzdłuż toru jazdy, więc przy skręcie na stanowisko auto przesuwa się wzdłuż alei wolniej
    const tilt = Math.sqrt(1 + pit.slope * pit.slope);
    let to = u + (((v + speed) / 2) * DT) / tilt;
    const arrived = target !== null && (to >= target - 0.02 || (speed < 0.35 && target - to < 0.1));
    if (arrived) {
      to = target;
      speed = 0;
    }
    return { u: to, w: shiftAt(pit.shift, to), slope: slopeAt(pit.shift, to), speed, arrived };
  }

  /** Safety Car w alei: wyjazd na tor albo powrót na swoje miejsce. */
  escort(car: Traffic & Pick<CarState, 'acceleration'>, cars: readonly Traffic[]): { move: Escorted; pit: PitState } {
    const { lane, parking } = this;
    let pit = car.pit!;
    if (pit.phase === 'in' && pit.shift.w1 === 0 && pit.u >= parking - lane.turnIn)
      pit = { ...pit, shift: { u0: pit.u, w0: pit.w, u1: parking - PIT.straighten, w1: PIT.stall } };
    const target = pit.phase === 'in' ? parking : null;
    const { u, w, slope, speed, arrived } = this.glide(car, pit, target, SAFETY_CAR.params, cars, null, SAFETY_CAR.top);
    const lateral = along(lane, lane.lateral, u) + lane.garages * w;
    return {
      move: {
        distance: this.distanceAt(car, pit.u, u),
        lateral,
        lateralSpeed: speed === 0 ? 0 : (lateral - car.lateral) / DT,
        speed,
        acceleration: speed === 0 ? 0 : (speed - car.speed) / DT,
      },
      pit: { ...pit, u, w, slope, phase: arrived ? 'stop' : pit.phase },
    };
  }

  /** Czy Safety Car może ruszyć ze swojego miejsca, nie zajeżdżając nikomu drogi. */
  mayLeave(car: Traffic, cars: readonly Traffic[]): boolean {
    return this.releaseFor(car.pit!, cars, car) === null;
  }

  /** Stan Safety Cara stojącego na swoim miejscu, ruszającego na tor i wjeżdżającego z toru w miejscu u. */
  escortState(phase: 'stop' | 'in' | 'out', u = this.parking, w: number = PIT.stall): PitState {
    const shift: Shift =
      phase === 'in'
        ? { u0: u, w0: w, u1: u + PIT.settle, w1: 0 }
        : { u0: u + PIT.pullOut, w0: w, u1: u + this.lane.merged, w1: 0 };
    return {
      u,
      w,
      slope: 0,
      phase,
      shift,
      box: -1,
      compound: null,
      penalty: null,
      wing: null,
      entered: 0,
      queued: null,
      limiter: false,
      stop: null,
      holdFor: null,
      place: 0,
    };
  }

  /** Droga auta w wyścigu: pełne okrążenia i miejsce na torze odpowiadające miejscu w alei. */
  private distanceAt(car: Traffic, from: number, to: number): number {
    const { lane, track } = this;
    const laps = Math.round((car.distance - along(lane, lane.s, from)) / track.length);
    return laps * track.length + along(lane, lane.s, to);
  }

  /** Prędkość, z jaką można jechać za innym autem w alei. */
  private behind(car: Traffic, pit: PitState, o: Traffic, other: PitState): number {
    const gap = other.u - pit.u;
    if (gap < 0 || gap > 120 || (gap === 0 && car.driverId < o.driverId)) return Infinity;
    // auto, które rusza ze stanowiska, zaraz będzie na szybkim pasie: nadjeżdżający ustępuje mu od razu
    const leaving = other.phase === 'out' && other.w > 0.5 && other.shift.w1 === 0 && gap > CAR.length;
    const there = leaving || touches((at) => this.future(pit, Math.max(at, pit.u)), other);
    const now = gap < CAR.length + 1.5 && Math.abs(pit.w - other.w) < CLEAR;
    if (!there && !now) return Infinity;
    const free = gap - PIT.gap;
    return free > 0 ? Math.sqrt(o.speed * o.speed + 2 * PIT.closing * free) : Math.max(0, o.speed + free * 2);
  }

  /** Włączanie się do ruchu: auto z alei ustępuje temu, które na torze zajmuje jego miejsce. */
  private merging(car: Traffic, pit: PitState, o: Traffic): number {
    const { lane, track } = this;
    if (pit.u < lane.hiddenTo - 80 || o.trouble) return Infinity;
    const gap = around(car.distance, o.distance, track.length);
    if (gap > 90 || gap < -90) return Infinity;
    const mine = along(lane, lane.lateral, lane.leave);
    const his = sample(track, track.lanes[o.lane].lat, lane.exit);
    if (Math.abs(his - mine) > CLEAR + 0.3 && Math.abs(o.lateral - mine) > CLEAR + 0.3) return Infinity;
    const v = car.speed;
    if (gap > CAR.length + 1) {
      const free = gap - PIT.gap;
      return free > 0 ? Math.sqrt(o.speed * o.speed + 2 * PIT.closing * free) : Math.max(0, o.speed + free * 2);
    }
    if (gap > -CAR.length - 1) return Math.max(o.speed - PIT.yieldSpeed, v - 14 * DT);
    // auto z tyłu dojedzie do wyjazdu razem z tym autem: lepiej odpuścić wcześniej niż jechać bok w bok
    const time = (lane.leave - pit.u) / Math.max(v, 10);
    const then = gap + (o.speed - v) * time;
    return then > -CAR.length - 2 ? v - 5 * DT : Infinity;
  }

  // ---- postój ----

  /** Wybór gracza, a bez niego sam rachunek: czy nowe skrzydło odda do mety więcej, niż kosztuje. */
  private wantsWing(car: CarState): boolean {
    if (!wingBroken(car.damage)) return false;
    return car.pit?.wing ?? wingGain(this.track, this.options.laps, car.damage, Math.max(car.lap, 1), car.tempo) > 0;
  }

  /** Auto czekające na swoim stanowisku na wyjazd w sesji. */
  waiting(i: number, step: number): PitState {
    const u = this.lane.stalls[this.boxes[i]!]!;
    const still: Shift = { u0: u - 1, w0: PIT.stall, u1: u, w1: PIT.stall };
    return {
      ...{ u, w: PIT.stall, slope: 0, phase: 'stop', shift: still, box: this.boxes[i]! },
      ...{ compound: compoundsOn(this.track)[0]!, penalty: null, wing: null, entered: step, queued: null },
      ...{ limiter: true, stop: planWait(step), holdFor: null, place: 0 },
    };
  }

  private plan(car: CarState, at: number): Stop {
    if (this.options.wait) return planWait(at);
    if (car.pit?.penalty) return planPenalty(at, FIA.stopAndGo);
    const visit = car.pits.length;
    const forced = visit === 0 ? this.options.retry[car.driverId] : undefined;
    return planStop({
      at,
      penalty: car.penalty - car.passPenalty,
      wing: this.wantsWing(car),
      key: `${this.options.seed}:${car.driverId}:${visit}`,
      crew: this.options.crew,
      ...(forced === undefined ? {} : { forceRetry: forced }),
    });
  }

  private standing(car: CarState, pit: PitState, cars: readonly Traffic[], clock: PitClock): PitMove {
    const move: Move = {
      distance: car.distance,
      lateral: car.lateral,
      lateralSpeed: 0,
      speed: 0,
      acceleration: 0,
      held: false,
      heldAt: car.heldAt,
    };
    const stop = pit.stop!;
    if (clock.step + 1 < stop.ready) return { move, pit };
    const blocker = this.releaseFor(pit, cars, car);
    if (blocker !== null) return { move, pit: pit.holdFor === blocker ? pit : { ...pit, holdFor: blocker } };
    const shift: Shift = { u0: pit.u + PIT.pullOut, w0: pit.w, u1: pit.u + this.lane.merged, w1: 0 };
    return { move, pit: { ...pit, phase: 'out', holdFor: null, shift, stop: { ...stop, release: clock.step + 1 } } };
  }

  /** Auto, przez które nie wolno jeszcze ruszyć, albo null, gdy droga jest wolna. */
  private releaseFor(pit: PitState, cars: readonly Traffic[], car: Traffic): string | null {
    const { lane } = this;
    const shift: Shift = { u0: pit.u + PIT.pullOut, w0: pit.w, u1: pit.u + this.lane.merged, w1: 0 };
    let blocker: string | null = null;
    let closest = Infinity;
    for (const o of cars) {
      const p = o.pit;
      if (o === car || !p || p.phase === 'stop') continue;
      const gap = pit.u - p.u;
      const ahead = gap < 0;
      if (ahead && -gap > this.lane.merged + CAR.length) continue;
      const stands = p.phase === 'queue';
      // auto, które zatrzyma się przed tym stanowiskiem albo na nim, nikomu nie zagraża
      const stops = p.phase !== 'out' && p.compound !== null && lane.stalls[p.box]! <= pit.u;
      const waits = stands && lane.stalls[p.box]! - PIT.queueBack <= pit.u;
      if (!ahead && (stops || waits)) continue;
      const blocked = ahead && stands && touches((at) => shiftAt(shift, at), p);
      // auto z tyłu jedzie najwyżej z prędkością ogranicznika; tyle odrobi, zanim to auto się rozpędzi
      const top = lane.limit;
      const slack = top - Math.min(o.speed, top);
      const closing = (top * top - slack * slack) / (2 * PIT.launch * 0.9);
      const needed = ahead ? 0 : CAR.length + PIT.releaseMargin + closing;
      const beside = ahead && !stands && -gap < CAR.length + 1 && p.w < PIT.stall - CLEAR;
      const verdict = releaseVerdict({ gap: beside ? -1 : ahead ? Infinity : gap, needed, blocked });
      if (verdict.allowed || Math.abs(gap) >= closest) continue;
      closest = Math.abs(gap);
      blocker = o.driverId;
    }
    return blocker;
  }

  // ---- skutki ----

  /**
   * Po zapisaniu nowych położeń: zdarzenia, odbycie kary, zmiana opon i powrót na tor. Zwraca auta, które właśnie
   * oddano zwykłemu kierowcy.
   */
  settle(
    cars: readonly CarState[],
    before: ReadonlyArray<PitState | null>,
    step: number,
    effects: {
      serve(i: number): void;
      passed(i: number): void;
      fit(i: number, compound: Compound): void;
      wing(i: number): void;
    },
  ): number[] {
    const back: number[] = [];
    const now = step + 1;
    cars.forEach((car, i) => {
      const { pit } = car;
      const old = before[i];
      if (!pit || !old) return;
      if (pit.limiter !== old.limiter) this.announce(pit.limiter ? 'pit-limit' : 'pit-free', car, { rule: 'BOX-03' });
      if (pit.queued !== null && old.queued === null) this.announce('pit-queue', car, { rule: 'BOX-01' });
      const { stop } = pit;
      if (stop && !old.stop) {
        this.announce('pit-stop', car, { reason: pit.penalty ?? pit.compound!, rule: 'BOX-01' });
        if (stop.penalty) this.announce('pit-penalty', car, { lead: stop.penalty * DT, rule: 'KARA-02' });
      }
      if (stop && now === stop.service && pit.penalty) effects.passed(i);
      else if (stop && now === stop.service) {
        if (stop.penalty) effects.serve(i);
        this.announce('pit-service', car, { reason: pit.compound!, rule: 'BOX-01' });
      }
      if (stop && now === Math.max(...stop.wheels.map((w) => w.done))) effects.fit(i, pit.compound!);
      if (stop?.nose && now === stop.nose.on[1]) effects.wing(i);
      if (pit.holdFor && !old.holdFor) this.announce('pit-hold', car, { rivalId: pit.holdFor, rule: 'BOX-09' });
      if (stop?.release && !old.stop?.release) this.announce('pit-release', car, { rule: 'BOX-09' });
      if (pit.u < this.lane.leave) return;
      if (pit.penalty === 'drive') effects.passed(i);
      const record = this.record(car, i, pit, cars, now);
      car.pits = [...car.pits, record];
      car.pit = null;
      this.announce('pit-exit', car, { lead: record.loss, reason: record.compound ?? '', rule: 'BOX-01' });
      back.push(i);
    });
    return back;
  }

  private record(car: CarState, i: number, pit: PitState, cars: readonly CarState[], now: number): PitRecord {
    const { stop } = pit;
    const release = stop?.release ?? 0;
    const lane = (now - pit.entered) * DT;
    const from = car.distance - (along(this.lane, this.lane.s, pit.u) - along(this.lane, this.lane.s, this.lane.enter));
    return {
      lap: Math.floor(from / this.track.length) + 1,
      compound: stop && !pit.penalty ? pit.compound : null,
      entered: pit.entered,
      left: now,
      service: stop ? (stop.ready - stop.service) * DT : 0,
      penalty: stop ? stop.penalty * DT : 0,
      hold: stop ? (release - stop.ready) * DT : 0,
      queue: pit.queued !== null && stop ? (stop.at - pit.queued) * DT : 0,
      standing: stop ? (release - stop.at) * DT : 0,
      lane,
      loss: lane - this.roadTime(i, car.tempo, this.neutral),
      placeBefore: pit.place,
      placeAfter: 1 + cars.filter((c) => c !== car && c.distance > car.distance).length,
      retry: stop?.wheels.some((w) => w.retry !== null) ?? false,
      pass: pit.penalty,
      wing: stop?.nose != null,
    };
  }

  // ---- wzorce do prognozy ----

  /** Ile sekund auto jechałoby torem między wjazdem a wyjazdem. neutral: razem ze stawką podczas neutralizacji. */
  roadTime(i: number, tempo: Tempo, neutral = false): number {
    const { track, lane } = this;
    const clock = lapClock(track, neutral ? roadTempo(track, 'save') : this.params(i, tempo, false));
    return secondsBetween(track, clock, lane.entry - track.length, lane.exit) / (neutral ? NEUTRAL.vsc : 1);
  }

  /** Ile sekund samotne auto spędza w alei, nie licząc postoju: z zatrzymaniem na swoim stanowisku albo bez niego. */
  laneTime(i: number, tempo: Tempo, stops = true): number {
    const key = `${i}:${tempo}:${stops}`;
    const known = this.solo.get(key);
    if (known !== undefined) return known;
    const { track, lane } = this;
    const u = lane.enter;
    const shift: Shift = { u0: u, w0: 0, u1: u + PIT.settle, w1: 0 };
    const pit: PitState = {
      u,
      w: 0,
      slope: 0,
      phase: 'in',
      shift,
      box: this.boxes[i]!,
      compound: stops ? compoundsOn(track)[0]! : null,
      penalty: stops ? null : 'drive',
      wing: null,
      entered: 0,
      queued: null,
      limiter: false,
      stop: null,
      holdFor: null,
      place: 1,
    };
    const speed = speedAt(track, lapClock(track, this.params(i, tempo, false)), lane.entry);
    const car = {
      driverId: this.entries[i]!.driverId,
      distance: lane.entry,
      lateral: 0,
      speed,
      acceleration: 0,
      tempo,
      finishTime: null,
      heldAt: 0,
      penalty: 0,
      passPenalty: 0,
      damage: INTACT,
      pits: [],
      stops: null,
      pit,
    } as unknown as CarState;
    let step = 0;
    let stood = 0;
    for (; step < 60 * 180 && car.pit!.u < lane.leave; step++) {
      const next = this.one(car, i, [car], { step, time: 0, parking: null });
      Object.assign(car, next.move);
      if (car.pit!.phase === 'stop') stood++;
      car.pit = next.pit;
    }
    const seconds = (step - stood) * DT;
    this.solo.set(key, seconds);
    return seconds;
  }
}
