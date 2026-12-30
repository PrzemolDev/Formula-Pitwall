/**
 * Wyrównywanie rywalizacji: jawna pomoc wybierana przed startem, domyślnie wyłączona. Wydłuża słaby koniec cienia za
 * autem jadącym bezpośrednio przed kierowcą. Nie zwiększa zwykłego cienia z bliska, nie sumuje się z nim i działa tak
 * samo dla ludzi i dla gry. Nikogo nie spowalnia.
 */
import { HELP } from '../params.ts';
import { slipstream } from '../motion.ts';
import { sample, type Track } from '../track.ts';

export type HelpKind = 'off' | 'light' | 'friendly';

/** To, co decyduje, czy pomoc przysługuje. Wszystko jest widoczne na ekranie, nic nie zależy od tego, kto prowadzi auto. */
export interface Helped {
  readonly driverId: string;
  readonly distance: number;
  readonly speed: number;
  readonly penalty: number;
  readonly pits: readonly unknown[];
  readonly pit: unknown;
  readonly out: unknown;
  readonly finishTime: number | null;
}

/**
 * Za kim to auto dostaje dłuższy cień, albo null. Rywal musi jechać na tym samym okrążeniu i być pierwszym autem
 * z przodu. Pomocy nie ma w łuku, z karą na koncie i po innej liczbie zjazdów, więc nie odrabia kosztu boksów ani kary.
 */
export function helpedBy(cars: readonly Helped[], i: number, track: Track, kind: HelpKind): string | null {
  const me = cars[i]!;
  if (kind === 'off' || me.pit || me.out || me.finishTime !== null || me.penalty > 0 || me.speed < HELP.from)
    return null;
  const bend = sample(track, track.curvature, me.distance);
  if (bend > HELP.straight || bend < -HELP.straight) return null;
  let rival: Helped | null = null;
  for (const o of cars) {
    if (o === me || o.out || o.distance <= me.distance) continue;
    if (!rival || o.distance < rival.distance) rival = o;
  }
  if (!rival || rival.pit || rival.finishTime !== null || rival.pits.length !== me.pits.length) return null;
  return rival.distance - me.distance < HELP[kind].reach ? rival.driverId : null;
}

/** Jaka część cienia działa z pomocą: z bliska dokładnie zwykły cień, dalej słaby, ale dłuższy. */
export function longTow(gap: number, side: number, kind: Exclude<HelpKind, 'off'>): number {
  const { part, hold, reach } = HELP[kind];
  const usual = slipstream(gap, side);
  if (gap <= 0 || gap >= reach) return usual;
  const long = part * slipstream(1, side) * (gap < hold ? 1 : (reach - gap) / (reach - hold));
  return long > usual ? long : usual;
}
