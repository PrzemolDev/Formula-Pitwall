/** Układ HUD-u dla rozmiaru okna: skala, zwarta wersja na laptop i granica, poniżej której zostaje HUD na małe ekrany. */

/** Panele wariantu C mieszczą się bez nachodzenia od takiego rozmiaru (piksele po przeskalowaniu). */
const LEAST = { width: 1270, height: 690 };
/** Mniejsze okno, na przykład telefon poziomo, dostaje prosty HUD z dużymi przyciskami pod palec. */
const SMALL = { width: 1100, height: 600 };

export interface Layout {
  readonly zoom: number;
  readonly compact: boolean;
  readonly wide: boolean;
}
export const fitsFull = (width: number, height: number): boolean =>
  width >= SMALL.width && height >= SMALL.height && width > height;

/** scale: ustawienie gracza w procentach. Większa skala, niż pozwala okno, zatrzymuje się na największej, która się mieści. */
export function layoutOf(width: number, height: number, scale: number): Layout {
  const wanted = (scale / 100) * (width > 2300 ? 1.25 : 1);
  const zoom = Math.round(Math.min(wanted, width / LEAST.width, height / LEAST.height) * 1000) / 1000;
  const [w, h] = [width / zoom, height / zoom];
  return { zoom, compact: w < 1800 || h < 780, wide: w >= 2000 };
}
