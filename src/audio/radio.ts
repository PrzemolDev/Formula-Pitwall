/**
 * Rozmowy przez radio: inżynier i kierowca. Dostaje fakty z wyścigu i dobiera do nich całe, nagrane wcześniej zdanie.
 * Wszystko dzieje się u gracza, więc w grze przez sieć każdy słyszy tylko swoje radio, a wynik wyścigu się nie zmienia.
 * Dokładne liczby zostają na ekranie: zdania nie są sklejane z cyfr.
 */
import type { WeatherAdviceId, WeatherView } from '../app/weather-view.ts';
import type { Intent } from '../sim/battle/driver.ts';
import type { Escort } from '../sim/control.ts';
import type { Compound } from '../sim/params.ts';
import type { RaceEvent } from '../sim/types.ts';
import { PIT_MISS } from '../sim/pit/names.ts';
import { LOCAL, type LocalLine } from '../local.ts';
import LINES from './glosy/kwestie.json' with { type: 'json' };
import type { RadioDetail } from '../app/radio-detail.ts';
import { RaceTalk } from './radio-race.ts';
import { SessionTalk } from './radio-session.ts';
import {
  attacking,
  before,
  clear,
  DANGER,
  moving,
  ORDER,
  PLACE,
  racing,
  RIVAL,
  type Desk,
  type Extra,
  type Reply,
  type Valid,
} from './radio-when.ts';

export type LineId = keyof typeof LINES;
export type RadioMode = 'important' | 'standard' | 'full' | 'captions';
export const RADIO_MODES: readonly RadioMode[] = ['important', 'standard', 'full', 'captions'];

/** Stan wyścigu oczami jednego gracza, w tej klatce. */
export interface RadioFacts {
  readonly time: number;
  /** Sekundy do zgaśnięcia świateł, 0 po starcie. */
  readonly toStart: number;
  readonly track: string;
  readonly me: string;
  /** Nazwy kierowców według identyfikatora. */
  readonly names: Readonly<Record<string, string>>;
  /** Identyfikatory według klasyfikacji. */
  readonly order: readonly string[];
  readonly grid: number;
  readonly lap: number;
  readonly laps: number;
  /** Sekundy do auta przed graczem i za nim albo null, gdy nie da się ich policzyć. */
  readonly ahead: number | null;
  readonly behind: number | null;
  /** Żółta flaga na odcinku gracza albo następnym. */
  readonly yellow: boolean;
  readonly trouble: boolean;
  /** Pęknięta opona albo auto rozbite: to nie jest zwykły obrót, więc inżynier nie każe tylko czekać na wolny tor. */
  readonly burst?: boolean;
  /** Auto jest rozbite i nie jedzie dalej. */
  readonly out?: boolean;
  /** Uszkodzone auto: czy wymiana skrzydła się opłaca i czy mechanicy zrobią ją przy najbliższym postoju. */
  readonly hurt?: { readonly pays: boolean; readonly planned: boolean } | null;
  /** VSC albo Safety Car: nikt nie wyprzedza, więc odstępy nic nie znaczą. */
  readonly neutral?: boolean;
  /** Miejsce w kolejce za Safety Carem i to, co dzieje się po jego zjeździe; null poza nią i pod VSC. */
  readonly escort?: Escort | null;
  /** O ile °C cały komplet opon jest cieplejszy niż dolna granica swojego okna i ile z niego zostało (0 do 1). */
  readonly heat?: number;
  readonly wear?: number;
  /** Ile postojów po opony zostało jeszcze w planie; bez tego pola inżynier o planie nie mówi. */
  readonly stopsLeft?: number | null;
  /** Rozbite auto czeka na torze na służby: dyrekcja może jeszcze ogłosić VSC albo Safety Car. */
  readonly wreck?: boolean;
  /** Wyścig w ulewie: DRS nie działa do mety. */
  readonly rain?: boolean;
  /** Gracz jedzie pierwszy za Safety Carem i to on wznowi wyścig. */
  readonly restarts?: boolean;
  /** Gracza czeka jeszcze postój, a teraz zjazd kosztowałby mniej. */
  readonly cheapStop?: boolean;
  /** Zmienna pogoda i rada o oponach. Bez tego pola warunki są stałe. */
  readonly weather?: WeatherView;
  /** Trening albo kwalifikacje: nie ma wtedy mety, okrążeń do końca ani walki o pozycję. */
  readonly session?: SessionFacts;
  /** Najważniejsza teraz rada strategiczna. Ta sama w tej samej sytuacji ma ten sam klucz. */
  readonly tip?: { readonly id: keyof typeof TIPS; readonly key: string } | null;
  /** W alei serwisowej odstępy na torze nic nie znaczą. */
  readonly inPit?: boolean;
  /** W sesji: z tyłu dojeżdża auto na okrążeniu pomiarowym. */
  readonly yields?: boolean;
  /** Przyjęte wezwanie do boksu. */
  readonly box?: {
    readonly compound: Compound;
    readonly lap: number;
    readonly penalty?: 'drive' | 'stop';
  } | null;
  /** Co teraz dzieje się z autem w alei. */
  readonly pit?: PitFacts | null;
  /** Auto przed graczem dopiero co wyjechało z alei. */
  readonly aheadPitted?: boolean;
  /** Co kierowca gracza robi w tej chwili. Zapowiedź pada tylko wtedy, gdy nadal się z tym zgadza. */
  readonly intent?: Intent | null;
  /** Pozycja, którą gracz ma oddać i jeszcze nie odmówił. */
  readonly mustGiveBack: boolean;
  /** Sędziowie rozpatrują sprawę gracza. */
  readonly pending: boolean;
  readonly penalty: number;
  readonly finished: boolean;
  /** Wszyscy są na mecie, więc klasyfikacja jest ostateczna. */
  readonly over: boolean;
  /** Szczegóły dla rozmów o tempie, oponach, DRS i rywalach. Bez nich radio mówi tylko o najważniejszym. */
  readonly detail?: RadioDetail;
}

/**
 * Rady strategiczne: zdanie, ważność, po ilu sekundach trwania sytuacji pada i na jak długo jest aktualne. O zjeździe,
 * którego nie da się powtórzyć, inżynier mówi od razu, a radę o tempie daje dopiero, gdy nic się nie zmienia.
 */
const TIPS = {
  'last-call': ['zjedz-teraz', 3, 0],
  'last-call-or-ease': ['zjedz-albo-zwolnij', 3, 0],
  ease: ['zwolnij-dotrwaja', 3, 0.5],
  'too-late': ['nie-dotrwaja', 3, 0.5],
  'end-normal': ['koncowka-normalnie', 2, 4],
  'end-save': ['koncowka-oszczedzaj', 2, 4],
  traffic: ['korek', 2, 0.6],
  undercut: ['pusty-tor', 2, 0.6],
  'leader-in': ['lider-zjechal', 2, 0],
  'rival-in': ['rywal-zjechal', 2, 0],
  cool: ['odpusc', 1, 12],
  lockups: ['blokujesz', 1, 1],
  boost: ['masz-energie', 1, 0.5],
} as const satisfies Record<string, readonly [line: LineId, rank: number, hold: number]>;

/**
 * Pogoda: zdanie do każdej rady, ważność i odpowiedź kierowcy. Rada musi się utrzymać przez chwilę, a ta sama nie wraca
 * przez kilka minut, więc zmienny deszcz nie zamienia radia w potok uwag.
 */
const SKY: Readonly<Record<WeatherAdviceId, readonly [line: LineId, rank: number, reply?: LineId]>> = {
  'to-i': ['pogoda-na-i', 2, 'k-mokro-tu'],
  'sector-1': ['pogoda-sektor-1', 2, 'k-mokro-tu'],
  'sector-2': ['pogoda-sektor-2', 2, 'k-mokro-tu'],
  'sector-3': ['pogoda-sektor-3', 2, 'k-mokro-tu'],
  'to-w': ['pogoda-na-w', 2],
  flood: ['pogoda-ulewa', 3],
  'back-i': ['pogoda-w-na-i', 2, 'k-schnie'],
  'to-slick': ['pogoda-sucha', 2, 'k-schnie'],
  wait: ['pogoda-czekaj', 2],
  home: ['pogoda-do-mety', 2],
  drops: ['pogoda-kropi', 2, 'k-kropi'],
  over: ['pogoda-ustal', 1],
  soon: ['pogoda-blisko', 2],
  ahead: ['pogoda-za-2-4', 1],
  heat: ['pogoda-grzeje', 1],
};
/** Tyle sekund rada o pogodzie musi trwać i tyle nie wraca. */
const SKY_HOLD = 4;
const SKY_REST = 200;

export interface SessionFacts {
  readonly kind: 'practice' | 'quali' | 'lap';
  readonly phase: 'run' | 'flag' | 'break' | 'done';
  readonly part: number;
  /** Ilu kierowców przechodzi dalej; 0, gdy nikt nie odpada. */
  readonly go: number;
  /** Miejsce gracza w tej części i to, co teraz robi. */
  readonly place: number;
  readonly stage: string;
  readonly timed: boolean;
}
export interface PitFacts {
  /** Jedzie do mechaników albo czeka na wolne stanowisko. */
  readonly coming: boolean;
  readonly queued: boolean;
  /** Mechanicy skończyli, ale nadjeżdża inne auto. */
  readonly hold: boolean;
  /** Jedno z kół trzeba dokręcić drugi raz. */
  readonly retry: boolean;
  /** Sekundy kary, które auto jeszcze odstoi. */
  readonly penaltyLeft: number;
  /** W tym postoju auto odbywa albo odbyło karę. */
  readonly penalised: boolean;
  /** Zmiana opon bez kary, kolejki, poprawki i czekania. */
  readonly clean: boolean;
}

/** Kto naprawdę odtwarza dźwięk. Bez niego radio działa dalej i pokazuje same napisy. */
export interface Speaker {
  say(id: LineId): void;
  hush(): void;
}
export interface Caption {
  readonly who: 'engineer' | 'driver';
  readonly text: string;
}
/** Wpis w historii radia: now jeszcze słychać, cut przerwała pilniejsza wiadomość, missed przepadło, zanim padło. */
export interface RadioNote {
  readonly id: number;
  readonly who: Caption['who'];
  readonly text: string;
  readonly lap: number;
  /** Pilne ostrzeżenie i rada, na którą odpowiada się w panelu strategii. */
  readonly urgent: boolean;
  readonly plan: boolean;
  /** Ile sekund napis zostaje na ekranie. */
  readonly seconds: number;
  readonly state: 'now' | 'heard' | 'cut' | 'missed';
}

