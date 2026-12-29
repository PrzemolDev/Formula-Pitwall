/**
 * Dziennik decyzji z zapisu wyścigu: dlaczego kierowca wybrał ten tor i co zrobił rywal. Zapis to plik z folderu zapisy
 * serwera albo tekst skopiowany z diagnostyki (F2). Wyścig jest liczony od nowa, więc dziennik nie musi być w zapisie.
 *
 * npm run dziennik -- <plik> [kierowca] [od sekundy] [do sekundy] [--json]
 */
import { readFileSync } from 'node:fs';
import { NOTEBOOK, type Decision } from '../src/sim/battle/skills.ts';
import { replay, type Recording } from '../src/sim/replay.ts';
import type { RaceEvent } from '../src/sim/types.ts';

const args = process.argv.slice(2).filter((a) => a !== '--json');
const [file, who = '', from = '0', to = 'Infinity'] = args;
if (!file) throw new Error('Podaj plik z zapisem wyścigu.');
const data = JSON.parse(readFileSync(file, 'utf8')) as Recording & { zapis?: Recording };

const decisions: Decision[] = [];
NOTEBOOK.write = (d) => decisions.push(d);
const race = replay(data.zapis ?? data);
NOTEBOOK.write = null;

const FIGHT = new Set<RaceEvent['kind']>([
  ...(['attack', 'pass', 'yield', 'defend', 'plan', 'probe', 'dive', 'cutback', 'switch', 'feint', 'chance'] as const),
  ...(['beside', 'contact', 'lockup', 'wide', 'spin', 'refused', 'spray'] as const),
]);
const inside = (time: number): boolean => time >= Number(from) && time <= Number(to);
const mine = decisions.filter((d) => (!who || d.driverId === who) && inside(d.time));
const events = race.events.filter(
  (e) => FIGHT.has(e.kind) && inside(e.time) && (!who || e.driverId === who || e.rivalId === who),
);

if (process.argv.includes('--json')) console.log(JSON.stringify({ decyzje: mine, zdarzenia: events }, null, 1));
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
  for (const { time, text } of [...said, ...done].sort((a, b) => a.time - b.time))
    console.log(`${clock(time)}  ${text}`);
}
