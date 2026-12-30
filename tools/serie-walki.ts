/**
 * Serie prób kierowcy na wszystkich torach: długie pojedynki dwóch ludzi oraz nagłe hamowanie dwóch aut z przodu.
 * Każda próba ma stałe warunki, więc ten sam zestaw da się policzyć na dwóch wersjach gry i porównać parami.
 *
 *   npm run serie-walki -- pojedynki --zapis wyniki.jsonl            5 okrążeń walki: Q zawsze, wcześnie, późno albo nigdy
 *   npm run serie-walki -- hamowanie --zapis wyniki.jsonl            wolna lewa, wolna prawa, brak miejsca, okno się zamyka
 *   npm run serie-walki -- grupy --zapis wyniki.jsonl                cztery auta od startu przez 4 okrążenia, zmiana miejsc i charakterów
 *   dodatkowo: --gra <folder> (inna wersja źródeł), --watki n, --tor monza, --co n (co n-ta próba)
 * Przerwaną serię dokończy to samo polecenie: próby zapisane już w pliku nie liczą się drugi raz.
 *
 * Okazja: atakujący dojeżdża do początku hamowania najwyżej sekundę za rywalem. Próba: w tej samej strefie zaczął manewr
 * (atak, kontra, plan wyjścia). Manewr utrzymany: na początku następnego hamowania całe auto jest przed rywalem i nie
 * było między nimi kontaktu ani polecenia oddania pozycji. Jedna strefa na jednym okrążeniu liczy się raz.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { Tempo } from '../src/sim/params.ts';
import type { Skill } from '../src/sim/battle/skills.ts';
import type { Race } from '../src/sim/race.ts';
import type { RaceConfig, RaceEvent } from '../src/sim/types.ts';

const args: string[] = isMainThread ? process.argv.slice(2) : (workerData as string[]);
const option = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = resolve(option('gra') ?? fileURLToPath(new URL('..', import.meta.url)));
const load = <T>(path: string): Promise<T> => import(pathToFileURL(`${root}/${path}`).href) as Promise<T>;

type Q = 'nigdy' | 'zawsze' | 'wczesnie' | 'pozno' | 'zmienia';
export interface DuelJob {
  readonly kind: 'pojedynek';
  readonly id: string;
  readonly track: string;
  readonly q: Q;
  readonly me: Tempo;
  readonly pace: number;
  readonly gap: number;
  readonly weather: 'dry' | 'rain';
  readonly drs: 'on' | 'off';
  readonly wear: number;
}
export type Side = 'lewa' | 'prawa' | 'brak' | 'zamyka';
export interface BrakeJob {
  readonly kind: 'hamowanie';
  readonly id: string;
  readonly track: string;
  readonly at: number;
  readonly free: Side;
  readonly gap: number;
  readonly me: Tempo;
  readonly hard: number;
}
export interface GroupJob {
  readonly kind: 'grupa';
  readonly id: string;
  readonly track: string;
  readonly weather: 'dry' | 'rain';
  /** Kto na którym polu: przesunięcie temp i charakterów względem miejsc na starcie. */
  readonly turn: number;
  readonly personas: boolean;
  /** Prowadzący przez cały czas trzyma obronę. */
  readonly guards: boolean;
  readonly seed: number;
}
export type Job = DuelJob | BrakeJob | GroupJob;

/** Okrążenia walki. Wyścig jest zgłoszony jako długi, żeby stan opon prawie się nie zmieniał w trakcie próby. */
const LAPS = 5;
const TRACKS = ['monza', 'monaco', 'spielberg'] as const;
/** Proste, na których auta z przodu nagle hamują: metry od linii, z dala od zwykłego hamowania. */
const STRAIGHTS: Readonly<Record<string, readonly number[]>> = {
  monza: [950, 2750, 3950, 5300],
  monaco: [1450, 230],
  spielberg: [400, 1350, 3950],
};

