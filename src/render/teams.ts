import type { Look, Pattern } from '../look/look.ts';
import { DRIVERS } from '../sim/setup.ts';

/** Barwy drużyn i kasków. Wszystkie nazwy i malowania są fikcyjne. */
export interface Team {
  readonly name: string;
  readonly c1: string;
  readonly c2: string;
  readonly c3: string;
  /** Wzór malowania w livery.ts. */
  readonly p: Pattern;
}

export const TEAMS: readonly Team[] = [
  { name: 'Kometa GP', c1: '#e5402a', c2: '#f6efe2', c3: '#3a0d12', p: 'comet' },
  { name: 'Cytrus Racing', c1: '#f5d327', c2: '#1a1b1c', c3: '#ffffff', p: 'chevron' },
  { name: 'Nordvik', c1: '#a9d8ee', c2: '#153a63', c3: '#ffffff', p: 'split' },
  { name: 'Halcyon', c1: '#0f9a8f', c2: '#0d2f35', c3: '#f3b43f', p: 'waves' },
  { name: 'Orbita', c1: '#6d49c9', c2: '#efeaf9', c3: '#2a1560', p: 'ring' },
  { name: 'Taiga Racing', c1: '#1e5a3a', c2: '#e9dfc6', c3: '#c8662b', p: 'stripe' },
  { name: 'Mistral GP', c1: '#f08fb0', c2: '#24476f', c3: '#ffffff', p: 'waves' },
  { name: 'Obsidian', c1: '#1d1e22', c2: '#c98d5a', c3: '#4a4c53', p: 'stripe' },
  { name: 'Dune Autosport', c1: '#cf9450', c2: '#3a2413', c3: '#f3e3c8', p: 'split' },
  { name: 'Boreas', c1: '#f0f3f5', c2: '#1a73a8', c3: '#0e2c42', p: 'chevron' },
  { name: 'Rapid Nova', c1: '#1f49c9', c2: '#ff7a2f', c3: '#ffffff', p: 'comet' },
];

const HELMETS: Readonly<Record<string, readonly [string, string]>> = {
  prz: ['#f6efe2', '#e5402a'],
  lem: ['#f5d327', '#1a1b1c'],
  fer: ['#efeaf9', '#6d49c9'],
  var: ['#c98d5a', '#1d1e22'],
  sor: ['#f3b43f', '#0f9a8f'],
  tor: ['#ffffff', '#153a63'],
  kal: ['#c8662b', '#e9dfc6'],
  mir: ['#24476f', '#f08fb0'],
  ber: ['#1a73a8', '#f0f3f5'],
  nov: ['#ff7a2f', '#1f49c9'],
};

/** Fabryczny wygląd bolidu: barwy jego drużyny i jej nazwa w miejscach dla sponsorów. */
export const TEAM_LOOKS: Readonly<Record<string, Look>> = Object.fromEntries(
  DRIVERS.map(({ id, team }) => {
    const { name, c1, c2, c3, p } = TEAMS[team]!;
    const text = name.toUpperCase();
    const sponsors = { boki: { text }, tyl: { text }, plytkiTyl: { text } };
    return [id, { p, c1, c2, c3, helmet: HELMETS[id]!, sponsors }];
  }),
);
