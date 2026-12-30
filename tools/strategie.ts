/**
 * Porównanie strategii gracza w pełnym wyścigu: prawdziwe polecenia tempa i BOX, cały przejazd przez aleję, walka
 * o miejsca, pęknięcia opon, VSC i Safety Car. Każda strategia dostaje te same zestawy startowe i tych samych rywali,
 * a badane auto zmienia pole startowe z zestawu na zestaw. Wszystkie pięć aut ma równe osiągi.
 * Uruchomienie: npm run strategie -- [tor] [wspolny|wolny] [zwykli|obrona] [zestawów] [okrążeń] [strategie po przecinku]
 * wspolny: wszyscy ruszają na pośrednich i mają ten sam, najlepszy dla nich plan zjazdów, więc widać sam wpływ tempa;
 * wolny: rywale mają różne, prawie równe plany, tak jak w grze, a badane auto zjeżdża według planu z ekranu strategii
 * POLA=5 rozgrywa każdy zestaw kolejno ze wszystkich pięciu pól (inaczej pole zmienia się razem z zestawem),
 * PIERWSZY=n zaczyna od innego zestawu, WYPADEK=1 dodaje wypadek jednego z rywali w połowie dystansu.
 * ZAPIS=plik dopisuje wynik każdego wyścigu jako linię JSON, a powtórzone polecenie dolicza tylko brakujące.
 */
import { rain, weather } from './pogoda.ts';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { zoneAhead } from '../src/sim/corners.ts';
import { tyreForecast } from '../src/sim/forecast.ts';
import { TYRES, type Compound, type Tempo } from '../src/sim/params.ts';
import { mustStop, stopWindow, suggested } from '../src/sim/pit/advice.ts';
import { outlook, plansFrom, startPlans } from '../src/sim/pit/plan.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { Race } from '../src/sim/race.ts';
import { getTrack } from '../src/sim/track.ts';
import type { CarState } from '../src/sim/types.ts';
import { Player } from './gracz.ts';

const [trackId = 'monza', plan = 'wspolny', rivals = 'zwykli', setsText = '20', lapsText = '10', only = ''] =
  process.argv.slice(2);
const SETS = Number(setsText);
const LAPS = Number(lapsText);
const FIRST = Number(process.env.PIERWSZY ?? 0);
const FIELDS = Number(process.env.POLA ?? 1);
/** Gracz patrzy na ekran i decyduje co pół sekundy, a nie w każdym kroku. */
const LOOK = 30;
const ME = 'd-ja';

/** Wszystko, co widzi gracz: stan opon z prognozą, odstępy i okrążenie. */
interface Seen {
  readonly race: Race;
  readonly car: CarState;
  readonly toGo: number;
  readonly laps: Readonly<Record<Tempo, number>>;
  /** Sekundy do auta z przodu i z tyłu, nieskończoność bez rywala. */
  readonly ahead: number;
  readonly behind: number;
  readonly stops: number;
  /** Sekundy do najbliższego hamowania. */
  readonly toBrake: number;
}
interface Strategy {
  readonly name: string;
  readonly tempo: (seen: Seen) => Tempo;
  /** Czy zjechać na końcu tego okrążenia, pytane krótko przed ostatnią chwilą. Bez tego zjazd wynika z samych opon. */
  readonly box?: (seen: Seen) => boolean;
  /** Gracz słucha inżyniera: tempo na co dzień, a resztę decyzji podpowiada radio. */
  readonly listens?: Tempo;
  /** Obrona wewnętrznej (Q) tak często, jak pozwalają przepisy. */
  readonly defends?: boolean;
  /** Kiedy nacisnąć Boost. Bez tego gracz go nie używa. */
  readonly boost?: (seen: Seen) => boolean;
  /** Wybór planu opon na cały wyścig: najszybszy z tyloma postojami. Bez tego najszybszy ze wszystkich. */
  readonly stops?: number;
  /** O ile okrążeń przesunąć pierwszy zjazd względem planu: ujemne to podcięcie. */
  readonly shift?: number;
}

