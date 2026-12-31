/**
 * Plany na opony do ekranu pól startowych. Liczą się z tej samej prognozy zużycia, którą gracz widzi w wyścigu, więc
 * nic nie obiecują ponad to, co policzy symulacja.
 */
import { lapsAt } from '../../sim/forecast.ts';
import { compoundsOn } from '../../sim/params.ts';
import { hardest } from '../../sim/pit/advice.ts';
import { startPlans } from '../../sim/pit/plan.ts';
import type { StopPlan } from '../../sim/pit/plan.ts';
import type { Compound } from '../../sim/pit/state.ts';
import type { Track } from '../../sim/track.ts';
import { freshTyres } from '../../sim/tyres.ts';

export interface Plan {
  /** Kolejne komplety i okrążenia na każdym z nich. */
  readonly parts: ReadonlyArray<readonly [Compound, number]>;
  /** O ile sekund plan jest wolniejszy od najszybszego na liście, w samotnej jeździe. */
  readonly behind: number;
  /** Ile okrążeń trzeba przejechać na Oszczędzaj, żeby jeden komplet dotrwał do mety. 0: wystarczy Normalnie. */
  readonly saving: number;
}

/** Na ile okrążeń wystarcza nowy komplet w normalnym tempie. */
export const life = (track: Track, compound: Compound): number =>
  lapsAt(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, 'normal');

/**
 * Po jednym, najszybszym planie na każde opony, na których można ruszyć. Ten sam rachunek prowadzi rywali. all: gotowe
 * plany, gdy pogoda ma się zmieniać.
 */
export function plansFor(
  track: Track,
  laps: number,
  all: readonly StopPlan[] = startPlans(track, laps),
): readonly Plan[] {
  const best = all.length ? Math.min(...all.map((p) => p.time)) : 0;
  return compoundsOn(track).map((first) => {
    const plan = all.find((p) => p.first === first);
    // komplet, który nie dojeżdża żadną drogą: jedzie, ile może, a resztę na najtrwalszych
    if (!plan)
      return {
        parts: [
          [first, 1],
          [hardest(track), laps - 1],
        ],
        behind: Infinity,
        saving: 0,
      };
    const ends = [...plan.stops.map((s) => s.lap), laps];
    const sets = [first, ...plan.stops.map((s) => s.compound)];
    return {
      parts: sets.map((c, i) => [c, ends[i]! - (ends[i - 1] ?? 0)] as const),
      behind: plan.time - best,
      saving: Math.ceil(plan.saving ?? 0),
    };
  });
}
