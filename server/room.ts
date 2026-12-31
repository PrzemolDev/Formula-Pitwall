/**
 * Pokój gry: kto siedzi w którym bolidzie, kiedy rusza wyścig i jaki jest jego stan. To jedyne miejsce, w którym
 * wyścig przez sieć jest rozstrzygany. Przeglądarki liczą ten sam wyścig tylko po to, żeby go płynnie pokazać.
 *
 * Klasa nie zna gniazd ani zegara: dostaje połączenia i czas z zewnątrz, więc testy sprawdzają ją bez sieci.
 */
import { newSeed } from '../src/seed.ts';
import type { Look } from '../src/look/look.ts';
import { rulesetName } from '../src/rules/fia2025.ts';
import { DT, MODEL_VERSION } from '../src/sim/params.ts';
import type { Race } from '../src/sim/race.ts';
import { record, stateHash, type Recording } from '../src/sim/replay.ts';
import { RaceSession } from '../src/sim/session.ts';
import {
  DEFAULT_SETUP,
  driver,
  DRIVERS,
  PLAYER_ID,
  RIVAL_ID,
  roster,
  setupConfig,
  setupOf,
  skyFor,
  startTyre,
  withTyres,
} from '../src/sim/setup.ts';
import type { Compound } from '../src/sim/pit/state.ts';
import { compoundsFor, type RaceConfig } from '../src/sim/types.ts';
import type { SkyStart } from '../src/sim/weather.ts';
import {
  CHECK_EVERY,
  cleanName,
  CLOSE,
  FULL,
  MAX_PLAYERS,
  pack,
  PROTOCOL,
  readClient,
  TICK_EVERY,
  type FromClient,
  type FromServer,
  type RaceInfo,
  type RoomState,
} from '../src/net/protocol.ts';
import {
  atBreak,
  configOf,
  fitFormat,
  forecastOf,
  infoOf,
  liveOf,
  newWeekend,
  nextSession,
  readResult,
  resumed,
  sessionsOf,
  withSession,
  type SavedWeekend,
  type SessionPlan,
  type WeekendInfo,
} from '../src/weekend/weekend.ts';
import { adviceFor } from '../src/weekend/briefing.ts';

/** Połączenie z jedną przeglądarką. */
export interface Link {
  send(text: string): void;
  close(code: number, reason: string): void;
}

export interface RoomOptions {
  readonly code: string;
  readonly hostKey: string;
  readonly log?: (text: string) => void;
  /** Zapis zakończonego wyścigu albo wyścigu, w którym wykryto różnicę. */
  readonly save?: (name: string, recording: Recording & { names: Readonly<Record<string, string>> }) => void;
  /** Zapis weekendu po każdej zmianie. Null: gospodarz zamknął ten weekend i nie ma do czego wracać. */
  readonly keep?: (id: string, weekend: SavedWeekend | null) => void;
  /** Weekend sprzed wyłączenia serwera. */
  readonly resume?: SavedWeekend | null;
  /** Wiadomość dla gospodarza na początek. */
  readonly notice?: string | null;
}

interface Member {
  readonly token: string;
  readonly host: boolean;
  name: string;
  driverId: string;
  ready: boolean;
  link: Link | null;
  ping: number | null;
  /** Od kiedy nie ma połączenia (ms). */
  goneAt: number;
  /** Inżynier przejął kwalifikacje nieobecnego gracza. */
  covered: boolean;
  /** Numer ostatniego polecenia w tym wyścigu i odpowiedzi na ostatnie z nich, na wypadek powtórek. */
  lastCommand: number;
  answers: Map<number, string | null>;
  /** Czy jedzie w bieżącym wyścigu. Kto dołączył w trakcie, czeka na następny. */
  racing: boolean;
  look: Look | null;
  /** Opony na start. */
  /** Pierwsze opony wybrane przez gracza. Null: podpowiedziane do toru i dystansu. */
  tyres: Compound | null;
  /** Wygląd bolidów, który ta przeglądarka już dostała. */
  seen: Map<string, Look | null>;
}

