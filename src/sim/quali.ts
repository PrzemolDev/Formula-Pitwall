/**
 * Sesje bez wspólnego startu: trening, kwalifikacje i pojedyncze okrążenie czasowe.
 *
 * W kwalifikacjach i treningu wszyscy dzielą tor: auto rusza ze swojego stanowiska, jedzie okrążenie przygotowawcze,
 * mierzone i wraca. O wyjeździe decyduje gracz albo inżynier. W sesji z jednym okrążeniem każdy jedzie osobno: auta
 * nie widzą się nawzajem i nie mogą się zderzyć, a woda na torze jest dla wszystkich ta sama.
 *
 * Cały stan jest zwykłym obiektem, więc przechodzi przez sieć i zapis. Nic tu nie zna przyszłej pogody: inżynier
 * korzysta z tej samej prognozy, którą widzi gracz.
 */
import { cutsFor, rankPart, type Attempt, type GridDrop, type PartRow } from '../rules/qualifying.ts';
import { INTACT } from './damage.ts';
import { lockSeed, nextLuck } from './locks.ts';
import { textMark } from './mark.ts';
import type { Announce } from './officials.ts';
import { CAR, compoundsOn, DT, LOCK, SESSION, TYRES, WAY, type Compound, type Tempo } from './params.ts';
import { lapClock, secondsBetween, speedAt, type LapClock } from './pit/clock.ts';
import type { PitSystem } from './pit/system.ts';
import { roadTempo } from './profile.ts';
import { around, type Seen } from './seen.ts';
import { mod, sample, type Track } from './track.ts';
import { freshTyres, onWater } from './tyres.ts';
import type { CarState, GridEntry } from './types.ts';
import type { Conditions } from './pit/weather-plan.ts';
import { gatesOf, makeWay, offLine, settled, type Scene, type Way } from './way.ts';
import { expectedRain } from './weather.ts';

/** practice: trening, quali: części z odpadaniem na wspólnym torze, lap: każdy jedno mierzone okrążenie osobno. */
export type SessionKind = 'practice' | 'quali' | 'lap';
export interface SessionPart {
  readonly name: string;
  /** Ile sekund wolno zaczynać okrążenia pomiarowe. W sesji z jednym okrążeniem nic nie znaczy. */
  readonly clock: number;
  /** Ilu kierowców przechodzi dalej; 0 w ostatniej części. */
  readonly go: number;
}
export interface SessionRules {
  readonly kind: SessionKind;
  readonly parts: readonly SessionPart[];
}

/**
 * garage: stoi na stanowisku, out: wyjazd z boksu, prep: ostatnie metry przed linią, na których szykuje się do próby,
 * timed: próba mierzona, cool: chłodzenie przed następną próbą bez zjazdu, abort: próba przerwana, auto zostaje na torze do
 * następnej, in: wraca do boksu, done: w tej części już nie pojedzie.
 */
export const STAGES = ['garage', 'out', 'prep', 'timed', 'cool', 'abort', 'in', 'done'] as const;
export type Stage = (typeof STAGES)[number];
/** Auto dojeżdża do linii, na której zacznie próbę. */
const STARTS: ReadonlySet<Stage> = new Set(['out', 'prep', 'cool', 'abort']);

/**
 * Program treningu: quali to pojedyncze szybkie okrążenia z chłodzeniem, race to dłuższy przejazd na jednym komplecie, a
 * engineer przeplata jedno z drugim, żeby zebrać dane o obu.
 */
export const PROGRAMMES = ['engineer', 'quali', 'race'] as const;
export type Programme = (typeof PROGRAMMES)[number];

/** Dlaczego po próbie auto zjeżdża albo zostaje na torze. Gracz widzi ten powód słowami. */
export type NextWhy = 'cool' | 'again' | 'safe' | 'worn' | 'fresh' | 'time' | 'called' | 'programme';

/** To, co zebrało się na bieżącym okrążeniu pomiarowym. */
interface Marks {
  readonly tempo: Tempo;
  mixed: boolean;
  readonly wear: number;
  readonly heat: number;
  readonly water: number;
  /** Sekundy jazdy tuż za wolniejszym autem w każdym sektorze. */
  held: number[];
  error: boolean;
  flag: boolean;
}

export interface Runner {
  stage: Stage;
  /** Decyzje podejmuje inżynier. */
  auto: boolean;
  /** Chwila sesji, w której auto ma wyjechać, i opony na ten wyjazd. */
  go: number | null;
  tyres: Compound | null;
  /** Po tym okrążeniu pomiarowym jeszcze jedna próba bez zjazdu. */
  again: boolean;
  /** Gracz skończył tę część: po powrocie do garażu już nie wyjedzie, więc nikt na niego nie czeka. */
  quit: boolean;
  /** Dlaczego bieżące okrążenie się nie liczy; pusty tekst, gdy się liczy. */
  bad: string;
  attempts: Attempt[];
  began: boolean;
  left: boolean;
  /** Wyjazdy w tej części. */
  runs: number;
  /** Forma w bieżącym sektorze: jaką część przyczepności kierowca naprawdę wykorzystał. */
  form: number;
  luck: number;
  /** Ile sekund na tym okrążeniu zabrał mu wolny rywal i który. */
  lost: number;
  blocker: string | null;
  /** Komu to auto robi teraz miejsce i jak; null, gdy nikt szybki się nie zbliża. */
  way: Way | null;
  /** Jaką częścią spokojnej prędkości jedzie przed linią, żeby zrobić sobie miejsce za autem z przodu. */
  space: number;
  /** Tempo następnej próby i czy wybrał je gracz. */
  push: Tempo;
  own: boolean;
  program: Programme;
  /** Okrążenia pomiarowe na tym komplecie. */
  stint: number;
  marks: Marks | null;
  /** Od kiedy stoi albo jedzie w tym stanie i ile sektorów tego okrążenia ma już za sobą. */
  since: number;
  passed: number;
}

export type SessionPhase = 'run' | 'flag' | 'break' | 'done';
export interface SessionState {
  part: number;
  /** run: zegar idzie, flag: czas minął, ale trwają ostatnie próby, break: wyniki części, done: koniec sesji. */
  phase: SessionPhase;
  /** Początek bieżącej części i bieżącej fazy (s). */
  start: number;
  since: number;
  runners: Runner[];
  results: PartRow[][];
  drops: GridDrop[];
  /** Ile kar sędziów jest już przeliczonych na pola startowe. */
  charged: number;
  /** Najlepsze sektory tej części. */
  sectors: Array<number | null>;
}

