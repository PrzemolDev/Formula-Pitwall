/** Stan boksów dla interfejsu, widziany oczami jednego gracza. Tylko odczyt: niczego nie rozstrzyga. */
import { lapsAt, steadyOn } from '../sim/forecast.ts';
import { compoundsOn, DT, STEPS_PER_SECOND, type Tempo } from '../sim/params.ts';
import { pitForecast, type PitForecast } from '../sim/pit/forecast.ts';
import { firstStop, stopWindow } from '../sim/pit/advice.ts';
import { outlook, type Outlook } from '../sim/pit/plan.ts';
import { wetAfter } from '../sim/pit/weather-plan.ts';
import type { BoxOrder, Compound, PitPhase, PitRecord, Tyres } from '../sim/pit/state.ts';
import type { Worn } from '../sim/pit/advice.ts';
import type { Race } from '../sim/race.ts';
import type { Track } from '../sim/track.ts';
import type { CarState } from '../sim/types.ts';
import { freshTyres } from '../sim/tyres.ts';
import { missedPass, type PassKind } from '../rules/stewards.ts';
import type { TyreView } from './tyres.ts';

/** Co dzieje się przy jednym kole. */
export type WheelStatus = 'waiting' | 'off' | 'bare' | 'on' | 'retry' | 'done';

export interface PitLive {
  readonly driverId: string;
  readonly phase: PitPhase;
  readonly compound: Compound | null;
  readonly limiter: boolean;
  readonly limitKmh: number;
  /** Metry do stanowiska albo null za nim. */
  readonly toStall: number | null;
  /** Zegar postoju (s) od zatrzymania; po ruszeniu pokazuje gotowy wynik. */
  readonly standing: number | null;
  /** Sekundy samej pracy mechaników. */
  readonly service: number;
  readonly penaltyLeft: number;
  readonly wheels: readonly WheelStatus[];
  /** Mechanicy skończyli, ale nadjeżdża to auto. */
  readonly holdFor: string | null;
  /** Sekundy od zielonego światła albo null przed nim. */
  readonly sinceRelease: number | null;
  readonly penalty: PassKind | null;
  /** Wymiana przedniego skrzydła albo null, gdy mechanicy go nie ruszają. */
  readonly nose: 'waiting' | 'off' | 'on' | 'done' | null;
}

export interface PitView {
  readonly forecast: PitForecast | null;
  readonly order: BoxOrder | null;
  /** Kara do odbycia w alei: rodzaj, ostatnie okrążenie i sekundy doliczane za jej pominięcie. */
  readonly owed: { readonly kind: PassKind; readonly until: number; readonly missed: number } | null;
  readonly tyres: Tyres;
  /** Opony do wyboru: w czasie ulewy tylko deszczowe. */
  readonly choices: readonly Compound[];
  /** Opony, które wskazuje przycisk BOX. */
  readonly suggestion: Compound;
  /** Najbliższe okrążenie, na którego końcu można jeszcze zjechać. */
  readonly earliest: number;
  /** Na ile okrążeń w obecnym tempie wystarczy nowy komplet każdej z tych opon. */
  readonly fresh: Readonly<Partial<Record<Compound, number>>>;
  /** Przy zmiennej pogodzie: o ile sekund na okrążeniu każde nowe opony są teraz wolniejsze od najlepszych. */
  readonly slower: Readonly<Partial<Record<Compound, number>>> | null;
  /** Plan na resztę wyścigu: bez postoju, z jednym albo z dwoma. Null: opony nie dotrwają żadną drogą albo jest za wcześnie. */
  readonly plan: Outlook | null;
  /** Zalecane okrążenia zjazdu albo null: postój niepotrzebny. */
  readonly window: readonly [number, number] | null;
  /** Okno kończy się na tym okrążeniu: na następnym opony mogą już pęknąć. */
  readonly lastSafe: boolean;
  /** Opony nie dojadą do mety żadną drogą, nawet z dwoma zjazdami. */
  readonly short: boolean;
  /** Dlaczego teraz nie można wezwać auta albo null, gdy można. */
  readonly blocked: string | null;
  /** Spóźnione wezwanie czeka na potwierdzenie: zjazd dopiero na końcu tego okrążenia. */
  readonly askLap: number | null;
  readonly committed: boolean;
  readonly live: PitLive | null;
  /** Ostatni postój gracza, pokazywany przez chwilę po powrocie na tor. */
  readonly summary: PitRecord | null;
}

const SUMMARY_TIME = 9;

/**
 * Plan na resztę wyścigu, także z rozważanym zjazdem (order). Przy zmiennej pogodzie liczy go ten sam rachunek, z którego
 * korzystają rywale.
 */
export function planWith(race: Race, car: Worn, order: BoxOrder | null): Outlook | null {
  const { track, config, conditions } = race;
  if (!conditions) return outlook(track, config.laps, car, order);
  const stops = order ? wetAfter(track, config.laps, car, conditions, order) : (race.weatherPlan(car)?.stops ?? null);
  if (!stops) return null;
  const last = config.laps - 1;
  return {
    // dalsze zjazdy zależą od prognozy, więc mają zakres
    stops: stops.map((s, i) => ({
      ...s,
      from: s.lap,
      to: i || (!order && s.lap > car.lap) ? Math.min(last, s.lap + 1) : s.lap,
    })),
    ...{ other: null, saving: 0, ordered: order !== null, sky: true as const },
  };
}

