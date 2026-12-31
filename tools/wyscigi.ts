/**
 * Wiele wyścigów po 10 okrążeń w składzie z gry, z lekko różnymi osiągami: ile jest wyprzedzeń, kontaktów i kar.
 * Uruchomienie: npm run wyscigi -- [on|off|long] [tempo gracza] [ja|wszyscy] [od] [do], domyślnie on normal ja 0 25
 */
import { TEMPOS, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, DRS_CHOICES, PLAYER_ID, setupConfig, withPlayers } from '../src/sim/setup.ts';

const [setting = 'on', wanted = 'normal', who = 'ja', from = '0', to = '25'] = process.argv.slice(2);
const drs = DRS_CHOICES.find((d) => d === setting) ?? 'on';
const tempo: Tempo = TEMPOS.find((t) => t === wanted) ?? 'normal';
const base = setupConfig({ ...DEFAULT_SETUP, cars: 5, laps: 10, drs });
const ids = who === 'wszyscy' ? base.grid.map((g) => g.driverId) : [PLAYER_ID];
const names: Record<string, string> = {
  attack: 'ataki',
  pass: 'wyprzedzenia',
  drs: 'otwarcia DRS',
  wide: 'wyjazdy szeroko',
  spin: 'obroty',
  yellow: 'żółte flagi',
  giveback: 'pozycje do oddania',
  gaveback: 'pozycje oddane',
};
const totals = new Map<string, number>(Object.values(names).map((n) => [n, 0]));
const add = (key: string): void => void totals.set(key, (totals.get(key) ?? 0) + 1);
let place = 0;
let wins = 0;
const races = Number(to) - Number(from);
for (let k = Number(from); k < Number(to); k++) {
  let seed = k * 7919 + 3;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const config = withPlayers(base, new Set(ids));
  const race = new Race({ ...config, grid: config.grid.map((g) => ({ ...g, pace: g.pace * (1 - random() * 0.004) })) });
  for (const driverId of ids) race.submit({ type: 'tempo', step: 0, driverId, tempo });
  while (race.phase !== 'finished') race.advance();
  const at = race.order().findIndex((c) => c.driverId === PLAYER_ID) + 1;
  place += at;
  if (at === 1) wins++;
  for (const e of race.events) {
    if (names[e.kind]) add(names[e.kind]!);
    if (e.kind === 'contact') add(`kontakty siły ${e.lead}`);
  }
  for (const p of race.officials.state.penalties) add(`kary +${p.seconds} s`);
}
const n = (v: number): string => v.toFixed(2).replace('.', ',');
console.log(`DRS ${drs}, tempo ${tempo} (${who}), wyścigów ${races} po 10 okrążeń`);
console.log(`   średnie miejsce gracza ${n(place / races)}, zwycięstw ${wins}`);
console.log(`   na wyścig: ${[...totals].map(([k, v]) => `${k} ${n(v / races)}`).join(', ')}`);
