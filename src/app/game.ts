/**
 * Spina symulację, widok i sterowanie. React tylko pokazuje migawki stanu i wywołuje metody tej klasy.
 * Na całe życie strony istnieje jedna pętla rysowania i jeden zestaw nasłuchów klawiatury.
 */
import type { Rect, Shot } from '../render/camera.ts';
import { cleanText, readLook, type Look, type Place } from '../look/look.ts';
import { TEAM_LOOKS, TEAMS } from '../render/teams.ts';
import type { Mood } from '../render/scene/mood.ts';
import { RaceView, type CarPose, type SafetyCarPose } from '../render/view.ts';
import { changed, PRESETS, type Graphics, type Preset, type Quality } from '../render/graphics.ts';
import type { SafetyCarAssets } from '../render/safety-car/safety-car.ts';
import type { CarAssets } from '../render/scene/car.ts';
import type { NetClient, NetStatus } from '../net/client.ts';
import type { RemoteSession, OrderKey } from '../net/session.ts';
import type { RoomState } from '../net/protocol.ts';
import { FixedLoop } from '../sim/loop.ts';
import { CAR, STEPS_PER_SECOND, type Tempo } from '../sim/params.ts';
import type { Retired } from '../sim/burst.ts';
import { LIGHTS_OUT_STEP, type Race } from '../sim/race.ts';
import { record as recordRace, refusal } from '../sim/replay.ts';
import { RaceSession, type CommandResult } from '../sim/session.ts';
import {
  lapsOn,
  DEFAULT_SETUP,
  driver,
  DRIVERS,
  PLAYER_PLACE,
  CAR_CHOICES,
  PLAYER_ID,
  setupConfig,
  skyFor,
  withPlace,
  startTyre,
  withTyres,
  type RaceSetup,
} from '../sim/setup.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';
import type { Choice } from '../sim/battle/driver.ts';
import { NOTEBOOK, type Decision as Thought } from '../sim/battle/skills.ts';
import { newSeed } from '../seed.ts';
import { wingBroken, type Damage } from '../sim/damage.ts';
import { damageView, type DamageView } from './damage-view.ts';
import { energyView, type EnergyView } from './energy-view.ts';
import type { DrsView } from '../sim/drs.ts';
import type { Outcome, PassKind } from '../rules/stewards.ts';
import type { Gap } from '../sim/timing.ts';
import { cleanName } from '../net/protocol.ts';
import { getTrack, trackInfo, type LaneId, type Track, type TrackInfo } from '../sim/track.ts';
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
import { introAt, type IntroStage } from '../render/broadcast/intro.ts';
import { ANGLES, type Angle } from '../render/broadcast/angles.ts';
import { Director } from './broadcast/director.ts';
import { ReplayPlayer, RATES, type Rate, type ReplaySource } from './replay/player.ts';
import { findReplay, keepReplay } from './replay/store.ts';
import { replayView, type ReplayView } from './replay/view.ts';
import type { Highlight } from './replay/moments.ts';
import {
  BlackBox,
  WreckLog,
  caughtErrors,
  hardware,
  picture,
  reportName,
  reportZip,
  type Caught,
} from './bug-report.ts';
import { CHECK_SEED, checkup, type CheckScene, type CheckState } from './checkup.ts';
import { controlView, type ControlView } from './control-view.ts';
import { Motion } from './poses.ts';
import { mapView, SectorLog, type MapView } from './map-view.ts';
import { pitLive, pitView, planWith, type PitView } from './pit-view.ts';
import type { Outlook } from '../sim/pit/plan.ts';
import type { SkyStart } from '../sim/weather.ts';
import { pending, tracksideFacts } from './trackside.ts';
import { skipToTrial, trial, type TrialId } from '../sim/pit/trials.ts';
import type { Compound, PitRecord, Tyres } from '../sim/pit/state.ts';
import { cardFor, messageFor, nextMessage, type Message, type StewardCard } from './messages.ts';
import { NoticeBoard, yellowView, type Notice, type YellowView } from './notices.ts';
import { Drive } from '../audio/drive.ts';
import { Radio, type Caption, type RadioFacts, type RadioNote } from '../audio/radio.ts';
import { GameSound, type SoundSettings } from '../audio/sound.ts';
import { peopleFrom, type Looks, type People } from './people.ts';
import { radioFacts } from './radio-facts.ts';
import { strategyTip, type Tip } from './tip.ts';
import { weatherView, type WeatherView } from './weather-view.ts';
import { gapTrends, type Trends } from './trend.ts';
import { tyreView, type TyreView } from './tyres.ts';
import { addLivery, readLiveries, readNick, removeLivery, saveLiveries, saveNick, type Livery } from './garage.ts';
import { addRecord, readHistory, recordOf, saveHistory, type RaceRecord, type RecordContext } from './history.ts';
import { canConnect, clientOf, lastRoom, linkOf, setActive, setLastRoom, type Invitation } from './invitation.ts';
import { actionOf, readKeys, saveKeys, type Action, type Keys } from './keys.ts';
import { readPrefs, savePrefs, type Prefs } from './prefs.ts';
import { readProfile, writeProfile } from './profile-file.ts';
import { allowed, routeOf, type Route } from './route.ts';
import {
  carsIn,
  closeSeason,
  newSeason,
  nextRound,
  readCareer,
  saveCareer,
  withResult,
  withSprint,
  type Career,
  type SeasonPlan,
} from './season.ts';
import { graphicsNow, hasOwn, readBefore, readChoice, saveBefore, saveChoice, type GraphicsChoice } from './quality.ts';
import { newId, save } from './storage.ts';
import { sessionView, type SessionView } from './session-view.ts';
import { readWeekend, saveWeekend } from './weekend-store.ts';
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
  sessionsOf,
  withSession,
  type LiveSession,
  type SessionPlan,
  type Weekend,
  type WeekendInfo,
} from '../weekend/weekend.ts';
import { adviceFor } from '../weekend/briefing.ts';
import type { RunOrder } from '../sim/quali.ts';
import { buildText } from '../version.ts';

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

/** Odpowiedź wyścigu na ostatnie polecenie gracza, widoczna przez chwilę na przycisku. */
export interface Answer {
  readonly key: OrderKey;
  readonly ok: boolean;
}

/**
 * Wskazania z kokpitu. Prędkość i hamowanie pochodzą z symulacji, a bieg, obroty i gaz są z nich odtworzone tą samą
 * skrzynią biegów, którą słychać w silniku.
 */