interface Item {
  readonly id: LineId;
  readonly rank: number;
  /** Po tym czasie wyścigu zdanie jest nieaktualne. */
  readonly until: number;
  /** Sprawdzane tuż przed odtworzeniem: czy to nadal prawda. */
  readonly valid: Valid;
  /** Ostrzeżenie o ataku nie czeka, aż radio odpocznie po poprzednim zdaniu. */
  readonly now: boolean;
  /** Światło na stanowisku nie czeka na koniec zdania: to przerywa każde inne. */
  readonly cut: boolean;
  readonly reply: Reply | null;
  readonly topic: string | null;
  /** Klucz rady strategicznej: dopiero wypowiedziana nie wraca. */
  readonly tip: string | null;
}
/** Przerwy (s): przed odpowiedzią, między zdaniami i cisza po mniej ważnej rozmowie. */
const BEFORE_REPLY = 0.3;
const BETWEEN = 0.5;
const REST = 4;
const SHORT_REST = 1;
/** Cisza przed uwagą o tempie albo oponach: w zwykłym trybie i w pełnych rozmowach. */
const CHAT_REST = [24, 9] as const;
/**
 * Przydział rozmów poza trybem pełnym: tyle zwykłych zdań na sekundę wyścigu i sesji na czas, ile było w grze, zanim przybyło
 * tematów. Każde wypowiedziane zdanie zużywa jedno miejsce, uwaga potrzebuje dwóch wolnych, a polecenia i zagrożenia nie pytają.
 */
const SHARE = { race: 1.6 / 60, session: 0.3 / 60, most: 3, chat: 2 };
/** Po tylu sekundach ciszy kierowca może powiedzieć, co właśnie robi: później byłoby to nieprawdą. */
const SPOKEN_REST = 1.5;
/** Co kierowca mówi o chwilowej słabości rywala. */
const CHANCES: Readonly<Record<string, LineId>> = {
  blokada: 'k-zblokowal',
  uślizg: 'k-uslizg',
  szeroko: 'k-szeroko',
  wolno: 'k-wyjscie',
  uszkodzenie: 'k-uszkodzony',
};
/** Zapowiedzi ataku: po nich kierowca sam mówi, że manewr się udał. */
const ANNOUNCED: ReadonlySet<LineId> = new Set([
  ...(['k-wewnetrzna', 'k-zewnetrzna', 'k-zewnetrzna-znowu', 'k-obok-dwoch'] as const),
]);
/** Rywal bliżej niż tyle sekund od wyjeżdżającego auta jest wart wzmianki. */
const CLOSE = 2.5;
/** Szum otwarcia kanału przed pierwszym słowem i napis po ostatnim. */
const OPENING = 0.16;
const LINGER = 1.4;
/** Zdarzenia starsze niż tyle sekund to zaległości, na przykład po ponownym połączeniu. */
const FRESH = 1;
/** Tyle wpisów pamięta historia. */
const KEPT = 12;
/** Ostatnią wiadomość można powtórzyć przez tyle sekund wyścigu, o ile nadal jest prawdziwa. */
const REPEATABLE = 60;
/** Wezwanie na tym okrążeniu, osobno dla każdych opon. */
const CALLS: Readonly<Record<Compound, readonly [LineId, ...LineId[]]>> = {
  S: ['box-s', 'box-s-2'],
  M: ['box-m', 'box-m-2'],
  H: ['box-h', 'box-h-2'],
  I: ['box-i'],
  W: ['box-w'],
};
/** Rady o zjeździe do boksu, przy których panel radia prowadzi do strategii. */
const PLANS: ReadonlySet<LineId> = new Set([
  ...(['zjedz-teraz', 'zjedz-albo-zwolnij', 'nie-dotrwaja', 'korek', 'pusty-tor', 'lider-zjechal'] as const),
  ...(['sc-postoj-1', 'sc-postoj-2', 'sc-okazja', 'plan-wczesniej', 'okno', 'szkoda-kosztuje'] as const),
  ...(['rywal-zjechal', 'tani-postoj', 'opony-20', 'opony-10', 'skrzydlo-ciezkie'] as const),
]);
/** Zdania o konkretnym torze: przed startem i po zwycięstwie. Tor bez nagrania dostaje zwykłe. */
const STARTS: Readonly<Partial<Record<string, LineId>>> = {
  monza: 'start-monza',
  monaco: 'start-monako',
  spielberg: 'start-spielberg',
  spa: 'start-spa',
  interlagos: 'start-interlagos',
  poznan: 'start-poznan',
};
const WINS: Readonly<Partial<Record<string, LineId>>> = {
  monza: 'wygrana-monza',
  monaco: 'wygrana-monako',
  spielberg: 'wygrana-spielberg',
  spa: 'wygrana-spa',
  interlagos: 'wygrana-interlagos',
  poznan: 'wygrana-poznan',
};
/** Większy skok czasu wyścigu to powrót do gry, a nie zwykła klatka. */
const JUMP = 2;

/** Co kierowca mówi po ogłoszeniu wyników kwalifikacji. */
const REPLIES: Readonly<Partial<Record<LineId, LineId>>> = {
  'sesja-awans': 'k-kw-awans',
  'sesja-odpadamy': 'k-kw-odpadam',
  'sesja-pole': 'k-kw-pole',
};
const SLOW = { since: -1, queued: -1, heat: 0, warmed: -99, cold: false, ends: false, green: -99 };

/** Numer chwili, w której radio ocenia sytuację. */
const slotOf = (time: number): number => Math.floor(time * 30 + 1e-6);

export class Radio {
  mode: RadioMode = 'standard';
  caption: Caption | null = null;
  /** Ostatnie wiadomości, od najnowszej. */
  log: readonly RadioNote[] = [];
  private notes = 0;
  private spoken: { id: LineId; item: Item; time: number } | null = null;
  /** Próbę radia słychać raz, a nie przed każdym rewanżem. */
  private checked = false;
  private readonly speaker: Speaker;
  private readonly turns = new Map<string, number>();
  private queue: Item[] = [];
  private current: { item: Item; left: number; replying: boolean } | null = null;
  /** Odpowiedź kierowcy, która zaraz padnie. */
  private answer: { reply: Reply; item: Item; left: number } | null = null;
  /** Czas wyścigu z ostatniej klatki albo zdarzenia. */
  private time = 0;
  /** Cisza przed następnym zdaniem i czas od końca ostatniego (s). */
  private pause = 0;
  private quiet = REST;
  /** Ile zwykłych zdań wolno jeszcze powiedzieć (SHARE). */
  private readonly share = SHARE;
  private room = SHARE.most;
  private linger = 0;
  private topics = new Map<string, number>();
  /** Kiedy który rywal ostatnio atakował gracza. */
  private attackers = new Map<string, number>();
  private defences = new Map<string, { count: number; time: number }>();
  /** Rywal, o którego ataku kierowca sam powiedział, i kiedy. */
  private story = { rival: '', time: 0 };
  private last: RadioFacts | null = null;
  /** Czas, który minął od ostatniej oceny sytuacji (s). */
  private owed = 0;
  private battles = 0;
  /** Rada o pogodzie: ta, która właśnie trwa, od ilu sekund, i ostatnia wypowiedziana. */
  /** Własne czasy w tej sesji. */
  private laps = 0;
  private skies: { id: WeatherAdviceId | null; held: number; said: WeatherAdviceId | null } = {
    id: null,
    held: 0,
    said: null,
  };
  private near = { behind: '', ahead: false, held: 0, chased: 0, mist: 0 };
  private told = { start: false, finish: false, waiting: false, rain: false };
  /** Rada, która teraz obowiązuje, od kiedy, i te, które już padły. */
  private tip = { key: '', since: 0, said: new Set<string>() };
  /** Neutralizacja: od kiedy trwa, od kiedy auto jedzie w kolejce, czy grzało opony i od kiedy trwa walka po niej. */
  private slow = SLOW;
  /** Zapowiedziane wezwanie do boksu i to, czy kierowca usłyszał, że ma stać. */
  private pit = { call: '', early: false, held: false, clean: true };
  private readonly race: RaceTalk;
  private readonly laptime: SessionTalk;

  constructor(speaker: Speaker) {
    this.speaker = speaker;
    const mode = (): RadioMode => this.mode;
    const desk: Desk = {
      get mode() {
        return mode();
      },
      add: (id, x) => this.add(id, x),
      next: (...ids) => this.next(...ids),
      often: (what, n) => this.often(what, n),
    };
    this.race = new RaceTalk(desk);
    this.laptime = new SessionTalk(desk);
  }

  /** Czy ktoś teraz mówi. Wtedy zwykłe sygnały komunikatów milczą. */
  get talking(): boolean {
    return (this.current ?? this.answer) !== null && this.mode !== 'captions';
  }

  /** Nowy wyścig, rewanż albo powrót do pokoju: nic starego nie może się już odezwać. */
  reset(): void {
    if (this.current) this.speaker.hush();
    this.current = this.answer = this.caption = this.last = this.spoken = null;
    this.queue = [];
    this.log = [];
    this.pause = this.linger = this.battles = this.owed = 0;
    this.quiet = REST;
    this.room = this.share.most;
    this.topics.clear();
    this.defences.clear();
    this.attackers.clear();
    this.story = { rival: '', time: 0 };
    this.near = { behind: '', ahead: false, held: 0, chased: 0, mist: 0 };
    this.told = { start: false, finish: false, waiting: false, rain: false };
    this.tip = { key: '', since: 0, said: new Set() };
    this.pit = { call: '', early: false, held: false, clean: true };
    this.slow = SLOW;
    this.laps = 0;
    this.skies = { id: null, held: 0, said: null };
    this.race.reset();
    this.laptime.reset();
  }

