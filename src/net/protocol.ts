/** Język, którym przeglądarka rozmawia z serwerem gry. Obie strony mają ten sam plik. */
import { readLook, type Look } from '../look/look.ts';
import { COMPOUNDS, TEMPOS } from '../sim/params.ts';
import type { Compound } from '../sim/pit/state.ts';
import type { SavedRace } from '../sim/race.ts';
import { SKY_CHOICES, type SkyStart } from '../sim/weather.ts';
import {
  CAR_CHOICES,
  CHARACTER_CHOICES,
  CONTACT_CHOICES,
  CREW_CHOICES,
  DRIVERS,
  DRS_CHOICES,
  LAYOUT_CHOICES,
  lapsOn,
  STOP_CHOICES,
  TIME_CHOICES,
  HELP_CHOICES,
  FORMAT_CHOICES,
  CAR_PACE_CHOICES,
  SCENARIO_CHOICES,
  WEATHER_CHOICES,
  type RaceSetup,
} from '../sim/setup.ts';
import { TRACKS } from '../sim/track.ts';
import { PROGRAMMES, RUNS } from '../sim/quali.ts';
import { fitFormat, type SessionPlan, type WeekendInfo } from '../weekend/weekend.ts';
import type { Command, Order, RaceConfig } from '../sim/types.ts';

/** Zwiększ przy każdej zmianie wiadomości: stara karta przeglądarki dostanie wtedy prośbę o odświeżenie. */
export const PROTOCOL = 20;
/** Co ile kroków serwer potwierdza, dokąd wolno liczyć (20 razy na sekundę). */
export const TICK_EVERY = 3;
/** Co ile kroków każdy gracz porównuje swój stan z serwerem (5 s). */
export const CHECK_EVERY = 300;
/** Tylu ludzi mieści pokój. Bolidów może być więcej: wolnymi jedzie komputer. */
export const MAX_PLAYERS = 5;
export const NAME_LENGTH = 14;

/** Kody zamknięcia połączenia, po których przeglądarka nie próbuje łączyć się sama. */
export const CLOSE = { elsewhere: 4001, refused: 4002 } as const;
/** Pokój jest pełny: miejsce może się zwolnić, więc przeglądarka próbuje dalej sama. */
export const FULL = 4003;
/** Najkrótszy klucz miejsca, jaki przyjmuje serwer. */
export const TOKEN_LENGTH = 16;

export type FromClient =
  | {
      readonly t: 'hello';
      readonly protocol: number;
      readonly model: number;
      readonly rules: string;
      readonly room: string;
      /**
       * Klucz miejsca. Losuje go przeglądarka jeszcze przed pierwszym połączeniem, więc ponowienie próby, na którą
       * odpowiedź nie dotarła, trafia na to samo miejsce, a nie zajmuje drugiego.
       */
      readonly token: string;
      /** Klucz gospodarza, ma go tylko osoba, która uruchomiła serwer. */
      readonly host?: string;
    }
  | { readonly t: 'name'; readonly name: string }
  | { readonly t: 'seat'; readonly driverId: string }
  | { readonly t: 'ready'; readonly on: boolean }
  /** Wygląd mojego bolidu; null: barwy drużyny. */
  | { readonly t: 'look'; readonly look: Look | null }
  /** Opony, na których chcę ruszyć. Gdy przy pogodzie wyścigu nie wolno ich założyć, serwer daje podpowiedziane. */
  | { readonly t: 'tyres'; readonly compound: Compound }
  /** move: gospodarz wie, że mniejsza stawka przesadzi graczy na inne bolidy. Bez tego serwer odmawia. */
  | ({ readonly t: 'setup'; readonly move?: boolean } & RaceSetup)
  | { readonly t: 'free'; readonly driverId: string }
  /** after: numer wyścigu, po którym ma ruszyć następny. Druga kopia tego samego polecenia już nic nie zaczyna. */
  | { readonly t: 'start'; readonly after: number }
  /** Moja prezentacja się skończyła i tor jest gotowy: ze mną można zapalać światła. */
  | { readonly t: 'placed'; readonly race: number }
  | { readonly t: 'lobby' }
  /** Gospodarz kończy weekend przed czasem. */
  | { readonly t: 'endWeekend' }
  | ({
      readonly t: 'cmd';
      readonly race: number;
      /** Kolejny numer polecenia tego gracza: powtórka z tym samym numerem nie działa drugi raz. */
      readonly n: number;
      readonly driverId: string;
    } & Order)
  | { readonly t: 'check'; readonly race: number; readonly step: number; readonly hash: string };

