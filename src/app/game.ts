/**
 * Spina symulację, widok i sterowanie. React tylko pokazuje migawki stanu i wywołuje metody tej klasy.
 * Na całe życie strony istnieje jedna pętla rysowania i jeden zestaw nasłuchów klawiatury.
 */
import type { Rect, Shot } from '../render/camera.ts';
import { cleanText, readLook, type Look, type Place } from '../look/look.ts';
import { TEAM_LOOKS, TEAMS } from '../render/teams.ts';
import { RaceView, type CarPose, type SafetyCarPose } from '../render/view.ts';
import { changed, PRESETS, type Graphics, type Preset, type Quality } from '../render/graphics.ts';
import type { SafetyCarAssets } from '../render/safety-car/safety-car.ts';
import type { CarAssets } from '../render/scene/car.ts';
import type { NetClient, NetStatus } from '../net/client.ts';
import type { RemoteSession, OrderKey } from '../net/session.ts';
import type { RoomState } from '../net/protocol.ts';
import { FixedLoop } from '../sim/loop.ts';
import { DT, type Tempo } from '../sim/params.ts';
import type { Retired } from '../sim/burst.ts';
import { LIGHTS_OUT_STEP, type Race } from '../sim/race.ts';
import { record } from '../sim/replay.ts';
import { RaceSession, type CommandResult } from '../sim/session.ts';
import {
  lapsOn,
  DEFAULT_SETUP,
  driver,
  DRIVERS,
  PLAYER_ID,
  setupConfig,
  withTyres,
  type RaceSetup,
} from '../sim/setup.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';
import { slipYaw } from '../sim/locks.ts';
import type { Choice } from '../sim/battle/driver.ts';
import { NOTEBOOK, type Decision as Thought } from '../sim/battle/skills.ts';
import { newSeed } from '../seed.ts';
import { INTACT, wingBroken, type Damage } from '../sim/damage.ts';
import { damageView, type DamageView } from './damage-view.ts';
import { energyView, type EnergyView } from './energy-view.ts';
import type { DrsView } from '../sim/drs.ts';
import type { Outcome, PassKind } from '../rules/stewards.ts';
import type { Gap } from '../sim/timing.ts';
import { cleanName } from '../net/protocol.ts';
import { trackInfo, type LaneId, type Track, type TrackInfo } from '../sim/track.ts';
import {
  drsIn,
  startTyres,
  type CarState,
  type DrsMode,
  type EventKind,
  type Mode,
  type Order,
  type RaceEvent,
} from '../sim/types.ts';
import { BlackBox, caughtErrors, hardware, picture, reportName, reportZip, type Caught } from './bug-report.ts';
import { CHECK_SEED, checkup, type CheckScene, type CheckState } from './checkup.ts';
import { controlView, type ControlView } from './control-view.ts';
import { mapView, SectorLog, type MapView } from './map-view.ts';
import { pitLive, pitView, type PitView } from './pit-view.ts';
import { tracksideFacts } from './trackside.ts';
import { skipToTrial, trial, type TrialId } from '../sim/pit/trials.ts';
import type { Compound, PitRecord, Tyres } from '../sim/pit/state.ts';
import { cardFor, FOR_ALL, messageFor, nextMessage, type Message, type StewardCard } from './messages.ts';
import { Radio, type Caption, type RadioFacts } from '../audio/radio.ts';
import { GameSound, type SoundSettings } from '../audio/sound.ts';
import { peopleFrom, type Looks, type People } from './people.ts';
import { radioFacts } from './radio-facts.ts';
import { strategyTip, type Tip } from './tip.ts';
import { tyreView, type TyreView } from './tyres.ts';
import { addLivery, readLiveries, readNick, removeLivery, saveLiveries, saveNick, type Livery } from './garage.ts';
import { addRecord, readHistory, recordOf, saveHistory, type RaceRecord, type RecordContext } from './history.ts';
import { canConnect, clientOf, lastRoom, linkOf, setActive, setLastRoom, type Invitation } from './invitation.ts';
import { actionOf, readKeys, saveKeys, type Action, type Keys } from './keys.ts';
import { readPrefs, savePrefs, type Prefs } from './prefs.ts';
import { readProfile, writeProfile } from './profile-file.ts';
import { allowed, routeOf, type Route } from './route.ts';
import {
  closeSeason,
  newSeason,
  nextRound,
  readCareer,
  saveCareer,
  withResult,
  type Career,
  type SeasonPlan,
} from './season.ts';
import { graphicsNow, hasOwn, readBefore, readChoice, saveBefore, saveChoice, type GraphicsChoice } from './quality.ts';
import { newId, save } from './storage.ts';

/** Skąd bierze się wyścig: z lokalnej sesji albo z serwera. */
interface Session {
  readonly race: Race;
  order(clientId: string, driverId: string, order: Order): CommandResult;
}
/** Pętla kroków: lokalna liczy czas sama, sieciowa czeka na serwer. */
interface Loop {
  readonly rate: number;
  readonly alpha: number;
  advance(seconds: number): number;
}

/** Gracz lokalny. W grze przez sieć o tym, kto prowadzi auto, decyduje serwer. */
const LOCAL_CLIENT = 'lokalny';

export type Screen = 'start' | 'race';
/** Okno otwarte w trakcie wyścigu. W grze solo zatrzymuje czas, a w sieci tylko zasłania obraz. */
export type Panel = 'pauza' | 'ustawienia';

/** Zmiany z garażu, których gracz jeszcze nie zapisał. */
export interface Draft {
  readonly nick: string;
  readonly look: Look;
}

export interface CarRow {
  readonly id: string;
  readonly position: number;
  readonly lap: number;
  readonly speed: number;
  readonly tempo: Tempo;
  readonly held: boolean;
  readonly distance: number;
  readonly lapTimes: readonly number[];
  readonly lapStart: number;
  readonly finishTime: number | null;
  readonly toLeader: Gap;
  readonly toPrevious: Gap;
  readonly mode: Mode;
  /** Rywal, z którym auto właśnie walczy albo za którym jedzie. */
  readonly rivalId: string | null;
  readonly lane: LaneId;
  readonly lateral: number;
  /** Ile razy kierowca wyprzedził. */
  readonly passes: number;
  /** Otwarte skrzydło DRS. */
  readonly drs: boolean;
  /** Suma kar czasowych (s). Czas na mecie i strata już ją zawierają. */
  readonly penalty: number;
  readonly contacts: number;
  /** Wyjazdy poza limity toru. */
  readonly limits: number;
  readonly trouble: 'wide' | 'spin' | null;
  /** Pęknięta opona i auto rozbite, wycofane z wyścigu. */
  readonly burst: boolean;
  readonly out: Retired | null;
  readonly tyres: Tyres;
  /** W alei serwisowej: jedzie nią albo stoi na stanowisku. */
  readonly inPit: 'lane' | 'stop' | null;
  readonly pits: readonly PitRecord[];
  /** Suma kar odbytych na stanowisku (s). */
  readonly served: number;
}

/** Pozycja, którą gracz ma oddać. */
export interface GiveBack {
  readonly rivalId: string;
  readonly why: 'cut' | 'yellow';
  readonly left: number;
  readonly keep: boolean;
  /** Ile jeszcze innych pozycji czeka na oddanie. */
  readonly others: number;
}

/** Decyzja sędziów do tabeli wyników. */
export interface Decision {
  readonly id: number;
  readonly outcome: Outcome;
  /** Kara do odbycia w alei zamiast zwykłych sekund. */
  readonly pass: PassKind | null;
  readonly driverId: string;
  readonly otherId: string | null;
  readonly lap: number;
  readonly corner: string;
  readonly seconds: number;
  readonly reason: string;
  readonly rule: string;
}

/** Stan przycisku obrony. */
export interface Defence {
  /** Ile sekund obrona jeszcze potrwa albo null, gdy nie jest wykonywana. */
  readonly left: number | null;
  /** Prośba przyjęta, a kierowca czeka na miejsce. */
  readonly waiting: boolean;
  /** Dlaczego teraz nie można jej włączyć albo null, gdy można. */
  readonly blocked: string | null;
}

/** Stan gry przez sieć. */
export interface NetState {
  readonly status: NetStatus;
  readonly problem: string | null;
  readonly room: RoomState | null;
  /** Bolid, który mam w pokoju. W wyścigu liczy się Snapshot.me. */
  readonly driverId: string | null;
  readonly host: boolean;
  readonly ping: number | null;
  /** Numer wyścigu w tym pokoju. */
  readonly race: number | null;
  /** Polecenie w drodze do serwera. */
  readonly pending: OrderKey | null;
  /** Kierowcy, których gracze stracili połączenie. */
  readonly offline: readonly string[];
  /** O ile sekund obraz jest za serwerem. */
  readonly behind: number;
  readonly restores: number;
  /** Start albo rewanż jest w drodze do serwera. */
  readonly starting: boolean;
  /** Link dla znajomych, bez klucza gospodarza. */
  readonly link: string | null;
  readonly code: string | null;
  /** Czy serwer choć raz odpowiedział. */
  readonly answered: boolean;
}

