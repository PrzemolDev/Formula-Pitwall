/** Nazwy i opisy opon do pokazania graczowi. Litera i kolor zawsze idą razem z nazwą. */
import type { Compound } from './state.ts';

const NAMES: Readonly<Record<Compound, readonly [name: string, note: string]>> = {
  S: ['Miękkie', 'na krótki, szybki odcinek'],
  M: ['Pośrednie', 'równe tempo i trwałość'],
  H: ['Twarde', 'na długi przejazd do mety'],
  W: ['Deszczowe', 'pełne deszczowe, jedyne na ulewę'],
};
export const compoundName = (c: Compound): string => NAMES[c][0];
export const compoundNote = (c: Compound): string => NAMES[c][1];
