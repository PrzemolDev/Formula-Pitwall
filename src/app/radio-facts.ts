/** Stan wyścigu dla radia, widziany oczami jednego gracza. Tylko odczyt. */
import type { PitFacts, RadioFacts } from '../audio/radio.ts';
import { lapsAt } from '../sim/forecast.ts';
import { DT, TYRES } from '../sim/params.ts';
import { LIGHTS_OUT_STEP, type Race } from '../sim/race.ts';
import { planNow } from './pit-view.ts';
import type { CarState } from '../sim/types.ts';
import type { DamageView } from './damage-view.ts';
import type { People } from './people.ts';
import { radioDetail } from './radio-detail.ts';
import type { Tip } from './tip.ts';
import type { WeatherView } from './weather-view.ts';

/** Rywal, który wrócił na tor nie dawniej niż tyle sekund temu, wyjechał z boksu tuż przed graczem. */
const JUST_LEFT = 12;
/** Od tylu wody (0..1) pod kołami kierowca mówi o jeździe w deszczu. */
const SOAKED = 0.35;

export function radioFacts(
  race: Race,
  me: string,
  people: People,
  tip: Tip | null = null,
  damage: DamageView | null = null,
  weather: WeatherView | null = null,
): RadioFacts {
  const order = race.order();
  const place = order.findIndex((c) => c.driverId === me);
  const car = order[place]!;
  const duty = race.dutyOf(me);
  const gap = (front: number, back: number): number | null => {
    const [a, b] = [order[front], order[back]];
    // auto w alei nikogo nie goni ani nie blokuje
    if (!a || !b || a.pit || b.pit) return null;
    if (a.finishTime !== null && b.finishTime !== null)
      return a.lapTimes.length === b.lapTimes.length ? b.finishTime + b.penalty - a.finishTime - a.penalty : null;
    const g = race.timing.gap(race.cars, race.cars.indexOf(a), race.cars.indexOf(b));
    return g.kind === 'time' ? g.seconds : null;
  };
  const grid = [...race.config.grid].sort((a, b) => a.slot - b.slot);
  return {
    time: race.time,
    toStart: race.step < LIGHTS_OUT_STEP ? Math.max(0.01, -race.time) : 0,
    track: race.track.id,
    me,
    names: Object.fromEntries(Object.entries(people).map(([id, p]) => [id, p.name])),
    order: order.map((c) => c.driverId),
    grid: grid.findIndex((g) => g.driverId === me) + 1,
    lap: car.lap,
    laps: race.config.laps,
    ahead: gap(place - 1, place),
    behind: gap(place, place + 1),
    yellow: race.officials.yellowAt(car.distance, race.time),
    trouble: car.trouble !== null || car.burst !== null || car.out !== null,
    burst: car.burst !== null || car.out !== null,
    out: car.out !== null,
    hurt: damage && { pays: damage.advice !== 'stay', planned: damage.wing?.planned === true },
    rain: race.track.wet || (race.water?.at(car.distance, car.lateral) ?? 0) > SOAKED,
    ...(weather && { weather }),
    ...sessionFacts(race, me),
    neutral: race.control?.neutral ?? false,
    escort: race.control?.escort(race.cars, car) ?? null,
    heat: car.tyres.temperature - TYRES.compounds[car.tyres.compound].cold,
    wear: car.tyres.wear,
    wreck: race.cars.some((c) => c.out && !c.out.cleared),
    restarts: race.control?.leader(race.cars) === car,
    cheapStop: cheapStop(race, car),
    tip,
    intent: race.intentOf(me),
    inPit: car.pit !== null,
    box: car.box,
    pit: pitFacts(race, car),
    stopsLeft: stopsLeft(race, car),
    aheadPitted: (race.step - (order[place - 1]?.pits.at(-1)?.left ?? -Infinity)) * DT < JUST_LEFT,
    mustGiveBack: duty.some((d) => !d.keep),
    pending: race.officials.state.incidents.some(
      (x) => !x.ruling && x.kind === 'contact' && x.level > 1 && x.cars.some((c) => c.driverId === me),
    ),
    penalty: car.penalty,
    finished: car.finishTime !== null,
    over: race.phase === 'finished',
    detail: radioDetail(race, me),
  };
}

/** W kwalifikacjach nic z wyścigowych rozmów nie ma sensu, więc radio dostaje osobny opis. */
function sessionFacts(race: Race, me: string): Pick<RadioFacts, 'session' | 'yields'> {
  const { session, cars } = race;
  if (!session) return {};
  const { state, part, rules } = session;
  const i = cars.findIndex((c) => c.driverId === me);
  const { stage } = state.runners[i]!;
  const place = session.table().findIndex((r) => r.driverId === me) + 1;
  return {
    session: {
      ...{ kind: rules.kind, phase: state.phase, part: state.part, go: part.go, place, stage },
      timed: session.timed(i),
    },
    yields: !cars[i]!.pit && !!state.runners[i]!.way?.side,
  };
}

/** Zjazd na tym okrążeniu wypadnie jeszcze podczas neutralizacji, a obecne opony i tak nie dojadą do mety. */
function cheapStop({ control, pits, track, config, time }: Race, car: CarState): boolean {
  if (!control?.neutral || !pits || car.pit || car.box || car.burst || car.out || car.finishTime !== null) return false;
  if (car.lap >= config.laps || pits.late(car)) return false;
  if (!control.cheapStop(pits.entryOn(car.lap) - car.distance, time)) return false;
  return lapsAt(track, car, car.tempo) < config.laps - car.distance / track.length;
}

/** Ile zjazdów ma jeszcze plan zaraz po powrocie z alei. Później plan pokazuje już tylko ekran strategii. */
function stopsLeft(race: Race, car: CarState): number | null {
  const last = car.pits.at(-1);
  if (!last?.compound || car.pit || car.finishTime !== null || (race.step - last.left) * DT > PLAN_TOLD) return null;
  return planNow(race, car)?.stops.length ?? null;
}
const PLAN_TOLD = 40;

function pitFacts({ step }: Race, { pit }: CarState): PitFacts | null {
  if (!pit) return null;
  const { stop, phase } = pit;
  const queued = phase === 'queue';
  const held = stop !== null && (stop.release ?? step) - stop.ready > 1 / DT;
  return {
    coming: pit.compound !== null && !pit.penalty && (phase === 'in' || queued),
    queued,
    hold: phase === 'stop' && pit.holdFor !== null,
    retry: stop?.wheels.some((w) => w.retry && step >= w.gunOn[1] && step < w.retry[1]) ?? false,
    penaltyLeft: stop ? Math.max(0, stop.service - step) * DT : 0,
    penalised: (stop?.penalty ?? 0) > 0,
    clean: stop !== null && !stop.penalty && !held && pit.queued === null && !stop.wheels.some((w) => w.retry),
  };
}
