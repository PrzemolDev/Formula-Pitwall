/**
 * Ile daje jazda za bolidem. Część pierwsza to sama fizyka: auto z tyłu rusza na najdłuższą prostą z prędkością rywala,
 * z podanym odstępem (od środka do środka auta) i przesunięciem w bok, a tor ma wolny aż do hamowania. Ten sam przejazd
 * bez cienia jest punktem odniesienia, więc różnica to czysty zysk w km/h i w sekundach.
 * Część druga to prawdziwa walka na prostej startowej Monzy: kierowca sam wybiera, co zrobi z tym zyskiem.
 * Uruchomienie: npm run cien -- [fizyka|walka] [tor]      ZAPIS=plik zapisuje surowe wyniki jako linie JSON
 */
import { appendFileSync } from 'node:fs';
import { zoneAhead } from '../src/sim/corners.ts';
import { support } from '../src/sim/energy.ts';
import { lessDrag, limits, slipstream } from '../src/sim/motion.ts';
import { BATTLE, DT, ENERGY, TEMPO } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { TRACKS } from '../src/sim/track.ts';
import { chase } from './poscig.ts';

const [part = 'fizyka', only = ''] = process.argv.slice(2);
const GAPS = [5, 8, 15, 30, 45, 60, 80];
const SIDES = [0, 1, 2.4, 3];
const HELP = [
  { name: 'bez pomocy', tow: false, drs: false, boost: false },
  { name: 'cień', tow: true, drs: false, boost: false },
  { name: 'DRS', tow: false, drs: true, boost: false },
  { name: 'Boost', tow: false, drs: false, boost: true },
  { name: 'cień + DRS', tow: true, drs: true, boost: false },
  { name: 'cień + Boost', tow: true, drs: false, boost: true },
  { name: 'wszystko', tow: true, drs: true, boost: true },
] as const;
const n = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const save = (line: object): void => {
  if (process.env.ZAPIS) appendFileSync(process.env.ZAPIS, `${JSON.stringify(line)}\n`);
};

interface Point {
  readonly distance: number;
  readonly speed: number;
}
/** Najdłuższa prosta toru, przejechana przez samotne auto: krok po kroku od wyjścia z zakrętu do hamowania. */
function straight(trackId: string): Point[] {
  const race = new Race({ trackId, laps: 4, grid: [{ driverId: 'sam', slot: 0, pace: 1, tempo: 'normal' }] });
  const car = race.car('sam');
  const runs: Point[][] = [[]];
  while (car.lap < 3 || car.distance % race.track.length < 200) {
    race.advance();
    if (car.lap < 2) continue;
    const free = zoneAhead(race.track, car.distance).toBrake > 0 && car.acceleration > -1;
    if (free) runs.at(-1)!.push({ distance: car.distance, speed: car.speed });
    else if (runs.at(-1)!.length) runs.push([]);
  }
  return runs.sort((a, b) => b.length - a.length)[0]!;
}

function follow(lead: readonly Point[], gap: number, side: number, help: (typeof HELP)[number]) {
  const end = lead.at(-1)!.distance;
  let distance = lead[0]!.distance - gap;
  let { speed } = lead[0]!;
  let store = 0.6;
  let time = 0;
  let caught: number | null = null;
  let tow = 0;
  // impuls Boosta trwa tyle, ile energii w nim jest
  let left = help.boost ? ENERGY.impulse * ENERGY.capacity : 0;
  for (let k = 0; distance < end; k++, time += DT) {
    // rywal, który dojechał do hamowania, zaraz skręci i zniknie z prostej: dalej liczy się jak jadący równo
    const last = lead[Math.min(k, lead.length - 1)]!;
    const front = last.distance + Math.max(0, k - lead.length + 1) * last.speed * DT;
    if (caught === null && front - distance < 5.4) caught = time;
    const want = help.tow ? BATTLE.tow * slipstream(front - distance, side) : 0;
    const most = (BATTLE.tow * DT) / BATTLE.towFade;
    tow += Math.min(most, Math.max(-most, want - tow));
    // Boost ma sens dopiero wtedy, gdy koła przeniosą całą moc
    const boosting = left > 0 && speed > 50;
    const given = support({ store, boosting, last: false }, speed, end - distance, false);
    const drag = lessDrag(tow, help.drs ? BATTLE.drs : 0);
    const { accel } = limits(speed, 0, TEMPO.normal, drag, 1, given - ENERGY.base);
    const without = limits(speed, 0, TEMPO.normal, drag, 1, -ENERGY.base).accel;
    const spent = (accel - without) * speed * DT;
    if (boosting) left -= spent;
    store -= spent / ENERGY.capacity;
    speed += accel * DT;
    distance += speed * DT;
  }
  return { top: speed * 3.6, time, caught };
}

function physics(trackId: string): void {
  const lead = straight(trackId);
  const metres = lead.at(-1)!.distance - lead[0]!.distance;
  console.log(
    `\n${trackId}: prosta ${n(metres, 0)} m, od ${n(lead[0]!.speed * 3.6, 0)} do ${n(lead.at(-1)!.speed * 3.6, 0)} km/h`,
  );
  console.log(
    `| pomoc | w bok | ${GAPS.map((g) => `${g} m`).join(' | ')} |\n|---|---|${GAPS.map(() => '---|').join('')}`,
  );
  for (const help of HELP.slice(1))
    for (const side of help.tow ? SIDES : [0]) {
      const cells = GAPS.map((gap) => {
        const plain = follow(lead, gap, side, HELP[0]);
        const own = follow(lead, gap, side, help);
        const gain = { top: own.top - plain.top, time: plain.time - own.time };
        save({ part, trackId, help: help.name, gap, side, ...gain, caught: own.caught });
        return `${gain.top < 0 ? '' : '+'}${n(gain.top)} km/h, ${n(gain.time, 2)} s`;
      });
      console.log(`| ${help.name} | ${n(side)} m | ${cells.join(' | ')} |`);
    }
}

/** Ten sam atak z prawdziwym kierowcą. Odstęp w sekundach, bo tak ustawia się próba. */
function fight(): void {
  console.log(
    '| odstęp na początku prostej | pomoc | najwyższa prędkość | czas prostej i zakrętu | wyprzedził | najmocniejsze hamowanie na prostej | najbliżej |\n|---|---|---|---|---|---|---|',
  );
  const { tow } = BATTLE;
  for (const gap of [0.12, 0.2, 0.4, 0.6, 0.8, 1.1])
    for (const help of HELP) {
      (BATTLE as { tow: number }).tow = help.tow ? tow : 1e-9;
      const tries = (['normal', 'attack'] as const).map((me) =>
        chase({ place: 'Rettifilo', gap, me, rival: 'normal', drs: help.drs, boost: help.boost, energy: 0.6 }),
      );
      (BATTLE as { tow: number }).tow = tow;
      tries.forEach(({ top, timeMe, passed, liftOnStraight, closest }, i) => {
        const me = i ? 'Atakuj' : 'Normalnie';
        save({ part, gap, help: help.name, me, top, timeMe, passed, liftOnStraight, closest });
        console.log(
          `| ${n(gap, 2)} s, ${me} | ${help.name} | ${n(top)} km/h | ${n(timeMe, 2)} s | ${passed ? 'tak' : 'nie'} | ${n(liftOnStraight)} m/s² | ${n(closest)} m |`,
        );
      });
    }
}

if (part === 'walka') fight();
else for (const id of only ? [only] : TRACKS.map((t) => t.id)) physics(id);