  /** Jedno zdarzenie z rejestru wyścigu. */
  event(e: RaceEvent, f: RadioFacts): void {
    if (f.time - e.time > FRESH) return;
    this.time = f.time;
    if (f.session) return this.sessionEvent(e, f);
    this.race.event(e, f);
    if (this.control(e, f)) return;
    const mine = e.driverId === f.me;
    this.nearby(e, f);
    if (!mine && e.rivalId !== f.me) return;
    const rival = (mine ? e.rivalId : e.driverId) ?? '';
    const inFront: Item['valid'] = (g) => before(g, g.me, rival) && !g.mustGiveBack;
    const behind: Item['valid'] = (g) => before(g, rival, g.me);
    // rejestr dostaje nowe rodzaje zdarzeń, a radio odzywa się tylko przy tych, które zna
    switch (e.kind as string) {
      case 'attack':
        this.battles++;
        if (!mine) {
          this.attackers.set(rival, e.time);
          this.warn(e.inside);
        } else if (e.reason.split('|')[1])
          this.add(this.next('utknal-1', 'utknal-2'), {
            ...{ topic: 'utknal', rest: 25 },
            valid: (g) => behind(g) && clear(g),
          });
        else this.attacks(rival, e);
        return;
      case 'chance':
      case 'feint':
      case 'plan':
      case 'probe':
      case 'spray':
        // zamiary i spostrzeżenia rywala zostają w jego radiu
        if (mine) this.thought(rival, e);
        return;
      case 'switch':
        if (!mine) this.warn(e.inside);
        return;
      case 'yield':
        // rywal może też ustąpić, gdy to gracz go atakuje: wtedy nie ma czego chwalić w obronie
        if (!mine && e.time - (this.attackers.get(rival) ?? -99) < 12)
          this.add(this.next('obronione', 'obronione-2', 'obronione-3', 'obronione-4'), {
            ...{ valid: inFront, topic: 'obronione', rest: 60, reply: this.next('k-nie-dal-rady', 'k-bylo-ciasno') },
          });
        else if (mine && e.reason === 'rywal obronił wewnętrzną') {
          this.defended(rival, e, behind);
          const calm: Item['valid'] = (g) => behind(g) && !attacking(g, rival);
          const often = (this.defences.get(rival)?.count ?? 0) > 2;
          // o nowym sposobie mówi tylko wtedy, gdy naprawdę ma już inny plan na ten zakręt
          if (f.intent?.exits) this.intends(often ? 'k-stale-tak' : 'k-na-wyjsciu', 'zamknal', 40, calm);
          else if (this.often('zamknal', 3))
            this.add('brak-miejsca', { now: true, wait: 4, valid: calm, topic: 'zamknal', rest: 40 });
          else this.intends('k-zamknal', 'zamknal', 40, calm);
        } else if (mine && e.rule === null)
          this.intends('k-nie-zmieszcze', 'zamknal', 40, (g) => behind(g) && !attacking(g, rival));
        return;
      case 'defend':
      case 'hold':
        if (!mine) this.defended(rival, e, behind);
        else if (e.reason === 'szeroko')
          this.intends('k-kontra', 'kontra', 90, (g) => (rival === '' || inFront(g)) && g.intent?.guarding !== true);
        return;
      case 'beside':
        if (mine) this.add('prawo', { full: true, wait: 1.2, topic: 'prawo', rest: 25 });
        else
          this.add(this.next('obok-1', 'obok-2', 'obok-3'), {
            rank: DANGER,
            wait: 1,
            topic: 'obok',
            rest: 25,
            valid: racing,
          });
        return;
      case 'pass': {
        this.battles++;
        // rady sprzed manewru nie mają już sensu
        this.queue = this.queue.filter((i) => i.rank > PLACE);
        if (!mine) {
          this.race.lost(rival, f);
          const id = this.next('za-nim-1', 'za-nim-2', 'za-nim-3', 'za-nim-4');
          this.add(id, {
            rank: PLACE,
            wait: 4.5,
            valid: behind,
            topic: 'strata',
            rest: 12,
            reply: this.next('k-odzyskam', 'k-odwdziecze', 'k-walcze', 'k-nie-odpuszcze'),
          });
          return;
        }
        const leads = f.order[0] === f.me;
        // manewr, o którym kierowca sam uprzedził, sam też kończy
        const told = this.story.rival === rival && e.time - this.story.time < 25;
        this.story = { rival: '', time: 0 };
        const how = this.race.gained(rival, f);
        if (told && !leads) {
          this.add(how.id === 'k-przeszedlem' ? how.id : 'k-przed-nim', {
            rank: PLACE,
            wait: 4.5,
            topic: 'zysk',
            rest: 8,
            valid: (g) => inFront(g) && clear(g),
          });
          return;
        }
        this.add(leads ? 'prowadzisz' : how.id, {
          valid: (g) => inFront(g) && (!leads || g.order[0] === g.me),
          ...{ rank: PLACE, wait: 4.5, topic: 'zysk', rest: 8 },
          ...(leads || !how.id.startsWith('k-')
            ? { reply: how.reply ?? this.next('k-dzieki-krotko', 'k-mam-go') }
            : {}),
        });
        return;
      }
      case 'contact':
        this.battles++;
        this.add(f.hurt === null && e.lead > 1 ? 'auto-cale' : this.next('kontakt-1', 'kontakt-2'), {
          ...{ rank: ORDER, full: e.lead < 2, topic: 'kontakt', rest: 12, reply: 'k-jade-dalej' },
          valid: (g) => !g.trouble && !g.finished,
        });
        return;
      case 'wall':
        if (mine) this.add('bariera', { rank: ORDER, full: e.lead < 2, valid: moving, topic: 'kontakt', rest: 12 });
        return;
      case 'damage':
        if (mine) this.damage(e, f);
        return;
      case 'repaired':
        if (mine) this.add('skrzydlo-gotowe', { rank: ORDER, wait: 3, valid: (g) => !g.finished });
        return;
      case 'spin':
        if (mine) this.add('obrot', { rank: DANGER, valid: (g) => g.trouble && !g.burst, reply: 'k-obrocilo' });
        return;
      case 'tyres-low':
        if (mine) this.tyres(e, f);
        return;
      case 'burst':
        if (mine)
          this.add(f.lap >= f.laps ? 'pekla-meta' : 'pekla', {
            ...{ rank: DANGER, wait: 6, topic: 'opony' },
            valid: (g) => !g.finished && !g.out && !g.inPit,
          });
        return;
      case 'retired':
        if (!mine) return;
        this.queue = [];
        if (e.reason === 'uszkodzone zawieszenie')
          return this.add('auto-nie-dojedzie', { rank: DANGER, wait: 8, valid: () => true, reply: 'k-caly' });
        this.add('rozbity', { rank: DANGER, wait: 8, valid: () => true, reply: 'k-caly', answered: true });
        return;
      case 'lockup':
        if (mine && f.rain && !f.neutral)
          this.add('ulewa-hamuj', { valid: (g) => clear(g) && !g.inPit, topic: 'slisko', rest: 60, wait: 4 });
        return;
      case 'wide':
        if (mine && f.rain) this.intends('k-slisko', 'slisko', 60, (g) => !g.inPit, 2.5);
        return;
      case 'limits':
        // trzeci wyjazd kończy się ostrzeżeniem, a następne karą: o nich mówi decyzja sędziów
        if (mine && e.lead < 3) this.add('limity-1', { rank: ORDER, valid: racing, topic: 'limity', rest: 15 });
        return;
      case 'giveback':
        if (mine) this.add('oddaj', { rank: ORDER, wait: 5, valid: (g) => g.mustGiveBack, reply: 'k-jasne' });
        else this.add('musi-oddac', { rank: ORDER, wait: 4, valid: behind });
        return;
      case 'gaveback':
        if (mine) this.add('oddana', { rank: ORDER, valid: racing });
        else this.add('oddal', { valid: inFront });
        return;
      case 'noted':
        this.add('sprawdzaja', { rank: ORDER, wait: 5, valid: (g) => g.pending && !g.finished, reply: 'k-przyjalem' });
        return;
      case 'ruling':
        this.ruling(e, f, mine);
        return;
      default:
        if (mine) this.pitStop(e, f);
    }
  }

  /** Co jest zepsute i co to znaczy dla jazdy. O jednym uderzeniu inżynier mówi raz, więc najpierw to, co ważniejsze. */
  private damage({ reason }: RaceEvent, { hurt }: RadioFacts): void {
    const [part, , grade] = reason.split('|');
    const light = grade === 'light';
    const id: LineId | null =
      part === 'wing'
        ? hurt?.pays && !light
          ? this.next('skrzydlo-ciezkie', 'szkoda-kosztuje')
          : grade === 'serious'
            ? null
            : hurt && !hurt.pays
              ? this.next('skrzydlo-lekkie', 'szkoda-mala')
              : 'skrzydlo-lekkie'
        : light
          ? null
          : part === 'rear'
            ? 'tyl-uszkodzony'
            : part === 'floor'
              ? 'podloga'
              : 'zawieszenie';
    if (!id) return;
    // zdanie o szkodzie mówi więcej niż samo „był kontakt”
    this.queue = this.queue.filter((i) => i.topic !== 'kontakt');
    this.add(id, {
      ...{ rank: ORDER, wait: 8, topic: 'szkoda', rest: hurt?.pays && !light ? 0 : 10 },
      reply: part === 'arm' ? 'k-ciagnie' : part === 'rear' ? 'k-tyl-niespokojny' : light ? 'k-da-sie' : 'k-skret',
      valid: (g) => moving(g) && !g.trouble && !g.inPit && g.hurt !== null,
    });
  }

  /** Neutralizacja dotyczy wszystkich, więc mówi o niej także inżynier auta, które nie brało udziału w wypadku. */
  private control(e: RaceEvent, f: RadioFacts): boolean {
    const during: Item['valid'] = (g) => g.neutral === true && !g.finished && !g.out;
    const green: Item['valid'] = (g) => !g.neutral && !g.finished && !g.out && !g.trouble;
    const say = (id: LineId, valid: Item['valid'], reply?: LineId): true => {
      const answer = reply && { reply, answered: this.often(`odpowiedź ${e.kind}`, 2) };
      this.add(id, { rank: DANGER, wait: 6, topic: 'neutralizacja', valid, ...answer });
      return true;
    };
    switch (e.kind) {
      case 'vsc':
        // rady i zachęty sprzed flagi nie mają już sensu
        this.fresh(f);
        return say(this.next('vsc', 'vsc-2', 'vsc-3'), during, this.next('k-vsc-zwalniam', 'k-trzymam-tempo'));
      case 'sc':
        this.fresh(f);
        return say(this.next('sc', 'sc-2'), during, 'k-sc-przyjal');
      case 'sc-stays':
        this.slow = { ...this.slow, ends: false };
        return say('sc-zostaje', during);
      case 'drs-wet':
      case 'drs-dry':
        this.wetDrs(e.kind === 'drs-wet');
        return true;
      case 'vsc-ending':
        return say(this.next('vsc-koniec', 'vsc-koniec-2'), during);
      case 'sc-in': {
        this.slow = { ...this.slow, ends: true };
        // kto przed chwilą grzał opony, mówi, że kończy
        const reply = f.time - this.slow.warmed < 10 ? 'k-prostuje' : 'k-gotowy';
        const id = f.restarts
          ? this.next('sc-lider', 'sc-lider-2')
          : this.next('sc-zjezdza', 'sc-zjezdza-2', 'sc-zjezdza-3');
        return say(id, during, reply);
      }
      case 'vsc-end':
        this.over(f);
        return say(this.next('zielona', 'vsc-zielona'), green, 'k-vsc-gaz');
      case 'sc-end':
        // za liderem wolno wyprzedzać dopiero od linii: o tym mówi osobne zdanie, gdy auto ją minie
        if (f.escort?.free === false) return true;
        this.over(f);
        return say(this.next('zielona', 'zielona-2', 'zielona-3'), green, 'k-jedziemy');
      default:
        return false;
    }
  }

