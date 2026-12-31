/** Słowa i opisy ekranów menu: odmiana po liczbach, daty, warunki wyścigu i opisy torów. */
import type { RaceRecord } from '../../app/history.ts';
import { PERSONA_NAMES } from '../../sim/battle/traits.ts';
import { CHARACTERS, type RaceSetup } from '../../sim/setup.ts';
import { trackInfo } from '../../sim/track.ts';
import type { Country } from './parts.tsx';
import monaco from './img/monaco.jpg';
import interlagos from './img/interlagos.jpg';
import spa from './img/spa-francorchamps.jpg';
import spielberg from './img/spielberg.jpg';
import monza from './img/monza.jpg';
import poznan from './img/poznan.jpg';

/** 1 osoba, 2 osoby, 5 osób. */
export function count(n: number, one: string, few: string, many: string): string {
  const [ten, hundred] = [n % 10, n % 100];
  return `${n} ${n === 1 ? one : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many}`;
}
export const lapsWord = (n: number): string => count(n, 'okrążenie', 'okrążenia', 'okrążeń');

type Mood = Pick<RaceSetup, 'timeOfDay' | 'weather'>;
const SKY: Readonly<Record<RaceSetup['weather'], string>> = { dry: 'sucho', rain: 'ulewa', dynamic: 'zmienna pogoda' };
/** Pogoda wybrana w zasadach, jednym słowem. */
export const skyText = (weather: RaceSetup['weather']): string => SKY[weather];
export const moodText = ({ timeOfDay, weather }: Mood): string =>
  `${timeOfDay === 'night' ? 'noc' : 'dzień'}, ${skyText(weather)}`;
/** Krótki opis warunków do wyników: null, gdy jest zwyczajnie, czyli sucho i w dzień. */
export const moodName = (mood: Mood): string | null =>
  mood.timeOfDay === 'day' && mood.weather === 'dry' ? null : moodText(mood);

/** Charakter kierowcy i jego opis. null, gdy w tym wyścigu wszyscy jeżdżą jednakowo. */
export const characterOf = (
  id: string,
  { characters }: Pick<RaceSetup, 'characters'>,
): readonly [string, string] | null => (characters === 'varied' ? PERSONA_NAMES[CHARACTERS[id]!] : null);

/** O tyle dłuższe jest okrążenie w czasie ulewy, a przy zmiennej pogodzie średnio. */
const LONGER: Readonly<Record<RaceSetup['weather'], number>> = { dry: 1, rain: 1.15, dynamic: 1.06 };
/** Czas wyścigu w minutach. Zależy od toru i pogody. */
export function minutes({ track, laps, weather }: Pick<RaceSetup, 'track' | 'laps' | 'weather'>): string {
  const n = Math.round((laps * trackInfo(track).lap * LONGER[weather]) / 60);
  return n < 60 ? count(n, 'minuta', 'minuty', 'minut') : `${Math.floor(n / 60)} godz. ${n % 60} min`;
}
export const kilometres = (metres: number): string => `${(metres / 1000).toFixed(1).replace('.', ',')} km`;

/** dzisiaj, wczoraj albo data. */
export function when(at: number, now = Date.now()): string {
  const day = (t: number): number => new Date(new Date(t).toDateString()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return 'dzisiaj';
  if (days === 1) return 'wczoraj';
  return new Date(at).toLocaleDateString('pl', { day: 'numeric', month: 'long' });
}
export const seconds = (v: number, digits = 1): string => `${v.toFixed(digits).replace('.', ',')} s`;

export interface Place {
  readonly country: string;
  readonly flag?: Country;
  readonly about: string;
  readonly tip: string;
  readonly picture?: string;
  /** Kolor karty toru, który nie ma jeszcze zdjęcia. */
  readonly color: string;
  /** Nazwa na małej karcie, gdy pełna się na niej nie mieści. */
  readonly short?: string;
  /** Dopisek przy torze spoza kalendarza Grand Prix. */
  readonly label?: string;
  /** Nazwa weekendu, gdy takiego wyścigu naprawdę nie ma. */
  readonly event?: string;
  /** Skąd pochodzi nitka, gdy nie z f1-circuits. */
  readonly credit?: string;
}
const PLACES: Readonly<Record<string, Place>> = {
  monza: {
    country: 'Włochy',
    flag: 'it',
    about: 'Park, stare trybuny, fragment dawnego owalu',
    tip: 'Długie proste nagradzają cień aerodynamiczny. Zostaw Boost na pierwszą szykanę.',
    picture: monza,
    color: '#4a5a33',
  },
  monaco: {
    country: 'Monako',
    flag: 'mc',
    about: 'Port, tunel, bariery tuż przy torze',
    tip: 'Pozycja startowa jest warta więcej niż tempo.',
    picture: monaco,
    color: '#174a6b',
  },
  spielberg: {
    country: 'Austria',
    flag: 'at',
    about: 'Wzgórza Styrii i krótkie okrążenie',
    tip: 'W pierwszej połowie okrążenia są trzy proste zakończone mocnym hamowaniem, czyli trzy okazje do ataku.',
    picture: spielberg,
    color: '#5b2a3a',
  },
  interlagos: {
    country: 'Brazylia',
    flag: 'br',
    about: 'Niecka w środku São Paulo, jazda w lewo',
    tip: 'Kto dobrze wyjdzie z Junção, ma cień przez cały podjazd do mety i atakuje w S do Senna.',
    picture: interlagos,
    color: '#1f5a3a',
  },
  spa: {
    country: 'Belgia',
    flag: 'be',
    about: 'Las w Ardenach i najdłuższe okrążenie w kalendarzu',
    tip: 'Dobre wyjście z La Source daje cień aż do Les Combes. Tam najłatwiej wyprzedzić.',
    picture: spa,
    color: '#23402c',
    short: 'Spa',
  },
  poznan: {
    country: 'Polska',
    flag: 'pl',
    label: 'Tor dodatkowy',
    event: 'Grand Prix Polski, weekend zmyślony na potrzeby gry',
    about: 'Płaski tor w sosnowym lesie, tuż przy lotnisku Ławica',
    tip: 'Dobre wyjście z T14 daje cień i DRS przez całą prostą startową. Hamowanie przed Dużą patelnią to najlepsza okazja do ataku.',
    credit: 'Nitka i wysokości: pomiar na danych GUGiK. Mapa: OpenStreetMap, ODbL.',
    picture: poznan,
    color: '#7a2430',
  },
};
export const placeInfo = (track: string): Place =>
  PLACES[track] ?? { country: '', about: 'Nowy tor', tip: 'Poznaj go w krótkim wyścigu.', color: '#4a5a33' };

const WHERE: Readonly<Record<RaceRecord['where'], string>> = {
  solo: 'szybki wyścig',
  siec: 'ze znajomymi',
  sezon: 'runda sezonu',
};
export const whereText = (r: RaceRecord): string =>
  `${WHERE[r.where]}${r.session ? (r.session === 'sprint' ? ', sprint' : ', wyścig weekendu') : ''}`;
