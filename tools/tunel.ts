/**
 * Tunel za rywalem, brudne powietrze, DRS i Boost: ile naprawdę dają osobno i razem.
 * Uruchomienie: npm run tunel
 */
import { Race } from '../src/sim/race.ts';
import { chase } from './poscig.ts';

const n = (v: number, d = 1): string => v.toFixed(d).replace('.', ',');

/** Auto jedzie za rywalem na środku tej samej drogi. Największa zmiana odciążenia między dwoma krokami pokazuje płynność. */
console.log('## Zmiana siły tunelu między krokami (największa możliwa: 0,16)\n');
{
  const race = new Race({
    trackId: 'monza',
    laps: 3,
    seed: 5,
    grid: ['fer', 'prz', 'lem', 'var'].map((driverId, slot) => ({
      driverId,
      slot,
      pace: 1,
      tempo: slot ? 'attack' : 'normal',
    })),
  });
  const inside = race as unknown as { runtime: Array<{ driver: { towNow: number } }> };
  const last = [0, 0, 0, 0];
  let most = 0;
  let big = 0;
  let steps = 0;
  while (!race.over) {
    race.advance();
    inside.runtime.forEach(({ driver }, i) => {
      const step = Math.abs(driver.towNow - last[i]!);
      last[i] = driver.towNow;
      most = Math.max(most, step);
      if (step > 0.02) big++;
      steps++;
    });
  }
  console.log(`Największy skok ${n(most, 4)}, skoki ponad 0,02: ${big} na ${steps} kroków\n`);
}

console.log('## Prędkość na prostej 0,45 s za rywalem, tempo Normalnie\n');
console.log('| Miejsce | Najwyżej na prostej za rywalem | z DRS | z Boostem | z DRS i Boostem |');
console.log('|---|---|---|---|---|');
for (const place of ['Rettifilo', 'Roggia', 'Ascari', 'Parabolica'] as const) {
  const zone = place === 'Rettifilo' || place === 'Ascari';
  const run = (drs: boolean, boost: boolean): string =>
    drs && !zone
      ? 'brak strefy'
      : `${n(chase({ place, gap: 0.45, me: 'normal', drs, boost, energy: 0.6 }).top, 0)} km/h`;
  console.log(`| ${place} | ${run(false, false)} | ${run(true, false)} | ${run(false, true)} | ${run(true, true)} |`);
}

console.log('\n## Skutek ataku: w ilu z 12 odstępów (0,2 do 0,75 s) atak się udaje\n');
const gaps = Array.from({ length: 12 }, (_, i) => 0.2 + i * 0.05);
const kinds = [
  ['sam tunel', {}],
  ['Boost', { boost: true }],
  ['DRS', { drs: true }],
  ['DRS i Boost', { drs: true, boost: true }],
  ['DRS i Boost, rywal też Boost', { drs: true, boost: true, rivalBoost: true }],
  ['DRS i Boost, rywal broni (Q)', { drs: true, boost: true, defence: 0 }],
  ['DRS i Boost, rywal broni i Boost', { drs: true, boost: true, rivalBoost: true, defence: 0 }],
] as const;
console.log('| Miejsce | Tempo ataku | ' + kinds.map(([k]) => k).join(' | ') + ' |');
console.log('|---|---|' + '---|'.repeat(kinds.length));
for (const place of ['Rettifilo', 'Ascari'] as const)
  for (const me of ['normal', 'attack'] as const) {
    const cells = kinds.map(([, more]) => {
      let won = 0;
      let touch = 0;
      for (const gap of gaps) {
        const r = chase({ place, gap, me, energy: 0.6, further: 500, ...more });
        if (r.race.car('gracz').distance > r.race.car('rywal').distance) won++;
        if (r.events.some((e) => e.kind === 'contact')) touch++;
      }
      return `${won}/12${touch ? ` (${touch} dotk.)` : ''}`;
    });
    console.log(`| ${place} | ${me === 'normal' ? 'Normalnie' : 'Atakuj'} | ${cells.join(' | ')} |`);
  }
