import { describe, expect, it } from 'vitest';
import { crossingTime, LineClock } from '../src/sim/crossing.ts';
import { CAR, DT, TEMPOS, type Tempo } from '../src/sim/params.ts';
import { LIGHTS_OUT_STEP, Race } from '../src/sim/race.ts';
import {
  alone,
  bodies,
  finish,
  freshAlways,
  fullRace,
  KMH,
  OLD_GRID,
  queueRace,
  random,
  spacings,
  spreadRace,
} from './helpers.ts';

describe('pełny wyścig', () => {
  /** Jedzie do mety i liczy, ile razy każde auto ją zaliczyło. */
  const countFinishes = (race: Race): Map<string, number> => {
    const finishes = new Map<string, number>();
    const previous = race.cars.map((c) => c.finishTime);
    finish(race, () =>
      race.cars.forEach((c, i) => {
        if (c.finishTime !== previous[i]) finishes.set(c.driverId, (finishes.get(c.driverId) ?? 0) + 1);
        previous[i] = c.finishTime;
      }),
    );
    return finishes;
  };
  const everyoneFinishes = (race: Race, laps: number): void => {
    const finishes = countFinishes(race);
    expect([...finishes.values()]).toEqual([1, 1, 1, 1, 1]);
    for (const c of race.cars) {
      expect(c.lapTimes).toHaveLength(laps);
      expect(c.lapTimes.reduce((a, b) => a + b, 0)).toBeCloseTo(c.finishTime!, 6);
    }
    const times = race.order().map((c) => c.finishTime!);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(race.order().map((c) => c.finishPlace)).toEqual([1, 2, 3, 4, 5]);
  };

  it('3 okrążenia: każdy kończy dokładnie raz, z pełną liczbą okrążeń', () => everyoneFinishes(fullRace(3), 3));

  // Gracz nie zjeżdża, więc na siódmym okrążeniu opona zużywa się do zera i pęka. To, czy auto po tym dojedzie, zależy
  // od miejsca: na prostej wraca do boksu, a w szykanie kończy w barierze. Obie drogi muszą być zapisane do końca.
  it('10 okrążeń bez zjazdu gracza: każdy kończy dokładnie raz albo odpada z zapisanym powodem', () => {
    const race = fullRace(10);
    const finishes = countFinishes(race);
    const burst = race.events.filter((e) => e.kind === 'burst');
    expect(burst.map((e) => [e.driverId, e.lap])).toEqual([['prz', 7]]);
    const home = race.cars.filter((c) => !c.out);
    expect(home.length).toBeGreaterThanOrEqual(3);
    for (const c of race.cars) {
      const retired = race.events.filter((e) => e.kind === 'retired' && e.driverId === c.driverId);
      expect(finishes.get(c.driverId) ?? 0, c.driverId).toBe(c.out ? 0 : 1);
      expect(retired, c.driverId).toHaveLength(c.out ? 1 : 0);
      if (c.out) {
        expect(retired[0]).toMatchObject({ driverId: 'prz', reason: 'pęknięta opona' });
        expect(c.finishTime).toBeNull();
        expect(c.lapTimes).toHaveLength(6);
      } else {
        // kto po pęknięciu opony jeszcze się toczy, kończy z tyloma okrążeniami, ile zdążył przejechać do mety zwycięzcy
        const laps = c.driverId === 'prz' ? [9, 10] : [10];
        expect(laps).toContain(c.lapTimes.length);
        expect(c.lapTimes.reduce((a, b) => a + b, 0)).toBeCloseTo(c.finishTime!, 6);
      }
    }
    const order = race.order();
    expect(order.slice(0, home.length).map((c) => c.finishPlace)).toEqual(home.map((_, i) => i + 1));
    const times = order.slice(0, home.length).map((c) => c.finishTime!);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('10 okrążeń ze zjazdem gracza: każdy kończy dokładnie raz i dojeżdża do mety', () => {
    const race = fullRace(10);
    // miękkie nie przejadą pięciu okrążeń, a pośrednie tak
    race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: 'M', lap: 5 });
    everyoneFinishes(race, 10);
    expect(race.events.some((e) => e.kind === 'burst' || e.kind === 'retired')).toBe(false);
  });

  it('przejazd z pola startowego przez linię nie zalicza okrążenia', () => {
    const race = fullRace(3);
    while (race.car('prz').distance < 300) race.advance();
    expect(race.car('prz').lap).toBe(1);
    expect(race.car('prz').lapTimes).toHaveLength(0);
  });

  it('podczas odliczania auta stoją, a czas wyścigu rusza ze zgaśnięciem świateł', () => {
    const race = fullRace(3);
    const start = race.cars.map((c) => c.distance);
    for (let i = 0; i < LIGHTS_OUT_STEP; i++) race.advance();
    expect(race.cars.map((c) => c.distance)).toEqual(start);
    expect(race.time).toBe(0);
    expect(race.lights).toBe(0);
  });

  it('po wyścigu auta zjeżdżają i stają, a wyniki, pomiary i licznik kroków już się nie zmieniają', () => {
    const race = finish(fullRace(3));
    const before = JSON.stringify(race.order().map((c) => [c.finishTime, c.lapTimes, c.finishPlace]));
    for (let i = 0; i < 60 * 200; i++) race.advance();
    expect(JSON.stringify(race.order().map((c) => [c.finishTime, c.lapTimes, c.finishPlace]))).toBe(before);
    expect(race.over).toBe(true);
    expect(race.cars.map((c) => c.speed)).toEqual([0, 0, 0, 0, 0]);
    // zjazd po mecie trwa najwyżej kilkadziesiąt sekund, a auta stają jedno za drugim
    expect(race.time - race.order().at(-1)!.finishTime!).toBeLessThan(40);
    expect(bodies(race)).toBeGreaterThan(0.5);
    const step = race.step;
    race.advance();
    expect(race.step).toBe(step);
    for (let i = 0; i < 5; i++) expect(race.timing.lastPoint(i)).toBeLessThan(3 * race.track.length + 60);
  });
});