interface Running {
  readonly info: RaceInfo;
  readonly session: RaceSession;
  readonly hashes: Map<number, string>;
  announced: number;
  /** Ile wpisów dziennika poleceń sprawdzono już pod kątem decyzji o pogodzie. */
  told: number;
  checks: number;
  differences: number;
  saved: boolean;
  /** Część kwalifikacji, której przerwa ma już zapis, i czy wynik sesji jest już w weekendzie. */
  part: number;
  closed?: boolean;
  /** Prezentacja przed startem: ile ms jeszcze najwyżej czekać i kto już jest gotowy. Null: czas wyścigu płynie. */
  hold: { left: number; readonly placed: Set<string> } | null;
}

/** Kolejność, w jakiej goście dostają wolne auta. */
const SEATS = [RIVAL_ID, 'fer', 'var', 'sor', PLAYER_ID, ...DRIVERS.slice(5).map((d) => d.id)];
/** Po tylu ms bez połączenia miejsce w pokoju się zwalnia. W trakcie wyścigu czeka do końca. */
const KEEP_SEAT = 60_000;
/** Po tylu ms bez połączenia w treningu i kwalifikacjach próby gracza prowadzi inżynier. */
const COVER = 10_000;
/** Gdy komputer gospodarza zatnie się na dłużej, wyścig po prostu trwa dłużej, zamiast przeskoczyć do przodu. */
const LONGEST_STALL = 1000;
const PING_REPORT = 2000;
/** Najdłuższe czekanie na graczy, którzy oglądają prezentację albo wczytują tor. Prezentacja trwa 8 s. */
export const HOLD = 20_000;
/** Ile wiadomości na sekundę wolno wysłać jednej przeglądarce i jaki ma zapas. */
const RATE = 20;
const BURST = 60;
/** Duża wiadomość, czyli wygląd z obrazkami, zużywa zapas tak jak kilka małych: jedna na tyle znaków. */
const BIG = 16_384;
/** Ile ostatnich odpowiedzi na polecenia gracza pamięta pokój. */
const REMEMBERED = 40;

/** Konfiguracja dla graczy: bez ziarna pogody, które zdradza cały jej przebieg. */
const openConfig = ({ skySeed: _, ...config }: RaceConfig): RaceConfig => config;

export class Room {
  private members: Member[] = [];
  private setup = DEFAULT_SETUP;
  private running: Running | null = null;
  private races = 0;
  /**
   * Ziarno pogody najbliższego wyścigu. Losuje się osobno, bo ziarno wyścigu znają wszyscy, i zmienia dopiero po starcie,
   * więc przestawianie ustawień w tę i z powrotem nie losuje gospodarzowi wygodniejszej pogody.
   */
  private skySeed = newSeed();
  private outlook: { readonly key: string; readonly sky: SkyStart } | null = null;
  /** Trwający albo właśnie skończony weekend. Dopóki trwa, jego zasad i miejsc nie da się zmienić. */
  private saved: SavedWeekend | null;
  private notice: string | null;
  private last: number;
  private rest = 0;
  private reported = 0;
  private readonly options: RoomOptions;

  constructor(options: RoomOptions, now: number) {
    this.options = options;
    this.last = now;
    this.saved = options.resume ?? null;
    this.notice = options.notice ?? null;
    if (this.saved) this.setup = this.saved.weekend.setup;
  }

  // ---- połączenia ----

