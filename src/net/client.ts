/**
 * Połączenie przeglądarki z serwerem gry: przywitanie, pokój, wyścig i powrót po zerwaniu. Nie zna widoku ani React.
 * Działa też w Node.js, dzięki czemu testy używają dokładnie tego samego klienta co gracz.
 */
import type { Look } from '../look/look.ts';
import { rulesetName } from '../rules/fia2025.ts';
import { MODEL_VERSION } from '../sim/params.ts';
import { lapsOn, setupOf, type RaceSetup } from '../sim/setup.ts';
import { CLOSE, PROTOCOL, unpack, type FromClient, type FromServer, type RoomState } from './protocol.ts';
import { RemoteSession } from './session.ts';
import { fitFormat } from '../weekend/weekend.ts';
import type { Compound } from '../sim/pit/state.ts';
import type { Order } from '../sim/types.ts';

/** Część WebSocket, której używamy. */
export interface Socket {
  readonly readyState: number;
  onopen: ((e: never) => void) | null;
  onmessage: ((e: never) => void) | null;
  onclose: ((e: never) => void) | null;
  onerror: ((e: never) => void) | null;
  send(text: string): void;
  close(): void;
}

export type NetStatus =
  /** pierwsze łączenie */
  | 'connecting'
  | 'online'
  /** połączenie zerwane, klient sam próbuje wrócić */
  | 'lost'
  /** serwer odmówił albo gra jest otwarta w innej karcie: próby nic nie dadzą */
  | 'refused';

export interface NetOptions {
  readonly open: () => Socket;
  readonly room: string;
  readonly host?: string;
  readonly now: () => number;
  /** Klucz miejsca: zawsze ten sam dla tej przeglądarki i pokoju, także po odświeżeniu strony. */
  readonly token: () => string;
  /** Co ile ms sprawdzać połączenie; testy skracają. */
  readonly watchEvery?: number;
  readonly silence?: number;
}

/** Po tylu ms ciszy uznajemy połączenie za zerwane. Serwer odzywa się co najmniej raz na 2 s. */
const SILENCE = 5000;
const WATCH = 1000;
const OPEN = 1;
/** Ile ms widać błąd zgłoszony przez serwer. */
const PROBLEM_TIME = 4000;
/** Po tylu ms bez odpowiedzi na start można go wysłać jeszcze raz. */
const START_TIME = 4000;

export class NetClient {
  status: NetStatus = 'connecting';
  /** Wyjaśnienie odmowy albo ostatni błąd z serwera. */
  problem: string | null = null;
  room: RoomState | null = null;
  driverId: string | null = null;
  host = false;
  session: RemoteSession | null = null;
  /** Wygląd bolidów wybrany przez graczy w pokoju. */
  readonly looks: Record<string, Look | null> = {};
  private look: Look | null = null;
  private name: string | null = null;
  private tyres: Compound | null = null;
  /** Ile razy serwer przysłał poprawny stan po różnicy albo powrocie. */
  restores = 0;
  /** Nowy wyścig albo stan w toku (fresh = false). */
  onRace: (session: RemoteSession, fresh: boolean) => void = () => undefined;
  /** Gospodarz wrócił ze wszystkimi do pokoju. */
  onLobby: () => void = () => undefined;
  /** Ktoś zmienił wygląd bolidu. */
  onLook: () => void = () => undefined;
  onChange: () => void = () => undefined;
  private socket: Socket | null = null;
  /** Gospodarz wysłał start i czeka na wyścig: do tego czasu przycisk jest zablokowany. */
  get starting(): boolean {
    return this.options.now() < this.startUntil;
  }
  /** Czy serwer choć raz odpowiedział: bez tego nie wiadomo, czy adres jest dobry. */
  answered = false;
  private startUntil = -Infinity;
  private heard = 0;
  private problemUntil = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly options: NetOptions;

  constructor(options: NetOptions) {
    this.options = options;
    this.connect();
    this.timer = setInterval(() => this.watch(), options.watchEvery ?? WATCH);
  }

  // ---- akcje gracza ----
  /** Nazwa z profilu gracza. Klient podaje ją po każdym połączeniu, tak samo jak wygląd i opony. */
  setName(name: string): void {
    this.name = name;
    this.send({ t: 'name', name });
  }
  /** Wygląd mojego bolidu. Klient wysyła go też po każdym połączeniu, bo serwer mógł zostać uruchomiony od nowa. */
  setLook(look: Look | null): void {
    this.look = look;
    this.send({ t: 'look', look });
  }
  setTyres(compound: Compound): void {
    this.tyres = compound;
    this.send({ t: 'tyres', compound });
  }
  takeSeat(driverId: string): void {
    this.send({ t: 'seat', driverId });
  }
  setReady(on: boolean): void {
    this.send({ t: 'ready', on });
  }
  /** move: zgoda na przesadzenie graczy, których bolidów nie ma w mniejszej stawce. */
  setup(change: Partial<RaceSetup>, move = false): void {
    if (!this.room) return;
    const next = setupOf({ ...this.room, ...change });
    // po zmianie toru na taki z krótszym Grand Prix dystans skraca się razem z nim
    this.send({ t: 'setup', ...fitFormat({ ...next, laps: lapsOn(next.track, next.laps) }), ...(move && { move }) });
  }
  freeSeat(driverId: string): void {
    this.send({ t: 'free', driverId });
  }
  start(): void {
    if (this.starting || !this.room) return;
    if (this.send({ t: 'start', after: this.room.races })) this.startUntil = this.options.now() + START_TIME;
    this.onChange();
  }
  backToLobby(): void {
    this.send({ t: 'lobby' });
  }