/**
 * Polecenie gracza w sesji: wyjazd na tych oponach, powrót do boksu, przerwanie próby bez zjazdu, jeszcze jedna próba,
 * program treningu, decyzje inżyniera albo koniec.
 */
export type RunOrder =
  | { readonly run: 'go'; readonly compound: Compound }
  | { readonly run: 'box' }
  | { readonly run: 'abort' }
  | { readonly run: 'program'; readonly program: Programme }
  | { readonly run: 'again'; readonly on: boolean }
  | { readonly run: 'auto'; readonly on: boolean }
  | { readonly run: 'done' };
export const RUNS: ReadonlyArray<RunOrder['run']> = ['go', 'box', 'abort', 'program', 'again', 'auto', 'done'];

/** To, czego sesja potrzebuje od wyścigu. */
export interface SessionHost {
  readonly track: Track;
  readonly cars: readonly CarState[];
  readonly entries: readonly GridEntry[];
  readonly pits: PitSystem;
  readonly seed: number;
  readonly announce: Announce;
  readonly conditions: Conditions | null;
  /** Czy w tym miejscu toru obowiązuje żółta flaga: pod nią nikt nikogo nie mija. */
  yellow(distance: number): boolean;
  /** Kierowca zaczyna od nowa: auto właśnie zostało przestawione. */
  reset(i: number, side: -1 | 1): void;
}

const NEVER = 1e9;
const milli = (s: number): number => Math.round(s * 1000);

/** Długość części: tyle okrążeń w spokojnym tempie, zaokrąglone do 10 s. */
export const sessionClock = (lap: number, laps: number): number => Math.round((lap * laps) / 10) * 10;

/** Części danej sesji na tym torze przy tylu autach. lap: typowy czas okrążenia (s). */
export function sessionRules(kind: SessionKind, lap: number, cars: number): SessionRules {
  if (kind === 'lap') return { kind, parts: [{ name: 'Okrążenie czasowe', clock: 0, go: 0 }] };
  if (kind === 'practice')
    return { kind, parts: [{ name: 'Trening', clock: sessionClock(lap, SESSION.practice), go: 0 }] };
  const clock = sessionClock(lap, SESSION.clock);
  const [first, second] = cutsFor(cars);
  return {
    kind,
    parts: [
      { name: 'Q1', clock, go: first },
      { name: 'Q2', clock, go: second },
      { name: 'Q3', clock, go: 0 },
    ],
  };
}

export class QualiSession {
  readonly rules: SessionRules;
  state: SessionState;
  private readonly host: SessionHost;
  /** Czas od stanowiska do wyjazdu na tor i stamtąd do linii mety, osobno dla każdego auta. */
  private readonly reach: readonly number[];
  private readonly slowLap: number;

  constructor(rules: SessionRules, host: SessionHost) {
    this.rules = rules;
    this.host = host;
    const { cars, entries, seed } = host;
    const { lane, boxes } = host.pits;
    this.reach = boxes.map((b) => (lane.leave - lane.stalls[b]!) / lane.limit + SESSION.launch);
    this.slowLap = this.clock('save').time[host.track.n]!;
    this.state = {
      ...{ part: 0, phase: 'run', start: 0, since: 0, results: [], drops: [], charged: 0, sectors: [null, null, null] },
      runners: cars.map(({ driverId }, i) => ({
        ...{ stage: 'garage', auto: entries[i]!.rival !== undefined, go: null, tyres: null, again: false, quit: false },
        ...{ bad: '', attempts: [], began: false, left: false, runs: 0, form: 1, lost: 0, blocker: null, since: 0 },
        ...{ passed: 0, way: null, space: 1, push: 'attack', own: false, program: 'engineer', stint: 0, marks: null },
        luck: lockSeed(seed, `${driverId}/forma`),
      })),
    };
    cars.forEach((_, i) => this.park(i, 0));
    this.plan(0);
  }

  // ---- stan do zapisu i sieci ----

  save(): SessionState {
    return JSON.parse(JSON.stringify(this.state)) as SessionState;
  }
  load(state: SessionState): void {
    this.state = JSON.parse(JSON.stringify(state)) as SessionState;
  }
  mark(): number {
    return textMark(JSON.stringify(this.state));
  }

  // ---- pytania wyścigu i ekranu ----

  get part(): SessionPart {
    return this.rules.parts[this.state.part]!;
  }
  /** Każdy jedzie sam: nikogo nie widzi i nikt go nie dotknie. */
  get apart(): boolean {
    return this.rules.kind === 'lap';
  }
  get over(): boolean {
    return this.state.phase === 'done';
  }
  /** Chwila, w której kończy się czas tej części. */
  get deadline(): number {
    return this.apart ? NEVER : this.state.start + this.part.clock;
  }
  /** Tempo narzucone przez sesję albo null, gdy decyduje gracz. */
  tempo(i: number): Tempo | null {
    const { stage, way } = this.state.runners[i]!;
    // gdy szybki jest tuż za nim, a miejsca jeszcze nie ma, kierowca nie marudzi: im szybciej do prostej, tym mniej traci tamten
    if (stage === 'timed') return null;
    // ostatnie metry przed linią: opony mają być ciepłe, a auto rozpędzone
    return way?.hurry || (stage === 'prep' && !way?.side) ? 'normal' : 'save';
  }
  /** Gracz ustala tempo następnej próby, także przed jej początkiem. */
  prefer(i: number, tempo: Tempo): void {
    Object.assign(this.state.runners[i]!, { push: tempo, own: true });
  }
  /** Tempo, w którym zacznie się następna próba: wybrane przez gracza albo zwykłe dla tej sesji i programu. */
  nextTempo(i: number): Tempo {
    const { own, push, auto } = this.state.runners[i]!;
    if (own) return push;
    if (auto) return this.chosenTempo(i);
    return this.rules.kind === 'practice' && this.programme(i) === 'race' ? 'normal' : 'attack';
  }
  timed(i: number): boolean {
    return this.state.runners[i]!.stage === 'timed';
  }
  form(i: number): number {
    return this.timed(i) ? this.state.runners[i]!.form : 1;
  }

  /** Kolejność sprzed tej części: rozstrzyga między kierowcami bez czasu. */
  private get before(): readonly string[] {
    const last = this.state.results.at(-1);
    if (last) return last.map((r) => r.driverId);
    return [...this.host.entries].sort((a, b) => a.slot - b.slot).map((e) => e.driverId);
  }
  /** Czy to auto jedzie w tej części. */
  active(i: number): boolean {
    const last = this.state.results[this.state.part - 1];
    return !last || last.some((r) => r.through && r.driverId === this.host.cars[i]!.driverId);
  }

