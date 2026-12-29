/**
 * Rady dla gracza i decyzje rywali: kiedy zjechać i po jakie opony. Wszystko wynika z tej samej prognozy zużycia, którą
 * gracz widzi na ekranie: opony muszą dotrwać do zjazdu, a nowe do mety.
 */
import { lapsAt } from '../forecast.ts';
import { compoundsOn, type Tempo } from '../params.ts';
import type { Track } from '../track.ts';
import { freshTyres, type Tyres } from '../tyres.ts';
import type { Compound } from './state.ts';

/** Krótszy wyścig da się przejechać na jednym komplecie. */
export const STOP_FROM_LAPS = 6;
/** Zapas w okrążeniach: w walce i za rywalem opony zużywają się trochę szybciej niż w samotnej jeździe. */
const RESERVE = 0.3;
/** Nowy komplet ma przed sobą dłuższą drogę, więc i zapas jest większy. */
const NEW_RESERVE = 0.4;

/** Okrążenia, na których końcu najlepiej zjechać: przy dziesięciu to 5. i 6. Null, gdy postój nie jest potrzebny. */
export function pitWindow(laps: number): readonly [from: number, to: number] | null {
  if (laps < STOP_FROM_LAPS) return null;
  const from = Math.floor(laps / 2);
  return [from, from + 1];
}

export interface Worn {
  readonly tyres: Tyres;
  readonly distance: number;
  readonly lap: number;
}

/**
 * Zalecane okrążenia zjazdu dla auta na torze. left: na ile okrążeń wystarczą opony w obecnym tempie, saving: w tempie
 * Oszczędzaj. Od środka tego, co zostało, do ostatniego okrążenia, na którego koniec opony na pewno dotrwają.
 */
export function stopWindow(
  track: Track,
  laps: number,
  car: Worn,
  left: number,
  saving: number,
): readonly [from: number, to: number] | null {
  const done = car.distance / track.length;
  const toGo = laps - done;
  // zjazd na ostatnim okrążeniu już nic nie daje: wystarczy zwolnić
  if (left >= toGo || (toGo < 2 && saving >= toGo) || car.lap >= laps) return null;
  const now = Math.max(car.lap, 1);
  const to = Math.min(laps - 1, Math.max(now, Math.floor(done + left - RESERVE)));
  const since = car.tyres.fittedAt > 0 ? car.tyres.fittedAt / track.length : 0;
  return [Math.min(to, Math.max(now, Math.floor((since + laps) / 2))), to];
}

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

/** Zalecane opony: najmiększe, które w tym tempie dotrwają do mety. */
export const suggested = (track: Track, lapsLeft: number, tempo: Tempo): Compound =>
  compoundsOn(track).find((c) => lastsTo(track, c, lapsLeft, tempo)) ?? hardest(track);

/** Czy auto wyjedzie z alei tuż za kimś albo w grupie, więc nie wykorzysta od razu świeżych opon. */
export const crowded = ({ near, group }: { readonly near: { readonly gap: number } | null; readonly group: boolean }) =>
  group || (near !== null && near.gap > -0.4);

/** Czy opony nie dotrwają do końca następnego okrążenia ani do mety, więc trzeba zjechać już na tym. */
export function mustStop(track: Track, laps: number, car: Worn, tempo: Tempo): boolean {
  const done = car.distance / track.length;
  const end = Math.min(laps, Math.max(car.lap, 1) + 1);
  return lapsAt(track, car, tempo) < end - done + RESERVE / 2;
}
