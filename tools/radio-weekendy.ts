/**
 * Radio w całych weekendach: trening, kwalifikacje i wyścig na wspólnych ziarnach, z tymi samymi radami co w grze.
 * npx vite-node tools/radio-weekendy.ts OD DO [plik.json] [zapis]
 * Mierzy wiadomości na minutę, zajęty czas, powtórki i spóźnione ostrzeżenia o żółtej fladze, osobno w każdym trybie.
 * GRACZ=1: gracz słucha rad inżyniera, zjeżdża do boksu, używa Boosta i zmienia program treningu, więc padają też rozmowy o postojach.
 * „zapis” wypisuje też całe rozmowy w trybie pełnym. STARE=1 podaje radiu tylko zdarzenia, które dostawało do wersji 0.8.
 */
import { writeFileSync } from 'node:fs';
import { damageView } from '../src/app/damage-view.ts';
import { peopleFrom } from '../src/app/people.ts';
import { pitView } from '../src/app/pit-view.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { strategyTip } from '../src/app/tip.ts';
import { tyreView, type TyreView } from '../src/app/tyres.ts';
import { weatherView, type WeatherView } from '../src/app/weather-view.ts';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };
import { Radio, type RadioMode } from '../src/audio/radio.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, PLAYER_ID, type RaceSetup } from '../src/sim/setup.ts';
import { Player } from './gracz.ts';
import { configOf, readResult, sessionsOf, withSession, type Weekend } from '../src/weekend/weekend.ts';

const [from = '1', to = '1', file = '', show = ''] = process.argv.slice(2);
const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos'];
const MODES: readonly RadioMode[] = ['important', 'standard', 'full'];
const NEWS = /^(hazard|cleared|vsc|vsc-ending|vsc-end|sc|sc-led|sc-stays|sc-in|sc-end)$/;
const OLD = process.env.STARE === '1';
const PLAYS = process.env.GRACZ === '1';
const ID = Object.fromEntries(Object.entries(LINES).map(([id, l]) => [l.text, id]));

let dice = 7;
Math.random = () => (dice = (dice * 1103515245 + 12345) % 2147483648) / 2147483648;

interface Tally {
  minutes: number;
  said: number;
  talked: number;
  /** To samo zdanie drugi raz w ciągu dwóch minut i dwa razy z rzędu. */
  again: number;
  twice: number;
  flags: number;
  /** Żółta flaga na odcinku gracza bez ostrzeżenia w ciągu 3 s. */
  late: number;
  missed: number;
  lines: Record<string, number>;
}
const empty = (): Tally => ({
  ...{ minutes: 0, said: 0, talked: 0, again: 0, twice: 0, flags: 0, late: 0, missed: 0, lines: {} },
});
const total: Record<string, Tally> = {};
const fresh = (mode: RadioMode): Radio => {
  const radio = new Radio({ say: () => undefined, hush: () => undefined });
  radio.mode = mode;
  return radio;
};
let radios = Object.fromEntries(MODES.map((mode) => [mode, fresh(mode)])) as Record<RadioMode, Radio>;

