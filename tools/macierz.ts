/**
 * Przegląd całych wyścigów: tor, liczba okrążeń i aut. Liczy kontakty, nałożenia nadwozi, postoje, pęknięcia opon, auta,
 * które odpadły, wyścigi bez mety i czas jednego kroku symulacji. Każdy wyścig ma inne osiągi, tempa i obronę rywali.
 * Uruchomienie: npm run macierz -- [tor] [okrążenia po przecinku] [auta po przecinku] [wyścigów]
 */
import { Race } from '../src/sim/race.ts';
import { randomRace } from './losowy-wyscig.ts';
import { bodyGap } from './poscig.ts';

const [track = 'monza', laps = '3,5,10', cars = '2,4,22', races = '4'] = process.argv.slice(2);
const n = (v: number, d = 1): string => v.toFixed(d).replace('.', ',');
console.log(
  '| Tor | Okr. | Auta | Wyścigi | Kontakty | Nałożenia | Postoje | Pęknięcia | Odpadło | Bez mety | Krok śr. / p95 (µs) |',
);
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const lap of laps.split(',').map(Number))
  for (const many of cars.split(',').map(Number)) {
    const sum = { contact: 0, over: 0, stops: 0, burst: 0, out: 0, lost: 0 };
    const costs: number[] = [];
    for (let seed = 0; seed < +races; seed++) {
      const { config } = randomRace(many, 300 + seed, track);
      const race = new Race({ ...config, laps: lap, seed });
      while (!race.over && race.time < 400 * lap) {
        const t = performance.now();
        race.advance();
        costs.push(performance.now() - t);
        if (race.step % 3) continue;
        const live = race.cars.filter((c) => !c.pit && !c.out);
        live.forEach((a, i) =>
          live.slice(i + 1).forEach((b) => {
            if (bodyGap(a, b, race.track.length) < -0.15) sum.over++;
          }),
        );
      }
      const of = (kind: string) => race.events.filter((e) => e.kind === kind).length;
      sum.contact += of('contact');
      sum.burst += of('burst');
      sum.stops += of('pit-service');
      sum.out += race.cars.filter((c) => c.out).length;
      sum.lost += race.cars.filter((c) => !c.out && c.finishTime === null).length;
    }
    costs.sort((a, b) => a - b);
    const mean = costs.reduce((a, b) => a + b, 0) / costs.length;
    console.log(
      `| ${track} | ${lap} | ${many} | ${races} | ${sum.contact} | ${sum.over} | ${sum.stops} | ${sum.burst} | ${sum.out} | ${sum.lost} | ${n(mean * 1000, 0)} / ${n(costs[Math.floor(costs.length * 0.95)]! * 1000, 0)} |`,
    );
  }
