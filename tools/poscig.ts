/**
 * Próba pościgu: dwa auta w pełnym biegu, drugie o podany czas za pierwszym, przed wybranym zakrętem.
 * Służy testom i pomiarom. Stan początkowy pochodzi z prawdziwego okrążenia, a nie z ręcznie wpisanych liczb.
 */
import { zoneAhead } from '../src/sim/corners.ts';
import { DT, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import type { CarState, RaceEvent } from '../src/sim/types.ts';

/** Zakręty z długą prostą przed sobą: metry od linii, w których próba się zaczyna, rywal włącza obronę i kończy się próba. */
export const PLACES = {
  Rettifilo: { start: -693, defend: 230, end: 760 },
  Roggia: { start: 800, defend: 1450, end: 1960 },
  Ascari: { start: 2620, defend: 3300, end: 3950 },
  Parabolica: { start: 3900, defend: 4490, end: 5250 },
} as const;
export type Place = keyof typeof PLACES;

export interface Trial {
  readonly place: Place;
  /** Odstęp na początku próby (s). */
  readonly gap: number;
  readonly me?: Tempo;
  readonly rival?: Tempo;
  readonly paceMe?: number;
  /** Rywal włącza obronę: tyle metrów przed miejscem, w którym atakujący zwykle podejmuje decyzję. */
  readonly defence?: number;
  /** Kierowca z tyłu rezygnuje z ataku: przed hamowaniem przechodzi na oszczędzanie. */
  readonly backOff?: boolean;
  /** Atakujący ma zgodę na DRS w strefie przed tym zakrętem (jest tylko przed Rettifilo i Ascari). */
  readonly drs?: boolean;
  /** Atakujący albo rywal naciska Boost, gdy tylko wolno, i ma na początku próby taką część baterii. */
  readonly boost?: boolean;
  readonly rivalBoost?: boolean;
  readonly energy?: number;
  /** Gracz nie pozwala oddać pozycji zdobytej poza torem. */
  readonly keep?: boolean;
  /** Kolejność aut w tablicy. */
  readonly swapped?: boolean;
  /** Ile metrów za zakrętem mierzyć dalej. */
  readonly further?: number;
}

export interface TrialResult {
  readonly race: Race;
  readonly passed: boolean;
  /** Przewaga atakującego na końcu próby (m), ujemna, gdy został z tyłu. */
  readonly lead: number;
  /** Najmniejszy odstęp między nadwoziami (m); ujemny oznaczałby nałożenie. */
  readonly closest: number;
  /** Największa odległość środka auta od osi toru (m). */
  readonly widest: number;
  /** Najmocniejsze hamowanie atakującego przed strefą hamowania (m/s²). */
  readonly liftOnStraight: number;
  /** Czas od początku próby do jej końca dla każdego auta (s). */
  readonly timeMe: number;
  readonly timeRival: number;
  /** Największa prędkość atakującego przed zakrętem (km/h) i prędkość, z jaką zaczął skręt. */
  readonly top: number;
  readonly entry: number;
  readonly events: readonly RaceEvent[];
  readonly hash: string;
}

/** Opony są częścią stanu w biegu: próba zaczyna się na drugim okrążeniu, więc nie mogą być zimne jak na polu startowym. */
type Snapshot = Pick<CarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration'> &
  Partial<Pick<CarState, 'tyres'>>;
const laps = new Map<Tempo, Snapshot[]>();

/** Drugie okrążenie samotnego auta, krok po kroku. */
function solo(tempo: Tempo): Snapshot[] {
  const known = laps.get(tempo);
  if (known) return known;
  const race = new Race({ trackId: 'monza', laps: 3, grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo }] });
  const car = race.car('solo');
  const out: Snapshot[] = [];
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    const { distance, lateral, lateralSpeed, speed, acceleration, tyres } = car;
    out.push({ distance, lateral, lateralSpeed, speed, acceleration, tyres });
  }
  laps.set(tempo, out);
  return out;
}

/** Odstęp między nadwoziami dwóch aut: ujemny, gdy się nakładają. */
export const bodyGap = (a: CarState, b: CarState, length: number): number => {
  const along = Math.abs(((((a.distance - b.distance + length / 2) % length) + length) % length) - length / 2);
  return Math.max(along - 5.4, Math.abs(a.lateral - b.lateral) - 2);
};

/** Wyścig z autami ustawionymi w biegu: snapshot dla każdego kierowcy w kolejności z grid. */
export function inMotion(race: Race, states: ReadonlyMap<string, Snapshot>): Race {
  while (race.time < 1 / 60) race.advance();
  for (const car of race.cars)
    Object.assign(car, states.get(car.driverId)!, { lap: Math.floor(car.distance / race.track.length) + 1 });
  // próba omija start, więc pamięć aut z pola startowego trzeba wyczyścić
  const inside = race as unknown as {
    runtime: Array<{ trail: unknown[]; driver: { lane: number } }>;
    leads: number[][];
  };
  race.cars.forEach((car, i) => {
    car.lap = Math.floor(car.distance / race.track.length) + 1;
    car.lane = 0;
    inside.runtime[i]!.trail.length = 0;
    inside.runtime[i]!.driver.lane = 0;
    inside.leads[i] = race.cars.map((b) => (car.distance > b.distance ? 1 : 0));
  });
  return race;
}

