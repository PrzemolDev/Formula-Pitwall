/**
 * Dokładny pomiar walki dwóch i trzech aut: osobno prośba o obronę, czekanie, odmowa i wykonanie, a po stronie
 * atakującego próba, pełne minięcie i utrzymanie pozycji. Nie zmienia gry, tylko patrzy na położenia i rejestr zdarzeń.
 *
 *   npm run walka                          600 par (cztery miejsca, dziesięć odstępów, pięć osiągów, trzy tempa rywala)
 *   npm run walka -- trzy                  próby A/B/C: wolniejsze auto przed broniącym się
 *   npm run walka -- wyscigi              dwoje ludzi: jeden stale atakuje, drugi broni się przy każdej okazji
 *   npm run walka -- pary --gra <folder>   ten sam pomiar na innej wersji źródeł, na przykład 0.2.1
 *   dodatkowo: --drs, --rival save|normal|attack, --me save|normal|attack, --q 150 (metry przed punktem decyzji), --json <plik>
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Tempo } from '../src/sim/params.ts';
import type { Race } from '../src/sim/race.ts';
import type { CarState, RaceEvent } from '../src/sim/types.ts';

const option = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const root = resolve(option('gra') ?? fileURLToPath(new URL('..', import.meta.url)));
const load = <T>(path: string): Promise<T> => import(pathToFileURL(`${root}/${path}`).href) as Promise<T>;
const { Race: RaceOf } = await load<typeof import('../src/sim/race.ts')>('src/sim/race.ts');
const { brakingZones } = await load<typeof import('../src/sim/corners.ts')>('src/sim/corners.ts');
const { inMotion, PLACES, bodyGap } = await load<typeof import('./poscig.ts')>('tools/poscig.ts');
type Place = keyof typeof PLACES;
const places = Object.keys(PLACES) as Place[];
const drs = process.argv.includes('--drs');
const NAME = { save: 'Oszczędzaj', normal: 'Normalnie', attack: 'Atakuj' } as const;

type State = Pick<CarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration'>;
/** Drugie okrążenie samotnego auta w tempie „Normalnie”. */
const solo: State[] = [];
{
  const race = new RaceOf({
    trackId: 'monza',
    laps: 3,
    grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' }],
  });
  const car = race.car('solo');
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    const { distance, lateral, lateralSpeed, speed, acceleration } = car;
    solo.push({ distance, lateral, lateralSpeed, speed, acceleration });
  }
}

export interface Duel {
  readonly place: Place;
  /** Kroki między autami: broniący się przed atakującym, a w próbie trzech aut także prowadzący przed broniącym. */
  readonly behind: number;
  readonly leader?: number;
  readonly pace: number;
  readonly rival: Tempo;
  readonly me: Tempo;
  /** Metry przed punktem decyzji, w których rywal prosi o obronę. */
  readonly q?: number;
}

export interface Outcome {
  readonly q: 'brak' | 'odmowa' | 'czeka' | 'wykonana' | 'utrzymana';
  /** Ile sekund minęło od prośby do ruchu. */
  readonly waited: number | null;
  /** Strony kolejnych prób: w = wewnętrzna, z = zewnętrzna. */
  readonly tries: string;
  /** Po której stronie rywala auto było naprawdę na szczycie zakrętu; null, gdy nie jechały obok siebie. */
  readonly apexSide: 'w' | 'z' | null;
  /** Przewaga atakującego (m, między środkami) w skręcie, na szczycie i 200 m za zakrętem oraz na końcu próby. */
  readonly turnIn: number;
  readonly apex: number;
  readonly after: number;
  readonly end: number;
  /** Prędkości obu aut (km/h) na wyjściu z zakrętu i 200 m dalej. */
  readonly exitMe: number;
  readonly exitRival: number;
  readonly afterMe: number;
  readonly afterRival: number;
  /** Pełne minięcie: w którymś momencie całe auto było przed rywalem. */
  readonly passed: boolean;
  readonly kept: boolean;
  /** Wolne miejsce (m) po wewnętrznej i zewnętrznej rywala na początku hamowania. */
  readonly roomInside: number;
  readonly roomOutside: number;
  readonly reason: string;
  readonly plans: string;
  readonly closest: number;
  readonly contacts: number;
  readonly lift: number;
  /** Czas całej próby atakującego (s). */
  readonly time: number;
}

