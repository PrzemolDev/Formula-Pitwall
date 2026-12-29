/**
 * Punkt odniesienia dla opon: #17 zaczyna około 1,4 s za #24 i przez 10 okrążeń stosuje jeden z czterech planów tempa.
 * Bez zużycia opon ciągły atak zawsze wygrywa. Po etapie 3 ten sam skrypt pokaże, czy to się zmieniło.
 * Uruchomienie: npm run pojedynek
 */
import { LineClock } from '../src/sim/crossing.ts';
import { DT, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';

const LAPS = 10;
const LENGTH = 5793;
/** Tempo na każdym okrążeniu, licząc od drugiego: pierwsze służy do rozpędzenia i ustalenia odstępu. */
const PLANS: Readonly<Record<string, (lap: number) => Tempo>> = {
  'stale Normalnie': () => 'normal',
  'stale Atakuj': () => 'attack',
  'atak co drugie okrążenie': (lap) => (lap % 2 === 0 ? 'attack' : 'normal'),
  'stale Oszczędzaj': () => 'save',
};
const n = (v: number): string => v.toFixed(2).replace('.', ',');

console.log('Strata #17 do #24 na linii mety po każdym okrążeniu (s); wartość ujemna oznacza prowadzenie');
for (const [name, plan] of Object.entries(PLANS)) {
  const race = new Race({
    trackId: 'monza',
    laps: LAPS,
    grid: [
      { driverId: 'lem', slot: 0, pace: 1, tempo: 'normal' },
      { driverId: 'prz', slot: 16, pace: 1, tempo: 'normal' },
    ],
  });
  const clocks = Array.from({ length: LAPS }, (_, k) => new LineClock((k + 1) * LENGTH, 2));
  let lap = 1;
  while (race.phase !== 'finished') {
    const me = race.car('prz');
    if (me.lap > lap) {
      lap = me.lap;
      race.submit({ type: 'tempo', step: race.step, driverId: 'prz', tempo: plan(lap) });
    }
    const before = race.cars.map((c) => c.distance);
    race.advance();
    race.cars.forEach((c, i) => clocks.forEach((k) => k.record(i, before[i]!, c.distance, race.time - DT, DT)));
  }
  console.log(`   ${name}: ${clocks.map((k) => n(k.gap(0, 1)!)).join(', ')}`);
}
