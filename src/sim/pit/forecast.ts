/**
 * Prognoza postoju dla gracza: ile sekund zabierze zjazd, na które miejsce i blisko kogo auto wróci. Tylko czyta stan
 * wyścigu. Liczy tak samo jak symulacja (ten sam ogranicznik, te same osiągi), a przyszłe tempo rywali jest przybliżone.
 */
import { scaled } from '../motion.ts';
import { NEUTRAL } from '../params.ts';
import { roadTempo } from '../profile.ts';
import type { Race } from '../race.ts';
import type { PassKind } from '../../rules/stewards.ts';
import { FIA } from '../../rules/fia2025.ts';
import { mod } from '../track.ts';
import type { CarState } from '../types.ts';
import { lapClock, secondsBetween } from './clock.ts';
import { wingBroken } from '../damage.ts';
import { usualService, wingTime } from './crew.ts';
import { wingGain } from './repair.ts';
import { PIT } from './params.ts';

export interface PitForecast {
  /** Na końcu którego okrążenia auto zjedzie, jeśli gracz wezwie je teraz albo już wezwał. */
  readonly lap: number;
  /** Czy to okrążenie jest jeszcze możliwe w tym wyścigu. */
  readonly possible: boolean;
  /** Sekundy do ostatniej chwili na wezwanie na bieżącym okrążeniu; null, gdy już minęła. */
  readonly toDecide: number | null;
  /** Sekundy do ostatniej chwili na zmianę albo odwołanie; null bez wezwania albo gdy już minęła. */
  readonly toCommit: number | null;
  /** Sekundy do wjazdu do alei. */
  readonly toEntry: number;
  readonly service: number;
  readonly penalty: number;
  /** Wymiana przedniego skrzydła (s): 0, gdy nie jest potrzebna albo gracz z niej zrezygnował. */
  readonly repair: number;
  /** Czekanie, aż stanowisko zwolni drugie auto zespołu. */
  readonly queue: number;
  /** Cała szacowana strata względem jazdy torem. */
  readonly loss: number;
  /** Najlepsze i najgorsze spodziewane miejsce po wyjeździe. */
  readonly best: number;
  readonly worst: number;
  /** Rywal, który na wyjeździe będzie najbliżej, i różnica w sekundach: dodatnia, gdy będzie z przodu. */
  readonly near: { readonly driverId: string; readonly gap: number } | null;
  /** Na wyjeździe będzie blisko kilka aut, więc dokładne miejsce jest niepewne. */
  readonly group: boolean;
  /** Zjazd wypadnie podczas neutralizacji: reszta jedzie wolniej, więc postój kosztuje mniej. */
  readonly cheap: boolean;
  /** Prognoza dotyczy zjazdu po karę, a nie po opony. */
  readonly pass: PassKind | null;
}

/** O tyle sekund prognoza może się pomylić na korzyść i na niekorzyść. */
const LUCK = 0.6;
const TROUBLE = 1.2;
/** Rywal bliżej niż tyle sekund na wyjeździe to już sąsiad. */
const CLOSE = 1.5;
/** Zjazd ze stanowiska i wjazd następnego auta na to samo miejsce. */
const CHANGEOVER = 2.6;

