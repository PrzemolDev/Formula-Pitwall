/** Kiedy podczas wymiany przodu stary nos odchodzi od auta i kiedy nowy jest już przyłożony. Czyste obliczenia. */
import type { Stop } from '../../sim/pit/crew.ts';

type Swap = NonNullable<Stop['nose']>;

/** Najpierw puszczają mocowania, a dopiero potem nos rusza z miejsca. */
const FREE = 0.45;
/** Nowy nos trafia na miejsce w połowie czasu zakładania, a resztę zajmuje mocowanie i ustawienie klap. */
const SET = 0.5;

export const noseLoose = ({ off }: Swap): number => Math.round(off[0] + FREE * (off[1] - off[0]));
export const noseSet = ({ on }: Swap): number => Math.round(on[0] + SET * (on[1] - on[0]));

/** Co jest teraz na przodzie auta. */
export const noseOn = (swap: Swap | null, step: number): 'old' | 'none' | 'new' =>
  !swap || step < noseLoose(swap) ? 'old' : step < noseSet(swap) ? 'none' : 'new';