  /** Nowa flaga albo restart: sugestie z poprzedniej sytuacji nie mogą się już odezwać. */
  private fresh(f: RadioFacts): void {
    this.queue = this.queue.filter((i) => i.rank === DANGER);
    this.slow = { ...SLOW, since: f.time, green: -99 };
  }
  private over(f: RadioFacts): void {
    this.queue = this.queue.filter((i) => i.rank === DANGER && i.topic !== 'kolejka');
    this.slow = { ...SLOW, cold: this.slow.cold, green: f.time };
  }

  /** Kolejka za Safety Carem, chłodne opony, zjazd i wznowienie. Każde zdanie opisuje to, co już się stało. */
  private escorted(f: RadioFacts, last: RadioFacts): void {
    const { slow } = this;
    const { escort, heat = 99 } = f;
    const cold = heat < 0;
    const calm: Item['valid'] = (g) => !!g.neutral && !g.inPit && !g.trouble && !g.finished;
    if (slow.cold && heat > 3) {
      this.slow = { ...this.slow, cold: false };
      this.add('cieple', {
        rank: ORDER,
        valid: (g) => moving(g) && (g.heat ?? 0) > 2,
        wait: 10,
        topic: 'zimne',
        rest: 20,
      });
    }
    if (!escort) {
      // pod VSC nikt nikogo nie goni
      if (f.neutral && slow.since >= 0 && f.time - slow.since > 9 && !slow.ends) {
        this.slow = { ...slow, ends: true };
        this.add('vsc-odstepy', { valid: (g) => calm(g) && !g.escort, wait: 4, topic: 'vsc-odstepy', rest: 60 });
      }
      return;
    }
    const before = last.escort;
    // auto minęło linię po restarcie: od teraz wolno mu wyprzedzać
    if (escort.free && before?.free === false && slow.green < 0 && !f.finished) {
      this.over(f);
      this.add('linia', {
        ...{ rank: DANGER, wait: 3, topic: 'neutralizacja', reply: 'k-jedziemy' },
        ...{ answered: this.often('linia', 2), valid: (g) => !g.neutral && moving(g) },
      });
      return;
    }
    if (escort.free) return;
    if (escort.away) return this.restarting(f, last, cold);
    if (!f.neutral || slow.ends || f.inPit) return;
    const queue: Extra = { rank: ORDER, wait: 4, topic: 'kolejka', answered: this.often('kolejka', 2) };
    if (escort.place === 'near' && before?.place === 'far' && f.time - slow.since > 6)
      this.add(this.next('sc-dojazd-1', 'sc-dojazd-2'), {
        ...{ ...queue, reply: 'k-sc-widze', valid: (g) => calm(g) && g.escort?.place === 'near' },
      });
    if (escort.place !== 'in') return;
    const inside: Item['valid'] = (g) => calm(g) && g.escort?.place === 'in' && !g.escort.away;
    if (slow.queued < 0) {
      this.slow = { ...slow, queued: f.time, heat };
      const id = f.restarts ? 'sc-prowadzisz' : escort.formed ? 'sc-zebrana' : 'sc-kolejka';
      this.add(id, { ...queue, wait: 6, reply: f.restarts ? 'k-sc-mam' : 'k-sc-odstep', valid: inside });
      return;
    }
    const { column = 'rest' } = f.intent ?? {};
    const was = last.intent?.column ?? 'rest';
    const queued = f.time - slow.queued;
    if (column === 'sway') {
      this.slow = { ...this.slow, warmed: f.time };
      if (was !== 'sway') {
        const id = cold ? this.next('k-grzeje-1', 'k-grzeje-2') : 'k-grzeje-1';
        this.habit(id, 'grzeje', 40, (g) => inside(g) && g.intent?.column === 'sway');
      }
    } else if (column === 'gap' && was !== 'gap')
      this.habit('k-miejsce', 'miejsce', 60, (g) => inside(g) && g.intent?.column === 'gap');
    if (!cold || column === 'sway') return;
    if (queued > 7 && !slow.cold) {
      this.slow = { ...this.slow, cold: true };
      const id =
        heat < slow.heat - 1 ? this.next('zimne-1', 'zimne-2', 'zimne-miejsce') : this.next('zimne-2', 'zimne-miejsce');
      this.add(id, { rank: ORDER, wait: 8, topic: 'zimne', rest: 60, valid: (g) => inside(g) && (g.heat ?? 0) < 0 });
    }
    // na ciasnym torze nie ma gdzie: kierowca sam wyjaśnia, czemu jedzie prosto
    if (queued > 28 && slow.warmed < 0 && column === 'rest')
      this.habit('k-ciasno', 'ciasno', 90, (g) => inside(g) && (g.heat ?? 0) < 0);
  }

  /** Safety Car jest już w alei: lider wybiera chwilę, a reszta pilnuje odstępu. */
  private restarting(f: RadioFacts, last: RadioFacts, cold: boolean): void {
    const away: Item['valid'] = (g) => !!g.escort?.away && !g.escort.free && !g.inPit && moving(g);
    const [now, before] = [f.escort!, last.escort];
    if (now.gone && !before?.gone) {
      if (f.restarts) this.habit('k-ruszam', 'ruszam', 10, away);
      else
        this.add('sc-rusza', {
          rank: DANGER,
          wait: 1.5,
          topic: 'wznowienie',
          valid: (g) => away(g) && !!g.escort?.gone,
        });
    } else if (!now.gone && !before?.away) {
      this.add(f.restarts ? 'sc-twoj-ruch' : 'sc-czeka', {
        ...{ rank: ORDER, wait: 3, topic: 'wznowienie', valid: (g) => away(g) && !g.escort?.gone },
        ...(!f.restarts && { reply: 'k-czekam' as const, answered: this.often('sc-czeka', 2) }),
      });
      if (cold)
        this.add('zimne-restart', {
          ...{ rank: ORDER, wait: 7, topic: 'zimne', reply: 'k-chlodne', answered: true },
          valid: (g) => away(g) && (g.heat ?? 0) < 0,
        });
    }
  }

  /** Kierowca mówi o swojej jeździe w neutralizacji, gdy wolno już mówić o czymkolwiek poza walką. */
  private habit(id: LineId, topic: string, rest: number, valid: Item['valid']): void {
    this.add(id, { rank: PLACE, wait: 2.5, now: this.quiet >= SPOKEN_REST, topic, rest, valid });
  }

  /** To, co zrobili inni, a co gracz widzi z auta albo z ekranu: rywal w wodzie i postój pod Safety Carem. */
  private nearby({ kind, driverId, time }: RaceEvent, f: RadioFacts): void {
    const { order, me } = f;
    const place = order.indexOf(me);
    if (kind === 'spin' && f.rain && driverId === order[place - 1] && (f.ahead ?? 99) < 8)
      this.add('ulewa-rywal', {
        rank: DANGER,
        wait: 2,
        topic: 'ulewa-rywal',
        rest: 20,
        valid: (g) => moving(g) && !g.inPit,
      });
    else if (kind === 'pit-entry' && f.escort && f.neutral && Math.abs(order.indexOf(driverId) - place) === 1)
      this.add('sc-rywal-zjechal', {
        ...{ wait: 6, topic: 'sc-rywal', rest: 60, rank: ORDER },
        valid: (g) => !!g.neutral && !g.inPit && moving(g) && g.time - time < 8,
      });
  }

  /** Ulewa: widoczność za rywalem i chwile, w których auto naprawdę straciło przyczepność. */
  private wet(f: RadioFacts, step: number): void {
    if (!f.rain || f.neutral || f.inPit || f.trouble || f.time < 30) return;
    const { near } = this;
    near.mist = f.ahead !== null && f.ahead < 1.1 ? near.mist + step : 0;
    if (near.mist < 2) return;
    const close: Item['valid'] = (g) => clear(g) && (g.ahead ?? 9) < 1.2;
    if (this.often('ulewa', 2)) this.intends('k-ledwo-widze', 'mgla', 75, close, 2);
    else this.add(this.next('ulewa-widok', 'woda-obok'), { valid: close, topic: 'mgla', rest: 75, reply: 'k-uwazam' });
    near.mist = 0;
  }

  /** Prawda co n-ty raz: kierowca czasem odpowiada, a czasem milczy. */
  private often(what: string, n: number): boolean {
    const turn = this.turns.get(what) ?? 0;
    this.turns.set(what, turn + 1);
    return turn % n === 0;
  }

  /** Opony: przy 20% rada, przy 10% wyraźne ostrzeżenie, przy 5% auto traci przyczepność. */
  private tyres({ lead, reason }: RaceEvent, { tip }: RadioFacts): void {
    // po ostatnim bezpiecznym zjeździe „zjeżdżaj” nic już nie znaczy, a tuż po wezwaniu na niego sugestia jest spóźniona
    if (lead > 5 && reason === 'stop' && tip) {
      const { id, key } = tip;
      const recent = this.time - (this.topics.get('opony') ?? -Infinity);
      const call = id === 'last-call' || id === 'last-call-or-ease';
      if (call || id === 'ease' || id === 'too-late') {
        if (!this.tip.said.has(key)) return this.advise(id, key);
        // to samo wezwanie drugi raz brzmi inaczej, a tuż po pierwszym nie pada wcale
        if (lead <= 10 && recent > 10)
          this.add(call ? 'opony-10' : id === 'ease' ? 'zwolnij-dotrwaja' : 'opony-10-koniec', {
            ...{ rank: DANGER, wait: 5, topic: 'opony' },
            valid: (g) => moving(g) && g.tip?.key === key,
          });
        return;
      }
    }
    // z ustalonym zjazdem albo zapasem do mety nie ma czego radzić, dopóki opony trzymają
    const id: LineId | null =
      lead <= 5
        ? 'opony-5'
        : reason === 'last'
          ? 'opony-10-koniec'
          : reason === 'stop'
            ? lead > 10
              ? 'opony-20'
              : 'opony-10'
            : reason === 'enough' && lead > 10
              ? 'opony-20-meta'
              : null;
    if (id) this.add(id, { rank: lead > 10 ? ORDER : DANGER, wait: 5, topic: 'opony', valid: moving });
  }