  /** Bieżąca tabela tej części. */
  table(): PartRow[] {
    const { state, host } = this;
    if (state.results[state.part]) return state.results[state.part]!;
    const efforts = state.runners.flatMap(({ attempts, began, left, bad }, i) =>
      this.active(i) ? [{ driverId: host.cars[i]!.driverId, attempts, began, left, bad }] : [],
    );
    return rankPart(efforts, this.before, this.part.go);
  }

  /** Wszyscy od najlepszego: bieżąca część, a za nią odpadli w poprzednich. */
  ranking(): string[] {
    const out = this.table().map((r) => r.driverId);
    for (const rows of [...this.state.results].reverse())
      for (const { driverId } of rows) if (!out.includes(driverId)) out.push(driverId);
    return out;
  }

  /** Ile sekund potrzeba, żeby ze stanowiska dojechać do linii i zacząć pomiar. */
  needs(i: number): number {
    const { track, pits } = this.host;
    return this.reach[i]! + secondsBetween(track, this.clock('save'), pits.lane.exit, track.length);
  }
  /** Czy ten kierowca zdąży jeszcze zacząć okrążenie pomiarowe, gdy wyjedzie teraz. */
  inTime(i: number, time: number): boolean {
    return time + this.needs(i) < this.deadline;
  }

  private clock(tempo: Tempo): LapClock {
    return lapClock(this.host.track, roadTempo(this.host.track, tempo));
  }

  // ---- przestawianie aut ----

  /** Sprawne auto na swoim stanowisku. Tak zaczyna się każda część i tak czekają wszyscy poza torem. */
  private park(i: number, step: number): void {
    const { cars, pits, reset } = this.host;
    const { lane } = pits;
    const car = cars[i]!;
    const pit = pits.waiting(i, step);
    const from = lane.s[Math.round(pit.u)]!;
    const distance = Math.max(0, Math.ceil(car.distance / this.host.track.length)) * this.host.track.length + from;
    this.place(car, distance, lane.lateral[Math.round(pit.u)]! + lane.garages * pit.w, 0);
    car.pit = pit;
    reset.call(this.host, i, lane.side);
  }

  private place(car: CarState, distance: number, lateral: number, speed: number): void {
    Object.assign(car, {
      ...{ distance, lateral, speed, lateralSpeed: 0, acceleration: 0 },
      ...{ lap: Math.floor(distance / this.host.track.length) + 1, sectors: [], held: false },
      ...{ trouble: null, burst: null, out: null, damage: INTACT, hits: [], energy: 1, boost: 0, drs: false },
      ...{ locked: -1, lockFor: 0, lockForce: 0, lockFade: 0, slipFor: 0, slipForce: 0, slipSide: 0 },
      ...{ box: null, pit: null, penalty: 0, passPenalty: 0, pass: null, spent: 0, tempo: 'save' },
    });
  }

  private fit(car: CarState, compound: Compound): void {
    car.tyres = freshTyres(compound, car.tyres.set + 1, car.distance);
  }

  /** Lotny start: rozpędzone auto z rozgrzanymi oponami tuż przed linią, dla każdego w tym samym miejscu. */
  private fly(i: number): void {
    const { track, cars, reset } = this.host;
    const car = cars[i]!;
    const back = Math.min(SESSION.flying, track.length * 0.2);
    const speed = speedAt(track, this.clock('normal'), track.length - back) * SESSION.flyingPace;
    this.place(car, -back, sample(track, track.lineLat, track.length - back), speed);
    reset.call(this.host, i, 1);
    car.tyres = { ...car.tyres, fittedAt: car.distance };
  }

  // ---- decyzje ----

  /** Najlepsze opony na jedno szybkie okrążenie w tych warunkach. */
  bestTyres(water: number): Compound {
    const { track } = this.host;
    let best = compoundsOn(track)[0]!;
    for (const c of compoundsOn(track))
      if (TYRES.compounds[c].grip * onWater(c, water) > TYRES.compounds[best].grip * onWater(best, water)) best = c;
    return best;
  }
  /** Opony, które teraz doradza inżynier. W treningu na długi przejazd te do wyścigu, a na szybkie okrążenie najszybsze. */
  advisedTyres(i: number): Compound {
    const { conditions, track } = this.host;
    if (track.wet) return 'W';
    const best = this.bestTyres(conditions?.water ?? 0);
    if (this.rules.kind !== 'practice' || best !== 'S') return best;
    const { runs, stage } = this.state.runners[i]!;
    const next = stage === 'garage' ? runs + 1 : runs;
    if (this.programme(i, next) === 'quali') return best;
    // drugi długi przejazd na twardszych: bez tego inżynier nic by o nich nie wiedział
    return next % 4 === 3 || (this.state.runners[i]!.program === 'race' && next % 2 === 0) ? 'H' : 'M';
  }
  /** Czy ten wyjazd to długi przejazd, czy szybkie okrążenie. Rywale zaczynają na zmianę, więc dane są o obu. */
  programme(i: number, run = this.state.runners[i]!.runs): Exclude<Programme, 'engineer'> {
    const { program } = this.state.runners[i]!;
    if (program !== 'engineer') return program;
    const shift = this.host.entries[i]!.rival ? i % 2 : 0;
    return (run + shift) % 2 === 1 ? 'race' : 'quali';
  }

  /** Rozkłada pierwsze wyjazdy części: w losowej, ale powtarzalnej kolejności i z odstępem. */
  private plan(time: number): void {
    const { state, host } = this;
    const order = host.cars
      .map(({ driverId }, i) => ({ i, dice: lockSeed(host.seed, `${driverId}/wyjazd ${state.part}`) }))
      .filter(({ i }) => this.active(i))
      .sort((a, b) =>
        // pojedyncze okrążenia: najpierw rywale, a ludzie na końcu, więc znają już czas do pobicia
        this.apart
          ? Number(!host.entries[a.i]!.rival) - Number(!host.entries[b.i]!.rival) || a.dice - b.dice || a.i - b.i
          : a.dice - b.dice || a.i - b.i,
      );
    order.forEach(({ i }, k) => {
      const runner = state.runners[i]!;
      if (this.apart) runner.go = time + SESSION.first + k * SESSION.flyingGap;
      else if (runner.auto) runner.go = time + SESSION.first + k * SESSION.gap;
    });
  }