export interface Player {
  readonly name: string;
  readonly driverId: string;
  readonly host: boolean;
  readonly ready: boolean;
  readonly online: boolean;
  /** Czas w obie strony (ms) albo null, zanim zostanie zmierzony. */
  readonly ping: number | null;
}

export interface RoomState extends RaceSetup {
  readonly phase: 'lobby' | 'race';
  readonly players: readonly Player[];
  /** Ile wyścigów ruszyło w tym pokoju. */
  readonly races: number;
  /** Zmienna pogoda: warunki i prognoza najbliższego wyścigu. Dokładnego przebiegu serwer nikomu nie wysyła. */
  readonly forecast: SkyStart | null;
  /** Dlaczego nie można jeszcze zacząć albo null, gdy można. */
  readonly waiting: string | null;
  /** Trwający albo właśnie skończony weekend. Null: szybki wyścig albo weekend jeszcze się nie zaczął. */
  readonly weekend: WeekendInfo | null;
  /** Wiadomość serwera dla gospodarza, na przykład o zapisie, którego nie da się wznowić. */
  readonly notice: string | null;
}

export interface RaceInfo {
  readonly race: number;
  readonly config: RaceConfig;
  /** Kto prowadzi które auto: identyfikator kierowcy → nazwa gracza. */
  readonly names: Readonly<Record<string, string>>;
  /** Sesja weekendu albo null w szybkim wyścigu. */
  readonly stage: SessionPlan | null;
}

export type FromServer =
  | { readonly t: 'welcome'; readonly driverId: string; readonly host: boolean }
  | { readonly t: 'you'; readonly driverId: string }
  | { readonly t: 'room'; readonly room: RoomState }
  /** Wygląd bolidu, wysyłany tylko po zmianie i po wejściu do pokoju, bo z obrazkami bywa duży. */
  | { readonly t: 'look'; readonly driverId: string; readonly look: Look | null }
  /** hold: wyścig stoi na pierwszym kroku, aż wszyscy obejrzą prezentację. Rusza razem z pierwszym potwierdzonym krokiem. */
  | ({ readonly t: 'race'; readonly hold: boolean } & RaceInfo)
  /** Stan w toku: po powrocie do gry albo po wykryciu różnicy. n: ostatnie polecenie tego gracza przyjęte przez serwer. */
  | ({ readonly t: 'state'; readonly saved: SavedRace; readonly n: number; readonly hold: boolean } & RaceInfo)
  | { readonly t: 'cmd'; readonly race: number; readonly command: Command }
  /** Wszystkie polecenia dla kroków przed step zostały już wysłane. */
  | { readonly t: 'tick'; readonly race: number; readonly step: number }
  | { readonly t: 'ack'; readonly race: number; readonly n: number; readonly reason: string | null }
  | { readonly t: 'error'; readonly text: string };

/** JSON gubi nieskończoność i minus zero, a stan wyścigu musi przejść przez sieć co do bitu. */
const SPECIAL: ReadonlyArray<[string, number]> = [
  ['#inf', Infinity],
  ['#-inf', -Infinity],
  ['#-0', -0],
];
export const pack = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    typeof v === 'number' ? (SPECIAL.find(([, n]) => Object.is(n, v))?.[0] ?? v) : v,
  );
export const unpack = <T>(text: string): T =>
  JSON.parse(text, (_, v: unknown) =>
    typeof v === 'string' && v[0] === '#' ? (SPECIAL.find(([s]) => s === v)?.[1] ?? v) : v,
  ) as T;

