/**
 * Te same starty w różnych wersjach gry: pierwsza szykana i ostatni zakręt Monzy oraz nawrót w Monako. W każdym miejscu
 * sześć sytuacji po 20 startów: równe opony, przewaga przyczepności, zablokowana droga ucieczki, broniący się rywal,
 * dojazd do kolejki dwóch wolniejszych aut i dwa auta obok siebie tuż z przodu.
 *
 *   npm run linie                              tabela dla tej wersji
 *   npm run linie -- --gra <folder>            ten sam pomiar na innej wersji źródeł
 *   dodatkowo: --json <plik> (wszystkie próby), --opisz <miejsce> <sytuacja> <numer> (jedna próba krok po kroku)
 */
import { weather } from './pogoda.ts';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { RaceEvent } from '../src/sim/types.ts';
import { bodyGap, inMotion } from './poscig.ts';

const option = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const root = resolve(option('gra') ?? fileURLToPath(new URL('..', import.meta.url)));
const load = <T>(path: string): Promise<T> => import(pathToFileURL(`${root}/${path}`).href) as Promise<T>;
const { Race } = await load<typeof import('../src/sim/race.ts')>('src/sim/race.ts');
const { brakingZones } = await load<typeof import('../src/sim/corners.ts')>('src/sim/corners.ts');

export const SPOTS = {
  Rettifilo: { track: 'monza', start: -693, from: 0, end: 1100 },
  Parabolica: { track: 'monza', start: 3900, from: 4400, end: 5700 },
  Nawrót: { track: 'monaco', start: 640, from: 900, end: 1900 },
} as const;
export type Spot = keyof typeof SPOTS;
export const CASES = ['równe opony', 'przewaga', 'zablokowana', 'obrona', 'kolejka', 'para'] as const;
export type Case = (typeof CASES)[number];
type Snapshot = Parameters<typeof inMotion>[1] extends ReadonlyMap<string, infer S> ? S : never;

const solos = new Map<string, Snapshot[]>();
/** Drugie okrążenie samotnego auta: stan początkowy każdej próby pochodzi z prawdziwej jazdy. */
function solo(trackId: string): Snapshot[] {
  const known = solos.get(trackId);
  if (known) return known;
  const race = new Race({
    ...weather,
    trackId,
    laps: 3,
    grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' }],
  });
  const car = race.car('solo');
  const out: Snapshot[] = [];
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    const { distance, lateral, lateralSpeed, speed, acceleration, tyres } = car;
    out.push({ distance, lateral, lateralSpeed, speed, acceleration, tyres });
  }
  solos.set(trackId, out);
  return out;
}

export interface Tried {
  readonly spot: Spot;
  readonly kind: Case;
  readonly start: number;
  /** Tory, którymi auto jechało w zakręcie, i zdarzenia walki. */
  readonly lanes: readonly number[];
  readonly events: readonly string[];
  readonly choice: string;
  /** Odstęp na początku hamowania, na wyjściu z zakrętu i 2 s później (m, dodatni, gdy atakujący jest z przodu). */
  readonly before: number;
  readonly exit: number;
  readonly after: number;
  readonly speedAfter: number;
  readonly ahead: boolean;
  readonly contacts: number;
  readonly hard: number;
  readonly locks: number;
  readonly lost: number;
  readonly out: number;
  readonly closest: number;
}

