/** Uszkodzenia auta gracza na ekranie: co, z której strony, ile kosztuje i czy zjeżdżać. Tylko odczyt. */
import { crippled, gradeOf, INTACT, wingBroken, worst, type Grade, type Part } from '../sim/damage.ts';
import { wingTime } from '../sim/pit/crew.ts';
import { lapLoss, wingGain } from '../sim/pit/repair.ts';
import type { Race } from '../sim/race.ts';
import type { PitView } from './pit-view.ts';

/** stay: jedź dalej, stop: wymiana przy najbliższej zmianie opon, box: opłaca się osobny zjazd. */
export type Advice = 'stay' | 'stop' | 'box';

export interface DamageView {
  readonly part: Exclude<Part, 'paint'>;
  readonly name: string;
  readonly side: string;
  readonly grade: Grade;
  /** O ile sekund wolniejsze jest okrążenie. */
  readonly perLap: number;
  readonly advice: Advice;
  /** Uszkodzenie tak poważne, że kierowca jedzie najwyżej jak przy Oszczędzaj. */
  readonly limp: boolean;
  /** Stan każdej części, do ikony. Kolejność stron: lewa, prawa. */
  readonly grades: Readonly<Record<Exclude<Part, 'paint'>, readonly [Grade, Grade]>>;
  /** Przednie skrzydło da się wymienić: ile to trwa i czy mechanicy je wymienią, jeśli gracz niczego nie zmieni. */
  readonly wing: { readonly seconds: number; readonly planned: boolean } | null;
}

export const PART_NAME: Readonly<Record<Exclude<Part, 'paint'>, string>> = {
  wing: 'Przednie skrzydło',
  rear: 'Tylne skrzydło',
  floor: 'Podłoga',
  arm: 'Zawieszenie',
};
export const sideName = (side: number): string => (side < 0 ? 'lewa strona' : side > 0 ? 'prawa strona' : '');

/** wing: wybór gracza przed wezwaniem albo null, gdy zdaje się na rachunek. */
export function damageView(race: Race, me: string, pit: PitView | null, wing: boolean | null): DamageView | null {
  const car = race.car(me);
  const { damage, tempo } = car;
  const main = damage === INTACT ? null : worst(damage);
  if (!main) return null;
  const { track, config } = race;
  const both = (p: Exclude<Part, 'paint'>): readonly [Grade, Grade] => [
    gradeOf([damage[p][0], 0]),
    gradeOf([damage[p][1], 0]),
  ];
  const lap = pit?.forecast?.lap ?? config.laps;
  const gain = wingGain(track, config.laps, damage, lap, tempo);
  const reachable = !!pit?.forecast?.possible && !car.pit && car.finishTime === null && !car.out;
  const chosen = car.pit ? (car.pit.stop ? car.pit.stop.nose !== null : car.pit.wing) : (car.box?.wing ?? wing);
  // osobny zjazd musi oddać więcej niż cała strata w alei, a prognoza straty zawiera już pracę przy skrzydle
  const extra = pit?.forecast ? gain + wingTime - pit.forecast.loss : -Infinity;
  const stopping = pit !== null && (pit.window !== null || (pit.order !== null && !pit.order.penalty));
  const advice: Advice = !reachable || gain <= 0 ? 'stay' : stopping ? 'stop' : extra > 0 ? 'box' : 'stay';
  return {
    part: main.part,
    name: PART_NAME[main.part],
    side: sideName(main.side),
    grade: main.grade,
    perLap: lapLoss(track, damage, tempo),
    advice,
    limp: crippled(damage),
    grades: { wing: both('wing'), rear: both('rear'), floor: both('floor'), arm: both('arm') },
    wing: wingBroken(damage) && (reachable || car.pit) ? { seconds: wingTime, planned: chosen ?? gain > 0 } : null,
  };
}