const heat = ({ car }: Seen): number => car.tyres.temperature - TYRES.compounds[car.tyres.compound].hot;
/** Atak, dopóki opony się nie przegrzewają, i odpoczynek, aż ostygną. */
const cool = (seen: Seen): Tempo => {
  if (heat(seen) > -1) return seen.car.tempo === 'attack' ? 'normal' : seen.car.tempo;
  return heat(seen) < -6 ? 'attack' : seen.car.tempo;
};
/** Zapas opon do zjazdu albo mety w danym tempie (okrążenia). */
const spare = (seen: Seen, tempo: Tempo): number => {
  const { box, lap } = seen.car;
  const plan = box ? null : outlook(seen.race.track, LAPS, { ...seen.car, distance: Math.max(0, seen.car.distance) });
  const stop = box?.lap ?? plan?.stops[0]?.lap;
  return seen.laps[tempo] - (stop && stop >= lap ? stop - (LAPS - seen.toGo) : seen.toGo);
};

/** Odpoczynek za rywalem: po 8 s jazdy bliżej niż sekundę za nim, raz na komplet opon. Potem Normalnie albo atak. */
function rest(laps: number, strike = false): (seen: Seen) => Tempo {
  return ({ race, car, ahead, toGo }) => {
    let own = resting.get(race);
    if (!own || own.set !== car.tyres.set) resting.set(race, (own = { set: car.tyres.set, close: 0, from: null }));
    own.close = ahead < 1 ? own.close + LOOK / 60 : 0;
    const done = LAPS - toGo;
    if (own.from === null && own.close > 8 && done > 1) own.from = done;
    if (own.from === null) return 'normal';
    if (done < own.from + laps) return 'save';
    return strike && done < own.from + laps * 2 ? 'attack' : 'normal';
  };
}
const resting = new WeakMap<Race, { set: number; close: number; from: number | null }>();

