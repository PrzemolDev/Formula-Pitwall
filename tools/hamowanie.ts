/**
 * Hamowanie za rywalem: czy kierowca traci czas tylko dlatego, że reaguje na auto przed sobą.
 * Rywal i auto z tyłu dojeżdżają do zakrętu z zadanym odstępem. Ten sam dojazd liczony jest też solo, a do tego
 * najlepszy możliwy czas: taki, w którym auto z tyłu stale trzyma się tuż za zderzakiem rywala, ale nie szybciej niż solo.
 * Uruchomienie: node --experimental-strip-types tools/hamowanie.ts [--gra <folder>] [--zapis <folder na przebiegi>]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const option = (name: string): string | null => {
  const k = process.argv.indexOf(name);
  return k < 0 ? null : (process.argv[k + 1] ?? null);
};
const root = option('--gra') ? resolve(option('--gra')!) : resolve(import.meta.dirname, '..');
const load = (file: string): Promise<any> => import(pathToFileURL(`${root}/src/sim/${file}`).href);
const { Race } = await load('race.ts');
const { getTrack } = await load('track.ts');
const { brakingZones } = await load('corners.ts');
const { limits, press } = await load('motion.ts');
const { CAR, DT, TEMPO } = await load('params.ts');

type Kind = 'zwykłe' | 'impuls' | 'obrona Q' | 'za trzecim' | 'przeszkoda';
interface Case {
  readonly kind: Kind;
  readonly zone: number;
  readonly gap: number;
  readonly mine: 'save' | 'normal' | 'attack';
  readonly his: 'save' | 'normal' | 'attack';
  readonly drs?: boolean;
  /** Kondycja opon (0..1) mojego auta i rywala na początku pomiaru. Bez niej opony są takie, jakie wychodzą po okrążeniu. */
  readonly myWear?: number;
  readonly hisWear?: number;
}
interface Row {
  t: number;
  d: number;
  v: number;
  a: number;
  lat: number;
  mode: string;
  lane: number;
  d1: number;
  v1: number;
  a1: number;
  vOld: number;
  aOld: number;
  lat1: number;
  body: number;
  follow: number | null;
  own: number;
  contact: boolean;
}
export interface Result {
  readonly rows: Row[];
  /** Czas od startu próby do linii 100 m za zakrętem. */
  readonly time: number;
  readonly lead: number;
  readonly minBody: number;
  readonly apex: number;
  readonly throttle: number;
  readonly contacts: number;
  readonly wasted: number;
  readonly flips: number;
  readonly passed: boolean;
}

const track = getTrack('monza');
const zones = brakingZones(track);
const L: number = track.length;
/** Tyle sekund przed punktem hamowania rywala zaczyna się próba. */
const BEFORE = 1.4;
/** Z otwartym skrzydłem próba zaczyna się wcześniej, żeby zdążyło dać przewagę. */
const BEFORE_DRS = 4;

/** Samotny przejazd drugiego okrążenia: stan auta krok po kroku. */
const solos = new Map<string, any[]>();
function solo(tempo: string, wear?: number): any[] {
  const key = `${tempo} ${wear ?? ''}`;
  let run = solos.get(key);
  if (run) return run;
  const race = new Race({ trackId: 'monza', laps: 4, grid: [{ driverId: 'x', slot: 0, pace: 1, tempo }], drs: 'off' });
  run = [];
  let worn = wear === undefined;
  while (race.cars[0].distance < 2 * L + 1500) {
    race.advance();
    if (!worn && race.cars[0].distance > L - 1500) {
      race.cars[0].tyres = { ...race.cars[0].tyres, wear };
      worn = true;
    }
    if (race.cars[0].distance > L - 900) run.push(race.save());
  }
  solos.set(key, run);
  return run;
}
const at = (run: any[], distance: number): number => run.findIndex((r) => r.cars[0].distance >= distance);

