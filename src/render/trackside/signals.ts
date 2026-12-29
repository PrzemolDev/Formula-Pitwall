/**
 * Co pokazują panele świetlne i flagi. Czysta funkcja stanu wyścigu: nic nie pamięta, więc po rewanżu,
 * powrocie do gry i zmianie toru nie zostaje żaden stary sygnał.
 */
import { GAME } from '../../rules/fia2025.ts';
import { mod } from '../../sim/track.ts';

export const SIGNALS = ['off', 'yellow', 'green', 'red', 'sc', 'vsc', 'blue'] as const;
export type Signal = (typeof SIGNALS)[number];

export interface FlagFacts {
  /** Długość toru (m). */
  readonly length: number;
  readonly time: number;
  /** Odcinek flagowy → do kiedy świeci żółta (s czasu wyścigu). Odcinki są równe i liczą się od linii startu. */
  readonly yellow: readonly number[];
  /** Zdarzenia dla całego toru. */
  readonly red: boolean;
  readonly sc: boolean;
  readonly vsc: boolean;
  /** Wyścig został właśnie wznowiony po neutralizacji. */
  readonly green?: boolean;
}
export const NO_FLAGS: FlagFacts = { length: 1, time: 0, yellow: [], red: false, sc: false, vsc: false };

/** Ile sekund po odwołaniu żółtej panele świecą na zielono. */
export const GREEN_TIME = 5;

/** Numer pierwszego miejsca za punktem s (droga rośnie, za metą liczy się od początku). */
const firstAfter = (places: ReadonlyArray<{ readonly s: number }>, s: number, length: number): number => {
  let best = -1;
  let least = Infinity;
  places.forEach((p, i) => {
    const d = mod(p.s - s, length);
    if (d < least) [best, least] = [i, d];
  });
  return best;
};
const lastBefore = (places: ReadonlyArray<{ readonly s: number }>, s: number, length: number): number => {
  let best = -1;
  let least = Infinity;
  places.forEach((p, i) => {
    const d = mod(s - p.s, length);
    if (d < least) [best, least] = [i, d];
  });
  return best;
};

/**
 * Stan każdego miejsca przy torze. Żółta świeci tam, gdzie obowiązuje w wyścigu: w zagrożonym odcinku i na 150 m
 * dojazdu, a do tego na jednym panelu wcześniej, żeby ostrzeżenie było widać przed zagrożeniem. Pierwszy panel za
 * zagrożeniem jest zielony: tu ograniczenie się kończy.
 */
export function signalsAt(places: ReadonlyArray<{ readonly s: number }>, flags: FlagFacts): Signal[] {
  const { length, time, yellow, red, sc, vsc, green } = flags;
  const base: Signal = red ? 'red' : sc ? 'sc' : vsc ? 'vsc' : green ? 'green' : 'off';
  const out: Signal[] = places.map(() => base);
  if (red || !places.length) return out;
  const each = length / yellow.length;
  const reach = (k: number, set: (i: number) => void): void => {
    const start = k * each - GAME.flagWarning;
    places.forEach((p, i) => mod(p.s - start, length) < each + GAME.flagWarning && set(i));
    set(lastBefore(places, start, length));
  };
  const lit = yellow.map((until) => until > time);
  // podczas neutralizacji zielony znak na środku toru wprowadzałby w błąd
  if (base === 'off')
    yellow.forEach((until, k) => {
      if (until <= time && time < until + GREEN_TIME) reach(k, (i) => (out[i] = 'green'));
    });
  if (base === 'off')
    lit.forEach((on, k) => {
      if (on && !lit[(k + 1) % lit.length]) out[firstAfter(places, (k + 1) * each, length)] = 'green';
    });
  lit.forEach((on, k) => on && reach(k, (i) => (out[i] = 'yellow')));
  return out;
}