export function duel(t: Duel, watch?: (race: Race) => void): Outcome {
  const { start, defend, end } = PLACES[t.place];
  const grid = [
    { driverId: 'rywal', slot: 0, pace: 1, tempo: t.rival },
    { driverId: 'gracz', slot: 1, pace: t.pace, tempo: t.me },
    ...(t.leader ? [{ driverId: 'trzeci', slot: 2, pace: 1, tempo: 'save' as Tempo }] : []),
  ];
  const race = new RaceOf({ trackId: 'monza', laps: 9, drs: drs ? 'on' : 'off', grid });
  const L = race.track.length;
  const at = solo.findIndex((s) => s.distance >= L + start);
  const states = new Map([
    ['rywal', solo[at]!],
    ['gracz', solo[at - t.behind]!],
  ]);
  if (t.leader) states.set('trzeci', solo[at + t.leader]!);
  inMotion(race, states);
  const me = race.car('gracz');
  const rival = race.car('rywal');
  const from = race.time;
  if (drs) {
    const zone = race.drs.zones.findIndex((_, k) => race.drs.covers(k, L + start));
    const index = (id: string): number => race.cars.findIndex((c) => c.driverId === id);
    if (zone >= 0) {
      race.drs.detect(zone, index('rywal'), from - t.behind / 60, 2, false);
      race.drs.detect(zone, index('gracz'), from, 2, false);
    }
  }
  const zone = brakingZones(race.track).find((z) => z.brake > defend - 150 && z.brake < end)!;
  const mark = (car: CarState, s: number): boolean => car.distance >= L + s;
  const seen = race.events.length;
  let asked: number | null = t.q === undefined ? null : Infinity;
  const lead = (): number => me.distance - rival.distance;
  let [turnIn, apex, after, last] = [NaN, NaN, NaN, NaN];
  let [exitMe, exitRival, afterMe, afterRival] = [0, 0, 0, 0];
  let [roomInside, roomOutside] = [NaN, NaN];
  let apexSide: 'w' | 'z' | null = null;
  let passed = false;
  let closest = Infinity;
  let lift = 0;
  let previous = 0;
  const finish = end + 700;
  while (!mark(me, finish) || !mark(rival, finish)) {
    if (asked === Infinity && rival.distance >= L + defend - t.q!) {
      asked = race.time;
      race.submit({ type: 'defend', step: race.step, driverId: 'rywal' });
    }
    race.advance();
    watch?.(race);
    for (const [i, a] of race.cars.entries())
      for (const b of race.cars.slice(i + 1)) closest = Math.min(closest, bodyGap(a, b, L));
    const either = (s: number): boolean => mark(me, s) || mark(rival, s);
    if (Number.isNaN(roomInside) && mark(rival, zone.brake)) {
      const edge = race.track.halfWidth - 0.35;
      roomInside = edge - rival.lateral * zone.inside - 1;
      roomOutside = edge + rival.lateral * zone.inside - 1;
    }
    if (Number.isNaN(turnIn) && either(zone.turnIn)) turnIn = lead();
    if (Number.isNaN(apex) && either(zone.apex)) {
      apex = lead();
      const side = (me.lateral - rival.lateral) * zone.inside;
      if (Math.abs(apex) < 5.4) apexSide = side > 0 ? 'w' : 'z';
    }
    if (!exitMe && mark(me, zone.exit)) exitMe = me.speed * 3.6;
    if (!exitRival && mark(rival, zone.exit)) exitRival = rival.speed * 3.6;
    if (!afterMe && mark(me, zone.exit + 200)) afterMe = me.speed * 3.6;
    if (!afterRival && mark(rival, zone.exit + 200)) afterRival = rival.speed * 3.6;
    if (Number.isNaN(after) && either(zone.exit + 200)) after = lead();
    if (lead() >= 5.4) passed = true;
    if (!mark(me, finish) && !mark(rival, finish)) last = lead();
    if (me.distance < L + zone.brake - 20) lift = Math.min(lift, me.acceleration - Math.min(previous, 0));
    previous = me.acceleration;
  }
  const events: RaceEvent[] = race.events.slice(seen);
  const his = events.filter((e) => e.driverId === 'rywal');
  const mine = events.filter((e) => e.driverId === 'gracz');
  const done = his.find((e) => e.kind === 'defend' || e.kind === 'hold');
  const q =
    asked === null
      ? 'brak'
      : done
        ? done.kind === 'hold'
          ? 'utrzymana'
          : 'wykonana'
        : his.some((e) => e.kind === 'refused')
          ? 'odmowa'
          : 'czeka';
  return {
    q,
    waited: done && asked !== null ? done.time - asked : null,
    tries: mine
      .filter((e) => e.kind === 'attack')
      .map((e) => (e.inside ? 'w' : 'z'))
      .join(''),
    apexSide,
    turnIn,
    apex,
    after,
    end: last,
    exitMe,
    exitRival,
    afterMe,
    afterRival,
    passed,
    kept: last >= 5.4,
    roomInside,
    roomOutside,
    reason: mine.filter((e) => e.kind === 'yield').at(-1)?.reason ?? '',
    plans: mine
      .filter((e) => (e.kind as string) === 'plan')
      .map((e) => e.reason)
      .join('; '),
    closest,
    contacts: events.filter((e) => (e.kind as string) === 'contact').length,
    lift: -lift,
    time: race.time - from,
  };
}