  /** Polecenie gracza. Zwraca powód odmowy albo null. */
  order(i: number, order: RunOrder, time: number): string | null {
    const runner = this.state.runners[i]!;
    const { stage } = runner;
    if (this.over || !this.active(i) || stage === 'done') return 'w tej sesji już nie jedziesz';
    if (order.run === 'auto') {
      if (this.apart) return 'w tej sesji wyjazd jest ustalony';
      runner.auto = order.on;
      runner.quit = false;
      if (order.on && stage === 'garage') runner.go ??= time;
      else if (stage === 'garage') runner.go = null;
      return null;
    }
    if (order.run === 'go') {
      if (stage !== 'garage') return 'auto jest już na torze';
      if (!compoundsOn(this.host.track).includes(order.compound)) return 'tych opon nie ma przy tej pogodzie';
      if (this.apart) {
        runner.tyres = order.compound;
        return null;
      }
      if (this.state.phase !== 'run' || time >= this.deadline) return 'czas tej części już minął';
      Object.assign(runner, { auto: false, go: time, tyres: order.compound });
      return null;
    }
    if (this.apart) return 'masz jedno okrążenie i nie da się go przerwać';
    if (order.run === 'done') {
      Object.assign(runner, { quit: true, auto: false, again: false, go: null });
      if (stage === 'garage') runner.stage = 'done';
      // zaczęte okrążenie wolno dokończyć: może być najlepsze
      else if (stage !== 'timed' && stage !== 'in') this.home(i);
      return null;
    }
    if (order.run === 'program') {
      if (this.rules.kind !== 'practice') return 'program wybiera się tylko w treningu';
      Object.assign(runner, { program: order.program, own: false });
      return null;
    }
    if (stage === 'garage') return 'auto stoi w garażu';
    if (order.run === 'abort') {
      if (stage !== 'timed') return 'nie ma teraz próby do przerwania';
      if (!runner.bad) runner.bad = 'próba przerwana';
      this.abort(i, time, true);
      return null;
    }
    if (order.run === 'again') {
      if (stage === 'in') return 'auto wraca już do garażu';
      runner.auto = false;
      runner.again = order.on;
      return null;
    }
    runner.auto = false;
    if (stage !== 'in') this.home(i, stage === 'timed' ? 'próba przerwana' : '');
    return null;
  }

  /** Auto wraca do boksu przy najbliższej okazji. */
  private home(i: number, why = ''): void {
    const runner = this.state.runners[i]!;
    const car = this.host.cars[i]!;
    if (why && !runner.bad) runner.bad = why;
    runner.stage = 'in';
    runner.again = false;
    if (!car.pit) car.box = { compound: car.tyres.compound, lap: this.host.pits.nextLap(car) };
  }

  /** Inżynier raz na sekundę: kiedy wyjechać i czy to już ostatnia chwila. */
  private advise(i: number, time: number): void {
    const runner = this.state.runners[i]!;
    if (runner.stage !== 'garage' || this.apart || this.state.phase !== 'run') return;
    const left = this.deadline - time - this.needs(i);
    if (left < 0) {
      runner.go = null;
      return;
    }
    // w ostatniej chwili auta też wyjeżdżają po kolei, a nie wszystkie w tej samej sekundzie
    const queue = this.state.runners.filter((r, j) => j < i && r.auto && r.stage === 'garage' && this.active(j)).length;
    const last = left < SESSION.lastCall + (runner.auto ? queue * SESSION.lastGap : 0);
    if (!runner.auto) {
      // gracz, który nic nie wybrał, i tak dostaje jedną próbę: inżynier wysyła go w ostatniej bezpiecznej chwili
      if (runner.go === null && last && !runner.left && this.rules.kind === 'quali') {
        runner.go = time;
        this.host.announce('run-call', this.host.cars[i]!, { reason: this.advisedTyres(i) });
      }
      return;
    }
    if (runner.go === null && this.wantsMore(i, time)) runner.go = time + SESSION.stand;
    if (runner.go === null) return;
    if (last) runner.go = Math.min(runner.go, time);
    else if (runner.go <= time && (this.waits(time) || !this.clear(i))) runner.go = time + 1;
  }

  /** Mokry tor, który według prognozy będzie schnąć: warto wyjechać później. */
  private waits(time: number): boolean {
    const { conditions } = this.host;
    if (!conditions || this.rules.kind !== 'quali') return false;
    const { rain, outlook, water } = conditions;
    const later = expectedRain(rain, outlook, (time + this.deadline) / 2);
    return water > SESSION.wet && later < rain * 0.6 + 0.02;
  }

  /** Czy inżynier chce jeszcze jednej próby: w treningu zawsze, a w kwalifikacjach, gdy awans nie jest pewny. */
  private wantsMore(i: number, time: number): boolean {
    if (!this.inTime(i, time)) return false;
    if (this.rules.kind === 'practice') return true;
    return !this.safe(i);
  }
  private safe(i: number): boolean {
    const { go } = this.part;
    if (go === 0) return false;
    const table = this.table();
    const at = table.findIndex((r) => r.driverId === this.host.cars[i]!.driverId);
    const mine = table[at]?.best;
    const out = table[go]?.best;
    return !!mine && at < go && !!out && out.time - mine.time > SESSION.safe;
  }

  /** Czy przy wyjeździe z alei nikt szybki nie będzie tuż obok, a wolny tuż przed nosem. */
  private clear(i: number): boolean {
    const { track, cars, pits } = this.host;
    const mine = this.reach[i]!;
    const fast = this.clock('attack');
    const calm = this.clock('save');
    const start = this.needs(i);
    if (cars.some((c, j) => j !== i && c.pit?.phase === 'out' && this.state.runners[j]!.stage === 'out')) return false;
    return !cars.some((c, j) => {
      const { stage } = this.state.runners[j]!;
      if (j === i || c.pit || c.out || stage === 'garage' || stage === 'done') return false;
      const way = mod(pits.lane.exit - c.distance, track.length);
      const at = mod(c.distance, track.length);
      // dwa auta, które zaczęłyby próbę tuż po sobie, przeszkadzałyby sobie przez całe okrążenie
      if (STARTS.has(stage) && Math.abs(secondsBetween(track, calm, at, track.length) - start) < SESSION.space)
        return true;
      const eta = secondsBetween(track, fast, at, at + way) - mine;
      return stage === 'timed' ? eta > -SESSION.clear[0] && eta < SESSION.clear[1] : Math.abs(eta) < SESSION.clear[0];
    });
  }

  // ---- krok ----