describe('ruch auta', () => {
  it('prędkość i położenie zmieniają się płynnie, w granicach przyjętych przyspieszeń', () => {
    for (const tempo of TEMPOS) {
      const race = alone(tempo);
      const car = race.car('prz');
      let { speed, distance, lateral } = car;
      finish(race, () => {
        if (car.finishTime !== null) return;
        expect(Math.abs(car.speed - speed)).toBeLessThanOrEqual((CAR.maxBrake + 15) * DT);
        expect(car.distance - distance).toBeGreaterThanOrEqual(0);
        expect(car.distance - distance).toBeLessThan(100 * DT * 1.35);
        expect(Math.abs(car.lateral - lateral)).toBeLessThan(0.4);
        ({ speed, distance, lateral } = car);
      });
    }
  });

  it('w każdym tempie auto hamuje przed pierwszą szykaną i mieści się w zakręcie', () => {
    for (const tempo of TEMPOS) {
      const race = alone(tempo);
      const at = (s: number): number => {
        while (race.car('prz').distance < 5793 + s) race.advance();
        return race.car('prz').speed * KMH;
      };
      const [before, chicane, exit] = [at(480), at(655), at(850)];
      expect(before).toBeGreaterThan(290);
      expect(chicane).toBeGreaterThan(60);
      expect(chicane).toBeLessThan(110);
      expect(exit).toBeGreaterThan(chicane + 60);
    }
  });
});

describe('tempo jazdy', () => {
  it('na wolnym torze i tak samo świeżych oponach Atakuj jest szybsze niż Normalnie, a Normalnie szybsze niż Oszczędzaj', () => {
    const lap = (t: Tempo): number => freshAlways(alone(t)).car('prz').lapTimes[1]!;
    const [save, normal, attack] = TEMPOS.map(lap) as [number, number, number];
    expect(normal - attack).toBeGreaterThan(0.7);
    expect(save - normal).toBeGreaterThan(1);
    expect(save - attack).toBeLessThan(6);
  });

  it('polecenie przed szykaną zmienia odstęp do #24, zanim auto go dogoni', () => {
    // to samo miejsce polecenia: 60 m po minięciu linii na drugim okrążeniu
    const gapAtChicane = (tempo: Tempo): number => {
      const race = queueRace(3);
      const car = race.car('prz');
      while (car.distance < 5793 + 60) race.advance();
      race.submit({ type: 'tempo', step: race.step, driverId: 'prz', tempo });
      while (car.distance < 5793 + 640) {
        race.advance();
        expect(car.held).toBe(false);
      }
      const gap = race.timing.gap(race.cars, 1, 2);
      return gap.kind === 'time' ? gap.seconds : NaN;
    };
    const [save, normal, attack] = TEMPOS.map(gapAtChicane) as [number, number, number];
    expect(attack).toBeLessThan(normal - 0.05);
    expect(save).toBeGreaterThan(normal + 0.1);
  });

  it('odstęp zależy od chwili wydania polecenia', () => {
    const gap = (at: number): number => {
      const race = spreadRace(3);
      while (race.car('prz').distance < at) race.advance();
      race.submit({ type: 'tempo', step: race.step, driverId: 'prz', tempo: 'save' });
      while (race.car('prz').distance < 5000) race.advance();
      const g = race.timing.gap(race.cars, 1, 2);
      return g.kind === 'time' ? g.seconds : NaN;
    };
    expect(gap(800)).toBeGreaterThan(gap(3000) + 0.3);
  });
});