const comma = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const average = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const count = <T>(list: readonly T[], test: (x: T) => boolean): number => list.filter(test).length;
const executed = (o: Outcome): boolean => o.q === 'wykonana' || o.q === 'utrzymana';

function reasons(list: readonly Outcome[]): string {
  const map = new Map<string, number>();
  for (const o of list) if (!o.kept) map.set(o.reason || 'bez próby', (map.get(o.reason || 'bez próby') ?? 0) + 1);
  return [...map]
    .sort((a, b) => b[1] - a[1])
    .map(([r, n]) => `${r} ${n}`)
    .join(', ');
}

function pairs(): void {
  const gaps = Array.from({ length: 10 }, (_, i) => Math.round((0.15 + i * 0.05) * 60));
  const paces = [1, 1.002, 1.004, 1.006, 1.008];
  const q = Number(option('q') ?? 150);
  const me = (option('me') ?? 'attack') as Tempo;
  const tempos = option('rival') ? [option('rival') as Tempo] : (['save', 'normal', 'attack'] as const);
  const all: Array<{ t: Duel; free: Outcome; closed: Outcome }> = [];
  for (const rival of tempos)
    for (const place of places)
      for (const behind of gaps)
        for (const pace of paces) {
          const t: Duel = { place, behind, pace, rival, me };
          all.push({ t, free: duel(t), closed: duel({ ...t, q }) });
        }
  console.log(
    `Gracz: ${NAME[me]}, DRS ${drs ? 'włączony' : 'wyłączony'}, prośba o obronę ${q} m przed punktem decyzji.\n`,
  );
  console.log(
    '| Tempo rywala | Miejsce | Prośby | Odmowy | Obrony | Śr. czekanie | Te same próby bez Q: utrzymane | Z obroną: minięcia | Z obroną: utrzymane | w tym na szczycie po zewn. / po wewn. / dopiero za zakrętem |',
  );
  console.log('|---|---|---|---|---|---|---|---|---|---|');
  for (const rival of tempos)
    for (const place of [...places, null]) {
      const rows = all.filter((r) => r.t.rival === rival && (!place || r.t.place === place));
      const hit = rows.filter((r) => executed(r.closed));
      const won = hit.filter((r) => r.closed.kept);
      const line = [
        NAME[rival],
        place ?? '**razem**',
        rows.length,
        count(rows, (r) => r.closed.q === 'odmowa'),
        hit.length,
        `${comma(average(hit.map((r) => r.closed.waited!)), 2)} s`,
        count(hit, (r) => r.free.kept),
        count(hit, (r) => r.closed.passed),
        won.length,
        `${count(won, (r) => r.closed.apexSide === 'z')} / ${count(won, (r) => r.closed.apexSide === 'w')} / ${count(won, (r) => r.closed.apexSide === null)}`,
      ];
      console.log(`| ${line.join(' | ')} |`);
    }
  console.log('\nBez Q, wszystkie próby: ');
  for (const rival of tempos)
    console.log(
      `- ${NAME[rival]}: utrzymane ${count(all, (r) => r.t.rival === rival && r.free.kept)} z ${count(all, (r) => r.t.rival === rival)}; ${places.map((p) => `${p} ${count(all, (r) => r.t.rival === rival && r.t.place === p && r.free.kept)}`).join(', ')}`,
    );
  for (const rival of tempos) {
    const hit = all.filter((r) => r.t.rival === rival && executed(r.closed)).map((r) => r.closed);
    console.log(`\n${NAME[rival]}, obrona wykonana (${hit.length}):`);
    console.log(`- dlaczego bez skutku: ${reasons(hit)}`);
    console.log(
      `- śr. przewaga: skręt ${comma(average(hit.map((o) => o.turnIn)))} m, szczyt ${comma(average(hit.map((o) => o.apex)))} m, 200 m za zakrętem ${comma(average(hit.map((o) => o.after)))} m, koniec ${comma(average(hit.map((o) => o.end)))} m`,
    );
    console.log(
      `- śr. prędkość na wyjściu: atakujący ${comma(average(hit.map((o) => o.exitMe)))}, rywal ${comma(average(hit.map((o) => o.exitRival)))} km/h; 200 m dalej ${comma(average(hit.map((o) => o.afterMe)))} i ${comma(average(hit.map((o) => o.afterRival)))}`,
    );
    const plans = hit.filter((o) => o.plans);
    if (plans.length) console.log(`- plany kierowcy: ${plans.length} prób, utrzymane ${count(plans, (o) => o.kept)}`);
  }
  const every = all.flatMap((r) => [r.free, r.closed]);
  console.log(
    `\nNajmniejszy odstęp nadwozi ${comma(Math.min(...every.map((o) => o.closest)), 2)} m, próby z kontaktem ${count(every, (o) => o.contacts > 0)} z ${every.length}, najmocniejsze zdjęcie nogi przed hamowaniem ${comma(Math.max(...every.map((o) => o.lift)))} m/s².`,
  );
  if (option('json')) writeFileSync(option('json')!, JSON.stringify(all));
}