const outlooks = new WeakMap<Race, { readonly key: string; readonly plan: Outlook | null }>();
/** Plan zmienia się powoli, a jego rachunek jest długi, więc liczy się od nowa co ćwierć okrążenia i po każdej zmianie. */
export function planNow(race: Race, { driverId, tyres, distance, lap, box }: CarState): Outlook | null {
  const order = box && !box.penalty ? box : null;
  const quarter = Math.floor((Math.max(0, distance) / race.track.length) * 4);
  // decyzje o pogodzie zapadają co dziesięć sekund
  const sky = race.water ? Math.floor(race.step / (5 * STEPS_PER_SECOND)) : 0;
  const key = [driverId, tyres.set, quarter, order?.lap, order?.compound, sky].join(' ');
  let known = outlooks.get(race);
  if (known?.key !== key)
    outlooks.set(
      race,
      (known = {
        key,
        plan: planWith(race, { tyres, distance: Math.max(0, distance), lap }, order),
      }),
    );
  return known.plan;
}

const lives = new WeakMap<Track, Map<string, number>>();
/** Ta sama prognoza, z której korzysta rada o oponach. Nowy komplet zużywa się zawsze tak samo, więc liczy się raz. */
function freshLaps(track: Track, compound: Compound, tempo: Tempo): number {
  const known = lives.get(track) ?? new Map<string, number>();
  lives.set(track, known);
  const key = compound + tempo;
  const laps = known.get(key) ?? lapsAt(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, tempo);
  known.set(key, laps);
  return laps;
}

export function pitLive(race: Race, driverId: string): PitLive | null {
  const car = race.car(driverId);
  const { pit } = car;
  const lane = race.pits?.lane;
  if (!pit || !lane) return null;
  const { stop, phase, u } = pit;
  const { step } = race;
  const stall = lane.stalls[pit.box]!;
  const end = stop?.release ?? step;
  const wheels =
    stop && !pit.penalty
      ? stop.wheels.map((w): WheelStatus => {
          if (step >= w.done) return 'done';
          if (w.retry && step >= w.gunOn[1]) return 'retry';
          if (step >= w.on[0]) return 'on';
          if (step >= w.off[0]) return 'bare';
          return step >= w.gunOff[0] ? 'off' : 'waiting';
        })
      : [];
  return {
    driverId,
    phase,
    compound: pit.compound,
    limiter: pit.limiter,
    limitKmh: lane.data.limitKmh,
    toStall: phase === 'in' || phase === 'queue' ? Math.max(0, stall - u) : null,
    standing: stop ? (end - stop.at) * DT : null,
    service: stop ? Math.max(0, Math.min(step, stop.ready) - stop.service) * DT : 0,
    penaltyLeft: stop ? Math.max(0, stop.service - step) * DT : 0,
    wheels,
    holdFor: phase === 'stop' ? pit.holdFor : null,
    sinceRelease: stop?.release != null ? (step - stop.release) * DT : null,
    penalty: pit.penalty,
    nose: !stop?.nose
      ? null
      : step >= stop.nose.on[1]
        ? 'done'
        : step >= stop.nose.on[0]
          ? 'on'
          : step >= stop.nose.off[0]
            ? 'off'
            : 'waiting',
  };
}

export function pitView(
  race: Race,
  me: string,
  askLap: number | null,
  { laps }: Pick<TyreView, 'laps'>,
  wing: boolean | null = null,
): PitView | null {
  const { pits, config } = race;
  if (!pits) return null;
  const car = race.car(me);
  const forecast = pitForecast(race, me, wing);
  const last = car.pits.at(-1);
  const lap = forecast?.lap ?? config.laps;
  const plan = car.pit || car.burst || car.out || car.finishTime !== null ? null : planNow(race, car);
  const window =
    car.pit || car.burst || car.out || car.finishTime !== null
      ? null
      : stopWindow(
          race.track,
          config.laps,
          car,
          laps[car.tempo],
          laps.save,
          plan?.ordered ? null : firstStop(plan?.stops.map(({ from }) => ({ lap: from }))),
        );
  const choices = compoundsOn(race.track);
  const steady = race.water && choices.map((c) => [c, steadyOn(race.track, c, race.water!.level)] as const);
  const quickest = steady && Math.min(...steady.map(([, { lap }]) => lap));
  return {
    forecast,
    choices,
    slower: steady && Object.fromEntries(steady.map(([c, { lap: time }]) => [c, time - quickest!])),
    earliest: pits.nextLap(car),
    fresh: Object.fromEntries(
      steady ? steady.map(([c, { life }]) => [c, life]) : choices.map((c) => [c, freshLaps(race.track, c, car.tempo)]),
    ),
    order: car.box,
    plan,
    owed: car.pass && { ...car.pass, missed: missedPass(car.pass.kind) },
    tyres: car.tyres,
    suggestion: (car.box?.penalty ? undefined : car.box?.compound) ?? race.bestTyres(car, lap, car.tempo),
    window,
    lastSafe: window !== null && window[1] <= Math.max(car.lap, 1),
    short: (window !== null || (car.box !== null && !car.box.penalty)) && plan === null,
    blocked:
      car.finishTime !== null
        ? 'wyścig skończony'
        : car.out
          ? 'auto rozbite'
          : car.pit
            ? 'auto jest w alei'
            : forecast && !forecast.possible
              ? 'nie ma już zjazdu przed metą'
              : null,
    askLap,
    committed: pits.committed(car),
    live: pitLive(race, me),
    summary: last && (race.step - last.left) * DT < SUMMARY_TIME ? last : null,
  };
}
