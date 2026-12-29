/**
 * Plan na dwa zakręty naprzód. Kierowca porównuje kilka sposobów jazdy, za każdym razem przeciw kilku możliwym
 * zachowaniom rywala, i patrzy na wynik tam, gdzie zaczyna się następne hamowanie. Niczego nie pamięta i nie losuje:
 * z tego samego obrazu toru zawsze wychodzi ten sam wynik.
 */
import { brakingZones, type ZoneAhead } from '../corners.ts';
import { BATTLE } from '../params.ts';
import { mod, type LaneId, type Track } from '../track.ts';
import { rollout, type Actor, type Leg } from './rollout.ts';

/** Możliwe zachowanie rywala: jego tory jazdy i to, jak bardzo jest prawdopodobne. */
export interface Behaviour {
  readonly share: number;
  readonly legs: readonly Leg[];
  readonly slow?: Actor['slow'];
}

export interface Forecast {
  /** Przewaga nad rywalem na początku następnego hamowania: w metrach, w sekundach i w najgorszym z zachowań. */
  readonly lead: number;
  readonly time: number;
  readonly worst: number;
  /** Szansa, że to auto będzie wtedy z przodu. */
  readonly chance: number;
}

/** Strefa hamowania zaraz za podaną, mierzona z tego samego miejsca. */
export function zoneAfter(track: Track, z: ZoneAhead): ZoneAhead {
  const zones = brakingZones(track);
  const index = (z.index + 1) % zones.length;
  const zone = zones[index]!;
  const toBrake = z.toBrake + mod(zone.brake - z.zone.brake, track.length);
  const shift = toBrake - zone.brake;
  return {
    index,
    zone,
    toBrake,
    toTurnIn: zone.turnIn + shift,
    toApex: zone.apex + shift,
    toExit: zone.exit + shift,
  };
}

/** Szansa, że wynik o takiej niepewności będzie dodatni. */
export const chanceOf = (lead: number, spread: number): number => {
  const x = lead / spread;
  return 0.5 + (0.5 * x) / Math.sqrt(1 + x * x);
};

export type Body = Omit<Actor, 'legs' | 'slow'>;

/** O tyle metrów kierowca może się mylić w ocenie odstępu przed zakrętem. */
const DOUBT = 2;

/** Wynik jednego sposobu jazdy przeciw wszystkim rozważanym zachowaniom rywala, w podanym miejscu. */
export function weigh(
  track: Track,
  from: number,
  me: Body,
  legs: readonly Leg[],
  rival: Body,
  behaviours: readonly Behaviour[],
  others: readonly Actor[],
  mark: number,
  /** Do tego miejsca prognoza liczy dokładnie. */
  fine: number,
  needed = 0,
  /** Walka obok siebie: o tym, kto wyjdzie pierwszy, decyduje parę metrów, więc rywal stoi raz bliżej, a raz dalej. */
  close = false,
): Forecast {
  let [lead, time, chance, all] = [0, 0, 0, 0];
  let worst = Infinity;
  const cases = behaviours.flatMap((b) =>
    close ? [-DOUBT, DOUBT].map((off) => ({ ...b, share: b.share / 2, off })) : [{ ...b, off: 0 }],
  );
  for (const { share, legs: his, slow, off } of cases) {
    if (share <= 0) continue;
    const other = { ...rival, at: rival.at + off, legs: his, ...(slow && { slow }) };
    const actors: Actor[] = [{ ...me, legs }, other, ...others];
    const at = rollout(track, from, actors, [mark], fine).marks[0]!;
    const ahead = at.leads[0]!;
    lead += ahead * share;
    time += (ahead / Math.max(at.speed, 1)) * share;
    chance += chanceOf(ahead - needed, BATTLE.planSpread) * share;
    worst = Math.min(worst, ahead);
    all += share;
  }
  return { lead: lead / all, time: time / all, chance: chance / all, worst };
}

/** Tor na jeden zakręt, a dalej linia wyścigowa. */
export const once = (lane: LaneId, until: number): Leg[] =>
  lane === 0
    ? [{ until: Infinity, lane: 0 }]
    : [
        { until, lane },
        { until: Infinity, lane: 0 },
      ];
