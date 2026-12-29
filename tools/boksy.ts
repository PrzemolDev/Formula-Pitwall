/**
 * Dużo losowych postojów naraz: czy żadne dwa auta w alei nie zajmą tego samego miejsca i czy limit prędkości trzyma.
 * Użycie: npm run boksy -- [tor] [pierwsze ziarno] [ostatnie] [auta] [okrążenia] [tempo stawki, np. 0.45]
 */
import { CAR } from '../src/sim/params.ts';
import { chance } from '../src/sim/pit/crew.ts';
import { LIGHTS_OUT_STEP, Race } from '../src/sim/race.ts';
import { around } from '../src/sim/seen.ts';
import type { GridEntry } from '../src/sim/types.ts';

export interface Crowd {
  readonly trackId: string;
  readonly seed: number;
  readonly cars: number;
  readonly laps: number;
  /** Tempo stawki: 1 to zwykły wyścig, 0.45 to jazda jak za samochodem bezpieczeństwa. */
  readonly pace?: number;
}
export interface CrowdResult {
  stops: number;
  holds: number;
  queues: number;
  refused: number;
  overlaps: string[];
  /** Kontakty w ciągu 6 s od wyjazdu z alei. */
  exitContacts: number;
  /** Największa prędkość na ograniczniku (km/h). */
  fastest: number;
  /** Auta, którym liczba przejazdów linii nie zgadza się z liczbą okrążeń. */
  wrongLaps: number;
}

/** Każde auto zjeżdża raz, na losowym okrążeniu; dwa kolejne pola startowe to jeden zespół i jedno stanowisko. */
export function crowd({ trackId, seed, cars, laps, pace = 1 }: Crowd): CrowdResult {
  const r = (k: string): number => chance(`${seed}:${k}`);
  const grid = Array.from({ length: cars }, (_, i): GridEntry => ({
    driverId: `c${String(i).padStart(2, '0')}`,
    slot: i,
    pace: pace * (0.99 + r(`p${i}`) * 0.02),
    tempo: (['save', 'normal', 'attack'] as const)[Math.floor(r(`t${i}`) * 3)]!,
    box: Math.floor(i / 2),
  }));
  const race = new Race({ trackId, laps, grid, seed });
  const lane = race.pits!.lane;
  grid.forEach(({ driverId }, i) =>
    race.submit({
      type: 'pit',
      step: LIGHTS_OUT_STEP + 30,
      driverId,
      compound: 'H',
      lap: 1 + Math.floor(r(`l${i}`) * (laps - 1)),
    }),
  );
  const found = new Set<string>();
  let fastest = 0;
  while (!race.over) {
    race.advance();
    const inLane = race.cars.filter((c) => c.pit);
    inLane.forEach((a, i) => {
      const p = a.pit!;
      if (p.limiter) fastest = Math.max(fastest, a.speed * 3.6);
      for (const b of inLane.slice(i + 1)) {
        const q = b.pit!;
        if (Math.abs(p.u - q.u) < CAR.length && Math.abs(p.w - q.w) < CAR.width)
          found.add(`ziarno ${seed}, aleja: ${a.driverId} i ${b.driverId}`);
      }
      // na dojeździe i wyjeździe auto z alei jest widoczne dla jadących po torze
      if (p.u >= lane.hiddenFrom && p.u <= lane.hiddenTo) return;
      for (const o of race.cars)
        if (
          !o.pit &&
          Math.abs(around(a.distance, o.distance, race.track.length)) < CAR.length &&
          Math.abs(o.lateral - a.lateral) < CAR.width
        )
          found.add(`ziarno ${seed}, tor: ${a.driverId} i ${o.driverId}`);
    });
  }
  const count = (kind: string): number => race.events.filter((e) => e.kind === kind).length;
  const left = new Map(race.events.filter((e) => e.kind === 'pit-exit').map((e) => [e.driverId, e.time]));
  return {
    stops: race.cars.reduce((sum, c) => sum + c.pits.length, 0),
    holds: count('pit-hold'),
    queues: count('pit-queue'),
    refused: count('pit-refused'),
    overlaps: [...found],
    exitContacts: race.events.filter(
      (e) =>
        e.kind === 'contact' &&
        [e.driverId, e.rivalId ?? ''].some((d) => {
          const after = e.time - (left.get(d) ?? Infinity);
          return after >= 0 && after < 6;
        }),
    ).length,
    fastest,
    wrongLaps: race.cars.filter((c) => c.lapTimes.length !== laps).length,
  };
}

if (process.argv[1]?.endsWith('boksy.ts')) {
  const [trackId = 'monza', from = '0', to = '10', cars = '12', laps = '4', pace = '1'] = process.argv.slice(2);
  const all: CrowdResult[] = [];
  for (let seed = +from; seed < +to; seed++) all.push(crowd({ trackId, seed, cars: +cars, laps: +laps, pace: +pace }));
  const sum = (f: (r: CrowdResult) => number): number => all.reduce((s, r) => s + f(r), 0);
  console.table({
    tor: trackId,
    wyścigi: all.length,
    postoje: sum((r) => r.stops),
    'czekanie na wolną drogę': sum((r) => r.holds),
    'kolejka do stanowiska': sum((r) => r.queues),
    'zjazd zajęty, następny za okrążenie': sum((r) => r.refused),
    'dwa auta w jednym miejscu': sum((r) => r.overlaps.length),
    'kontakt do 6 s po wyjeździe': sum((r) => r.exitContacts),
    'zła liczba okrążeń': sum((r) => r.wrongLaps),
    'najszybciej na ograniczniku (km/h)': Math.max(...all.map((r) => r.fastest)).toFixed(2),
  });
  for (const r of all) for (const text of r.overlaps) console.log(text);
}
