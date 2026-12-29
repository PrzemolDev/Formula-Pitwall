/** Pomiary samego tempa: luźny start, rywale w równym tempie. Uruchomienie: npm run pomiary */
import { bodyGap } from './poscig.ts';
import { crossingTime, LineClock } from '../src/sim/crossing.ts';
import { DT, TEMPOS, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { steadyConfig } from '../src/sim/setup.ts';

const n = (v: number, d = 2): string => v.toFixed(d).replace('.', ',');
const NAME = { save: 'Oszczędzaj', normal: 'Normalnie', attack: 'Atakuj' } as const;
const LAP = 5793;

const race = (tempo: Tempo, alone: boolean, laps = 3): Race => {
  const config = steadyConfig(laps);
  return new Race(
    alone ? { ...config, grid: config.grid.filter((g) => g.driverId === 'prz').map((g) => ({ ...g, tempo })) } : config,
  );
};
const until = (r: Race, distance: number): void => {
  while (r.car('prz').distance < distance) r.advance();
};
const timeAt = (r: Race, distance: number): number => {
  const c = r.car('prz');
  let before = c.distance;
  while (c.distance < distance) {
    before = c.distance;
    r.advance();
  }
  return crossingTime(before, c.distance, distance, r.time - DT, DT)!;
};

console.log('1. Pierwsza szykana, wolny tor, drugie okrążenie (km/h)');
for (const t of TEMPOS) {
  const r = race(t, true);
  const v = [450, 625, 800].map((m) => {
    until(r, LAP + m);
    return n(r.car('prz').speed * 3.6, 0);
  });
  // początek hamowania: pierwszy punkt z opóźnieniem ponad 1 g
  const b = race(t, true);
  until(b, LAP + 200);
  while (b.car('prz').acceleration > -10) b.advance();
  console.log(
    `   ${NAME[t]}: 450 m ${v[0]}, 625 m ${v[1]}, 800 m ${v[2]}; hamowanie od ${n(b.car('prz').distance - LAP, 0)} m`,
  );
}

console.log('2. Wolny tor, ten sam start (s)');
for (const t of TEMPOS) {
  const r = race(t, true);
  const first = timeAt(r, 1000);
  const lap = timeAt(r, LAP);
  until(r, 3 * LAP + 1);
  console.log(
    `   ${NAME[t]}: do 1000 m ${n(first)}, do końca 1. okrążenia ${n(lap)}, drugie okrążenie ${n(r.car('prz').lapTimes[1]!, 3)}`,
  );
}

for (const at of [0, 60]) {
  const place = at ? 'na 2. okrążeniu, 60 m za linią' : 'na starcie';
  console.log(`3. Strata do #24 po poleceniu ${place}: dokładnie na linii (w nawiasie odczyt tabeli i jego punkt)`);
  for (const t of TEMPOS) {
    const r = race('normal', false);
    const base = at ? LAP : 0;
    if (at) until(r, base + at);
    r.submit({ type: 'tempo', step: r.step, driverId: 'prz', tempo: t });
    const clocks = [300, 500, 640, 1000, 1840].map((m) => new LineClock(base + m, r.cars.length));
    const out = clocks.map((clock) => {
      while (clock.gap(1, 2) === null) {
        const before = r.cars.map((c) => c.distance);
        r.advance();
        for (const k of clocks) r.cars.forEach((c, i) => k.record(i, before[i]!, c.distance, r.time - DT, DT));
      }
      const g = r.timing.gap(r.cars, 1, 2);
      const table = `${g.kind === 'time' ? n(g.seconds) : '–'} z ${n(r.timing.lastPoint(2) - base, 0)} m`;
      return `${clock.line - base} m: ${n(clock.gap(1, 2)!, 3)} (${table})${r.car('prz').held ? ' blisko' : ''}`;
    });
    console.log(`   ${NAME[t]}: ${out.join(', ')}`);
  }
}

console.log('4. Pełny wyścig');
for (const laps of [3, 10, 15])
  for (const t of TEMPOS) {
    const r = race('normal', false, laps);
    r.submit({ type: 'tempo', step: 0, driverId: 'prz', tempo: t });
    let closest = Infinity;
    while (r.phase !== 'finished') {
      r.advance();
      r.cars.forEach((a, i) =>
        r.cars.slice(i + 1).forEach((b) => (closest = Math.min(closest, bodyGap(a, b, r.track.length)))),
      );
    }
    const total = r.car('prz').finishTime!;
    console.log(
      `   ${laps} okr., ${NAME[t]}: meta ${Math.floor(total / 60)}:${n(total % 60, 1).padStart(4, '0')}, najmniejszy odstęp nadwozi ${n(closest, 2)} m`,
    );
  }