export interface Snapshot {
  readonly screen: Screen;
  /** Otwarty ekran menu. W trakcie wyścigu nie ma znaczenia. */
  readonly route: Route;
  readonly panel: Panel | null;
  /** Wyścig stoi: tylko w grze solo. */
  readonly paused: boolean;
  readonly prefs: Prefs;
  readonly keys: Keys;
  /** Nazwa gracza z profilu albo null, gdy jeszcze jej nie wybrał. */
  readonly nick: string | null;
  readonly draft: Draft | null;
  /** Czy w garażu są niezapisane zmiany. */
  readonly unsaved: boolean;
  readonly liveries: readonly Livery[];
  readonly history: readonly RaceRecord[];
  readonly career: Career;
  /** Zasady najbliższego wyścigu: rundy sezonu albo szybkiego wyścigu. */
  readonly plan: RaceSetup;
  /** Runda sezonu, do której gracz się szykuje albo którą jedzie. */
  readonly round: number | null;
  /** Opony, na których chcę ruszyć. */
  readonly startTyre: Compound;
  /** Bieżący wynik do tabeli albo wyścig wybrany z historii. */
  readonly record: RaceRecord | null;
  readonly lastRoom: Invitation | null;
  /** Przeglądarka nie zapisała ostatniej zmiany: brak miejsca albo blokada. */
  readonly forgetful: boolean;
  /** Reszta stawki dojeżdża do mety wyścigu, z którego gracz już wyszedł. */
  readonly settling: boolean;
  /** Kierowca, którego prowadzę. */
  readonly me: string;
  readonly people: People;
  /** Mój własny wygląd bolidu albo null, gdy jadę w barwach drużyny. */
  readonly look: Look | null;
  /** Otwarte wybieranie wyglądu. */
  readonly showroom: boolean;
  /** Gra przez sieć albo null, gdy gram sam. */
  readonly net: NetState | null;
  readonly laps: number;
  readonly track: TrackInfo;
  /** Nazwa toru, który właśnie powstaje na ekranie, albo null, gdy obraz jest gotowy. */
  readonly building: string | null;
  /** Budowanie toru się nie udało. */
  readonly broken: boolean;
  /** Zasady wybrane przed wyścigiem. W sieci obowiązują zasady pokoju. */
  readonly setup: RaceSetup;
  /** Pora dnia i pogoda bieżącego wyścigu. */
  readonly mood: Pick<RaceSetup, 'timeOfDay' | 'weather'>;
  readonly drs: DrsView;
  readonly energy: EnergyView;
  /** null, gdy auto jest całe albo ma same rysy. */
  readonly damage: DamageView | null;
  readonly drsMode: DrsMode;
  /** Moje opony wraz z prognozą. */
  readonly tyres: TyreView;
  /** Czy dyrekcja dopuszcza DRS w tym wyścigu. */
  readonly drsEnabled: boolean;
  /** Odcinki toru z żółtą flagą (od, do) w metrach od linii startu. */
  readonly yellow: ReadonlyArray<readonly [number, number]>;
  /** Czy flaga dotyczy odcinka, w którym jest gracz, albo następnego. */
  readonly yellowHere: boolean;
  /** Dane minimapy: strefy DRS, aleja, miejsce powrotu z boksu i czasy sektorów. */
  readonly map: MapView;
  /** Neutralizacja: VSC, Safety Car albo świeża zielona flaga po nich. */
  readonly control: ControlView | null;
  readonly giveBack: GiveBack | null;
  readonly card: StewardCard | null;
  readonly decisions: readonly Decision[];
  readonly defence: Defence;
  /** Boksy albo null, gdy tor nie ma alei. */
  readonly pit: PitView | null;
  /** Włączone filmowe ujęcia postoju. */
  readonly pitFilm: boolean;
  /** Trwająca próba postoju. */
  readonly trial: TrialId | null;
  /** Ostatni komunikat o walce gracza albo null, gdy już zniknął. */
  readonly message: Message | null;
  /** Napis tego, co właśnie słychać przez radio. */
  readonly radio: Caption | null;
  readonly time: number;
  readonly lights: number;
  /** Sekundy od zgaśnięcia świateł, do krótkiego napisu „Start”. */
  readonly sinceStart: number;
  readonly phase: 'countdown' | 'racing' | 'finished';
  readonly rows: readonly CarRow[];
  readonly follow: string;
  readonly shot: Shot;
  readonly hud: boolean;
  readonly results: boolean;
  /** Pozycje startowe kierowców, licząc od 1. */
  readonly grid: Readonly<Record<string, number>>;
  /** Opony, na których auta ruszyły. */
  readonly startTyres: Readonly<Record<string, Compound>>;
  readonly diagnostics: boolean;
  /** Otwarte okno zgłoszenia błędu. W grze solo zatrzymuje czas. */
  readonly reporting: boolean;
  /** Ostatni wybór toru do walki i odrzucony drugi wariant, do okna diagnostyki. */
  readonly choice: Choice | null;
  /** Ostatnie porównanie torów w głowie mojego kierowcy, do okna diagnostyki. */
  readonly thought: Thought | null;
  /** waiting: przeglądarka czeka z dźwiękiem na pierwsze kliknięcie. */
  readonly sound: SoundSettings & { readonly waiting: boolean };
  readonly quality: Quality;
  /** Ustawienia grafiki, które teraz obowiązują. */
  readonly graphics: Graphics;
  /** Test komputera: trwający albo z gotową propozycją. */
  readonly check: CheckState | null;
  readonly testable: boolean;
  /** Czy jest do czego wrócić po przyjęciu propozycji. */
  readonly restorable: boolean;
  readonly rate: number;
  readonly step: number;
  readonly fps: number;
  readonly frameMs: number;
  readonly worstFrameMs: number;
}

/** Ile sekund widać komunikat o walce. */
const MESSAGE_TIME = 3.5;
/** Ile sekund widać decyzję sędziów. */
const CARD_TIME = 8;
/** Ile sekund po mecie gracza kamera przechodzi na auta, które jeszcze walczą. */
const AFTER_FINISH = 0.6;
/** Po wypadku kamera zostaje dłużej: najpierw gracz ma zobaczyć, co się stało z jego autem (s). */
const AFTER_CRASH = 6;

const DRS_KEY = 'pitwall-drs';
const readDrsMode = (): DrsMode => {
  try {
    return localStorage.getItem(DRS_KEY) === 'manual' ? 'manual' : 'auto';
  } catch {
    return 'auto';
  }
};
const BATTLE_NEWS: ReadonlySet<EventKind> = new Set<EventKind>([
  'attack',
  'beside',
  'yield',
  'pass',
  'defend',
  'hold',
  'waiting',
  'switch',
  'plan',
  'probe',
  'dive',
  'cutback',
  'chance',
  'feint',
  'spray',
]);
const FILM_KEY = 'pitwall-film-z-boksu';
const readFilm = (): boolean => {
  try {
    return localStorage.getItem(FILM_KEY) !== 'nie';
  } catch {
    return true;
  }
};
/** Tyle sekund czeka na potwierdzenie wezwanie, które zdąży dopiero na następne okrążenie. */
const ASK_TIME = 5;
/**
 * Gracz może wyjść po wypadku na początku długiego wyścigu, a reszcie zostaje ponad godzina jazdy. Najpierw gra liczy
 * ją od razu, a gdy to nie wystarczy, dalej po kawałku w tle, żeby menu nie stanęło (ms).
 */
