/**
 * Które warianty toru jazdy kierowcy naprawdę wybierają: losowe wyścigi, liczone raz na dojazd do zakrętu, osobno strona
 * wewnętrzna i zewnętrzna. Druga tabela to powody, dla których odpadł drugi wariant.
 * Uruchomienie: npm run wybory -- [aut] [wyścigów] [okrążeń]
 */
import { zoneAhead } from '../src/sim/corners.ts';
import { Race } from '../src/sim/race.ts';
import { randomRace } from './losowy-wyscig.ts';

const [cars = '4', races = '20', laps = '3'] = process.argv.slice(2);
const NAMES = [
  'linia wyścigowa',
  'bok',
  'sama krawędź',
  'nurkowanie',
  'kontra w drugi łuk',
  'środek',
  '',
  'późny szczyt',
  'długi łuk',
  'wczesne odsunięcie',
  'proste wyjście',
];
const lanes = new Map<string, Record<string, number>>();
const reasons = new Map<string, Record<string, number>>();
const add = (map: Map<string, Record<string, number>>, key: string, track: string): void => {
  const row = map.get(key) ?? {};
  row[track] = (row[track] ?? 0) + 1;
  map.set(key, row);
};
for (const track of ['monza', 'monaco', 'spielberg'])
  for (let seed = 0; seed < +races; seed++) {
    const race = new Race({ ...randomRace(+cars, 100 + seed, track).config, laps: +laps, seed });
    const seen = new Set<string>();
    const last = new Map<string, unknown>();
    while (!race.over) {
      race.advance();
      if (race.time < 8) continue;
      for (const car of race.cars) {
        if (car.pit || car.out || car.finishTime !== null) continue;
        const { zone } = zoneAhead(race.track, car.distance);
        const id = Math.abs(car.lane);
        if (id !== 6) {
          const side = id === 0 ? '' : Math.sign(car.lane) === zone.inside ? ', od wewnętrznej' : ', od zewnętrznej';
          const key = `${NAMES[id]}${side}`;
          const once = `${car.driverId}|${car.lap}|${zone.name}|${key}`;
          if (!seen.has(once)) add(lanes, key, track);
          seen.add(once);
        }
        const choice = race.choiceOf(car.driverId);
        if (choice && last.get(car.driverId) !== choice) {
          last.set(car.driverId, choice);
          add(reasons, choice.why.replace(/-?\d+(\.\d+)?/g, '…'), track);
        }
      }
    }
  }
for (const [title, map] of [
  ['Wariant', lanes],
  ['Dlaczego nie drugi wariant', reasons],
] as const) {
  console.log(`\n| ${title} | Monza | Monako |\n|---|---|---|`);
  const total = (r: Record<string, number>): number => (r.monza ?? 0) + (r.monaco ?? 0);
  for (const [key, row] of [...map].sort((a, b) => total(b[1]) - total(a[1])))
    console.log(`| ${key} | ${row.monza ?? 0} | ${row.monaco ?? 0} |`);
}
