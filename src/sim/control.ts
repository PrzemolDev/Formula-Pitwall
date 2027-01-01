/**
 * Dyrekcja wyścigu po wypadku: sama ocenia zagrożenie, ogłasza VSC albo wysyła Safety Car, czeka na służby i wznawia
 * wyścig. Żaden gracz nie ma na to wpływu. Punkty zagrożenia liczą czyste funkcje z rules/control.ts.
 * Cały stan jest zwykłym obiektem, więc przechodzi przez sieć i zapis bez żadnego tłumaczenia.
 */
import { assess, safetyCarVerdict, type Assessment } from '../rules/control.ts';
import { FIA, GAME } from '../rules/fia2025.ts';
import { clamp } from './motion.ts';
import { nextLuck, lockSeed } from './locks.ts';
import { textMark } from './mark.ts';
import type { Announce } from './officials.ts';
import { CAR, DT, NEUTRAL, SAFETY_CAR } from './params.ts';
import { lapClock, secondsBetween, speedAt } from './pit/clock.ts';
import type { PitSystem } from './pit/system.ts';
import { roadTempo } from './profile.ts';
import { asTraffic, escortMove, seenSafetyCar, type Obstacle, type SafetyCarState } from './safety-car.ts';
import { around, SAFETY_CAR_ID, type Seen } from './seen.ts';
import { halfAt, mod, sample, type Track } from './track.ts';
import type { CarState } from './types.ts';

/**
 * none: zwykły wyścig (najwyżej z żółtą flagą), vsc i vsc-ending: wirtualny Safety Car i zapowiedź jego końca,
 * sc: Safety Car wezwany albo na torze, sc-in: zjeżdża na końcu tego okrążenia, a potem lider prowadzi stawkę do linii,
 * restart: zielona flaga, ale nie wszyscy minęli jeszcze linię, więc oni nadal nie wyprzedzają.
 */
export interface Escort {
  readonly place: 'far' | 'near' | 'in';
  /** Cała stawka jest już razem. */
  readonly formed: boolean;
  /** Safety Car zjechał do alei. */
  readonly away: boolean;
  readonly gone: boolean;
  readonly free: boolean;
}

export type ControlPhase = 'none' | 'vsc' | 'vsc-ending' | 'sc' | 'sc-in' | 'restart';

/** Rozbite auto, które czeka na torze na służby. */
export interface Hazard {
  readonly driverId: string;
  readonly corner: string;
  /** Kiedy się zatrzymało. */
  readonly since: number;
  /** Decyzja dyrekcji albo null, dopóki ją podejmuje. */
  readonly ruling: Assessment | null;
  /** Kiedy służby skończą; null, gdy czekają, aż stawka zbierze się za Safety Carem. */
  readonly clearAt: number | null;
}

export interface ControlState {
  phase: ControlPhase;
  since: number;
  /** Zapowiedziana chwila zielonej flagi po VSC. */
  green: number | null;
  /** Udział wzorcowej prędkości, który obowiązuje teraz wszystkich. */
  pace: number;
  hazards: Hazard[];
  /** Auta, którym nie wolno jeszcze wyprzedzać. */
  held: boolean[];
  /** Droga lidera na linii, od której znów się ścigamy, i droga, od której wolno mu przyspieszyć. */
  line: number | null;
  gone: boolean;
  /** Kiedy stawka zebrała się za Safety Carem. */
  formed: number | null;
  /** Droga Safety Cara w chwili, gdy lider do niego dojechał. */
  caughtAt: number | null;
  safetyCar: SafetyCarState | null;
  /** Ile razy wyścig był neutralizowany. */
  count: number;
}

/** Co neutralizacja nakazuje jednemu autu. pace: udział wzorcowej prędkości albo null, gdy wolno jechać swoim tempem. */
export interface Neutral {
  readonly pace: number | null;
  /** Stawka jedzie już w kolejce za Safety Carem i nie zapowiedziano jego zjazdu. */
  readonly column?: boolean;
}

/** Ile kroków pamięta Safety Car na obrazie toru, tak samo jak inne auta. */
const TRAIL = 19;

