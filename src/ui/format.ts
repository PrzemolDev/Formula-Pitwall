import type { Gap } from '../sim/timing.ts';
import type { Tempo } from '../sim/params.ts';
import type { TyreFeel } from '../sim/tyres.ts';

export const DASH = '–';

const fixed = (v: number, digits: number): string => v.toFixed(digits).replace('.', ',');

/** Czas okrążenia lub wyścigu: 1:21,398 albo 13:38,052. */
export function clock(seconds: number, digits = 3): string {
  const unit = 10 ** digits;
  // tysięczne się zaokrągla, tak jak w zapisie wyścigu; krótszy zapis to biegnący zegar, więc nie wyprzedza czasu
  const total = digits === 3 ? Math.round(seconds * unit) : Math.floor(seconds * unit + 1e-6);
  const minutes = Math.floor(total / (60 * unit));
  const rest = (total - minutes * 60 * unit) / unit;
  return `${minutes}:${fixed(rest, digits).padStart(digits ? 3 + digits : 2, '0')}`;
}

/** Różnica czasowa: 0,72 s, +1 okr. albo kreska, gdy nie ma wiarygodnego pomiaru. */
export function gapText(gap: Gap | undefined, digits = 2, plus = false): string {
  if (!gap || gap.kind === 'none') return DASH;
  if (gap.kind === 'laps') return `+${gap.laps} okr.`;
  return `${plus ? '+' : ''}${fixed(gap.seconds, digits)} s`;
}

export const kmh = (metresPerSecond: number): string => String(Math.round(metresPerSecond * 3.6));

export const TEMPO_NAME: Readonly<Record<Tempo, string>> = {
  save: 'Oszczędzaj',
  normal: 'Normalnie',
  attack: 'Atakuj',
};

export const FEEL_NAME: Readonly<Record<TyreFeel, string>> = { cold: 'zimne', good: 'w normie', hot: 'przegrzane' };

/** Prognoza w okrążeniach, zawsze w dół: opona nie może skończyć się wcześniej, niż obiecuje ekran. */
export const lapsText = (laps: number): string => `${fixed(Math.floor(laps * 10) / 10, 1)} okr.`;