/** wing: wybór gracza przed wezwaniem auta; bez niego decyduje rachunek, tak samo jak na stanowisku. */
export function pitForecast(race: Race, driverId: string, wing: boolean | null = null): PitForecast | null {
  const { pits, track, config } = race;
  const i = race.cars.findIndex((c) => c.driverId === driverId);
  const car = race.cars[i];
  if (!pits || !car || car.finishTime !== null || car.out || race.phase === 'finished') return null;
  // podczas neutralizacji wszyscy jadą tym samym, wolniejszym tempem
  const slow = race.control?.neutral ? 1 / NEUTRAL.vsc : 1;
  const clockOf = (c: CarState) =>
    slow > 1
      ? lapClock(track, roadTempo(track, 'save'))
      : lapClock(track, scaled(roadTempo(track, c.tempo), config.grid[race.cars.indexOf(c)]!.pace));
  const mine = clockOf(car);
  const drive = (c: CarState, to: number): number => secondsBetween(track, clockOf(c), c.distance, to) * slow;
  const lap = car.box?.lap ?? pits.nextLap(car);
  const entry = pits.entryOn(lap);
  const toEntry = drive(car, entry);
  // kara czeka na odbycie: dopóki gracz nie wezwał auta po opony, prognoza dotyczy właśnie jej
  const pass = car.box ? (car.box.penalty ?? null) : (car.pass?.kind ?? null);
  const time = car.penalty - car.passPenalty;
  const cheap = race.control?.cheapStop(entry - car.distance, race.time) ?? false;

  const late = pits.late(car);
  const toDecide = late || car.pit ? null : drive(car, pits.entryOn(car.lap) - pits.lane.decide);
  const committed = pits.committed(car);
  const toCommit = !car.box || committed ? null : Math.max(0, toEntry - PIT.commitTime);

  // drugie auto zespołu na tym samym stanowisku
  let queue = 0;
  race.cars.forEach((o, j) => {
    if (j === i || pits.boxes[j] !== pits.boxes[i] || o.finishTime !== null) return;
    const inLane = o.pit !== null && o.pit.phase !== 'out';
    if (!inLane && o.box?.lap !== lap) return;
    const ahead = inLane ? 0 : drive(o, pits.entryOn(o.box!.lap));
    if (!inLane && (ahead > toEntry || (ahead === toEntry && o.driverId > driverId))) return;
    const headStart = toEntry - ahead;
    queue = Math.max(queue, usualService + o.penalty - o.passPenalty + CHANGEOVER - headStart);
  });

  const change = car.box?.wing ?? wing ?? wingGain(track, config.laps, car.damage, lap, car.tempo) > 0;
  const repair = !pass && change && wingBroken(car.damage) ? wingTime : 0;
  const stay = pass === 'drive' ? 0 : pass === 'stop' ? FIA.stopAndGo + queue : usualService + repair + time + queue;
  const loss = pits.laneTime(i, car.tempo, pass !== 'drive') + stay - pits.roadTime(i, car.tempo, cheap);
  // różnice w sekundach jazdy: dodatnia, gdy rywal jest teraz z przodu
  const stretch = cheap ? slow : 1;
  const lapTime = mine.time[track.n]! * stretch;
  let best = 1;
  let worst = 1;
  let near: PitForecast['near'] = null;
  let around = 0;
  for (const o of race.cars) {
    // rozbite auto nikogo już nie wyprzedzi, a po zabraniu nawet nie stoi na torze
    if (o.out) continue;
    if (o === car || o.finishTime !== null) {
      if (o !== car) {
        best++;
        worst++;
      }
      continue;
    }
    const gap = secondsBetween(track, mine, car.distance, o.distance) * stretch;
    // kolega z zespołu wezwany na to samo okrążenie straci podobnie; o wezwaniach innych zespołów gracz nie wie
    const mate = pits.boxes[race.cars.indexOf(o)] === pits.boxes[i];
    const his = mate && !o.pit && o.box?.lap === lap ? loss : 0;
    const after = gap + loss - his;
    if (after > LUCK) best++;
    if (after > -TROUBLE) worst++;
    const onRoad = mod(after + lapTime / 2, lapTime) - lapTime / 2;
    if (Math.abs(onRoad) < CLOSE) {
      around++;
      if (!near || Math.abs(onRoad) < Math.abs(near.gap)) near = { driverId: o.driverId, gap: onRoad };
    }
  }
  return {
    lap,
    possible: lap < config.laps,
    toDecide,
    toCommit,
    toEntry,
    service: usualService,
    penalty: pass ? 0 : time,
    repair,
    queue,
    loss,
    best,
    worst,
    near,
    group: around > 1,
    cheap,
    pass,
  };
}
