/** Punkty za miejsca na mecie. Kto odpadł, nie dostaje nic. */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] as const;
/** Sprint jest krótki, więc daje mniej i nie zastępuje głównego wyścigu. */
export const SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1] as const;

export const pointsFor = (table: readonly number[], place: number, out: boolean): number =>
  out ? 0 : (table[place - 1] ?? 0);