/** Nazwa gracza: bez znaków sterujących i bez #, które oznacza liczby specjalne. */
export const cleanName = (name: string): string =>
  name
    .replace(/[\p{C}#<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_LENGTH)
    .trim();

/** Sprawdza wiadomość z sieci. Wszystko, co nie ma dokładnie oczekiwanego kształtu, daje null. */
export function readClient(text: string): FromClient | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  if (m.t === 'look') {
    // dalej idzie kopia złożona ze sprawdzonych pól, a nie to, co przysłał gracz
    const look = readLook(m.look);
    return look || m.look === null ? { t: 'look', look } : null;
  }
  const str = (v: unknown, max = 64): v is string => typeof v === 'string' && v.length <= max;
  const int = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
  const one = (v: unknown, choices: readonly unknown[]): boolean => choices.includes(v);
  const car = (v: unknown): v is string => DRIVERS.some((d) => d.id === v);
  const order = (o: Record<string, unknown>): boolean => {
    switch (o.type) {
      case 'tempo':
        return one(o.tempo, TEMPOS);
      case 'defend':
      case 'boost':
        return true;
      case 'drs':
        return one(o.drs, ['auto', 'manual', 'press']);
      case 'keep':
        return typeof o.on === 'boolean';
      case 'serve':
        return int(o.lap);
      case 'run':
        return (
          one(o.run, RUNS) &&
          (o.run !== 'go' || one(o.compound, COMPOUNDS)) &&
          (o.run !== 'program' || one(o.program, PROGRAMMES)) &&
          ((o.run !== 'again' && o.run !== 'auto') || typeof o.on === 'boolean')
        );
      case 'pit':
        return (
          (o.compound === null || one(o.compound, COMPOUNDS)) &&
          int(o.lap) &&
          (o.wing === undefined || typeof o.wing === 'boolean')
        );
      default:
        return false;
    }
  };
  const ok = ((): boolean => {
    switch (m.t) {
      case 'hello':
        return (
          int(m.protocol) &&
          int(m.model) &&
          str(m.rules) &&
          str(m.room) &&
          str(m.token) &&
          m.token.length >= TOKEN_LENGTH &&
          (m.host === undefined || str(m.host))
        );
      case 'name':
        return str(m.name);
      case 'seat':
      case 'free':
        return car(m.driverId);
      case 'ready':
        return typeof m.on === 'boolean';
      case 'tyres':
        return one(m.compound, COMPOUNDS);
      case 'setup':
        return (
          one(
            m.track,
            TRACKS.map((t) => t.id),
          ) &&
          one(m.format, FORMAT_CHOICES) &&
          typeof m.practice === 'boolean' &&
          int(m.laps) &&
          m.laps === lapsOn(String(m.track), Number(m.laps)) &&
          m.laps === fitFormat(m as unknown as RaceSetup).laps &&
          one(m.cars, CAR_CHOICES) &&
          one(m.layout, LAYOUT_CHOICES) &&
          one(m.drs, DRS_CHOICES) &&
          one(m.contacts, CONTACT_CHOICES) &&
          one(m.stops, STOP_CHOICES) &&
          one(m.crew, CREW_CHOICES) &&
          one(m.timeOfDay, TIME_CHOICES) &&
          one(m.weather, WEATHER_CHOICES) &&
          one(m.sky, SKY_CHOICES) &&
          one(m.scenario, SCENARIO_CHOICES) &&
          one(m.characters, CHARACTER_CHOICES) &&
          one(m.carPace, CAR_PACE_CHOICES) &&
          one(m.help, HELP_CHOICES) &&
          (m.move === undefined || typeof m.move === 'boolean')
        );
      case 'start':
        return int(m.after);
      case 'placed':
        return int(m.race);
      case 'lobby':
      case 'endWeekend':
        return true;
      case 'cmd':
        return int(m.race) && int(m.n) && car(m.driverId) && order(m);
      case 'check':
        return int(m.race) && int(m.step) && str(m.hash, 8);
      default:
        return false;
    }
  })();
  return ok ? (m as unknown as FromClient) : null;
}
