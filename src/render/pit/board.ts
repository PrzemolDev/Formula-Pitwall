/** Napisy na tablicy nad stanowiskiem: tylko to, co i tak widać albo podaje dyrekcja. Czyste obliczenia. */
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { resting, type Stop } from '../../sim/pit/crew.ts';
import type { Compound } from '../../sim/pit/state.ts';
import type { PitCar } from './plan.ts';

export interface BoardText {
  /** Kod kierowcy, miejsce i okrążenie. */
  readonly head: string;
  readonly old: Compound;
  readonly fresh: Compound | null;
  /** Co się teraz dzieje, a przy dłuższym postoju jego powód. */
  readonly status: string;
  /** Czas od zatrzymania z dokładnością do dziesiątej sekundy. */
  readonly clock: string;
}

const WHEEL = ['LEWE PRZEDNIE', 'PRAWE PRZEDNIE', 'LEWE TYLNE', 'PRAWE TYLNE'] as const;

/** Tablica zmienia się najwyżej tyle razy na sekundę. */
const PER_SECOND = 5;

function status(stop: Stop | null, step: number, waiting: boolean): string {
  if (!stop) return 'EKIPA GOTOWA';
  if (stop.release !== null && step >= stop.release) return 'JEDŹ';
  if (resting(stop)) return 'W GARAŻU';
  if (step < stop.service) return 'KARA';
  if (step >= stop.ready) return waiting ? 'RUCH W ALEI, CZEKAJ' : 'GOTOWE';
  // powód pojawia się dopiero wtedy, gdy widać go przy aucie
  const again = stop.wheels.findIndex((w) => w.retry && step >= w.gunOn[1] && step < w.done);
  if (again >= 0) return `POPRAWKA: ${WHEEL[again]}`;
  if (stop.nose && step >= stop.nose.off[0] && step < stop.nose.on[1]) return 'NOWE PRZEDNIE SKRZYDŁO';
  return 'ZMIANA KÓŁ';
}

export function boardText(
  { pit, step }: Pick<PitCar, 'pit' | 'step'>,
  {
    code,
    place,
    lap,
    laps,
    holdFor,
  }: Record<'code', string> & Record<'place' | 'lap' | 'laps', number> & { readonly holdFor: string | null },
): BoardText {
  const { stop, old, fresh } = pit!;
  const now = Math.floor((step * PER_SECOND) / STEPS_PER_SECOND) * (STEPS_PER_SECOND / PER_SECOND);
  const until = stop?.release ?? Infinity;
  const stood = stop ? Math.max(0, Math.min(now, until) - stop.at) / STEPS_PER_SECOND : 0;
  const head = [code, place > 0 ? `P${place}` : '', laps > 0 ? `OKR. ${Math.min(lap, laps)}/${laps}` : ''];
  return {
    head: head.filter(Boolean).join('   '),
    old,
    fresh,
    status: status(stop, step, holdFor !== null),
    clock: stop && !resting(stop) ? stood.toFixed(1).replace('.', ',') : '',
  };
}
