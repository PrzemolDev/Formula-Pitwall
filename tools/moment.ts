/**
 * Czy liczy się chwila polecenia: te same dwa auta i ten sam odstęp, zmienia się tylko miejsce, w którym gracz
 * włącza „Atakuj”, albo miejsce, w którym rywal prosi o obronę.
 * Uruchomienie: npm run moment
 */
import { brakingZones } from '../src/sim/corners.ts';
import { Race } from '../src/sim/race.ts';
import { inMotion, PLACES, type Place } from './poscig.ts';

type Snapshot = Parameters<typeof inMotion>[1] extends ReadonlyMap<string, infer S> ? S : never;
const solo: Snapshot[] = [];
{
  const race = new Race({ trackId: 'monza', laps: 3, grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' }] });
  const car = race.car('solo');
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    solo.push({ ...car });
  }
}

/** Kto jest z przodu 700 m za zakrętem; `order` to metry przed hamowaniem, w których pada polecenie. */
function run(place: Place, behind: number, who: 'gracz' | 'rywal', order: number | null): string {
  const grid = ['rywal', 'gracz'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
  const race = new Race({ trackId: 'monza', laps: 9, drs: 'off', grid });
  const L = race.track.length;
  const { start, end } = PLACES[place];
  const brake = brakingZones(race.track).find((z) => z.brake > Math.max(start, 0) && z.brake < end)!.brake;
  const at = solo.findIndex((s) => s.distance >= L + start);
  const bare = ({ distance, lateral, lateralSpeed, speed, acceleration }: Snapshot): Snapshot =>
    ({ distance, lateral, lateralSpeed, speed, acceleration }) as Snapshot;
  inMotion(
    race,
    new Map([
      ['rywal', bare(solo[at]!)],
      ['gracz', bare(solo[at - behind]!)],
    ]),
  );
  const [me, rival] = [race.car('gracz'), race.car('rywal')];
  if (who === 'rywal') race.submit({ type: 'tempo', tempo: 'attack', step: race.step, driverId: 'gracz' });
  let given = order === null;
  while (Math.min(me.distance, rival.distance) < L + end + 700) {
    if (!given && race.car(who).distance >= L + brake - order!) {
      given = true;
      const { step } = race;
      if (who === 'gracz') race.submit({ type: 'tempo', tempo: 'attack', step, driverId: who });
      else race.submit({ type: 'defend', step, driverId: who });
    }
    race.advance();
  }
  const lead = me.distance - rival.distance;
  return `${lead > 0 ? 'wyprzedza' : 'za rywalem'}, ${lead > 0 ? '+' : ''}${lead.toFixed(0)} m`;
}

const table = (title: string, who: 'gracz' | 'rywal', orders: Array<number | null>): void => {
  console.log(`${title}\n`);
  console.log(`| Zakręt | Odstęp | ${orders.map((o) => (o === null ? 'wcale' : `${o} m`)).join(' | ')} |`);
  console.log(`|---|---|${orders.map(() => '---|').join('')}`);
  for (const [place, behind] of [
    ['Rettifilo', 18],
    ['Rettifilo', 24],
    ['Roggia', 18],
    ['Ascari', 18],
  ] as const)
    console.log(
      `| ${place} | ${(behind / 60).toFixed(2).replace('.', ',')} s | ${orders.map((o) => run(place, behind, who, o)).join(' | ')} |`,
    );
  console.log('');
};
table('Gracz przechodzi z „Normalnie” na „Atakuj” tyle metrów przed hamowaniem:', 'gracz', [
  600,
  300,
  150,
  50,
  0,
  null,
]);
table('Gracz stale „Atakuj”, rywal „Normalnie” naciska Q tyle metrów przed hamowaniem:', 'rywal', [
  400,
  250,
  120,
  40,
  0,
  null,
]);