  /** Nowe połączenie. Do chwili przywitania nie należy do nikogo. */
  connect(link: Link): {
    message: (text: string, now: number) => void;
    closed: (now: number) => void;
    ping: (ms: number) => void;
  } {
    let member: Member | null = null;
    let budget = BURST;
    let spent = 0;
    return {
      message: (text, now) => {
        budget = Math.min(BURST, budget + ((now - spent) / 1000) * RATE);
        spent = now;
        budget -= Math.ceil(text.length / BIG);
        if (budget < 0) return;
        const m = readClient(text);
        if (!m) return this.tell(link, { t: 'error', text: 'Serwer nie rozumie tej wiadomości. Odśwież stronę.' });
        if (m.t === 'hello') {
          if (!member) member = this.welcome(link, m, now);
        } else if (member?.link === link) this.handle(member, m);
      },
      closed: (now) => {
        // połączenie mogło zostać zastąpione nowszym, wtedy jego koniec nikogo nie rozłącza
        if (member?.link !== link) return;
        member.link = null;
        member.ping = null;
        member.goneAt = now;
        this.log(`${this.nameOf(member)}: brak połączenia`);
        this.announce();
      },
      ping: (ms) => {
        if (member?.link === link) member.ping = Math.round(ms);
      },
    };
  }

  private welcome(link: Link, m: Extract<FromClient, { t: 'hello' }>, now: number): Member | null {
    const refuse = (text: string, code: number = CLOSE.refused): null => {
      this.tell(link, { t: 'error', text });
      link.close(code, 'odmowa');
      return null;
    };
    if (m.room !== this.options.code)
      return refuse('Ten link jest nieaktualny. Poproś gospodarza o nowy, z bieżącego uruchomienia serwera.');
    if (m.protocol !== PROTOCOL || m.model !== MODEL_VERSION || m.rules !== rulesetName)
      return refuse('Ta karta ma inną wersję gry niż serwer. Odśwież stronę.');
    const isHost = m.host !== undefined && m.host === this.options.hostKey;
    let member = this.members.find((x) => x.token === m.token || (isHost && x.host));
    if (!member) {
      this.dropGone(now);
      if (this.members.length >= MAX_PLAYERS)
        return refuse('Pokój jest pełny: wszystkie bolidy są zajęte. Próbuję dalej.', FULL);
      // po wznowieniu weekendu miejsce poznaje się po nazwie, bo klucze dotyczą poprzedniego uruchomienia
      const order = [...(isHost ? [PLAYER_ID] : []), ...this.leftSeats(), ...SEATS];
      const free = (id: string): boolean =>
        this.runs(id) &&
        this.members.every((x) => x.driverId !== id) &&
        // bolid gospodarza czeka na niego, dopóki są inne wolne
        (isHost || id !== PLAYER_ID || this.members.some((x) => x.host));
      const driverId = order.find(free);
      if (!driverId) return refuse('Najpierw musi dołączyć gospodarz. Próbuję dalej.', FULL);
      member = {
        token: m.token,
        host: isHost,
        name: '',
        driverId,
        ready: false,
        link: null,
        ping: null,
        goneAt: now,
        covered: false,
        lastCommand: 0,
        answers: new Map(),
        racing: false,
        look: null,
        tyres: null,
        seen: new Map(),
      };
      this.members.push(member);
    }
    const old = member.link;
    member.link = link;
    member.seen.clear();
    old?.close(CLOSE.elsewhere, 'nowsza karta');
    this.tell(link, { t: 'welcome', driverId: member.driverId, host: member.host });
    this.log(`${this.nameOf(member)}: ${old ? 'nowa karta' : 'połączenie'}, bolid #${driver(member.driverId).number}`);
    this.announce();
    if (this.running && member.racing) this.sendState(member);
    return member;
  }

  // ---- wiadomości graczy ----

