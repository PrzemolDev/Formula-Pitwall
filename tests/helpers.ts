import { NoticeBoard } from '../src/app/notices.ts';
import { Race } from '../src/sim/race.ts';
import { raceConfig, steadyConfig } from '../src/sim/setup.ts';
import type { Tempo } from '../src/sim/params.ts';
import { sample } from '../src/sim/track.ts';
import type { CarState, GridEntry, RaceEvent } from '../src/sim/types.ts';
import { bodyGap } from '../tools/poscig.ts';

export const KMH = 3.6;

export function finish(race: Race, onStep?: () => void): Race {
  const limit = 60 * 60 * 40;
  while (race.phase !== 'finished') {
    race.advance();
    onStep?.();
    if (race.step > limit) throw new Error('Wyścig się nie skończył.');
  }
  return race;
}

export const alone = (tempo: Tempo, laps = 2): Race =>
  new Race({ trackId: 'monza', laps, grid: [{ driverId: 'prz', slot: 14, pace: 1, tempo }] });

/** Opony zawsze nowe i w swoim oknie temperatury: do porównań samej jazdy, bez wpływu zużycia i ciepła. */
export function freshAlways(race: Race): Race {
  const keep = (): void => {
    for (const c of race.cars) c.tyres = { ...c.tyres, wear: 1, temperature: 85 };
  };
  keep();
  return finish(race, keep);
}

const withTempo = (race: Race, tempo: Tempo): Race => {
  race.submit({ type: 'tempo', step: 0, driverId: 'prz', tempo });
  return race;
};

/** Wyścig taki, jaki dostaje gracz: ciasny start, walka i rywale z planem tempa. */
export const fullRace = (laps: number, tempo: Tempo = 'normal'): Race => withTempo(new Race(raceConfig(laps)), tempo);

/** Luźny start i rywale w równym tempie: do porównań samego tempa. */
export const spreadRace = (laps: number, tempo: Tempo = 'normal'): Race =>
  withTempo(new Race(steadyConfig(laps)), tempo);

/** Ustawienie i jazda gęsiego dokładnie z wersji 0.1.1. */
export const OLD_GRID: readonly GridEntry[] = (
  [
    ['fer', 0, 1.003],
    ['lem', 6, 1],
    ['prz', 14, 1],
    ['var', 21, 0.996],
  ] as const
).map(([driverId, slot, pace]) => ({ driverId, slot, pace, tempo: 'normal' }));
export const queueRace = (laps: number, tempo: Tempo = 'normal'): Race =>
  withTempo(new Race({ trackId: 'monza', laps, grid: OLD_GRID, style: 'queue' }), tempo);

/** Najmniejszy odstęp między nadwoziami w całej stawce; ujemny oznacza nałożenie. */
export function bodies(race: Race): number {
  let min = Infinity;
  race.cars.forEach((a, i) =>
    race.cars.slice(i + 1).forEach((b) => (min = Math.min(min, bodyGap(a, b, race.track.length)))),
  );
  return min;
}

/** Odległości między środkami sąsiednich aut na torze, po okręgu. */
export function spacings(race: Race): number[] {
  const L = race.track.length;
  const at = race.cars.map((c: CarState) => ((c.distance % L) + L) % L).sort((a, b) => a - b);
  return at.map((s, i) => (i + 1 < at.length ? at[i + 1]! - s : at[0]! + L - s));
}

/** Mały generator liczb do losowych scenariuszy, zawsze ten sam dla danego ziarna. */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Zatrzymuje rozbite auto tak, jakby właśnie skończyło poślizg: na linii jazdy ('line') albo tuż za krawędzią toru
 * po stronie dalszej od linii ('edge').
 */
export function wreck(race: Race, id: string, where: 'line' | 'edge'): CarState {
  const car = race.car(id);
  const { track, time } = race;
  const line = sample(track, track.lineLat, car.distance);
  const lateral = where === 'line' ? line : (line > 0 ? -1 : 1) * (track.halfWidth + 0.5);
  const trouble = {
    ...{ kind: 'spin', cause: 'burst', since: time, side: lateral > 0 ? 1 : -1, from: lateral, entry: 0, push: 0 },
    ...{ zone: 0, ahead: [], yaw: 1, turning: null },
  };
  Object.assign(car, { trouble, burst: null, box: null, speed: 0, acceleration: 0, lateralSpeed: 0, lateral });
  car.out = { at: time, corner: 'próba', hit: 9, cleared: false };
  return car;
}

/** Czy obrysy dwóch bolidów na torze na siebie zachodzą. */
export const crossing = (race: Race): string | null => {
  const free = race.cars.filter((c) => !c.pit && !c.out?.cleared);
  for (const [i, a] of free.entries())
    for (const b of free.slice(i + 1))
      if (Math.abs(a.distance - b.distance) < 6 && bodyGap(a, b, race.track.length) < -0.01)
        return `${a.driverId} i ${b.driverId} w ${race.time.toFixed(2)} s`;
  return null;
};

/** Baner, który to zdarzenie pokazuje graczowi me, słowami: tytuł i dopisek. */
export function noticeOf(race: Race, e: RaceEvent, me: string): string {
  const board = new NoticeBoard();
  board.event(e, race, me, (id) => id.toUpperCase());
  const n = board.current;
  return n ? `${n.title} | ${n.note}` : '';
}
