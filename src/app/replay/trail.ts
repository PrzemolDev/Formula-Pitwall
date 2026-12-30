/**
 * Droga aut i poślizgi z całego wyścigu, spisane krok po kroku. Z nich widok odtwarza gumę i czarne ślady na jezdni, więc
 * po przewinięciu tor wygląda tak samo, jak gdyby ktoś oglądał wyścig od startu.
 */
import { slipYaw } from '../../sim/locks.ts';
import type { Race } from '../../sim/race.ts';

/** Droga auta trafia na taśmę co tyle kroków. */
export const EVERY = 6;

/** Poślizg jednego auta w jednym kroku. */
export interface SlideSample {
  readonly step: number;
  readonly id: string;
  readonly distance: number;
  readonly lateral: number;
  readonly speed: number;
  /** Zmiana położenia w bok na metr drogi i obrót nadwozia (rad). */
  readonly slope: number;
  readonly yaw: number;
  readonly locked: -1 | 0 | 1;
  readonly slipping: -1 | 0 | 1;
  readonly spinning: boolean;
  /** Koło, którego auto już nie ma. */
  readonly torn: number | null;
}
/** Miejsce auta na torze; lateral jest NaN, gdy auto jest w alei albo zabrane z toru. */
export interface DriveSample {
  readonly id: string;
  readonly distance: number;
  readonly lateral: number;
}

/** Tablica liczb, która rośnie dwa razy, gdy brakuje miejsca. */
class Column {
  private data = new Float32Array(4096);
  length = 0;
  push(v: number): void {
    if (this.length === this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[this.length++] = v;
  }
  at(i: number): number {
    return this.data[i]!;
  }
}

export class Trail {
  readonly slides: SlideSample[] = [];
  private ids: readonly string[] = [];
  private readonly rows = new Column();
  private before: number[] = [];

  /** Wywoływane po każdym kroku, od pierwszego. */
  note(race: Race): void {
    if (!this.ids.length) this.ids = race.cars.map((c) => c.driverId);
    const { step } = race;
    race.cars.forEach((c, i) => {
      const moved = c.distance - (this.before[i * 2] ?? c.distance);
      const slope = moved > 0.01 ? (c.lateral - this.before[i * 2 + 1]!) / moved : 0;
      [this.before[i * 2], this.before[i * 2 + 1]] = [c.distance, c.lateral];
      const away = c.pit !== null || !!c.out?.cleared;
      if (step % EVERY === 0) {
        this.rows.push(c.distance);
        this.rows.push(away ? NaN : c.lateral);
      }
      if (away) return;
      const spinning = c.trouble?.kind === 'spin';
      const slipping = c.slipFor > 0 && c.slipForce > 0.4 ? c.slipSide : 0;
      if (!spinning && !slipping && c.locked < 0) return;
      const { distance, lateral, speed, locked } = c;
      this.slides.push({
        ...{ step, id: c.driverId, distance, lateral, speed, slope, locked, slipping, spinning },
        yaw: c.trouble?.yaw ?? slipYaw(c),
        torn: c.out?.torn?.wheel ?? null,
      });
    });
  }

  /** Ile spisanych chwil jest nie później niż w podanym kroku. */
  count(step: number): number {
    return Math.min(Math.floor(step / EVERY), this.rows.length / 2 / Math.max(1, this.ids.length));
  }
  /** Miejsca wszystkich aut w chwili numer k, licząc od 0. */
  drives(k: number): DriveSample[] {
    const n = this.ids.length;
    return this.ids.map((id, i) => {
      const at = (k * n + i) * 2;
      return { id, distance: this.rows.at(at), lateral: this.rows.at(at + 1) };
    });
  }
  /** Numer pierwszego poślizgu po podanym kroku. */
  slideAfter(step: number): number {
    let [a, b] = [0, this.slides.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.slides[m]!.step > step) b = m;
      else a = m + 1;
    }
    return a;
  }
}
