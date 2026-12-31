/**
 * Zmienna pogoda oczami gracza: co pada, dokąd to zmierza, ile wody leży na torze i jedna rada o oponach. Wynika z tych
 * samych warunków i z tego samego rachunku, z których korzystają rywale, więc przyszłości nie zna nikt. Tylko odczyt.
 */
import { isSlick, TYRES, type Compound } from '../sim/params.ts';
import type { Race } from '../sim/race.ts';
import { trackInfo } from '../sim/track.ts';
import type { CarState } from '../sim/types.ts';
import { expectedRain, fallingOf, type Falling } from '../sim/weather.ts';

/** Nawierzchnia słowem: line to sucha linia, choć obok nadal leży woda. */
export type Surface = 'dry' | 'line' | 'damp' | 'wet' | 'flooded';
export type WeatherAdviceId =
  /** Zjazd: przejściówki, pełne deszczówki, powrót na przejściówki i na slicki. */
  | 'to-i'
  | 'sector-1'
  | 'sector-2'
  | 'sector-3'
  | 'to-w'
  | 'flood'
  | 'back-i'
  | 'to-slick'
  /** Jazda dalej: krótki deszcz, blisko do mety, pierwsze krople, deszcz ustał. */
  | 'wait'
  | 'home'
  | 'drops'
  | 'over'
  /** Zapowiedź: zaraz i za kilka okrążeń. */
  | 'soon'
  | 'ahead'
  /** Deszczowe opony przegrzewają się na schnącym torze. */
  | 'heat';
export interface WeatherAdvice {
  readonly id: WeatherAdviceId;
  readonly text: string;
  /** Opony, po które warto zjechać, albo null, gdy nie warto. */
  readonly compound: Compound | null;
}
/** Zapowiadana zmiana w okrążeniach od teraz. */
export interface AheadView {
  readonly from: number;
  readonly to: number;
  readonly falling: Falling;
  /** Pewność w procentach, co 10. */
  readonly chance: number;
}
export interface WeatherView {
  readonly falling: Falling;
  readonly trend: 'up' | 'down' | 'steady';
  readonly surface: Surface;
  readonly sectors: readonly [Surface, Surface, Surface];
  readonly ahead: readonly AheadView[];
  readonly advice: WeatherAdvice | null;
  /** Dyrekcja wyłączyła DRS, bo tor jest mokry. */
  readonly drsShut: boolean;
  /** Woda na linii jazdy na kolejnych okrążeniach od następnego (0..1), jeśli prognoza się sprawdzi. */
  readonly water: readonly number[];
}

/** Od tylu wody (0..1) tor jest wilgotny, mokry i zalany. */
const WORDS = [0.05, 0.24, 0.62] as const;
/** Rada o zjeździe pada, gdy rachunek daje tyle sekund, a znika dopiero, gdy zostanie z nich mało. */
const CALL = [2.5, 0.5] as const;
/** Woda na linii (0..1): od tylu inżynier proponuje zjazd, przy tylu jest jej bardzo dużo, a poniżej tylu linia wysycha. */
const LEAST = 0.12;
const FLOOD = 0.5;
const DRYING = 0.28;
/** Zmiana opadu, od której można mówić o trendzie, i na ile okrążeń patrzy. */
const TREND = [0.07, 1.5] as const;
/** Do tylu okrążeń przed metą nowe opony już się nie zwrócą. */
const HOME = 3;
/** O tyle °C ponad oknem pracy opony naprawdę się przegrzewają. */
const HEAT = 7;

const surfaceOf = (line: number, side: number): Surface =>
  line >= WORDS[2] ? 'flooded' : line >= WORDS[1] ? 'wet' : line >= WORDS[0] ? 'damp' : side >= 0.16 ? 'line' : 'dry';

const laps = (from: number, to: number): string => {
  const [a, b] = [Math.max(1, Math.round(from)), Math.max(1, Math.round(to))];
  return a === b ? `ok. ${a} okr.` : `${a}–${b} okr.`;
};
const SECTORS = ['Pierwszy', 'Drugi', 'Trzeci'] as const;

/** before: ostatnio pokazany stan tego samego wyścigu, żeby rada nie migała na granicy opłacalności. */
export function weatherView(race: Race, car: CarState, before: WeatherView | null = null): WeatherView | null {
  const { conditions, water, track, config } = race;
  if (!conditions || !water) return null;
  const { rain, time, outlook } = conditions;
  const { lap } = trackInfo(track.id);
  const [end1, end2] = track.sectorEnds;
  const side = water.side.reduce((a, b) => a + b, 0) / water.zones;
  const parts = [water.mean(0, end1), water.mean(end1, end2), water.mean(end2)] as const;
  const later = expectedRain(rain, outlook, time + lap * TREND[1], 0) - rain;
  const plan = race.weatherPlan(car);
  const left = config.laps - Math.max(0, car.distance) / track.length;
  const ahead = outlook
    .map((a) => ({
      ...{ from: Math.max(0, a.from - time) / lap, to: Math.max(0, a.to - time) / lap },
      ...{ falling: fallingOf(a.rain), chance: Math.round(a.chance * 10) * 10 },
    }))
    // zmiana, która właśnie się kończy, nie jest już zapowiedzią
    .filter((a, i, all) => a.from < left && a.falling !== (i ? all[i - 1]!.falling : fallingOf(rain)));
  const view = {
    falling: fallingOf(rain),
    trend: later > TREND[0] ? ('up' as const) : later < -TREND[0] ? ('down' as const) : ('steady' as const),
    surface: surfaceOf(water.level, side),
    sectors: parts.map((w) => surfaceOf(w, side)) as unknown as WeatherView['sectors'],
    ahead,
    drsShut: race.drsView(car.driverId).status === 'wet',
    water: plan?.water ?? [],
  };
  return { ...view, advice: advise(race, car, view, parts, left, plan, before) };
}

