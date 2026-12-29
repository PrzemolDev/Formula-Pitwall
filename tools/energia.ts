/**
 * Taktyki energii na tych samych startach: automat, Boost przy każdej okazji, w ataku, w obronie i oszczędzanie na finisz.
 * Badane auto jedzie Normalnie z każdego pola po kolei, osiągi rywali różnią się o najwyżej 0,3% w obie strony (każde
 * ziarno inaczej, ale tak samo dla każdej taktyki), rywale są zwykli (sami używają Boosta według wantsBoost).
 * OD=10 przesuwa ziarna, więc długi pomiar można podzielić na porcje liczone naraz.
 * Uruchomienie: npm run energia -- monza 5 3 [bez]   (tor, okrążenia, liczba ziaren; „bez”: rywale tylko na automacie)
 */
import { weather } from './pogoda.ts';
import { zoneAhead } from '../src/sim/corners.ts';
import { ENERGY, STEPS_PER_SECOND } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { chance } from '../src/sim/pit/crew.ts';
import { around } from '../src/sim/seen.ts';

const [trackId = 'monza', lapsText = '5', seedsText = '3', mode = ''] = process.argv.slice(2);
const laps = Number(lapsText);
type Tactic = 'automat' | 'zawsze' | 'atak' | 'z bliska' | 'z głową' | 'obrona' | 'finisz';
const only = process.env.TAKTYKA as Tactic | undefined;
const TACTICS: readonly Tactic[] = only
  ? [only]
  : ['automat', 'zawsze', 'atak', 'z bliska', 'z głową', 'obrona', 'finisz'];
const IDS = ['ja', 'a', 'b', 'c'];

function run(tactic: Tactic, slot: number, seed: number) {
  const others = [0, 1, 2, 3].filter((s) => s !== slot);
  const race = new Race({
    ...weather,
    trackId,
    laps,
    seed,
    grid: IDS.map((driverId, i) => ({
      driverId,
      slot: i === 0 ? slot : others[i - 1]!,
      box: i,
      pace: i ? 0.997 + 0.006 * chance(`${seed}/${i}/${slot}`) : 1,
      tempo: 'normal' as const,
      ...(i && mode !== 'bez' ? { rival: { tempos: [], defends: true } } : {}),
    })),
  });
  const me = race.car('ja');
  let spent = 0;
  while (me.finishTime === null && !me.out && race.time < 1200) {
    // gracz decyduje najwyżej pięć razy na sekundę
    if (tactic !== 'automat' && race.step % 12 === 0 && race.boostAdvice('ja').allowed && me.boost === 0) {
      const long = zoneAhead(race.track, me.distance).toBrake > me.speed * 2.5;
      const gaps = race.cars
        .filter((c) => c !== me && !c.pit && !c.out)
        .map((c) => around(me.distance, c.distance, race.track.length));
      const ahead = gaps.some((g) => g > 0 && g < me.speed * 0.8);
      // z głową: tylko tuż za rywalem, na początku długiej prostej i z zapasem na dwa impulsy
      const close = gaps.some((g) => g > 0 && g < me.speed * 0.4) && me.energy >= 0.5;
      const behind = gaps.some((g) => g < 0 && -g < me.speed * 0.6);
      const go =
        tactic === 'zawsze' ||
        (tactic === 'atak' && long && ahead) ||
        (tactic === 'z bliska' && long && close) ||
        (tactic === 'z głową' && ((long && close) || (long && behind && !ahead))) ||
        (tactic === 'obrona' && long && behind) ||
        (tactic === 'finisz' && me.lap >= laps && long);
      if (go) race.submit({ type: 'boost', step: race.step, driverId: 'ja' });
    }
    race.advance();
    spent += me.spent / STEPS_PER_SECOND;
  }
  const place = race.order().indexOf(me) + 1;
  const passes = race.events.filter((e) => e.kind === 'pass' && e.driverId === 'ja').length;
  const lost = race.events.filter((e) => e.kind === 'pass' && e.rivalId === 'ja').length;
  const rivals = race.cars.slice(1).reduce((n, c) => n + c.boosts, 0) / 3;
  return {
    time: me.finishTime,
    place,
    passes,
    lost,
    boosts: me.boosts,
    spent: spent / ENERGY.capacity,
    rivals,
    contacts: me.contacts,
  };
}

const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1);
const n = (v: number, d = 2): string => v.toFixed(d).replace('.', ',');
if (!only || only === 'automat')
  console.log(
    '| Taktyka | Śr. miejsce | Wygrane | Śr. czas (s) | Ataki udane / stracone | Impulsy | Zużyte baterie | Impulsy rywala | Kontakty | Śr. miejsce z pola 1 / 2 / 3 / 4 |\n|---|---|---|---|---|---|---|---|---|---|',
  );
for (const tactic of TACTICS) {
  const all = [0, 1, 2, 3].flatMap((slot) =>
    Array.from({ length: Number(seedsText) }, (_, k) => run(tactic, slot, 40 + Number(process.env.OD ?? 0) + k)),
  );
  const each = Number(seedsText);
  const slots = [0, 1, 2, 3].map((s) => n(mean(all.slice(s * each, (s + 1) * each).map((r) => r.place)), 1));
  const ended = all.filter((r) => r.time !== null);
  console.log(
    `| ${tactic} | ${n(mean(all.map((r) => r.place)))} | ${all.filter((r) => r.place === 1).length}/${all.length} | ${n(mean(ended.map((r) => r.time!)))} | ${n(mean(all.map((r) => r.passes)), 1)} / ${n(mean(all.map((r) => r.lost)), 1)} | ${n(mean(all.map((r) => r.boosts)), 1)} | ${n(mean(all.map((r) => r.spent)), 1)} | ${n(mean(all.map((r) => r.rivals)), 1)} | ${all.reduce((s, r) => s + r.contacts, 0)} | ${slots.join(' / ')} |`,
  );
}
