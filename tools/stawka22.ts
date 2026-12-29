/**
 * 22 auta bez grafiki: koszt jednego kroku symulacji. Mediana pokazuje zwykły krok, a 95. i 99. percentyl
 * to, jak często zdarzają się kroki wolne. Uruchomienie: npm run stawka22
 */
import { bodyGap } from './poscig.ts';
import { grid22 } from './stawka.ts';
import { Race } from '../src/sim/race.ts';

const laps = 3;
const build = performance.now();
const race = new Race({ trackId: 'monza', laps, grid: grid22() });
console.log(`Budowa toru i 22 aut: ${(performance.now() - build).toFixed(0)} ms`);
const costs: number[] = [];
let overlapping = 0;
let worst = Infinity;
let steps = 0;
while (race.phase !== 'finished') {
  const from = performance.now();
  race.advance();
  costs.push(performance.now() - from);
  let touching = false;
  race.cars.forEach((a, i) => {
    for (let j = i + 1; j < race.cars.length; j++) {
      const gap = bodyGap(a, race.cars[j]!, race.track.length);
      worst = Math.min(worst, gap);
      if (gap < -1e-6) touching = true;
    }
  });
  steps++;
  if (touching) overlapping++;
}
costs.sort((a, b) => a - b);
const at = (share: number): string => costs[Math.floor(costs.length * share)]!.toFixed(3).replace('.', ',');
console.log(`Okrążenia: ${laps}, kroki: ${steps}, czas zwycięzcy: ${race.order()[0]!.finishTime!.toFixed(3)} s`);
console.log(
  `Krok: mediana ${at(0.5)} ms, 95. percentyl ${at(0.95)} ms, 99. percentyl ${at(0.99)} ms, najwolniejszy ${at(0.99999)} ms`,
);
const count = (kind: string): number => race.events.filter((e) => e.kind === kind).length;
console.log(`Wyprzedzeń: ${count('pass')}, kontaktów: ${count('contact')}, otwarć DRS: ${count('drs')}`);
console.log(
  `Kroki z nałożeniem nadwozi: ${overlapping} (${((100 * overlapping) / steps).toFixed(2)}%), najmniejszy odstęp ${Math.abs(worst).toFixed(4)} m`,
);
