/**
 * Losowe wyścigi z ciasnego startu: czy nadwozia się nie nakładają i ile jest wyprzedzeń. „Losowe” znaczy tu
 * powtarzalne: numer wyścigu wyznacza osiągi, tempa i obronę rywali.
 * Uruchomienie: npm run losowe -- [aut] [od wyścigu] [do wyścigu] [tor], domyślnie 4 0 100 monza
 */
import { nearest, randomRace } from './losowy-wyscig.ts';

const track = process.argv[5] ?? 'monza';
const [cars = 4, from = 0, to = 100] = process.argv.slice(2, 5).map(Number);
const count = { pass: 0, contact: 0, wide: 0, spin: 0, yellow: 0 };
let penalties = 0;
let unfinished = 0;
let touching = 0;
let least = Infinity;
for (let k = from; k < to; k++) {
  const race = randomRace(cars, k, track);
  const { gap, where } = nearest(race);
  for (const e of race.events) if (e.kind in count) count[e.kind as keyof typeof count]++;
  penalties += race.officials.state.penalties.length;
  if (race.cars.some((c) => c.finishTime === null)) unfinished++;
  least = Math.min(least, gap);
  if (gap < -1e-6) {
    touching++;
    console.log(`   wyścig ${k}: nadwozia zachodzą na siebie o ${(-gap).toFixed(2)} m (${where})`);
  }
}
console.log(
  `Tor: ${track}, aut: ${cars}, wyścigi ${from}-${to - 1} po 3 okrążenia: z nałożeniem ${touching} z ${to - from}, ` +
    `najmniejszy odstęp ${Math.abs(least).toFixed(4)} m, wyścigów bez kompletu na mecie ${unfinished}\n` +
    `   razem: wyprzedzeń ${count.pass}, kontaktów ${count.contact}, wyjazdów szeroko ${count.wide}, obrotów ${count.spin}, żółtych flag ${count.yellow}, kar ${penalties}`,
);
