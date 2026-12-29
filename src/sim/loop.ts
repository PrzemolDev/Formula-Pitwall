/**
 * Stały krok symulacji niezależny od liczby klatek. Zegar tylko mówi, ile kroków jest do zrobienia,
 * a reszta z dzielenia (alpha) służy do płynnego rysowania między dwoma krokami.
 */
import { DT } from './params.ts';

/** Najwięcej kroków w jednej klatce (30 s jazdy). Dłuższa zaległość jest nadrabiana w kolejnych klatkach. */
export const MAX_STEPS = 1800;

export class FixedLoop {
  /** Przyspieszenie czasu, używane wyłącznie w testach. */
  rate = 1;
  /** Ułamek kroku, który minął od ostatniego obliczenia (0..1). */
  alpha = 0;
  private rest = 0;
  private readonly tick: () => void;

  constructor(tick: () => void) {
    this.tick = tick;
  }

  /** Zwraca liczbę wykonanych kroków. */
  advance(seconds: number): number {
    this.rest += Math.max(0, seconds) * this.rate;
    // drobny zapas chroni przed zgubieniem kroku przez zaokrąglenia ułamków sekundy
    const steps = Math.min(MAX_STEPS, Math.floor(this.rest / DT + 1e-9));
    for (let i = 0; i < steps; i++) this.tick();
    this.rest = Math.max(0, this.rest - steps * DT);
    this.alpha = Math.min(1, this.rest / DT);
    return steps;
  }
}
