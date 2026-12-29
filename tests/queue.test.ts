import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Tempo } from '../src/sim/params.ts';
import { queueRace } from './helpers.ts';

/** Wyniki zapisane przez wersję 0.1.1, zanim cokolwiek zmieniono w ruchu aut. */
const GOLDEN = JSON.parse(readFileSync(new URL('./wzorzec-0.1.1.json', import.meta.url), 'utf8'));

it.each(Object.keys(GOLDEN))('jazda gęsiego (%s) jest co do bitu taka sama jak w wersji 0.1.1', (name) => {
  const [laps, tempo] = name.split('-') as [string, Tempo];
  const race = queueRace(Number(laps), tempo);
  const marks: unknown[] = [];
  while (!race.over) {
    race.advance();
    if (race.step % 6000 === 0)
      marks.push([race.step, ...race.cars.map((c) => [c.distance, c.lateral, c.speed, c.acceleration])]);
  }
  const cars = race.cars.map((c) => ({ id: c.driverId, finish: c.finishTime, place: c.finishPlace, laps: c.lapTimes }));
  expect({ steps: race.step, cars, marks }).toEqual(GOLDEN[name]);
});