export const STRATEGIES: Readonly<Record<string, Strategy>> = {
  atak: { name: 'stały Atakuj', tempo: () => 'attack' },
  normalnie: { name: 'stałe Normalnie', tempo: () => 'normal' },
  oszczedzaj: {
    name: 'Oszczędzaj, na dwóch ostatnich Atakuj',
    tempo: ({ toGo }) => (toGo <= 2 ? 'attack' : 'save'),
  },
  temperatura: { name: 'Atakuj, aż opony się zagrzeją', tempo: cool },
  ruch: {
    name: 'według sytuacji na torze',
    // z bliska atak, w pustym miejscu Normalnie, a w korku bez szans na wyprzedzenie odpoczynek opon
    tempo: (seen) => {
      if (spare(seen, 'attack') < 0.1 && spare(seen, 'normal') < 0.1) return 'save';
      const chance = seen.ahead < 1.1 || seen.behind < 0.7 || seen.toGo < 1.5;
      return chance && spare(seen, 'attack') > 0.1 ? cool(seen) : 'normal';
    },
    // gdy wyjazd wypada blisko innego auta, a opony wytrzymają, zostaje jeszcze jedno okrążenie
    box: ({ race, car, laps }) => {
      const f = pitForecast(race, car.driverId);
      const crowd = f?.near && f.near.gap > -0.4 && f.near.gap < 1.5;
      return !(crowd && laps[car.tempo] > 1.35);
    },
  },
  // jedno tempo i jedno kliknięcie po radzie inżyniera, czyli tak, jak może grać początkujący
  rady: { name: 'Normalnie i rady inżyniera', tempo: () => 'normal', listens: 'normal' },
  'rady-atak': { name: 'Atakuj i rady inżyniera', tempo: () => 'attack', listens: 'attack' },
  // to samo co Normalnie, tylko w korku raz na postój odpoczynek przez pół albo całe okrążenie
  'korek-pol': { name: 'Normalnie, w korku pół okrążenia Oszczędzaj', tempo: rest(0.5) },
  'korek-cale': { name: 'Normalnie, w korku okrążenie Oszczędzaj', tempo: rest(1) },
  'korek-atak': { name: 'Normalnie, w korku okrążenie Oszczędzaj, potem Atakuj', tempo: rest(1, true) },
  // Atakuj tylko wtedy, gdy ktoś jest naprawdę blisko
  okna: {
    name: 'Atakuj tylko w walce',
    tempo: ({ ahead, behind, toGo }) => (ahead < 0.9 || behind < 0.5 || toGo < 1 ? 'attack' : 'normal'),
  },
  obrona: { name: 'Normalnie i Q przy każdej okazji', tempo: () => 'normal', defends: true },
  'atak-obrona': { name: 'Atakuj i Q przy każdej okazji', tempo: () => 'attack', defends: true },
  // sama chwila użycia Boosta, reszta jak w stałym Normalnie
  'boost-od-razu': { name: 'Normalnie, Boost gdy tylko wolno', tempo: () => 'normal', boost: () => true },
  'boost-atak': {
    name: 'Normalnie, Boost na prostej za rywalem',
    tempo: () => 'normal',
    boost: ({ ahead, toBrake }) => ahead < 0.8 && toBrake > 3,
  },
  'boost-obrona': {
    name: 'Normalnie, Boost przed rywalem',
    tempo: () => 'normal',
    boost: ({ behind, toBrake }) => behind < 0.6 && toBrake > 3,
  },
  'boost-koniec': {
    name: 'Normalnie, Boost na ostatnim okrążeniu',
    tempo: () => 'normal',
    boost: ({ toGo, toBrake }) => toGo < 1 && toBrake > 2.5,
  },
  // plany opon: każdy najszybszy dla swojej liczby postojów
  'plan-0': { name: 'Normalnie bez postoju', tempo: () => 'normal', stops: 0 },
  'plan-1': { name: 'Normalnie, jeden postój', tempo: () => 'normal', stops: 1 },
  'plan-2': { name: 'Normalnie, dwa postoje', tempo: () => 'normal', stops: 2 },
  'bez-oszczedzaj': {
    name: 'Oszczędzaj na twardych bez postoju',
    tempo: ({ laps, toGo }) => (laps.normal > toGo + 0.2 ? 'normal' : 'save'),
    stops: -1,
  },
  // ten sam plan, tylko zjazd wcześniej albo później
  wczesniej: { name: 'Normalnie, zjazd o 2 okrążenia wcześniej', tempo: () => 'normal', shift: -2 },
  pozniej: { name: 'Normalnie, zjazd o 2 okrążenia później', tempo: () => 'normal', shift: 2 },
  przelaczanie: {
    name: 'szybkie przełączanie Atakuj i Oszczędzaj',
    tempo: ({ race }) => (Math.floor(race.step / 90) % 2 ? 'attack' : 'save'),
  },
};

interface Outcome {
  readonly strategy: string;
  readonly set: number;
  readonly slot: number;
  readonly place: number;
  readonly out: boolean;
  readonly burst: number;
  readonly stops: string;
  readonly time: number | null;
  readonly stuck: number;
  /** Sekundy, w których auto z przodu naprawdę kazało zwolnić. Bliska jazda bywa też udanym atakiem. */
  readonly blocked: number;
  readonly passes: number;
  readonly lost: number;
  readonly neutral: number;
  readonly contacts: number;
  readonly penalty: number;
  /** Miejsce zaraz po każdym powrocie z alei. */
  readonly after: readonly number[];
  /** Kondycja opon i bateria na mecie. */
  readonly wear: number;
  readonly energy: number;
  /** Sekundy do zwycięzcy; zwycięzca ma 0. */
  readonly behind: number | null;
  readonly start: Compound;
}