  private handle(member: Member, m: FromClient): void {
    const { running } = this;
    const refuse = (text: string): void => this.send(member, { t: 'error', text });
    switch (m.t) {
      case 'hello':
        return;
      case 'name':
        member.name = cleanName(m.name);
        this.findSeat(member);
        return this.announce();
      case 'seat':
        if (running) return refuse('Bolid można zmienić dopiero w pokoju.');
        if (!this.runs(m.driverId)) return refuse('Ten bolid nie jedzie w tej stawce.');
        if (this.members.some((x) => x !== member && x.driverId === m.driverId))
          return refuse('Ten bolid jest już zajęty.');
        // w środku weekendu bolid ma już wyniki, więc nie da się przesiąść na lepszy
        if (this.going && !this.leftSeats().includes(m.driverId))
          return refuse('W czasie weekendu można wrócić tylko do bolidu, którym jechał człowiek.');
        member.driverId = m.driverId;
        member.ready = false;
        this.send(member, { t: 'you', driverId: m.driverId });
        return this.announce();
      case 'ready':
        if (running) return;
        member.ready = m.on;
        return this.announce();
      case 'look':
        // po powrocie do gry przychodzi to samo, więc nie trzeba rozsyłać obrazków jeszcze raz
        if (JSON.stringify(m.look) !== JSON.stringify(member.look)) member.look = m.look;
        return this.shareLooks();
      case 'tyres':
        member.tyres = m.compound;
        return;
      case 'cmd':
        return this.command(member, m);
      case 'check':
        return this.check(member, m);
      case 'placed':
        if (m.race === running?.info.race) running.hold?.placed.add(member.token);
        return;
      case 'setup':
      case 'free':
      case 'start':
      case 'lobby':
      case 'endWeekend':
        if (!member.host) return refuse('To może zrobić tylko gospodarz.');
        return this.hostOrder(m, refuse);
    }
  }

  private hostOrder(m: FromClient, refuse: (text: string) => void): void {
    if (m.t === 'start') {
      // podwójne kliknięcie albo powtórzona wiadomość: ten wyścig już ruszył
      if (m.after !== this.races) return this.announce();
      const waiting = this.waiting();
      return waiting ? refuse(waiting) : this.start();
    }
    if (m.t === 'lobby') {
      this.finishRecording('przerwany');
      this.running = null;
      for (const x of this.members) x.ready = x.racing = false;
      return this.announce();
    }
    if (this.running) return refuse('Najpierw wróć do pokoju.');
    if (m.t === 'endWeekend') {
      if (this.going) this.options.keep?.(this.saved!.weekend.id, null);
      this.saved = this.notice = null;
      for (const x of this.members) x.ready = false;
      return this.announce();
    }
    if (m.t === 'setup') {
      if (this.going) return refuse('Trwa weekend. Najpierw go dokończcie albo zakończ go przed czasem.');
      this.saved = this.notice = null;
      const next = fitFormat(setupOf(m));
      const without = this.members.filter((x) => roster(next.cars).every((d) => d.id !== x.driverId));
      // mniejsza stawka nie zabiera nikomu miejsca po cichu: gospodarz potwierdza, a gracz dostaje wolny bolid
      if (without.length && !m.move)
        return refuse(`W tej stawce nie ma bolidu, którym jedzie ${without.map((x) => this.nameOf(x)).join(', ')}.`);
      this.setup = next;
      for (const x of without) this.reseat(x);
      // zmienione zasady trzeba zaakceptować od nowa
      for (const x of this.members) x.ready = false;
    }
    if (m.t === 'free') {
      const gone = this.members.find((x) => x.driverId === m.driverId && !x.host);
      if (!gone) return;
      this.members = this.members.filter((x) => x !== gone);
      if (gone.link) this.tell(gone.link, { t: 'error', text: 'Gospodarz zwolnił Twoje miejsce.' });
      gone.link?.close(CLOSE.refused, 'miejsce zwolnione');
      this.log(`${this.nameOf(gone)}: miejsce zwolnione przez gospodarza`);
    }
    this.announce();
  }