export class RaceControl {
  state: ControlState;
  private readonly track: Track;
  private readonly pits: PitSystem | null;
  private readonly laps: number;
  private readonly seed: number;
  private readonly announce: Announce;
  private lead = Infinity;
  /** Trening i kwalifikacje: po wypadku świeci tylko żółta flaga, bo nie ma stawki do zebrania. */
  local = false;

  constructor(track: Track, pits: PitSystem | null, cars: number, laps: number, seed: number, announce: Announce) {
    this.track = track;
    this.pits = pits;
    this.laps = laps;
    this.seed = seed;
    this.announce = announce;
    this.state = {
      phase: 'none',
      since: 0,
      green: null,
      pace: NEUTRAL.from,
      hazards: [],
      held: Array.from({ length: cars }, () => false),
      line: null,
      gone: false,
      formed: null,
      caughtAt: null,
      safetyCar: pits && {
        driverId: SAFETY_CAR_ID,
        ...this.parked(pits),
        lateralSpeed: 0,
        speed: 0,
        acceleration: 0,
        lane: 0,
        trouble: null,
        waving: false,
        trail: [],
      },
      count: 0,
    };
  }

  private parked(pits: PitSystem): Pick<SafetyCarState, 'distance' | 'lateral' | 'pit'> {
    const { lane } = pits;
    const at = Math.round(pits.parking);
    const pit = pits.escortState('stop', at);
    return { distance: mod(lane.s[at]!, this.track.length), lateral: lane.lateral[at]! + lane.garages * pit.w, pit };
  }

  // ---- stan do zapisu i sieci ----

  save(): ControlState {
    return JSON.parse(JSON.stringify(this.state)) as ControlState;
  }
  load(state: ControlState): void {
    this.state = JSON.parse(JSON.stringify(state)) as ControlState;
  }
  mark(): number {
    return textMark(JSON.stringify(this.state));
  }

  // ---- pytania wyścigu ----

  /** Wyścig jest zneutralizowany: nie działa DRS i nikt nie atakuje. */
  get neutral(): boolean {
    const { phase } = this.state;
    return phase !== 'none' && phase !== 'restart';
  }

  /** Safety Car jest na torze, a nie w alei. */
  get onTrack(): boolean {
    return this.state.safetyCar !== null && this.state.safetyCar.pit === null;
  }

  /**
   * Czy zjazd na końcu tego okrążenia wypadnie jeszcze podczas neutralizacji, a więc będzie tani. way: metry do wjazdu.
   */
  cheapStop(way: number, time: number): boolean {
    const { phase, hazards, pace } = this.state;
    if (phase === 'sc') return true;
    if (phase !== 'vsc') return false;
    const until = Math.max(...hazards.map((h) => h.clearAt ?? 0)) + FIA.vscEnding[0];
    return time + way / (NEUTRAL.pitRun * pace) < until;
  }

  /** Nakaz dla jednego auta w tym kroku. */
  order(i: number, car: CarState, leader: CarState | null): Neutral | null {
    const { phase, pace, held, gone } = this.state;
    if (phase === 'none' || car.finishTime !== null) return null;
    if (phase === 'restart') return held[i] ? { pace: null } : null;
    if (phase !== 'sc-in' || this.onTrack)
      return { pace, column: phase === 'sc' && this.onTrack && this.state.caughtAt !== null };
    if (!held[i]) return null;
    if (gone) return { pace: null };
    return { pace: car === leader ? Math.min(pace, SAFETY_CAR.hold) : pace };
  }

  /** Safety Car, gdy widać go z toru. */
  seen(): Seen | null {
    const sc = this.state.safetyCar;
    const { phase } = this.state;
    if (!sc || (phase === 'none' && sc.pit?.phase === 'stop')) return null;
    if (sc.pit) {
      const { hiddenFrom, hiddenTo } = this.pits!.lane;
      if (sc.pit.phase === 'stop' || (sc.pit.u > hiddenFrom && sc.pit.u < hiddenTo)) return null;
    }
    return seenSafetyCar(sc, this.pits!.lane.side);
  }

  // ---- ruch Safety Cara ----

