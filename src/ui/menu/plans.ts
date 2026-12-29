/**
 * Plany na opony do ekranu pól startowych. Liczą się z tej samej prognozy zużycia, którą gracz widzi w wyścigu, więc
 * nic nie obiecują ponad to, co policzy symulacja.
 */
import { lapsAt } from '../../sim/forecast.ts';
import { compoundsOn } from '../../sim/params.ts';
import { pitWindow, suggested } from '../../sim/pit/advice.ts';
import type { Compound } from '../../sim/pit/state.ts';
import type { Track } from '../../sim/track.ts';
import { freshTyres } from '../../sim/tyres.ts';

export interface Plan {
  /** Kolejne komplety i okrążenia na każdym z nich. */
  readonly parts: ReadonlyArray<readonly [Compound, number]>;
}
/** Zapas w okrążeniach: w walce opony zużywają się trochę szybciej niż w samotnej jeździe. */
const RESERVE = 0.4;

/** Na ile okrążeń wystarcza nowy komplet w normalnym tempie. */
export const life = (track: Track, compound: Compound): number =>
  lapsAt(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, 'normal');

/** Po jednym planie na każde opony, na których można ruszyć. */
export function plansFor(track: Track, laps: number): readonly Plan[] {
  return compoundsOn(track).map((first) => {
    const parts: Array<[Compound, number]> = [];
    let left = laps;
    let compound = first;
    while (left > 0) {
      const most = Math.max(1, Math.floor(life(track, compound) - RESERVE));
      // dwa podobne odcinki są lepsze niż jazda do samego końca opony
      const best = parts.length ? null : pitWindow(laps);
      const own = most >= left ? left : Math.min(most, best?.[1] ?? Math.ceil(left / 2), left - 1);
      parts.push([compound, own]);
      left -= own;
      if (left > 0) compound = suggested(track, left, 'normal');
    }
    return { parts };
  });
}