  /** Pogoda i opony: rada, która trwa od kilku sekund i jeszcze nie padła. */
  private sky(f: RadioFacts, step: number): void {
    const advice = f.weather?.advice;
    const { skies } = this;
    if (advice?.id !== skies.id) Object.assign(skies, { id: advice?.id ?? null, held: 0 });
    if (!advice || f.neutral === undefined || f.inPit || f.trouble || f.time < 12) return;
    skies.held += step;
    if (skies.held < SKY_HOLD || skies.said === advice.id) return;
    // nagranie mówi o dwóch do czterech okrążeniach, więc pada tylko wtedy, gdy to prawda; resztę pokazuje ekran
    const [front] = f.weather.ahead;
    if (advice.id === 'ahead' && !(front && front.from >= 1.5 && front.to <= 5)) return;
    if (advice.id === 'wait' && !f.weather.ahead.some((a) => a.falling === 'none' && a.to < 2.5)) return;
    const [line, rank, reply] = SKY[advice.id];
    skies.said = advice.id;
    this.add(line, {
      ...{ rank, wait: 10, topic: `pogoda ${advice.id}`, rest: SKY_REST, ...(reply && { reply }) },
      valid: (g) => moving(g) && !g.inPit && g.weather?.advice?.id === advice.id,
    });
  }

  /** Dyrekcja wyłącza DRS na mokrym torze i przywraca go, gdy linia wyschnie: dotyczy wszystkich. */
  private wetDrs(shut: boolean): void {
    this.add(shut ? this.next('pogoda-drs-nie', 'drs-mokro') : 'pogoda-drs-tak', {
      ...{ rank: ORDER, wait: 15, topic: 'pogoda drs', rest: 30 },
      valid: (g) => moving(g) && !g.inPit && g.weather?.drsShut === shut,
    });
  }

  /** Rada z powodem: jedno zdanie na sytuację, dopóki nadal jest prawdziwe. */
  private advise(id: keyof typeof TIPS, key: string): void {
    const [line, rank] = TIPS[id];
    this.add(line, {
      ...{ tip: key, rank, wait: rank === DANGER ? 12 : 6, topic: rank === DANGER ? 'opony' : `rada ${id}` },
      ...{ rest: id === 'cool' || id === 'lockups' ? 90 : 0, valid: (g: RadioFacts) => g.tip?.key === key && !g.inPit },
    });
  }

  private strategy({ tip, time }: RadioFacts): void {
    const now = this.tip;
    if (now.key !== (tip?.key ?? '')) Object.assign(now, { key: tip?.key ?? '', since: time });
    if (!tip || now.said.has(tip.key) || time - now.since < TIPS[tip.id][2]) return;
    // rada, która nie doczekała się wolnego radia, próbuje jeszcze raz, dopóki jest prawdziwa
    if (!this.queue.some((i) => i.tip === tip.key)) this.advise(tip.id, tip.key);
  }

  /** Postój w boksie. Światło i ruch auta nigdy nie czekają na głos, więc spóźnione polecenia przepadają. */
  private pitStop(e: RaceEvent, f: RadioFacts): void {
    const urgent: Extra = { rank: DANGER, cut: true, wait: 0.8 };
    switch (e.kind) {
      case 'pit-cancel':
        // odwołane, zanim inżynier zdążył cokolwiek powiedzieć: nie ma czego odwoływać
        if (this.pit.call)
          this.add(this.next('zostan', 'zostan-2'), {
            ...{ rank: ORDER, wait: 4, topic: 'zjazd', reply: 'k-zostaje', answered: true },
            valid: (g) => !g.box && !g.inPit && !g.finished,
          });
        this.pit.call = '';
        return;
      case 'pit-refused':
        if (e.reason.startsWith('za późno na to okrążenie') && !f.box)
          this.add('box-odmowa', { rank: ORDER, topic: 'zjazd', valid: (g) => !g.box && racing(g) });
        else if (f.box && Object.values(PIT_MISS).some((why) => e.reason.startsWith(why))) {
          this.pit = { ...this.pit, call: callOf(f.box), early: true };
          // nagranie mówi o zajętym wjeździe, więc przy innym powodzie zostaje sam napis
          if (e.reason.startsWith(PIT_MISS.blocked))
            this.add('wjazd-zajety', { rank: ORDER, topic: 'zjazd', valid: (g) => !!g.box });
        }
        return;
      case 'pit-entry':
        // w alei rady o dogrzewaniu, zjeździe i kolejce są spóźnione
        this.queue = this.queue.filter((i) => i.rank === DANGER || i.topic === 'zjazd');
        if (f.hurt?.planned && !f.box?.penalty)
          this.add('nowe-skrzydlo', { rank: ORDER, wait: 5, valid: (g) => g.pit?.coming === true });
        return;
      case 'pit-queue':
        return this.add('stanowisko-zajete', { rank: ORDER, valid: (g) => g.pit?.queued === true });
      case 'pit-penalty':
        return this.add('kara-stoimy', { rank: ORDER, valid: (g) => (g.pit?.penaltyLeft ?? 0) > 1 });
      case 'served':
        return this.add('kara-odbyta', { rank: ORDER, wait: 3, valid: (g) => !g.finished });
      case 'unserved':
        return this.add('kara-nieodbyta', { rank: ORDER, wait: 6, valid: () => true });
      case 'pit-service':
        if (f.pit?.penalised) this.add('kara-odbyta', { rank: ORDER, wait: 1, valid: (g) => g.pit != null });
        return;
      case 'pit-hold':
        return this.add('czekaj', { ...urgent, topic: 'czekaj', rest: 3, valid: (g) => g.pit?.hold === true });
      case 'pit-release':
        // po zwykłym postoju wystarcza zielone światło
        if (this.pit.held) this.add('jedz', { ...urgent, valid: (g) => g.pit != null });
        this.pit.held = false;
        return;
      case 'pit-exit':
        this.afterStop(f);
    }
  }

  /** Prawdziwy wynik wyjazdu: kto jest obok w chwili powrotu na tor. */
  private afterStop(f: RadioFacts): void {
    const { order, me, ahead, behind } = f;
    const place = order.indexOf(me);
    const [front, back] = [order[place - 1], order[place + 1]];
    const extra = { rank: ORDER, wait: 3 } as const;
    if (behind !== null && behind < CLOSE && behind <= (ahead ?? CLOSE))
      this.add('wyjazd-przed', { ...extra, valid: (g) => racing(g) && before(g, me, back!) });
    else if (ahead !== null && ahead < CLOSE)
      this.add(f.aheadPitted ? 'wyjazd-za' : 'wyjazd-za-nim', {
        ...{ ...extra, valid: (g) => racing(g) && before(g, front!, me) },
      });
    else this.add(this.pit.clean ? 'wyjazd' : 'wyjazd-zimne', { ...extra, valid: racing });
    if (f.stopsLeft === 1 || f.stopsLeft === 0)
      this.add(f.stopsLeft ? 'drugi-postoj' : 'ostatni-postoj', {
        ...{ rank: ORDER, wait: 14, topic: 'plan', valid: (g) => moving(g) && !g.inPit && g.stopsLeft === f.stopsLeft },
        ...(f.stopsLeft && { reply: 'k-jeszcze-jeden' as const, answered: true }),
      });
  }

  /** Wezwanie pada na okrążeniu zjazdu, a wcześniejsze jest najpierw zapowiedziane. */
  private boxCall(f: RadioFacts, last: RadioFacts): void {
    const { box, inPit } = f;
    const { pit } = this;
    if (f.pit) pit.clean = f.pit.clean;
    if (f.pit?.retry && !last.pit?.retry)
      this.add('kolo', { rank: DANGER, cut: true, wait: 0.5, valid: (g) => g.pit?.retry === true });
    if (!box) {
      if (inPit) pit.call = '';
      return;
    }
    const now = box.lap <= f.lap;
    const call = callOf(box);
    if (inPit || (pit.call === call && !(now && pit.early))) return;
    const same: Item['valid'] = (g) => !!g.box && callOf(g.box) === call && !g.inPit;
    // o dalszym planie inżynier przypomni okrążenie wcześniej, a teraz kierowca tylko go przyjmuje
    if (box.lap > f.lap + 1) {
      const far = `${call} później`;
      if (pit.call !== far) this.add('k-przyjalem', { rank: ORDER, wait: 8, topic: 'zjazd', valid: same });
      this.pit = { ...pit, call: far, early: false };
      return;
    }
    // pod flagą zjazd przesunięty na wcześniej to zmiana planu
    if (f.neutral && last.box && !last.box.penalty && !box.penalty && last.box.lap > box.lap)
      this.add('plan-wczesniej', { rank: ORDER, wait: 6, topic: 'plan', reply: 'k-nowy-plan', valid: same });
    const byName = personal('box', f.names[f.me]);
    // opony zmienione przed zjazdem trzeba nazwać od nowa, a samo przypomnienie wystarczy po imieniu
    const id: LineId = box.penalty
      ? 'po-kare'
      : !now
        ? this.next('box-nastepne', 'box-nastepne-2')
        : pit.early && pit.call === call && byName
          ? byName
          : this.next(...CALLS[box.compound]);
    this.add(id, {
      ...{ rank: ORDER, wait: 8, topic: 'zjazd', valid: same },
      ...{
        reply: !now ? 'k-przyjalem' : f.neutral ? 'k-dobry-moment' : this.next('k-zjezdzam', 'k-boks'),
        answered: true,
      },
    });
    this.pit = { ...pit, call, early: !now };
  }

  /** Jedna klatka. dt w sekundach prawdziwego czasu, bo tyle trwa mówienie. */
  update(f: RadioFacts, dt: number): void {
    const { last } = this;
    this.time = f.time;
    this.owed += dt;
    // radio ocenia sytuację najwyżej 30 razy na sekundę wyścigu, zawsze w tych samych chwilach, żeby liczba klatek nie
    // rozstrzygała, które z dwóch prawie równoczesnych zdań padnie
    if (last && f.time > last.time && slotOf(f.time) === slotOf(last.time)) return;
    this.last = f;
    const passed = this.owed;
    this.owed = 0;
    if (last ? Math.abs(f.time - last.time) > JUMP : f.time > JUMP) this.catchUp(f);
    else this.watch(f, last ?? f, last ? Math.max(0, f.time - last.time) : 0);
    this.talk(f, passed);
  }

  // ---- co warto powiedzieć ----

  /** Po ponownym połączeniu zostaje tylko to, co wydarzy się od teraz. */
  private catchUp(f: RadioFacts): void {
    this.queue = [];
    this.pit = {
      call: f.box ? callOf(f.box) : '',
      early: !!f.box && f.box.lap > f.lap,
      held: false,
      clean: f.pit?.clean ?? true,
    };
    this.checked = true;
    this.near = { behind: '', ahead: false, held: 0, chased: 0, mist: 0 };
    this.told = { start: f.time > 0, finish: f.finished, waiting: false, rain: f.time > 0 };
    this.race.resume(f);
    this.laptime.reset();
  }