export function attempt(
  spot: Spot,
  kind: Case,
  start: number,
  watch?: (race: InstanceType<typeof Race>) => void,
): Tried {
  const place = SPOTS[spot];
  const laps = solo(place.track);
  // 20 startów: pięć odstępów i cztery małe różnice osiągów, a ziarno rozstrzyga o blokadach
  const steps = 14 + (start % 5) * 5;
  const pace = 1 + Math.floor(start / 5) * 0.002;
  const third = kind === 'zablokowana' || kind === 'kolejka' || kind === 'para';
  const slow = kind === 'kolejka' || kind === 'para';
  const beside = (s: Snapshot, side: number): Snapshot =>
    kind === 'para' ? { ...s, lateral: 2 * side, lateralSpeed: 0 } : s;
  const race = new Race({
    ...{ ...weather, trackId: place.track, laps: 9, drs: 'off', seed: start + 1 },
    grid: [
      { driverId: 'rywal', slot: 0, pace: 1, tempo: slow ? 'save' : 'normal' },
      { driverId: 'gracz', slot: 1, pace, tempo: 'attack' },
      ...(third ? [{ driverId: 'trzeci', slot: 2, pace: 1, tempo: 'save' as const }] : []),
    ],
  });
  const L = race.track.length;
  const at = laps.findIndex((s) => s.distance >= L + place.start);
  const worn = (s: Snapshot, wear: number): Snapshot => ({ ...s, tyres: { ...s.tyres!, wear } });
  inMotion(
    race,
    new Map([
      ['rywal', beside(worn(laps[at]!, kind === 'przewaga' || slow ? 0.3 : 0.8), 1)],
      ['gracz', worn(laps[at - steps * (slow ? 2 : 1)]!, kind === 'przewaga' || slow ? 0.95 : 0.8)],
      ...(third
        ? ([['trzeci', beside(worn(laps[at + (kind === 'para' ? 1 : 16)]!, slow ? 0.3 : 0.5), -1)]] as const)
        : []),
    ]),
  );
  const [me, rival] = [race.car('gracz'), race.car('rywal')];
  const zone = brakingZones(race.track).find((z) => z.brake > place.from && z.brake < place.end)!;
  const seen = race.events.length;
  const lanes: number[] = [];
  let [before, exit, after, speedAfter, closest, left] = [NaN, NaN, NaN, 0, Infinity, -1];
  let [asked, locks] = [false, 0];
  let locked = -1;
  while (left !== 0 && race.time < 90) {
    if (kind === 'obrona' && !asked && rival.distance >= L + zone.brake - 330) {
      asked = true;
      race.submit({ type: 'defend', step: race.step, driverId: 'rywal' });
    }
    race.advance();
    watch?.(race);
    if (me.locked >= 0 && locked < 0) locks++;
    locked = me.locked;
    for (const [i, a] of race.cars.entries())
      for (const b of race.cars.slice(i + 1)) closest = Math.min(closest, bodyGap(a, b, L));
    const lead = me.distance - rival.distance;
    if (Number.isNaN(before) && Math.max(me.distance, rival.distance) >= L + zone.brake) before = lead;
    if (me.distance > L + zone.brake - 60 && Number.isNaN(exit) && lanes.at(-1) !== me.lane) lanes.push(me.lane);
    if (Number.isNaN(exit) && Math.max(me.distance, rival.distance) >= L + zone.exit) [exit, left] = [lead, 120];
    else if (left > 0 && --left === 0) [after, speedAfter] = [lead, (me.speed - rival.speed) * 3.6];
  }
  const events = race.events.slice(seen);
  const count = (test: (e: RaceEvent) => boolean): number => events.filter(test).length;
  const { choice } = (race as unknown as { runtime: Array<{ driver: { choice?: Record<string, unknown> } }> })
    .runtime[1]!.driver;
  return {
    ...{ spot, kind, start, lanes, before, exit, after, speedAfter, ahead: after > 0, closest, locks },
    events: events
      .filter((e) => e.driverId === 'gracz' && FIGHT.has(e.kind))
      .map((e) => e.kind + (e.reason ? `: ${e.reason}` : '')),
    choice: choice ? `${choice.lane} zamiast ${choice.other} (${choice.why})` : '',
    contacts: count((e) => e.kind === 'contact'),
    hard: count((e) => e.kind === 'contact' && e.lead > 1),
    lost: count((e) => e.kind === 'wide' || e.kind === 'spin'),
    out: race.cars.filter((c) => c.out).length,
  };
}
const FIGHT = new Set([
  'attack',
  'beside',
  'yield',
  'pass',
  'plan',
  'probe',
  'dive',
  'cutback',
  'switch',
  'lockup',
  'wide',
  'spin',
]);

const comma = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / Math.max(v.length, 1);

if (process.argv.includes('--opisz')) {
  const [spot, kind, start] = process.argv.slice(process.argv.indexOf('--opisz') + 1);
  let shown = 0;
  const result = attempt(spot as Spot, kind as Case, Number(start), (race) => {
    if (race.step < shown) return;
    shown = race.step + 12;
    const line = race.cars.map(
      (c) =>
        `${c.driverId} ${comma(c.distance % race.track.length)} m w bok ${comma(c.lateral)} ${comma(c.speed * 3.6, 0)} km/h tor ${c.lane} ${c.mode}${c.locked >= 0 ? ' BLOKADA' : ''}`,
    );
    console.log(comma(race.time), line.join(' | '));
  });
  console.log(result);
} else if (process.argv[1]?.endsWith('linie.ts')) {
  const all: Tried[] = [];
  console.log(
    '| Miejsce | Sytuacja | Przed rywalem 2 s za zakrętem | Śr. odstęp przed hamowaniem | Śr. odstęp 2 s za zakrętem | Śr. różnica prędkości | Kontry | Blokady | Kontakty (mocne) | Błędy | DNF | Tory w zakręcie |',
  );
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const spot of Object.keys(SPOTS) as Spot[])
    for (const kind of CASES) {
      const rows = Array.from({ length: 20 }, (_, start) => attempt(spot, kind, start));
      all.push(...rows);
      const lanes = new Map<number, number>();
      for (const r of rows) for (const l of new Set(r.lanes)) lanes.set(l, (lanes.get(l) ?? 0) + 1);
      const sum = (of: (r: Tried) => number): number => rows.reduce((n, r) => n + of(r), 0);
      const cells = [
        ...[spot, kind, `${rows.filter((r) => r.ahead).length}/20`, `${comma(mean(rows.map((r) => r.before)))} m`],
        ...[`${comma(mean(rows.map((r) => r.after)))} m`, `${comma(mean(rows.map((r) => r.speedAfter)))} km/h`],
        ...[rows.filter((r) => r.events.some((e) => e.startsWith('cutback'))).length, sum((r) => r.locks)],
        ...[`${sum((r) => r.contacts)} (${sum((r) => r.hard)})`, sum((r) => r.lost), sum((r) => r.out)],
        [...lanes]
          .sort((a, b) => b[1] - a[1])
          .map(([l, n]) => `${l}: ${n}`)
          .join(', '),
      ];
      console.log(`| ${cells.join(' | ')} |`);
    }
  console.log(`\nNajmniejszy odstęp nadwozi: ${comma(Math.min(...all.map((r) => r.closest)), 3)} m.`);
  if (option('json')) writeFileSync(option('json')!, JSON.stringify(all));
}