function three(): void {
  const all: Array<{ t: Duel; alone: Outcome; behind: Outcome }> = [];
  for (const q of [undefined, 150])
    for (const place of places)
      for (const leader of [12, 18, 24, 30])
        for (const behind of [12, 18, 24, 30, 36]) {
          const t: Duel = { place, behind, pace: 1, rival: 'normal', me: 'attack', ...(q ? { q } : {}) };
          all.push({ t: { ...t, leader }, alone: duel(t), behind: duel({ ...t, leader }) });
        }
  console.log(
    '| Decyzja B | Bez A | Z wolniejszym A | A pomogło C | A odebrało sukces C | Najmniejszy odstęp | Kontakty |',
  );
  console.log('|---|---|---|---|---|---|---|');
  for (const q of [undefined, 150]) {
    const rows = all.filter((r) => r.t.q === q);
    console.log(
      `| ${q ? 'prośba Q' : 'bez Q'} | ${count(rows, (r) => r.alone.kept)}/${rows.length} | ${count(rows, (r) => r.behind.kept)}/${rows.length} | ${count(rows, (r) => r.behind.kept && !r.alone.kept)} | ${count(rows, (r) => !r.behind.kept && r.alone.kept)} | ${comma(Math.min(...rows.map((r) => r.behind.closest)), 2)} m | ${count(rows, (r) => r.behind.contacts > 0)} |`,
    );
    console.log(`Dlaczego bez skutku (${q ? 'z Q' : 'bez Q'}): ${reasons(rows.map((r) => r.behind))}`);
  }
  if (option('json')) writeFileSync(option('json')!, JSON.stringify(all));
}