/** Wyścig ustawiony w chwili dojazdu: każde auto ma stan z własnego samotnego przejazdu. */
function stage(c: Case, alone: boolean): any {
  const zone = zones[c.zone];
  const from = L + zone.brake;
  const ids = alone ? ['prz'] : c.kind === 'za trzecim' ? ['prz', 'lem', 'fer'] : ['prz', 'lem'];
  const tempo = (id: string): string => (id === 'prz' ? c.mine : c.his);
  const wear = (id: string): number | undefined => (id === 'prz' ? c.myWear : c.hisWear);
  const his = solo(c.his, c.hisWear);
  const first = at(his, from) - Math.round((c.drs ? BEFORE_DRS : BEFORE) / DT);
  const place = his[first].cars[0].distance;
  const grid = ids.map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: tempo(driverId) }));
  const config = { trackId: 'monza', laps: 4, grid, drs: c.drs ? 'on' : 'off', contacts: 'full' };
  const race = new Race(config);
  const base = race.save();
  const pick = ids.map((id) => {
    const run = solo(tempo(id), wear(id));
    // auto z tyłu mija to samo miejsce o zadany odstęp później
    const k = id === 'fer' ? first + 24 : id === 'lem' ? first : at(run, place) - Math.round(c.gap / DT);
    return run[k];
  });
  const lead = pick[0].step;
  const cars = pick.map((s, i) => ({ ...s.cars[0], driverId: ids[i] }));
  // próba zaczyna się już za linią pomiaru, więc zgodę na DRS dostaje tu wprost auto z tyłu
  if (c.drs && !alone) {
    const zone = race.drs.zones.findIndex((_: unknown, k: number) => race.drs.covers(k, place));
    if (zone >= 0)
      base.drs.cars[0].grants[zone] = { granted: true, gap: c.gap, reason: '', used: false, lap: cars[0].lap };
  }
  const saved = {
    ...base,
    step: lead,
    phase: 'racing',
    cars,
    trails: pick.map((s) => s.trails[0]),
    drivers: pick.map((s) => s.drivers[0]),
    leads: cars.map((a) => cars.map((b) => (a.distance > b.distance ? 1 : 0))),
  };
  return Race.load(config, saved);
}

/** Zamiast kierowcy steruje pedałami skrypt: krótki, mocny impuls hamulca albo stojące auto. */
function script(race: any, c: Case): void {
  if (c.kind !== 'impuls' && c.kind !== 'przeszkoda') return;
  const plan = race.plan.bind(race);
  const zone = zones[c.zone];
  const start = race.time;
  race.plan = (seen: any[], place: number, i: number, clock: any) => {
    const move = plan(seen, place, i, clock);
    const car = race.cars[i];
    if (car.driverId !== 'lem') return move;
    if (c.kind === 'przeszkoda')
      return { ...move, distance: car.distance, speed: 0, acceleration: 0, lateralSpeed: 0, lateral: car.lateral };
    // 0,6 s pełnego hamowania na 0,9 s przed punktem, w którym sam by zahamował
    const t = race.time - start - ((c.drs ? BEFORE_DRS : BEFORE) - 0.9);
    if (t < 0 || t > 0.6 || car.distance > L + zone.turnIn) return move;
    const next = press(-99, car.speed, car.acceleration, limits(car.speed, 0, TEMPO[c.his], 0));
    return { ...move, ...next, distance: car.distance + ((car.speed + next.speed) / 2) * DT };
  };
}

