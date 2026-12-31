/**
 * Rada strategiczna inżyniera: najwyżej jedna naraz, zawsze z powodem. Wynika z tego samego stanu i tych samych prognoz,
 * które gracz widzi na ekranie, więc nie zna zamiarów rywali. Tylko odczyt: niczego w wyścigu nie zmienia.
 */
import type { Race } from '../sim/race.ts';
import { zoneAhead } from '../sim/corners.ts';
import { around } from '../sim/seen.ts';
import type { CarState } from '../sim/types.ts';
import { crowded } from '../sim/pit/advice.ts';
import type { PitView } from './pit-view.ts';
import type { TyreView } from './tyres.ts';

export type TipId =
  /** Ostatni zjazd, do którego opony na pewno dotrwają. Druga wersja: wolniejsza jazda dałaby jeszcze okrążenie. */
  | 'last-call'
  | 'last-call-or-ease'
  /** Zjazd minięty: opony dotrwają do następnego tylko przy spokojnej jeździe albo nie dotrwają wcale. */
  | 'ease'
  | 'too-late'
  /** Do mety wystarczy tempo Normalnie albo dopiero Oszczędzaj. */
  | 'end-normal'
  | 'end-save'
  /** Tuż przed decyzją: wyjazd w korek albo pusty tor po wyjeździe, gdy gracz utknął za rywalem. */
  | 'traffic'
  | 'undercut'
  /** Auto przed graczem właśnie zjechało. */
  | 'leader-in'
  | 'rival-in'
  /** Atak tuż za rywalem tylko grzeje opony. */
  | 'cool'
  /** Kolejna blokada koła, która kosztowała drogę hamowania. */
  | 'lockups'
  /** Pełna bateria, rywal przed nosem i długa prosta, a gracz jeszcze nie użył Boosta. */
  | 'boost';
export interface Tip {
  readonly id: TipId;
  /** Ta sama rada w tej samej sytuacji pada raz. */
  readonly key: string;
}

/** Od tylu sekund przed ostatnią chwilą na decyzję inżynier wzywa na ostatni bezpieczny zjazd. */
export const LAST_CALL = 30;
/** Rada o ruchu po wyjeździe: w tym oknie sekund przed decyzją, żeby prognoza była świeża, a gracz zdążył kliknąć. */
const EXIT_ADVICE = [7, 20] as const;
/** Zapas opon (okrążenia), od którego inżynier mówi, że wystarczą: na prostej kończą się wolno, więc prognoza waha się o tyle. */
const SURE = 0.15;
/** Tyle sekund wolnego miejsca z przodu to pusty tor. */
const CLEAR = 3;

export function strategyTip(race: Race, me: string, tyres: TyreView, pit: PitView | null): Tip | null {
  const { pits, track, config } = race;
  const car = race.car(me);
  if (!pits || !pit?.forecast || race.phase !== 'racing' || race.session) return null;
  if (car.pit || car.burst || car.out || car.finishTime !== null || car.trouble) return null;
  const { laps, toGo } = tyres;
  const range = laps[car.tempo];
  const lap = Math.max(car.lap, 1);
  const { window, order } = pit;
  const { toDecide } = pit.forecast;
  /** Okrążenia jazdy do wjazdu do alei na końcu podanego okrążenia, a gdy tam już nie wolno zjechać, do mety. */
  const way = (to: number): number =>
    to < config.laps ? (pits.entryOn(to) - car.distance) / track.length : config.laps - car.distance / track.length;
  const tip = (id: TipId, when: number | string = lap): Tip => ({ id, key: `${id} ${when} ${car.pits.length}` });
  const enough = (to: number, left: number): boolean => left >= way(to) + SURE;

  /** Zjazd na tym okrążeniu jest jedynym, do którego można jeszcze dojechać: czy pomoże wolniejsza jazda. */
  const reach = (to: number): Tip | null =>
    enough(to, range) ? null : tip(enough(to, laps.save) ? 'ease' : 'too-late', to);

  if (order && !order.penalty) return reach(order.lap);
  // plan bez postoju, choć w zwykłym tempie opon by zabrakło: trzeba je oszczędzać, a nie zjeżdżać
  const nursed = pit.plan !== null && !pit.plan.ordered && !pit.plan.stops.length;
  if (range < toGo && (window === null || nursed || laps.normal >= toGo + SURE)) {
    if (car.tempo === 'attack' && laps.normal >= toGo + SURE) return tip('end-normal', 'meta');
    if (car.tempo !== 'save' && laps.save >= toGo + SURE) return tip('end-save', 'meta');
  }
  const late = window && toDecide === null ? reach(lap + 1) : null;
  if (late) return late;
  if (pit.lastSafe && toDecide !== null) {
    if (toDecide > LAST_CALL) return null;
    // jedno wezwanie na okrążenie, nawet gdy po chwili zwolnienie już nie wystarczy
    return {
      ...tip(enough(lap + 1, laps.save) ? 'last-call-or-ease' : 'last-call'),
      key: `last-call ${lap} ${car.pits.length}`,
    };
  }
  if (race.control?.neutral) return null;

  const gap = (o: CarState): number => around(car.distance, o.distance, track.length) / Math.max(car.speed, 15);
  const ahead = race.cars.filter((o) => o !== car && !o.pit && !o.out && gap(o) > 0);
  const nearest = Math.min(...ahead.map(gap));
  // rywal, za którym jechał gracz, dopiero co skręcił do alei
  const gone = race.cars.find(
    (o) => o.pit?.phase === 'in' && o.distance > car.distance && o.distance - car.distance < 2 * car.speed,
  );
  if (gone) {
    const next = toDecide === null ? lap + 1 : lap;
    if (nearest < CLEAR || !enough(next, laps.attack)) return null;
    const first = race.cars.every((o) => o === gone || o === car || o.distance < car.distance);
    return tip(first ? 'leader-in' : 'rival-in', `${gone.driverId}${gone.pits.length}`);
  }
  if (window && lap >= window[0] && toDecide !== null && toDecide >= EXIT_ADVICE[0] && toDecide <= EXIT_ADVICE[1]) {
    if (crowded(pit.forecast)) return tip('traffic');
    if (!pit.forecast.near && nearest < 1.2) return tip('undercut');
  }
  if (car.tempo === 'attack' && tyres.feel === 'hot' && nearest < 1) return tip('cool', Math.ceil(lap / 2));
  // kto jeszcze nie użył Boosta, dowiaduje się o nim, gdy ma kogo gonić i dużo prostej przed sobą
  if (car.boosts === 0 && car.energy >= 0.5 && nearest < 0.7 && race.boostAdvice(me).allowed && toBrake(race, car) > 3)
    return tip('boost', Math.ceil(lap / 2));
  if (car.tempo === 'attack' && lockups(race, car) >= 2) return tip('lockups', Math.ceil(lap / 3));
  return null;
}

/** Sekundy do najbliższego hamowania. */
const toBrake = ({ track }: Race, { distance, speed }: CarState): number =>
  zoneAhead(track, distance).toBrake / Math.max(speed, 15);

/** Ile razy na ostatnim okrążeniu koło zablokowało się tak mocno, że auto nie zmieściło się w planie hamowania. */
function lockups({ events, time }: Race, { driverId, lapTimes }: CarState): number {
  const from = time - (lapTimes.at(-1) ?? 90);
  let count = 0;
  for (let k = events.length - 1; k >= 0 && events[k]!.time > from; k--)
    if (events[k]!.kind === 'lockup' && events[k]!.driverId === driverId) count++;
  return count;
}