export interface Telemetry {
  readonly gear: number;
  readonly rpm: number;
  readonly throttle: number;
  readonly brake: number;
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

export interface PodiumRow {
  readonly id: string;
  readonly name: string;
  readonly team: string;
  readonly color: string;
  /** Czas z karami (s). */
  readonly time: number;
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
  /** Trening albo kwalifikacje na ekranie. Null w wyścigu. */
  readonly session: SessionView | null;
  /** Sesja weekendu, która trwa. Null w szybkim wyścigu i w menu. */
  readonly stage: SessionPlan | null;
  /** Rozpoczęty weekend solo albo pokoju. */
  readonly weekend: WeekendInfo | null;
  /** Dlaczego zapisanego weekendu nie da się wznowić. */
  readonly weekendProblem: string | null;
  /** Runda sezonu, do której gracz się szykuje albo którą jedzie. */
  readonly round: number | null;
  /** Opony, na których chcę ruszyć. */
  readonly startTyre: Compound;
  /** Pole, z którego ruszam w grze solo (od 1). */
  readonly startPlace: number;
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
  /** Zmienna pogoda i rada inżyniera albo null, gdy warunki są stałe. */
  readonly weather: WeatherView | null;
  /** Prognoza najbliższego wyścigu przed startem, gdy pogoda ma się zmieniać. */
  readonly forecast: SkyStart | null;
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
  readonly yellowHere: YellowView | null;
  /** Dane minimapy: strefy DRS, aleja, miejsce powrotu z boksu i czasy sektorów. */
  readonly map: MapView;
  /** Neutralizacja: VSC, Safety Car albo świeża zielona flaga po nich. */
  readonly control: ControlView | null;
  readonly giveBack: GiveBack | null;
  readonly card: StewardCard | null;
  readonly decisions: readonly Decision[];
  readonly defence: Defence;
  readonly answer: Answer | null;
  readonly telemetry: Telemetry;
  /** Czy i jak szybko zmienia się odstęp do sąsiadów. */
  readonly trends: Trends;
  /** Boksy albo null, gdy tor nie ma alei. */
  readonly pit: PitView | null;
  /** Włączone filmowe ujęcia postoju. */
  readonly pitFilm: boolean;
  /** Trwająca próba postoju. */
  readonly trial: TrialId | null;
  /** Ostatni komunikat o walce gracza albo null, gdy już zniknął. */
  readonly message: Message | null;
  /** Ważny komunikat jazdy: wypadek, służby, DRS, pogoda. */
  readonly notice: Notice | null;
  /** Napis tego, co właśnie słychać przez radio. */
  readonly radio: Caption | null;
  /** Ostatnie wiadomości z radia, od najnowszej, i czy najnowszą można jeszcze powtórzyć. */
  readonly radioLog: readonly RadioNote[];
  readonly radioAgain: boolean;
  readonly time: number;
  readonly lights: number;
  /** Sekundy od zgaśnięcia świateł, do krótkiego napisu „Start”. */
  readonly sinceStart: number;
  readonly phase: 'countdown' | 'racing' | 'finished';
  readonly rows: readonly CarRow[];
  readonly follow: string;
  readonly shot: Shot;
  /** Wybrana kamera transmisyjna i to, czy wybiera ją reżyser. */
  readonly angle: Angle;
  readonly director: boolean;
  /** Prezentacja przed startem: część i kierowca w kadrze. live: rewanż przez sieć, w którym wyścig już odlicza. */
  readonly intro: {
    readonly stage: IntroStage['stage'];
    readonly driver: string | null;
    readonly live: boolean;
  } | null;
  /** Mój obraz jest gotowy do startu, a serwer czeka jeszcze na innych graczy. */
  readonly held: boolean;
  readonly podium: { readonly rows: readonly PodiumRow[] } | null;
  /** Klasyfikacja jest już ostateczna, więc można pokazać podium. */
  readonly canPodium: boolean;
  /** Oglądana powtórka albo null. */
  readonly replay: ReplayView | null;
  /** Dlaczego nie da się otworzyć powtórki pokazywanego wyniku albo null, gdy można. */
  readonly noReplay: string | null;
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
/** W powtórce kamera zostaje tyle sekund przy miejscu, z którego służby zabrały auto. */
const AFTER_SERVICES = 5.5;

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
/** Tyle razy szybciej płynie czas, gdy gracz czeka w garażu. */
const HURRY = 8;
/** Ile ms przycisk pokazuje, że polecenie zostało przyjęte albo odrzucone. */
const ANSWER_SHOWN = { yes: 1300, no: 2600 } as const;
/** Odmowa z wyścigu dotyczy ostatniego polecenia gracza, jeśli przyszła najwyżej tyle ms po nim. */
const ANSWER_WAIT = 5000;
const REFUSED: Readonly<Partial<Record<EventKind, OrderKey>>> = {
  refused: 'defend',
  'boost-refused': 'boost',
  'drs-refused': 'drs',
  'pit-refused': 'pit',
};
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
/** Tyle milisekund w jednej klatce gra poświęca na przygotowanie powtórki; pasek postępu nadal się rusza. */
const REPLAY_PIECE = 24;
/** Po tylu sekundach podium samo ustępuje wynikom. */
const PODIUM_TIME = 14;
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
/** Tyle ostatnich decyzji trafia do skopiowanej diagnostyki. */
const THOUGHTS_KEPT = 200;
/** To, od czego zależy wygląd toru za menu. */
type Conditions = Pick<RaceSetup, 'track' | 'cars' | 'timeOfDay' | 'weather'>;
const placeOf = ({
  track,
  cars,
  timeOfDay,
  weather,
}: Conditions): { -readonly [K in keyof Conditions]: Conditions[K] } => ({
  track,
  cars,
  timeOfDay,
  weather,
});
const samePlace = (a: Conditions, b: Conditions): boolean =>
  a.track === b.track && a.cars === b.cars && a.timeOfDay === b.timeOfDay && a.weather === b.weather;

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
  /** Weekend solo, przerwana część jego sesji i sesja, która jest teraz na ekranie. */
  private weekend: Weekend | null = null;
  private half: LiveSession | null = null;
  private stage: SessionPlan | null = null;
  private weekendProblem: string | null = null;
  /** Wynik tej sesji jest już zapisany, a przerwa tej części ma już swój zapis. */
  private closed = false;
  private savedPart = -1;
  /** Null: opony podpowiedziane do toru i dystansu. */
  private startTyre: Compound | null = null;
  private startPlace = PLAYER_PLACE;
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
  /** Co naprawdę działa w obrazie, dla panelu deweloperskiego. */
  get picture(): string {
    return this.view?.working ?? 'poza wyścigiem';
  }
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
  private readonly motion = new Motion();
  private screen: Screen = 'start';
  private setup = DEFAULT_SETUP;
  private readonly sectorLog = new SectorLog();
  private trial: TrialId | null = null;
  private pitFilm = readFilm();
  private asked: { key: OrderKey; at: number } | null = null;
  private answered: (Answer & { at: number }) | null = null;
  /** Skrzynia biegów do telemetrii: osobna od dźwięku, który bywa wyłączony i zależy od kamery. */
  private cockpit = new Drive();
  private ask: { lap: number; compound: Compound; until: number } | null = null;
  private drsMode = readDrsMode();
  private message: Message | null = null;
  private readonly notices = new NoticeBoard();
  private card: StewardCard | null = null;
  /** Ile zdarzeń wyścigu zostało już przejrzanych i ile razy kto wyprzedził. */
  private eventsRead = 0;
  private passes = new Map<string, number>();
  private follow = PLAYER_ID;
  private angle: Angle = 'heli';
  private directing = false;
  private intro: { t: number; readonly live: boolean } | null = null;
  private podium: { t: number; readonly rows: readonly PodiumRow[] } | null = null;
  private podiumSeen = false;
  private readonly director = new Director();
  private replay: ReplayPlayer | null = null;
  private hud = true;
  private results = false;
  private watching = false;
  private diagnostics = false;
  private readonly blackBox = new BlackBox();
  private readonly wreckLog = new WreckLog();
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
    const { saved, problem } = readWeekend();
    this.weekend = saved?.weekend ?? null;
    this.half = saved?.live ?? null;
    this.weekendProblem = problem;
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
    this.setup = fitFormat({ ...next, laps: lapsOn(next.track, next.laps) });
    this.publish();
  }
  /** Zasady najbliższego wyścigu solo: runda sezonu ma stałe, a szybki wyścig te, które wybrał gracz. */
  private get plan(): RaceSetup {
    if (this.weekend && (this.stage || this.route === 'weekend')) return this.weekend.setup;
    const { season } = this.career;
    const round = this.round === null ? undefined : season?.rounds[this.round];
    if (!season || !round) return this.setup;
    const { track, timeOfDay, weather } = round;
    const { format = 'race', practice = false } = season;
    return fitFormat({
      ...{ ...DEFAULT_SETUP, format, practice, cars: carsIn(season), track, timeOfDay, weather },
      laps: lapsOn(track, season.laps),
    });
  }
  /** Ziarno pogody najbliższego wyścigu solo: losuje się wcześniej, żeby prognoza przed startem dotyczyła tego wyścigu. */
  private skyLuck: number | null = null;
  private get skySeed(): number {
    return (this.skyLuck ??= newSeed());
  }
  private skyShown: { key: string; sky: SkyStart } | null = null;
  private get forecast(): SkyStart | null {
    const { plan } = this;
    const { track, laps, weather, sky, format, practice } = plan;
    if (weather !== 'dynamic') return null;
    const key = `${track} ${laps} ${sky} ${format} ${practice} ${this.skySeed}`;
    if (this.skyShown?.key !== key)
      this.skyShown = {
        key,
        // przed weekendem widać prognozę jego pierwszej sesji
        sky:
          format === 'race'
            ? skyFor(track, laps, sky, this.skySeed).sky
            : forecastOf({ setup: plan, skySeed: this.skySeed }, sessionsOf(plan)[0]!)!,
      };
    return this.skyShown.sky;
  }