export function run(c: Case, alone = false): Result {
  const zone = zones[c.zone];
  const race = stage(c, alone);
  const line = L + zone.exit + 100;
  if (c.kind === 'przeszkoda' && !alone) {
    const car = race.car('lem');
    Object.assign(car, { distance: L + zone.brake + 60, speed: 0, acceleration: 0 });
    const trail = race.runtime[1].trail;
    trail.splice(0, trail.length, ...trail.map(() => ({ distance: car.distance, speed: 0, acceleration: 0 })));
  }
  if (!alone) script(race, c);
  if (c.kind === 'obrona Q' && !alone) race.submit({ type: 'defend', step: race.step, driverId: 'lem' });
  const driver = race.runtime[0].driver;
  const follow = driver.follow;
  let heard: number | null = null;
  driver.follow = function (...args: any[]) {
    const a = follow.apply(this, args);
    if (a !== null && (heard === null || a < heard)) heard = a;
    return a;
  };
  // ta sama decyzja, gdyby nikogo nie było z przodu: własny limit zakrętu i pedałów
  const think = driver.think;
  let own = 0;
  driver.think = function (...args: any[]) {
    const memory = this.save();
    heard = null;
    const move = think.apply(this, args);
    const [after, reports, mistake, kept] = [this.save(), this.reports, this.mistake, heard];
    this.load(memory);
    const real = this.follow;
    this.follow = () => null;
    own = think.apply(this, args).acceleration;
    this.follow = real;
    this.load(after);
    this.reports = reports;
    this.mistake = mistake;
    heard = kept;
    return move;
  };
  const rows: Row[] = [];
  const start = race.time;
  let [time, lead] = [NaN, NaN];
  const cross = (before: number, now: number): number =>
    race.time - DT - start + ((line - before) / (now - before)) * DT;
  let contacts = 0;
  for (let k = 0; k < 60 * 25 && !(time > 0 && (alone || lead > 0 || c.kind === 'przeszkoda')); k++) {
    const before = race.cars.map((x: any) => x.distance);
    const other = race.cars[1];
    const old = race.runtime[1]?.trail[Math.min(race.runtime[1].trail.length - 1, 9)];
    race.advance();
    const me = race.cars[0];
    if (before[0] < line && me.distance >= line) time = cross(before[0], me.distance);
    if (other && before[1] < line && other.distance >= line) lead = cross(before[1], other.distance);
    const touched = race.cars[0].contacts > contacts;
    contacts = race.cars[0].contacts;
    rows.push({
      t: race.time - start,
      d: me.distance - L,
      v: me.speed,
      a: me.acceleration,
      lat: me.lateral,
      mode: me.mode,
      lane: me.lane,
      d1: other ? other.distance - L : NaN,
      v1: other?.speed ?? NaN,
      a1: other?.acceleration ?? NaN,
      vOld: old?.speed ?? NaN,
      aOld: old?.acceleration ?? NaN,
      lat1: other?.lateral ?? NaN,
      body: other ? other.distance - me.distance - CAR.length : NaN,
      follow: heard,
      own,
      contact: touched,
    });
  }
  const near = rows.filter((r) => r.d < zone.exit + 100);
  const slowest = near.reduce((a, b) => (b.v < a.v ? b : a));
  const back = near.find((r) => r.t > 0.3 && r.d > zone.brake && r.a > 0.5);
  let flips = 0;
  let last = 0;
  for (const r of near) {
    const s = r.a > 0.5 ? 1 : r.a < -8 ? -1 : 0;
    if (s && last && s !== last) flips++;
    if (s) last = s;
  }
  // zagrożenie minęło: rywal już nie hamuje i jest miejsce, a auto z tyłu zwalnia mocniej, niż samo by chciało
  const threat = near.findIndex((r) => r.a1 < -8);
  const late = near.filter((r, i) => threat >= 0 && i > threat && r.a1 > -2 && r.body > 1.5 && r.a < r.own - 1);
  const wasted = late.length * DT;
  return {
    rows,
    time,
    lead,
    minBody: Math.min(...near.filter((r) => Math.abs(r.lat - r.lat1) < 2 && r.body > -CAR.length).map((r) => r.body)),
    apex: slowest.v,
    throttle: back?.t ?? NaN,
    contacts,
    wasted,
    flips,
    passed: time < lead,
  };
}