const SETTLE_NOW = 500;
const SETTLE_PIECE = 12;
/** Podczas następnego wyścigu ważniejsza jest płynność. */
const SETTLE_RACING = 3;
/** Adres strony w trakcie wyścigu: przycisk Wstecz otwiera wtedy pauzę, zamiast zgubić wyścig. */
const RACE_HASH = '#wyscig';
const TYPING = 'input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select';
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const teamText = (team: string): string => cleanText(team.toLocaleUpperCase('pl')).trimEnd();
function renamed(sponsors: Look['sponsors'], before = '', now = ''): Look['sponsors'] {
  if (before === now || !before) return sponsors;
  const text = teamText(now);
  return Object.fromEntries(
    Object.entries(sponsors).flatMap(([place, s]) =>
      !('text' in s) || s.text !== teamText(before) ? [[place, s]] : text ? [[place, { text }]] : [],
    ),
  );
}
const LOOK_KEY = 'pitwall-wyglad';
const readOwnLook = (): Look | null => {
  try {
    return readLook(JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null'));
  } catch {
    return null;
  }
};
/** Rozgrzewka i pomiar jednej sceny w teście komputera (ms). */
const CHECK_WARM = 900;
const CHECK_TIME = 1800;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Po tylu ms bez zmian wygląd idzie do pozostałych graczy, żeby suwak koloru nie zasypał sieci. */
const LOOK_DELAY = 500;
/** Najkrótsza droga między dwoma kątami: po pełnym obrocie auto nie może zakręcić się na ekranie jeszcze raz. */
const turn = (from: number, to: number): number => {
  const d = (to - from) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
};

/** Tyle ostatnich decyzji trafia do skopiowanej diagnostyki. */
const THOUGHTS_KEPT = 200;
/** To, od czego zależy wygląd toru za menu. */
type Conditions = Pick<RaceSetup, 'track' | 'timeOfDay' | 'weather'>;
const placeOf = ({ track, timeOfDay, weather }: Conditions): { -readonly [K in keyof Conditions]: Conditions[K] } => ({
  track,
  timeOfDay,
  weather,
});
const samePlace = (a: Conditions, b: Conditions): boolean =>
  a.track === b.track && a.timeOfDay === b.timeOfDay && a.weather === b.weather;

export class Game {
  session!: Session;
  private me = PLAYER_ID;
  private names: Readonly<Record<string, string>> = {};
  private look = readOwnLook();
  private lookTimer: ReturnType<typeof setTimeout> | undefined;
  private route: Route = 'menu';
  private panel: Panel | null = null;
  private prefs = readPrefs();
  private keys = readKeys();
  private nick = readNick();
  private draft: Draft | null = null;
  private liveries = readLiveries();
  private history = readHistory();
  private career = readCareer();
  private round: number | null = null;
  private startTyre: Compound = 'M';
  /** Identyfikator bieżącego wyścigu solo i jego zapis, gdy trafił już do historii. */
  private raceId = '';
  private recorded: RaceRecord | null = null;
  private viewed: RaceRecord | null = null;
  /** Wyścigi, z których gracz już wyszedł, a reszta stawki jeszcze dojeżdża. */
  private readonly settling = new Set<string>();
  private forgetful = false;
  private room: Invitation | null = null;
  private roomBefore = lastRoom();
  private shot: Shot = 'own';
  private people = peopleFrom({}, this.looks());
  private net: NetClient | null = null;
  private raceNumber = 0;
  private view: RaceView | null = null;
  /** Zanim wczyta się obraz, wyścig czeka na niego tak samo jak na zbudowanie toru. */
  private seen = false;
  private building: string | null = null;
  private broken = false;
  private buildOrder = 0;
  readonly sound = new GameSound();
  readonly radio = new Radio(this.sound);
  /** Co było słychać ostatnio, żeby każdy sygnał zabrzmiał raz. */
  private heard = {
    lights: 0,
    lap: 0,
    finished: false,
    message: null as Message | null,
    card: null as StewardCard | null,
    status: '',
    players: 0,
  };
  private loop!: Loop;
  private tipShown: { race: Race; key: string; tip: Tip | null } | null = null;
  private tyresShown: { race: Race; key: string; view: TyreView } | null = null;
  private previous: Array<{ distance: number; lateral: number; yaw: number; u: number | null; w: number }> = [];
  private previousSafety: { distance: number; lateral: number; u: number | null; w: number } | null = null;
  private screen: Screen = 'start';
  private setup = DEFAULT_SETUP;
  private readonly sectorLog = new SectorLog();
  private trial: TrialId | null = null;
  private pitFilm = readFilm();
  private ask: { lap: number; compound: Compound; until: number } | null = null;
  private drsMode = readDrsMode();
  private message: Message | null = null;
  private card: StewardCard | null = null;
  /** Ile zdarzeń wyścigu zostało już przejrzanych i ile razy kto wyprzedził. */
  private eventsRead = 0;
  private passes = new Map<string, number>();
  private follow = PLAYER_ID;
  private hud = true;
  private results = false;
  private watching = false;
  private diagnostics = false;
  private readonly blackBox = new BlackBox();
  private caught: Caught | null = null;
  private canvas: HTMLCanvasElement | null = null;
  /** Dziennik decyzji mojego kierowcy, prowadzony tylko przy otwartej diagnostyce. O planach rywali nic tu nie trafia. */
  private readonly thoughts: Thought[] = [];
  private choice = readChoice();
  /** Czy gracz ma już własny profil. */
  private hasOwn = this.choice.quality === 'own' || hasOwn();
  private before = readBefore();
  private testing = false;
  private checked: CheckState | null = null;
  private rate = 1;
  private snapCamera = true;
  private frameId = 0;
  private last = 0;
  private fps = 0;
  private frameMs = 0;
  private worst = 0;
  private frames: number[] = [];
  private published = -Infinity;
  private listeners = new Set<() => void>();
  private snapshot!: Snapshot;
  private readonly abort = new AbortController();

  constructor() {
    this.radio.mode = this.sound.settings.talk;
    this.newSession();
    this.enter(this.firstRoute());
  }

  // ---- połączenie z React ----
  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  readonly getSnapshot = (): Snapshot => this.snapshot;

  /** Menu słucha adresu od pierwszej chwili, także zanim wczyta się obraz 3D. Zwraca funkcję, która kończy słuchanie. */
  followAddress(): () => void {
    window.addEventListener('hashchange', this.onHash);
    return () => window.removeEventListener('hashchange', this.onHash);
  }
  /** Podłącza płótno i uruchamia jedyną pętlę rysowania. Rzuca GraphicsUnavailable, gdy brak WebGL. */
  attach(canvas: HTMLCanvasElement, tags: HTMLElement, assets: CarAssets, safetyCar: SafetyCarAssets): void {
    const view = new RaceView(canvas, tags, DRIVERS, this.me, graphicsNow(this.choice), assets, safetyCar);
    this.view = view;
    this.canvas = canvas;
    this.seen = true;
    view.setEffects(this.prefs);
    // menu nie potrzebuje toru, więc powstaje on dopiero dla wyścigu albo pokoju
    this.showTrack();
    this.view.setPeople(this.me, this.people);
    // gracz mógł wejść do garażu, zanim wczytał się bolid
    this.view.showroom.show(this.screen === 'start' && this.route === 'garaz');
    this.showDrs();
    const { signal } = this.abort;
    this.sound.listen(signal);
    this.sound.onChange = () => this.publish();
    window.addEventListener('keydown', this.onKey, { signal });
    // kółko działa też nad panelami, żeby nie trzeba było celować w wolne miejsce
    window.addEventListener('wheel', this.onWheel, { signal, passive: false });
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('webglcontextrestored', () => this.view?.restore(), { signal });
    this.enablePinch(canvas, signal);
    this.last = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
    // ustawienia mogą już być otwarte i czekać na obraz, żeby pokazać test komputera
    this.publish();
  }

  detach(): void {
    cancelAnimationFrame(this.frameId);
    this.abort.abort();
    this.view?.dispose();
    this.view = null;
  }

  // ---- tor ----
  get track(): Track {
    return this.session.race.track;
  }
  /** Zasady szybkiego wyścigu. W pokoju zmienia je gospodarz na serwerze. */
  prepare(change: Partial<RaceSetup>): void {
    if (this.net || this.screen !== 'start') return;
    const next = { ...this.setup, ...change };
    this.setup = { ...next, laps: lapsOn(next.track, next.laps) };
    this.publish();
  }
  /** Zasady najbliższego wyścigu solo: runda sezonu ma stałe, a szybki wyścig te, które wybrał gracz. */
  private get plan(): RaceSetup {
    const { season } = this.career;
    const round = this.round === null ? undefined : season?.rounds[this.round];
    if (!season || !round) return this.setup;
    const { track, timeOfDay, weather } = round;
    return { ...DEFAULT_SETUP, track, timeOfDay, weather, laps: lapsOn(track, season.laps) };
  }
  chooseTyre(compound: Compound): void {
    this.startTyre = compound;
    this.net?.setTyres(compound);
    this.publish();
  }
  /** Światło i pogoda tego wyścigu. */
  private get mood(): { night: boolean; rain: boolean } {
    const { timeOfDay, weather } = this.session.race.config;
    return { night: timeOfDay === 'night', rain: weather === 'rain' };
  }
  /** Stawia na ekranie tor bieżącego wyścigu. Budowanie zajmuje chwilę, więc najpierw pojawia się napis. */
  private showTrack(): void {
    const { view, track, mood } = this;
    // nowy tor przerywa test komputera, a gracz dostaje swoje ustawienia, zanim zacznie się budowanie
    if (this.testing) {
      this.endTest();
      this.checked = null;
    }
    const order = ++this.buildOrder;
    const needed = this.screen === 'race' || this.net !== null;
    const ready = view ? view.shows(track, mood) : this.seen;
    this.building = needed && !ready ? track.name : null;
    if (!view || !this.building) return;
    const current = (): boolean => order === this.buildOrder && this.view === view;
    setTimeout(() => {
      if (!current()) return;
      view
        .setTrack(track, mood, current)
        .then((done) => {
          if (!done) return;
          this.showDrs();
          view.cameraRig?.setShot(this.shot);
          this.snapCamera = true;
          // pierwszy obraz przygotowuje kartę graficzną, więc rysuje się jeszcze pod napisem, a zegar rusza po nim
          this.draw(0);
          this.building = null;
          this.last = performance.now();
          this.frames = [];
        })
        .catch((e: unknown) => {
          console.error(e);
          this.broken = true;
        })
        .finally(() => this.publish());
    }, 60);
  }

  resize(w: number, h: number, free: Rect): void {
    if (!this.view) return;
    this.view.free = free;
    this.view.resize(w, h);
  }
  setFree(free: Rect): void {
    if (this.view) this.view.free = free;
  }

  // ---- gra przez sieć ----
  /**
   * Dołącza do pokoju. Gra zostaje na swojej stronie, więc profil i historia są te same. Tylko strona innego gospodarza
   * nie może połączyć się sama i wtedy trzeba przejść pod jego adres.
   */
  connect(to: Invitation, fresh = false): void {
    if (!canConnect(to)) return location.assign(linkOf(to));
    this.leave();
    this.room = to;
    this.roomBefore = to;
    setActive(to);
    this.join(clientOf(to));
    this.go(fresh ? 'link' : 'lobby', true);
  }
  /** Wychodzi z pokoju. Miejsce zwalnia się na serwerze po minucie, więc do tego czasu można wrócić. */
  leave(): void {
    const { net } = this;
    if (!net) return;
    net.onRace = net.onLobby = net.onLook = net.onChange = () => undefined;
    net.stop();
    this.net = this.room = null;
    setActive(null);
    // po wyjściu odświeżenie strony nie może wrócić do pokoju
    if (location.search) history.replaceState(null, '', location.pathname);
    this.backToMenu('menu');
  }
  /** Oddaje wyścig serwerowi. Od tej chwili start, restart i czas zależą od gospodarza pokoju. */
  join(net: NetClient): void {
    this.net = net;
    this.round = null;
    if (this.nick) net.setName(this.nick);
    if (this.startTyre !== 'M') net.setTyres(this.startTyre);
    net.onRace = (session, fresh) => this.enterRace(session, fresh);
    net.onLobby = () => this.backToMenu('lobby');
    net.setLook(this.look);
    net.onLook = () => this.setPlayer(this.me, this.names);
    let met = false;
    net.onChange = () => {
      // odświeżenie strony ma wracać do pokoju, a nie do odmowy
      if (net.status === 'refused') setActive(null);
      if (net.room && !met && this.room) setLastRoom(this.room);
      met ||= !!net.room;
      if (this.screen === 'start') this.showRoom(net);
      this.publish();
    };
    this.publish();
  }
  /** Tor w tle pokoju: moje auto w środku kadru i podpisy z nazwami obecnych osób. */
  private showRoom({ driverId, room }: NetClient): void {
    if (!driverId || !room) return;
    if (!samePlace(room, this.setup)) {
      this.setup = { ...this.setup, ...placeOf(room) };
      this.newSession();
    }
    this.setPlayer(driverId, Object.fromEntries(room.players.map((p) => [p.driverId, p.name])));
    this.follow = driverId;
  }
  get client(): NetClient | null {
    return this.net;
  }

  private enterRace(session: RemoteSession, fresh: boolean): void {
    const same = !fresh && this.screen === 'race' && this.raceNumber === session.info.race;
    session.loop.beforeStep = () => this.remember();
    this.session = session;
    this.loop = session.loop;
    this.rate = 1;
    this.raceNumber = session.info.race;
    this.showTrack();
    this.setPlayer(session.me, session.info.names);
    this.openRace();
    if (!same) this.recorded = null;
    if (!same) this.resetRaceView();
    // stan z serwera ma własny rejestr zdarzeń, więc liczniki trzeba policzyć od nowa
    this.eventsRead = 0;
    this.passes.clear();
    this.message = this.card = null;
    this.remember();
    if (fresh) this.sendDrsMode();
  }
  private setPlayer(me: string, names: Readonly<Record<string, string>>): void {
    this.me = me;
    this.names = names;
    this.people = peopleFrom(names, this.looks());
    this.view?.setPeople(me, this.people);
  }

  // ---- ekrany menu ----
  /** Przechodzi na inny ekran menu. Nazwa trafia do adresu strony, więc działa przycisk Wstecz. */
  go(route: Route, replace = false): void {
    if (this.screen === 'race') return;
    const to = allowed(route, this.net !== null);
    this.enter(to);
    if (typeof location === 'undefined' || location.hash === `#${to}`) return;
    if (replace) history.replaceState(null, '', `#${to}`);
    else location.hash = to;
  }
  private enter(to: Route): void {
    const before = this.route;
    this.route = to;
    if (to === 'menu' || to === 'gp' || to === 'sezon') this.round = null;
    if (to === 'garaz' && !this.draft) this.draft = this.freshDraft();
    this.view?.showroom.show(to === 'garaz');
    // wygląd próbowany w garażu widać tylko w garażu
    if (before === 'garaz' || to === 'garaz') this.setPlayer(this.me, this.names);
    this.publish();
  }
  /** Ekran z adresu strony po jej otwarciu. Bez niego gra zaczyna się od menu. */
  private firstRoute(): Route {
    const found = typeof location === 'undefined' ? null : routeOf(location.hash);
    // opony wybiera się tuż przed wyścigiem, a po odświeżeniu nie wiadomo już przed którym
    return allowed(found === 'start' ? 'menu' : (found ?? 'menu'), this.net !== null);
  }
  private readonly onHash = (): void => {
    if (this.screen !== 'race') return this.enter(allowed(routeOf(location.hash) ?? 'menu', this.net !== null));
    if (location.hash === RACE_HASH) return;
    if (this.results && !this.net) return this.toStartScreen();
    history.pushState(null, '', RACE_HASH);
    if (!this.results) this.open('pauza');
  };
  private openRace(): void {
    this.screen = 'race';
    this.panel = null;
    this.view?.showroom.show(false);
    if (typeof location !== 'undefined' && location.hash !== RACE_HASH) location.hash = RACE_HASH;
  }
  private backToMenu(route: Route): void {
    this.screen = 'start';
    this.panel = null;
    this.trial = null;
    this.radio.reset();
    this.newSession();
    this.go(route, true);
  }
  /** Pauza albo ustawienia w trakcie wyścigu; null zamyka okno. */
  open(panel: Panel | null): void {
    if (this.screen !== 'race') return;
    this.panel = panel;
    this.publish();
  }
  private get paused(): boolean {
    return (this.panel !== null || this.caught !== null) && !this.net;
  }

  setPrefs(change: Partial<Prefs>): void {
    this.prefs = { ...this.prefs, ...change };
    this.forgetful = !savePrefs(this.prefs);
    this.view?.setEffects(this.prefs);
    this.publish();
  }
  setKeys(keys: Keys): void {
    this.keys = keys;
    this.forgetful = !saveKeys(keys);
    this.publish();
  }

  // ---- profil i garaż ----
  private get ownName(): string {
    return this.nick ?? driver(PLAYER_ID).name;
  }
  private freshDraft(): Draft {
    return { nick: this.ownName, look: { ...this.factory(), ...this.look } };
  }
  /** Fabryczny wygląd mojego bolidu, razem z numerem i nazwą zespołu. */
  private factory(): Look {
    const { number, team } = driver(this.me);
    return { number, team: TEAMS[team]!.name, ...TEAM_LOOKS[this.me]! };
  }
  /** Zmiana w garażu: widać ją od razu na bolidzie, a obowiązuje dopiero po zapisaniu. */
  tryOut(change: { readonly nick?: string; readonly look?: Partial<Look> }): void {
    const draft = this.draft ?? this.freshDraft();
    const look = { ...draft.look, ...change.look };
    this.draft = {
      nick: change.nick ?? draft.nick,
      // napisy z nazwą zespołu na bolidzie idą za nową nazwą, a własni sponsorzy zostają
      look: { ...look, sponsors: renamed(look.sponsors, draft.look.team, look.team) },
    };
    this.setPlayer(this.me, this.names);
    this.publish();
  }
  /** Cały wygląd naraz: zapisane malowanie albo barwy fabryczne. */
  tryLook(look: Look | null): void {
    const { nick } = this.draft ?? this.freshDraft();
    this.draft = { nick, look: look ?? this.factory() };
    this.setPlayer(this.me, this.names);
    this.publish();
  }
  dropDraft(): void {
    this.draft = null;
    this.draft = this.route === 'garaz' ? this.freshDraft() : null;
    this.setPlayer(this.me, this.names);
    this.publish();
  }
  saveDraft(): void {
    const { draft } = this;
    if (!draft) return;
    const nick = cleanName(draft.nick) || this.ownName;
    this.draft = null;
    // samo zajrzenie do garażu nie zamienia barw drużyny we własne
    if (!same(draft.look, this.freshDraft().look)) this.setLook(same(draft.look, this.factory()) ? null : draft.look);
    if (nick !== this.ownName) this.setNick(nick);
    this.draft = this.route === 'garaz' ? this.freshDraft() : null;
    this.setPlayer(this.me, this.names);
    this.publish();
  }
  /** Nazwa gracza. W pokoju zmienia się też u innych. */
  setNick(name: string): void {
    const nick = cleanName(name);
    if (!nick) return;
    this.nick = nick;
    this.forgetful = !saveNick(nick);
    this.net?.setName(nick);
    if (!this.net) this.setPlayer(this.me, { [PLAYER_ID]: nick });
    this.publish();
  }
  /** Odkłada wygląd z garażu na półkę. false: brak miejsca. */
  keepLivery(name: string): boolean {
    const next = addLivery(this.liveries, name, (this.draft ?? this.freshDraft()).look);
    if (next) this.liveries = next;
    this.publish();
    return next !== null;
  }
  dropLivery(id: string): void {
    this.liveries = removeLivery(this.liveries, id);
    this.publish();
  }
  profileText(): string {
    const { nick, look, liveries, history, career, prefs, keys } = this;
    return writeProfile({ nick, look, liveries, history, career, prefs, keys });
  }
  /** Wczytuje profil z pliku w miejsce obecnego. false: to nie jest plik profilu. */
  loadProfile(text: string): boolean {
    const p = readProfile(text);
    if (!p) return false;
    this.draft = null;
    this.setLook(p.look);
    if (p.nick) this.setNick(p.nick);
    this.liveries = p.liveries;
    this.history = p.history;
    this.career = p.career;
    this.setPrefs(p.prefs);
    this.setKeys(p.keys);
    const saved = [saveLiveries(p.liveries), saveHistory(p.history), saveCareer(p.career)];
    this.forgetful = saved.includes(false);
    this.dropDraft();
    return true;
  }

  // ---- sezon i historia ----
  beginSeason(plan: SeasonPlan): void {
    this.setCareer({ ...this.career, season: newSeason(plan, Date.now()) });
  }
  /** Zamyka sezon: zakończony trafia do historii, a porzucony znika. */
  endSeason(): void {
    this.setCareer(closeSeason(this.career, PLAYER_ID, Date.now()));
  }
  private setCareer(career: Career): void {
    this.career = career;
    this.forgetful = !saveCareer(career);
    this.publish();
  }
  /** Przygotowuje najbliższą rundę: jeszcze tylko opony i start. */
  prepareRound(): void {
    const round = this.career.season && nextRound(this.career.season);
    if (round === null || this.net || this.settling.size) return;
    this.round = round;
    this.go('start');
  }
  /** Ten sam tor i te same zasady co w zapisanym wyścigu. */
  repeat({ track, laps, timeOfDay, weather }: RaceRecord): void {
    this.prepare({ track, laps, timeOfDay, weather });
    this.go('start');
  }
  showRecord(record: RaceRecord): void {
    this.viewed = record;
    this.go('wyniki');
  }
  private get context(): RecordContext {
    const { net, me, people, names } = this;
    return {
      id: net ? `${this.room?.room ?? 'pokoj'}-${this.raceNumber}` : this.raceId,
      at: Date.now(),
      where: net ? 'siec' : this.round === null ? 'solo' : 'sezon',
      ...{ me, people, humans: new Set(net ? Object.keys(names) : [me]) },
    };
  }
  /** Zapisuje skończony wyścig, zawsze najwyżej raz. Próby nie są wyścigami, więc nie trafiają do historii. */
  private keepResult(): void {
    const { race } = this.session;
    if (this.recorded || this.trial || race.phase !== 'finished') return;
    this.recorded = this.keep(race, this.context, this.round, this.career.season?.id);
  }
  private keep(race: Race, context: RecordContext, round: number | null, id: string | undefined): RaceRecord {
    const record = recordOf(race, context);
    this.history = addRecord(this.history, record);
    this.forgetful = !readHistory().some((r) => r.id === record.id);
    const { season } = this.career;
    if (round !== null && season && season.id === id)
      this.setCareer({ ...this.career, season: withResult(season, round, record) });
    return record;
  }
  /** Gracz wychodzi po swojej mecie albo wypadku, a inni jeszcze jadą: gra dolicza ich do końca, żeby wynik był pełny. */
  private settle(): void {
    const { race } = this.session;
    if (this.net || this.trial || this.recorded || !this.roundDone) return;
    const { context, round } = this;
    const season = this.career.season?.id;
    const ride = (ms: number): boolean => {
      const end = performance.now() + ms;
      while (race.phase !== 'finished' && performance.now() < end) race.advance();
      return race.phase === 'finished';
    };
    if (ride(SETTLE_NOW)) return void this.keep(race, context, round, season);
    this.settling.add(context.id);
    const more = (): void => {
      if (this.abort.signal.aborted) return;
      if (!ride(this.screen === 'race' ? SETTLE_RACING : SETTLE_PIECE)) return void setTimeout(more, 0);
      this.settling.delete(context.id);
      this.keep(race, context, round, season);
      this.publish();
    };
    setTimeout(more, 0);
  }

  // ---- wygląd bolidu ----
  /** Własny wygląd widać od razu, bez czekania na serwer. */
  private looks(): Looks {
    return { ...this.net?.looks, [this.me]: (this.route === 'garaz' && this.draft?.look) || this.look };
  }
  /** null wraca do barw drużyny. */
  setLook(look: Look | null): void {
    this.look = look;
    this.forgetful = !save(LOOK_KEY, look);
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => this.net?.setLook(this.look), LOOK_DELAY);
    this.setPlayer(this.me, this.names);
    this.publish();
  }
  /** Pokazuje miejsce na sponsora, które gracz właśnie wypełnia. */
  showPlace(place: Place): void {
    this.view?.showroom.lookAt(place);
  }

  /** Rysuje bolid z góry na płótnie ekranu menu. false: grafika jeszcze się wczytuje. */
  drawCar(id: string, into: HTMLCanvasElement): boolean {
    if (!this.view) return false;
    this.view.picture(id, into);
    return true;
  }

  // ---- akcje gracza ----
  start(setup: Partial<RaceSetup> = {}): void {
    if (this.net) return this.net.start();
    this.trial = null;
    this.setup = { ...this.setup, ...setup };
    this.openRace();
    this.newSession();
    this.sendDrsMode();
    this.publish();
  }
  restart(): void {
    if (this.trial && !this.net) return this.startTrial(this.trial);
    // rozegranej rundy sezonu nie można powtórzyć, bo jej wynik już się liczy
    if (this.round !== null && this.roundDone) return;
    this.start();
  }
  private get roundDone(): boolean {
    const { finishTime, out } = this.session.race.car(this.me);
    return finishTime !== null || out !== null;
  }
  /** Próba postoju: gotowe ustawienie aut kilkanaście sekund przed ostatnią chwilą na wezwanie. */
  startTrial(id: TrialId): void {
    const found = trial(id);
    if (this.net || !found) return;
    this.trial = id;
    this.round = null;
    this.setup = { ...this.setup, track: found.config.trackId, timeOfDay: 'day', weather: 'dry' };
    this.openRace();
    this.newSession();
    skipToTrial(this.session.race, found.from);
    this.remember();
    // zdarzenia sprzed początku próby nie dotyczą gracza
    this.eventsRead = this.session.race.events.length;
    this.sendDrsMode();
    this.publish();
  }
  /** Koniec wyścigu: solo wraca do menu albo do sezonu, a gospodarz zabiera wszystkich do pokoju. */
  toStartScreen(): void {
    if (this.net) return this.net.backToLobby();
    this.settle();
    this.backToMenu(this.round === null ? 'menu' : 'sezon');
  }
  setTempo(tempo: Tempo): void {
    if (this.screen !== 'race') return;
    this.sendOrder({ type: 'tempo', tempo });
  }
  /** Obrona wewnętrznej. O tym, czy wolno, rozstrzyga przepis; odmowa wraca jako komunikat z powodem. */
  defend(): void {
    if (this.screen !== 'race') return;
    this.sendOrder({ type: 'defend' });
  }
  /**
   * BOX. Bez podanych opon bierze zalecane. Gdy na to okrążenie jest już za późno, najpierw mówi, na które zdąży,
   * i czeka na drugie naciśnięcie. Przy przyjętym wezwaniu zmienia opony.
   */
  box(compound?: Compound): void {
    if (this.screen !== 'race') return;
    const view = pitView(this.session.race, this.me, null, this.tyres(), this.wing);
    if (!view?.forecast) return;
    if (view.blocked) return this.refuse(`Bez zjazdu: ${view.blocked}`);
    const tyre = compound ?? view.suggestion;
    const { lap, toDecide, pass } = view.forecast;
    // bez wskazania opon przycisk prowadzi najpierw po karę, jeśli jakaś czeka
    if (pass && !compound) return view.order ? undefined : this.sendOrder({ type: 'serve', lap });
    const { time } = this.session.race;
    if (!view.order && toDecide === null && !(this.ask && this.ask.lap === lap && this.ask.until > time)) {
      this.ask = { lap, compound: tyre, until: time + ASK_TIME };
      return this.refuse(`Za późno na to okrążenie. Naciśnij jeszcze raz: zjazd na końcu okrążenia ${lap}`);
    }
    const wanted = compound ?? this.ask?.compound ?? tyre;
    this.ask = null;
    // powtórzone naciśnięcie niczego nie zmienia
    if (view.order?.compound === wanted && !view.order.penalty) return;
    this.sendOrder({ type: 'pit', compound: wanted, lap, ...this.wingOrder() });
  }
  /** Wybór gracza, czy mechanicy mają wymienić przednie skrzydło. Bez wyboru decyduje rachunek: co odda więcej do mety. */
  private wing: boolean | null = null;
  private wingOrder(): { wing?: boolean } {
    return this.wing === null ? {} : { wing: this.wing };
  }
  setWing(on: boolean): void {
    if (this.screen !== 'race') return;
    this.wing = on;
    const { box } = this.session.race.car(this.me);
    if (box && !box.penalty) this.sendOrder({ type: 'pit', compound: box.compound, lap: box.lap, wing: on });
    else this.publish();
  }
  cancelBox(): void {
    const order = this.screen === 'race' ? this.session.race.car(this.me).box : null;
    this.ask = null;
    if (order) this.sendOrder({ type: 'pit', compound: null, lap: order.lap });
    else this.publish();
  }
  private refuse(text: string): void {
    this.sound.cue('refused');
    this.say(text);
    this.publish();
  }
  /** Filmowe ujęcia postoju: ustawienie gracza. Widok z góry wraca od razu po wyłączeniu. */
  setPitFilm(on: boolean): void {
    this.pitFilm = on;
    try {
      localStorage.setItem(FILM_KEY, on ? 'tak' : 'nie');
    } catch {
      // brak zapisu nie przeszkadza w grze
    }
    this.publish();
  }
  /** Boost: jeden impuls z baterii. O tym, czy ruszy, decyduje symulacja, więc po odmowie nic nie czeka na później. */
  boost(): void {
    if (this.screen !== 'race') return;
    this.sendOrder({ type: 'boost' });
  }
  /** Przycisk DRS. W trybie automatycznym kierowca otwiera skrzydło sam, więc przycisk tylko o tym przypomina. */
  pressDrs(): void {
    if (this.screen !== 'race') return;
    if (this.drsMode === 'manual') return this.sendOrder({ type: 'drs', drs: 'press' });
    this.say('DRS otwiera się sam. Przycisk włączysz w menu', 'plain');
    this.publish();
  }
  setDrsMode(mode: DrsMode): void {
    this.drsMode = mode;
    try {
      localStorage.setItem(DRS_KEY, mode);
    } catch {
      // brak zapisu nie przeszkadza w grze
    }
    if (this.screen === 'race') this.sendDrsMode();
    this.publish();
  }
  private sendDrsMode(): void {
    if (this.session.race.drsView(this.me).mode !== this.drsMode)
      this.session.order(LOCAL_CLIENT, this.me, { type: 'drs', drs: this.drsMode });
  }
  /** Zatrzymuje albo jednak oddaje pozycję zdobytą poza torem. Bez obowiązku oddania nic nie robi. */
  toggleKeep(): void {
    const duty = this.screen === 'race' ? this.giveBack() : null;
    if (duty) this.sendOrder({ type: 'keep', on: !duty.keep });
  }
  /** Decyzja dyrekcji z panelu F2: tylko w grze solo, do prób. */
  setDrsEnabled(on: boolean): void {
    if (this.session instanceof RaceSession) this.session.direct(on);
  }
  /**
   * Polecenie zawsze dotyczy auta gracza, także gdy kamera pokazuje rywala. W sieci odmowa z powodu braku połączenia
   * przychodzi od razu, a nie z przepisów wyścigu.
   */
  private sendOrder(order: Order): void {
    const result = this.session.order(LOCAL_CLIENT, this.me, order);
    this.sound.cue(result.ok ? 'tap' : 'refused');
    if (!result.ok && this.net) this.say(result.reason);
    this.publish();
  }
  private say(text: string, tone: Message['tone'] = 'bad'): void {
    this.message = { text, tone, time: this.session.race.time };
  }
  watch(driverId: string): void {
    if (driverId !== this.follow) this.view?.cameraRig?.retarget();
    this.follow = driverId;
    this.setShot('own');
    this.publish();
  }
  backToMe(): void {
    this.watch(this.me);
  }
  private setShot(shot: Shot): void {
    this.shot = shot;
    this.view?.cameraRig?.setShot(shot);
  }
  toggleShot(): void {
    if (this.shot === 'own') {
      this.setShot('full');
      this.publish();
      return;
    }
    // z całego toru wraca się zawsze do swojego auta, a po mecie do aut, które jeszcze walczą
    this.watch(this.watching ? this.follow : this.me);
  }
  private get inGarage(): boolean {
    return this.screen === 'start' && this.route === 'garaz';
  }
  zoom(factor: number): void {
    if (this.inGarage) this.view?.showroom.zoomBy(factor);
    else this.view?.cameraRig?.zoomBy(factor);
  }
  toggleHud(): void {
    this.hud = !this.hud;
    this.publish();
  }
  toggleDiagnostics(): void {
    this.diagnostics = !this.diagnostics;
    NOTEBOOK.write = !this.diagnostics
      ? null
      : (d) => {
          if (d.driverId !== this.me) return;
          // nowy wyścig albo powrót do wcześniejszej chwili zaczyna dziennik od tego miejsca
          while (this.thoughts.length && this.thoughts.at(-1)!.time >= d.time) this.thoughts.pop();
          this.thoughts.push(d);
          if (this.thoughts.length > THOUGHTS_KEPT) this.thoughts.shift();
        };
    this.publish();
  }
  /** F8: najpierw zatrzymuje w pamięci obraz i stan gry z tej chwili, a dopiero potem pokazuje pole opisu. */
  reportBug(): void {
    if (this.caught) return;
    const { race } = this.session;
    const racing = this.screen === 'race';
    const names = Object.fromEntries(
      Object.entries(this.names).flatMap(([id, name]) => {
        const { code } = this.people[id]!;
        return name === driver(id).name ? [] : [[name, `gracz ${id}`], ...(code[0] === '#' ? [] : [[code, id]])];
      }),
    );
    const { canvas } = this;
    if (racing && this.view && !this.building) this.draw(0);
    else if (this.inGarage) this.view?.renderStudio(this.me, 0);
    const { zapis, siec, auta, walka, sedziowie, ...rest } = JSON.parse(this.diagnosticsText());
    if (siec) delete siec.gracze;
    this.caught = {
      at: new Date(),
      facts: {
        ...rest,
        ekran: { gdzie: racing ? 'wyścig' : this.route, okno: this.panel, wyniki: this.results, tor: this.building },
        kamera: { na: this.follow, ujecie: this.shot, panele: this.hud, tempoCzasu: this.rate, proba: this.trial },
        sprzet: hardware((canvas?.getContext('webgl2') as WebGL2RenderingContext | null) ?? null),
        model: zapis.model,
        mojBolid: this.me,
        siec,
        bledy: caughtErrors(names),
        ...(racing ? { pogoda: this.mood, krok: race.step, auta, walka, sedziowie } : {}),
      },
      recording: racing ? record(race) : null,
      history: racing ? this.blackBox.of(race) : [],
      names,
      picture: picture(this.building ? null : canvas, names),
    };
    this.publish();
  }
  /** Plik zgłoszenia z opisem gracza: nazwa i zawartość. */
  async bugReport(text: string): Promise<{ readonly name: string; readonly file: Blob } | null> {
    const { caught } = this;
    return caught && { name: reportName(caught.at), file: new Blob([await reportZip(caught, text)]) };
  }
  closeReport(): void {
    this.caught = null;
    this.publish();
  }
  /** Otwiera tabelę wyników od razu albo zamyka ją, żeby popatrzeć na auta, które jeszcze jadą. */
  showResults(on: boolean): void {
    this.results = on;
    if (!on) this.watchRacing();
    this.publish();
  }
  setSound(change: Partial<SoundSettings>): void {
    this.sound.set(change);
    this.radio.mode = this.sound.settings.talk;
    this.publish();
  }
  setQuality(quality: Quality): void {
    // pierwszy wybór własnego profilu zaczyna się od tego, co widać teraz
    const own = quality === 'own' && this.choice.quality !== 'own' && !this.hasOwn ? graphicsNow(this.choice) : null;
    this.setChoice({ quality, own: own ?? this.choice.own });
  }
  /** Jedna zmiana w szczegółach grafiki: zawsze trafia do profilu własnego, a gotowe profile zostają takie same. */
  setGraphics(part: Partial<Graphics>): void {
    this.setChoice({ quality: 'own', own: changed(graphicsNow(this.choice), part) });
  }
  private setChoice(choice: GraphicsChoice): void {
    this.choice = choice;
    if (choice.quality === 'own') this.hasOwn = true;
    saveChoice(choice);
    // test komputera sam ustawia grafikę i na końcu oddaje wybór gracza
    if (!this.testing) this.view?.setGraphics(graphicsNow(choice));
    this.publish();
  }

  // ---- test komputera ----
  /** Czy można teraz zmierzyć komputer: tylko w menu, bez pokoju i gdy obraz jest gotowy. */
  private get testable(): boolean {
    return this.view !== null && this.screen === 'start' && !this.net && !this.settling.size && !this.inGarage;
  }
  /** Krótki test: rysuje cztery bolidy w dwóch scenach, schowane za menu, i proponuje profil. Niczego sam nie zmienia. */
  async testComputer(): Promise<void> {
    const { view } = this;
    if (!view || this.testing || !this.testable) return;
    const order = ++this.buildOrder;
    const current = (): boolean => order === this.buildOrder && this.view === view;
    this.testing = true;
    const tell = (state: CheckState | null): void => {
      this.checked = state;
      this.publish();
    };
    try {
      const done = await checkup((scene, preset) => this.measureScene(view, scene, preset, current), tell);
      if (current()) tell(done);
    } catch (e) {
      console.error(e);
      if (current()) tell(null);
    } finally {
      if (this.testing && current()) this.endTest();
    }
  }
  /** Przerywa test albo zamyka jego wynik. */
  closeTest(): void {
    if (this.testing) this.buildOrder++;
    this.endTest();
    this.checked = null;
    this.publish();
  }
  /** Oddaje ustawienia gracza. Tor z testu znika, więc następny wyścig zbuduje swój już w wybranej grafice. */
  private endTest(): void {
    if (!this.testing) return;
    this.testing = false;
    this.view?.forget();
    this.view?.setGraphics(graphicsNow(this.choice));
    this.frames = [];
  }
  acceptAdvice(): void {
    const advice = this.checked?.advice;
    if (!advice) return;
    if (advice !== this.choice.quality) {
      this.before = this.choice;
      saveBefore(this.before);
    }
    this.checked = null;
    this.setChoice({ ...this.choice, quality: advice });
  }
  /** Wraca do ustawień sprzed przyjęcia propozycji. */
  restoreGraphics(): void {
    const { before } = this;
    if (!before) return;
    this.before = null;
    saveBefore(null);
    this.setChoice(before);
  }
  /** Czasy klatek jednej sceny (ms), razem z oczekiwaniem na kartę graficzną; null, gdy test przerwano. */
  private async measureScene(
    view: RaceView,
    scene: CheckScene,
    preset: Preset,
    current: () => boolean,
  ): Promise<number[] | null> {
    const race = new RaceSession(setupConfig(scene.setup, CHECK_SEED), new Map());
    while (race.race.step < scene.step) race.race.advance();
    const stage = { session: race, loop: new FixedLoop(() => {}), screen: 'race' as const, follow: this.me };
    const { timeOfDay, weather } = scene.setup;
    // chwila oddechu, żeby menu zdążyło pokazać, co się teraz mierzy
    await pause(60);
    if (!current()) return null;
    view.setGraphics(PRESETS[preset]);
    const mood = { night: timeOfDay === 'night', rain: weather === 'rain' };
    if (!(await view.setTrack(race.race.track, mood, current))) return null;
    this.snapCamera = true;
    const times: number[] = [];
    const [warmed, end] = [performance.now() + CHECK_WARM, performance.now() + CHECK_WARM + CHECK_TIME];
    for (let frame = 0; performance.now() < end || times.length < 3; frame++) {
      const from = performance.now();
      this.drawOther(stage, race.race);
      view.finish();
      const to = performance.now();
      // pierwsze klatki składają programy karty i rozgrzewają ją, więc się nie liczą
      if (frame > 1 && from > warmed) times.push(to - from);
      if (frame % 4 === 0) await pause(0);
      if (!current()) return null;
    }
    return times;
  }
  /** Rysuje klatkę innego wyścigu i od razu oddaje wszystko, co należy do gry. Między tymi krokami nic innego nie działa. */
  private drawOther(
    stage: { session: Session; loop: Loop; screen: Screen; follow: string },
    race: { advance: () => void },
  ): void {
    const { session, loop, screen, follow, previous, previousSafety } = this;
    Object.assign(this, stage);
    try {
      this.remember();
      race.advance();
      this.draw(DT);
    } finally {
      Object.assign(this, { session, loop, screen, follow, previous, previousSafety });
    }
  }
  /** Przyspieszenie czasu jest wyłącznie narzędziem testowym w panelu F2. */
  setRate(rate: number): void {
    // w sieci wszyscy oglądają ten sam wyścig w tym samym czasie
    if (!(this.loop instanceof FixedLoop)) return;
    this.rate = this.loop.rate = rate;
    this.publish();
  }

  diagnosticsText(): string {
    const { race } = this.session;
    const s = this.snapshot;
    return JSON.stringify(
      {
        gra: 'Formula Pitwall 0.4.8, płynniejsza grafika i zgłaszanie błędów',
        siec: s.net && {
          wyscig: s.net.race,
          krok: race.step,
          mojBolid: this.me,
          gospodarz: s.net.host,
          stan: s.net.status,
          pingMs: s.net.ping,
          zaSerweremS: +s.net.behind.toFixed(2),
          przywroceniaStanu: s.net.restores,
          gracze: s.net.room?.players,
        },
        zapis: record(race),
        decyzjeMojegoKierowcy: this.thoughts,
        obraz: {
          fps: Math.round(s.fps),
          klatkaMs: +s.frameMs.toFixed(1),
          najdluzszaKlatkaMs: +s.worstFrameMs.toFixed(1),
          jakosc: s.quality,
          okno: `${innerWidth}x${innerHeight}`,
          ...this.view?.stats,
        },
        auta: race.cars.map((c) => ({
          kierowca: c.driverId,
          droga: +c.distance.toFixed(1),
          predkoscKmh: +(c.speed * 3.6).toFixed(1),
          okrazenie: c.lap,
          tempo: c.tempo,
          czasy: c.lapTimes,
          meta: c.finishTime,
          stan: c.mode,
          rywal: c.rivalId,
          torJazdy: c.lane,
          wyborToru: race.choiceOf(c.driverId),
          wBok: +c.lateral.toFixed(2),
          klopot: c.trouble?.kind ?? null,
          kary: c.penalty,
          kontakty: c.contacts,
          opony: {
            ...c.tyres,
            zablokowaneKolo: c.locked,
            silaBlokady: +c.lockForce.toFixed(2),
            uslizgTylu: +c.slipForce.toFixed(2),
          },
          drs: race.drsView(c.driverId),
          wezwanie: c.box,
          aleja: c.pit,
          postoje: c.pits,
        })),
        walka: race.events.slice(-40).map((e) => ({
          krok: e.step,
          czas: +e.time.toFixed(2),
          co: e.kind,
          kto: e.driverId,
          rywal: e.rivalId,
          zakret: e.corner,
          wewnetrzna: e.inside,
          przed: +e.lead.toFixed(1),
          powod: e.reason,
          przepis: e.rule,
        })),
        // tor jazdy z zapisu incydentu jest długi, więc tu zostają tylko fakty i decyzje
        sedziowie: race.officials.state.incidents.map(({ cars, ...x }) => ({
          ...x,
          auta: cars.map(({ path: _, ...c }) => c),
        })),
        przegladarka: navigator.userAgent,
      },
      null,
      1,
    );
  }

  // ---- pętla ----
  private newSession(): void {
    const chosen: Readonly<Record<string, Compound>> = this.startTyre === 'M' ? {} : { [PLAYER_ID]: this.startTyre };
    const config = (this.trial && trial(this.trial)?.config) || withTyres(setupConfig(this.plan, newSeed()), chosen);
    this.raceId = newId();
    this.recorded = null;
    this.session = new RaceSession(config, new Map([[LOCAL_CLIENT, PLAYER_ID]]));
    this.ask = null;
    this.wing = null;
    this.sectorLog.clear();
    this.loop = new FixedLoop(this.tick);
    // przyspieszenie z panelu F2 dotyczy tylko bieżącej próby
    this.rate = 1;
    this.showTrack();
    this.setPlayer(PLAYER_ID, { [PLAYER_ID]: this.ownName });
    this.remember();
    this.resetRaceView();
  }

  /** Znaki DRS przy torze stoją tam, gdzie strefy ma ten wyścig. */
  private showDrs(): void {
    const { config, drs } = this.session.race;
    this.view?.setDrs(drsIn(config) === 'off' ? [] : drs.zones);
  }

  /** Nowy wyścig zaczyna się od kamery przy moim aucie, z panelami i bez starych komunikatów. */
  private resetRaceView(): void {
    this.follow = this.me;
    this.results = this.watching = false;
    this.message = this.card = null;
    this.eventsRead = 0;
    this.passes.clear();
    this.radio.reset();
    this.hud = true;
    this.setShot(this.prefs.shot);
    this.showDrs();
    this.snapCamera = true;
    this.frames = [];
  }

  private remember(): void {
    this.previous = this.session.race.cars.map(({ distance, lateral, trouble, pit, ...car }) => ({
      distance,
      lateral,
      u: pit?.u ?? null,
      w: pit?.w ?? 0,
      yaw: trouble?.yaw ?? slipYaw(car),
    }));
    const sc = this.session.race.control?.state.safetyCar;
    this.previousSafety = sc
      ? { distance: sc.distance, lateral: sc.lateral, u: sc.pit?.u ?? null, w: sc.pit?.w ?? 0 }
      : null;
  }

  private readonly tick = (): void => {
    this.remember();
    this.session.race.advance();
  };

  private readonly frame = (now: number): void => {
    this.frameId = requestAnimationFrame(this.frame);
    // po budowaniu toru zegar rusza od nowa, a przeglądarka może jeszcze podać czas klatki sprzed budowania:
    // ujemny czas odwróciłby każde wygładzanie, na przykład rzuciłby kamerę na bolid
    const ms = Math.max(0, now - this.last);
    this.last = Math.max(this.last, now);
    this.measure(ms);
    this.update(ms / 1000);
    // panele odświeżają się 10 razy na sekundę, obraz 3D w każdej klatce, a menu tylko po zmianie
    const live = this.screen === 'race' || this.net !== null || this.diagnostics;
    if (live && now - this.published > 100) {
      this.published = now;
      this.publish();
    }
  };

  /** Jedna klatka: tyle kroków, ile minęło czasu, i jeden obraz. Test wywołuje to bez pętli przeglądarki. */
  update(seconds: number): void {
    const dt = Math.min(seconds, 0.1);
    if (this.screen !== 'race') {
      this.sound.rest(true);
      this.signals();
      if (this.inGarage) this.view?.renderStudio(this.me, dt);
      return;
    }
    // solo czeka na tor i na gracza, a w sieci czas wyznacza serwer
    const waiting = !this.net && (this.paused || this.building !== null);
    if (!waiting) this.loop.advance(seconds);
    this.blackBox.look(this.session.race);
    this.sectorLog.read(this.session.race.car(this.me), `${this.net?.session?.info.race ?? 'solo'}`);
    this.readEvents();
    if (!waiting) this.radio.update(this.radioNow(), Math.min(seconds, 0.25));
    this.showEnding();
    this.keepResult();
    this.sound.rest(waiting);
    // stary tor nie pasuje do położeń aut z nowego
    if (!this.view || this.building) return;
    this.draw(waiting ? 0 : dt);
    this.signals();
    const scene = this.view.heard(this.poses(), this.safetyPose(), this.follow, this.beforeStart());
    if (scene) this.sound.frame(scene, dt);
  }

  /** Jeden obraz wyścigu. */
  private draw(dt: number): void {
    const { view } = this;
    if (!view) return;
    const poses = this.poses();
    const safetyCar = this.safetyPose();
    // Safety Car zjechał: kamera wraca do auta gracza
    if (this.follow === SAFETY_CAR_ID && (!safetyCar || safetyCar.parked)) this.backToMe();
    view.setFacts(tracksideFacts(this.session.race, this.people, this.follow, this.screen !== 'race'));
    view.film = this.pitFilm && !this.prefs.calm;
    view.staged = this.screen === 'race' && this.session.race.config.scenario === 'crash';
    view.render(poses, safetyCar, this.follow, dt, this.screen === 'race' ? dt * this.rate : 0, this.snapCamera);
    this.snapCamera = false;
  }

  /** Na polach startowych silniki wkręcają się na obroty razem z kolejnymi światłami i trzymają je przy ruszaniu. */
  private beforeStart(): { revs: number; garage: boolean } {
    const { race } = this.session;
    if (this.screen !== 'race') return { revs: 0, garage: true };
    if (race.phase !== 'countdown') return { revs: race.time < 1.2 ? 1 : 0, garage: false };
    return { revs: Math.max(0, race.lights - 2) / 3, garage: race.lights === 0 };
  }

  /** Sygnały dźwiękowe z tego, co zmieniło się od poprzedniej klatki. */
  private signals(): void {
    const { race } = this.session;
    const { heard, sound, net } = this;
    const status = net?.status ?? '';
    if (status !== heard.status) {
      if (status === 'lost') sound.cue('lost');
      else if (heard.status === 'lost' && status === 'online') sound.cue('back');
      heard.status = status;
    }
    const players = net?.room?.players.length ?? 0;
    if (players > heard.players && heard.players > 0 && this.screen === 'start') sound.cue('join');
    heard.players = players;
    if (this.screen !== 'race') return;
    if (race.lights !== heard.lights) {
      if (race.lights > heard.lights) sound.cue('light');
      else if (race.phase !== 'countdown' && race.time < 1) sound.cue('go');
      heard.lights = race.lights;
    }
    const { lap, finishTime } = race.car(this.me);
    if (lap === heard.lap + 1 && lap === race.config.laps && lap > 1) sound.cue('lastLap');
    heard.lap = lap;
    const finished = finishTime !== null;
    if (finished && !heard.finished && race.time - finishTime < 1) sound.cue('finish');
    heard.finished = finished;
    const { message } = this;
    if (message && message !== heard.message && race.time - message.time < 1 && !this.radio.talking)
      sound.cue(message.tone);
    heard.message = message;
    const { card } = this;
    if (card && card !== heard.card && race.time - card.time < 1 && !this.radio.talking) sound.cue(card.tone);
    heard.card = card;
  }

  /** Po mecie gracza: chwila na własny finisz, potem kamera na walczących, a tabela dopiero po ostatnim aucie. */
  private showEnding(): void {
    const { race } = this.session;
    const { finishTime, out } = race.car(this.me);
    const finished = finishTime ?? out?.at ?? null;
    if (finished === null || this.results) return;
    if (race.phase === 'finished') {
      const last = Math.max(...race.cars.map((c) => c.finishTime ?? c.out?.at ?? 0));
      if (race.time > last + 1.5) this.results = true;
    } else if (!this.watching && race.time > finished + (out ? AFTER_CRASH : AFTER_FINISH)) this.watchRacing();
  }

  /** Kieruje kamerę na pierwsze auto, które jeszcze nie minęło mety. */
  private watchRacing(): void {
    this.watching = true;
    const racing = this.session.race.order().find((c) => c.finishTime === null && !c.out);
    if (racing) this.watch(racing.driverId);
  }

  private poses(): CarPose[] {
    const t = this.loop.alpha;
    const { race } = this.session;
    const step = race.step - 1 + t;
    const now = race.time - DT + t * DT;
    return race.cars.map((c, i) => {
      const p = this.previous[i]!;
      const last = c.pits.at(-1);
      const moved = c.distance - p.distance;
      return {
        id: c.driverId,
        distance: p.distance + moved * t,
        lateral: p.lateral + (c.lateral - p.lateral) * t,
        speed: c.speed,
        acceleration: c.acceleration,
        energy: c.energy,
        slope: moved > 0.01 ? (c.lateral - p.lateral) / moved : 0,
        tempo: c.tempo,
        yaw: p.yaw + turn(p.yaw, c.trouble?.yaw ?? slipYaw(c)) * t,
        drs: c.drs,
        spinning: c.trouble?.kind === 'spin',
        locked: c.locked,
        slipping: c.slipFor > 0 && c.slipForce > 0.4 ? c.slipSide : 0,
        flat: c.burst && c.pit?.phase !== 'stop' && c.pit?.phase !== 'out' ? c.burst.wheel : null,
        cleared: !!c.out?.cleared,
        crash: c.trouble?.cause === 'crash' ? now - c.trouble.since : null,
        torn: c.out?.torn ? { ...c.out.torn, since: now - c.out.at } : null,
        damage: c.damage,
        tyres: c.tyres,
        pit: c.pit && {
          u: (p.u ?? c.pit.u) + (c.pit.u - (p.u ?? c.pit.u)) * t,
          w: (p.u === null ? c.pit.w : p.w) + (c.pit.w - (p.u === null ? c.pit.w : p.w)) * t,
          slope: c.pit.slope,
          phase: c.pit.phase,
          box: c.pit.box,
          stop: c.pit.stop,
          holdFor: c.pit.holdFor,
          wing: c.pit.wing,
          old: last?.compound ?? startTyres(race.config, race.config.grid[i]!),
          fresh: c.pit.compound,
        },
        sinceLane: last ? (step - last.left) * DT : null,
        step,
      };
    });
  }

  /** Safety Car do narysowania: porusza się tak samo płynnie jak auta. Null na torze bez alei. */
  private safetyPose(): SafetyCarPose | null {
    const { race } = this.session;
    const { state } = race.control ?? {};
    const sc = state?.safetyCar;
    if (!state || !sc) return null;
    const t = this.loop.alpha;
    const p = this.previousSafety ?? {
      distance: sc.distance,
      lateral: sc.lateral,
      u: sc.pit?.u ?? null,
      w: sc.pit?.w ?? 0,
    };
    const mix = (from: number, to: number): number => from + (to - from) * t;
    const moved = sc.distance - p.distance;
    const parked = sc.pit?.phase === 'stop';
    return {
      id: SAFETY_CAR_ID,
      distance: mix(p.distance, sc.distance),
      lateral: mix(p.lateral, sc.lateral),
      speed: sc.speed,
      acceleration: sc.acceleration,
      energy: 1,
      slope: moved > 0.01 ? (sc.lateral - p.lateral) / moved : 0,
      tempo: 'save',
      ...{ yaw: 0, drs: false, spinning: false, locked: -1, slipping: 0, flat: null, cleared: false, damage: INTACT },
      ...{ crash: null, torn: null },
      tyres: race.cars[0]!.tyres,
      pit: sc.pit && {
        u: mix(p.u ?? sc.pit.u, sc.pit.u),
        w: mix(p.u === null ? sc.pit.w : p.w, sc.pit.w),
        ...{
          slope: sc.pit.slope,
          phase: sc.pit.phase,
          box: 0,
          stop: null,
          holdFor: null,
          wing: null,
          old: 'M',
          fresh: null,
        },
      },
      sinceLane: null,
      step: race.step - 1 + t,
      parked,
      // na okrążeniu zjazdu światła gasną: to znak, że zaraz restart
      signal: parked || state.phase !== 'sc' ? 'off' : sc.waving ? 'green' : 'orange',
      time: race.time,
    };
  }

  private measure(ms: number): void {
    // długa przerwa oznacza ukrytą kartę, a nie wolną grafikę
    if (ms <= 0 || ms > 1000 || this.testing) return;
    this.frames.push(ms);
    this.blackBox.frame(ms);
    if (this.frames.length > 120) this.frames.shift();
    this.frameMs = this.frames.reduce((a, b) => a + b, 0) / this.frames.length;
    this.fps = 1000 / this.frameMs;
    this.worst = Math.max(...this.frames);
    // pojedyncza długa klatka, na przykład przy budowaniu toru, to nie brak płynności: liczy się typowa z ostatnich
    this.view?.adapt([...this.frames.slice(-9)].sort((a, b) => a - b)[Math.min(4, this.frames.length >> 1)]!);
  }

  /** Przegląda nowe zdarzenia: komunikat i karta dla gracza, licznik wyprzedzeń, iskry i dźwięk kontaktu. */
  private readEvents(): void {
    const { race } = this.session;
    const code = (id: string): string => (id ? this.people[id]!.code : 'rywal');
    for (; this.eventsRead < race.events.length; this.eventsRead++) {
      const e = race.events[this.eventsRead]!;
      if (e.kind === 'pass') this.passes.set(e.driverId, (this.passes.get(e.driverId) ?? 0) + 1);
      // w alei nie ma walki, więc spóźniony komunikat o ataku nie zasłania poleceń z boksu
      const quiet = BATTLE_NEWS.has(e.kind) && race.car(this.me).pit !== null;
      if (!quiet) this.message = nextMessage(this.message, e, messageFor(e, this.me, code, this.positionOf(this.me)));
      this.card = cardFor(e, this.me, code) ?? this.card;
      if ((e.driverId === this.me || e.rivalId === this.me || FOR_ALL.has(e.kind)) && race.time - e.time < 1)
        this.radio.event(e, this.radioNow());
      // po powrocie do gry rejestr zaczyna się od początku, a stare zderzenia nie mają już iskrzyć
      if (e.kind === 'contact' && e.rivalId && race.time - e.time < 0.5) {
        this.view?.contact(e.driverId, e.rivalId, e.lead);
        this.sound.hit(e.lead / 3, this.follow === e.driverId || this.follow === e.rivalId);
      }
      if (race.time - e.time < 0.5) this.wreckage(e);
    }
    if (this.message && race.time - this.message.time > MESSAGE_TIME) this.message = null;
    if (this.card && race.time - this.card.time > CARD_TIME) this.card = null;
  }
  /** Iskry od bariery i odłamki. Obraz tylko powtarza zdarzenia z symulacji. */
  private wreckage({ kind, driverId, lead, reason }: RaceEvent): void {
    if (kind === 'wall') this.view?.scrape(driverId, lead);
    if (kind !== 'damage') return;
    const [part = '', side, grade] = reason.split('|');
    if (part !== 'arm' && (grade === 'medium' || grade === 'serious'))
      this.view?.shed(driverId, part, Number(side), this.people[driverId]!.look.c1, grade === 'serious');
  }
  private radioNow(): RadioFacts {
    return radioFacts(this.session.race, this.me, this.people, this.tip(), this.hurt());
  }
  /** Rada strategiczna, tak jak prognozy liczona najwyżej co pół sekundy wyścigu. */
  private tip(): Tip | null {
    const { race } = this.session;
    const { tempo, box } = race.car(this.me);
    const key = `${this.me} ${tempo} ${box?.lap} ${Math.floor(race.step / 30)}`;
    if (this.tipShown?.race !== race || this.tipShown.key !== key) {
      const tyres = this.tyres();
      this.tipShown = { race, key, tip: strategyTip(race, this.me, tyres, pitView(race, this.me, null, tyres)) };
    }
    return this.tipShown.tip;
  }
  /** Uszkodzenia dla radia i tablicy. Rachunek naprawy zmienia się wolno, a sama szkoda jest widoczna od razu. */
  private hurtShown: { race: Race; key: string; damage: Damage; view: DamageView | null } | null = null;
  private hurt(pit: PitView | null = null): DamageView | null {
    const { race } = this.session;
    const { damage, tempo, box, pit: lane } = race.car(this.me);
    const key = `${this.me} ${tempo} ${box?.lap} ${box?.wing} ${this.wing} ${lane?.phase} ${Math.floor(race.step / 30)}`;
    const old = this.hurtShown;
    if (old?.race !== race || old.key !== key || old.damage !== damage) {
      const now = pit ?? pitView(race, this.me, null, this.tyres(), this.wing);
      this.hurtShown = { race, key, damage, view: damageView(race, this.me, now, this.wing) };
    }
    return this.hurtShown!.view;
  }
  private positionOf(id: string): number {
    return this.session.race.order().findIndex((c) => c.driverId === id) + 1;
  }

  private yellowSectors(): Array<readonly [number, number]> {
    const { officials, time, track } = this.session.race;
    const each = track.length / officials.sectors;
    return officials.state.yellow.flatMap((until, k) => (until > time ? [[k * each, (k + 1) * each] as const] : []));
  }

  private giveBack(): GiveBack | null {
    const { race } = this.session;
    const debts = race.dutyOf(this.me);
    if (!debts.length) return null;
    // najpierw ten, komu kierowca ustępuje teraz, a przy kilku długach także ich liczba
    const now = race.officials.giveTo(race.cars.indexOf(race.car(this.me)), race.cars);
    const debt = debts.find((d) => d.rivalId === now) ?? debts[0]!;
    const left = Math.max(0, debt.until - race.time);
    return { rivalId: debt.rivalId, why: debt.why, left, keep: debt.keep, others: debts.length - 1 };
  }

  private decisions(): Decision[] {
    return this.session.race.officials.state.incidents.flatMap(({ id, ruling, cars, lap, corner, level }) => {
      if (!ruling || ruling.outcome === 'none' || (ruling.outcome === 'racing' && level < 2)) return [];
      const driverId = ruling.driverId ?? cars[0]!.driverId;
      const otherId = cars.find((c) => c.driverId !== driverId)?.driverId ?? null;
      const { outcome, seconds, reason, rule, pass = null } = ruling;
      return [{ id, pass, outcome, driverId, otherId, lap, corner, seconds, reason, rule }];
    });
  }

  /** Strata do auta z przodu. Na mecie liczy się czas z karami, a nie sama kolejność przejazdu. */
  private gap(ahead: CarState | undefined, me: CarState): Gap {
    if (!ahead || ahead.out || me.out) return { kind: 'none' };
    const { race } = this.session;
    if (ahead.finishTime !== null && me.finishTime !== null && ahead.lapTimes.length === me.lapTimes.length)
      return { kind: 'time', seconds: me.finishTime + me.penalty - ahead.finishTime - ahead.penalty };
    return race.timing.gap(race.cars, race.cars.indexOf(ahead), race.cars.indexOf(me));
  }

  private defenceState(): Defence {
    const { race } = this.session;
    const { defendUntil, guarding } = race.car(this.me);
    const advice = race.defenceAdvice(this.me);
    return {
      left: defendUntil === null || !guarding ? null : Math.max(0, defendUntil - race.time),
      waiting: defendUntil !== null && !guarding,
      blocked: race.car(this.me).pit
        ? 'nie działa w alei'
        : !advice
          ? 'działa w trakcie wyścigu'
          : advice.allowed
            ? null
            : advice.reason,
    };
  }

  private pitNow(): PitView | null {
    const { race } = this.session;
    if (this.ask && (race.time > this.ask.until || race.car(this.me).pit)) this.ask = null;
    if (this.wing !== null && !wingBroken(race.car(this.me).damage)) this.wing = null;
    const view = pitView(race, this.me, this.ask?.lap ?? null, this.tyres(), this.wing);
    // kamera na rywalu: tablica postoju pokazuje jego auto
    const rival = this.follow !== this.me && this.follow !== SAFETY_CAR_ID;
    return view && !view.live && rival ? { ...view, live: pitLive(race, this.follow) } : view;
  }

  private netState(): NetState | null {
    const { net } = this;
    if (!net) return null;
    const { room, session, status, driverId, host, restores, problem } = net;
    const players = room?.players ?? [];
    // samo pytanie o polecenie w drodze wykrywa brak odpowiedzi, więc musi być przed odmową
    const pending = session?.pending ?? null;
    if (session?.refusal && this.screen === 'race') {
      this.say(session.refusal);
      session.refusal = null;
    }
    return {
      status,
      problem,
      room,
      driverId,
      host,
      ping: players.find((p) => p.driverId === driverId)?.ping ?? null,
      race: session?.info.race ?? null,
      pending,
      offline: session ? players.filter((p) => !p.online && session.info.names[p.driverId]).map((p) => p.driverId) : [],
      behind: session?.loop.behind ?? 0,
      restores,
      starting: net.starting,
      link: this.room && linkOf(this.room),
      code: this.room?.room ?? null,
      answered: net.answered,
    };
  }

  /** Prognoza opon zmienia się powoli, więc liczy się od nowa najwyżej co pół sekundy wyścigu. */
  private tyres(): TyreView {
    const { race } = this.session;
    const { set, wear } = race.car(this.me).tyres;
    // koniec opony widać od razu
    const key = `${this.me} ${set} ${wear === 0} ${race.car(this.me).tempo} ${Math.floor(race.step / 30)}`;
    if (this.tyresShown?.race !== race) this.tyresShown = null;
    if (this.tyresShown?.key !== key)
      this.tyresShown = { race, key, view: tyreView(race, this.me, this.tyresShown?.view ?? null) };
    return this.tyresShown.view;
  }

  private get unsaved(): boolean {
    const { draft } = this;
    if (!draft) return false;
    const saved = this.freshDraft();
    return !same(draft.look, saved.look) || cleanName(draft.nick) !== saved.nick;
  }

  private publish(): void {
    const { race } = this.session;
    this.readEvents();
    const order = race.order();
    const net = this.netState();
    const drs = race.drsView(this.me);
    const pit = this.pitNow();
    this.snapshot = {
      screen: this.screen,
      route: this.route,
      panel: this.panel,
      paused: this.paused,
      prefs: this.prefs,
      keys: this.keys,
      nick: this.nick,
      draft: this.draft,
      unsaved: this.unsaved,
      liveries: this.liveries,
      history: this.history,
      career: this.career,
      plan: this.net ? this.setup : this.plan,
      round: this.round,
      startTyre: this.startTyre,
      record:
        this.screen === 'race'
          ? this.results
            ? (this.recorded ?? recordOf(race, this.context))
            : null
          : (this.viewed ?? this.history[0] ?? null),
      lastRoom: this.roomBefore,
      forgetful: this.forgetful,
      settling: this.settling.size > 0,
      me: this.me,
      people: this.people,
      look: this.look,
      showroom: this.inGarage,
      net,
      laps: race.config.laps,
      mood: { timeOfDay: race.config.timeOfDay ?? 'day', weather: race.config.weather ?? 'dry' },
      track: trackInfo(race.track.id),
      building: this.building,
      broken: this.broken,
      setup: this.setup,
      drs,
      energy: energyView(race, this.me),
      drsMode: this.drsMode,
      tyres: this.tyres(),
      damage: this.hurt(pit),
      drsEnabled: race.drs.state.enabled,
      yellow: this.yellowSectors(),
      yellowHere: race.officials.yellowAt(race.car(this.me).distance, race.time),
      map: mapView(race, this.me, pit, this.sectorLog),
      control: controlView(race, this.me),
      giveBack: this.giveBack(),
      card: this.card,
      decisions: this.decisions(),
      defence: this.defenceState(),
      pit,
      pitFilm: this.pitFilm,
      trial: this.trial,
      message: this.message,
      radio: this.radio.caption,
      time: race.time,
      lights: this.screen === 'race' ? race.lights : 0,
      sinceStart: race.step < LIGHTS_OUT_STEP ? -1 : race.time,
      phase: race.phase,
      rows: order.map((c, i) => ({
        id: c.driverId,
        position: i + 1,
        lap: c.lap,
        speed: c.speed,
        tempo: c.tempo,
        held: c.held,
        distance: c.distance,
        // kopia: odczyt z tej chwili nie może się zmienić, gdy auto pojedzie dalej
        lapTimes: [...c.lapTimes],
        lapStart: c.lapStart,
        finishTime: c.finishTime === null ? null : c.finishTime + c.penalty,
        mode: c.mode,
        rivalId: c.rivalId,
        lane: c.lane,
        lateral: c.lateral,
        passes: this.passes.get(c.driverId) ?? 0,
        drs: c.drs,
        penalty: c.penalty,
        contacts: c.contacts,
        limits: race.officials.state.limits[race.cars.indexOf(c)]!,
        trouble: c.trouble?.kind ?? null,
        burst: c.burst !== null,
        out: c.out,
        tyres: c.tyres,
        inPit: c.pit ? (c.pit.phase === 'stop' ? ('stop' as const) : ('lane' as const)) : null,
        pits: c.pits,
        served: c.pits.reduce((sum, p) => sum + p.penalty, 0),
        toLeader: i ? this.gap(order[0], c) : { kind: 'none' },
        toPrevious: this.gap(order[i - 1], c),
      })),
      follow: this.follow,
      shot: this.shot,
      hud: this.hud,
      results: this.results,
      startTyres: Object.fromEntries(race.config.grid.map((g) => [g.driverId, startTyres(race.config, g)])),
      grid: Object.fromEntries(
        [...race.config.grid].sort((a, b) => a.slot - b.slot).map((g, i) => [g.driverId, i + 1]),
      ),
      diagnostics: this.diagnostics,
      reporting: this.caught !== null,
      choice: this.diagnostics ? this.session.race.choiceOf(this.me) : null,
      thought: (this.diagnostics && this.thoughts.at(-1)) || null,
      sound: { ...this.sound.settings, waiting: this.sound.waiting },
      quality: this.choice.quality,
      graphics: graphicsNow(this.choice),
      check: this.checked,
      testable: this.testable,
      restorable: this.before !== null,
      rate: this.rate,
      step: race.step,
      fps: this.fps,
      frameMs: this.frameMs,
      worstFrameMs: this.worst,
    };
    this.listeners.forEach((fn) => fn());
  }

  // ---- klawiatura, mysz i dotyk ----
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.code === 'F2') {
      e.preventDefault();
      this.toggleDiagnostics();
      return;
    }
    if (e.code === 'F8') {
      e.preventDefault();
      this.reportBug();
      return;
    }
    if (this.caught) {
      if (e.code === 'Escape') this.closeReport();
      return;
    }
    const typing = (e.target as Element | null)?.closest?.(TYPING) != null;
    if (e.code === 'Escape' && this.screen === 'race' && !this.results) {
      this.open(this.panel === 'ustawienia' || !this.panel ? 'pauza' : null);
      e.preventDefault();
      return;
    }
    // pisanie w polu i otwarte okno nie mogą wydać polecenia w wyścigu
    if (typing || e.defaultPrevented) return;
    const action = actionOf(this.keys, e.code);
    if (action === 'sound') return this.setSound({ on: !this.sound.settings.on });
    if (this.screen !== 'race' || this.panel) return;
    if (action) this.act(action);
    // F1 bywa przechwytywane przez przeglądarkę lub system, dlatego panele mają też zwykły klawisz
    else if (e.code === 'F1') this.toggleHud();
    else if (e.key === '+' || e.key === '=') this.zoom(0.85);
    else if (e.key === '-') this.zoom(1 / 0.85);
    else return;
    e.preventDefault();
  };

  private act(action: Action): void {
    if (action === 'save' || action === 'normal' || action === 'attack') this.setTempo(action);
    else if (action === 'defend') this.defend();
    else if (action === 'drs') this.pressDrs();
    else if (action === 'boost') this.boost();
    else if (action === 'box') this.box();
    else if (action === 'film') this.setPitFilm(!this.pitFilm);
    else if (action === 'keep') this.toggleKeep();
    else if (action === 'shot') this.toggleShot();
    else if (action === 'hud') this.toggleHud();
  }

  private readonly onWheel = (e: WheelEvent): void => {
    // te okna mają własne przewijanie
    if (e.ctrlKey || (e.target as Element).closest?.('#start, #results, #menu, #pauza, #problem, #zgloszenie')) return;
    e.preventDefault();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    this.zoom(Math.exp(Math.max(-200, Math.min(200, pixels)) * 0.0012));
  };

  private enablePinch(el: HTMLElement, signal: AbortSignal): void {
    const fingers = new Map<number, { x: number; y: number }>();
    const spread = (): number => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    el.addEventListener('pointerdown', (e) => fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }), { signal });
    el.addEventListener(
      'pointermove',
      (e) => {
        const last = fingers.get(e.pointerId);
        if (!last) return;
        const before = spread();
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const after = spread();
        if (fingers.size === 2 && before && after) this.zoom(before / after);
        else if (this.inGarage) this.view?.showroom.drag(e.clientX - last.x, e.clientY - last.y);
      },
      { signal },
    );
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const)
      el.addEventListener(type, (e) => fingers.delete(e.pointerId), { signal });
  }
}
