/** Wolne miejsce na szybkim okrążeniu: kto komu ustępuje, gdzie zjeżdża i ile traci na tym szybki. */
import { describe, expect, it } from 'vitest';
import { sessionView } from '../src/app/session-view.ts';
import { roadTempo } from '../src/sim/profile.ts';
import { sessionRules, type QualiSession, type SessionKind, type Stage } from '../src/sim/quali.ts';
import { Race } from '../src/sim/race.ts';
import { lapClock, secondsBetween, speedAt } from '../src/sim/pit/clock.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { sample, trackInfo } from '../src/sim/track.ts';
import type { CarState } from '../src/sim/types.ts';

type Inside = Pick<QualiSession, 'state' | 'driving'> & {
  start(i: number, time: number): void;
  place(car: CarState, distance: number, lateral: number, speed: number): void;
  host: { reset(i: number, side: number): void };
};
interface Placed {
  readonly stage: Stage;
  /** Miejsce na torze (m) i ile sekund za nim jest naprawdę. */
  readonly at: number;
  readonly behind?: number;
}

/** Sesja, w której na torze są tylko te auta, w podanych miejscach. Reszta stoi w garażach. */
function scene(track: string, cars: readonly Placed[], weather = 'dry', kind: SessionKind = 'quali') {
  const { lap, laps } = trackInfo(track);
  const setup = { ...DEFAULT_SETUP, track, weather, cars: 10, laps: 10 } as typeof DEFAULT_SETUP;
  const race = new Race(
    setupConfig(setup, 1, new Set(), undefined, {
      session: sessionRules(kind, lap, 10),
      ...{ tyreLaps: laps, skyLaps: 14 },
    }),
  );
  race.advance();
  const session = race.session as unknown as Inside;
  const road = race.track;
  session.state.runners.forEach((r) => Object.assign(r, { stage: 'done', go: null, auto: false }));
  cars.forEach(({ stage, at, behind = 0 }, i) => {
    const clock = lapClock(road, roadTempo(road, stage === 'timed' ? 'attack' : 'save'));
    let s = at;
    while (secondsBetween(road, clock, s, at) < behind) s -= 5;
    const car = race.cars[i]!;
    const base = road.length * 2 + s;
    session.place(car, base, sample(road, road.lineLat, base), speedAt(road, clock, s) * 0.97);
    session.host.reset(i, 1);
    car.tyres = { ...car.tyres, temperature: 80, fittedAt: car.distance };
    if (stage === 'timed') session.start(i, race.time);
    else session.state.runners[i]!.stage = stage;
  });
  session.state.start = race.time;
  return { race, session, cars: race.cars.slice(0, cars.length) };
}
const line = (race: Race, car: CarState): number => car.lateral - sample(race.track, race.track.lineLat, car.distance);
const seconds = (race: Race, s: number, each: () => void): void => {
  for (const end = race.time + s; race.time < end;) {
    race.advance();
    each();
  }
};
/** Czas (s) szybkiego auta do podanej drogi. */
const timeTo = (race: Race, car: CarState, metres: number, each: () => void = () => undefined): number => {
  const from = race.time;
  const end = car.distance + metres;
  while (car.distance < end && race.time < from + 150) {
    race.advance();
    each();
  }
  return race.time - from;
};