  private watch(f: RadioFacts, last: RadioFacts, step: number): void {
    const { told } = this;
    if (f.toStart > 0) {
      if (!told.start) this.beforeStart(f);
      told.start = true;
      return;
    }
    if (last.toStart > 0) told.start = false;
    if (f.session) return this.sessionRun(f, last);
    if (f.finished) return this.finish(f);
    this.boxCall(f, last);
    if (!told.start && f.time > 9) {
      told.start = true;
      const now = f.order.indexOf(f.me) + 1;
      if (f.time < 14) this.started(now, f.grid - now);
    }
    // raz na wyścig i dopiero po pierwszych zakrętach, gdy gracz może już słuchać
    if (f.weather && !told.rain && f.time > 16) {
      told.rain = true;
      if (f.weather.ahead.length && !f.weather.advice)
        this.add('pogoda-start-zmienna', { rank: ORDER, wait: 30, valid: (g) => moving(g) && !g.inPit && !g.yellow });
    }
    if (f.rain && !f.weather && !told.rain && f.time > 22) {
      told.rain = true;
      this.add('deszcz-drs', { rank: ORDER, wait: 40, valid: (g) => moving(g) && !g.inPit && !g.yellow });
    }
    if (f.cheapStop && !last.cheapStop)
      this.add(f.escort ? this.next('sc-postoj-1', 'sc-postoj-2', 'sc-okazja', 'tani-postoj') : 'tani-postoj', {
        ...{ rank: ORDER, wait: 8, topic: 'tani-postoj', rest: 30 },
        valid: (g) => g.cheapStop === true && !g.box && !g.inPit,
      });
    // szansa na tani zjazd minęła, a kierowca został: mówi o tym tylko wtedy, gdy opony naprawdę mają zapas
    if (!f.cheapStop && last.cheapStop && f.neutral && f.lap > last.lap && !f.box && (f.wear ?? 0) > 0.4)
      this.habit('k-jeszcze-jada', 'tani-postoj', 0, (g) => !!g.neutral && !g.box && !g.inPit && moving(g));
    this.escorted(f, last);
    if (f.yellow && !last.yellow && !f.neutral)
      this.add(this.next('zolta-1', 'zolta-2', 'zolta-3'), {
        ...{ rank: DANGER, wait: 3, topic: 'zolta', rest: 15, reply: 'k-wolno' },
        valid: (g) => g.yellow && !g.neutral && !g.trouble && !g.inPit,
      });
    if (!f.yellow && last.yellow && !f.neutral && !last.neutral && this.topics.has('zolta'))
      this.add(this.next('koniec-zoltej', 'zielona-3'), {
        rank: ORDER,
        wait: 3,
        topic: 'zielona',
        rest: 15,
        valid: (g) => !g.yellow && !g.neutral && !g.wreck,
      });
    if (f.lap > last.lap && last.lap > 0) {
      const left = f.laps - f.lap + 1;
      if (f.lap === f.laps) this.lastLap(f);
      else if (left === 2 && f.laps >= 4) this.twoLeft(f);
      else if ((left === 5 && f.laps >= 12) || (left === 3 && f.laps >= 8))
        this.add(left === 5 ? 'zostalo-5' : 'zostaly-3', { wait: 8, valid: clear, reply: 'k-daje-wszystko' });
      else if (f.laps >= 4 && f.lap === Math.ceil(f.laps / 2) + 1) this.add('polowa', { valid: racing });
    }
    this.race.watch(f, last, step);
    this.strategy(f);
    this.wet(f, step);
    this.sky(f, step);
    this.gaps(f, step);
  }

  // ---- trening i kwalifikacje ----

  /** Mówi tylko o własnym przejeździe gracza, bo tabelę i czasy rywali widać na ekranie. */
  private sessionRun(f: RadioFacts, last: RadioFacts): void {
    const { session: now } = f;
    const old = last.session;
    if (!now) return;
    if (!this.told.start) {
      this.told.start = true;
      if (now.kind === 'quali' && f.detail?.run) this.laptime.opening(now.part);
      else
        this.add(now.kind === 'lap' ? this.next('sesja-jedno', 'kw-jedno') : 'sesja-start', {
          ...{ rank: ORDER, wait: 8, reply: 'k-przyjalem' },
          valid: (g) => g.session?.stage === 'garage',
        });
    }
    if (now.phase !== 'break') this.laptime.watch(f, last, f === last ? 0 : Math.max(0, f.time - last.time));
    // wolne auto ustępuje samo, a inżynier mówi dlaczego
    if (f.yields && !last.yields && !f.detail)
      this.add('sesja-przepusc', {
        ...{ rank: DANGER, wait: 2, topic: 'przepusc', rest: 30 },
        valid: (g) => g.yields === true,
      });
    if (f.yellow && !last.yellow && !f.inPit)
      this.add(this.next('zolta-1', 'zolta-2', 'zolta-3'), {
        ...{ rank: DANGER, wait: 3, topic: 'zolta', rest: 15, reply: 'k-wolno' },
        valid: (g) => g.yellow && !g.trouble && !g.inPit,
      });
    if (now.phase === 'break' && old?.phase !== 'break') {
      this.laps = 0;
      const through = now.go > 0 && now.place > 0 && now.place <= now.go;
      const here = now.place > 0;
      const said =
        now.kind === 'practice' || !here
          ? 'sesja-koniec'
          : now.go > 0
            ? through
              ? 'sesja-awans'
              : 'sesja-odpadamy'
            : now.place === 1
              ? 'sesja-pole'
              : 'sesja-koniec';
      // kto odpadł wcześniej, o końcu następnych części słyszy tylko raz, na samym końcu
      if (here || now.go === 0) {
        this.queue = [];
        const reply = REPLIES[said];
        this.add(said, { rank: DANGER, wait: 8, valid: () => true, ...(reply && { reply }) });
      }
    }
  }

  private sessionEvent(e: RaceEvent, f: RadioFacts): void {
    if (this.laptime.event(e, f) || e.driverId !== f.me) return;
    const { session } = f;
    if (!session) return;
    const still: Item['valid'] = (g) => g.session?.part === session.part && g.session.phase !== 'break';
    const [what = '', detail = ''] = e.reason.split('|');
    switch (e.kind as string) {
      case 'run-call':
        return this.add('sesja-ostatnia', { rank: ORDER, wait: 4, valid: still, reply: 'k-ruszam' });
      case 'lap-start': {
        // w długim przejeździe okrążenia idą jedno po drugim, więc nie ma czego za każdym razem zapowiadać
        const run = f.detail?.run;
        if (session.kind === 'practice' && run?.programme === 'race') return;
        // zwykłe rozmowy zapowiadają co drugą próbę w kwalifikacjach, bo gracz widzi ją też na ekranie
        if (this.mode !== 'full' && session.kind === 'quali' && (run?.attempts.length ?? 0) % 2 === 1) return;
        const only = session.kind === 'lap' || (session.kind === 'quali' && !!run && (run.latest ?? 0) < run.prep);
        return this.add(session.kind === 'lap' ? 'sesja-czysto' : 'sesja-na-czas', {
          ...{ rank: ORDER, wait: 4, valid: (g: RadioFacts) => g.session?.timed === true },
          ...{
            topic: 'na czas',
            rest: 60,
            hot: true,
            reply: only ? this.next('k-na-czas', 'k-kw-daje') : ('k-na-czas' as const),
          },
        });
      }
      case 'lap-void':
        // inne powody gracz zna sam: przerwał próbę albo miał wypadek
        if (detail === 'limity toru')
          this.add('sesja-skasowane', { rank: ORDER, wait: 6, valid: still, reply: 'k-kw-szeroko' });
        return;
      case 'lap-done': {
        const place = Number(detail);
        const { go, kind } = session;
        if (this.laptime.lap(what, place, f, still)) {
          this.laps++;
          return;
        }
        const short = go > 0 && place > go;
        const id =
          what === 'slower'
            ? 'sesja-gorzej'
            : place === 1
              ? 'sesja-pierwszy'
              : short
                ? 'sesja-za-malo'
                : go > 0
                  ? 'sesja-dobry'
                  : 'sesja-poprawa';
        // pierwszy czas w sesji bez awansu nie jest jeszcze poprawą
        if (id === 'sesja-poprawa' && this.laps++ === 0) return;
        this.laps++;
        return this.add(id, {
          ...{ rank: ORDER, wait: 6, valid: kind === 'lap' ? () => true : still },
          ...(kind === 'practice' && id === 'sesja-gorzej'
            ? { hot: true, topic: 'gorzej', rest: 180 }
            : { hot: true, topic: 'okrazenie' }),
          // obietnica poprawy ma sens tylko wtedy, gdy jest jeszcze następna próba
          ...(kind !== 'lap' && short && what !== 'slower' && { reply: this.next('k-poprawie', 'k-kw-lepiej') }),
          ...(what === 'slower' && f.detail?.run?.attempts.at(-1)?.run?.error && { reply: 'k-kw-blad' as const }),
        });
      }
      case 'spin':
        return this.add('obrot', { rank: DANGER, valid: (g) => g.trouble && !g.burst, reply: 'k-obrocilo' });
      case 'retired':
        return this.add('rozbity', { rank: DANGER, wait: 8, valid: () => true, reply: 'k-caly', answered: true });
    }
  }

  private beforeStart(f: RadioFacts): void {
    if (this.checked) {
      // przed sesją nie ma świateł startowych, więc nie ma też o czym uprzedzać
      if (f.session) return;
      const wet = f.rain || (f.weather && f.weather.surface !== 'dry' && f.weather.surface !== 'line');
      const place: LineId | null =
        f.grid === 1 ? 'start-pierwszy' : f.grid > 3 && f.grid >= f.order.length - 1 ? 'start-z-tylu' : null;
      const here = STARTS[f.track];
      const id = wet
        ? this.next('start-deszcz', 'start-mokro')
        : place && this.often('pole', 2)
          ? place
          : here && this.often(here, 3)
            ? here
            : this.next('start-1', 'start-2', 'start-3', 'start-4');
      // zdanie musi się skończyć przed zgaśnięciem świateł
      this.add(id, {
        ...{ rank: ORDER, valid: (g) => g.toStart > LINES[id].seconds + 0.4 },
        reply: wet ? 'k-wiem-mokro' : this.next('k-przyjalem', 'k-skupiam'),
      });
    } else
      this.add(personal('proba', f.names[f.me]) ?? 'proba', {
        ...{ rank: ORDER, reply: this.next('k-glosno', 'k-slysze'), answered: true },
        valid: (g) => g.toStart > 3,
      });
    this.checked = true;
  }

  private warn(inside: boolean): void {
    this.add(inside ? this.next('atak-wew', 'atak-wew-2') : this.next('atak-zew', 'atak-zew-2'), {
      ...{ wait: 1, now: true, valid: racing, topic: inside ? 'atak-wew' : 'atak-zew', rest: 14 },
    });
  }