function drive(race: Race, kind: string, people: ReturnType<typeof peopleFrom>, title: string): void {
  const me = PLAYER_ID;
  const talks = MODES.map((mode) => {
    // jak w grze: jedno radio na cały weekend, a każda sesja zaczyna rozmowę od nowa
    const radio = radios[mode];
    radio.reset();
    const tally = (total[`${kind} ${mode}`] ??= empty());
    return { radio, tally, note: 0, last: '', heard: new Map<string, number>(), flag: -1, urgent: 0 };
  });
  let [read, yellow, after] = [0, false, 0];
  let tyres: TyreView | null = null;
  let sky: WeatherView | null = null;
  let tip: ReturnType<typeof strategyTip> = null;
  let hurt: ReturnType<typeof damageView> = null;
  if (show) console.log(`\n=== ${title}`);
  const player = PLAYS && !race.session ? new Player(race, me, 'normal') : null;
  if (PLAYS && kind === 'practice') {
    const program = (['quali', 'race', 'engineer'] as const)[race.config.seed! % 3]!;
    race.submit({ type: 'run', step: race.step, driverId: me, run: 'program', program });
  }
  // po końcu sesji wyścig już nie liczy kroków, a radio kończy rozmowę, więc czas próby liczymy osobno
  for (let tick = 0; after < 12; tick++) {
    player?.look();
    if (player && tick % 300 === 0 && race.car(me).energy > 0.5 && race.intentOf(me)?.mode === 'attack')
      race.submit({ type: 'boost', step: race.step, driverId: me });
    race.advance();
    if (tick % 30 === 0) {
      tyres = tyreView(race, me, tyres);
      const pit = pitView(race, me, null, tyres);
      tip = strategyTip(race, me, tyres, pit);
      hurt = damageView(race, me, pit, null);
      if (race.water) sky = weatherView(race, race.car(me), sky);
    }
    if (tick % 2) continue;
    const f = radioFacts(race, me, people, tip, hurt, sky);
    if (f.over) after += 1 / 30;
    const news = race.events.slice(read);
    read = race.events.length;
    for (const talk of talks) {
      const { radio, tally } = talk;
      for (const e of news) if (!OLD || e.driverId === me || e.rivalId === me || NEWS.test(e.kind)) radio.event(e, f);
      radio.update(f, 1 / 30);
      tally.minutes += 1 / 1800;
      if (radio.talking) tally.talked += 1 / 1800;
      if (f.yellow && !yellow && !f.neutral && !f.trouble && !f.inPit && !f.finished) {
        talk.flag = f.time;
        tally.flags++;
      }
      for (const n of radio.log.filter((l) => l.id > talk.note).reverse()) {
        talk.note = n.id;
        if (n.state === 'missed') {
          tally.missed++;
          continue;
        }
        const id = ID[n.text] ?? n.text;
        tally.said++;
        tally.lines[id] = (tally.lines[id] ?? 0) + 1;
        if (id === talk.last) tally.twice++;
        if (n.who === 'engineer' && f.time - (talk.heard.get(id) ?? -999) < 120) tally.again++;
        talk.heard.set(id, f.time);
        talk.last = id;
        if (/^(zolta|vsc|sc|bolid|obrot)/.test(id)) talk.flag = -1;
        if (show && radio.mode === (show === 'zapis' ? 'full' : show))
          console.log(
            `${f.time.toFixed(1).padStart(7)} P${f.order.indexOf(me) + 1} ${n.who === 'driver' ? '  K:' : 'I:'} ${n.text}`,
          );
      }
      if (talk.flag >= 0 && (!f.yellow || f.time - talk.flag > 3)) {
        if (f.time - talk.flag > 1) tally.late++;
        talk.flag = -1;
      }
    }
    yellow = f.yellow;
  }
}

for (let n = Number(from); n <= Number(to); n++) {
  const track = TRACKS[n % TRACKS.length]!;
  const weather = (['dry', 'dry', 'dynamic', 'dry', 'rain', 'dynamic'] as const)[n % 6]!;
  const setup: RaceSetup = {
    ...DEFAULT_SETUP,
    ...{ track, weather, cars: 10, laps: 8 + (n % 3) * 2, practice: true, format: n % 5 === 4 ? 'short' : 'full' },
  };
  let weekend: Weekend = {
    version: 1,
    id: `radio-${n}`,
    humans: {},
    setup,
    seed: n * 7919,
    skySeed: n * 104729,
    results: [],
  };
  radios = Object.fromEntries(MODES.map((mode) => [mode, fresh(mode)])) as Record<RadioMode, Radio>;
  for (const plan of sessionsOf(setup)) {
    const race = new Race(configOf(weekend, plan, new Set()));
    const people = peopleFrom({ [PLAYER_ID]: 'Gracz' });
    const kind = plan.kind === 'lap' ? 'quali' : plan.kind;
    drive(race, kind, people, `weekend ${n}, ${track}, ${weather}, ${plan.name}`);
    weekend = withSession(weekend, readResult(race, plan));
  }
}
if (file) writeFileSync(file, JSON.stringify(total));
for (const [key, t] of Object.entries(total))
  console.log(
    `${key}: ${t.minutes.toFixed(0)} min, ${(t.said / t.minutes).toFixed(2)}/min, mowa ${((100 * t.talked) / t.minutes).toFixed(1)}%, powtórki ${t.again}, z rzędu ${t.twice}, flagi ${t.flags}, spóźnione ${t.late}, przepadło ${t.missed}, różnych ${Object.keys(t.lines).length}`,
  );