describe('przepuszczanie', () => {
  it.each([
    ['monza', 'dry', 900, 0.1],
    ['spielberg', 'dry', 900, 0.1],
    // w Monaco nie ma szerokiej prostej, więc oba auta mijają się w ciasnym miejscu
    ['monaco', 'dry', 900, 0.25],
    ['monza', 'rain', 900, 0.4],
  ])('%s, %s, %i m: szybkie auto mija wolne bez kontaktu i bez wyraźnej straty', (track, weather, at, most) => {
    const alone = scene(track, [{ stage: 'timed', at, behind: 1.5 }], weather);
    const free = timeTo(alone.race, alone.cars[0]!, 3000);
    const met = scene(
      track,
      [
        { stage: 'timed', at, behind: 1.5 },
        { stage: 'cool', at },
      ],
      weather,
    );
    const [fast, slow] = met.cars as [CarState, CarState];
    let [least, off] = [99, -99];
    const took = timeTo(met.race, fast, 3000, () => {
      least = Math.min(least, slow.speed);
      off = Math.max(off, Math.abs(slow.lateral) - met.race.track.halfWidth);
    });
    expect(took - free).toBeLessThanOrEqual(most);
    expect(fast.distance).toBeGreaterThan(slow.distance);
    expect(met.race.events.filter((e) => ['contact', 'limits', 'spin'].includes(e.kind))).toEqual([]);
    // wolny nie zjeżdża na trawę i nie staje
    expect(off).toBeLessThan(0);
    expect(least).toBeGreaterThan(8);
  });

  it('wolny czeka z boku, aż minie go cała zwarta grupa, i dopiero wtedy wraca na linię', () => {
    const { race, session, cars } = scene('monza', [
      { stage: 'timed', at: 900, behind: 1.5 },
      { stage: 'timed', at: 900, behind: 3.5 },
      { stage: 'cool', at: 900 },
    ]);
    const [first, second, slow] = cars as [CarState, CarState, CarState];
    const between: number[] = [];
    seconds(race, 40, () => {
      if (slow.distance < first.distance - 6 && slow.distance > second.distance + 6)
        between.push(Math.abs(line(race, slow)));
    });
    expect(between.length).toBeGreaterThan(0);
    expect(Math.min(...between)).toBeGreaterThan(2);
    expect(slow.distance).toBeLessThan(second.distance);
    expect(session.state.runners[2]!.way).toBeNull();
    expect(race.events.filter((e) => e.kind === 'contact')).toEqual([]);
  });

  it('gdy linia sama niesie go do krawędzi, wolny czeka ze zjazdem, zamiast ratować się hamowaniem', () => {
    // Interlagos, wyjście na prostą startową: szybki siedzi tuż za wolnym
    const { race, cars } = scene('interlagos', [
      { stage: 'timed', at: 1250, behind: 1 },
      { stage: 'cool', at: 1250 },
    ]);
    const [fast, slow] = cars as [CarState, CarState];
    let [hardest, widest] = [0, 0];
    while (slow.distance % race.track.length < 4250) {
      race.advance();
      if (slow.distance % race.track.length < 3800) continue;
      hardest = Math.min(hardest, slow.acceleration, fast.acceleration);
      widest = Math.max(widest, Math.abs(fast.lateral), Math.abs(slow.lateral));
    }
    expect(hardest).toBeGreaterThan(-10);
    expect(widest).toBeLessThan(race.track.halfWidth);
  });
  it.each([
    ['poznan', 2000, 1],
    ['spa', 2500, 2],
  ])('%s: aż do mijania albo do mety szybki nie musi oddać swojej linii', (track, at, behind) => {
    const { race, cars } = scene(track, [
      { stage: 'timed', at, behind },
      { stage: 'cool', at },
    ]);
    const [fast, slow] = cars as [CarState, CarState];
    let aside = 0;
    while (fast.distance < Math.min(slow.distance + 10, race.track.length * 3)) {
      race.advance();
      if (slow.distance - fast.distance < 10) aside = Math.max(aside, Math.abs(line(race, fast)));
    }
    expect(aside).toBeLessThan(1.6);
  });
  it('na falującej prostej w Poznaniu trzy szybkie auta mijają dwa wolne bez kontaktu', () => {
    const { race } = scene('poznan', [
      { stage: 'timed', at: 0, behind: 1.5 },
      { stage: 'timed', at: 0, behind: 4.5 },
      { stage: 'timed', at: 0, behind: 7.5 },
      { stage: 'cool', at: 0 },
      { stage: 'cool', at: 45 },
    ]);
    seconds(race, 110, () => undefined);
    expect(race.events.filter((e) => e.kind === 'contact')).toEqual([]);
  });
  it('dwa wolne auta nie zajmują obu stron toru naraz', () => {
    const { race, session, cars } = scene('monza', [
      { stage: 'timed', at: 900, behind: 2.5 },
      { stage: 'cool', at: 900 },
      { stage: 'in', at: 940 },
    ]);
    seconds(race, 30, () => {
      const [a, b] = [session.state.runners[1]!.way?.side ?? 0, session.state.runners[2]!.way?.side ?? 0];
      if (Math.abs(cars[1]!.distance - cars[2]!.distance) < 60) expect(a * b).toBeGreaterThanOrEqual(0);
    });
    expect(cars[0]!.distance).toBeGreaterThan(cars[2]!.distance);
  });

  it('dwie próby mają równe prawa, a skasowana próba w kwalifikacjach traci pierwszeństwo', () => {
    const { race, session } = scene('monza', [
      { stage: 'timed', at: 900, behind: 2 },
      { stage: 'timed', at: 900 },
    ]);
    seconds(race, 3, () => {
      expect(session.state.runners[1]!.way).toBeNull();
      expect(session.driving(1)).toBeNull();
    });
    const other = scene('monza', [
      { stage: 'timed', at: 900, behind: 2 },
      { stage: 'cool', at: 900 },
    ]);
    other.session.state.runners[0]!.bad = 'limity toru';
    seconds(other.race, 3, () => expect(other.session.state.runners[1]!.way).toBeNull());
  });

  it('kto wyjeżdża na próbę, też ustępuje, a ekran mówi, co się dzieje, tylko dopóki trwa przyczyna', () => {
    const { race, session, cars } = scene('monza', [
      { stage: 'timed', at: 900, behind: 4 },
      { stage: 'out', at: 900 },
    ]);
    const said = new Set<string>();
    seconds(race, 75, () => {
      const { road } = sessionView(race, cars[1]!.driverId)!.mine;
      if (road) said.add(road);
      expect(road !== null).toBe(session.state.runners[1]!.way !== null);
    });
    const side = [...said].find((t) => t.startsWith('Szybkie auto za nami. Zostajemy po'))!;
    expect(side).toMatch(/po (prawej|lewej)\.$/);
    expect(sessionView(race, cars[1]!.driverId)!.mine.road).toBeNull();
  });
});
