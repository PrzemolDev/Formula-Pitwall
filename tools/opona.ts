/**
 * Pęknięta opona w losowych wyścigach: czym się kończy, ile trwa powrót do boksu i czy inni tracą przez wolne auto.
 * Uruchomienie: npm run opona -- [tor] [od] [do]
 */
import { Race } from '../src/sim/race.ts';
import { bodyGap } from './poscig.ts';
import { randomRace } from './losowy-wyscig.ts';

const [trackId = 'monza', from = '0', to = '40'] = process.argv.slice(2);
const count = {
  poslizg: 0,
  bezPoslizgu: 0,
  rozbite: 0,
  lekkoOBariere: 0,
  bezBariery: 0,
  zjazd: 0,
  kontakty: 0,
  nalozenia: 0,
  nieskonczone: 0,
};
const lost: number[] = [];
for (let k = +from; k < +to; k++) {
  const base = randomRace(4, k, trackId);
  const run = (burst: boolean): Race => {
    const race = new Race({ ...base.config, laps: 5, seed: k });
    const victim = race.cars[k % 4]!;
    const at = race.track.length * (1.05 + ((k * 0.6180339) % 1) * 1.4);
    let done = false;
    let hit = 0;
    let since = 0;
    while (race.phase !== 'finished' && race.time < 1500) {
      if (burst && !done && victim.distance > at && !victim.trouble) {
        victim.tyres = { ...victim.tyres, wear: 1e-9 };
        done = true;
        since = race.time;
      }
      race.advance();
      if (!done) continue;
      for (const o of race.cars)
        if (
          o !== victim &&
          !o.pit &&
          !victim.pit &&
          !victim.out?.cleared &&
          bodyGap(o, victim, race.track.length) < -1e-6
        )
          count.nalozenia++;
    }
    if (!burst) return race;
    for (const e of race.events) {
      if (e.driverId === victim.driverId && e.kind === 'wall') hit = Math.max(hit, e.lead);
      if (e.kind === 'contact' && e.time > since && [e.driverId, e.rivalId].includes(victim.driverId)) count.kontakty++;
      if (e.kind === 'burst' && e.driverId === victim.driverId) count[e.lead ? 'poslizg' : 'bezPoslizgu']++;
    }
    if (victim.out) count.rozbite++;
    else if (hit) count.lekkoOBariere++;
    else count.bezBariery++;
    if (victim.pits.length) count.zjazd++;
    if (race.phase !== 'finished') count.nieskonczone++;
    return race;
  };
  const broken = run(true);
  const clean = run(false);
  broken.cars.forEach((c, i) => {
    if (i !== k % 4 && c.finishTime !== null) lost.push(c.finishTime - clean.cars[i]!.finishTime!);
  });
}
const mean = (a: number[]): string => (a.reduce((x, y) => x + y, 0) / Math.max(a.length, 1)).toFixed(2);
console.log(trackId, `wyścigi ${from}-${to}`, JSON.stringify(count), 'inni tracą średnio', mean(lost), 's');
