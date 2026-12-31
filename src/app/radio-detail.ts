/**
 * Szczegóły dla rozmów o tempie, oponach, DRS, rywalach i sesji. Tylko odczyt. O rywalach jest tu wyłącznie to, co widać
 * z zewnątrz: miejsce, czasy, opony na kołach, liczba postojów i otwarte skrzydło. Nie ma ich tempa, energii ani planów.
 */
import type { Attempt } from '../rules/qualifying.ts';
import { lapsAt } from '../sim/forecast.ts';
import { TYRES, type Compound } from '../sim/params.ts';
import { stopWindow } from '../sim/pit/advice.ts';
import { usualService } from '../sim/pit/crew.ts';
import { pitForecast } from '../sim/pit/forecast.ts';
import type { Race } from '../sim/race.ts';
import { around } from '../sim/seen.ts';
import type { CarState } from '../sim/types.ts';
import { driftOf } from './notices.ts';

export interface RivalSeen {
  readonly pit: boolean;
  readonly out: boolean;
  readonly trouble: boolean;
  readonly compound: Compound;
  /** Ile okrążeń ma za sobą ten komplet. */
  readonly age: number;
  readonly stops: number;
  readonly drsOpen: boolean;
  readonly lap: number;
  /** Najlepsze okrążenie w wyścigu (s). */
  readonly best: number | null;
}
/** Co czeka na wyjeździe z alei: pusty tor, kilka aut albo jeden rywal tuż przed graczem lub tuż za nim. */
export type ExitSeen = 'clear' | 'crowd' | 'behind' | 'ahead';

export interface RadioDetail {
  /** DRS: czy wolno go używać, czy ostatni pomiar dał zgodę i jaki był na nim odstęp. */
  readonly drs: {
    readonly allowed: boolean;
    readonly wet: boolean;
    readonly granted: boolean;
    readonly open: boolean;
    readonly gap: number | null;
    readonly zone: string | null;
  };
  /** Własna bateria (0..1), czy Boost jest teraz dozwolony i ile sekund temu ruszył ostatni impuls. */
  readonly energy: number;
  readonly boostReady: boolean;
  readonly boosted: number;
  /** O ile °C opony są cieplejsze niż górna granica swojego okna. */
  readonly hot: number;
  readonly compound: Compound;
  readonly set: number;
  readonly age: number;
  readonly best: number | null;
  readonly field: Readonly<Record<string, RivalSeen>>;
  /** Odstępy między kolejnymi autami w klasyfikacji (s). */
  readonly gaps: readonly (number | null)[];
  /** Rozbite auta: czy stoją na torze i czy pracują przy nich służby. */
  readonly wrecks: ReadonlyArray<{ readonly driverId: string; readonly onTrack: boolean; readonly working: boolean }>;
  /** Ostatni postój: o ile sekund praca trwała dłużej niż zwykle i ile czasu zabrały czekanie i poprawki. */
  readonly stop: { readonly slower: number; readonly waited: number; readonly retry: boolean } | null;
  /** Czas sektora (0 do 2) na ukończonym okrążeniu tego kierowcy albo null. */
  sector(driverId: string, lap: number, k: number): number | null;
  /** O ile okrążeń dłużej albo krócej wystarczą opony, niż zakładał plan. */
  drift(): number;
  /** Zalecane okrążenia zjazdu albo null, gdy postój nie jest potrzebny. */
  window(): readonly [number, number] | null;
  /** Czy w tym tempie opony wystarczą do mety. */
  reaches(): boolean;
  exit(): ExitSeen | null;
  readonly run?: RunDetail;
}

/** Własny przejazd w treningu i w kwalifikacjach. */
export interface RunDetail {
  readonly active: boolean;
  /** Auto jest gotowe do wyjazdu; gdy to trwa, inżynier czeka na miejsce na torze. */
  readonly waiting: boolean;
  /** Strona, na którą auto ustąpiło (0: jeszcze czeka na miejsce), i czy za tym, który właśnie mija, jedzie następny. */
  readonly way: { readonly side: -1 | 0 | 1; readonly next: boolean } | null;
  /** Robi sobie miejsce za autem z przodu; zaraz zacznie próbę. */
  readonly spacing: boolean;
  readonly nearLine: boolean;
  /** Sekundy na wyjazd, po którym zdąży jeszcze zacząć próbę, i przejazd ze stanowiska do linii startu próby. */
  readonly latest: number | null;
  readonly prep: number;
  readonly programme: 'quali' | 'race';
  readonly attempts: readonly Attempt[];
  /** Zapas nad granicą awansu (s), na minusie: ile brakuje; null, gdy nie ma czego porównać. */
  readonly margin: number | null;
  /** Sektory trwającej próby, własnego najlepszego okrążenia i najlepsze w sesji. */
  readonly sectors: readonly number[];
  readonly own: readonly number[] | null;
  readonly tops: readonly (number | null)[];
}

const laps = (race: Race, { distance, tyres }: CarState): number =>
  Math.max(0, distance - Math.max(0, tyres.fittedAt)) / race.track.length;
const bestLap = ({ lapTimes }: CarState): number | null => (lapTimes.length ? Math.min(...lapTimes) : null);
/** Tyle sekund przed linią warto już mówić, czy tor przed autem jest wolny, a tak blisko (m) szybkie auto jest obok. */
const NEAR_LINE = 12;
const LEVEL = 8;

