/**
 * Porównanie strategii gracza w pełnym wyścigu: prawdziwe polecenia tempa i BOX, cały przejazd przez aleję, walka
 * o miejsca, pęknięcia opon, VSC i Safety Car. Każda strategia dostaje te same zestawy startowe i tych samych rywali,
 * a badane auto zmienia pole startowe z zestawu na zestaw. Wszystkie auta mają równe osiągi.
 * Uruchomienie: npm run strategie -- [tor] [wspolny|wolny] [zwykli|obrona] [zestawów] [okrążeń] [strategie po przecinku]
 * wspolny: wszyscy M i zjazd po 5. okrążeniu po M, więc widać sam wpływ tempa; wolny: strategia wybiera okrążenie i opony
 * POLA=4 rozgrywa każdy zestaw kolejno ze wszystkich czterech pól (inaczej pole zmienia się razem z zestawem),
 * PIERWSZY=n zaczyna od innego zestawu, ZAPIS=plik dopisuje wynik każdego wyścigu jako linię JSON.
 */
import { weather } from './pogoda.ts';
import { appendFileSync } from 'node:fs';
import { tyreForecast } from '../src/sim/forecast.ts';
import { TYRES, type Compound, type Tempo } from '../src/sim/params.ts';
import { mustStop, stopWindow, suggested } from '../src/sim/pit/advice.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { Race } from '../src/sim/race.ts';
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
}
interface Strategy {
  readonly name: string;
  readonly tempo: (seen: Seen) => Tempo;
  /** Czy zjechać na końcu tego okrążenia, pytane krótko przed ostatnią chwilą. Bez tego zjazd wynika z samych opon. */
  readonly box?: (seen: Seen) => boolean;
  /** Gracz słucha inżyniera: tempo na co dzień, a resztę decyzji podpowiada radio. */
  readonly listens?: Tempo;
}

const heat = ({ car }: Seen): number => car.tyres.temperature - TYRES.compounds[car.tyres.compound].hot;
/** Atak, dopóki opony się nie przegrzewają, i odpoczynek, aż ostygną. */
const cool = (seen: Seen): Tempo => {
  if (heat(seen) > -1) return seen.car.tempo === 'attack' ? 'normal' : seen.car.tempo;
  return heat(seen) < -6 ? 'attack' : seen.car.tempo;
};
/** Zapas opon do zjazdu albo mety w danym tempie (okrążenia). */
const spare = (seen: Seen, tempo: Tempo): number => {
  const due = seen.stops || LAPS < 6 ? seen.toGo : Math.min(seen.toGo, 5 - (LAPS - seen.toGo));
  return seen.laps[tempo] - due;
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
}

/** Zestaw startowy numer set: plany rywali na każdym polu. Nie zależy od strategii ani od pola badanego auta. */
function startSet(set: number, slot: number) {
  let seed = (set + FIRST) * 7919 + 17;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const length = trackId === 'monaco' ? 3337 : 5793;
  const boxes = [0, 1, 4, 7];
  return {
    config: {
      ...weather,
      trackId,
      laps: LAPS,
      seed: 1000 + set + FIRST,
      grid: Array.from({ length: 4 }, (_, i) => {
        const base = { slot: i, pace: 1, tempo: 'normal' as Tempo, tyres: 'M' as Compound, box: boxes[i]! };
        // losowane także dla badanego pola, żeby rywale z sąsiednich pól nie zależeli od jego numeru
        const tempos = Array.from({ length: LAPS }, (_, k) => ({
          from: (k + random()) * length,
          tempo: (['save', 'normal', 'normal', 'attack'] as const)[Math.floor(random() * 4)]!,
        }));
        const late = random() < 0.5;
        const defends = rivals === 'obrona' || random() < 0.4;
        if (i === slot) return { ...base, driverId: ME };
        const lap = plan === 'wspolny' ? 5 : late ? 6 : 5;
        const compound = plan === 'wspolny' ? ('M' as const) : late ? ('S' as const) : ('H' as const);
        const stops = LAPS >= 6 ? [{ lap, compound }] : [];
        return { ...base, driverId: `r${i}`, rival: { tempos, defends, stops } };
      }),
    },
  };
}