  /** „Znów” wolno powiedzieć dopiero, gdy ten sam rywal bronił się już wcześniej. */
  private defended(rival: string, e: RaceEvent, valid: Item['valid']): void {
    const known = this.defences.get(rival);
    // jedna obrona daje kilka wpisów w rejestrze
    if (known && e.time - known.time < 6) {
      known.time = e.time;
      return;
    }
    const count = known && e.time - known.time < 90 ? known.count + 1 : 1;
    this.defences.set(rival, { count, time: e.time });
    const middle = e.reason === 'środkiem';
    if (count > 1)
      this.add(middle ? this.next('znow-broni-1', 'znow-broni-3') : this.next('znow-broni-2', 'znow-broni-4'), {
        ...{ valid, topic: `znowu ${rival}`, rest: 40, reply: 'k-widze' },
      });
    else if (!middle)
      this.add(this.next('broni-1', 'broni-2', 'broni-3'), { valid, topic: `obrona ${rival}`, wait: 1.5, rest: 20 });
  }

  /** Kierowca zapowiada to, co już postanowił. Gdy plan się zmieni, zanim radio się zwolni, zdanie przepada. */
  private intends(id: LineId, topic: string, rest: number, valid: Item['valid'], wait = 1.5): void {
    this.add(id, { wait, topic, rest, now: this.quiet >= SPOKEN_REST, valid: (g) => clear(g) && valid(g) });
  }

  private attacks(rival: string, e: RaceEvent): void {
    const valid: Item['valid'] = (g) => before(g, rival, g.me) && attacking(g, rival);
    const { count = 0, time = 0 } = this.defences.get(rival) ?? {};
    // „znowu” jest prawdą po dwóch obronach, a po takiej samej uwadze inżyniera kierowca mówi już tylko o swoim wyborze
    const heard = this.time - (this.topics.get(`znowu ${rival}`) ?? -Infinity) < 40;
    const again = !e.inside && count > 1 && e.time - time < 120 && !heard;
    const id: LineId =
      e.reason === 'obok dwóch aut'
        ? 'k-obok-dwoch'
        : e.inside
          ? 'k-wewnetrzna'
          : again
            ? 'k-zewnetrzna-znowu'
            : 'k-zewnetrzna';
    this.intends(id, again ? `znowu ${rival}` : 'atak', again ? 40 : 25, valid, 1.2);
  }

  /** Spostrzeżenia i plany kierowcy, które słychać tylko w jego własnym radiu. */
  private thought(rival: string, { kind, reason, inside }: RaceEvent): void {
    const behind: Item['valid'] = (g) => before(g, rival, g.me);
    if (kind === 'chance') {
      const id = CHANCES[reason];
      // krótka okazja jest szansą dopiero wtedy, gdy kierowca naprawdę z niej korzysta; słabe wyjście widać przez całą prostą
      const uses: Item['valid'] = (g) => attacking(g, rival) || (reason === 'wolno' && g.intent?.weak === rival);
      if (id) this.intends(id, 'szansa', 60, (g) => behind(g) && uses(g));
    } else if (kind === 'feint') {
      if (inside) this.intends('k-zwod', 'zwod', 60, (g) => behind(g) && g.intent?.feints === true, 0.8);
      else this.intends('k-nabral', 'nabral', 60, (g) => behind(g) && g.intent?.mode !== 'yield', 1);
    } else if (kind === 'spray') this.intends('k-woda', 'woda', 90, (g) => g.rain === true, 2);
    else if (kind === 'plan' && reason === 'atak w następnym zakręcie')
      this.intends('k-nastepny', 'nastepny', 45, (g) => behind(g) && g.intent?.waits === rival);
    else if (kind === 'probe' && reason === 'za luką')
      this.intends('k-walcza', 'walcza', 60, (g) => behind(g) && !attacking(g, rival));
  }

  private ruling(e: RaceEvent, f: RadioFacts, mine: boolean): void {
    const [outcome, reason] = e.reason.split('|');
    const limits = e.rule?.startsWith('LIMIT-02') ?? false;
    const say = (id: LineId): void =>
      this.add(id, { rank: ORDER, wait: 6, valid: (g) => !g.finished, reply: 'k-zrozumialem', answered: true });
    if (outcome === 'drive' || outcome === 'stop') {
      if (!mine) return this.add('kara-rywala', { wait: 5, valid: racing });
      return say(outcome === 'drive' ? 'kara-przejazd' : 'kara-stop-go');
    }
    if (outcome === 'penalty') {
      if (!mine) return this.add('kara-rywala', { wait: 5, valid: racing });
      // przed zaplanowanym postojem kara nie zostanie doliczona na mecie
      if ((f.box && !f.box.penalty) || f.pit?.coming) {
        if (limits) return say('kara-w-boksie-limity');
        const known = e.rule?.startsWith('KARA-1') && (e.lead === 5 || e.lead === 10);
        return say(known ? (e.lead === 5 ? 'kara-w-boksie-5' : 'kara-w-boksie-10') : 'kara-w-boksie');
      }
      if (limits) return say('kara-limity-5');
      if (reason === 'świadomie zatrzymana korzyść' || reason === 'pozycja nie została oddana')
        return say('kara-pozycja');
      if (!e.rule?.startsWith('KARA-1')) return say('kara-ogolna');
      return say(e.lead === 5 ? 'kara-kontakt-5' : e.lead === 10 ? 'kara-kontakt-10' : 'kara-ogolna');
    }
    if (outcome === 'warning' && mine)
      return this.add(limits ? 'limity-ostrzezenie' : 'ostrzezenie', { rank: ORDER, wait: 6, valid: racing });
    if (outcome === 'racing') this.add('bez-kary', { wait: 5, valid: racing });
  }

  /** Pozycja po pierwszych zakrętach w porównaniu z polem startowym. */
  private started(now: number, gained: number): void {
    const id: LineId =
      gained > 0
        ? now === 1
          ? 'start-lider'
          : gained > 2
            ? 'start-duzy-zysk'
            : 'start-zysk'
        : gained < 0
          ? 'start-strata'
          : 'start-rowno';
    const valid: Item['valid'] = (g) => racing(g) && g.order.indexOf(g.me) + 1 === now;
    this.add(id, { valid, reply: gained > 0 ? 'k-dobrze-ruszylo' : gained < 0 ? 'k-slaby-start' : 'k-swoje' });
  }

  private twoLeft(f: RadioFacts): void {
    const attack = f.ahead !== null && f.ahead < 1.5;
    if (!attack && !(f.behind !== null && f.behind < 1.5)) return;
    const close: Item['valid'] = (g) => clear(g) && ((attack ? g.ahead : g.behind) ?? 9) < 2;
    this.add(attack ? 'dwa-atak' : 'dwa-obrona', {
      wait: 6,
      valid: close,
      reply: attack ? 'k-daje-wszystko' : 'k-pilnuje',
    });
  }

  private lastLap(f: RadioFacts): void {
    const id: LineId =
      f.behind !== null && f.behind < 1
        ? 'ostatnie-za'
        : f.ahead !== null && f.ahead < 1 && clear(f)
          ? 'ostatnie-przed'
          : 'ostatnie';
    // linia mety może wypaść w alei, wtedy wiadomość czeka na powrót na tor
    this.add(id, { rank: ORDER, wait: f.inPit ? 40 : 5, valid: (g) => racing(g) && !g.inPit });
  }

  /** Odstępy: zdanie pada, gdy sytuacja naprawdę się zmieniła, a nie przy każdym drgnięciu o dziesiątą część sekundy. */
  private gaps(f: RadioFacts, step: number): void {
    const { near } = this;
    if (f.time < 25 || f.yellow || f.neutral || f.trouble || f.inPit) return;
    const place = f.order.indexOf(f.me);
    const { ahead, behind } = f;
    // zaraz po wznowieniu wszyscy jadą blisko siebie: wystarczy jedno zdanie o tym, co z tego wynika
    if (f.time - this.slow.green < 14 && this.slow.green > 0) {
      if (behind !== null && behind < 0.6 && behind <= (ahead ?? 9))
        this.add('restart-za', { valid: (g) => clear(g) && (g.behind ?? 9) < 0.8, topic: 'restart', rest: 60 });
      else if (ahead !== null && ahead < 0.6)
        this.add('restart-przed', { valid: (g) => clear(g) && (g.ahead ?? 9) < 0.8, topic: 'restart', rest: 60 });
    }
    near.held = behind !== null && behind < 0.7 ? near.held + step : 0;
    const id = f.order[place + 1] ?? '';
    // za plecami jest już ktoś inny, więc historia zaczyna się od nowa
    if (near.behind && near.behind !== id) near.behind = '';
    if (!near.behind && near.held > 1.5) {
      near.behind = id;
      const line = personal('tuz-za', f.names[id]) ?? this.next('tuz-za-1', 'tuz-za-2', 'tuz-za-3', 'tuz-za-4');
      const valid: Item['valid'] = (g) => g.order[g.order.indexOf(g.me) + 1] === id && (g.behind ?? 9) < 1;
      this.add(line, { valid, topic: 'tuz-za', rest: 40, reply: this.next('k-pilnuje', 'k-uciekam') });
    } else if (near.behind && (behind === null || behind > 2.2)) {
      near.behind = '';
      if (behind !== null)
        this.add(this.next('uciekasz', 'odjezdzasz'), {
          valid: (g) => (g.behind ?? 0) > 1.8 && !g.finished,
          topic: 'uciekasz',
          rest: 60,
        });
    }
    near.chased = ahead !== null && ahead < 1 ? near.chased + step : 0;
    if (!near.ahead && near.chased > 1.5) {
      near.ahead = true;
      this.add(this.next('doganiasz', 'w-zasiegu', 'do-ponizej'), {
        ...{ topic: 'doganiasz', rest: 40, reply: 'k-zblizam' },
        valid: (g) => clear(g) && (g.ahead ?? 9) < 1,
      });
    } else if (near.ahead && (ahead === null || ahead > 2.2)) near.ahead = false;
  }