export function duels(): DuelJob[] {
  const out: DuelJob[] = [];
  const add = (x: Omit<DuelJob, 'kind' | 'id'>): void => {
    const id = [x.track, x.q, x.me, x.pace, x.gap, x.weather, x.drs, x.wear].join('/');
    out.push({ kind: 'pojedynek', id, ...x });
  };
  const usual = { weather: 'dry', drs: 'on', wear: 1 } as const;
  for (const track of TRACKS)
    for (const pace of [1, 1.004, 1.01])
      for (const gap of [0.3, 0.45, 0.6, 0.8])
        for (const me of ['normal', 'attack'] as const) {
          for (const q of ['nigdy', 'zawsze'] as const) add({ track, q, me, pace, gap, ...usual });
          if (me !== 'attack' || pace === 1.01) continue;
          for (const q of ['wczesnie', 'pozno', 'zmienia'] as const) add({ track, q, me, pace, gap, ...usual });
          add({ track, q: 'zawsze', me, pace, gap, ...usual, weather: 'rain', drs: 'off' });
          add({ track, q: 'zawsze', me, pace, gap, ...usual, wear: 0.45 });
          add({ track, q: 'zawsze', me, pace, gap, ...usual, drs: 'off' });
        }
  return out;
}
export function brakes(): BrakeJob[] {
  const out: BrakeJob[] = [];
  for (const track of TRACKS)
    for (const at of STRAIGHTS[track]!)
      for (const free of ['lewa', 'prawa', 'brak', 'zamyka'] as const)
        for (const gap of [0.25, 0.4, 0.6, 0.9])
          for (const me of ['save', 'normal', 'attack'] as const)
            for (const hard of [14, 28]) {
              const id = [track, at, free, gap, me, hard].join('/');
              out.push({ kind: 'hamowanie', id, track, at, free, gap, me, hard });
            }
  return out;
}

export function groups(): GroupJob[] {
  const out: GroupJob[] = [];
  for (const track of TRACKS)
    for (const weather of ['dry', 'rain'] as const)
      for (const personas of [false, true])
        for (const guards of [false, true])
          for (const turn of [0, 1, 2, 3])
            for (const seed of [1, 2]) {
              const id = [track, weather, personas ? 'rozne' : 'rowne', guards ? 'lider-Q' : 'bez-Q', turn, seed].join(
                '/',
              );
              out.push({ kind: 'grupa', id, track, weather, turn, personas, guards, seed });
            }
  return out;
}

export interface Episode {
  readonly lap: number;
  readonly zone: string;
  /** Sekundy za rywalem na początku hamowania. */
  readonly gap: number;
  /** Jakie manewry zaczął w tej strefie i dlaczego przerwał. */
  readonly tries: string;
  readonly why: string;
  readonly shut: boolean;
  /** Całe auto było przed rywalem i czy zostało tam do następnego hamowania. */
  readonly passed: boolean;
  readonly kept: boolean;
  readonly dirty: boolean;
  /** Odstęp (s) na początku następnego hamowania; ujemny, gdy atakujący jest z przodu. */
  readonly after: number;
}

const TRIES = new Set(['attack', 'cutback', 'dive', 'plan', 'switch', 'feint', 'probe']);

