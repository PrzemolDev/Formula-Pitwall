/**
 * Czy zjazd po opony na deszcz się opłacił: ten sam wyścig dziesięciu aut dwa razy, z tym samym ziarnem i tą samą
 * pogodą. Raz auto gracza zjeżdża na podanym okrążeniu po przejściówki, raz zostaje na slickach. Różnica jest rozbita na
 * strefę boksów, jazdę tuż za innym autem i tempo na samych oponach.
 *
 *   node --experimental-strip-types tools/zjazd-w-deszczu.ts <tor> <okrążenia> <ziarno> <okrążenie zjazdu> [niebo]
 *   node --experimental-strip-types tools/zjazd-w-deszczu.ts monza 12 1 3 cycle  # zjazd się opłaca
 *   node --experimental-strip-types tools/zjazd-w-deszczu.ts monza 12 2 4        # lepiej przeczekać krótki deszcz
 */
import { weatherView, type WeatherView } from '../src/app/weather-view.ts';
import { DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';

const [track = 'monza', laps = '12', seed = '3', at = '9', sky = 'natural'] = process.argv.slice(2);
const total = Number(laps);

/** stop: okrążenie zjazdu po przejściówki albo null, gdy auto przeczekuje deszcz. */
function drive(stop: number | null) {
  const setup = { ...DEFAULT_SETUP, track, laps: total, cars: 10, weather: 'dynamic', sky } as RaceSetup;
  const race = new Race(setupConfig(setup, Number(seed)));
  const me = race.car('prz');
  let view: WeatherView | null = null;
  let water = 0;
  let behind = 0;
  let stopped = false;
  let trouble = 0;
  while (race.phase !== 'finished') {
    race.advance();
    water = Math.max(water, race.conditions!.water);
    if (me.held && me.finishTime === null) behind += DT;
    if (me.trouble || me.burst) trouble += DT;
    if (race.step % 30 || me.box || me.pit || me.finishTime !== null || me.lap < 1 || me.lap >= total) continue;
    view = weatherView(race, me, view);
    const slicks = 'SMH'.includes(me.tyres.compound);
    let next = null;
    if (stop !== null && !stopped && me.lap >= stop) next = 'I' as const;
    // po zjeździe, i zawsze na suchym, auto słucha inżyniera; przeczekanie to tylko odmowa opon na deszcz
    else if (view?.advice?.compound && (stopped || 'SMH'.includes(view.advice.compound))) next = view.advice.compound;
    else if (slicks && me.tyres.wear < 0.12) next = 'M' as const;
    if (!next) continue;
    race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: next, lap: me.lap });
    stopped = stopped || next === 'I';
  }
  const lane = me.pits.reduce((sum, p) => sum + p.loss, 0);
  return {
    time: me.finishTime!,
    place: race.order().indexOf(me) + 1,
    lane,
    behind,
    trouble,
    water,
    laps: me.lapTimes,
    me,
  };
}

const say = (n: number): string => `${n > 0 ? '+' : ''}${n.toFixed(1).replace('.', ',')} s`;
const go = drive(Number(at));
const stay = drive(null);
for (const [name, r] of [
  [`zjazd po I na okrążeniu ${at}`, go],
  ['bez opon na deszcz', stay],
] as const) {
  const stops = r.me.pits.map((p) => `${p.compound} na okr. ${p.lap} (strata ${say(p.loss)})`).join(', ');
  console.log(
    `${name}: P${r.place}, ${r.time.toFixed(1)} s, najwięcej wody ${r.water.toFixed(2)}, postoje: ${stops || 'brak'}`,
  );
  console.log(`  poza kontrolą, czyli w poślizgu, na poboczu albo na przebitej oponie: ${r.trouble.toFixed(0)} s`);
  console.log(`  okrążenia: ${r.laps.map((t) => t.toFixed(1)).join(' ')}`);
}
const lane = go.lane - stay.lane;
const all = go.time - stay.time;
console.log(
  `zjazd zamiast czekania: razem ${say(all)}, w tym strefa boksów ${say(lane)}, a na torze ${say(all - lane)}; ` +
    `czas tuż za innym autem ${say(go.behind)} i ${say(stay.behind)}`,
);
