/**
 * Okrążenie przed szkodą, po niej i po wymianie skrzydła, za każdym razem na takich samych oponach i z taką samą energią.
 * Samotne auto, trzy okrążenia lotne: całe, uszkodzone, naprawione. Każde porównujemy z tym samym okrążeniem auta bez
 * szkody, bo jedna blokada koła potrafi zmienić czas o ponad 0,1 s.
 * Uruchomienie: npm run okrazenie
 */
import { INTACT, newWing, type Damage } from '../src/sim/damage.ts';
import type { Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';

const CASES: ReadonlyArray<readonly [string, Partial<Damage>]> = [
  ['same rysy', { paint: [1, 0] }],
  ['przednie skrzydło, lekko', { wing: [0, 0.2] }],
  ['przednie skrzydło, średnio', { wing: [0, 0.5] }],
  ['przednie skrzydło, poważnie', { wing: [0.2, 0.9] }],
  ['tylne skrzydło, średnio', { rear: [0.5, 0] }],
  ['podłoga, średnio', { floor: [0, 0.5] }],
  ['zawieszenie, średnio', { arm: [0.5, 0] }],
];

function laps(trackId: string, tempo: Tempo, hurt: Partial<Damage>): number[] {
  const race = new Race({ trackId, laps: 7, grid: [{ driverId: 'a', slot: 0, pace: 1, tempo }] });
  const car = race.car('a');
  const states: Damage[] = [INTACT, INTACT, { ...INTACT, ...hurt }, newWing({ ...INTACT, ...hurt })];
  let [lap, same] = [0, { tyres: car.tyres, energy: car.energy }];
  while (car.lapTimes.length < 5) {
    race.advance();
    if (car.lap === lap) continue;
    lap = car.lap;
    // drugie okrążenie rozpędza auto, a trzecie, czwarte i piąte startują z tym samym stanem
    if (lap === 3) same = { tyres: car.tyres, energy: car.energy };
    if (lap < 3) continue;
    Object.assign(car, same, { damage: states[lap - 2] ?? INTACT });
  }
  return car.lapTimes.slice(2, 5);
}

const s = (v: number, plus = false): string => `${plus && v >= 0 ? '+' : ''}${v.toFixed(2).replace('.', ',')}`;
console.log('| Tor | Szkoda | Przed szkodą | Po szkodzie | Po wymianie skrzydła |\n|---|---|---|---|---|');
for (const track of ['monza', 'monaco', 'spielberg']) {
  const whole = laps(track, 'normal', {});
  for (const [name, hurt] of CASES) {
    const mine = laps(track, 'normal', hurt);
    const cell = (i: number): string => `${s(mine[i]!)} s (${s(mine[i]! - whole[i]!, true)})`;
    console.log(`| ${track === 'monza' ? 'Monza' : 'Monako'} | ${name} | ${cell(0)} | ${cell(1)} | ${cell(2)} |`);
  }
}