const CARS = 5;
const LENGTH: Readonly<Record<string, number>> = { monza: 5793, monaco: 3337, spielberg: 4326 };
/** Zestaw startowy numer set: plany rywali na każdym polu. Nie zależy od strategii ani od pola badanego auta. */
function startSet(set: number, slot: number) {
  let seed = (set + FIRST) * 7919 + 17;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const length = LENGTH[trackId]!;
  const boxes = [0, 1, 4, 7, 3];
  const all = startPlans(getTrack(trackId, rain, LAPS), LAPS);
  const equal = plan === 'wspolny' ? all.filter((p) => rain || p.first === 'M').slice(0, 1) : fair(all);
  return {
    config: {
      ...weather,
      trackId,
      laps: LAPS,
      seed: 1000 + set + FIRST,
      ...(process.env.WYPADEK && { scenario: 'crash' as const }),
      grid: Array.from({ length: CARS }, (_, i) => {
        const base = { slot: i, pace: 1, tempo: 'normal' as Tempo, box: boxes[i]! };
        // losowane także dla badanego pola, żeby rywale z sąsiednich pól nie zależeli od jego numeru
        const tempos = Array.from({ length: LAPS }, (_, k) => ({
          from: (k + random()) * length,
          tempo: (['save', 'normal', 'normal', 'attack'] as const)[Math.floor(random() * 4)]!,
        }));
        const own = equal[Math.floor(random() * equal.length)];
        const defends = rivals === 'obrona' || random() < 0.4;
        const tyres: Compound = own?.first ?? 'M';
        if (i === slot) return { ...base, tyres, driverId: ME };
        return { ...base, tyres, driverId: `r${i}`, rival: { tempos, defends, stops: own?.stops ?? [] } };
      }),
    },
  };
}
/** Plany prawie równe najszybszemu, z dwiema mieszankami w suchym wyścigu: takie same mają rywale w grze (src/sim/setup.ts). */
function fair(all: ReturnType<typeof startPlans>): ReturnType<typeof startPlans> {
  const mixed = all.filter((p) => rain || !p.stops.length || p.stops.some((s) => s.compound !== p.first));
  return mixed.filter((p) => p.time <= mixed[0]!.time * 1.0008 + 2);
}

/** Najbliższy zjazd z najszybszego planu dla auta w tej chwili. count: dokładnie tyle zjazdów, o ile to możliwe. */
function plannedStop(race: Race, car: CarState, most = 2, count: number | null = null) {
  const now = { ...car, distance: Math.max(0, car.distance) };
  const all = plansFrom(race.track, LAPS, now, 'normal', most);
  return (all.find((p) => count === null || p.stops.length === count) ?? all[0])?.stops[0] ?? null;
}