/**
 * Dwoje ludzi i dwa auta komputera, ciasny start, 5 okrążeń: #17 cały czas atakuje, #24 broni się przy każdej okazji.
 * Osiągi w kolejnych wyścigach różnią się lekko, zawsze tak samo dla obu wersji gry.
 */
async function races(): Promise<void> {
  const { RaceSession } = await load<typeof import('../src/sim/session.ts')>('src/sim/session.ts');
  const { raceConfig } = await load<typeof import('../src/sim/setup.ts')>('src/sim/setup.ts');
  const many = Number(option('ile') ?? 30);
  console.log(`Wyścigów w każdej wersji: ${many}, DRS ${drs ? 'włączony' : 'wyłączony'}\n`);
  console.log(
    '| Tempo #24 | #24 broni | #17 mija #24 na wyścig | #24 mija #17 | #17 przed #24 na mecie | Śr. czas #17 za #24 (cień) | Kontakty na wyścig |',
  );
  console.log('|---|---|---|---|---|---|---|');
  for (const tempo of ['normal', 'attack'] as const)
    for (const defends of [false, true]) {
      let [gained, lost, ahead, contacts, stuck] = [0, 0, 0, 0, 0];
      for (let k = 0; k < many; k++) {
        let seed = k * 7919 + 3;
        const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        const base = { ...raceConfig(5, 'close'), drs: drs ? ('on' as const) : ('off' as const) };
        const config = { ...base, grid: base.grid.map((g) => ({ ...g, pace: g.pace * (1 - random() * 0.004) })) };
        const session = new RaceSession(
          config,
          new Map([
            ['ja', 'prz'],
            ['kolega', 'lem'],
          ]),
        );
        const { race } = session;
        session.setTempo('ja', 'prz', 'attack');
        session.setTempo('kolega', 'lem', tempo);
        const [me, he] = [race.car('prz'), race.car('lem')];
        while (race.phase !== 'finished') {
          if (defends && race.step % 60 === 0 && he.defendUntil === null && he.finishTime === null)
            session.defend('kolega', 'lem');
          race.advance();
          const gap = he.distance - me.distance;
          if (gap > 0 && gap < 40) stuck++;
        }
        for (const e of race.events) {
          if (e.kind === 'pass' && e.driverId === 'prz' && e.rivalId === 'lem') gained++;
          if (e.kind === 'pass' && e.driverId === 'lem' && e.rivalId === 'prz') lost++;
          if ((e.kind as string) === 'contact') contacts++;
        }
        const table = race.order().map((c) => c.driverId);
        if (table.indexOf('prz') < table.indexOf('lem')) ahead++;
      }
      const row = [
        NAME[tempo],
        defends ? 'tak' : 'nie',
        comma(gained / many, 2),
        comma(lost / many, 2),
        `${ahead}/${many}`,
        `${comma(stuck / 60 / many, 0)} s`,
        comma(contacts / many, 2),
      ];
      console.log(`| ${row.join(' | ')} |`);
    }
}

if (process.argv[2] === 'trzy') three();
else if (process.argv[2] === 'wyscigi') await races();
else if (process.argv[2] !== 'biblioteka') pairs();
