/**
 * Dziennik decyzji z zapisu wyścigu: dlaczego kierowca wybrał ten tor i co zrobił rywal. Zapis to plik z folderu zapisy
 * serwera albo tekst skopiowany z diagnostyki (F2). Wyścig jest liczony od nowa, więc dziennik nie musi być w zapisie.
 *
 * npm run dziennik -- <plik> [kierowca] [od sekundy] [do sekundy] [--json]
 */
import { readFileSync } from 'node:fs';
import { NOTEBOOK, type Braking, type Decision } from '../src/sim/battle/skills.ts';
import { replay, type Recording } from '../src/sim/replay.ts';
import type { RaceEvent } from '../src/sim/types.ts';

const args = process.argv.slice(2).filter((a) => a !== '--json');
const [file, who = '', from = '0', to = 'Infinity'] = args;
if (!file) throw new Error('Podaj plik z zapisem wyścigu.');
const data = JSON.parse(readFileSync(file, 'utf8')) as Recording & { zapis?: Recording };

const decisions: Decision[] = [];
NOTEBOOK.write = (d) => decisions.push(d);
/** Jedno hamowanie z jednego powodu, a nie każdy krok osobno. */
type Episode = Braking & { until: number; to: number; most: number };
const brakes: Episode[] = [];
const last = new Map<string, Episode>();
NOTEBOOK.brakes = (b) => {
  const same = last.get(b.driverId);
  if (same && same.cause === b.cause && b.time - same.until < 0.15) {
    same.until = b.time;
    same.to = b.speed;
    same.most = Math.max(same.most, b.share);
    return;
  }
  const next = { ...b, until: b.time, to: b.speed, most: b.share };
  last.set(b.driverId, next);
  brakes.push(next);
};
const race = replay(data.zapis ?? data);
NOTEBOOK.write = NOTEBOOK.brakes = null;

const FIGHT = new Set<RaceEvent['kind']>([
  ...(['attack', 'pass', 'yield', 'defend', 'plan', 'probe', 'dive', 'cutback', 'switch', 'feint', 'chance'] as const),
  ...(['beside', 'contact', 'lockup', 'wide', 'spin', 'refused', 'spray'] as const),
]);
const inside = (time: number): boolean => time >= Number(from) && time <= Number(to);
const mine = decisions.filter((d) => (!who || d.driverId === who) && inside(d.time));
const events = race.events.filter(
  (e) => FIGHT.has(e.kind) && inside(e.time) && (!who || e.driverId === who || e.rivalId === who),
);

// zwykłe hamowanie przed zakrętem niczego nie wyjaśnia, więc na liście zostają pozostałe powody
const slowed = brakes.filter((b) => (!who || b.driverId === who) && inside(b.time) && b.cause !== 'zakręt');

if (process.argv.includes('--json'))
  console.log(JSON.stringify({ decyzje: mine, zdarzenia: events, hamowania: slowed }, null, 1));
else {
  const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const said = mine.map((d) => {
    const { gap, closing, braking } = d.seen;
    const saw = `${d.rivalId} ${gap.toFixed(1)} m, zbliża się ${closing.toFixed(1)} m/s${braking ? ', hamuje' : ''}`;
    const options = d.options.map(
      (o) => `${o.name}: ${o.lead.toFixed(1)} m, ${Math.round(o.chance * 100)}%${o.out ? `, odrzucone: ${o.out}` : ''}`,
    );
    return {
      time: d.time,
      text: `${d.driverId} (${d.tempo}) ${d.corner}. Widzi: ${saw}. Wybór: ${d.choice}, ${d.why}\n         ${options.join('\n         ')}`,
    };
  });
  const done = events.map((e) => ({
    time: e.time,
    text: `  ${e.driverId} ${e.kind}${e.rivalId ? ` wobec ${e.rivalId}` : ''} ${e.corner}${e.reason ? `: ${e.reason}` : ''}`,
  }));
  const slow = slowed
    .filter((b) => b.speed - b.to > 1)
    .map((b) => ({
      time: b.time,
      text: `  ${b.driverId} hamuje: ${b.cause}${b.rivalId ? ` (${b.rivalId})` : ''}, z ${Math.round(b.speed * 3.6)} na ${Math.round(b.to * 3.6)} km/h, do ${Math.round(b.most * 100)}% hamulca`,
    }));
  for (const { time, text } of [...said, ...done, ...slow].sort((a, b) => a.time - b.time))
    console.log(`${clock(time)}  ${text}`);
}