  /**
   * Pierwsze auto wyścigu, które jedzie torem i może prowadzić stawkę. inLane: licząc także auta w alei.
   */
  leader(cars: readonly CarState[], inLane = false): CarState | null {
    let best: CarState | null = null;
    for (const c of cars) {
      if (c.out || c.burst || (c.pit && !inLane) || c.finishTime !== null || c.lap === 0) continue;
      if (!best || c.distance > best.distance || (c.distance === best.distance && c.driverId < best.driverId)) best = c;
    }
    return best;
  }

  /** Jeden krok Safety Cara. Liczony przed ruchem aut, z tego samego obrazu toru. */
  drive(cars: readonly CarState[], time: number): SafetyCarState | null {
    const { safetyCar: sc, phase } = this.state;
    const { pits } = this;
    if (!sc || !pits) return null;
    const lane = pits.lane;
    pits.closedTo = this.closedTo(cars);
    pits.neutral = this.neutral;
    if (sc.pit?.phase === 'stop') {
      if (phase !== 'sc' || !this.timeToLeave(cars, sc, time)) return sc;
      return { ...sc, pit: pits.escortState('out') };
    }
    const trail = [{ distance: sc.distance, speed: sc.speed, acceleration: sc.acceleration }, ...sc.trail];
    if (trail.length > TRAIL) trail.pop();
    if (sc.pit) {
      const { move, pit } = pits.escort(asTraffic(sc) as never, cars);
      if (pit.phase === 'out' && pit.u >= lane.leave) return { ...sc, ...move, pit: null, trail };
      return { ...sc, ...move, pit, trail };
    }
    const next = this.nextBehind(cars, sc);
    const leader = this.leader(cars);
    const near = next !== null && next.gap < 180;
    const beside = cars.some((c) => !this.away(c) && Math.abs(around(sc.distance, c.distance, this.track.length)) < 14);
    const waving =
      phase === 'sc' && this.state.caughtAt === null && near && next.car !== leader ? true : sc.waving && beside;
    const toEntry = mod(lane.entry - sc.distance, this.track.length);
    const entering = this.homeward && toEntry < lane.hug;
    const { alone, gathering, leading } = SAFETY_CAR;
    const { formed, caughtAt } = this.state;
    const pace = phase === 'sc-in' || formed !== null ? leading : caughtAt !== null ? gathering : alone;
    const move = escortMove(
      this.track,
      sc,
      { pace, waving, pit: entering ? lane.side : 0, side: lane.side },
      this.obstacles(cars),
    );
    const moved: SafetyCarState = { ...sc, ...move, waving, trail };
    // wjazd liczy się tylko w kroku, w którym Safety Car go mija
    const past = around(lane.entry, moved.distance, this.track.length);
    if (!this.homeward || past < 0 || past > 40 || around(lane.entry, sc.distance, this.track.length) >= 0)
      return moved;
    // zjazd: od tego miejsca prowadzi go aleja
    const u = lane.enter;
    const w = lane.garages * (moved.lateral - lane.lateral[u]!);
    return { ...moved, waving: false, pit: pits.escortState('in', u, w) };
  }

  /** Safety Car ma zjechać przy najbliższym wjeździe do alei. */
  private get homeward(): boolean {
    return this.state.phase === 'sc-in' || this.lead >= this.laps;
  }

  private away(c: CarState): boolean {
    return c.pit !== null || c.out !== null || c.finishTime !== null;
  }

  private obstacles(cars: readonly CarState[]): Obstacle[] {
    // także zdrowe auto, które utknęło i stoi
    return cars.filter((c) => !c.out?.cleared && !c.pit && (c.out || c.burst || c.trouble || c.speed < 1));
  }

  /** Najbliższe jadące auto za Safety Carem i odległość do niego (m). */
  private nextBehind(cars: readonly CarState[], sc: SafetyCarState): { car: CarState; gap: number } | null {
    let best: { car: CarState; gap: number } | null = null;
    for (const car of cars) {
      if (this.away(car) || car.burst || car.trouble) continue;
      const gap = mod(sc.distance - car.distance, this.track.length);
      if (!best || gap < best.gap) best = { car, gap };
    }
    return best;
  }