  /** Weekend zaczęty i jeszcze nieskończony. */
  private get going(): boolean {
    return this.saved !== null && nextSession(this.saved.weekend) !== null;
  }
  /** Bolidy, którymi w tym weekendzie jechali ludzie, a teraz są wolne. */
  private leftSeats(): string[] {
    if (!this.going) return [];
    return Object.keys(this.saved!.weekend.humans).filter((id) => this.members.every((x) => x.driverId !== id));
  }
  /** Gracz znany z nazwy wraca do swojego bolidu, jeśli nikt go nie zajął. */
  private findSeat(member: Member): void {
    if (this.running || !this.going) return;
    const { weekend } = this.saved!;
    const mine = (id: string): boolean => weekend.humans[id] === member.name;
    const own = Object.keys(weekend.humans).find(mine);
    if (!own || mine(member.driverId)) return;
    const there = this.members.find((x) => x.driverId === own);
    // dwie osoby mogły usiąść odwrotnie, zanim podały nazwy; kto ma tę samą nazwę, zostaje
    if (there && (there.name === member.name || there.host)) return;
    const seat = (x: Member, id: string): void => {
      x.driverId = id;
      this.send(x, { t: 'you', driverId: id });
    };
    if (there) seat(there, member.driverId);
    seat(member, own);
  }

  /** Czy ten bolid jedzie w obecnej stawce. */
  private runs(driverId: string): boolean {
    return roster(this.setup.cars).some((d) => d.id === driverId);
  }
  /** Przesadza gracza na wolny bolid. Ludzi jest najwyżej tylu, ile bolidów w najmniejszej stawce, więc zawsze jakiś jest. */
  private reseat(member: Member): void {
    const free = SEATS.find((id) => this.runs(id) && this.members.every((x) => x.driverId !== id));
    if (!free) return;
    const { number } = driver(member.driverId);
    member.driverId = free;
    this.log(`${this.nameOf(member)}: bolid #${driver(free).number} zamiast #${number}, bo stawka jest mniejsza`);
    this.send(member, { t: 'you', driverId: free });
    this.send(member, {
      t: 'error',
      text: `Stawka ma teraz mniej bolidów. Jedziesz bolidem ${driver(free).number} zamiast ${number}.`,
    });
  }

  /**
   * Polecenie działa od kroku, w którym dotarło do serwera. Nie ma więc spóźnionych poleceń ani cofania czasu:
   * o kolejności dwóch poleceń decyduje to, które przyszło pierwsze.
   */
  private command(member: Member, m: Extract<FromClient, { t: 'cmd' }>): void {
    const { running } = this;
    const answer = (reason: string | null): void => {
      member.answers.set(m.n, reason);
      member.answers.delete(m.n - REMEMBERED);
      this.send(member, { t: 'ack', race: m.race, n: m.n, reason });
    };
    if (!running || !member.racing || m.race !== running.info.race) return answer('Ten wyścig już się skończył.');
    // powtórzona wiadomość nie działa drugi raz i dostaje tę samą odpowiedź co za pierwszym razem
    if (m.n <= member.lastCommand)
      return answer(member.answers.has(m.n) ? member.answers.get(m.n)! : 'To polecenie jest nieaktualne.');
    member.lastCommand = m.n;
    const { session } = running;
    const { t: _, race: _race, n: _n, driverId, ...order } = m;
    const result = session.order(member.token, driverId, order);
    if (!result.ok) return answer(result.reason);
    this.toRacers({ t: 'cmd', race: m.race, command: result.command });
    answer(null);
  }

  private check(member: Member, m: Extract<FromClient, { t: 'check' }>): void {
    const { running } = this;
    if (!running || !member.racing || m.race !== running.info.race) return;
    const mine = running.hashes.get(m.step);
    if (mine === undefined) return;
    running.checks++;
    if (mine === m.hash) return;
    running.differences++;
    this.log(`${this.nameOf(member)}: inny stan w kroku ${m.step} (${m.hash} zamiast ${mine}), wysyłam poprawny`);
    this.store(`wyscig-${running.info.race}-roznica-krok-${m.step}`);
    this.sendState(member);
  }

  // ---- wyścig ----

  /** Dlaczego nie można jeszcze zacząć. */
  private waiting(): string | null {
    const gone = this.members.filter((x) => !x.link).map((x) => this.nameOf(x));
    if (gone.length) return `Bez połączenia: ${gone.join(', ')}`;
    if (this.running) return null;
    const busy = this.members.filter((x) => !x.host && !x.ready).map((x) => this.nameOf(x));
    return busy.length ? `Czekamy na gotowość: ${busy.join(', ')}` : null;
  }

