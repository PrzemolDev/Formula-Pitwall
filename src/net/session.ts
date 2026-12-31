/**
 * Wyścig prowadzony przez serwer, widziany z przeglądarki. Ma te same metody co lokalna sesja i pętla, więc reszta gry
 * nie musi wiedzieć, skąd pochodzi. Przeglądarka liczy kroki dopiero po potwierdzeniu serwera i z jego poleceniami.
 */
import { DT, type Tempo } from '../sim/params.ts';
import { MAX_STEPS } from '../sim/loop.ts';
import { Race, type SavedRace } from '../sim/race.ts';
import { stateHash } from '../sim/replay.ts';
import type { CommandResult } from '../sim/session.ts';
import type { Command, Order } from '../sim/types.ts';
import { PlayClock } from './clock.ts';
import { CHECK_EVERY, type RaceInfo } from './protocol.ts';

/** Co podświetlić, dopóki polecenie jest w drodze: tempo po nazwie, reszta po rodzaju. */
export type OrderKey = Tempo | Exclude<Order['type'], 'tempo'>;
const keyOf = (o: Order): OrderKey => (o.type === 'tempo' ? o.tempo : o.type);

/** Polecenie wysłane, którego skutku jeszcze nie widać. */
interface Sent {
  readonly key: OrderKey;
  readonly n: number;
  /** Krok wykonania nadany przez serwer. */
  step: number | null;
  readonly at: number;
}

/** Tyle ms przeglądarka czeka na odpowiedź na polecenie. */
const ANSWER_TIME = 4000;

export interface Outbox {
  /** Zwraca false, gdy nie ma połączenia. */
  order(race: number, n: number, driverId: string, order: Order): boolean;
  /** Gracz jest gotowy na światła. Zwraca false, gdy nie ma połączenia. */
  placed(race: number): boolean;
  check(race: number, step: number, hash: string): void;
  now(): number;
}

export class RemoteSession {
  readonly info: RaceInfo;
  readonly me: string;
  race: Race;
  /** Odmowa ostatniego polecenia, do pokazania graczowi. */
  refusal: string | null = null;
  /** Klawisz polecenia, które wyścig właśnie wykonał: do krótkiego potwierdzenia na ekranie. Czyta i zeruje go gra. */
  confirmed: OrderKey | null = null;
  private sent: Sent | null = null;
  private lastNumber = 0;
  readonly loop: RemoteLoop;
  private readonly out: Outbox;
  private readonly hold: boolean;
  private placed = false;

  constructor(info: RaceInfo, me: string, out: Outbox, saved?: SavedRace, lastNumber = 0, hold = false) {
    this.hold = hold;
    this.info = info;
    this.me = me;
    this.out = out;
    this.race = saved ? Race.load(info.config, saved) : new Race(info.config);
    this.lastNumber = lastNumber;
    this.loop = new RemoteLoop(this, out);
  }

  /** Serwer trzyma wszystkich na polach startowych, aż każdy obejrzy prezentację. */
  get held(): boolean {
    return this.hold && this.loop.clock.confirmed === 0;
  }
  /** Zgłasza raz, że ten gracz jest gotowy na światła. */
  place(): void {
    if (this.held && !this.placed) this.placed = this.out.placed(this.info.race);
  }

  setTempo(_client: string, driverId: string, tempo: Tempo): CommandResult {
    return this.order('', driverId, { type: 'tempo', tempo });
  }
  defend(_client: string, driverId: string): CommandResult {
    return this.order('', driverId, { type: 'defend' });
  }

  /** Klawisz do podświetlenia: polecenie w drodze do serwera albo czekające na swój krok. */
  get pending(): OrderKey | null {
    if (this.sent && this.sent.step !== null && this.race.step > this.sent.step) {
      this.confirmed = this.sent.key;
      this.sent = null;
    }
    // serwer nie odpowiedział wcale: lepiej to powiedzieć, niż czekać bez końca
    if (this.sent?.step === null && this.out.now() - this.sent.at > ANSWER_TIME) {
      this.sent = null;
      this.refusal = 'Polecenie nie dotarło, spróbuj jeszcze raz';
    }
    return this.sent?.key ?? null;
  }

  order(_client: string, driverId: string, order: Order): CommandResult {
    const n = this.lastNumber + 1;
    if (!this.out.order(this.info.race, n, driverId, order)) {
      this.refusal = 'Brak połączenia: polecenie nie zostało wysłane';
      return { ok: false, reason: this.refusal };
    }
    this.lastNumber = n;
    this.refusal = null;
    this.sent = { key: keyOf(order), n, step: null, at: this.out.now() };
    return { ok: true, command: { ...order, step: this.race.step, driverId } };
  }

  // ---- wiadomości serwera ----
  command(command: Command): void {
    this.race.submit(command);
    if (
      command.type !== 'direction' &&
      command.type !== 'sky' &&
      command.driverId === this.me &&
      this.sent?.key === keyOf(command)
    )
      this.sent.step ??= command.step;
  }
  answer(n: number, reason: string | null): void {
    if (reason === null) return;
    this.refusal = reason;
    if (this.sent?.n === n) this.sent = null;
  }
}

/** Odpowiednik FixedLoop, w którym czas wyznacza serwer. */
export class RemoteLoop {
  /** Przyspieszenie czasu nie działa w sieci: wszyscy oglądają ten sam wyścig. */
  readonly rate = 1;
  alpha = 0;
  /** Wywoływane przed każdym krokiem, żeby widok zapamiętał poprzednie położenie aut. */
  beforeStep: () => void = () => undefined;
  readonly clock: PlayClock;
  private readonly session: RemoteSession;
  private readonly out: Outbox;

  constructor(session: RemoteSession, out: Outbox) {
    this.session = session;
    this.out = out;
    this.clock = new PlayClock(session.race.step);
  }

  advance(seconds: number): number {
    const { race, info } = this.session;
    const target = this.clock.advance(seconds, this.out.now());
    let steps = 0;
    while (race.step < target && !race.over && steps < MAX_STEPS) {
      this.beforeStep();
      race.advance();
      steps++;
      if (race.step % CHECK_EVERY === 0) this.out.check(info.race, race.step, stateHash(race, false));
    }
    this.alpha = race.over ? 1 : Math.min(1, Math.max(0, this.clock.position - race.step));
    return steps;
  }

  /** Ile sekund obraz jest za serwerem. */
  get behind(): number {
    return (this.clock.confirmed - this.session.race.step) * DT;
  }
}