  // ---- weekend ----
  private infoShown: { weekend: Weekend; half: LiveSession | null; info: WeekendInfo } | null = null;
  /** Weekend do pokazania: w pokoju mówi o nim serwer. */
  private get weekendInfo(): WeekendInfo | null {
    if (this.net) return this.net.room?.weekend ?? null;
    const { weekend, half } = this;
    if (!weekend) return null;
    if (this.infoShown?.weekend !== weekend || this.infoShown.half !== half)
      this.infoShown = { weekend, half, info: infoOf(weekend, half) };
    return this.infoShown.info;
  }
  private setWeekend(weekend: Weekend | null, half: LiveSession | null): void {
    this.weekend = weekend;
    this.half = half;
    this.weekendProblem = null;
    this.forgetful = !saveWeekend(weekend && { weekend, live: half });
  }
  /** Nowy weekend na ustawieniach szybkiego wyścigu albo rundy sezonu. Zastępuje niedokończony. */
  private beginWeekend(): void {
    const { season } = this.career;
    const weekend = newWeekend(newId(), this.plan, newSeed(), this.skySeed, { [PLAYER_ID]: this.ownName });
    this.skyLuck = null;
    this.setWeekend(
      this.round !== null && season ? { ...weekend, round: { season: season.id, index: this.round } } : weekend,
      null,
    );
    this.runStage();
  }
  /** Następna sesja weekendu: od początku albo od przerwanej części. */
  runStage(): void {
    if (this.net) return this.net.start();
    const { weekend } = this;
    const next = weekend && nextSession(weekend);
    if (!next || this.settling.size) return;
    this.trial = null;
    this.stage = next;
    this.round = this.career.season?.id === weekend.round?.season ? (weekend.round?.index ?? null) : null;
    this.openRace();
    this.newSession();
    this.sendDrsMode();
    if (next.kind === 'race') this.introduce(false);
    this.publish();
  }
  /** Ten sam weekend jeszcze raz: te same zasady, nowe losy. */
  againWeekend(): void {
    if (!this.weekend || this.net) return;
    this.setup = this.weekend.setup;
    this.round = null;
    this.setWeekend(null, null);
    this.beginWeekend();
  }
  /** Zamyka weekend bez reszty sesji. Punkty zapisane wcześniej w sezonie zostają. */
  dropWeekend(): void {
    if (this.net) return this.net.endWeekend();
    this.setWeekend(null, null);
    this.go('menu');
  }
  /** Trening jest nieobowiązkowy: pominięty zostaje w programie bez czasów. */
  skipPractice(): void {
    const { weekend } = this;
    const next = weekend && nextSession(weekend);
    if (!next || next.kind !== 'practice' || this.screen === 'race' || this.net) return;
    const race = new RaceSession(configOf(weekend, next, new Set([PLAYER_ID])), new Map([[LOCAL_CLIENT, PLAYER_ID]]));
    this.setWeekend(withSession(weekend, readResult(race.race, next)), null);
    this.publish();
  }
  /** Zapisuje wynik sesji, zawsze najwyżej raz i tylko w weekendzie, z którego pochodzi. */
  private closeStage(race: Race, stage: SessionPlan, id: string): void {
    if (this.weekend?.id === id) this.setWeekend(withSession(this.weekend, readResult(race, stage)), null);
  }
  /** Między częściami kwalifikacji powstaje zapis, do którego można wrócić po zamknięciu gry. */
  private saveHalf(race: Race): void {
    const part = race.session?.state.part ?? -1;
    if (this.net || !this.stage || !this.weekend || !atBreak(race) || part === this.savedPart) return;
    this.savedPart = part;
    this.setWeekend(this.weekend, liveOf(race, this.stage));
  }
  /** Polecenie w treningu i kwalifikacjach: wyjazd, zjazd, następna próba, inżynier albo koniec. */
  run(order: RunOrder): void {
    if (this.screen === 'race' && this.session.race.session) this.sendOrder({ type: 'run', ...order });
  }
  /** Czas w garażu solo może płynąć szybciej. Na własnym okrążeniu pomiarowym wraca do zwykłego. */
  hurry(on: boolean): void {
    if (!this.session.race.session) return;
    this.hurrying = on;
    this.setRate(on ? HURRY : 1);
  }
  private hurrying = false;
  private calmDown(): void {
    const { race } = this.session;
    if (!this.hurrying || !race.session) return;
    if (race.session.timed(race.cars.findIndex((c) => c.driverId === this.me))) this.hurry(false);
  }
  /** Opony podpowiadane na start najbliższego wyścigu. */
  private usualTyre(plan: RaceSetup, forecast: SkyStart | null): Compound {
    const { weekendInfo: weekend } = this;
    const next = weekend && nextSession(weekend);
    return next?.kind === 'race' ? adviceFor(weekend!, next, forecast, this.me) : startTyre(plan, forecast);
  }
  chooseTyre(compound: Compound): void {
    this.startTyre = compound;
    this.net?.setTyres(compound);
    this.publish();
  }
  /** W mniejszej stawce dalekie pole zamienia się na ostatnie, a po powrocie do większej wybór jest ten sam co przedtem. */
  private get place(): number {
    return Math.min(this.startPlace, this.plan.cars);
  }
  /** Pole startowe w grze solo. W pokoju kolejność na polach jest stała. */
  choosePlace(place: number): void {
    if (this.net || !Number.isInteger(place) || place < 1 || place > this.plan.cars) return;
    this.startPlace = place;
    this.publish();
  }
  /** Światło i pogoda tego wyścigu. */
  private get mood(): Mood {
    const { timeOfDay, weather } = this.replay?.source.recording.config ?? this.session.race.config;
    return { night: timeOfDay === 'night', rain: weather === 'rain', changing: weather === 'dynamic' };
  }
  /** Stawia na ekranie tor bieżącego wyścigu. Budowanie zajmuje chwilę, więc najpierw pojawia się napis. */
  private showTrack(): void {
    // nowy tor przerywa test komputera, a gracz dostaje swoje ustawienia, zanim zacznie się budowanie
    if (this.testing) {
      this.endTest();
      this.checked = null;
    }
    const { view, mood } = this;
    const config = this.replay?.source.recording.config;
    const track = config ? getTrack(config.trackId, config.weather === 'rain', config.laps) : this.track;
    const order = ++this.buildOrder;
    const needed = this.screen === 'race' || this.net !== null || this.replay !== null;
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
    if (this.startTyre) net.setTyres(this.startTyre);
    net.onRace = (session, fresh) => this.enterRace(session, fresh);
    net.onLobby = () => this.backToMenu(net.room?.weekend ? 'weekend' : 'lobby');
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
    this.closeReplay();
    const same = !fresh && this.screen === 'race' && this.raceNumber === session.info.race;
    this.stage = session.info.stage;
    if (this.stage) this.startTyre = null;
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
    this.notices.reset();
    this.remember();
    if (fresh) this.sendDrsMode();
    // powrót do trwającego wyścigu nie zaczyna się od prezentacji
    if (fresh && session.race.step < 60 && !session.race.session) this.introduce(!session.held);
    // karta w tle nie rysuje klatek, więc sama nie doszłaby do końca prezentacji, a reszta by czekała
    if (typeof document !== 'undefined' && document.hidden) session.place();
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
    if (to === 'weekend' && !this.net && this.weekend?.round?.season === this.career.season?.id)
      this.round = this.weekend?.round?.index ?? null;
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
    if (this.replay) {
      // przycisk Wstecz zamyka powtórkę, a wyniki zostają
      history.pushState(null, '', this.screen === 'race' ? RACE_HASH : `#${this.route}`);
      return this.closeReplay();
    }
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
    this.closeReplay();
    this.screen = 'start';
    this.panel = null;
    this.trial = null;
    this.stage = null;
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
    const { weekend } = this;
    // runda w kilku sesjach mogła się już zacząć
    const begun = weekend?.round?.season === this.career.season!.id && weekend.round.index === round;
    this.go(begun && nextSession(weekend) ? 'weekend' : 'start');
  }
  /** Ten sam tor i te same zasady co w zapisanym wyścigu. */
  repeat({ track, laps, timeOfDay, weather, rows }: RaceRecord): void {
    const cars = CAR_CHOICES.find((n) => n === rows.length) ?? this.setup.cars;
    this.prepare({ track, laps, cars, timeOfDay, weather });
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
      ...(this.stage && { session: this.stage.id === 'sprint' ? 'sprint' : 'race' }),
      ...{ me, people, humans: new Set(net ? Object.keys(names) : [me]) },
    };
  }
  /** Zapisuje skończony wyścig, zawsze najwyżej raz. Próby nie są wyścigami, więc nie trafiają do historii. */
  private keepResult(): void {
    const { race } = this.session;
    this.saveHalf(race);
    if (this.recorded || this.closed || this.trial || race.phase !== 'finished') return;
    const { stage, weekend } = this;
    if (stage && weekend && !this.net) this.closeStage(race, stage, weekend.id);
    this.closed = true;
    // trening i kwalifikacje zostają w wynikach weekendu, a do historii trafiają wyścigi
    if (!race.session) this.recorded = this.keep(race, this.context, this.round, this.career.season?.id);
  }
  private keep(race: Race, context: RecordContext, round: number | null, id: string | undefined): RaceRecord {
    const record = recordOf(race, context);
    keepReplay(record.id, { recording: recordRace(race), people: context.people, me: context.me });
    this.history = addRecord(this.history, record);
    this.forgetful = !readHistory().some((r) => r.id === record.id);
    const { season } = this.career;
    if (round !== null && season && season.id === id)
      this.setCareer({
        ...this.career,
        season: (record.session === 'sprint' ? withSprint : withResult)(season, round, record),
      });
    return record;
  }
  /** Gracz wychodzi po swojej mecie albo wypadku, a inni jeszcze jadą: gra dolicza ich do końca, żeby wynik był pełny. */
  private settle(): void {
    const { race } = this.session;
    if (this.net || this.trial || this.recorded || this.closed || !this.roundDone) return;
    const { context, round, stage, weekend } = this;
    const season = this.career.season?.id;
    const finish = (): void => {
      if (stage && weekend) this.closeStage(race, stage, weekend.id);
      if (!race.session) this.keep(race, context, round, season);
    };
    const ride = (ms: number): boolean => {
      const end = performance.now() + ms;
      while (race.phase !== 'finished' && performance.now() < end) race.advance();
      return race.phase === 'finished';
    };
    if (ride(SETTLE_NOW)) return finish();
    this.settling.add(context.id);
    const more = (): void => {
      if (this.abort.signal.aborted) return;
      if (!ride(this.screen === 'race' ? SETTLE_RACING : SETTLE_PIECE)) return void setTimeout(more, 0);
      this.settling.delete(context.id);
      finish();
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

  // ---- prezentacja przed startem i podium ----
  /** Start z menu: przed pierwszym światłem krótka prezentacja, o ile gracz jej nie wyłączył. */
  begin(): void {
    if (!this.net && this.plan.format !== 'race') return this.beginWeekend();
    this.start();
    if (!this.net) this.introduce(false);
  }
  private get ceremonies(): boolean {
    return this.prefs.show && !this.prefs.calm;
  }
  private introduce(live: boolean): void {
    if (this.ceremonies && this.view) this.intro = { t: 0, live };
    this.publish();
  }
  skipIntro(): void {
    if (!this.intro) return;
    this.intro = null;
    this.snapCamera = true;
    this.publish();
  }
  /** Pierwsza trójka w kolejności z karami, bez aut, które odpadły. */
  private get winners(): PodiumRow[] {
    return this.session.race
      .order()
      .filter((c) => c.finishTime !== null && !c.out)
      .slice(0, 3)
      .map((c) => {
        const { name, team, look } = this.people[c.driverId]!;
        return { id: c.driverId, name, team, color: look.c1, time: c.finishTime! + c.penalty };
      });
  }
  /** Zwycięzcę wolno ogłosić dopiero, gdy wszyscy skończyli, a sędziowie zamknęli wszystkie sprawy. */
  private get canPodium(): boolean {
    const { race } = this.session;
    return (
      this.screen === 'race' && !this.trial && race.phase === 'finished' && !pending(race) && !!this.winners.length
    );
  }
  openPodium(): void {
    if (this.podium || !this.canPodium || !this.view) return;
    const rows = this.winners;
    this.podiumSeen = true;
    this.podium = { t: 0, rows };
    this.view.setPodium(
      rows.map((r) => this.people[r.id]!),
      this.track.name,
    );
    this.publish();
  }
  closePodium(): void {
    if (!this.podium) return;
    this.podium = null;
    this.view?.setPodium(null);
    this.snapCamera = true;
    this.publish();
  }

  // ---- akcje gracza ----
  start(setup: Partial<RaceSetup> = {}): void {
    if (this.net) return this.net.start();
    this.trial = this.stage = null;
    this.setup = { ...this.setup, ...setup };
    this.openRace();
    this.newSession();
    this.sendDrsMode();
    this.publish();
  }
  restart(): void {
    if (this.trial && !this.net) return this.startTrial(this.trial);
    // rozegranej rundy sezonu nie można powtórzyć, bo jej wynik już się liczy
    if ((this.round !== null || this.stage) && this.roundDone) return;
    if (!this.stage || this.net) return this.start();
    // sesja weekendu zaczyna się od nowa z tymi samymi losami: pogoda i forma rywali zostają
    if (this.weekend) this.setWeekend(this.weekend, null);
    this.runStage();
  }
  /** Gracz ma już swój wynik: meta, wypadek albo koniec udziału w kwalifikacjach. */
  private get roundDone(): boolean {
    const { race } = this.session;
    const { finishTime, out } = race.car(this.me);
    const i = race.cars.findIndex((c) => c.driverId === this.me);
    const { session } = race;
    const waiting =
      session?.rules.kind === 'quali' && (!session.active(i) || session.state.runners[i]!.stage === 'done');
    return (
      finishTime !== null || (out !== null && !session) || waiting || (session !== null && race.phase === 'finished')
    );
  }
  /** Próba postoju: gotowe ustawienie aut kilkanaście sekund przed ostatnią chwilą na wezwanie. */
  startTrial(id: TrialId): void {
    const found = trial(id);
    if (this.net || !found) return;
    this.trial = id;
    this.stage = null;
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
    this.backToMenu(this.stage ? 'weekend' : this.round === null ? 'menu' : 'sezon');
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
   * i czeka na drugie naciśnięcie. Przy przyjętym wezwaniu zmienia opony. Podane okrążenie gracz wybrał w panelu
   * strategii, więc nie trzeba o nie pytać.
   */
  box(compound?: Compound, onLap?: number): void {
    if (this.screen !== 'race') return;
    if (this.session.race.session) return this.boxOrGo(compound);
    const view = pitView(this.session.race, this.me, null, this.tyres(), this.wing);
    if (!view?.forecast) return;
    if (view.blocked) return this.refuse(`Bez zjazdu: ${view.blocked}`);
    if (compound && onLap !== undefined) {
      const { order } = view;
      this.ask = null;
      if (order?.compound === compound && order.lap === onLap && !order.penalty) return;
      return this.sendOrder({ type: 'pit', compound, lap: Math.max(onLap, view.earliest), ...this.wingOrder() });
    }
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
  /** W treningu i kwalifikacjach ten sam przycisk wypuszcza auto z garażu, a na torze wzywa je z powrotem. */
  private boxOrGo(compound?: Compound): void {
    const { mine } = sessionView(this.session.race, this.me)!;
    if (mine.stage === 'garage') this.run({ run: 'go', compound: compound ?? mine.chosen ?? mine.advised });
    else this.run({ run: 'box' });
  }
  /** Co stanie się z resztą wyścigu, gdyby zjechać na końcu tego okrążenia po te opony. Tylko podgląd w panelu strategii. */
  outlookFor(compound: Compound, lap: number): Outlook | null {
    const { race } = this.session;
    const { tyres, distance, lap: now } = race.car(this.me);
    const car = { tyres, distance: Math.max(0, distance), lap: now };
    return planWith(race, car, { compound, lap });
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
    // podczas powtórki żaden przycisk ani klawisz nie dotyczy trwającej sesji
    if (this.replay) return;
    const result = this.session.order(LOCAL_CLIENT, this.me, order);
    this.sound.cue(result.ok ? 'tap' : 'refused');
    if (!result.ok && this.net) this.say(result.reason);
    const key = order.type === 'tempo' ? order.tempo : order.type;
    this.asked = { key, at: performance.now() };
    this.answered = null;
    // sam wyścig wykona polecenie w następnym kroku, a w sieci potwierdza je dopiero serwer
    if (!result.ok || !this.net) this.answerTo(key, result.ok);
    this.publish();
  }
  private answerTo(key: OrderKey, ok: boolean): void {
    this.answered = { key, ok, at: performance.now() };
  }
  private answerNow(): Answer | null {
    const { answered } = this;
    if (!answered) return null;
    if (performance.now() - answered.at > ANSWER_SHOWN[answered.ok ? 'yes' : 'no']) return (this.answered = null);
    return { key: answered.key, ok: answered.ok };
  }
  private say(text: string, tone: Message['tone'] = 'bad'): void {
    this.message = { text, tone, time: this.session.race.time };
  }
  /** Gracz sam wybiera auto, więc reżyser ustępuje. */
  watch(driverId: string): void {
    this.directing = false;
    this.aim(driverId);
  }
  private aim(driverId: string): void {
    if (driverId !== this.follow) this.view?.cameraRig?.retarget();
    this.follow = driverId;
    this.setShot('own');
    this.publish();
  }
  /** Jeden przycisk przywraca własny bolid i zwykłą kamerę. */
  backToMe(): void {
    this.angle = 'heli';
    this.watch(this.replay?.source.me ?? this.me);
  }

  // ---- kamery transmisyjne i reżyser ----
  setAngle(angle: Angle): void {
    if (this.intro) this.intro = null;
    this.directing = false;
    this.angle = angle;
    if (this.shot !== 'own') this.setShot('own');
    this.publish();
  }
  nextAngle(): void {
    this.setAngle(ANGLES[(ANGLES.indexOf(this.angle) + 1) % ANGLES.length]!);
  }
  /** Reżyser działa tylko po włączeniu przez gracza. Wyłączony zostawia ostatnie auto i ujęcie. */
  setDirector(on: boolean): void {
    this.directing = on;
    if (on) {
      this.director.reset(this.follow);
      if (this.shot !== 'own') this.setShot('own');
    }
    this.publish();
  }
  private letDirect(race: Race, dt: number): void {
    if (!this.directing || race.phase === 'countdown') return;
    const { view } = this;
    const { follow, angle } = this.director.update(race, dt, this.prefs.calm, (a, car) => !view || view.sees(a, car));
    if (follow !== this.follow) this.aim(follow);
    this.angle = angle;
  }

  // ---- powtórka ----
  /** Zapis pokazywanego wyniku: z właśnie skończonego wyścigu albo z historii. */
  private replaySource(): { source: ReplaySource | null; why: string | null } {
    if (this.screen === 'race') {
      const { race } = this.session;
      if (race.phase !== 'finished') return { source: null, why: 'Powtórka będzie gotowa, gdy wszyscy skończą.' };
      const { people, me } = this;
      const recording = recordRace(race);
      return { source: { recording, people, me }, why: refusal(recording) };
    }
    const record = this.viewed ?? this.history[0];
    if (this.net || !record) return { source: null, why: 'Powtórkę otworzysz po wyjściu z pokoju.' };
    return findReplay(record.id);
  }
  /** Powód braku powtórki zależy od wyniku na ekranie, a zapis czyta się z pamięci, więc odpowiedź czeka gotowa. */
  private replayAsked = { key: '', why: null as string | null };
  private noReplay(): string | null {
    const live = this.screen === 'race';
    if (!live && this.route !== 'wyniki') return null;
    const { race } = this.session;
    const key = live ? `${this.raceId} ${this.raceNumber} ${race.phase}` : `${(this.viewed ?? this.history[0])?.id}`;
    if (live && race.phase !== 'finished') return 'Powtórka będzie gotowa, gdy wszyscy skończą.';
    if (this.replayAsked.key !== key) this.replayAsked = { key, why: this.replaySource().why };
    return this.replayAsked.why;
  }
  /** Otwiera powtórkę. Wyścig na serwerze i jego wynik zostają nietknięte. */
  openReplay(): void {
    if (this.replay || this.podium) return;
    const { source, why } = this.replaySource();
    if (!source || why) return;
    this.replay = new ReplayPlayer(source);
    this.directing = false;
    this.angle = 'heli';
    this.follow = source.me;
    this.setShot('own');
    this.view?.showroom.show(false);
    this.view?.setPeople(source.me, source.people);
    this.showTrack();
    this.publish();
  }
  closeReplay(): void {
    if (!this.replay) return;
    this.replay = null;
    this.directing = false;
    this.angle = 'heli';
    this.follow = this.me;
    this.view?.playTrail(null);
    this.setPlayer(this.me, this.names);
    this.showDrs();
    this.showTrack();
    this.snapCamera = true;
    this.sound.rest(true);
    this.publish();
  }
  toggleReplay(): void {
    this.replay?.toggle();
    this.publish();
  }
  seekReplay(step: number): void {
    if (!this.replay?.race) return;
    this.replay.only = false;
    this.replay.seek(step);
    this.publish();
  }
  skipReplay(seconds: number): void {
    if (!this.replay?.race) return;
    this.replay.skip(seconds);
    this.publish();
  }
  setReplayRate(rate: Rate): void {
    if (this.replay) this.replay.rate = rate;
    this.publish();
  }
  /** Otwiera ważną chwilę i ustawia kamerę na jej bohaterze, o ile nie prowadzi jej reżyser. */
  openMoment(moment: Highlight): void {
    if (!this.replay?.race) return;
    this.replay.open(moment);
    if (moment.who && !this.directing) this.aim(moment.who);
    // pracę służb najlepiej widać z kamery przy torze
    if (moment.kind === 'services' && !this.directing) this.angle = 'side';
    this.publish();
  }
  /** Same ważne chwile po kolei, z reżyserem. */
  playMoments(on: boolean): void {
    const { replay } = this;
    if (!replay?.race) return;
    replay.only = on;
    const first = replay.tape.moments[0];
    if (on && first) {
      if (!replay.moment) replay.open(replay.tape.moments.find((m) => m.from >= replay.step) ?? first);
      replay.playing = true;
      this.setDirector(true);
    }
    this.publish();
  }

  /** Klatka powtórki: własny wyścig i zegar odtwarzacza. Trwająca sesja nie bierze w tym udziału. */
  private playReplay(player: ReplayPlayer, seconds: number, dt: number): void {
    if (this.building) return void this.sound.rest(true);
    if (!player.race) {
      player.prepare(REPLAY_PIECE);
      if (player.race) this.view?.playTrail(player.tape.trail, player.tape.last);
      if (player.race) this.showDrs();
      return void this.sound.rest(true);
    }
    const before = player.step;
    const events = this.caught ? [] : player.advance(seconds);
    const race = player.race;
    // przewinięcie albo następna chwila z listy: reżyser zaczyna od nowa
    if (player.cut) {
      this.snapCamera = true;
      this.director.reset(this.follow);
      const { moment } = player;
      if (player.only && moment?.who && player.step !== before) this.aim(moment.who);
      player.cut = false;
    }
    const moving = player.playing && !this.caught;
    this.letDirect(race, moving ? dt : 0);
    if (!this.view) return;
    this.draw(dt);
    for (const e of events) this.effects(e);
    // zwolniony i przyspieszony silnik brzmi fałszywie, więc dźwięk jest tylko w zwykłym tempie
    const quiet = !moving || player.rate !== 1;
    this.sound.rest(quiet);
    if (quiet) return;
    const start = { revs: race.phase === 'countdown' ? Math.max(0, race.lights - 2) / 3 : 0, garage: false };
    const scene = this.view.heard(player.poses(), player.safety(), this.follow, start);
    if (scene) this.sound.frame(scene, dt);
  }
  private setShot(shot: Shot): void {
    this.shot = shot;
    this.view?.cameraRig?.setShot(shot);
  }
  toggleShot(): void {
    if (this.shot === 'own') {
      this.directing = false;
      this.setShot('full');
      this.publish();
      return;
    }
    // z całego toru wraca się zawsze do swojego auta, a po mecie do aut, które jeszcze walczą
    this.watch(this.watching || this.replay ? this.follow : this.me);
  }
  private get inGarage(): boolean {
    return this.screen === 'start' && this.route === 'garaz';
  }
  zoom(factor: number): void {
    if (this.inGarage) this.view?.showroom.zoomBy(factor);
    else this.view?.zoomBy(factor);
  }
  toggleHud(): void {
    this.hud = !this.hud;
    this.publish();
  }
  /** Prosty albo zaawansowany HUD. Zmienia tylko to, co widać: poleceń, zjazdu ani kamery nie rusza. */
  toggleDetail(): void {
    this.setPrefs({ advanced: !this.prefs.advanced });
  }
  /** Jeszcze raz ostatnia wiadomość z radia, dopóki jest prawdziwa. */
  repeatRadio(): void {
    this.radio.repeat();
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
        // oś czasu wraków i to, czy zabrane auto naprawdę zniknęło z ekranu
        wraki: racing ? this.wreckLog.of(race).map((w) => ({ ...w, ...this.view?.onScreen(w.auto) })) : [],
      },
      recording: racing ? recordRace(race) : null,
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
    return (
      this.view !== null &&
      this.screen === 'start' &&
      !this.net &&
      !this.settling.size &&
      !this.inGarage &&
      !this.replay &&
      !this.podium
    );
  }
  /** Krótki test: rysuje bolidy w dwóch scenach, schowane za menu, i proponuje profil. Niczego sam nie zmienia. */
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
    const own = { session: race, loop: new FixedLoop(() => {}), motion: new Motion() };
    const stage = { ...own, screen: 'race' as const, follow: this.me };
    const { timeOfDay, weather } = scene.setup;
    // chwila oddechu, żeby menu zdążyło pokazać, co się teraz mierzy
    await pause(60);
    if (!current()) return null;
    view.setGraphics(PRESETS[preset]);
    const mood = { night: timeOfDay === 'night', rain: weather === 'rain', changing: weather === 'dynamic' };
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
      // wejście do garażu też przerywa test, bo tam rysuje się bolid gracza
      if (!current() || !this.testable) return null;
    }
    return times;
  }
  /** Rysuje klatkę innego wyścigu i od razu oddaje wszystko, co należy do gry. Między tymi krokami nic innego nie działa. */
  private drawOther(
    stage: { session: Session; loop: Loop; screen: Screen; follow: string; motion: Motion },
    race: { advance: () => void },
  ): void {
    const { session, loop, screen, follow, motion, angle } = this;
    Object.assign(this, stage, { angle: 'heli' });
    try {
      this.motion.remember(this.session.race);
      race.advance();
      this.draw(1 / STEPS_PER_SECOND);
    } finally {
      Object.assign(this, { session, loop, screen, follow, motion, angle });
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
        gra: `Formula Pitwall, ${buildText}`,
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
        zapis: recordRace(race),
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
    const chosen = { [PLAYER_ID]: this.startTyre ?? startTyre(this.plan, this.forecast) };
    const sky = this.plan.weather === 'dynamic' ? this.skySeed : 0;
    const grid = withPlace(setupConfig(this.plan, newSeed(), undefined, sky), PLAYER_ID, this.place);
    // następny wyścig dostaje własną pogodę
    this.skyLuck = null;
    const config = (this.trial && trial(this.trial)?.config) || withTyres(grid, chosen);
    this.raceId = newId();
    this.recorded = null;
    this.closed = this.hurrying = false;
    this.savedPart = -1;
    const seats = new Map([[LOCAL_CLIENT, PLAYER_ID]]);
    const { stage, weekend, half } = this;
    if (stage && weekend) {
      this.raceId = `${weekend.id}-${stage.id}`;
      const going = half?.id === stage.id ? half : null;
      const own = configOf(weekend, stage, new Set([PLAYER_ID]));
      const tyre = this.startTyre ?? adviceFor(weekend, stage, forecastOf(weekend, stage), PLAYER_ID);
      this.session = new RaceSession(
        going || stage.kind !== 'race' ? own : withTyres(own, { [PLAYER_ID]: tyre }),
        seats,
        going?.saved,
      );
      this.savedPart = going?.saved.session?.part ?? -1;
      // każdy wyścig weekendu ma inny dystans i pogodę, więc wybór opon dotyczy tylko najbliższego
      if (stage.kind === 'race') this.startTyre = null;
    } else this.session = new RaceSession(config, seats);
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
    const { config, drs } = this.replay?.race ?? this.session.race;
    this.view?.setDrs(drsIn(config) === 'off' ? [] : drs.zones);
  }

  /** Nowy wyścig zaczyna się od kamery przy moim aucie, z panelami i bez starych komunikatów. */
  private resetRaceView(): void {
    this.follow = this.me;
    this.angle = 'heli';
    this.directing = false;
    this.intro = null;
    this.podiumSeen = false;
    this.closePodium();
    this.results = this.watching = false;
    this.message = this.card = null;
    this.notices.reset();
    this.eventsRead = 0;
    this.passes.clear();
    this.radio.reset();
    this.cockpit = new Drive();
    this.asked = this.answered = null;
    this.hud = true;
    this.setShot(this.prefs.shot);
    this.showDrs();
    this.snapCamera = true;
    this.frames = [];
  }

  private remember(): void {
    this.motion.remember(this.session.race);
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
    const live = this.screen === 'race' || this.net !== null || this.diagnostics || this.replay !== null;
    if (live && now - this.published > 100) {
      this.published = now;
      this.publish();
    }
  };

  /** Jedna klatka: tyle kroków, ile minęło czasu, i jeden obraz. Test wywołuje to bez pętli przeglądarki. */
  update(seconds: number): void {
    const dt = Math.min(seconds, 0.1);
    const { replay } = this;
    if (this.screen !== 'race') {
      if (replay) return this.playReplay(replay, seconds, dt);
      this.sound.rest(true);
      this.signals();
      if (this.inGarage) this.view?.renderStudio(this.me, dt);
      return;
    }
    // solo czeka na tor i na gracza, a w sieci czas wyznacza serwer
    const { intro } = this;
    const remote = this.net?.session ?? null;
    // w sieci na prezentację czeka serwer, a zegar słucha go dalej, żeby wszyscy ruszyli w tej samej chwili
    const waiting = this.net ? intro !== null && !intro.live : this.paused || this.building !== null || intro !== null;
    if (intro && !this.building && !this.paused) {
      intro.t += dt;
      // spóźniony gracz nie może przegapić świateł: prezentacja kończy się, gdy serwer ruszył
      const late = intro.live ? this.session.race.phase !== 'countdown' : remote !== null && !remote.held;
      if (late || !introAt(intro.t, intro.live)) this.skipIntro();
    }
    if (!this.intro && !this.building) remote?.place();
    if (!waiting || this.net) this.loop.advance(seconds);
    this.calmDown();
    this.blackBox.look(this.session.race);
    this.wreckLog.look(this.session.race);
    this.sectorLog.read(this.session.race.car(this.me), `${this.net?.session?.info.race ?? 'solo'}`);
    this.readEvents();
    if (!waiting) {
      this.radio.update(this.radioNow(), Math.min(seconds, 0.25));
      const { speed, acceleration } = this.session.race.car(this.me);
      this.cockpit.update(speed, acceleration, dt * this.rate, this.beforeStart().revs);
    }
    this.showEnding();
    this.keepResult();
    if (replay) return this.playReplay(replay, seconds, dt);
    if (this.podium) return this.showPodium(dt);
    this.letDirect(this.session.race, waiting ? 0 : dt);
    this.sound.rest(waiting);
    // stary tor nie pasuje do położeń aut z nowego
    if (!this.view || this.building) return;
    this.draw(waiting ? 0 : dt);
    this.signals();
    const scene = this.view.heard(this.poses(), this.safetyPose(), this.follow, this.beforeStart());
    if (scene) this.sound.frame(scene, dt);
  }

  private showPodium(dt: number): void {
    this.podium!.t += dt;
    this.sound.rest(true);
    this.view?.renderPodium(dt);
    if (this.podium!.t > PODIUM_TIME) this.closePodium();
  }

  /** Jeden obraz wyścigu. */
  private draw(dt: number): void {
    const { view } = this;
    if (!view) return;
    const { replay } = this;
    if (replay && !replay.race) return;
    const race = replay?.race ?? this.session.race;
    const poses = replay ? replay.poses() : this.poses();
    const safetyCar = replay ? replay.safety() : this.safetyPose();
    // Safety Car zjechał: kamera wraca do auta gracza
    if (this.follow === SAFETY_CAR_ID && (!safetyCar || safetyCar.parked)) this.backToMe();
    this.leaveCleared(race, replay?.source.me ?? this.me, replay ? AFTER_SERVICES : 0);
    view.setFacts(
      tracksideFacts(race, replay?.source.people ?? this.people, this.follow, !replay && this.screen !== 'race'),
    );
    view.setSky(race.skyView);
    view.film = this.pitFilm && !this.prefs.calm;
    view.angle = this.angle;
    view.intro = this.intro && !replay ? introAt(this.intro.t, this.intro.live) : null;
    view.staged = !replay && this.screen === 'race' && race.config.scenario === 'crash';
    // dym, woda i iskry płyną w tempie powtórki i stoją razem z nią
    const speed = replay ? (replay.playing ? replay.rate : 0) : this.screen === 'race' ? this.rate : 0;
    view.render(poses, safetyCar, this.follow, dt, dt * speed, this.snapCamera);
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
    if (race.session) return void (this.results ||= race.phase === 'finished');
    const { finishTime, out } = race.car(this.me);
    const finished = finishTime ?? out?.at ?? null;
    if (finished === null || this.results) return;
    if (race.phase === 'finished') {
      const last = Math.max(...race.cars.map((c) => c.finishTime ?? c.out?.at ?? 0));
      if (race.time <= last + 1.5) return;
      this.results = true;
      if (this.ceremonies && !this.podiumSeen) this.openPodium();
    } else if (!this.watching && race.time > finished + (out ? AFTER_CRASH : AFTER_FINISH)) this.watchRacing();
  }

  /** Kieruje kamerę na pierwsze auto, które jeszcze nie minęło mety. */
  private watchRacing(): void {
    this.watching = true;
    const racing = this.session.race.order().find((c) => c.finishTime === null && !c.out);
    if (racing && !this.directing) this.watch(racing.driverId);
  }
  /** Służby zabrały oglądane auto: kamera wraca do gracza, a gdy to jego auto, pokazuje najlepszego z pozostałych. */
  private leaveCleared(race: Race, own: string, linger: number): void {
    if (this.directing || !race.cars.some((c) => c.driverId === this.follow && c.out?.cleared)) return;
    // w powtórce widać jeszcze odjazd wozu, a na żywo gracz od razu wraca do swojego auta
    const gone = race.events.findLast((e) => e.kind === 'cleared' && e.driverId === this.follow);
    if (linger && gone && race.time - gone.time < linger) return;
    const next = race.car(own).out ? race.order().find((c) => !c.out)?.driverId : own;
    if (next) this.watch(next);
  }

  private poses(): CarPose[] {
    return this.motion.poses(this.session.race, this.loop.alpha);
  }
  private safetyPose(): SafetyCarPose | null {
    return this.motion.safety(this.session.race, this.loop.alpha);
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
    let facts: RadioFacts | null = null;
    for (; this.eventsRead < race.events.length; this.eventsRead++) {
      const e = race.events[this.eventsRead]!;
      if (e.kind === 'pass') this.passes.set(e.driverId, (this.passes.get(e.driverId) ?? 0) + 1);
      // w alei nie ma walki, więc spóźniony komunikat o ataku nie zasłania poleceń z boksu
      const quiet = BATTLE_NEWS.has(e.kind) && race.car(this.me).pit !== null;
      if (!quiet) this.message = nextMessage(this.message, e, messageFor(e, this.me, code, this.positionOf(this.me)));
      this.notices.event(e, race, this.me, code);
      this.card = cardFor(e, this.me, code) ?? this.card;
      const refused = e.driverId === this.me ? REFUSED[e.kind] : undefined;
      const { asked } = this;
      if (refused && asked && performance.now() - asked.at < ANSWER_WAIT && race.time - e.time < 1)
        if (asked.key === refused || (refused === 'pit' && asked.key === 'serve')) this.answerTo(asked.key, false);
      // radio samo wybiera to, co dotyczy gracza, także zjazdy i wypadki, które widać z jego auta
      if (race.time - e.time < 1) this.radio.event(e, (facts ??= this.radioNow()));
      // po powrocie do gry rejestr zaczyna się od początku, a stare zderzenia nie mają już iskrzyć
      if (race.time - e.time < 0.5 && !this.replay) this.effects(e);
    }
    if (this.screen === 'race') this.notices.look(race, this.me, code);
    if (this.message && race.time - this.message.time > MESSAGE_TIME) this.message = null;
    if (this.card && race.time - this.card.time > CARD_TIME) this.card = null;
  }
  /** Iskry, odłamki i odgłos zderzenia, zawsze raz na zdarzenie. */
  private effects(e: RaceEvent): void {
    if (e.kind === 'contact' && e.rivalId) {
      this.view?.contact(e.driverId, e.rivalId, e.lead);
      if (!this.replay || this.replay.rate === 1)
        this.sound.hit(e.lead / 3, this.follow === e.driverId || this.follow === e.rivalId);
    }
    this.wreckage(e);
  }
  /** Iskry od bariery i odłamki. Obraz tylko powtarza zdarzenia z symulacji. */
  private wreckage({ kind, driverId, lead, reason }: RaceEvent): void {
    if (kind === 'wall') this.view?.scrape(driverId, lead);
    if (kind !== 'damage') return;
    const [part = '', side, grade] = reason.split('|');
    if (part !== 'arm' && (grade === 'medium' || grade === 'serious'))
      this.view?.shed(
        driverId,
        part,
        Number(side),
        (this.replay?.source.people ?? this.people)[driverId]!.look.c1,
        grade === 'serious',
      );
  }
  private radioNow(): RadioFacts {
    return radioFacts(this.session.race, this.me, this.people, this.tip(), this.hurt(), this.weather());
  }
  /** Pogoda oczami gracza, liczona najwyżej co pół sekundy wyścigu. */
  private weatherShown: { race: Race; key: string; view: WeatherView | null } | null = null;
  private weather(): WeatherView | null {
    const { race } = this.session;
    if (!race.water) return null;
    const { box, pit, tyres } = race.car(this.me);
    const key = `${this.me} ${tyres.set} ${box?.lap} ${box?.compound} ${pit?.phase} ${Math.floor(race.step / 30)}`;
    const old = this.weatherShown?.race === race ? this.weatherShown : null;
    if (old?.key !== key)
      this.weatherShown = { race, key, view: weatherView(race, race.car(this.me), old?.view ?? null) };
    return this.weatherShown!.view;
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
    const { defendUntil, guarding, burst } = race.car(this.me);
    const advice = race.defenceAdvice(this.me);
    return {
      left: defendUntil === null || !guarding ? null : Math.max(0, defendUntil - race.time),
      waiting: defendUntil !== null && !guarding,
      blocked: race.car(this.me).pit
        ? 'nie działa w alei'
        : burst
          ? 'pęknięta opona'
          : !advice
            ? 'działa w trakcie wyścigu'
            : advice.allowed
              ? null
              : advice.reason,
    };
  }

  /** Hamulec to część siły, jaką auto ma przy tej prędkości, bez samego oporu powietrza. */
  private telemetry(): Telemetry {
    const { gear, rpm, throttle, braking } = this.cockpit;
    const { speed, acceleration } = this.session.race.car(this.me);
    const slowing = -acceleration - CAR.drag * speed * speed - CAR.rolling;
    const full = CAR.brake + CAR.brakeAero * speed * speed;
    return { gear, rpm, throttle, brake: braking && speed > 0 ? Math.min(1, Math.max(0, slowing / full)) : 0 };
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
    if (session?.confirmed) {
      // odmowa z przepisów wyścigu przychodzi razem z wykonaniem i jest ważniejsza
      if (this.answered?.key !== session.confirmed) this.answerTo(session.confirmed, true);
      session.confirmed = null;
    }
    if (session?.refusal && this.screen === 'race') {
      this.say(session.refusal);
      if (this.asked) this.answerTo(this.asked.key, false);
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

  private introNow(): Snapshot['intro'] {
    const now = this.intro && introAt(this.intro.t, this.intro.live);
    if (!now) return null;
    const { grid } = this.session.race.config;
    const order = [...grid].sort((a, b) => a.slot - b.slot);
    const driver = now.stage === 'grid' ? (order[this.view?.introCar ?? 0]?.driverId ?? null) : null;
    return { stage: now.stage, driver, live: this.intro!.live };
  }

  private publish(): void {
    const { race } = this.session;
    this.readEvents();
    const order = race.order();
    const net = this.netState();
    const drs = race.drsView(this.me);
    const pit = this.pitNow();
    // w weekendzie prognoza dotyczy następnej sesji
    const forecast = net
      ? (net.room?.forecast ?? null)
      : this.route === 'weekend' || this.stage
        ? (this.weekendInfo?.forecast ?? null)
        : this.forecast;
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
      session: this.screen === 'race' ? sessionView(race, this.me) : null,
      stage: this.stage,
      weekend: this.weekendInfo,
      weekendProblem: this.weekendProblem,
      startTyre: this.startTyre ?? this.usualTyre(net?.room ?? this.plan, forecast),
      forecast,
      startPlace: this.place,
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
      laps: race.session ? 0 : race.config.laps,
      weather: this.weather(),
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
      yellowHere: yellowView(race, this.me),
      map: mapView(race, this.me, pit, this.sectorLog),
      control: controlView(race, this.me),
      giveBack: this.giveBack(),
      card: this.card,
      decisions: this.decisions(),
      defence: this.defenceState(),
      answer: this.answerNow(),
      telemetry: this.telemetry(),
      trends: gapTrends(race, this.me),
      pit,
      pitFilm: this.pitFilm,
      trial: this.trial,
      message: this.message,
      notice: this.screen === 'race' ? this.notices.current : null,
      radio: this.radio.caption,
      radioLog: this.radio.log,
      radioAgain: this.radio.repeatable,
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
      angle: this.angle,
      director: this.directing,
      intro: this.introNow(),
      held: !this.intro && !this.building && !!this.net?.session?.held,
      podium: this.podium,
      canPodium: this.canPodium,
      replay: this.replay && replayView(this.replay),
      noReplay: this.noReplay(),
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
    if (this.podium) {
      if (['Escape', 'Space', 'Enter'].includes(e.code)) this.closePodium();
      return;
    }
    // przed startem dowolny klawisz przechodzi do wyścigu, a w sieci klawisze są już poleceniami
    if (this.intro && !this.intro.live) return void (e.preventDefault(), this.skipIntro());
    if (this.replay && this.replayKey(e)) return e.preventDefault();
    if (this.replay) return;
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

  /** Klawisze powtórki. Żaden z nich nie wydaje poleceń w wyścigu. */
  private replayKey(e: KeyboardEvent): boolean {
    const action = actionOf(this.keys, e.code);
    if (e.code === 'Escape') this.closeReplay();
    else if (e.code === 'Space' || e.code === 'KeyK') this.toggleReplay();
    else if (e.code === 'ArrowLeft') this.skipReplay(-5);
    else if (e.code === 'ArrowRight') this.skipReplay(5);
    else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      const at = RATES.indexOf(this.replay!.rate) + (e.code === 'ArrowUp' ? 1 : -1);
      this.setReplayRate(RATES[Math.max(0, Math.min(RATES.length - 1, at))]!);
    } else if (action === 'camera') this.nextAngle();
    else if (action === 'director') this.setDirector(!this.directing);
    else if (action === 'shot') this.toggleShot();
    else if (action === 'hud') this.toggleHud();
    else if (action === 'sound') this.setSound({ on: !this.sound.settings.on });
    else if (e.key === '+' || e.key === '=') this.zoom(0.85);
    else if (e.key === '-') this.zoom(1 / 0.85);
    else return false;
    return true;
  }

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
    else if (action === 'detail') this.toggleDetail();
    else if (action === 'camera') this.nextAngle();
    else if (action === 'director') this.setDirector(!this.directing);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    // te okna mają własne przewijanie
    if (e.ctrlKey || (e.target as Element).closest?.('#start, #results, #menu, #hist, #pauza, #problem, #zgloszenie'))
      return;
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