  /** Zwarta kolejka za Safety Carem: odległość do ostatniego auta i czy są w niej wszyscy. */
  private queue(cars: readonly CarState[], sc: SafetyCarState): { readonly tail: number; readonly all: boolean } {
    const gaps = cars
      .filter((c) => !this.away(c) && !c.burst && !c.trouble)
      .map((c) => mod(sc.distance - c.distance, this.track.length))
      .sort((a, b) => a - b);
    let tail = 0;
    for (const gap of gaps) {
      if (gap - tail > SAFETY_CAR.caught) return { tail, all: false };
      tail = gap;
    }
    return { tail, all: gaps.length > 0 };
  }

  /**
   * Miejsce auta w kolejce za Safety Carem, dla radia: far daleko, near dojeżdża do jej końca, in jedzie w niej. Tylko
   * odczyt, nie zmienia wyścigu. gone: lider już ruszył po zjeździe Safety Cara, free: temu autu wolno znów wyprzedzać.
   */
  escort(cars: readonly CarState[], car: CarState): Escort | null {
    const { phase, safetyCar: sc, held, gone, formed } = this.state;
    if (phase !== 'sc' && phase !== 'sc-in' && phase !== 'restart') return null;
    const { tail } = sc && this.onTrack ? this.queue(cars, sc) : { tail: 0 };
    const back = sc ? mod(sc.distance - car.distance, this.track.length) : 0;
    const place =
      !this.onTrack || car.pit ? 'far' : back <= tail ? 'in' : back < tail + SAFETY_CAR.near ? 'near' : 'far';
    return {
      place,
      formed: formed !== null,
      away: phase !== 'sc' && !this.onTrack,
      gone,
      free: !held[cars.indexOf(car)],
    };
  }

  /** Światło na końcu alei: czerwone, gdy Safety Car rusza, zbliża się do wjazdu albo prowadzi stawkę obok wyjazdu. */
  private closedTo(cars: readonly CarState[]): number {
    const sc = this.state.safetyCar!;
    if (this.state.phase === 'none') return 0;
    if (sc.pit) return sc.pit.phase === 'out' ? sc.pit.u : 0;
    const { lane } = this.pits!;
    const { length } = this.track;
    const from = mod(lane.entry - SAFETY_CAR.closeBefore, length);
    const past = mod(sc.distance - from, length);
    const stretch = mod(lane.exit - from, length);
    // zjeżdżający Safety Car nikomu nie zajeżdża drogi z toru
    if (this.homeward && past < stretch) return 0;
    return past < stretch + this.queue(cars, sc).tail + CAR.length ? Infinity : 0;
  }

  /** Czas samego Safety Cara od ruszenia do wyjazdu na tor. */
  private outTime(): number {
    const { lane, parking } = this.pits!;
    let time = 0;
    let v = 0;
    for (let u = parking; u < lane.leave; u += Math.max(v, 1) * 0.1) {
      v = Math.min(v + 8 * 0.1, lane.top[Math.min(Math.floor(u), lane.n - 1)]!, SAFETY_CAR.top);
      time += 0.1;
    }
    return time;
  }

  /**
   * Safety Car rusza tak, żeby wyjechać tuż przed liderem i nie wpuścić przed niego nikogo bez potrzeby. Gdy lider jest
   * akurat w boksie, wyjeżdża od razu, a lider ustawia się za nim. Wyjątek: ktoś na torze zaraz minie wyjazd i sam
   * zostanie liderem. Wtedy Safety Car czeka na niego, bo inaczej nowy lider goniłby go przez całe okrążenie. Tak samo
   * jest, gdy lider dopiero zjeżdża: Safety Car wyjeżdża przed tym, kto po jego zjeździe poprowadzi.
   * Po długim czekaniu rusza przy pierwszej okazji.
   */
  private timeToLeave(cars: readonly CarState[], sc: SafetyCarState, time: number): boolean {
    const leader = this.leader(cars, true);
    if (!leader || leader.trouble || !this.pits!.mayLeave(asTraffic(sc), cars)) return false;
    if (time - this.state.since > SAFETY_CAR.longest) return true;
    const [least, most] = SAFETY_CAR.ahead;
    const early = (car: CarState): number => this.untilExit(car) - this.outTime();
    const calling = (car: CarState): boolean => car.box?.lap === car.lap;
    if (leader.pit || calling(leader)) {
      const next = this.leader(
        cars.filter((c) => !c.pit && !calling(c)),
        true,
      );
      const taking = next !== null && leader.distance - next.distance < SAFETY_CAR.overtaken;
      if (!leader.pit) return taking && early(next) >= least && early(next) <= most;
      if (taking && early(next) < least) return false;
      return leader.pit.u < sc.pit!.u - 2 * CAR.length;
    }
    return early(leader) >= least && early(leader) <= most;
  }

