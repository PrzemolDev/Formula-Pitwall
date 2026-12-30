/**
 * Zegar żywego otoczenia: czas symulacji w sekundach od pierwszego kroku. Gdy wszystkie auta stanęły po mecie, kroki się
 * kończą, a flagi i ludzie nie powinni zastygnąć, więc od tej chwili dolicza się czas obrazu.
 */
export class Pace {
  private after = 0;
  private last = Number.NaN;

  now(time: number, dt: number, finished: boolean): number {
    this.after = finished && time === this.last ? this.after + dt : 0;
    this.last = time;
    return time + this.after;
  }
}

/** Większa przerwa niż tyle sekund to przewinięcie, powrót do gry albo inny wyścig: ruch zaczyna się od stanu końcowego. */
const JUMP = 0.5;

/**
 * Odstęp między klatkami na zegarze sceny. null: nic się nie ruszyło (pauza albo drobne cofnięcie przy poprawce
 * z serwera). fresh: był przeskok, więc nie wolno dogrywać ruchu od dawnego stanu.
 */
export class Beat {
  private time = Number.NaN;

  next(time: number): { readonly dt: number; readonly fresh: boolean } | null {
    const dt = time - this.time;
    const fresh = !(Math.abs(dt) < JUMP);
    if (!fresh && dt <= 0) return null;
    this.time = time;
    return { dt: fresh ? 0 : dt, fresh };
  }
}
