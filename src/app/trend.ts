/**
 * Zmiana odstępu do auta z przodu i z tyłu, w sekundach na okrążenie. Porównuje odstęp w TYM SAMYM punkcie toru dziś
 * i okrążenie temu, bo w zakręcie i na prostej ten sam dystans to inny czas. Tylko odczyt.
 */
import type { Race } from '../sim/race.ts';
import type { CarState, EventKind } from '../sim/types.ts';

export interface Trend {
  readonly rivalId: string;
  /** O ile odstęp zmienił się przez ostatnie okrążenie: ujemny, gdy maleje. Null, gdy nie ma czego porównać. */
  readonly rate: number | null;
  /** Odstępy (s) z ostatniego okrążenia, od najstarszego, do małego wykresu. */
  readonly history: readonly number[];
}
export interface Trends {
  readonly ahead: Trend | null;
  readonly behind: Trend | null;
}

/** Na tyle odcinków dzieli się okrążenie do wykresu. */
const PARTS = 8;
/** Po tych zdarzeniach odstęp sprzed okrążenia nic już nie mówi: zmienił się rywal albo ktoś stracił czas poza walką. */
const BREAKS: ReadonlySet<EventKind> = new Set<EventKind>([
  'pass',
  'pit-entry',
  'pit-exit',
  'spin',
  'burst',
  'retired',
]);
const NEUTRAL: ReadonlySet<EventKind> = new Set<EventKind>(['vsc', 'vsc-ending', 'vsc-end', 'sc', 'sc-in', 'sc-end']);

const NONE: Trends = { ahead: null, behind: null };

export function gapTrends(race: Race, me: string): Trends {
  const order = race.order();
  const place = order.findIndex((c) => c.driverId === me);
  const car = order[place];
  if (!car || race.phase !== 'racing' || car.out || car.pit || car.finishTime !== null) return NONE;
  const between = (front: CarState | undefined, back: CarState | undefined): Trend | null => {
    if (!front || !back) return null;
    const rival = front === car ? back : front;
    return rival.out || rival.pit || rival.finishTime !== null ? null : trend(race, front, back, rival.driverId);
  };
  return { ahead: between(order[place - 1], car), behind: between(car, order[place + 1]) };
}

function trend(race: Race, front: CarState, back: CarState, rivalId: string): Trend {
  const { timing, track, cars } = race;
  const [f, b] = [cars.indexOf(front), cars.indexOf(back)];
  const lap = Math.round(track.length / timing.spacing);
  const now = Math.round(timing.lastPoint(b) / timing.spacing);
  const at = (k: number): number | null => {
    const [first, second] = [timing.passage(f, k), timing.passage(b, k)];
    return first === undefined || second === undefined ? null : second - first;
  };
  const before = now - lap;
  const since = before < 0 ? undefined : timing.passage(b, before);
  const [last, old] = [at(now), before < 0 ? null : at(before)];
  if (last === null || since === undefined || old === null || old < 0 || race.control?.neutral)
    return { rivalId, rate: null, history: [] };
  const pair = new Set([front.driverId, back.driverId]);
  const { events } = race;
  for (let i = events.length - 1; i >= 0 && events[i]!.time >= since; i--) {
    const e = events[i]!;
    const ours = pair.has(e.driverId) || (e.kind === 'pass' && e.rivalId !== null && pair.has(e.rivalId));
    if (NEUTRAL.has(e.kind) || (BREAKS.has(e.kind) && ours)) return { rivalId, rate: null, history: [] };
  }
  const history = Array.from({ length: PARTS + 1 }, (_, k) => at(before + Math.round((lap * k) / PARTS)) ?? last);
  return { rivalId, rate: last - old, history };
}
