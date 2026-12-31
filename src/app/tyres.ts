/** Opony gracza do pokazania na ekranie. Tylko odczyt: liczby pochodzą z wyścigu i z tej samej prognozy, co zużycie. */
import { tyreForecast } from '../sim/forecast.ts';
import { STEPS_PER_SECOND, TYRES, type Compound, type Tempo } from '../sim/params.ts';
import type { Race } from '../sim/race.ts';
import { tyreFeel, type TyreFeel, type Tyres } from '../sim/tyres.ts';

export interface TyreView {
  readonly compound: Compound;
  /** 1: nowe, 0: skończone. */
  readonly wear: number;
  readonly feel: TyreFeel;
  /** Temperatura uśredniona z ostatnich chwil (°C) i krok, z którego pochodzi: od niej zależy słowo na ekranie. */
  readonly warmth: number;
  readonly step: number;
  /** Na ile okrążeń wystarczą w każdym tempie i ile okrążeń zostało do mety. */
  readonly laps: Readonly<Record<Tempo, number>>;
  readonly toGo: number;
  /**
   * Te same progi, o których mówi inżynier: low (20%) czas na zjazd, risk (10%) mogą nie dojechać, loose (5%) opona
   * puszcza, gone: kondycja spadła do zera. Rady zjazdu nie ma, gdy w tym tempie opony wystarczą do mety.
   */
  readonly warning: 'low' | 'risk' | 'loose' | 'gone' | null;
}

const [LOW, RISK, LOOSE] = TYRES.marks;
/**
 * Na okrążeniu temperatura waha się o kilkanaście stopni: rośnie w zakrętach i spada na prostych. Słowo na ekranie mówi
 * o średniej z tylu sekund i zmienia się dopiero po wyraźnym powrocie w okno pracy (°C), więc nie miga.
 */
const AVERAGE = 40;
const CALM = 3;

/** Temperatura jednym słowem, spokojniejsza niż w symulacji. before: ostatnio pokazane słowo. */
export function calmFeel(tyres: Pick<Tyres, 'compound' | 'temperature'>, before: TyreFeel | null): TyreFeel {
  const { cold, hot } = TYRES.compounds[tyres.compound];
  if (before === 'hot' && tyres.temperature > hot - CALM) return 'hot';
  if (before === 'cold' && tyres.temperature < cold + CALM) return 'cold';
  return tyreFeel(tyres);
}

/** before: poprzedni stan tego samego auta, żeby słowo o temperaturze nie migało. */
export function tyreView(race: Race, driverId: string, before: TyreView | null): TyreView {
  const car = race.car(driverId);
  const { tyres, tempo, distance, finishTime } = car;
  const laps = tyreForecast(race.track, car);
  // w treningu i kwalifikacjach nie ma mety, do której trzeba dojechać na tych oponach
  const toGo = race.session ? 0 : Math.max(0, race.config.laps - Math.max(0, distance) / race.track.length);
  const same = before?.compound === tyres.compound && before.step <= race.step ? before : null;
  const part = same ? Math.min(1, (race.step - same.step) / STEPS_PER_SECOND / AVERAGE) : 1;
  const warmth = same ? same.warmth + (tyres.temperature - same.warmth) * part : tyres.temperature;
  const { wear } = tyres;
  const enough = laps[tempo] >= toGo;
  const warning =
    wear === 0 ? 'gone' : wear <= LOOSE ? 'loose' : enough || wear > LOW ? null : wear <= RISK ? 'risk' : 'low';
  return {
    compound: tyres.compound,
    wear: tyres.wear,
    feel: calmFeel({ compound: tyres.compound, temperature: warmth }, same?.feel ?? null),
    warmth,
    step: race.step,
    laps,
    toGo,
    warning: finishTime !== null ? null : warning,
  };
}