  endWeekend(): void {
    this.send({ t: 'endWeekend' });
  }

  /** Kończy pracę klienta na dobre. */
  stop(): void {
    clearInterval(this.timer);
    this.drop();
  }

  // ---- połączenie ----
  private connect(): void {
    this.drop();
    this.heard = this.options.now();
    let socket: Socket;
    try {
      socket = this.options.open();
    } catch {
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      const { room, host, token } = this.options;
      this.send({
        t: 'hello',
        protocol: PROTOCOL,
        model: MODEL_VERSION,
        rules: rulesetName,
        room,
        token: token(),
        ...(host ? { host } : {}),
      });
    };
    socket.onmessage = (e: { data: unknown }) => {
      this.heard = this.options.now();
      this.answered = true;
      this.receive(unpack<FromServer>(String(e.data)));
    };
    socket.onclose = (e: { code: number }) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (e.code === CLOSE.elsewhere) this.problem = 'Gra jest otwarta w innej karcie. Tutaj została zatrzymana.';
      const final = e.code === CLOSE.elsewhere || e.code === CLOSE.refused;
      this.status = final ? 'refused' : 'lost';
      this.onChange();
    };
    socket.onerror = () => undefined;
  }

  private drop(): void {
    const { socket } = this;
    if (!socket) return;
    this.socket = null;
    socket.onopen = socket.onmessage = socket.onclose = null;
    try {
      socket.close();
    } catch {
      // gniazdo mogło się jeszcze nie otworzyć
    }
  }

  /** Raz na sekundę: cisza oznacza zerwane połączenie, a zerwane połączenie trzeba nawiązać od nowa. */
  private watch(): void {
    if (this.status === 'refused') return;
    const quiet = this.options.now() - this.heard > (this.options.silence ?? SILENCE);
    if (this.socket && !quiet) return;
    if (this.status === 'online') {
      this.status = 'lost';
      this.onChange();
    }
    this.connect();
  }

  private send(m: FromClient): boolean {
    if (!this.socket || this.socket.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(m));
    return true;
  }

  private receive(m: FromServer): void {
    switch (m.t) {
      case 'welcome':
        this.driverId = m.driverId;
        this.host = m.host;
        this.status = 'online';
        this.problem = null;
        if (this.name) this.send({ t: 'name', name: this.name });
        this.send({ t: 'look', look: this.look });
        if (this.tyres) this.send({ t: 'tyres', compound: this.tyres });
        break;
      case 'look':
        this.looks[m.driverId] = m.look;
        this.onLook();
        break;
      case 'you':
        this.driverId = m.driverId;
        break;
      case 'room':
        this.room = m.room;
        if (this.options.now() > this.problemUntil) this.problem = null;
        if (m.room.phase === 'lobby' && this.session) {
          this.session = null;
          this.onLobby();
        }
        break;
      case 'race':
      case 'state': {
        const saved = m.t === 'state' ? m.saved : undefined;
        const { race, config, names, stage, hold } = m;
        const outbox = {
          order: (id: number, n: number, driverId: string, order: Order) =>
            this.status === 'online' && this.send({ t: 'cmd', race: id, n, driverId, ...order }),
          placed: (id: number) => this.send({ t: 'placed', race: id }),
          check: (id: number, step: number, hash: string) => void this.send({ t: 'check', race: id, step, hash }),
          now: this.options.now,
        };
        const n = m.t === 'state' ? m.n : 0;
        // w weekendzie wybór opon dotyczy jednego wyścigu
        if (stage) this.tyres = null;
        this.session = new RemoteSession({ race, config, names, stage }, this.driverId!, outbox, saved, n, hold);
        if (saved) this.restores++;
        this.startUntil = -Infinity;
        this.onRace(this.session, !saved);
        break;
      }
      case 'cmd':
        if (m.race === this.session?.info.race) this.session.command(m.command);
        return;
      case 'tick':
        if (m.race === this.session?.info.race) this.session.loop.clock.confirm(m.step, this.options.now());
        return;
      case 'ack':
        if (m.race === this.session?.info.race) this.session.answer(m.n, m.reason);
        return;
      case 'error':
        this.startUntil = -Infinity;
        this.problem = m.text;
        this.problemUntil = this.options.now() + PROBLEM_TIME;
        break;
    }
    this.onChange();
  }
}
