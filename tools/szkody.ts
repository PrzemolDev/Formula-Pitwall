/**
 * Ile szkód powstaje w zwykłych wyścigach: kontakty, uszkodzenia według części i stopnia, naprawy i auta, które odpadły.
 * Ten sam wyścig liczy się też bez uszkodzeń, żeby było widać, czy lekkie kontakty nie eliminują połowy stawki.
 * Uruchomienie: npm run szkody -- [tor] [aut] [okrążeń] [od] [do]
 */
import { Race } from '../src/sim/race.ts';
import { randomRace } from './losowy-wyscig.ts';

const [track = 'monza', cars = '4', laps = '5', from = '0', to = '9'] = process.argv.slice(2);
const sums = { on: count(), off: count() };
function count() {
  return {
    races: 0,
    cars: 0,
    contacts: 0,
    hard: 0,
    walls: 0,
    hurt: 0,
    serious: 0,
    repaired: 0,
    out: 0,
    wrecked: 0,
    time: 0,
  };
}
for (let seed = +from; seed <= +to; seed++)
  for (const mode of ['on', 'off'] as const) {
    const { config } = randomRace(+cars, seed, track);
    const race = new Race({ ...config, laps: +laps, seed, damage: mode === 'on' });
    while (!race.over) race.advance();
    const s = sums[mode];
    const of = (kind: string) => race.events.filter((e) => e.kind === kind);
    s.races++;
    s.cars += race.cars.length;
    s.contacts += of('contact').length;
    s.hard += of('contact').filter((e) => e.lead > 1).length;
    s.walls += of('wall').length;
    s.hurt += new Set(of('damage').map((e) => e.driverId)).size;
    s.serious += new Set(
      of('damage')
        .filter((e) => e.reason.endsWith('serious'))
        .map((e) => e.driverId),
    ).size;
    s.repaired += of('repaired').length;
    s.out += race.cars.filter((c) => c.out).length;
    s.wrecked += of('retired').filter((e) => e.reason === 'uszkodzone zawieszenie').length;
    const done = race.cars.filter((c) => c.finishTime !== null).map((c) => c.finishTime!);
    s.time += done.reduce((a, b) => a + b, 0) / Math.max(1, done.length);
  }
for (const [name, s] of Object.entries(sums))
  console.log(
    `${track}, ${cars} aut, ${laps} okr., ${s.races} wyścigów, uszkodzenia ${name === 'on' ? 'włączone' : 'wyłączone'}: ` +
      `kontakty ${s.contacts} (mocne ${s.hard}), bariery ${s.walls}, auta ze szkodą ${s.hurt} z ${s.cars}, ` +
      `z poważną ${s.serious}, nowe skrzydła ${s.repaired}, odpadło ${s.out} (w tym przez szkody ${s.wrecked}), ` +
      `średni czas ${(s.time / s.races).toFixed(1)} s`,
  );