function advise(
  race: Race,
  car: CarState,
  { falling, ahead, surface }: Pick<WeatherView, 'falling' | 'ahead' | 'surface'>,
  parts: readonly [number, number, number],
  left: number,
  plan: ReturnType<Race['weatherPlan']>,
  before: WeatherView | null,
): WeatherAdvice | null {
  if (car.pit || car.burst || car.out || car.finishTime !== null || race.phase === 'finished') return null;
  const now = car.tyres.compound;
  const dry = isSlick(now);
  const level = race.water!.level;
  const say = (id: WeatherAdviceId, text: string, compound: Compound | null = null): WeatherAdvice => ({
    ...{ id, text, compound },
  });
  const order = car.box && !car.box.penalty ? car.box : null;
  const said = before?.advice;
  const calling = said != null && (said.compound !== null || said.id === 'soon' || said.id === 'drops');
  const change = plan && plan.compound !== now && isSlick(plan.compound) && dry ? null : plan;
  if (change && change.compound !== now && change.gain > CALL[calling ? 1 : 0] && order?.compound !== change.compound) {
    const { compound } = change;
    // rada mówi o tym, co już leży na torze; gdy woda dopiero nadejdzie, inżynier tylko uprzedza
    const pouring = falling !== 'none' || level > WORDS[0];
    if (dry && !(pouring && level > LEAST))
      return compound === 'I' || compound === 'W'
        ? pouring
          ? say(
              'drops',
              `Zaczyna padać: na razie slicki, potem możliwe ${compound === 'W' ? 'deszczówki' : 'przejściówki'}`,
            )
          : say('soon', `Nadchodzi deszcz: możliwy zjazd po ${compound === 'W' ? 'deszczówki' : 'przejściówki'}`)
        : null;
    if (compound === 'W')
      return dry && level > FLOOD
        ? say('flood', 'Bardzo dużo wody: zjedź po pełne deszczówki', 'W')
        : say('to-w', 'Wody przybywa: pełne deszczówki będą bezpieczniejsze', 'W');
    if (compound !== 'I')
      return level < DRYING ? say('to-slick', 'Linia wyschła: możemy wrócić na slicki', compound) : null;
    if (now === 'W') return say('back-i', 'Wody ubywa: przejściówki będą szybsze', 'I');
    const wet = parts.map((w) => w > WORDS[1]);
    const only = wet.indexOf(true);
    return wet.filter(Boolean).length === 1
      ? say(`sector-${(only + 1) as 1 | 2 | 3}`, `${SECTORS[only]!} sektor jest już mokry: proponuję przejściówki`, 'I')
      : say('to-i', 'Slicki tracą przyczepność: proponuję przejściówki', 'I');
  }
  // zjazd już zamówiony: decyzja zapadła, a o pogodzie mówi mapa
  if (order) return null;
  const front = ahead[0];
  if (dry) {
    if (falling !== 'none' && level > WORDS[0])
      return left <= HOME
        ? say('home', 'Do mety już blisko: dojedźmy na tych oponach')
        : level > 0.12 && plan
          ? say('wait', 'Zjazd się teraz nie opłaci: zostajemy na slickach')
          : say('drops', 'Zaczyna kropić: na razie zostajemy na slickach');
    if (falling !== 'none') return say('drops', 'Zaczyna kropić: na razie zostajemy na slickach');
    if (surface !== 'dry') return say('over', 'Deszcz ustał, ale poza linią wciąż jest ślisko');
    if (front && front.falling !== 'none')
      return front.from < 1
        ? say('soon', 'Zaraz może zacząć padać')
        : say('ahead', `Możliwy deszcz za ${laps(front.from, front.to)}: poczekaj, jeśli opony wytrzymają`);
    return null;
  }
  if (falling === 'none' && surface !== 'dry' && surface !== 'line' && before?.falling !== 'none' && level > WORDS[0])
    return say('over', 'Deszcz ustał, ale poza linią wciąż jest ślisko');
  // na mocno mokrym torze woda sama chłodzi bieżnik, a gdy pada, zaraz będzie jej więcej
  const { hot } = TYRES.compounds[now];
  if (falling === 'none' && level < DRYING && car.tyres.temperature > hot + (before?.advice?.id === 'heat' ? 0 : HEAT))
    return say('heat', 'Opony na deszcz się grzeją: na prostych szukaj wody');
  return null;
}
