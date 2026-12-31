/** Nazwy i opisy opon do pokazania graczowi. Litera i kolor zawsze idą razem z nazwą. */
import type { Compound } from './state.ts';

const NAMES: Readonly<Record<Compound, readonly [name: string, note: string]>> = {
  S: ['Miękkie', 'na krótki, szybki odcinek'],
  M: ['Pośrednie', 'równe tempo i trwałość'],
  H: ['Twarde', 'na długi przejazd do mety'],
  I: ['Przejściowe', 'na wilgotny tor i lekki deszcz'],
  W: ['Deszczowe', 'na ulewę i dużo wody'],
};
export const compoundName = (c: Compound): string => NAMES[c][0];
export const compoundNote = (c: Compound): string => NAMES[c][1];

/** Powody straconego zjazdu. */
export const PIT_MISS = {
  blocked: 'rywal zajął drogę do wjazdu',
  wide: 'auto nie zmieściło się we wjeździe',
  lost: 'auto wypadło z toru jazdy przed wjazdem',
} as const;
