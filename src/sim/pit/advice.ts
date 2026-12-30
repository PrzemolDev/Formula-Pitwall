/**
 * Rady dla gracza i decyzje rywali: kiedy zjechać i po jakie opony. Wszystko wynika z tej samej prognozy zużycia, którą
 * gracz widzi na ekranie: opony muszą dotrwać do zjazdu, a nowe do mety.
 */
import { lapsAt } from '../forecast.ts';
import { compoundsOn, type Tempo } from '../params.ts';
import type { Track } from '../track.ts';
import { freshTyres, type Tyres } from '../tyres.ts';
import { plansFrom, startPlans } from './plan.ts';
import type { Compound } from './state.ts';

/** Zapas w okrążeniach: w walce i za rywalem opony zużywają się trochę szybciej niż w samotnej jeździe. */
const RESERVE = 0.3;
/** Nowy komplet ma przed sobą dłuższą drogę, więc i zapas jest większy. */
const NEW_RESERVE = 0.4;

export interface Worn {
  readonly tyres: Tyres;
  readonly distance: number;
  readonly lap: number;
}

/**
 * Zalecane okrążenia zjazdu dla auta na torze. left: na ile okrążeń wystarczą opony w obecnym tempie, saving: w tempie
 * Oszczędzaj. Od okrążenia z najszybszego planu do ostatniego, na którego koniec opony na pewno dotrwają. Plan na dwa
 * postoje ma pierwszy zjazd wcześniej niż plan na jeden. planned: okrążenie z planu, jeśli ktoś już go policzył.
 */
export function stopWindow(
  track: Track,
  laps: number,
  car: Worn,
  left: number,
  saving: number,
  planned: number | null = firstStop(plansFrom(track, laps, car, 'normal')[0]?.stops),
): readonly [from: number, to: number] | null {
  const done = car.distance / track.length;
  const toGo = laps - done;
  // zjazd na ostatnim okrążeniu już nic nie daje: wystarczy zwolnić
  if (left >= toGo || (toGo < 2 && saving >= toGo) || car.lap >= laps) return null;
  const now = Math.max(car.lap, 1);
  const to = Math.min(laps - 1, Math.max(now, Math.floor(done + left - RESERVE)));
  return [Math.min(to, Math.max(now, planned ?? now)), to];
}

/** Okrążenie pierwszego zjazdu z planu. Plan bez postoju nie każe zjeżdżać, dopóki opony trzymają, a bez planu: zaraz. */
export const firstStop = (stops: ReadonlyArray<{ readonly lap: number }> | undefined): number | null =>
  stops ? (stops[0]?.lap ?? Infinity) : null;

const lives = new WeakMap<Track, Map<string, number>>();
/** Na ile okrążeń wystarcza nowy komplet. */
function lifeOf(track: Track, compound: Compound, tempo: Tempo): number {
  let known = lives.get(track);
  if (!known) lives.set(track, (known = new Map()));
  let life = known.get(compound + tempo);
  if (life === undefined)
    known.set(compound + tempo, (life = lapsAt(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, tempo)));
  return life;
}

/** Czy nowy komplet dotrwa do mety. */
export const lastsTo = (track: Track, compound: Compound, lapsLeft: number, tempo: Tempo): boolean =>
  lifeOf(track, compound, tempo) >= lapsLeft + NEW_RESERVE;

/** Najtrwalsze opony, jakie wolno założyć na tym torze. */
export const hardest = (track: Track): Compound => compoundsOn(track).at(-1)!;

/**
 * Zalecane opony na resztę wyścigu: te, od których zaczyna się najszybszy plan. Zwykle dojeżdżają do mety, a gdy bardziej
 * opłaca się stanąć jeszcze raz, są pierwszym z dwóch kompletów.
 */
export const suggested = (track: Track, lapsLeft: number, tempo: Tempo): Compound =>
  startPlans(track, Math.max(1, lapsLeft), tempo, 1)[0]?.first ?? hardest(track);

/** Czy auto wyjedzie z alei tuż za kimś albo w grupie, więc nie wykorzysta od razu świeżych opon. */
export const crowded = ({ near, group }: { readonly near: { readonly gap: number } | null; readonly group: boolean }) =>
  group || (near !== null && near.gap > -0.4);

/** Czy opony nie dotrwają do końca następnego okrążenia ani do mety, więc trzeba zjechać już na tym. */
export function mustStop(track: Track, laps: number, car: Worn, tempo: Tempo): boolean {
  const done = car.distance / track.length;
  const end = Math.min(laps, Math.max(car.lap, 1) + 1);
  return lapsAt(track, car, tempo) < end - done + RESERVE / 2;
}