/** Najdalej od osi toru wśród aut, nad którymi kierowca panuje. Po błędzie auto ma 3 s na zjazd z pobocza. */
export function inControl(race: Race): number {
  let widest = 0;
  for (const c of race.cars) {
    if (c.trouble) lastTrouble.set(c, race.time);
    else if (race.time - (lastTrouble.get(c) ?? -Infinity) > 3) widest = Math.max(widest, Math.abs(c.lateral));
  }
  return widest;
}
const lastTrouble = new WeakMap<object, number>();

export function chase(t: Trial): TrialResult {
  const { start, defend, end } = PLACES[t.place];
  const rivalTempo = t.rival ?? 'normal';
  const grid = [
    { driverId: 'rywal', slot: 0, pace: 1, tempo: rivalTempo },
    { driverId: 'gracz', slot: 1, pace: t.paceMe ?? 1, tempo: t.me ?? 'attack' },
  ];
  const race = new Race({
    trackId: 'monza',
    laps: 9,
    drs: t.drs ? 'on' : 'off',
    grid: t.swapped ? grid.reverse() : grid,
  });
  const { length } = race.track;
  const history = solo('normal');
  const at = history.findIndex((s) => s.distance >= length + start);
  inMotion(
    race,
    new Map([
      ['rywal', history[at]!],
      ['gracz', history[at - Math.round(t.gap / DT)]!],
    ]),
  );
  const me = race.car('gracz');
  const rival = race.car('rywal');
  if (t.energy !== undefined) for (const c of race.cars) c.energy = t.energy;
  const from = race.time;
  if (t.drs) {
    // próba zaczyna się już za linią pomiaru, więc przejazd obu aut trzeba dopisać
    const zone = race.drs.zones.findIndex((_, k) => race.drs.covers(k, length + start));
    if (zone < 0) throw new Error(`Przed zakrętem ${t.place} nie ma strefy DRS.`);
    for (const [id, late] of [
      ['rywal', t.gap],
      ['gracz', 0],
    ] as const)
      race.drs.detect(
        zone,
        race.cars.findIndex((c) => c.driverId === id),
        from - late,
        2,
        false,
      );
  }
  const seen = race.events.length;
  const finish = length + end + (t.further ?? 0);
  const turnIn = me.distance + zoneAhead(race.track, me.distance).toTurnIn;
  let closest = Infinity;
  let widest = 0;
  let lift = 0;
  let top = 0;
  let entry = 0;
  let timeMe = 0;
  let timeRival = 0;
  let defended = t.defence === undefined;
  let backed = !t.backOff;
  let lead = 0;
  while (!timeMe || !timeRival) {
    if (!defended && rival.distance >= length + defend - (t.defence ?? 0)) {
      defended = true;
      race.submit({ type: 'defend', step: race.step, driverId: 'rywal' });
    }
    if (!backed && me.distance >= length + defend + 40) {
      backed = true;
      race.submit({ type: 'tempo', step: race.step, driverId: 'gracz', tempo: 'save' });
    }
    if (t.keep && race.dutyOf('gracz').some((d) => !d.keep))
      race.submit({ type: 'keep', step: race.step, driverId: 'gracz', on: true });
    for (const [on, car] of [
      [t.boost, me],
      [t.rivalBoost, rival],
    ] as const)
      if (on && !car.boosts && race.boostAdvice(car.driverId).allowed)
        race.submit({ type: 'boost', step: race.step, driverId: car.driverId });
    race.advance();
    closest = Math.min(closest, bodyGap(me, rival, length));
    widest = Math.max(widest, inControl(race));
    if (me.distance < length + defend + 100) lift = Math.min(lift, me.acceleration);
    if (me.distance < length + end) top = Math.max(top, me.speed * 3.6);
    if (!entry && me.distance >= turnIn) entry = me.speed * 3.6;
    if (!timeMe && me.distance >= finish) timeMe = race.time - from;
    if (!timeRival && rival.distance >= finish) timeRival = race.time - from;
    if (me.distance < length + end || rival.distance < length + end) lead = me.distance - rival.distance;
  }
  const events = race.events.slice(seen);
  const hash = stateHash(race);
  return {
    race,
    passed: lead > 0,
    lead,
    closest,
    widest,
    liftOnStraight: -lift,
    timeMe,
    timeRival,
    top,
    entry,
    events,
    hash,
  };
}