function run(key: string, set: number, slot: number): Outcome {
  const { name, tempo, box, listens } = STRATEGIES[key]!;
  const { config } = startSet(set, slot);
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
      };
      if (!car.pit && seen.ahead < 1) stuck += LOOK / 60;
      if (!car.pit && !race.control?.neutral && race.time - car.heldAt < LOOK / 60) blocked += LOOK / 60;
      if (race.control?.neutral) neutral += LOOK / 60;
      const wanted = player ? car.tempo : tempo(seen);
      if (player && race.time < 1) player.set(listens);
      if (wanted !== car.tempo) race.submit({ type: 'tempo', step: race.step, driverId: ME, tempo: wanted });
      const left = pits ? pits.entryOn(car.lap) - pits.lane.decide - car.distance : 0;
      if (
        pits &&
        (!player || plan === 'wspolny') &&
        !car.pit &&
        !car.box &&
        !car.burst &&
        left > 0 &&
        left < 260 &&
        car.lap < LAPS
      ) {
        const call = (compound: Compound): void =>
          race.submit({ type: 'pit', step: race.step, driverId: ME, compound, lap: car.lap });
        if (plan === 'wspolny') {
          if (car.lap === 5 && LAPS >= 6) call('M');
        } else {
          // zalecane okno z ekranu: od jego początku decyduje strategia, a gdy opony nie wytrzymają, nie ma wyboru
          const window = stopWindow(track, LAPS, car, seen.laps[wanted], seen.laps.save);
          const open = window !== null && car.lap >= window[0];
          const must = window !== null && mustStop(track, LAPS, car, wanted);
          if (must || (open && (box?.(seen) ?? true))) call(suggested(track, LAPS - car.lap, wanted));
        }
      }
    }
    race.advance();
    for (; seenEvents < race.events.length; seenEvents++) {
      const e = race.events[seenEvents]!;
      if (e.kind === 'pass' && e.driverId === ME) passes++;
      if (e.kind === 'pass' && e.rivalId === ME) lost++;
      if (e.kind === 'burst' && e.driverId === ME) burst++;
    }
  }
  const place = race.order().indexOf(car) + 1;
  const stops = car.pits.map((p) => `${p.lap}${p.compound}`).join('+');
  const time = car.out ? null : car.finishTime! + car.penalty;
  const result = {
    set,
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
  if (process.env.ZAPIS)
    appendFileSync(
      process.env.ZAPIS,
      JSON.stringify({ track: trackId, plan, rivals, laps: LAPS, key, ...result }) + '\n',
    );
  return { strategy: name, ...result };
}

const n = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const keys = only ? only.split(',') : Object.keys(STRATEGIES);
console.log(
  `${trackId}, ${LAPS} okr., ${plan === 'wspolny' ? 'wspólny plan postoju (M, zjazd po 5. okr., M)' : 'dowolny postój'}, ` +
    `rywale: ${rivals}, ${SETS} zestawów startowych${FIELDS > 1 ? ` z każdego z ${FIELDS} pól` : ''}`,
);
console.log(
  '| strategia | średnie miejsce | zmiana do startu | wygrane | odpadł | pęknięcia | postoje | mediana czasu mety | za autem < 1 s | hamowany przez auto | wyprzedził / stracił |',
);
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const key of keys) {
  const all = Array.from({ length: SETS * FIELDS }, (_, k) =>
    FIELDS > 1 ? run(key, Math.floor(k / FIELDS), k % FIELDS) : run(key, k, k % 4),
  );
  const mean = (of: (o: Outcome) => number): number => all.reduce((sum, o) => sum + of(o), 0) / all.length;
  // mediana tylko z ukończonych: czas auta, które odpadło, nie istnieje
  const times = all.flatMap((o) => (o.time === null ? [] : [o.time])).sort((a, b) => a - b);
  const kinds = new Map<string, number>();
  for (const o of all) kinds.set(o.stops || 'brak', (kinds.get(o.stops || 'brak') ?? 0) + 1);
  const stops = [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const change = mean((o) => o.slot - o.place);
  console.log(
    `| ${all[0]!.strategy} | ${n(
      mean((o) => o.place),
      2,
    )} | ${change > 0 ? '+' : ''}${n(change, 2)} | ${all.filter((o) => o.place === 1).length} | ` +
      `${all.filter((o) => o.out).length} | ${all.reduce((s, o) => s + o.burst, 0)} | ` +
      `${stops.map(([k, v]) => `${k} (${v})`).join(', ')} | ${times.length ? n(times[times.length >> 1]!) : 'brak'} s | ` +
      `${n(
        mean((o) => o.stuck),
        0,
      )} s | ${n(
        mean((o) => o.blocked),
        0,
      )} s | ${n(mean((o) => o.passes))} / ${n(mean((o) => o.lost))} |`,
  );
}
