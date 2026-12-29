/**
 * Zapis rozmów radiowych z wyścigów: co kto powiedział i kiedy.
 * Losowe: npx vite-node tools/radio.ts [wyścigów] [okrążeń] [tryb] [tor]
 * Próby postoju: npx vite-node tools/radio.ts proby [okrążeń] [tryb]
 */
import { Radio, type RadioMode } from '../src/audio/radio.ts';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { Race } from '../src/sim/race.ts';
import { skipToTrial, TRIALS } from '../src/sim/pit/trials.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig } from '../src/sim/setup.ts';
import { randomRace } from './losowy-wyscig.ts';

const [races = '1', laps = '3', mode = 'standard', track = 'monza'] = process.argv.slice(2);
const total = new Map<string, number>();
const trials = races === 'proby' ? TRIALS : [];
const count = trials.length || Number(races);
for (let n = 0; n < count; n++) {
  const trial = trials[n];
  // pierwszy wyścig jest taki jak w grze, następne mają losowe osiągi, tempa i obronę
  const race = trial
    ? new Race(trial.config)
    : n
      ? randomRace(4, n, track)
      : new Race(setupConfig({ ...DEFAULT_SETUP, laps: Number(laps), track }));
  const me = n && !trial ? `d0${n % 4}` : PLAYER_ID;
  const people = {
    ...peopleFrom({ [PLAYER_ID]: 'Gracz' }),
    [me]: { name: 'Gracz', code: 'GRA', look: null!, number: 17, team: 'Kometa GP', flag: null },
  };
  const spoken: string[] = [];
  let talked = 0;
  const radio = new Radio({ say: () => undefined, hush: () => spoken.push('   (przerwane)') });
  radio.mode = mode as RadioMode;
  if (trial) {
    skipToTrial(race);
    radio.update(radioFacts(race, me, people), 0);
    race.submit({ type: 'pit', step: race.step, driverId: me, compound: 'M', lap: 2 });
    console.log(`--- ${trial.name}`);
  }
  let read = trial ? race.events.length : 0;
  let caption = radio.caption;
  let after = 0;
  while (after < 25) {
    race.advance();
    const f = radioFacts(race, me, people);
    if (f.over) after += 1 / 60;
    for (; read < race.events.length; read++) radio.event(race.events[read]!, f);
    radio.update(f, 1 / 60);
    if (radio.talking) talked += 1 / 60;
    if (radio.caption && radio.caption !== caption) {
      const { who, text } = radio.caption;
      spoken.push(
        `${f.time.toFixed(1).padStart(7)} P${f.order.indexOf(f.me) + 1} ${who === 'driver' ? '  K:' : 'I:'} ${text}`,
      );
      total.set(text, (total.get(text) ?? 0) + 1);
    }
    caption = radio.caption;
  }
  if (trial || count <= 3) console.log(spoken.join('\n'));
  console.log(`wyścig ${n + 1}: ${spoken.length} kwestii, mowa ${((100 * talked) / race.time).toFixed(0)}% czasu\n`);
}
if (count > 1 && !trials.length)
  console.log(
    [...total]
      .sort((a, b) => b[1] - a[1])
      .map(([t, k]) => `${k} ${t}`)
      .join('\n'),
  );
