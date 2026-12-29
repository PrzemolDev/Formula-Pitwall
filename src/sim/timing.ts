/**
 * Pomiar różnic czasowych. Tor ma punkty pomiaru co około 50 m, a każde auto zapisuje chwilę
 * minięcia każdego z nich. Różnica między autami to różnica czasu w TYM SAMYM punkcie.
 */
import { CHECKPOINT_SPACING } from './params.ts';
import type { Track } from './track.ts';
import type { CarState } from './types.ts';

export type Gap =
  /** Brak wspólnego punktu pomiaru, pokazujemy kreskę. */
  | { readonly kind: 'none' }
  | { readonly kind: 'time'; readonly seconds: number }
  | { readonly kind: 'laps'; readonly laps: number };

export class Timing {
  readonly spacing: number;
  private readonly track: Track;
  /** passages[auto][k] = czas minięcia k-tego punktu od pierwszego przejazdu przez linię. */
  private readonly passages: number[][];

  constructor(track: Track, cars: number) {
    this.track = track;
    this.spacing = track.length / Math.round(track.length / CHECKPOINT_SPACING);
    this.passages = Array.from({ length: cars }, () => []);
  }

  record(car: number, from: number, to: number, time: number, dt: number): void {
    const list = this.passages[car]!;
    while (list.length * this.spacing <= to) {
      const at = list.length * this.spacing;
      list.push(time + (dt * (at - from)) / (to - from));
    }
  }

  save(): number[][] {
    return this.passages.map((list) => [...list]);
  }
  load(passages: ReadonlyArray<readonly number[]>): void {
    this.passages.forEach((list, i) => list.splice(0, list.length, ...passages[i]!));
  }

  /** Czas, w którym auto minęło punkt k, albo undefined. */
  passage(car: number, k: number): number | undefined {
    return this.passages[car]![k];
  }

  /** Ostatni wspólny punkt pomiaru, na którym opiera się odczyt gap: jego droga od linii startu (m). */
  lastPoint(car: number): number {
    return (this.passages[car]!.length - 1) * this.spacing;
  }

  /** O ile auto z tyłu jest za autem z przodu, zmierzone w ostatnim punkcie (co około 50 m), do wyświetlania. */
  gap(cars: readonly CarState[], front: number, back: number): Gap {
    const f = cars[front]!;
    const b = cars[back]!;
    if (f.finishTime !== null && b.finishTime !== null && f.lapTimes.length === b.lapTimes.length)
      return { kind: 'time', seconds: b.finishTime - f.finishTime };
    const laps = Math.floor((f.distance - b.distance) / this.track.length);
    if (laps >= 1) return { kind: 'laps', laps };
    const k = this.passages[back]!.length - 1;
    const tb = this.passages[back]![k];
    const tf = this.passages[front]![k];
    if (tb === undefined || tf === undefined || tb < tf) return { kind: 'none' };
    return { kind: 'time', seconds: tb - tf };
  }
}