export function radioDetail(race: Race, me: string): RadioDetail {
  const { cars, track, timing, time } = race;
  const order = race.order();
  const car = race.car(me);
  const view = race.drsView(me);
  const last = car.pits.at(-1);
  const number = (id: string): number => cars.findIndex((c) => c.driverId === id);
  // punkt pomiaru najbliższy granicy sektora: dla wszystkich ten sam, więc porównanie jest uczciwe
  const at = (i: number, lap: number, k: number): number | undefined => {
    const end = k === 0 ? 0 : k === 3 ? track.length : track.sectorEnds[k - 1]!;
    return timing.passage(i, Math.round(((lap - 1) * track.length + end) / timing.spacing));
  };
  return {
    drs: {
      allowed: race.phase === 'racing' && !['locked', 'off', 'wet', 'neutral'].includes(view.status),
      wet: view.status === 'wet',
      granted: view.status === 'ready' || view.status === 'open',
      ...{ open: view.open, gap: view.gap, zone: view.zone },
    },
    energy: car.energy,
    boostReady: !race.session && race.boostAdvice(me).allowed,
    boosted: car.boosts > 0 ? time - car.boostAt : Infinity,
    hot: car.tyres.temperature - TYRES.compounds[car.tyres.compound].hot,
    compound: car.tyres.compound,
    set: car.tyres.set,
    age: laps(race, car),
    best: bestLap(car),
    field: Object.fromEntries(
      cars.map((c, i): [string, RivalSeen] => [
        c.driverId,
        {
          ...{ pit: c.pit !== null, out: c.out !== null, trouble: c.trouble !== null || c.burst !== null },
          ...{ compound: c.tyres.compound, age: laps(race, c), stops: c.pits.length, lap: c.lap },
          ...{ drsOpen: race.drs.open(i), best: bestLap(c) },
        },
      ]),
    ),
    gaps: order.slice(1).map((back, k) => {
      const front = order[k]!;
      if (front.pit || back.pit || front.out || back.out) return null;
      const g = timing.gap(cars, cars.indexOf(front), cars.indexOf(back));
      return g.kind === 'time' ? g.seconds : null;
    }),
    wrecks: (race.control?.state.hazards ?? []).map(({ driverId, clearAt }) => ({
      ...{ driverId, working: clearAt !== null },
      onTrack: Math.abs(cars[number(driverId)]?.lateral ?? 99) < track.halfWidth,
    })),
    stop: last?.compound
      ? { slower: last.service - usualService, waited: last.hold + last.queue, retry: last.retry }
      : null,
    sector(id, lap, k) {
      const i = number(id);
      const [a, b] = [at(i, lap, k), at(i, lap, k + 1)];
      return a === undefined || b === undefined ? null : b - a;
    },
    drift: () => driftOf(race, car),
    window() {
      const [left, saving] = [lapsAt(track, car, car.tempo), lapsAt(track, car, 'save')];
      return race.water || !race.pits ? null : stopWindow(track, race.config.laps, car, left, saving);
    },
    reaches: () => lapsAt(track, car, car.tempo) >= race.config.laps - Math.max(0, car.distance) / track.length,
    exit() {
      const f = pitForecast(race, me);
      if (!f?.possible || f.pass) return null;
      return f.group ? 'crowd' : !f.near ? 'clear' : f.near.gap > 0 ? 'behind' : 'ahead';
    },
    ...(race.session && { run: runDetail(race, me) }),
  };

  function runDetail({ session }: Race, id: string): RunDetail {
    const i = number(id);
    const { state, part } = session!;
    const runner = state.runners[i]!;
    const table = session!.table();
    const mine = table.find((r) => r.driverId === id);
    const place = mine?.place ?? 0;
    // granicę wyznacza ostatni, który przechodzi, a dla przechodzącego pierwszy za nim
    const edge = part.go > 0 ? (place > part.go ? table[part.go - 1] : table[part.go])?.best : null;
    const rival = cars.find((c) => c.driverId === runner.way?.rivalId);
    const soon = (go: number | null): boolean => go !== null && go - time <= 1;
    const line = track.length - (((car.distance % track.length) + track.length) % track.length);
    return {
      active: session!.active(i) && !session!.over,
      // w tłoku inżynier co sekundę odsuwa wyjazd o następną sekundę
      waiting: state.phase === 'run' && runner.stage === 'garage' && runner.auto && soon(runner.go),
      way: runner.way && {
        side: runner.way.side,
        next: runner.way.count > 1 && !!rival && around(car.distance, rival.distance, track.length) > -LEVEL,
      },
      spacing: runner.stage === 'prep' && runner.space < 1,
      nearLine: runner.stage === 'prep' && runner.space === 1 && line / Math.max(car.speed, 20) < NEAR_LINE,
      latest: session!.apart ? null : session!.deadline - time - session!.needs(i),
      prep: session!.needs(i),
      programme: session!.programme(i),
      attempts: runner.attempts,
      margin: mine?.best && edge ? edge.time - mine.best.time : null,
      sectors: runner.stage === 'timed' ? car.sectors : [],
      own: mine?.best?.sectors ?? null,
      tops: state.sectors,
    };
  }
}
