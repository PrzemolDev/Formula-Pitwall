/**
 * Dokładna chwila przejazdu przez dowolną linię na torze. Auto mija linię prawie zawsze w środku kroku,
 * więc czas wynika z części drogi przebytej w tym kroku. Korzystają z tego czasy okrążeń, sektory,
 * punkty pomiaru i pomiary do raportu, a w etapie 2 także linie detekcji DRS.
 */

/** Czas minięcia linii albo null, jeśli auto nie minęło jej w tym kroku. startTime: czas na początku kroku. */
export function crossingTime(from: number, to: number, line: number, startTime: number, dt: number): number | null {
  if (!(from < line && to >= line)) return null;
  return startTime + (dt * (line - from)) / (to - from);
}

/** Zapisuje chwilę minięcia jednej wybranej linii przez każde z aut. */
export class LineClock {
  /** Droga od startu, na której leży linia. */
  readonly line: number;
  private readonly times: Array<number | null>;

  constructor(line: number, cars: number) {
    this.line = line;
    this.times = Array.from({ length: cars }, () => null);
  }

  record(car: number, from: number, to: number, startTime: number, dt: number): void {
    this.times[car] ??= crossingTime(from, to, this.line, startTime, dt);
  }

  time(car: number): number | null {
    return this.times[car] ?? null;
  }

  /** Dokładna strata auta z tyłu na tej linii albo null, dopóki oba auta jej nie minęły. */
  gap(front: number, back: number): number | null {
    const f = this.time(front);
    const b = this.time(back);
    return f === null || b === null ? null : b - f;
  }
}
