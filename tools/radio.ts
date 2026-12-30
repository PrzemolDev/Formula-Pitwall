/**
 * Zapis rozmów radiowych z wyścigów: co kto powiedział i kiedy.
 * Losowe: npx vite-node tools/radio.ts [wyścigów] [okrążeń] [tryb] [tor]
 * Próby postoju: npx vite-node tools/radio.ts proby [okrążeń] [tryb]
 * Safety Car z całą stawką: npx vite-node tools/radio.ts kolejka [ziarno] [tryb] [tor]
 * Nagrania: npx vite-node tools/radio.ts nagrania (wymaga programu ffmpeg)
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };
import { Radio, type RadioMode } from '../src/audio/radio.ts';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { Race } from '../src/sim/race.ts';
import { skipToTrial, TRIALS } from '../src/sim/pit/trials.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig } from '../src/sim/setup.ts';
import { columnRun } from './kolejka-sc.ts';
import { randomRace } from './losowy-wyscig.ts';

/** Dekoduje każde nagranie i mierzy to, co słychać: długość, ciszę, przesterowanie i głośność mowy. */
function recordings(): void {
  const folder = new URL('../src/audio/glosy/', import.meta.url).pathname;
  const files = readdirSync(folder).filter((f) => f.endsWith('.mp3'));
  const lines = Object.entries(LINES);
  const texts = new Set(lines.map(([, l]) => l.text));
  const size = files.reduce((a, f) => a + statSync(folder + f).size, 0);
  console.log(
    `pliki ${files.length}, wpisy ${lines.length}, różne teksty ${texts.size}, ${(size / 1024).toFixed(0)} KB`,
  );
  const bad: string[] = [];
  const loud: Record<string, number[]> = { engineer: [], driver: [] };
  for (const [id, { who, seconds }] of lines) {
    const { stdout, status } = spawnSync(
      'ffmpeg',
      ['-loglevel', 'error', '-i', `${folder}${id}.mp3`, '-f', 'f32le', '-ac', '1', '-ar', '24000', '-'],
      { maxBuffer: 1 << 26 },
    );
    if (status !== 0) bad.push(`${id}: nie daje się odtworzyć`);
    const wave = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength));
    let [peak, power, silence, longest] = [0, 0, 0, 0];
    for (const x of wave) {
      const a = Math.abs(x);
      peak = Math.max(peak, a);
      power += x * x;
      silence = a > 0.01 ? 0 : silence + 1;
      longest = Math.max(longest, silence);
    }
    const level = 10 * Math.log10(power / wave.length);
    loud[who]!.push(level);
    if (Math.abs(wave.length / 24000 - seconds) > 0.08)
      bad.push(`${id}: długość ${wave.length / 24000} zamiast ${seconds}`);
    if (peak > 0.99) bad.push(`${id}: przesterowanie`);
    if (longest / 24000 > 0.6) bad.push(`${id}: ${(longest / 24000).toFixed(2)} s ciszy`);
  }
  for (const [who, levels] of Object.entries(loud))
    console.log(
      `${who === 'driver' ? 'kierowca' : 'inżynier'}: ${levels.length} kwestii, głośność od ${Math.min(...levels).toFixed(1)} do ${Math.max(...levels).toFixed(1)} dB`,
    );
  console.log(bad.length ? bad.join('\n') : 'Wszystkie nagrania w porządku.');
  process.exit(bad.length ? 1 : 0);
}
if (process.argv[2] === 'nagrania') recordings();
if (process.argv[2] === 'kolejka') column();

/** Cała rozmowa z przejazdu za Safety Carem; sprawdza też, czy nikt nie mówi dwóch zdań naraz. */
function column(): void {
  const [, , , seed = '1', mode = 'full', track = 'monza'] = process.argv;
  const me = 'cel';
  const people = peopleFrom({ ala: 'Ala', bob: 'Bob', cel: 'Cel', dan: 'Dan' });
  let busy = 0;
  let read = -1;
  let shown = '';
  let both = 0;
  const radio = new Radio({
    say(id) {
      if (busy > 0.05) both++;
      busy = id in LINES ? LINES[id].seconds : 0;
    },
    hush: () => (busy = 0),
  });
  radio.mode = mode as RadioMode;
  columnRun({ track, weather: 'dry', seed: Number(seed), warming: true }, (race) => {
    if (read < 0) read = race.events.length;
    const f = radioFacts(race, me, people);
    for (; read < race.events.length; read++) radio.event(race.events[read]!, f);
    busy = Math.max(0, busy - 1 / 60);
    radio.update(f, 1 / 60);
    const note = radio.log[0];
    if (note && `${note.id}` !== shown) {
      shown = `${note.id}`;
      if (note.state !== 'missed')
        console.log(`${f.time.toFixed(1).padStart(7)} ${note.who === 'driver' ? '  K:' : 'I:'} ${note.text}`);
    }
  });
  console.log(`dwa zdania naraz: ${both}`);
  process.exit(both ? 1 : 0);
}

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
