/**
 * Co publiczność wie o wyścigu: potwierdzone wyprzedzenia, meta i czas po wypadku. Wszystko wynika z zapisu zdarzeń
 * i pomiaru czasu w symulacji, więc po wczytaniu wyścigu, powrocie do gry i przewinięciu wychodzi to samo.
 *
 * Zmiana kolejności przez boksy, dublowanie, karę albo dołączenie gracza nie jest zdarzeniem „pass”, więc nie ma owacji.
 */
import type { Cheer, CrowdFacts, Hush } from '../render/life/pulse.ts';
import { DT } from '../sim/params.ts';
import { LIGHTS_OUT_STEP, type Race } from '../sim/race.ts';
import { mod } from '../sim/track.ts';
import type { RaceEvent } from '../sim/types.ts';

/** Najkrótsza przerwa między owacjami (s). */
const PAUSE = 7;
/** Tyle sekund po kłopotach rywala minięcie go nie jest wyprzedzeniem w walce, a po wypadku nikt nie świętuje. */
const TROUBLE = 10;
const SHOCK = 9;
/** Prędkość owacji wzdłuż trybun, zanim auto minie dwa punkty pomiaru (m/s). */
const USUAL = 50;

/** Zegar sceny liczy sekundy od pierwszego kroku, także przed startem. */
const CLOCK = LIGHTS_OUT_STEP * DT;

const known = new WeakMap<Race, { readonly events: number; readonly done: number; readonly facts: CrowdFacts }>();

export function crowdFacts(race: Race): CrowdFacts {
  const done = race.cars.filter((c) => c.finishTime !== null).length;
  const before = known.get(race);
  if (before && before.events === race.events.length && before.done === done) return before.facts;
  const facts = read(race);
  known.set(race, { events: race.events.length, done, facts });
  return facts;
}

function read(race: Race): CrowdFacts {
  const hush = quiet(race.events);
  const silent = (time: number): boolean => hush.some(({ from, to }) => time + CLOCK >= from && time + CLOCK <= to);
  /** Auto → kiedy ostatnio miało kłopoty: poślizg, mocny kontakt, pęknięta opona. */
  const trouble = new Map<string, number>();
  const cheers: Cheer[] = [];
  let last = -Infinity;
  for (const e of race.events) {
    if (e.kind === 'spin' || e.kind === 'burst' || e.kind === 'hazard') trouble.set(e.driverId, e.time);
    if (e.kind === 'contact' && e.lead >= 2)
      for (const id of [e.driverId, e.rivalId]) if (id) trouble.set(id, e.time);
    if (e.kind !== 'pass' || !e.rivalId || e.time - last < PAUSE || silent(e.time)) continue;
    if (e.time - (trouble.get(e.rivalId) ?? -Infinity) < TROUBLE) continue;
    last = e.time;
    cheers.push({ at: e.time + CLOCK, ...where(race, e.driverId, e.time), power: 0.62 });
  }
  const finish = race.cars.filter((c) => c.finishTime !== null).sort((a, b) => a.finishTime! - b.finishTime!);
  finish.forEach((c, i) => {
    if (silent(c.finishTime!)) return;
    cheers.push({ at: c.finishTime! + CLOCK, ...where(race, c.driverId, c.finishTime!), power: i ? 0.5 : 0.85 });
  });
  return { cheers: cheers.sort((a, b) => a.at - b.at), hush };
}

/** Gdzie i jak szybko jechało auto w tej chwili: z punktów pomiaru czasu, które już wtedy minęło. */
function where({ track, timing, cars }: Race, id: string, time: number): { s: number; speed: number } {
  const car = cars.findIndex((c) => c.driverId === id);
  let [low, high] = [-1, Math.ceil(Math.max(0, cars[car]!.distance) / timing.spacing)];
  while (high - low > 1) {
    const k = (low + high) >> 1;
    if ((timing.passage(car, k) ?? Infinity) <= time) low = k;
    else high = k;
  }
  if (low < 1) return { s: 0, speed: USUAL };
  const at = timing.passage(car, low)!;
  const speed = timing.spacing / Math.max(0.2, at - timing.passage(car, low - 1)!);
  return { s: mod(low * timing.spacing + speed * (time - at), track.length), speed };
}

/** Neutralizacje i pierwsze sekundy po wypadku. Trwająca neutralizacja nie ma jeszcze końca. */
function quiet(events: readonly RaceEvent[]): Hush[] {
  const out: Hush[] = [];
  let since: number | null = null;
  for (const { kind, time, lead } of events) {
    const at = time + CLOCK;
    if ((kind === 'vsc' || kind === 'sc') && since === null) since = at;
    else if ((kind === 'vsc-end' || kind === 'sc-end') && since !== null) {
      out.push({ from: since, to: at });
      since = null;
    } else if (kind === 'burst' || kind === 'retired' || kind === 'hazard' || (kind === 'contact' && lead >= 3))
      out.push({ from: at, to: at + SHOCK });
  }
  if (since !== null) out.push({ from: since, to: Infinity });
  return out;
}