  // ---- decyzje ----

  /**
   * Raz na krok, po wszystkich ruchach. Zwraca auta, które służby właśnie zabrały z toru.
   */
  update(cars: readonly CarState[], time: number): string[] {
    const { state } = this;
    const leader = this.leader(cars);
    this.lead = Math.max(...cars.map((c) => (c.out ? 0 : c.lap)));
    this.notice(cars, time);
    this.decide(cars, leader, time);
    this.steer();
    const cleared = this.clear(cars, time);
    // po zwycięzcy wyścigu już się nie wznawia: reszta dojeżdża do mety bez wyprzedzania
    if (cars.some((c) => c.finishTime !== null)) {
      // Safety Car nie zbierze już stawki, więc służby nie mają na co czekać
      this.startWork(time);
      if (state.phase !== 'none' && cars.every((c) => c.finishTime !== null || c.out)) this.end(time);
      return cleared;
    }
    if (state.phase === 'vsc' || state.phase === 'vsc-ending') this.virtual(cars, time);
    else if (state.phase === 'sc' || state.phase === 'sc-in') this.escorted(cars, leader, time);
    else if (
      state.phase === 'restart' &&
      !cars.some((c, i) => state.held[i] && !c.out && !c.burst && c.finishTime === null)
    )
      this.end(time);
    return cleared;
  }

  /** Nowe rozbite auta, które już się zatrzymały. */
  private notice(cars: readonly CarState[], time: number): void {
    const { hazards } = this.state;
    for (const c of cars) {
      if (!c.out || c.out.cleared || c.speed > 0 || hazards.some((h) => h.driverId === c.driverId)) continue;
      hazards.push({ driverId: c.driverId, corner: c.out.corner, since: time, ruling: null, clearAt: null });
    }
  }

  private assessment(car: CarState, cars: readonly CarState[]): Assessment {
    const { track } = this;
    const at = car.distance;
    let coming = 0;
    let running = 0;
    for (const c of cars) {
      if (this.away(c)) continue;
      running++;
      const way = mod(at - c.distance, track.length);
      if (way < Math.max(c.speed, 20) * GAME.hazard.soon) coming++;
    }
    return assess({
      outside: Math.abs(car.lateral) - halfAt(track, car.distance),
      toLine: Math.abs(car.lateral - sample(track, track.lineLat, at)),
      speed: speedAt(track, lapClock(track, roadTempo(track, 'normal')), at),
      hit: car.out!.hit,
      coming,
      running,
      others: this.state.hazards.filter((h) => h.driverId !== car.driverId).length,
    });
  }

  private decide(cars: readonly CarState[], leader: CarState | null, time: number): void {
    const { state } = this;
    state.hazards.forEach((h, k) => {
      if (h.ruling || time - h.since < GAME.decision) return;
      const car = cars.find((c) => c.driverId === h.driverId)!;
      let ruling = this.assessment(car, cars);
      // po wypadku ze scenariusza Safety Car wyjeżdża zawsze
      const staged = car.trouble?.cause === 'crash' && this.pits !== null;
      if (staged) ruling = { ...ruling, response: 'sc' };
      else if (ruling.response === 'sc' && state.phase !== 'sc') {
        // okrążenie, na którym lider minie wyjazd z alei i dojedzie do Safety Cara
        const pickUp = this.pickUp(leader);
        const verdict = safetyCarVerdict({ lane: this.pits !== null, pickUp, laps: this.laps });
        const back = state.phase === 'sc-in' && !this.onTrack && state.safetyCar?.pit?.phase !== 'stop';
        if (!verdict.allowed || back) ruling = { ...ruling, response: 'vsc' };
      }
      if (this.local || !leader || cars.some((c) => c.finishTime !== null)) ruling = { ...ruling, response: 'yellow' };
      const { response } = ruling;
      const work = response === 'yellow' ? NEUTRAL.yellowWork : NEUTRAL.vscWork;
      const escorted = state.phase === 'sc' || (state.phase === 'sc-in' && this.onTrack);
      const waits = response !== 'yellow' && (response === 'sc' || escorted);
      state.hazards[k] = { ...h, ruling, clearAt: waits ? null : time + work };
      const about = { lead: ruling.points, reason: ruling.reason, corner: h.corner };
      if (response === 'yellow') this.announce('hazard', car, { ...about, rule: 'FLAG-02' });
      else if (escorted) {
        // kolejny wypadek przed zjazdem: Safety Car zostaje na torze
        if (state.phase === 'sc-in') this.enter('sc', time);
        state.formed = null;
        this.announce('sc-stays', car, { ...about, rule: 'SC-11' });
      } else if (response === 'sc') {
        this.enter('sc', time);
        this.announce('sc', car, { ...about, rule: 'SC-01' });
      } else if (state.phase !== 'vsc') {
        this.enter('vsc', time);
        this.announce('vsc', car, { ...about, rule: 'VSC-01' });
      }
    });
  }