  private start(): void {
    const again = this.running !== null;
    this.finishRecording('przerwany');
    const seats = new Map(this.members.map((x) => [x.token, x.driverId]));
    const humans = new Set(seats.values());
    const names = Object.fromEntries(this.members.map((x) => [x.driverId, this.nameOf(x)]));
    const stage = this.openStage(names);
    // bez własnego wyboru każdy rusza na oponach, które widzi jako radę inżyniera
    const usual = (driverId: string): Compound =>
      stage?.kind === 'race'
        ? adviceFor(this.saved!.weekend, stage, forecastOf(this.saved!.weekend, stage), driverId)
        : startTyre(this.setup, this.forecast);
    const allowed = compoundsFor(this.setup);
    const tyres = Object.fromEntries(
      this.members.map((x) => [x.driverId, x.tyres && allowed.includes(x.tyres) ? x.tyres : usual(x.driverId)]),
    );
    const half = stage && this.saved!.live?.id === stage.id ? this.saved!.live : null;
    const config = stage
      ? configOf(this.saved!.weekend, stage, humans)
      : setupConfig(this.setup, newSeed(), humans, this.skySeed);
    const session = new RaceSession(
      half || (stage && stage.kind !== 'race') ? config : withTyres(config, tyres),
      seats,
      half ? resumed(half, humans) : undefined,
    );
    if (!stage) this.skySeed = newSeed();
    this.outlook = null;
    const info = { race: ++this.races, config: openConfig(session.race.config), names, stage };
    this.running = {
      ...{ info, session, hashes: new Map(), checks: 0, differences: 0, saved: false },
      // wznowiona sesja ma już za sobą część kroków i decyzji o pogodzie
      ...{ announced: session.race.step, told: session.race.log.length },
      part: half?.saved.session?.part ?? -1,
      // tak jak solo: prezentację ma wyścig zaczęty z pokoju i wyścig weekendu, a rewanż rusza od razu
      hold: (stage ? stage.kind === 'race' : !again) ? { left: HOLD, placed: new Set() } : null,
    };
    this.rest = 0;
    for (const x of this.members) {
      x.racing = true;
      x.lastCommand = 0;
      x.covered = false;
      x.answers.clear();
      if (stage) x.tyres = null;
    }
    const what = stage ? stage.name : `${this.setup.laps} okr.`;
    this.log(`Wyścig ${info.race}: ${what}, ${Object.values(names).join(', ')}`);
    if (half) for (const x of this.members) this.sendState(x);
    else this.toRacers({ t: 'race', ...info, hold: this.running.hold !== null });
    this.announce();
  }

  /** Sesja weekendu, która teraz rusza, albo null w szybkim wyścigu. Po skończonym weekendzie zaczyna się nowy. */
  private openStage(names: Readonly<Record<string, string>>): SessionPlan | null {
    if (this.setup.format === 'race') return null;
    if (!this.going) {
      const weekend = newWeekend(newSeed().toString(36), this.setup, newSeed(), this.skySeed, names);
      this.saved = { weekend, live: null };
      this.skySeed = newSeed();
      this.notice = null;
    }
    const { weekend } = this.saved!;
    this.saved = { ...this.saved!, weekend: { ...weekend, humans: { ...weekend.humans, ...names } } };
    this.keep();
    return nextSession(this.saved.weekend);
  }
  private keep(): void {
    if (this.saved) this.options.keep?.(this.saved.weekend.id, this.saved);
  }