  /** Przed ruchem: wyjazdy, zmiany części i decyzje inżyniera. */
  prepare(step: number, time: number): void {
    const { state, host } = this;
    if (state.phase === 'done') return;
    if (state.phase === 'break') {
      if (time - state.since >= (state.part + 1 < this.rules.parts.length ? SESSION.pause : SESSION.end))
        this.next(step, time);
      return;
    }
    const second = step % Math.round(1 / DT) === 0;
    state.runners.forEach((runner, i) => {
      const car = host.cars[i]!;
      if (second && this.active(i)) this.advise(i, time);
      if (runner.stage === 'garage' && runner.go !== null && time >= runner.go && this.active(i)) this.leave(i, step);
      // wezwanie mogło przepaść przy wjeździe: auto próbuje na następnym okrążeniu
      if (second && runner.stage === 'in' && !car.pit && !car.box && !car.out && car.finishTime === null)
        car.box = { compound: car.tyres.compound, lap: host.pits.nextLap(car) };
    });
    if (!this.apart && step % WAY.every === 0) {
      this.approach(time);
      this.giveWay(time);
    }
  }

  private leave(i: number, step: number): void {
    const { host } = this;
    const runner = this.state.runners[i]!;
    const car = host.cars[i]!;
    const compound = runner.tyres ?? this.advisedTyres(i);
    Object.assign(runner, {
      stage: 'out',
      way: null,
      go: null,
      tyres: null,
      left: true,
      bad: '',
      again: false,
      lost: 0,
      space: 1,
      stint: 0,
      marks: null,
    });
    runner.runs++;
    this.fit(car, compound);
    if (this.apart) this.fly(i);
    else {
      Object.assign(car, { damage: INTACT, energy: 1 });
      const pit = car.pit!;
      car.pit = { ...pit, compound, stop: { ...pit.stop!, ready: step } };
    }
    host.announce('run-go', car, { reason: compound });
  }

  /** Losuje formę na następny sektor: im szybsze tempo, tym większy rozrzut. */
  private draw(i: number): void {
    const runner = this.state.runners[i]!;
    const a = nextLuck(runner.luck);
    const b = nextLuck(a);
    runner.luck = b;
    const spread = this.host.cars[i]!.tempo === 'attack' ? SESSION.form[1] : SESSION.form[0];
    runner.form = 1 - (spread * (a + b)) / 2 / 4294967296;
  }

  /** Auto minęło linię mety. */
  crossed(i: number, time: number): void {
    const { host, state } = this;
    const car = host.cars[i]!;
    const runner = state.runners[i]!;
    const lasted = time - car.lapStart;
    const { sectors } = car;
    Object.assign(car, { lap: car.lap + 1, lapStart: time, sectors: [] });
    if (car.pit || car.out || this.over) return;
    if (runner.stage === 'timed') this.finish(i, lasted, sectors, time);
    else if (STARTS.has(runner.stage)) this.start(i, time);
  }

  private start(i: number, time: number): void {
    const runner = this.state.runners[i]!;
    const car = this.host.cars[i]!;
    if (time > this.deadline) {
      this.host.announce('run-late', car, { reason: 'czas minął przed linią' });
      return this.home(i);
    }
    runner.push = this.nextTempo(i);
    car.tempo = runner.push;
    const { wear, temperature: heat } = car.tyres;
    const marks: Marks = {
      ...{ tempo: car.tempo, mixed: false, wear, heat, water: this.host.conditions?.water ?? 0 },
      ...{ held: [0, 0, 0], error: false, flag: false },
    };
    Object.assign(runner, {
      stage: 'timed',
      way: null,
      space: 1,
      began: true,
      bad: '',
      lost: 0,
      blocker: null,
      passed: 0,
    });
    Object.assign(runner, { marks, stint: runner.stint + 1 });
    this.draw(i);
    this.host.announce('lap-start', car, {});
  }

  private finish(i: number, lasted: number, [a = 0, b = 0]: readonly number[], at: number): void {
    const { host, state } = this;
    const runner = state.runners[i]!;
    const car = host.cars[i]!;
    // czasy mają dokładność tysięcznej sekundy, więc remis zdarza się naprawdę
    const time = milli(lasted) / 1000;
    const parts = [a, b, time - a - b];
    const before = this.table().find((r) => r.driverId === car.driverId);
    const why = runner.bad;
    const { marks, stint } = runner;
    const { set, compound, wear } = car.tyres;
    runner.attempts.push({
      ...{ time, sectors: parts, compound, at, why },
      ...(marks && { run: { ...marks, set, order: stint, worn: wear, heated: car.tyres.temperature } }),
    });
    if (!why)
      parts.forEach((s, k) => {
        if (state.sectors[k] === null || s < state.sectors[k]!) state.sectors[k] = s;
      });
    const row = this.table().find((r) => r.driverId === car.driverId)!;
    const reason = why ? `void|${why}` : before?.best && before.best.time <= time ? 'slower' : 'best';
    host.announce(why ? 'lap-void' : 'lap-done', car, { lead: milli(time), reason: `${reason}|${row.place}` });
    car.lapTimes.push(time);
    if (this.apart) {
      runner.stage = 'done';
      runner.since = at;
      return;
    }
    this.traffic(i, parts);
    const { go, why: because } = this.onward(i, at);
    runner.again = false;
    if (go === 'start') return this.start(i, at);
    this.host.announce('run-plan', car, { reason: because });
    if (go === 'cool') runner.stage = 'cool';
    else this.home(i);
  }

  /** Mówi o ruchu tylko wtedy, gdy auto naprawdę jechało za kimś i ten sektor wyszedł wolniej od własnego najlepszego. */
  private traffic(i: number, parts: readonly number[]): void {
    const { attempts, marks } = this.state.runners[i]!;
    const held = marks?.held ?? [];
    const k = held.indexOf(Math.max(...held));
    if (k < 0 || held[k]! < SESSION.slowed[0]) return;
    const others = attempts
      .slice(0, -1)
      .flatMap((a) => (a.why || a.run?.tempo !== marks!.tempo ? [] : [a.sectors[k]!]));
    if (others.length > 0 && parts[k]! < Math.min(...others) + SESSION.slowed[1]) return;
    this.host.announce('run-traffic', this.host.cars[i]!, { lead: k + 1 });
  }