  /** Okrążenie, na którym lider dojedzie do Safety Cara, jeśli ten ruszy przy najbliższej okazji. */
  private pickUp(leader: CarState | null): number {
    if (!leader || !this.pits) return this.laps;
    const { exit } = this.pits.lane;
    const inTime = this.untilExit(leader) - this.outTime() >= SAFETY_CAR.ahead[0];
    // przed wyjazdem z alei lider jest jeszcze na początku swojego okrążenia
    const early = mod(leader.distance, this.track.length) < exit;
    return leader.lap + (early ? 0 : 1) + (inTime ? 0 : 1);
  }

  /** Za ile sekund lider minie wyjazd z alei, jadąc tempem neutralizacji. */
  private untilExit(leader: CarState): number {
    const { track } = this;
    const to = leader.distance + mod(this.pits!.lane.exit - leader.distance, track.length);
    return secondsBetween(track, lapClock(track, roadTempo(track, 'save')), leader.distance, to) / NEUTRAL.chase;
  }

  private enter(phase: 'vsc' | 'sc', time: number): void {
    const { state } = this;
    if (state.phase === 'none' || state.phase === 'restart') {
      state.count++;
      state.pace = NEUTRAL.from;
    }
    state.phase = phase;
    state.since = time;
    state.green = state.line = state.formed = null;
    if (!this.onTrack) state.caughtAt = null;
    state.gone = false;
    state.held.fill(true);
  }

  private end(time: number): void {
    const { state } = this;
    state.phase = 'none';
    state.since = time;
    state.green = state.line = state.formed = state.caughtAt = null;
    state.gone = false;
    state.held.fill(false);
  }

  /** Wspólne tempo zmienia się płynnie i dla wszystkich tak samo. */
  private steer(): void {
    const { state } = this;
    if (!this.neutral) return;
    const wanted = state.phase === 'vsc' || state.phase === 'vsc-ending' ? NEUTRAL.vsc : NEUTRAL.chase;
    state.pace += clamp(wanted - state.pace, -NEUTRAL.ramp * DT, NEUTRAL.ramp * DT);
  }

  private clear(cars: readonly CarState[], time: number): string[] {
    const { state } = this;
    if (!state.hazards.length) return [];
    const done = state.hazards.filter((h) => h.clearAt !== null && time >= h.clearAt).map((h) => h.driverId);
    if (!done.length) return done;
    for (const { driverId, corner } of state.hazards)
      if (done.includes(driverId))
        this.announce(
          'cleared',
          cars.find((c) => c.driverId === driverId)!,
          { corner },
        );
    state.hazards = state.hazards.filter((h) => !done.includes(h.driverId));
    return done;
  }

  /** Służby, które czekały na zebraną stawkę, ruszają pod samą flagą. */
  private startWork(time: number, work: number = NEUTRAL.vscWork): void {
    const { state } = this;
    if (!state.hazards.some((h) => h.ruling && h.clearAt === null)) return;
    state.hazards = state.hazards.map((h) => (h.ruling ? { ...h, clearAt: h.clearAt ?? time + work } : h));
  }