function run(key: string, set: number, slot: number): Outcome {
  const { name, tempo, box, listens, defends, boost, stops: wantedStops, shift = 0 } = STRATEGIES[key]!;
  const { config } = startSet(set, slot);
  // w dowolnym planie badany gracz sam wybiera opony na start, tak jak na ekranie pól startowych
  const all = startPlans(getTrack(trackId, rain, LAPS), LAPS);
  const mine = wantedStops === undefined ? all[0] : all.find((p) => p.stops.length === wantedStops);
  const start: Compound = rain ? 'W' : wantedStops === -1 ? 'H' : plan === 'wspolny' ? 'M' : (mine?.first ?? 'H');
  config.grid[slot] = { ...config.grid[slot]!, tyres: start };
  const after: number[] = [];
  let contacts = 0;
  const race = new Race(config);
  const car = race.car(ME);
  const { pits, track } = race;
  const player = listens && new Player(race, ME, listens);
  let [stuck, blocked, passes, lost, burst, neutral, seenEvents] = [0, 0, 0, 0, 0, 0, 0];
  while (!race.over) {
    player?.look();
    if (race.step % LOOK === 0 && car.finishTime === null && !car.out && race.phase === 'racing') {
      const order = race.order();
      const at = order.indexOf(car);
      const gap = (other: CarState | undefined): number =>
        other && !other.out && !other.pit
          ? Math.abs(other.distance - car.distance) / Math.max(car.speed, 10)
          : Infinity;
      const seen: Seen = {
        ...{ race, car, toGo: LAPS - Math.max(0, car.distance) / track.length, laps: tyreForecast(track, car) },
        ...{ ahead: gap(order[at - 1]), behind: gap(order[at + 1]), stops: car.pits.length },
        toBrake: zoneAhead(track, car.distance).toBrake / Math.max(car.speed, 15),
      };
      if (!car.pit && seen.ahead < 1) stuck += LOOK / 60;
      if (!car.pit && !race.control?.neutral && race.time - car.heldAt < LOOK / 60) blocked += LOOK / 60;
      if (race.control?.neutral) neutral += LOOK / 60;
      const wanted = player ? car.tempo : tempo(seen);
      if (player && race.time < 1) player.set(listens);
      if (wanted !== car.tempo) race.submit({ type: 'tempo', step: race.step, driverId: ME, tempo: wanted });
      if (defends && race.defenceAdvice(ME)?.allowed) race.submit({ type: 'defend', step: race.step, driverId: ME });
      if (boost?.(seen) && race.boostAdvice(ME).allowed) race.submit({ type: 'boost', step: race.step, driverId: ME });
      const left = pits ? pits.entryOn(car.lap) - pits.lane.decide - car.distance : 0;
      if (pits && !player && !car.pit && !car.box && !car.burst && left > 0 && left < 260 && car.lap < LAPS) {
        const call = (compound: Compound): void =>
          race.submit({ type: 'pit', step: race.step, driverId: ME, compound, lap: car.lap });
        // plan z ekranu strategii, liczony od nowa po każdym zjeździe
        const most = wantedStops === undefined ? undefined : Math.max(0, wantedStops - car.pits.length);
        const first = car.pits.length === 0 ? shift : 0;
        const next =
          most === undefined || most > 0 ? plannedStop(race, car, most, wantedStops === undefined ? null : most) : null;
        const window = stopWindow(track, LAPS, car, seen.laps[wanted], seen.laps.save, next?.lap ?? null);
        const must = window !== null && wantedStops !== -1 && mustStop(track, LAPS, car, wanted);
        const due = next !== null && car.lap >= next.lap + first;
        if (must || (due && (box?.(seen) ?? true)))
          call(next && !must ? next.compound : suggested(track, LAPS - car.lap, 'normal'));
      }
    }
    race.advance();
    for (; seenEvents < race.events.length; seenEvents++) {
      const e = race.events[seenEvents]!;
      if (e.kind === 'pass' && e.driverId === ME) passes++;
      if (e.kind === 'pass' && e.rivalId === ME) lost++;
      if (e.kind === 'burst' && e.driverId === ME) burst++;
      if (e.kind === 'contact' && (e.driverId === ME || e.rivalId === ME)) contacts++;
      if (e.kind === 'pit-exit' && e.driverId === ME) after.push(race.order().indexOf(car) + 1);
    }
  }
  const place = race.order().indexOf(car) + 1;
  const stops = car.pits.map((p) => `${p.lap}${p.compound}`).join('+');
  const time = car.out ? null : car.finishTime! + car.penalty;
  const best = Math.min(
    ...race.cars.flatMap((c) => (c.out || c.finishTime === null ? [] : [c.finishTime + c.penalty])),
  );
  const result = {
    ...{ contacts, penalty: car.penalty, after, wear: +car.tyres.wear.toFixed(3), energy: +car.energy.toFixed(3) },
    ...{ behind: time === null ? null : +(time - best).toFixed(3), start },
    set: set + FIRST,
    slot: slot + 1,
    place,
    out: car.out !== null,
    burst,
    stops,
    time,
    stuck,
    blocked,
    passes,
    lost,
    neutral,
  };
  return { strategy: name, ...result };
}

const file = process.env.ZAPIS;
const idOf = (key: string, set: number, slot: number): string =>
  [trackId, rain ? 'ulewa' : 'sucho', plan, rivals, LAPS, process.env.WYPADEK ? 'wypadek' : '-', key, set, slot].join(
    ' ',
  );
type Line = Outcome & { readonly id: string; readonly key: string };
type Job = readonly [key: string, set: number, slot: number];
const n = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');

/** Średnia i połowa 95-procentowego przedziału ufności, liczona zestawami, bo wyścigi z jednego zestawu są podobne. */
function spread(all: readonly Outcome[], of: (o: Outcome) => number): readonly [number, number] {
  const sets = [...new Set(all.map((o) => o.set))].map((s) => {
    const own = all.filter((o) => o.set === s);
    return own.reduce((sum, o) => sum + of(o), 0) / own.length;
  });
  const mean = sets.reduce((a, b) => a + b, 0) / sets.length;
  const variance = sets.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, sets.length - 1);
  return [mean, 1.96 * Math.sqrt(variance / sets.length)];
}