export async function makeRunner() {
  const { Race: RaceOf } = await load<typeof import('../src/sim/race.ts')>('src/sim/race.ts');
  const { zoneAhead, brakingZones } = await load<typeof import('../src/sim/corners.ts')>('src/sim/corners.ts');
  const { inMotion, bodyGap } = await load<typeof import('./poscig.ts')>('tools/poscig.ts');
  const { WITHOUT } = await load<typeof import('../src/sim/battle/skills.ts')>('src/sim/battle/skills.ts');
  // pomiar w parach: komu odebrać jaką umiejętność, np. --bez patience:kolega
  for (const pair of (option('bez') ?? '').split(',').filter(Boolean)) {
    const [skill, who] = pair.split(':') as [Skill, string];
    WITHOUT.set(skill, new Set([...(WITHOUT.get(skill) ?? []), who]));
  }
  const { wallAt } = await load<typeof import('../src/sim/track.ts')>('src/sim/track.ts');

  type Point = Pick<
    import('../src/sim/types.ts').CarState,
    'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration' | 'tyres'
  >;
  const solos = new Map<string, Point[]>();
  /** Drugie okrążenie samotnego auta w tempie „Normalnie”. */
  const solo = (track: string, weather: 'dry' | 'rain'): Point[] => {
    const known = solos.get(track + weather);
    if (known) return known;
    const race = new RaceOf({
      ...{ trackId: track, laps: 3, weather },
      grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' }],
    });
    const car = race.car('solo');
    const out: Point[] = [];
    while (car.distance < race.track.length * 2.1) {
      race.advance();
      const { distance, lateral, lateralSpeed, speed, acceleration, tyres } = car;
      out.push({ distance, lateral, lateralSpeed, speed, acceleration, tyres });
    }
    solos.set(track + weather, out);
    return out;
  };

  function duel(job: DuelJob) {
    const config: RaceConfig = {
      ...{ trackId: job.track, laps: 40, seed: 1, weather: job.weather, drs: job.drs },
      grid: [
        { driverId: 'kolega', slot: 0, pace: 1, tempo: 'normal' },
        { driverId: 'ja', slot: 1, pace: job.pace, tempo: job.me },
      ],
    };
    const race = new RaceOf(config);
    const L = race.track.length;
    const history = solo(job.track, job.weather);
    const zones = brakingZones(race.track);
    const at = history.findIndex((s) => s.distance >= L + zones[0]!.brake) - 300;
    const start = (back: number): Point => {
      const s = history[at - Math.round(back * 60)]!;
      return { ...s, tyres: { ...s.tyres, wear: Math.min(s.tyres.wear, job.wear) } };
    };
    inMotion(
      race,
      new Map([
        ['kolega', start(0)],
        ['ja', start(job.gap)],
      ]),
    );
    const [he, me] = [race.car('kolega'), race.car('ja')];
    const seen = race.events.length;
    const began = race.time;
    const episodes: Episode[] = [];
    type Open = { -readonly [K in keyof Episode]: Episode[K] } & { from: number; index: number };
    let open: Open | null = null;
    let from = seen;
    let [behind, close, closest, lost, regained] = [0, 0, Infinity, 0, 0];
    let first: number | null = null;
    const end = L * (LAPS + 1);
    while (Math.max(he.distance, me.distance) < end && !he.out && !me.out && race.phase !== 'finished') {
      const z = zoneAhead(race.track, he.distance);
      const time = z.toBrake / Math.max(he.speed, 1);
      const wants =
        job.q === 'zawsze' ||
        (job.q === 'wczesnie' && time > 2.6) ||
        (job.q === 'pozno' && time < 1.6 && time > 0) ||
        (job.q === 'zmienia' && he.distance < L * 4);
      const inFront = he.distance > me.distance;
      if (inFront && wants && race.step % 15 === 0 && he.defendUntil === null)
        race.submit({ type: 'defend', step: race.step, driverId: 'kolega' });
      const before = zoneAhead(race.track, he.distance).toBrake;
      race.advance();
      const lead = me.distance - he.distance;
      closest = Math.min(closest, bodyGap(me, he, L));
      if (lead < 0) behind++;
      if (lead < 0 && -lead < me.speed) close++;
      if (open) {
        if (lead >= 5.4) open.passed = true;
        // odcinek kończy się na początku następnego hamowania pierwszego z aut
        const front = lead > 0 ? me : he;
        const now = zoneAhead(race.track, front.distance);
        if (now.index !== open.index && now.toBrake <= 0) {
          const events: RaceEvent[] = race.events.slice(open.from);
          const mine = events.filter((e) => e.driverId === 'ja');
          open.tries = mine
            .filter((e) => TRIES.has(e.kind) && !(e.kind === 'feint' && !e.inside))
            .map((e) => (e.kind === 'attack' ? (e.inside ? 'atak-w' : 'atak-z') : e.kind))
            .join(' ');
          open.why = mine.filter((e) => e.kind === 'yield').at(-1)?.reason ?? '';
          open.shut = events.some((e) => e.driverId === 'kolega' && (e.kind === 'defend' || e.kind === 'hold'));
          open.dirty = events.some((e) => ['contact', 'giveback', 'wide', 'spin'].includes(e.kind));
          open.after = -lead / Math.max(front.speed, 1);
          open.kept =
            lead >= 5.4 && !events.some((e) => e.kind === 'contact' || (e.kind === 'giveback' && e.driverId === 'ja'));
          if (open.kept && first === null) first = race.time - began;
          if (open.passed && !open.kept) lost++;
          const { from: _, index: __, ...done } = open;
          episodes.push(done);
          open = null;
          from = race.events.length;
        }
      }
      const after = zoneAhead(race.track, he.distance);
      if (!open && before > 0 && after.toBrake <= 0 && lead < 0) {
        const gap = -lead / Math.max(me.speed, 1);
        // zdarzenia z dojazdu do tej strefy należą już do niej
        if (gap <= 1)
          open = {
            ...{
              lap: he.lap - 1,
              zone: after.zone.name,
              gap,
              tries: '',
              why: '',
              shut: false,
              passed: false,
              kept: false,
            },
            ...{ dirty: false, after: 0, from, index: after.index },
          };
        else from = race.events.length;
      }
    }
    const all = race.events.slice(seen);
    regained = all.filter((e) => e.kind === 'pass' && e.driverId === 'kolega').length;
    const count = (kind: string, who = 'ja'): number => all.filter((e) => e.kind === kind && e.driverId === who).length;
    return {
      ...job,
      episodes,
      first,
      ahead: me.distance > he.distance,
      lead: (me.distance - he.distance) / Math.max(me.speed, 20),
      ...{ behind: behind / 60, close: close / 60, closest, lost, regained },
      contacts: all.filter((e) => e.kind === 'contact').length,
      ...{ wide: count('wide'), spin: count('spin'), lockup: count('lockup'), wideHis: count('wide', 'kolega') },
      penalties: me.penalty + he.penalty,
      giveback: all.filter((e) => e.kind === 'giveback').length,
      out: [he, me].filter((c) => c.out).length,
      left: me.tyres.wear,
      leftHis: he.tyres.wear,
      time: race.time - began,
    };
  }

  /**
   * Dwa auta przede mną: pierwsze nagle hamuje, drugie reaguje tak, jak umie jego kierowca. Pierwsze jest prowadzone
   * z zewnątrz tylko przez czas hamowania, a potem jedzie samo. Trzecie, badane auto przez cały czas jedzie samo.
   */
  function brake(job: BrakeJob) {
    const closing = job.free === 'zamyka';
    // para z przodu jedzie przy jednej krawędzi, więc wolna strona jest po drugiej; bez miejsca jadą obok siebie środkiem
    const race = new RaceOf({
      ...{ trackId: job.track, laps: 9, seed: 1, drs: 'off' },
      grid: ['a', 'b', 'ja', ...(closing ? ['c'] : [])].map((driverId, slot) => ({
        ...{ driverId, slot, pace: 1, tempo: driverId === 'ja' ? job.me : ('normal' as const) },
      })),
    });
    const L = race.track.length;
    const history = solo(job.track, 'dry');
    const at = history.findIndex((s) => s.distance >= L + job.at);
    const edge = race.track.halfWidth - 1.4;
    const none = job.free === 'brak';
    const side = job.free === 'prawa' ? -1 : 1;
    const wide = Math.min(edge, wallAt(race.track, job.at, side as -1 | 1));
    const put = (back: number, lateral: number): Point => ({
      ...history[at - Math.round(back * 60)]!,
      ...{ lateral, lateralSpeed: 0 },
    });
    const pair = none ? [1.45, -1.45] : [side * Math.min(wide, 3.2), side * Math.min(wide, 3.2)];
    inMotion(
      race,
      new Map([
        ['a', put(0, pair[0]!)],
        ['b', put(none ? 0.02 : 0.2, pair[1]!)],
        ['ja', put(0.2 + job.gap, none ? 0 : side * Math.min(wide, 2.6))],
        // czwarte auto nadjeżdża po wolnej stronie i zajmuje ją, zanim da się tam wyjechać
        ...(closing
          ? ([['c', { ...put(0.2 + job.gap + 0.12, -side * Math.min(edge, 2.6)) }]] as Array<[string, Point]>)
          : []),
      ]),
    );
    const me = race.car('ja');
    const seen = race.events.length;
    const fast = me.speed;
    let [least, hardest, closest, back, squeezed, jerks, turns, way] = [
      fast,
      0,
      Infinity,
      null as number | null,
      0,
      0,
      0,
      0,
    ];
    let slowest = 0;
    const HOLD = 1.6;
    const until = 14;
    // próba kończy się tuż przed zwykłym hamowaniem, więc zapisany czas jest do tego samego miejsca toru
    const goal = me.distance + zoneAhead(race.track, me.distance).toBrake - 15;
    const top = history.map((s) => s.speed);
    while (race.time < until && me.distance < goal && !me.out) {
      const was = race.cars.map((c) => c.speed);
      race.advance();
      const t = race.time;
      if (t > 0.3 && t < 0.3 + HOLD)
        for (const id of none ? ['a', 'b'] : ['a']) {
          const a = race.car(id);
          a.acceleration = -job.hard;
          a.speed = Math.max(was[race.cars.indexOf(a)]! - job.hard / 60, fast * 0.42);
        }
      closest = Math.min(closest, ...race.cars.filter((c) => c !== me).map((c) => bodyGap(me, c, L)));
      if (me.speed < least) [least, slowest] = [me.speed, t];
      hardest = Math.min(hardest, me.acceleration);
      if (me.acceleration < -30) jerks++;
      if (race.cars.some((c) => c !== me && bodyGap(me, c, L) < 0.35)) squeezed++;
      if (Math.abs(me.lateralSpeed) > 1.2 && Math.sign(me.lateralSpeed) !== way) {
        way = Math.sign(me.lateralSpeed);
        turns++;
      }
      // powrót do tempa: znowu jedzie tak szybko jak samotne auto w tym miejscu
      if (back === null && t > 0.6 && least < fast * 0.97) {
        const k = history.findIndex((s) => s.distance >= L + (((me.distance % L) + L) % L));
        if (k >= 0 && me.speed > top[k]! * 0.97) back = t - slowest;
      }
    }
    const events = race.events.slice(seen);
    const order = race.order().map((c) => c.driverId);
    const front = race.car('b');
    return {
      ...job,
      before: fast * 3.6,
      least: least * 3.6,
      hardest: -hardest,
      back,
      after: (me.distance - front.distance) / Math.max(me.speed, 20),
      time: race.time,
      speed: me.speed * 3.6,
      place: order.indexOf('ja') + 1,
      ...{ closest, turns },
      tight: squeezed / 60,
      emergency: jerks / 60,
      contacts: events.filter((e) => e.kind === 'contact' && (e.driverId === 'ja' || e.rivalId === 'ja')).length,
      others: events.filter((e) => e.kind === 'contact').length,
      kinds: events
        .filter((e) => e.driverId === 'ja' && TRIES.has(e.kind))
        .map((e) => e.kind)
        .join(' '),
    };
  }

  /**
   * Cztery auta od startu, 4 okrążenia. Zmiana miejsc liczy się, gdy trwa co najmniej 5 s; po czysto: gdy żaden z tej dwójki
   * nie miał wtedy kontaktu, wyjazdu, obrotu, zjazdu do alei ani pozycji do oddania.
   */
  function group(job: GroupJob) {
    const laps = 4;
    const ids = ['a', 'b', 'c', 'd'];
    const paces = job.seed === 1 ? [0.997, 1, 1.004, 1.008] : [1, 1, 1, 1];
    const minds = ['patient', 'defender', 'balanced', 'aggressive'] as const;
    const race = new RaceOf({
      ...{ trackId: job.track, laps, seed: job.seed * 10 + job.turn, weather: job.weather, drs: 'on' },
      grid: ids.map((driverId, slot) => ({
        ...{ driverId, slot, pace: paces[(slot + job.turn) % 4]!, tempo: 'attack' as const },
        ...(job.personas && { persona: minds[(slot + job.turn) % 4]! }),
      })),
    });
    const pairs = ids.flatMap((x, i) => ids.slice(i + 1).map((y) => [race.car(x), race.car(y)] as const));
    const held = pairs.map(([x, y]) => ({ first: x.distance > y.distance, since: 0, from: 0 }));
    let [changes, clean, closest, far, stops] = [0, 0, Infinity, 0, 0];
    while (race.phase !== 'finished' && race.time < 900) {
      const lead = race.order()[0]!;
      if (job.guards && race.step % 15 === 0 && lead.defendUntil === null && lead.finishTime === null)
        race.submit({ type: 'defend', step: race.step, driverId: lead.driverId });
      race.advance();
      const t = race.time;
      if (t < 0) continue;
      pairs.forEach(([x, y], k) => {
        const h = held[k]!;
        if (x.out || y.out || x.finishTime !== null || y.finishTime !== null) return;
        if (t > 8) closest = Math.min(closest, bodyGap(x, y, race.track.length));
        if (x.distance > y.distance === h.first) h.since = t;
        else if (t - h.since >= 5) {
          const both = [x.driverId, y.driverId];
          const bad = ['contact', 'wide', 'spin', 'giveback', 'gaveback', 'pit', 'wall'];
          const near = race.events.filter(
            (e) => e.time > h.since - 6 && both.includes(e.driverId) && bad.includes(e.kind),
          );
          changes++;
          if (near.length === 0) clean++;
          held[k] = { first: !h.first, since: t, from: t };
        }
      });
      for (const c of race.cars) if (!c.out && c.speed < 8 && t > 12 && c.finishTime === null) stops++;
    }
    const cars = race.order();
    const times = cars.map((c) => c.finishTime).filter((t) => t !== null);
    far = times.length > 1 ? times.at(-1)! - times[0]! : 0;
    const count = (kind: string): number => race.events.filter((e) => e.kind === kind).length;
    return {
      ...job,
      ...{ changes, clean, closest, spread: far, stopped: stops / 60, first: times[0] ?? null },
      ...{ contacts: count('contact'), wide: count('wide'), spin: count('spin'), giveback: count('giveback') },
      penalties: cars.reduce((sum, c) => sum + c.penalty, 0),
      out: cars.filter((c) => c.out).length,
      left: Math.min(...cars.map((c) => c.tyres.wear)),
      order: cars.map((c) => c.driverId).join(''),
    };
  }
  return (job: Job) => (job.kind === 'pojedynek' ? duel(job) : job.kind === 'grupa' ? group(job) : brake(job));
}
export type { Race };