describe('jazda gęsiego, wzorzec z wersji 0.1.1', () => {
  const closest = (race: Race): number => {
    let min = Infinity;
    finish(race, () => (min = Math.min(min, ...spacings(race))));
    return min;
  };

  it('Atakuj dogania rywala, zostaje za nim i nie przenika przez auto', () => {
    const race = queueRace(10, 'attack');
    const order = race.cars.map((c) => c.driverId).join();
    let min = Infinity;
    let heldSteps = 0;
    finish(race, () => {
      min = Math.min(min, ...spacings(race));
      heldSteps += race.car('prz').held ? 1 : 0;
      expect(
        race
          .order()
          .map((c) => c.driverId)
          .join(),
      ).toBe(order);
    });
    expect(heldSteps).toBeGreaterThan(60 * 60);
    expect(min).toBeGreaterThan(CAR.length + 1);
  });

  it('losowe zmiany tempa wszystkich aut nigdy nie prowadzą do nałożenia', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rnd = random(seed);
      const race = new Race({
        trackId: 'monza',
        laps: 3,
        // celowo ciasno: pola co 8 m, najszybsi z tyłu
        style: 'queue',
        grid: OLD_GRID.map((g, i) => ({ ...g, slot: i, pace: 0.985 + i * 0.01 })),
      });
      for (let step = 0; step < 60 * 260; step += 30 + Math.floor(rnd() * 400))
        race.submit({
          type: 'tempo',
          step,
          driverId: race.cars[Math.floor(rnd() * 4)]!.driverId,
          tempo: TEMPOS[Math.floor(rnd() * 3)]!,
        });
      expect(closest(race)).toBeGreaterThan(CAR.length + 0.4);
    }
  });
});

describe('czasy i różnice', () => {
  it('chwila minięcia linii uwzględnia część kroku', () => {
    expect(crossingTime(10, 12, 11.5, 100, 0.1)).toBeCloseTo(100.075, 9);
    expect(crossingTime(10, 12, 10, 100, 0.1)).toBeNull();
    expect(crossingTime(10, 12, 12, 100, 0.1)).toBeCloseTo(100.1, 9);
    expect(crossingTime(10, 12, 13, 100, 0.1)).toBeNull();
    expect(crossingTime(10, 10, 10, 100, 0.1)).toBeNull();
  });

  it('dokładna strata na wybranej linii zgadza się z równą jazdą obu aut', () => {
    const race = queueRace(3);
    const clock = new LineClock(5793 + 640, 4);
    while (clock.gap(1, 2) === null) {
      const before = race.cars.map((c) => c.distance);
      race.advance();
      race.cars.forEach((c, i) => clock.record(i, before[i]!, c.distance, race.time - DT, DT));
    }
    // #24 i #17 jadą tym samym tempem, więc strata nie zmienia się od startu
    const table = race.timing.gap(race.cars, 1, 2);
    expect(clock.gap(1, 2)!).toBeCloseTo(table.kind === 'time' ? table.seconds : NaN, 2);
    expect(clock.gap(1, 2)! * 60).not.toBe(Math.round(clock.gap(1, 2)! * 60));
  });

  it('przed pierwszym punktem pomiaru nie ma różnicy, potem jest czas w tym samym miejscu toru', () => {
    const race = spreadRace(3);
    expect(race.timing.gap(race.cars, 1, 2)).toEqual({ kind: 'none' });
    while (race.car('prz').distance < 1000) race.advance();
    const gap = race.timing.gap(race.cars, 1, 2);
    const k = Math.floor(race.car('prz').distance / race.timing.spacing);
    expect(gap).toEqual({ kind: 'time', seconds: race.timing.passage(2, k)! - race.timing.passage(1, k)! });
  });

  it('strata pełnego okrążenia jest podana w okrążeniach', () => {
    const race = spreadRace(10);
    while (race.car('lem').distance < 12000) race.advance();
    const cars = race.cars.map((c) => ({ ...c }));
    cars[2]!.distance = cars[1]!.distance - race.track.length - 10;
    expect(race.timing.gap(cars, 1, 2)).toEqual({ kind: 'laps', laps: 1 });
  });

  it('auto o okrążenie z tyłu kończy na najbliższym przejeździe przez linię po zwycięzcy', () => {
    const race = spreadRace(5);
    const last = race.car('var');
    while (last.lap < 5) race.advance();
    // w krótkim wyścigu nikt nie traci okrążenia, więc trzeba je w teście odjąć ręcznie
    last.lap = 4;
    last.distance -= race.track.length;
    last.lapTimes.pop();
    finish(race);
    expect(last.lapTimes).toHaveLength(4);
    expect(last.finishPlace).toBe(5);
    expect(race.timing.gap(race.cars, 0, 3)).toEqual({ kind: 'laps', laps: 1 });
  });

  it('suma sektorów i czasu okrążenia się zgadza', () => {
    const race = spreadRace(3);
    const car = race.car('prz');
    while (car.lap < 2 || car.sectors.length < 2) race.advance();
    expect(car.sectors[0]!).toBeGreaterThan(20);
    expect(car.sectors[1]!).toBeGreaterThan(20);
    const two = car.sectors[0]! + car.sectors[1]!;
    while (car.lap < 3) race.advance();
    expect(car.lapTimes[1]! - two).toBeGreaterThan(18);
  });
});