function report(keys: readonly string[], lines: readonly Line[]): void {
  console.log(
    `${trackId}, ${rain ? 'ulewa' : 'sucho'}, ${LAPS} okr., ${plan === 'wspolny' ? 'wspólny plan opon' : 'własny plan opon'}, ` +
      `rywale: ${rivals}, ${SETS} zestawów startowych${FIELDS > 1 ? ` z każdego z ${FIELDS} pól` : ''}`,
  );
  console.log(
    '| strategia | średnie miejsce (±95%) | zmiana do startu | wygrane | odpadł | pęknięcia | postoje | za zwycięzcą, mediana | kary | kontakty | hamowany przez auto | wyprzedził / stracił |',
  );
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const key of keys) {
    const all = lines.filter((l) => l.key === key);
    if (!all.length) continue;
    const mean = (of: (o: Outcome) => number): number => all.reduce((sum, o) => sum + of(o), 0) / all.length;
    const sum = (of: (o: Outcome) => number): number => all.reduce((total, o) => total + of(o), 0);
    // mediana tylko z ukończonych: strata auta, które odpadło, nie istnieje
    const gaps = all.flatMap((o) => (o.behind === null ? [] : [o.behind])).sort((a, b) => a - b);
    const kinds = new Map<string, number>();
    for (const o of all)
      kinds.set(`${o.start} ${o.stops || 'bez'}`, (kinds.get(`${o.start} ${o.stops || 'bez'}`) ?? 0) + 1);
    const stops = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 2);
    const [place, error] = spread(all, (o) => o.place);
    const change = mean((o) => o.slot - o.place);
    const cells = [
      `${STRATEGIES[key]!.name}`,
      `${n(place, 2)} ± ${n(error, 2)}`,
      `${change > 0 ? '+' : ''}${n(change, 2)}`,
      `${all.filter((o) => o.place === 1).length} z ${all.length}`,
      all.filter((o) => o.out).length,
      sum((o) => o.burst),
      stops.map(([k, v]) => `${k} (${v})`).join(', '),
      gaps.length ? `${n(gaps[gaps.length >> 1]!)} s` : 'brak',
      `${n(
        sum((o) => o.penalty),
        0,
      )} s`,
      sum((o) => o.contacts),
      `${n(
        mean((o) => o.blocked),
        0,
      )} s`,
      `${n(mean((o) => o.passes))} / ${n(mean((o) => o.lost))}`,
    ];
    console.log(`| ${cells.join(' | ')} |`);
  }
}

if (!isMainThread) {
  parentPort!.on('message', ([key, set, slot]: Job) =>
    parentPort!.postMessage({ id: idOf(key, set + FIRST, slot), key, ...run(key, set, slot) }),
  );
} else {
  const keys = only ? only.split(',') : Object.keys(STRATEGIES);
  const known = new Map<string, Line>();
  if (file && existsSync(file))
    for (const text of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
      const line = JSON.parse(text) as Line;
      known.set(line.id, line);
    }
  const jobs: Job[] = Array.from({ length: SETS * FIELDS }, (_, k) => k).flatMap((k) =>
    keys.map((key): Job => (FIELDS > 1 ? [key, Math.floor(k / FIELDS), k % FIELDS] : [key, k, k % CARS])),
  );
  const wanted = jobs.map(([key, set, slot]) => idOf(key, set + FIRST, slot));
  const queue = jobs.filter((_, i) => !known.has(wanted[i]!));
  await Promise.all(
    Array.from(
      { length: Math.min(availableParallelism(), queue.length) },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2) });
          const next = (): void => {
            const job = queue.shift();
            if (job) worker.postMessage(job);
            else void worker.terminate().then(() => resolve());
          };
          worker.on('message', (line: Line) => {
            known.set(line.id, line);
            if (file) appendFileSync(file, `${JSON.stringify(line)}\n`);
            next();
          });
          worker.on('error', reject);
          next();
        }),
    ),
  );
  report(
    keys,
    wanted.flatMap((id) => known.get(id) ?? []),
  );
}