  /** Przerwa między częściami kwalifikacji i koniec sesji: jedyne chwile, w których zmienia się zapis weekendu. */
  private follow(running: Running): void {
    const { stage } = running.info;
    const { race } = running.session;
    if (!stage || !this.saved) return;
    const part = race.session?.state.part ?? -1;
    if (atBreak(race) && part !== running.part) {
      running.part = part;
      this.saved = { ...this.saved, live: liveOf(race, stage) };
      this.keep();
    }
    if (race.phase !== 'finished' || running.closed) return;
    running.closed = true;
    this.saved = { weekend: withSession(this.saved.weekend, readResult(race, stage)), live: null };
    this.keep();
    this.announce();
  }
  /** Kto stracił połączenie w kwalifikacjach, nie stoi w garażu do końca: jego próby prowadzi inżynier. */
  private cover(running: Running, now: number): void {
    const { race } = running.session;
    if (!race.session || race.phase !== 'racing') return;
    for (const x of this.members) {
      if (x.link) x.covered = false;
      if (x.link || !x.racing || x.covered || now - x.goneAt < COVER) continue;
      x.covered = true;
      const runner = race.session.state.runners[race.cars.findIndex((c) => c.driverId === x.driverId)]!;
      if (runner.auto || runner.quit) continue;
      const done = running.session.order(x.token, x.driverId, { type: 'run', run: 'auto', on: true });
      if (done.ok) this.toRacers({ t: 'cmd', race: running.info.race, command: done.command });
    }
  }

  /** Wywoływane często; samo liczy, ile kroków minęło. now w ms, z zegara, który się nie cofa. */
  update(now: number): void {
    const passed = Math.min(LONGEST_STALL, Math.max(0, now - this.last));
    this.last = now;
    if (this.dropGone(now)) this.announce();
    if (now - this.reported > PING_REPORT) this.announce(now);
    const { running } = this;
    if (!running) return;
    const { race } = running.session;
    if (race.over) return;
    if (running.hold) {
      running.hold.left -= passed;
      if (running.hold.left > 0 && this.late(running.hold.placed)) return;
      running.hold = null;
      return;
    }
    this.cover(running, now);
    this.rest += passed / 1000;
    const steps = Math.floor(this.rest / DT + 1e-9);
    this.rest = Math.max(0, this.rest - steps * DT);
    for (let i = 0; i < steps && !race.over; i++) {
      race.advance();
      this.tellSky(running);
      if (race.step % CHECK_EVERY === 0) running.hashes.set(race.step, stateHash(race, false));
      this.follow(running);
    }
    if (race.step - running.announced >= TICK_EVERY || race.over) {
      running.announced = race.step;
      this.toRacers({ t: 'tick', race: running.info.race, step: race.step });
    }
    if (race.phase === 'finished' && !running.saved) {
      this.finishRecording('');
      const table = race
        .order()
        .map(
          (c, i) =>
            `${i + 1}. #${driver(c.driverId).number} ${this.who(c.driverId)}${c.penalty ? ` (kary: ${c.penalty} s)` : ''}`,
        );
      this.log(`Wyścig ${running.info.race}, meta: ${table.join(', ')}`);
    }
  }

  /** Czy ktoś z połączonych graczy jeszcze ogląda prezentację albo wczytuje tor. */
  private late(placed: ReadonlySet<string>): boolean {
    return this.members.some((x) => x.racing && x.link && !placed.has(x.token));
  }

  /** Decyzje o pogodzie, które wyścig wydał w tym kroku. Idą przed potwierdzeniem kroku, więc każdy zastosuje je w porę. */
  private tellSky(running: Running): void {
    const { log } = running.session.race;
    for (; running.told < log.length; running.told++) {
      const command = log[running.told]!;
      if (command.type === 'sky') this.toRacers({ t: 'cmd', race: running.info.race, command });
    }
  }

  /** Bieżący wyścig, do podglądu w testach i diagnostyce. */
  get race(): Race | null {
    return this.running?.session.race ?? null;
  }
  get agreement(): { checks: number; differences: number } {
    const { checks = 0, differences = 0 } = this.running ?? {};
    return { checks, differences };
  }
  get state(): RoomState {
    return {
      phase: this.running ? 'race' : 'lobby',
      players: this.members.map((x) => ({
        name: this.nameOf(x),
        driverId: x.driverId,
        host: x.host,
        ready: x.host || x.ready,
        online: x.link !== null,
        ping: x.ping,
      })),
      races: this.races,
      ...this.setup,
      forecast: this.forecast,
      waiting: this.waiting(),
      weekend: this.weekend,
      notice: this.notice,
    };
  }