  /** Co kierowca robi po próbie: od razu następna, chłodzenie i jeszcze jedna albo powrót. Zawsze z powodem. */
  private onward(i: number, at: number): { readonly go: 'start' | 'cool' | 'home'; readonly why: NextWhy } {
    const runner = this.state.runners[i]!;
    const { wear } = this.host.cars[i]!.tyres;
    const left = this.deadline - at;
    const cools = left > this.slowLap + SESSION.spare;
    if (this.rules.kind === 'practice') {
      if (left <= 0) return { go: 'home', why: 'time' };
      if (this.programme(i) === 'quali') {
        if (wear <= SESSION.keep) return { go: 'home', why: 'worn' };
        if (runner.stint >= SESSION.tries && !runner.again) return { go: 'home', why: 'programme' };
        return cools ? { go: 'cool', why: 'cool' } : { go: 'home', why: 'time' };
      }
      // w długim przejeździe okrążenia idą jedno po drugim, więc widać prawdziwe zużycie
      if (wear <= (runner.auto ? SESSION.worn : 0.1)) return { go: 'home', why: 'worn' };
      if (runner.auto && runner.program === 'engineer' && runner.stint >= SESSION.stint)
        return { go: 'home', why: 'programme' };
      return { go: 'start', why: 'again' };
    }
    if (!runner.auto) {
      if (!runner.again) return { go: 'home', why: 'called' };
      return cools ? { go: 'cool', why: 'cool' } : { go: 'home', why: 'time' };
    }
    if (this.safe(i)) return { go: 'home', why: 'safe' };
    if (wear <= SESSION.keep) return { go: 'home', why: 'worn' };
    if (left >= this.slowLap * SESSION.returnLaps) return { go: 'home', why: 'fresh' };
    return cools ? { go: 'cool', why: 'cool' } : { go: 'home', why: 'time' };
  }

  /**
   * Próba, która już się nie liczy: kierowca odpuszcza, traci pierwszeństwo i albo szykuje się do następnej na tym samym
   * komplecie, albo wraca. asked: tak kazał gracz.
   */
  private abort(i: number, time: number, asked: boolean): void {
    const { track, cars } = this.host;
    const car = cars[i]!;
    const at = mod(car.distance, track.length);
    const left = this.deadline - time - secondsBetween(track, this.clock('save'), at, track.length);
    const why: NextWhy = left < SESSION.spare ? 'time' : !asked && car.tyres.wear <= SESSION.keep ? 'worn' : 'cool';
    this.host.announce('run-plan', car, { reason: why });
    if (why === 'cool') Object.assign(this.state.runners[i]!, { stage: 'abort', again: false, marks: null });
    else this.home(i);
  }

  /** Tempo, które wybiera inżynier: na suchym atak, a bez ważnego czasu na mokrym albo po skasowanej próbie pewniej. */
  private chosenTempo(i: number): Tempo {
    if (this.rules.kind === 'practice') return this.programme(i) === 'race' ? 'normal' : 'attack';
    if (this.apart) return 'attack';
    const { attempts, bad } = this.state.runners[i]!;
    const valid = attempts.some((a) => !a.why);
    const wet = (this.host.conditions?.water ?? 0) > SESSION.wet || this.host.track.wet;
    return !valid && (wet || bad !== '' || attempts.length > 0) ? 'normal' : 'attack';
  }

  /** Po ruchu wszystkich aut. limits: ile razy każde auto wyjechało poza tor z własnej winy. */
  after(
    step: number,
    time: number,
    limits: readonly number[],
    known: readonly number[],
    held: readonly boolean[],
  ): void {
    const { state, host } = this;
    if (state.phase === 'done') return;
    state.runners.forEach((runner, i) => {
      const car = host.cars[i]!;
      if (car.out && runner.stage !== 'done') {
        if (runner.stage === 'timed') runner.bad = 'wypadek';
        runner.stage = 'done';
      }
      if (runner.stage === 'timed') {
        if (limits[i]! > known[i]!) this.spoil(i, 'limity toru', time);
        if (runner.stage !== 'timed') return;
        this.jot(i, held[i]!);
        if (car.burst) this.home(i, 'pęknięta opona');
        else if (car.pit) this.home(i, 'próba przerwana');
        if (car.sectors.length > 0 && car.sectors.length < 3) this.sector(i);
        if (!this.apart) this.impeded(i, held[i]!);
      } else if (runner.stage === 'in' && car.pit?.phase === 'stop') {
        Object.assign(runner, { stage: runner.quit ? 'done' : 'garage', go: null, since: time });
        car.energy = 1;
      } else if (runner.stage === 'done' && this.apart && !car.pit && time - runner.since > SESSION.coolDown)
        this.park(i, step + 1);
    });
    // trening jest dla ludzi: gdy wszyscy skończyli, rywale nie przedłużają go swoimi okrążeniami
    if (this.rules.kind === 'practice' && state.phase === 'run' && this.finished()) return this.close(time);
    if (state.phase === 'run' && (time >= this.deadline || this.idle(time))) {
      Object.assign(state, { phase: 'flag', since: time });
      if (!this.apart) host.announce('part-flag', host.cars[0]!, { lead: state.part });
    }
    if (state.phase === 'flag' && !state.runners.some((r) => r.stage === 'timed' && !r.bad)) this.close(time);
  }

  /** Kara za kolizję w sesji: zamiast sekund pola na starcie. */
  punish(
    penalties: ReadonlyArray<{ readonly driverId: string; readonly seconds: number; readonly reason: string }>,
  ): void {
    const { state } = this;
    for (const { driverId, seconds, reason } of penalties.slice(state.charged)) {
      const places = seconds > SESSION.minor ? SESSION.contactDrop[1] : SESSION.contactDrop[0];
      state.drops.push({ driverId, places, reason });
    }
    state.charged = penalties.length;
  }

  private spoil(i: number, why: string, time: number): void {
    const runner = this.state.runners[i]!;
    if (runner.bad) return;
    runner.bad = why;
    this.host.announce('lap-spoiled', this.host.cars[i]!, { reason: why, rule: 'LIMIT-02' });
    // gracz sam decyduje, czy dojedzie do mety, a inżynier od razu szykuje następną próbę
    if (runner.auto && this.rules.kind === 'quali') this.abort(i, time, false);
  }

  /** Dane o bieżącym okrążeniu pomiarowym: ruch, błąd, flaga i zmiana tempa. */
  private jot(i: number, held: boolean): void {
    const { marks } = this.state.runners[i]!;
    const car = this.host.cars[i]!;
    if (!marks) return;
    if (held) marks.held[Math.min(car.sectors.length, 2)]! += DT;
    // drobne blokady i uślizgi zdarzają się na każdym okrążeniu i prawie nic nie kosztują
    const slip = Math.max(car.locked >= 0 ? car.lockForce : 0, car.slipFor > 0 ? car.slipForce : 0);
    if (car.trouble || slip >= LOCK.mistake) marks.error = true;
    if (car.tempo !== marks.tempo) marks.mixed = true;
    if (!marks.flag && this.host.yellow(car.distance)) marks.flag = true;
  }

