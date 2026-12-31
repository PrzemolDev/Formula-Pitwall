/** Zmienna pogoda słowami, wspólnymi dla menu, HUD-u i panelu strategii. */
import type { AheadView, Surface, WeatherView } from '../app/weather-view.ts';
import type { Falling } from '../sim/weather.ts';

export const FALLING: Readonly<Record<Falling, string>> = {
  none: 'bez deszczu',
  drizzle: 'mżawka',
  rain: 'deszcz',
  storm: 'ulewa',
};
export const SURFACE_NAME: Readonly<Record<Surface, string>> = {
  dry: 'tor suchy',
  line: 'sucha linia',
  damp: 'tor wilgotny',
  wet: 'tor mokry',
  flooded: 'dużo wody',
};
export const TREND_SIGN = { up: '↗', down: '↘', steady: '' } as const;
export const TREND_NAME = {
  up: 'będzie padać mocniej',
  down: 'deszcz słabnie',
  steady: 'bez większych zmian',
} as const;
export const percent = (chance: number): string => `${Math.round(chance * 10) * 10}%`;

/** Kiedy: „zaraz”, „za ok. 2 okr.” albo „za 2–4 okr.”. */
export function whenText(from: number, to: number): string {
  const [a, b] = [Math.round(from), Math.max(1, Math.round(to))];
  if (from < 0.5 && to < 1.5) return 'zaraz';
  return a >= b ? `za ok. ${b} okr.` : `za ${Math.max(1, a)}–${Math.max(b, Math.max(1, a) + 1)} okr.`;
}
export const aheadText = (falling: Falling, from: number, to: number): string => {
  const when = whenText(from, to);
  const text =
    falling === 'none' ? `${when} może przestać padać` : `${when} możliwy ${falling === 'rain' ? 'deszcz' : ''}`;
  const full = falling === 'drizzle' ? `${when} możliwa mżawka` : falling === 'storm' ? `${when} możliwa ulewa` : text;
  return full[0]!.toUpperCase() + full.slice(1);
};

/** Dwa słowa nad mapą: co pada i jaki jest tor, ze strzałką trendu. */
export const nowText = ({ falling, trend, surface }: WeatherView): string =>
  `${falling === 'none' ? (trend === 'up' ? 'zbiera się na deszcz' : 'nie pada') : FALLING[falling]}${
    falling === 'none' ? '' : ` ${TREND_SIGN[trend]}`.trimEnd()
  }, ${SURFACE_NAME[surface]}`;

/** Prognoza jednym zdaniem do panelu strategii. */
export const outlookText = (ahead: readonly AheadView[]): string =>
  ahead.length
    ? ahead.map((a) => `${aheadText(a.falling, a.from, a.to)} (${a.chance}%).`).join(' ')
    : 'Prognoza nie zapowiada zmian.';