  /** Warunki i prognoza najbliższego wyścigu, gdy pogoda ma się zmieniać. */
  private get forecast(): SkyStart | null {
    const { track, laps, weather, sky, format, practice } = this.setup;
    if (weather !== 'dynamic') return null;
    if (this.going) return this.weekend!.forecast;
    const key = `${track} ${laps} ${sky} ${format} ${practice}`;
    if (this.outlook?.key !== key)
      this.outlook = {
        key,
        sky:
          format === 'race'
            ? skyFor(track, laps, sky, this.skySeed).sky
            : forecastOf({ setup: this.setup, skySeed: this.skySeed }, sessionsOf(this.setup)[0]!)!,
      };
    return this.outlook.sky;
  }
  private told: { readonly saved: SavedWeekend; readonly info: WeekendInfo } | null = null;
  /** Weekend bez ziaren, które zdradzają przyszłą pogodę. */
  private get weekend(): WeekendInfo | null {
    if (!this.saved) return null;
    if (this.told?.saved !== this.saved)
      this.told = { saved: this.saved, info: infoOf(this.saved.weekend, this.saved.live) };
    return this.told.info;
  }

  private finishRecording(note: string): void {
    const { running } = this;
    if (!running || running.saved || running.session.race.step === 0) return;
    running.saved = true;
    this.store(`wyscig-${running.info.race}${note ? `-${note}` : ''}`);
  }

  private store(name: string): void {
    const { running } = this;
    if (running) this.options.save?.(name, { ...record(running.session.race), names: running.info.names });
  }

  // ---- pomocnicze ----

  /** W pokoju zwalnia miejsca osób, których długo nie ma. Gospodarz zawsze zachowuje swoje. */
  private dropGone(now: number): boolean {
    if (this.running) return false;
    const before = this.members.length;
    this.members = this.members.filter((x) => x.link || x.host || now - x.goneAt < KEEP_SEAT);
    return this.members.length !== before;
  }

  private nameOf(x: Member): string {
    return x.name || driver(x.driverId).name;
  }
  private who(driverId: string): string {
    return this.running?.info.names[driverId] ?? driver(driverId).name;
  }

  private sendState(member: Member): void {
    const { running } = this;
    if (!running) return;
    const hold = running.hold !== null;
    this.send(member, { t: 'state', ...running.info, saved: running.session.race.save(), n: member.lastCommand, hold });
    this.send(member, { t: 'tick', race: running.info.race, step: running.session.race.step });
  }

  private announce(now = this.last): void {
    this.reported = now;
    this.shareLooks();
    const text = pack({ t: 'room', room: this.state } satisfies FromServer);
    for (const x of this.members) x.link?.send(text);
  }
  /** Każdy dostaje wygląd bolidu tylko wtedy, gdy ma inny niż obecny. */
  private shareLooks(): void {
    for (const { id: driverId } of DRIVERS) {
      const look = this.members.find((x) => x.driverId === driverId)?.look ?? null;
      for (const x of this.members) {
        if (!x.link || x.seen.get(driverId) === look) continue;
        x.seen.set(driverId, look);
        this.send(x, { t: 'look', driverId, look });
      }
    }
  }
  private toRacers(m: FromServer): void {
    const text = pack(m);
    for (const x of this.members) if (x.racing) x.link?.send(text);
  }
  private send(member: Member, m: FromServer): void {
    if (member.link) this.tell(member.link, m);
  }
  private tell(link: Link, m: FromServer): void {
    link.send(pack(m));
  }
  private log(text: string): void {
    this.options.log?.(text);
  }
}
