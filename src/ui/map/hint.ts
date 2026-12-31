/** Jedna najważniejsza informacja pod mapą. */
import type { DrsView } from '../../sim/drs.ts';
import { alone } from '../../app/notices.ts';
import { mod } from '../../sim/track.ts';
import type { Flag, ZoneShape } from './geometry.ts';

export interface Hint {
  readonly text: string;
  readonly tone: 'plain' | 'mint' | 'warning';
}

export interface HintFacts {
  /** Neutralizacja całego toru. */
  readonly neutral: 'vsc' | 'sc' | null;
  readonly length: number;
  readonly distance: number;
  readonly lap: number;
  readonly finished: boolean;
  /** Pęknięta opona i auto rozbite. */
  readonly burst: boolean;
  readonly out: boolean;
  readonly inPit: 'lane' | 'stop' | null;
  readonly flags: readonly Flag[];
  readonly zones: readonly ZoneShape[];
  readonly drs: DrsView;
}

const seconds = (gap: number): string => `${gap.toFixed(2).replace('.', ',')} s`;
const metres = (m: number): string =>
  m >= 995 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${m < 100 ? Math.round(m) : Math.round(m / 10) * 10} m`;

export function hintOf(f: HintFacts): Hint {
  if (f.neutral) return { text: f.neutral === 'vsc' ? 'VSC' : 'Safety Car', tone: 'warning' };
  if (f.flags.length) {
    const names = [...new Set(f.flags.map((x) => x.sector))].sort().map((k) => `S${k + 1}`);
    return { text: `Żółta · ${names.join(', ')}`, tone: 'warning' };
  }
  const plain = (text: string): Hint => ({ text, tone: 'plain' });
  if (f.out) return plain('Koniec wyścigu');
  if (f.finished) return plain('Meta');
  if (f.burst) return plain('Pęknięta opona');
  if (f.inPit) return plain(f.inPit === 'stop' ? 'Postój w boksie' : 'Aleja serwisowa');
  if (!f.zones.length) return plain('DRS wyłączony');
  const { status, gap, zone, from } = f.drs;
  if (status === 'open') return { text: 'DRS aktywny', tone: 'mint' };
  const measured = (text: string): string => (gap === null ? text : `${seconds(gap)} · ${text}`);
  if (status === 'ready') return { text: measured(f.drs.now ? 'DRS dostępny' : 'DRS przyznany'), tone: 'mint' };
  if (status === 'used') return plain('DRS użyty');
  // przy dużym odstępie liczba nic nie mówi, tak samo jak na tablicy auta
  if (status === 'far') return plain(alone(gap) ? 'Nikt z przodu' : measured('za daleko na DRS'));
  if (status === 'locked' && zone !== null) return plain(measured(`DRS od ${from}. okr.`));
  const left = (z: ZoneShape): number => mod(z.detection - f.distance, f.length);
  const next = f.zones.reduce((a, b) => (left(b) < left(a) ? b : a));
  // pomiar przed metą 1. okrążenia już się liczy, bo jego strefa zaczyna się na drugim
  const opens = f.distance + left(next) + mod(next.activation - next.detection, f.length);
  if (f.lap === 0 || Math.floor(opens / f.length) + 1 < from) return plain(`DRS od ${from}. okr.`);
  return plain(`Do pomiaru ${metres(left(next))}`);
}