  /** Nowy sektor to nowe losowanie formy. */
  private sector(i: number): void {
    const runner = this.state.runners[i]!;
    const done = this.host.cars[i]!.sectors.length;
    if (runner.passed === done) return;
    runner.passed = done;
    this.draw(i);
  }

  /** Wolne auto przytrzymuje szybkie: po kilku sekundach winny traci pola na starcie. */
  private impeded(i: number, held: boolean): void {
    const { host, state } = this;
    const runner = state.runners[i]!;
    if (!held || runner.bad) return;
    const me = host.cars[i]!;
    const slow = host.cars.findIndex((o, j) => {
      const { stage } = state.runners[j]!;
      if (j === i || o.pit || o.out || o.trouble || o.burst) return false;
      if ((stage !== 'in' && !STARTS.has(stage)) || this.lets(j)?.open) return false;
      const gap = around(me.distance, o.distance, host.track.length);
      return gap > 0 && gap < CAR.length + SESSION.blockGap;
    });
    if (slow < 0) return;
    const id = host.cars[slow]!.driverId;
    if (runner.blocker !== id) Object.assign(runner, { blocker: id, lost: 0 });
    const before = runner.lost;
    runner.lost += DT;
    if (before >= SESSION.blocked || runner.lost < SESSION.blocked) return;
    host.announce('impeding', host.cars[slow]!, { rivalId: me.driverId, lead: SESSION.blockDrop, rule: 'KWAL-04' });
    state.drops.push({ driverId: id, places: SESSION.blockDrop, reason: 'blokowanie na okrążeniu pomiarowym' });
  }

  /** Nikt nie jest na torze i nikt już nie wyjedzie: nie ma na co czekać. */
  private idle(time: number): boolean {
    return this.state.runners.every((r, i) => {
      if (!this.active(i) || r.stage === 'done') return true;
      if (this.apart || r.stage !== 'garage' || r.go !== null) return false;
      if (!this.inTime(i, time)) return true;
      return r.auto && !this.wantsMore(i, time);
    });
  }

  private finished(): boolean {
    const humans = this.state.runners.filter((_, i) => !this.host.entries[i]!.rival);
    return humans.length > 0 && humans.every((r) => r.quit);
  }

  private close(time: number): void {
    const { state, host } = this;
    const table = this.table();
    state.results.push(table);
    Object.assign(state, { phase: 'break', since: time });
    const { go } = this.part;
    host.announce(
      'part-end',
      host.cars.find((c) => c.driverId === table[0]!.driverId)!,
      { lead: state.part },
    );
    if (go > 0)
      for (const r of table)
        if (!r.through)
          host.announce(
            'knocked-out',
            host.cars.find((c) => c.driverId === r.driverId)!,
            {
              lead: r.place,
              reason: r.note,
            },
          );
  }

  private next(step: number, time: number): void {
    const { state, host } = this;
    host.cars.forEach((_, i) => this.park(i, step));
    if (state.part + 1 >= this.rules.parts.length) {
      state.phase = 'done';
      state.since = time;
      const order = this.ranking();
      for (const car of host.cars)
        Object.assign(car, { finishTime: time, finishPlace: order.indexOf(car.driverId) + 1 });
      return;
    }
    state.part++;
    Object.assign(state, { phase: 'run', start: time, since: time, sectors: [null, null, null] });
    state.runners.forEach((r, i) => {
      Object.assign(r, { stage: this.active(i) ? 'garage' : 'done', go: null, tyres: null, again: false, bad: '' });
      r.quit = false;
      Object.assign(r, { attempts: [], began: false, left: false, runs: 0, lost: 0, blocker: null, since: time });
    });
    this.plan(time);
    host.announce('part-start', host.cars[0]!, { lead: state.part });
  }

  // ---- obraz toru ----

  /**
   * Co widzi ten kierowca. Auto na okrążeniu pomiarowym jest dla wolnych jak lider, który je dubluje: ta sama zasada
   * niebieskiej flagi każe im ustąpić. Na pojedynczym okrążeniu każdy widzi tylko siebie.
   */
  sight(road: readonly Seen[], i: number): readonly Seen[] {
    const { cars, track } = this.host;
    const me = road.find((s) => s.driverId === cars[i]!.driverId);
    // rozbite auto po sprzątnięciu z toru już niczego nie planuje, tak samo jak w wyścigu
    if (!me) return road;
    if (this.apart) return [me];
    const level = (id: string): number => (this.timed(cars.findIndex((c) => c.driverId === id)) ? 1 : 0);
    const mine = level(me.driverId);
    return road.map((seen) => {
      if (seen === me) return seen;
      const slow = this.lets(cars.findIndex((c) => c.driverId === seen.driverId));
      const o = slow ? { ...seen, ...slow, ...(seen.outside && { outside: { ...seen.outside, ...slow } }) } : seen;
      const shift = Math.round(
        (me.distance + around(me.distance, o.distance, track.length) - o.distance) / track.length +
          level(o.driverId) -
          mine,
      );
      if (shift === 0) return o;
      const move = shift * track.length;
      return {
        ...o,
        distance: o.distance + move,
        ...(o.outside && { outside: { ...o.outside, distance: o.outside.distance + move } }),
      };
    });
  }

  // ---- wolne miejsce na szybkim okrążeniu ----

  private scene(): Scene {
    const { track } = this.host;
    return {
      ...{ track, fast: this.clock('attack'), calm: this.clock('save') },
      gates: gatesOf(track, lapClock(track, roadTempo({ wet: false }, 'attack'))),
      hold: track.water ? track.water.hold : track.hold,
    };
  }

  /** Czy to auto zaraz minie linię i zacznie próbę, na którą jeszcze zdąży. */
  private starting(i: number, time: number): boolean {
    const { track, cars } = this.host;
    if (!STARTS.has(this.state.runners[i]!.stage)) return false;
    const at = mod(cars[i]!.distance, track.length);
    const left = secondsBetween(track, this.clock('save'), at, track.length);
    return left < WAY.soon && time + left < this.deadline;
  }

