/**
 * Zwykłe ludzkie pomyłki: kierowca hamuje o kilka metrów za późno albo dodaje gazu o chwilę za wcześnie. Szansa zależy
 * od tego, co dzieje się na torze, i rośnie powoli: sama bliskość rywala niczego nie wymusza. Losowanie jest jedno na
 * hamowanie, z ciągu liczb tego kierowcy, więc powtórka i każdy komputer dają to samo.
 */
import { clamp } from '../motion.ts';
import { ERROR, type Tempo } from '../params.ts';
import type { Traits } from './traits.ts';

/** Zmęczenie głowy, oba od 0 do 1. */
export interface Nerves {
  /** Rywal siedzi na ogonie od wielu zakrętów. */
  readonly strain: number;
  /** Długa jazda na granicy, w tempie „Atakuj”. */
  readonly push: number;
}
export const CALM: Nerves = { strain: 0, push: 0 };

/** Co utrudnia to hamowanie: wszystko od 0 do 1. */
export interface Trial extends Nerves {
  /** Ktoś jedzie obok albo walczą trzy auta: wolna linia się zamyka. */
  readonly fight: number;
  /** Mgła wodna z auta z przodu: słabo widać, kiedy ono hamuje. */
  readonly spray: number;
  /** Mokry tor. */
  readonly wet: number;
  /** Zużycie opon, które już czuć w przyczepności. */
  readonly worn: number;
}

type Reason = keyof Trial;
/** Powód do pokazania graczowi. */
export const ERROR_WHY: Readonly<Record<Reason, string>> = {
  strain: 'długa presja z tyłu',
  push: 'długi atak na granicy',
  fight: 'walka koło w koło',
  spray: 'mało widać w wodzie',
  wet: 'mokry tor',
  worn: 'zużyte opony',
};

/** Napięcie narasta przez wiele zakrętów i tak samo stopniowo schodzi. Zmiana tempa na chwilę niczego nie kasuje. */
export function settle(now: Nerves, pressed: boolean, pushing: boolean, seconds: number): Nerves {
  const towards = (v: number, up: boolean, rise: number, fall: number): number =>
    clamp(v + (up ? seconds / rise : -seconds / fall), 0, 1);
  const strain = towards(now.strain, pressed, ERROR.strainRise, ERROR.strainFall);
  const push = towards(now.push, pushing, ERROR.pushRise, ERROR.pushFall);
  return strain === now.strain && push === now.push ? now : { strain, push };
}

/** Opanowanie i dokładność kierowcy zmniejszają szansę, ale nikomu jej nie odbierają. */
const nerve = ({ composure, precision }: Traits): number =>
  1 - ERROR.composure * composure - ERROR.precision * precision;

/** Szansa na pomyłkę przy tym hamowaniu i to, co waży w niej najwięcej. */
export function errorChance(
  t: Trial,
  traits: Traits,
  tempo: Tempo = 'normal',
): { readonly chance: number; readonly why: string } {
  let sum: number = ERROR.base;
  let why = '';
  let most: number = ERROR.base;
  for (const key of ['strain', 'push', 'fight', 'spray', 'wet', 'worn'] as const) {
    const part = ERROR.by[key] * t[key];
    sum += part;
    if (part > most) [most, why] = [part, ERROR_WHY[key]];
  }
  return { chance: sum * nerve(traits) * ERROR.pace[tempo], why };
}

/** Siła pomyłki (0..1) z jednej liczby losowej (0..1), albo null, gdy hamowanie się udało. Większość pomyłek jest mała. */
export function errorSize(drawn: number, chance: number): number | null {
  if (drawn >= chance) return null;
  const x = 1 - drawn / chance;
  return x * x * x;
}

/** O ile metrów za późno. Mała pomyłka to samo zablokowane koło: hamowanie zaczyna się na czas, ale trwa dłużej. */
export const errorMetres = (size: number): number =>
  size < ERROR.wide ? 0 : ERROR.least + ((ERROR.most - ERROR.least) * (size - ERROR.wide)) / (1 - ERROR.wide);

/** Jaka część mocnych uślizgów tyłu kończy się obrotem: gdy głowa jest zmęczona, woda leży na torze, a opony są zużyte. */
export const spinShare = (t: Nerves & Pick<Trial, 'wet' | 'worn'>, traits: Traits): number =>
  ERROR.spin * (ERROR.spinDry + (1 - ERROR.spinDry) * t.wet) * (0.4 + t.strain + t.push + t.worn) * nerve(traits);