  private virtual(cars: readonly CarState[], time: number): void {
    const { state } = this;
    const car = this.leader(cars) ?? cars[0]!;
    if (state.phase === 'vsc') {
      if (state.hazards.some((h) => h.ruling?.response !== 'yellow')) return;
      const [least, most] = FIA.vscEnding;
      const luck = nextLuck(lockSeed(this.seed, `vsc${state.count}`)) / 4294967296;
      state.phase = 'vsc-ending';
      state.green = time + least + (most - least) * luck;
      return this.announce('vsc-ending', car, { rule: 'VSC-05' });
    }
    if (time < state.green!) return;
    this.end(time);
    this.announce('vsc-end', car, { rule: 'VSC-05' });
  }

  private escorted(cars: readonly CarState[], leader: CarState | null, time: number): void {
    const { state, track } = this;
    const sc = state.safetyCar!;
    const { lane } = this.pits!;
    if (state.phase === 'sc') {
      if (sc.pit?.phase === 'stop') {
        // lider zaczyna ostatnie okrążenie, a Safety Car jeszcze nie wyjechał: wystarczy VSC
        if (this.lead < this.laps) return;
        state.phase = 'vsc';
        this.startWork(time);
        return this.announce('vsc', leader ?? cars[0]!, { rule: 'SC-14', reason: 'za mało okrążeń do mety' });
      }
      if (sc.pit) return;
      if (state.caughtAt === null) {
        const next = this.nextBehind(cars, sc);
        if (!next || next.car !== leader || next.gap > SAFETY_CAR.caught) return;
        state.caughtAt = sc.distance;
        this.announce('sc-led', next.car, { rule: 'SC-03' });
      }
      const led = (sc.distance - state.caughtAt) / track.length;
      if (state.formed === null && (this.queue(cars, sc).all || led > NEUTRAL.patience)) {
        state.formed = time;
      }
      // służby wychodzą za zebraną stawką, a na spóźnionych czekają krótko: inaczej jedno auto daleko z tyłu
      // potrafi kosztować wszystkich całe okrążenie
      if (state.formed !== null || led > NEUTRAL.workAfter) this.startWork(time, NEUTRAL.scWork);
      if (state.formed === null) return;
      const way = mod(lane.entry - sc.distance, track.length);
      // tor będzie wolny, zanim Safety Car dojedzie do alei: czekanie jeszcze całe okrążenie nic by nie dało
      const ready = time + way / SAFETY_CAR.top - SAFETY_CAR.spare;
      if (state.hazards.some((h) => h.ruling?.response !== 'yellow' && (h.clearAt ?? Infinity) > ready)) return;
      if (!leader || way < SAFETY_CAR.notice) return;
      // zapowiedź dopiero w drugiej części okrążenia: do tej chwili stawka jedzie w kolejce i może dogrzewać opony
      if (way > SAFETY_CAR.early * track.length) return;
      // okrążenie, na którego końcu Safety Car minie wjazd do alei; na ostatnim już się nie wznawia
      const lap =
        Math.floor((leader.distance + mod(sc.distance - leader.distance, track.length) + way) / track.length) + 1;
      if (lap >= this.laps) return;
      state.phase = 'sc-in';
      return this.announce('sc-in', leader, { rule: 'SC-11', lead: lap });
    }
    if (this.onTrack || !leader) return;
    // Safety Car jest w alei: lider prowadzi stawkę do linii i sam wybiera chwilę, w której rusza
    const way = mod(-leader.distance, track.length);
    state.line ??= leader.distance + way;
    const total = track.length - lane.entry;
    if (!state.gone && state.line - leader.distance <= total * (1 - SAFETY_CAR.go[leader.tempo])) state.gone = true;
    if (leader.distance < state.line) return;
    state.phase = 'restart';
    state.since = time;
    this.announce('sc-end', leader, { rule: 'SC-13' });
  }

  /**
   * Auto minęło linię mety. Po zjeździe Safety Cara od tej chwili znów wolno mu wyprzedzać. Zwraca true, gdy właśnie to
   * się stało: DRS jest wtedy zablokowany jeszcze przez jedno okrążenie.
   */
  crossed(i: number): boolean {
    const { phase, held, line } = this.state;
    if (!held[i] || (phase !== 'restart' && !(phase === 'sc-in' && line !== null))) return false;
    held[i] = false;
    return true;
  }
}
