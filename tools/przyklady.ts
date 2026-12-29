/**
 * Ta sama decyzja, różny skutek: w każdym zestawie startowym gracz jedzie Normalnie i zjeżdża raz, na końcu piątego
 * albo szóstego okrążenia. Obok wyniku tabela pokazuje, co mówił ekran tuż przed decyzją na piątym okrążeniu.
 * Uruchomienie: npm run przyklady -- [tor] [od zestawu] [do zestawu] [pole], z polem także przebieg po okrążeniach
 */
import { tyreForecast } from '../src/sim/forecast.ts';
import type { Compound, Tempo } from '../src/sim/params.ts';
import { crowded, suggested } from '../src/sim/pit/advice.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { Race } from '../src/sim/race.ts';

const [trackId = 'monza', from = '0', to = '10', only = ''] = process.argv.slice(2);
const LAPS = 10;
const comma = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');

function race(set: number, slot: number): Race {
  let seed = set * 7919 + 17;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const length = trackId === 'monaco' ? 3299 : 5793;
  return new Race({
    ...{ trackId, laps: LAPS, seed: 1000 + set },
    grid: [0, 1, 4, 7].map((box, i) => {
      const base = { slot: i, pace: 1, tempo: 'normal' as Tempo, tyres: 'M' as Compound, box };
      const tempos = Array.from({ length: LAPS }, (_, k) => ({
        from: (k + random()) * length,
        tempo: (['save', 'normal', 'normal', 'attack'] as const)[Math.floor(random() * 4)]!,
      }));
      const [late, defends] = [random() < 0.5, random() < 0.4];
      if (i === slot) return { ...base, driverId: 'ja' };
      const stops = [{ lap: late ? 6 : 5, compound: late ? ('S' as const) : ('H' as const) }];
      return { ...base, driverId: `r${i}`, rival: { tempos, defends, stops } };
    }),
  });
}

function drive(set: number, slot: number, lap: number): { place: number; time: number; screen: string } {
  const r = race(set, slot);
  const car = r.car('ja');
  let screen = '';
  let [seen, blocked, laps] = [0, 0, 0];
  while (!r.over) {
    const f = r.step % 30 === 0 && car.lap <= lap ? pitForecast(r, 'ja') : null;
    if (f?.toDecide != null && f.toDecide < 10 && !car.box && !car.pit) {
      if (car.lap === 5 && !screen) {
        const order = r.order();
        const front = order[order.indexOf(car) - 1];
        const gap = front ? (front.distance - car.distance) / car.speed : null;
        screen = [
          `P${order.indexOf(car) + 1}`,
          gap === null ? 'nikogo z przodu' : `auto z przodu ${comma(gap)} s`,
          `po zjeździe P${f.best}${f.worst > f.best ? `-P${f.worst}` : ''}`,
          f.near ? `obok ${f.near.driverId} ${comma(f.near.gap)} s${f.group ? ' i grupa' : ''}` : 'pusty tor',
          crowded(f) ? 'KOREK' : '',
          `opony na ${comma(tyreForecast(r.track, car).normal)} okr.`,
        ]
          .filter(Boolean)
          .join(', ');
      }
      if (car.lap === lap)
        r.submit({
          type: 'pit',
          step: r.step,
          driverId: 'ja',
          compound: suggested(r.track, LAPS - lap, 'normal'),
          lap,
        });
    }
    r.advance();
    if (!only) continue;
    if (!car.pit && r.time - car.heldAt < 1 / 60) blocked += 1 / 60;
    for (; seen < r.events.length; seen++) {
      const e = r.events[seen]!;
      const mine = e.driverId === 'ja' || e.rivalId === 'ja';
      if (e.kind === 'pit-exit' || (mine && ['pass', 'pit-entry', 'contact', 'sc', 'vsc'].includes(e.kind)))
        console.log(`   ${comma(e.time)} s, okr. ${e.lap}: ${e.driverId} ${e.kind} ${e.rivalId ?? ''}`);
    }
    if (car.lapTimes.length > laps) {
      laps = car.lapTimes.length;
      const order = r.order().map((c) => `${c.driverId} ${comma((c.distance - car.distance) / 60)}`);
      console.log(
        `   po okr. ${laps}: ${comma(car.lapTimes[laps - 1]!, 2)} s, za rywalem ${comma(blocked)} s; ${order.join(', ')}`,
      );
      blocked = 0;
    }
  }
  return { place: r.order().indexOf(car) + 1, time: car.finishTime ?? NaN, screen };
}

console.log('| Zestaw, pole | Ekran 10 s przed decyzją na 5. okrążeniu | Zjazd teraz | Zjazd okrążenie później |');
console.log('|---|---|---|---|');
for (let set = Number(from); set < Number(to); set++)
  for (const slot of only ? [Number(only) - 1] : [1, 2, 3]) {
    const [now, later] = [drive(set, slot, 5), drive(set, slot, 6)];
    const cell = (x: typeof now): string => `P${x.place}, ${comma(x.time)} s`;
    console.log(`| ${set}, ${slot + 1} | ${now.screen} | ${cell(now)} | ${cell(later)} |`);
  }
