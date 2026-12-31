/** Którą ekipę widać przy każdym stanowisku i co ona wie. Czyste obliczenia: tylko z położeń aut, bez pamięci. */
import { wingBroken, type Damage } from '../../sim/damage.ts';
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { resting } from '../../sim/pit/crew.ts';
import type { PitLane } from '../../sim/pit/lane.ts';
import type { Compound, PitState } from '../../sim/pit/state.ts';
import type { CrewInput } from './moves.ts';

export interface PitCar {
  readonly id: string;
  readonly step: number;
  readonly damage: Damage;
  readonly pit:
    | (Pick<PitState, 'u' | 'phase' | 'box' | 'stop' | 'wing'> & {
        readonly old: Compound;
        readonly fresh: Compound | null;
      })
    | null;
}

/** Im mniej, tym ważniejsze auto przy wspólnym stanowisku: najpierw to, które stoi, potem to, które dojeżdża. */
function rank({ pit, step }: PitCar): number {
  const stop = pit!.stop;
  if (stop && stop.release === null) return 0;
  const gone = stop ? (step - stop.release!) / STEPS_PER_SECOND : Infinity;
  if (gone < 1.4) return 1;
  return pit!.phase === 'out' ? (gone < 9 ? 4 : 9) : pit!.phase === 'queue' ? 2 : 3;
}

/**
 * Jedno auto na stanowisko. Ekipa wychodzi dopiero do auta, które już jest w alei, więc cudzy rozkaz zjazdu nie zdradza
 * się na obrazie, a odwołany nie zostawia mechaników na betonie.
 */
export function served<T extends PitCar>(cars: readonly T[]): Map<number, T> {
  const chosen = new Map<number, T>();
  for (const p of cars) {
    if (!p.pit || resting(p.pit.stop) || rank(p) === 9 || (!p.pit.fresh && !p.pit.stop)) continue;
    const now = chosen.get(p.pit.box);
    if (!now || rank(p) < rank(now)) chosen.set(p.pit.box, p);
  }
  return chosen;
}

/** Czy ekipa ma czekać z nowym przodem. Po wymianie w spisie uszkodzeń już go nie ma, więc liczy się sam postój. */
const wantsWing = ({ pit, damage }: PitCar): boolean =>
  !!pit!.stop?.nose || (wingBroken(damage) && pit!.wing !== false);

/** Wejście do obliczenia postawy ekipy. garage: od środka stanowiska do bram garażu. */
export function crewInput(car: PitCar, lane: PitLane, garage: number): CrewInput {
  const { pit, step } = car;
  const u = lane.stalls[pit!.box]!;
  const runFrom = Math.min(150, u - lane.enter - 5);
  return {
    toStall: pit!.phase === 'out' ? 0 : u - pit!.u,
    ...{ runFrom, runTo: runFrom * 0.42, side: lane.garages, garage, stop: pit!.stop, step },
    ...{ old: pit!.old, fresh: pit!.fresh ?? pit!.old, wing: wantsWing(car) },
  };
}