if (!isMainThread) {
  const run = await makeRunner();
  parentPort!.on('message', (job: Job) => parentPort!.postMessage(run(job)));
  parentPort!.postMessage(null);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const what = args[0] ?? 'pojedynki';
  const every = Number(option('co') ?? 1);
  const file = option('zapis') ?? `raporty/serie-${what}.jsonl`;
  const done = new Set(
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => (JSON.parse(l) as Job).id)
      : [],
  );
  const jobs: Job[] = (what === 'hamowanie' ? brakes() : what === 'grupy' ? groups() : duels()).filter(
    (j, k) => k % every === 0 && !done.has(j.id) && (!option('tor') || j.track === option('tor')),
  );
  const began = Date.now();
  let next = 0;
  await Promise.all(
    Array.from({ length: Number(option('watki') ?? 4) }, () => {
      const worker = new Worker(new URL(import.meta.url), { workerData: args });
      return new Promise<void>((finish, fail) => {
        worker.on('error', fail);
        worker.on('message', (row: unknown) => {
          if (row) appendFileSync(file, JSON.stringify(row) + '\n');
          const job = jobs[next++];
          if (job) worker.postMessage(job);
          else void worker.terminate().then(() => finish());
        });
      });
    }),
  );
  console.log(`${jobs.length} prób w ${((Date.now() - began) / 1000).toFixed(0)} s, zapis: ${file}`);
}
