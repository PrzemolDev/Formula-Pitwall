/** Bateria gracza na ekranie: zapas, trwający impuls i krótki powód, dla którego Boost teraz nie ruszy. */
import { impulses } from '../sim/energy.ts';
import type { Race } from '../sim/race.ts';

export interface EnergyView {
  readonly store: number;
  readonly active: boolean;
  /** Powód odmowy albo null, gdy Boost ruszy od razu. */
  readonly blocked: string | null;
  readonly impulses: number;
}

export function energyView(race: Race, me: string): EnergyView {
  const { energy, boost } = race.car(me);
  const verdict = race.boostAdvice(me);
  return {
    store: energy,
    active: boost > 0,
    blocked: verdict.allowed ? null : verdict.reason,
    impulses: impulses(energy),
  };
}