/** Najlepszy możliwy czas na linii: w każdym miejscu nie wcześniej niż rywal plus długość auta, a dalej tempem solo. */
export function best(c: Case, pair: Result, alone: Result, clear = 1.5): number {
  const line = zones[c.zone].exit + 100;
  const when = (rows: Row[], key: 'd' | 'd1', s: number): number => {
    const k = rows.findIndex((r) => r[key] >= s);
    if (k <= 0) return k === 0 ? rows[0]!.t : NaN;
    const [a, b] = [rows[k - 1]!, rows[k]!];
    return a.t + ((s - a[key]) / (b[key] - a[key])) * (b.t - a.t);
  };
  let out = alone.time;
  for (let s = pair.rows[0]!.d + 5; s < line; s += 5) {
    const his = when(pair.rows, 'd1', s + CAR.length + clear);
    if (his > 0) out = Math.max(out, his + alone.time - when(alone.rows, 'd', s));
  }
  return out;
}

if (import.meta.filename === process.argv[1]) {
  const n = (v: number, k = 2): string => (Number.isFinite(v) ? v.toFixed(k).replace('.', ',') : '–');
  const worn = (w?: number): string => (w === undefined ? 'z jazdy' : `${Math.round(w * 100)}%`);
  const out = option('--zapis');
  if (out) mkdirSync(out, { recursive: true });
  const corners = zones.map((z: any, i: number) => ({ i, name: z.name }));
  const chosen = (option('--zakrety') ?? '0,' + (corners.length - 1)).split(',').map(Number);
  const kinds = (option('--proby') ?? 'zwykłe,impuls,obrona Q,za trzecim,przeszkoda').split(',') as Kind[];
  const tempos = (option('--tempa') ?? 'normal-normal')
    .split(',')
    .map((p) => p.split('-') as [Case['mine'], Case['his']]);
  // --opony 1-0.15,0.15-1: kondycja moich opon i opon rywala
  const wears = (option('--opony') ?? '')
    .split(',')
    .map((p) => p.split('-').map((x) => (x ? Number(x) : undefined)) as [number?, number?]);
  console.log(
    '| Zakręt | Próba | Tempo moje, rywala | Opony moje, rywala | Odstęp | Solo | Rywal | Ja | Najlepszy możliwy | Zbędna strata | Odstęp zderzaków min. | Najwolniej km/h (solo) | Gaz po (solo) | Hamowanie po ustaniu zagrożenia | Gaz i hamulec na zmianę | Kontakty | Przed rywalem |',
  );
  console.log('|' + ' --- |'.repeat(17));
  for (const z of chosen)
    for (const [mine, his] of tempos)
      for (const [myWear, hisWear] of wears)
        for (const kind of kinds)
          for (const gap of (option('--odstepy') ?? '0.2,0.4,0.7').split(',').map(Number)) {
            const c: Case = { kind, zone: z, gap, mine, his, drs: process.argv.includes('--drs'), myWear, hisWear };
            const alone = run(c, true);
            const pair = run(c);
            const ideal = kind === 'przeszkoda' ? NaN : best(c, pair, alone);
            console.log(
              `| ${zones[z].name} | ${kind} | ${mine}, ${his} | ${worn(myWear)}, ${worn(hisWear)} | ${n(gap, 1)} | ${n(alone.time)} | ${n(pair.lead)} | ${n(pair.time)} | ${n(ideal)} | ${n(pair.time - ideal)} | ${n(pair.minBody, 1)} | ${n(pair.apex * 3.6, 0)} (${n(alone.apex * 3.6, 0)}) | ${n(pair.throttle)} (${n(alone.throttle)}) | ${n(pair.wasted)} | ${pair.flips} (${alone.flips}) | ${pair.contacts} | ${pair.passed ? 'tak' : ''} |`,
            );
            if (out)
              writeFileSync(
                `${out}/${z}-${kind.replaceAll(' ', '-')}-${mine}-${his}-${gap}${myWear === undefined ? '' : `-${myWear}-${hisWear}`}.json`,
                JSON.stringify({ c, alone, pair }),
              );
          }
}