  /** Na mecie: o zwycięstwie mówimy dopiero, gdy nikt nie może go już odebrać. */
  private finish(f: RadioFacts): void {
    const { told } = this;
    const place = f.order.indexOf(f.me) + 1;
    const last: Extra = { rank: ORDER, wait: 12, valid: () => true };
    // za postój dziękuje tylko wtedy, gdy naprawdę dał miejsce
    const crew: LineId | null = this.race.helped ? 'k-dzieki-postoj' : null;
    const win: readonly [LineId, ...LineId[]] =
      this.battles > 2 ? ['k-walka', 'k-co-za-wyscig'] : ['k-dzieki-wszystkim', 'k-wygralismy'];
    const thanks: Extra = {
      ...last,
      reply: crew ?? this.next(...win),
      answered: true,
      valid: (g) => g.order[0] === g.me,
    };
    if (!told.finish) {
      told.finish = true;
      this.queue = [];
      if (!f.over && (f.pending || f.penalty > 0)) {
        told.waiting = place === 1;
        if (place === 1 && f.pending) this.add('meta-czekamy', last);
        else this.add('meta-kary', last);
      } else if (place === 1) this.add(this.winning(f), thanks);
      else {
        const [id, reply] = this.result(f, place);
        this.add(id, { ...last, reply: crew && place <= f.grid ? crew : reply, answered: true });
      }
    } else if (told.waiting && f.over) {
      told.waiting = false;
      if (place === 1) this.add('po-decyzji-wygrana', thanks);
      else this.add('po-decyzji-strata', { ...last, reply: 'k-szkoda', answered: true });
    }
  }

  private winning({ track, grid, order }: RadioFacts): LineId {
    if (grid > 3 && grid >= order.length - 1) return 'wygrana-powrot';
    const here = WINS[track];
    return here ? this.next(here, 'wygrana-2') : this.next('wygrana', 'wygrana-2');
  }

  /** Wynik poza zwycięstwem: najpierw to, co go najlepiej opisuje. */
  private result(f: RadioFacts, place: number): readonly [LineId, LineId] {
    const gained = f.grid - place;
    const podium = this.next('k-podium', 'k-dowiozlem');
    if (place === 2 && f.ahead !== null && f.ahead < 1) return ['zabraklo', 'k-szkoda'];
    if (gained >= 4) return ['powrot', 'k-powrot'];
    if (place === 2) return [this.next('drugi', 'podium-2'), podium];
    // przy małej stawce trzecie miejsce to też podium, więc zdanie zostaje prawdziwe
    if (place === 3) return [this.next('podium', 'podium-2'), podium];
    if (f.behind !== null && f.behind < 0.6 && this.race.defended(f.time)) return ['meta-walka', 'k-bylo-ciasno'];
    if (gained <= -3) return ['meta-strata', 'k-zawod'];
    if (gained === 0) return [this.next('meta-rowno', 'meta'), 'k-dowiozlem'];
    return ['meta', gained > 0 ? 'k-dowiozlem' : 'k-zawod'];
  }

  // ---- kolejka ----

  private add(id: LineId, x: Extra = {}): void {
    const { rank = RIVAL, wait = 2.5, now = false, cut = false, topic, rest = 0 } = x;
    const fits = x.valid ?? racing;
    // w alei serwisowej zdania o walce z rywalem są nie na miejscu, a w sesji na czas z alei się wyjeżdża i w garażu rozmawia
    const valid: Item['valid'] = rank < ORDER ? (f) => (!f.inPit || !!f.session) && fits(f) : fits;
    const { mode, time } = this;
    if ((mode === 'important' && rank < ORDER) || (x.full && mode !== 'full')) return;
    // na okrążeniu pomiarowym kierowca słyszy tylko to, bez czego nie może się obejść
    const free: Item['valid'] = rank === DANGER || x.hot ? valid : (f) => !f.session?.timed && valid(f);
    if (topic !== undefined) {
      const spoken = this.topics.get(topic);
      if (spoken !== undefined && time - spoken < rest) return;
      // nowsza wiadomość na ten sam temat zastępuje starszą, która jeszcze czeka
      this.queue = this.queue.filter((i) => i.topic !== topic);
    }
    const reply = x.reply && (mode === 'full' || (x.answered && mode !== 'important')) ? x.reply : null;
    this.queue.push({
      id,
      rank,
      until: time + wait,
      valid: free,
      now,
      cut,
      reply,
      topic: topic ?? null,
      tip: x.tip ?? null,
    });
  }

  /** Kolejny wariant zdania, żeby to samo nie padało dwa razy z rzędu. */
  private next(...ids: readonly [LineId, ...LineId[]]): LineId {
    const turn = this.turns.get(ids[0]) ?? Math.floor(Math.random() * ids.length);
    this.turns.set(ids[0], turn + 1);
    return ids[turn % ids.length]!;
  }

  private talk(f: RadioFacts, dt: number): void {
    this.queue = this.queue.filter((i) => {
      if (f.time <= i.until) return true;
      // ważna wiadomość, na którą zabrakło miejsca, zostaje chociaż w historii
      if (i.rank >= ORDER && !i.cut) this.note(i.id, i.rank, 'missed');
      return false;
    });
    const { race, session, most } = this.share;
    this.room = Math.min(most, this.room + dt * (f.session ? session : race));
    const urgent = this.queue.find((i) => i.rank === DANGER && i.valid(f));
    const cut = this.queue.find((i) => i.cut && i.valid(f));
    if (cut) {
      this.queue = this.queue.filter((i) => i !== cut);
      if (this.current) this.interrupt();
      this.answer = null;
      return this.speak(cut.id, cut, false);
    }
    const { current, answer } = this;
    if (answer) {
      answer.left -= dt;
      // zagrożenie nie czeka na dokończenie rozmowy, a odpowiedź na nieaktualne zdanie przepada
      const id = typeof answer.reply === 'function' ? answer.reply(f) : answer.reply;
      const ends = (urgent && answer.item.rank < DANGER) || !answer.item.valid(f) || !id;
      if (!ends && answer.left > 0) return;
      this.answer = null;
      if (!ends) return this.speak(id, answer.item, true);
      this.pause = 0;
      this.quiet = 0;
      this.linger = LINGER;
    }
    if (current) {
      current.left -= dt;
      const { item, replying } = current;
      // porada inżyniera też ustępuje ostrzeżeniu, a zachęta do ataku milknie, gdy pojawia się flaga
      const advice = item.rank < ORDER || (item.rank < DANGER && item.tip !== null) || item.id === 'ostatnie-przed';
      const stale = (f.yellow || f.neutral) && item.rank < ORDER && !item.valid(f);
      if (current.left > 0.4 && ((urgent && (advice || (replying && item.rank < DANGER))) || stale)) {
        this.interrupt();
        this.caption = null;
        this.pause = 0;
      } else if (current.left > 0) return;
      else {
        this.current = null;
        this.mark('heard');
        const { reply } = current.item;
        if (reply && !current.replying && !urgent && current.item.valid(f)) {
          this.answer = { reply, item: current.item, left: BEFORE_REPLY };
          return;
        }
        this.pause = BETWEEN;
        this.quiet = 0;
        this.linger = LINGER;
      }
    }
    this.pause -= dt;
    this.quiet += dt;
    this.linger -= dt;
    if (this.pause <= 0) {
      const ready = this.queue
        .filter((i) => i.valid(f) && this.allowed(i))
        .sort((a, b) => b.rank - a.rank || a.until - b.until)[0];
      if (ready) {
        this.queue = this.queue.filter((i) => i !== ready);
        return this.speak(ready.id, ready, false);
      }
    }
    // zachęta sprzed chwili nie może zostać na ekranie obok żółtej flagi
    const old = this.spoken?.item;
    const stale = (f.yellow || f.neutral) && !!old && old.rank < ORDER && !old.valid(f);
    if (this.linger <= 0 || stale) this.caption = null;
  }

  private allowed({ rank, now }: Item): boolean {
    if (rank >= ORDER) return true;
    if (this.mode !== 'full' && this.room < (rank < RIVAL ? this.share.chat : 1)) return false;
    return now || this.quiet >= this.restBefore(rank);
  }

  /** Cisza, której wymaga zdanie o tej ważności. Uwagi czekają najdłużej, żeby było słychać silnik. */
  private restBefore(rank: number): number {
    if (rank === PLACE) return SHORT_REST;
    return rank >= RIVAL ? REST : this.mode === 'full' ? CHAT_REST[1] : CHAT_REST[0];
  }

  /** Czy ostatnia wiadomość jest nadal prawdziwa, więc wolno ją odtworzyć jeszcze raz. */
  get repeatable(): boolean {
    const { spoken, last, current, answer } = this;
    return !!spoken && !!last && !current && !answer && last.time - spoken.time < REPEATABLE && spoken.item.valid(last);
  }
  /** Powtarza ostatnią wiadomość na życzenie gracza. Nieaktualna porada nie wraca. */
  repeat(): void {
    if (!this.repeatable) return;
    const { id, item } = this.spoken!;
    this.log = this.log.slice(1);
    this.speak(id, item, true);
  }

  private note(id: LineId, rank: number, state: RadioNote['state']): void {
    const { who, text, seconds } = lineOf(id);
    const note: RadioNote = {
      ...{ id: ++this.notes, who: who as Caption['who'], text, lap: Math.max(1, this.last?.lap ?? 1), state },
      ...{ urgent: rank === DANGER, plan: PLANS.has(id), seconds: seconds + OPENING + LINGER },
    };
    this.log = [note, ...this.log].slice(0, KEPT);
  }
  private mark(state: RadioNote['state']): void {
    this.log = this.log.map((n) => (n.state === 'now' ? { ...n, state } : n));
  }
  private interrupt(): void {
    this.speaker.hush();
    this.current = null;
    this.mark('cut');
  }

  private speak(id: LineId, item: Item, replying: boolean): void {
    const { who, text, seconds } = lineOf(id);
    if (item.topic !== null) this.topics.set(item.topic, this.time);
    if (item.tip !== null) this.tip.said.add(item.tip);
    if (ANNOUNCED.has(id)) this.story = { rival: this.last?.intent?.rivalId ?? '', time: this.time };
    if (!replying) this.room = Math.max(0, this.room - 1);
    this.current = { item, left: seconds + OPENING, replying };
    this.spoken = { id, item, time: this.time };
    this.note(id, item.rank, 'now');
    this.caption = { who: who as Caption['who'], text };
    if (id === 'czekaj' || id === 'kolo' || id === 'kara-stoimy') this.pit.held = true;
    if (this.mode !== 'captions') this.speaker.say(id);
  }
}

/** Wezwanie do boksu w jednym napisie: inne opony albo okrążenie to nowa rozmowa. */
const callOf = (box: NonNullable<RadioFacts['box']>): string => `${box.penalty ?? box.compound}${box.lap}`;
/** Kwestie z imieniem są tylko w prywatnych plikach (src/local.ts). Kto ich nie ma, słyszy zdanie bez imienia. */
const personal = (line: string, name: string | undefined): LineId | null => {
  const id = `${line}-${name?.trim().toLocaleLowerCase('pl')}`;
  return id in LOCAL.lines ? (id as LineId) : null;
};
const lineOf = (id: LineId): LocalLine => (LOCAL.lines[id] ?? LINES[id]) as LocalLine;
