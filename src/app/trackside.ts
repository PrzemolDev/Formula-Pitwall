/** Fakty o wyścigu dla otoczenia toru: paneli, sędziów, świateł i telebimów. Tylko odczyt, bez pamięci między klatkami. */
import type { Entry, Fight, TracksideFacts } from '../render/trackside/facts.ts';
import type { Race } from '../sim/race.ts';
import { resumed } from './control-view.ts';

import { mod } from '../sim/track.ts';
import type { CarState } from '../sim/types.ts';
import { crowdFacts } from './crowd-facts.ts';
import type { People } from './people.ts';

/** Odstęp, od którego auta walczą, oraz czas pokazywania zmiany pozycji i komunikatu dyrekcji (s). */
const FIGHT = 1.2;
const SWAP = 5;
const NOTICE = 6;

export function tracksideFacts(race: Race, people: People, follow: string, waiting = false): TracksideFacts {
  const { track, time, phase, config } = race;
  const cars = race.order();
  const gap = (ahead: CarState | undefined, me: CarState): number | null => {
    if (!ahead) return null;
    if (ahead.finishTime !== null && me.finishTime !== null && ahead.lapTimes.length === me.lapTimes.length)
      return me.finishTime + me.penalty - ahead.finishTime - ahead.penalty;
    const g = race.timing.gap(race.cars, race.cars.indexOf(ahead), race.cars.indexOf(me));
    return g.kind === 'time' ? g.seconds : null;
  };
  const order = cars.map((c, i): Entry => {
    const { code, look, number } = people[c.driverId]!;
    return {
      id: c.driverId,
      number,
      code,
      color: look.c1,
      s: mod(c.distance, track.length),
      gap: gap(cars[i - 1], c),
      pit: c.pit !== null,
      finished: c.finishTime !== null || c.out !== null,
    };
  });
  const yellow = race.officials.state.yellow;
  return {
    trackName: track.name,
    time,
    phase,
    lights: waiting ? 0 : race.lights,
    lap: cars[0]!.lap,
    laps: config.laps,
    // czerwonej flagi jeszcze nie ma w wyścigu: tu wystarczy ją podłączyć
    flags: { length: track.length, time, yellow, red: false, ...neutralised(race), green: resumed(race) },
    order,
    fight: phase === 'racing' ? fightIn(order, follow) : null,
    swap: phase === 'racing' ? lastSwap(race, cars) : null,
    incident: notice(race, yellow),
    result: cars[0]!.finishTime === null ? null : { provisional: phase !== 'finished' || pending(race) },
    exitOpen: phase !== 'countdown' && !race.pits?.closedTo,
    drsClosed: !race.drs.state.enabled || race.drs.state.neutral,
    crowd: crowdFacts(race),
  };
}

/** VSC i Safety Car obowiązują na całym torze, więc świecą je wszystkie panele. */
function neutralised({ control }: Race): { sc: boolean; vsc: boolean } {
  const phase = control?.state.phase;
  return { sc: phase === 'sc' || phase === 'sc-in', vsc: phase === 'vsc' || phase === 'vsc-ending' };
}

/** Walka, którą warto pokazać: najpierw ta z udziałem oglądanego auta, potem najciaśniejsza. */
function fightIn(order: readonly Entry[], follow: string): Fight | null {
  let best: Fight | null = null;
  let least = Infinity;
  order.forEach((behind, i) => {
    const ahead = order[i - 1];
    if (!ahead || behind.gap === null || behind.gap > FIGHT || [ahead, behind].some((e) => e.pit || e.finished)) return;
    const weight = behind.gap + (ahead.id === follow || behind.id === follow ? 0 : 10);
    if (weight >= least) return;
    least = weight;
    best = { ahead: ahead.id, behind: behind.id, position: i, gap: behind.gap };
  });
  return best;
}

/** Ostatnie udane wyprzedzenie, o ile nikt jeszcze nie odwrócił kolejności. */
function lastSwap({ events, time }: Race, cars: readonly CarState[]): TracksideFacts['swap'] {
  for (let i = events.length - 1; i >= 0 && events[i]!.time > time - SWAP; i--) {
    const { kind, driverId, rivalId } = events[i]!;
    if (kind !== 'pass' || !rivalId) continue;
    const at = (id: string): number => cars.findIndex((c) => c.driverId === id);
    if (at(driverId) + 1 !== at(rivalId)) return null;
    return { winner: driverId, loser: rivalId, position: at(driverId) + 1 };
  }
  return null;
}

function notice(race: Race, yellow: readonly number[]): TracksideFacts['incident'] {
  const { officials, time, track } = race;
  const { incidents } = officials.state;
  const { state } = race.control ?? {};
  if (race.control?.neutral && state) {
    const wrecks = state.hazards.filter((h) => h.ruling);
    const note =
      state.phase === 'sc-in'
        ? 'Safety Car zjeżdża, zaraz restart'
        : state.phase === 'vsc-ending'
          ? 'Za chwilę zielona flaga'
          : 'Zwolnij, zakaz wyprzedzania';
    return { corner: wrecks[0]?.corner ?? 'Cały tor', cars: wrecks.map((h) => h.driverId), note };
  }
  const sector = yellow.findIndex((until) => until > time);
  if (sector >= 0) {
    const note = 'Zwolnij, zakaz wyprzedzania';
    const last = incidents.findLast((i) => i.flagSector === sector && i.time > time - 40);
    if (last) return { corner: last.corner, cars: last.cars.map((c) => c.driverId), note };
    // auto stanęło bez kontaktu: zakręt wynika z położenia odcinka
    const each = track.length / officials.sectors;
    const inside = (s: number): boolean => Math.floor(mod(s, track.length) / each) === sector;
    const near = track.corners.reduce((a, b) => {
      const off = (s: number): number => Math.abs(s - (sector + 0.5) * each);
      return off(b.s) < off(a.s) ? b : a;
    });
    const stopped = race.cars.filter((c) => c.trouble && inside(c.distance)).map((c) => c.driverId);
    return { corner: near.name, cars: stopped, note };
  }
  const ruled = incidents.findLast((i) => i.ruling && i.ruling.time > time - NOTICE && i.ruling.outcome !== 'none');
  if (!ruled?.ruling || (ruled.ruling.outcome === 'racing' && ruled.level < 2)) return null;
  const { outcome, seconds, driverId, pass } = ruled.ruling;
  const penalty = pass === 'drive' ? 'Przejazd karny' : pass === 'stop' ? 'Stop & Go' : `Kara ${seconds} s`;
  const note = outcome === 'penalty' ? penalty : outcome === 'warning' ? 'Ostrzeżenie' : 'Incydent wyścigowy';
  return { corner: ruled.corner, cars: driverId ? [driverId] : ruled.cars.map((c) => c.driverId), note };
}

/** Po mecie zostało jeszcze zdarzenie bez decyzji sędziów, więc wyniki mogą się zmienić. */
export const pending = ({ officials }: Race): boolean => officials.state.incidents.some((i) => !i.ruling);