  /** Czy auto j ma prawo do swojej linii, gdy dojeżdża do auta i, które jest gap metrów przed nim. */
  private first(j: number, i: number, gap: number, time: number): boolean {
    const { track, cars } = this.host;
    const car = cars[j]!;
    if (car.pit || car.out || car.trouble || car.burst) return false;
    const line = track.length - mod(car.distance, track.length);
    // próba, która skończy się na linii przed wolnym autem, za linią nie daje już pierwszeństwa
    if (this.timed(j)) {
      if (this.state.runners[j]!.bad && this.rules.kind === 'quali') return false;
      return gap < line || this.goesOn(j, time + line / Math.max(car.speed, 30));
    }
    // dwa auta przygotowujące się do próby mają równe prawa
    return this.starting(j, time) && !STARTS.has(this.state.runners[i]!.stage);
  }

  /** Czy ten kierowca po mecie od razu zaczyna następną próbę, bez chłodzenia. */
  private goesOn(i: number, at: number): boolean {
    return this.rules.kind === 'practice' && this.onward(i, at).go === 'start';
  }

  /**
   * Ostatnie sekundy przed linią: przygotowanie do próby i miejsce za autem, które zacznie ją wcześniej. Kierowca odpuszcza
   * gaz, ale nie staje, a gdy czas ucieka, jedzie bez czekania.
   */
  private approach(time: number): void {
    const { track, cars } = this.host;
    const calm = this.clock('save');
    this.state.runners.forEach((runner, i) => {
      const car = cars[i]!;
      runner.space = 1;
      if (!STARTS.has(runner.stage) || car.pit) return;
      const at = mod(car.distance, track.length);
      const left = secondsBetween(track, calm, at, track.length);
      if (left > SESSION.settle) return;
      if (left < SESSION.prep) runner.stage = 'prep';
      if (time + left * 1.4 > this.deadline) return;
      const front = cars.reduce((least, o, j) => {
        const { stage } = this.state.runners[j]!;
        if (j === i || o.pit || o.out || (stage !== 'timed' && !STARTS.has(stage))) return least;
        const gap = around(car.distance, o.distance, track.length);
        return gap > 0 && gap < least ? gap : least;
      }, 400);
      const free = front < 400 ? secondsBetween(track, calm, at, at + front) : SESSION.space;
      if (free < SESSION.space) runner.space = Math.max(SESSION.slowest, 1 - (SESSION.space - free) * 0.12);
    });
  }

  /** Wszystkie auta spoza próby: czy, gdzie i po której stronie zrobić teraz miejsce. */
  private giveWay(time: number): void {
    const { cars, track, pits } = this.host;
    const { runners } = this.state;
    const { lane } = pits;
    const scene = this.scene();
    const leaving = cars.flatMap(({ pit }) => (pit?.phase === 'out' ? [(lane.leave - pit.u) / lane.limit] : []));
    cars.forEach((me, i) => {
      const runner = runners[i]!;
      const free = !me.pit && !me.out && !me.trouble && !me.burst && !pits.heading(me);
      if (!free || (runner.stage !== 'in' && !STARTS.has(runner.stage)) || this.host.yellow(me.distance)) {
        runner.way = null;
        return;
      }
      const fast = cars
        .flatMap(({ distance, driverId }, j) => {
          const gap = around(distance, me.distance, track.length);
          return j !== i && gap > -CAR.length - WAY.past && gap < 1200 && this.first(j, i, gap, time)
            ? [{ driverId, gap }]
            : [];
        })
        .sort((a, b) => a.gap - b.gap || (a.driverId < b.driverId ? -1 : 1));
      const barred = (side: -1 | 1, from: number, to: number): boolean =>
        // dwa wolne auta nie zajmują obu stron naraz
        cars.some((o, j) => {
          const { way } = runners[j]!;
          return j !== i && way?.side === -side && Math.abs(around(me.distance, o.distance, track.length)) < WAY.pair;
        }) ||
        // rozbite auto po tej stronie
        cars.some((o) => {
          const at = me.distance + around(me.distance, o.distance, track.length);
          return (o.out && !o.out.cleared && at > from && at < to && o.lateral * side > 0) || false;
        }) ||
        (side === lane.side && this.meetsLeaving(me.distance, to, leaving));
      runner.way = fast.length ? makeWay(scene, me, fast, runner.way, barred) : null;
    });
  }

  /** Czy przy wyjeździe z alei auto spotkałoby kogoś, kto właśnie z niej wraca na tor. */
  private meetsLeaving(distance: number, to: number, leaving: readonly number[]): boolean {
    const { track, pits } = this.host;
    const way = mod(pits.lane.exit - distance, track.length);
    if (leaving.length === 0 || distance + way > to + 60) return false;
    const at = mod(distance, track.length);
    const mine = secondsBetween(track, this.clock('save'), at, at + way);
    return leaving.some((s) => Math.abs(s - mine) < SESSION.clear[0]);
  }

  /** Jak kierowca auta spoza próby ma jechać w tym kroku; null na próbie. */
  driving(i: number): Letting | null {
    const { track, cars } = this.host;
    const { stage, way, space } = this.state.runners[i]!;
    if (stage === 'timed' || this.apart) return null;
    const { distance } = cars[i]!;
    const side = way?.side ?? 0;
    // komu ktoś szybki siedzi na ogonie, ten nie robi sobie teraz miejsca z przodu
    const ease = way ? way.ease : space;
    return {
      side,
      lat: way && side !== 0 && distance < way.until ? way.lat : null,
      top: ease < 1 ? speedAt(track, this.clock('save'), distance) * ease : null,
    };
  }

  /** Strona, na której wolne auto zostawiło już wolną linię, albo ta, na którą właśnie zjeżdża. */
  private lets(i: number): Pick<Seen, 'calm' | 'lets' | 'open' | 'place'> | null {
    const { track, cars, pits } = this.host;
    const car = cars[i]!;
    const { stage, way } = this.state.runners[i]!;
    if (stage === 'timed') return null;
    const side = way?.side || (pits.heading(car) ? pits.lane.side : 0);
    if (side === 0) return { calm: true };
    const place = way?.side ? { place: way.lat } : {};
    const there = way?.side ? settled(way.side, car.lateral, way.lat) && car.distance < way.until : false;
    return { calm: true, lets: side, open: there || offLine(track, side, car.distance, car.lateral, 30), ...place };
  }
}

/** Polecenie dla kierowcy auta spoza próby: strona, położenie w poprzek toru i największa prędkość (m/s). */
export interface Letting {
  readonly side: -1 | 0 | 1;
  readonly lat: number | null;
  readonly top: number | null;
}
