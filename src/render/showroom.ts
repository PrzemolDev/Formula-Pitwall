/** Kamera przy wybieraniu wyglądu: krąży wokół bolidu, a po wskazaniu miejsca na sponsora sama na nie patrzy. */
import type { Place } from '../look/look.ts';

export interface Orbit {
  /** Kąt wokół auta: 0 z przodu, dodatni w stronę prawego boku. */
  turn: number;
  /** Wysokość nad poziomem, w radianach. */
  lift: number;
  dist: number;
}
const START: Orbit = { turn: -1.85, lift: 0.42, dist: 13.5 };
/** Skąd najlepiej widać dane miejsce. */
const FROM: Readonly<Record<Place, Orbit>> = {
  boki: { turn: 1.45, lift: 0.22, dist: 13 },
  pokrywa: { turn: 1.9, lift: 0.3, dist: 11.5 },
  tyl: { turn: 0.35, lift: 0.8, dist: 10.5 },
  przod: { turn: 0.25, lift: 0.75, dist: 10.5 },
  nos: { turn: 0.2, lift: 0.75, dist: 9.5 },
  plytkiTyl: { turn: 1.9, lift: 0.22, dist: 11.5 },
  plytkiPrzod: { turn: 1.15, lift: 0.22, dist: 11.5 },
};
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const TAU = 2 * Math.PI;

export class Showroom {
  open = false;
  private readonly now: Orbit = { ...START };
  private want: Orbit = { ...START };

  show(on: boolean): void {
    if (on && !this.open) Object.assign(this.now, (this.want = { ...START }), { dist: START.dist * 1.6 });
    this.open = on;
  }
  lookAt(place: Place): void {
    const { turn, ...rest } = FROM[place];
    // najkrótszą drogą, także gdy gracz obrócił auto kilka razy
    const round = Math.round((this.now.turn - turn) / TAU) * TAU;
    this.want = { ...rest, turn: turn + round };
  }
  /** Przeciągnięcie palcem albo myszą, w pikselach. */
  drag(dx: number, dy: number): void {
    this.want.turn += dx * 0.008;
    this.want.lift = clamp(this.want.lift + dy * 0.006, 0.08, 1.35);
  }
  zoomBy(factor: number): void {
    this.want.dist = clamp(this.want.dist * factor, 7.5, 24);
  }
  update(dt: number): Readonly<Orbit> {
    const k = 1 - Math.exp(-6 * dt);
    for (const key of ['turn', 'lift', 'dist'] as const) this.now[key] += (this.want[key] - this.now[key]) * k;
    return this.now;
  }
}
