/** Powtórka po mecie: przewinięcie daje ten sam wyścig co oglądanie od startu, a zły zapis nie udaje dobrego. */
import { describe, expect, it } from 'vitest';
import { Trail } from '../src/app/replay/trail.ts';
import { MOST_STATES, Tape } from '../src/app/replay/tape.ts';
import { Race } from '../src/sim/race.ts';
import { configMark, record, stateHash, type Recording } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, PLAYER_ID, RIVAL_ID, setupConfig, type RaceSetup } from '../src/sim/setup.ts';
import { trial } from '../src/sim/pit/trials.ts';
import type { RaceConfig } from '../src/sim/types.ts';

function run(config: RaceConfig, orders: (race: Race) => void = () => undefined): Race {
  const race = new Race(config);
  while (race.phase !== 'finished') {
    orders(race);
    race.advance();
  }
  return race;
}
const raced = (setup: Partial<RaceSetup>, seed: number, orders?: (race: Race) => void): Recording =>
  record(run(setupConfig({ ...DEFAULT_SETUP, ...setup }, seed), orders));
function ready(rec: Recording): Tape {
  const tape = new Tape(rec, PLAYER_ID);
  while (!tape.prepare(1000));
  expect(tape.problem).toBeNull();
  return tape;
}
/** Wyścig z powtórki doprowadzony do podanego kroku. */
function at(tape: Tape, step: number): Race {
  const race = tape.load(step);
  while (race.step < step) race.advance();
  return race;
}
const orders = (race: Race): void => {
  if (race.step === 1200) race.submit({ type: 'tempo', step: 1200, driverId: PLAYER_ID, tempo: 'attack' });
  if (race.step === 4000) race.submit({ type: 'defend', step: 4000, driverId: PLAYER_ID });
  if (race.step === 5000) race.submit({ type: 'pit', step: 5000, driverId: PLAYER_ID, compound: 'S', lap: 1 });
  if (race.step === 5100) race.submit({ type: 'tempo', step: 5100, driverId: RIVAL_ID, tempo: 'save' });
};

describe('taśma', () => {
  const rec = raced({ laps: 3 }, 11, orders);
  const tape = ready(rec);

  it('przewinięcie w dowolną stronę daje ten sam stan co oglądanie od startu', () => {
    const linear = new Race(rec.config);
    for (const c of rec.commands) linear.submit(c);
    const wanted = [900, 1201, 5003, 7777, 9000, rec.step - 1, rec.step];
    const hashes = new Map<number, string>();
    const views = new Map<number, string>();
    while (linear.step < rec.step) {
      linear.advance();
      if (!wanted.includes(linear.step)) continue;
      hashes.set(linear.step, stateHash(linear));
      views.set(
        linear.step,
        JSON.stringify([linear.cars, linear.events, linear.officials.state, linear.control?.state]),
      );
    }
    for (const step of [...wanted, ...[...wanted].reverse()]) {
      const race = at(tape, step);
      expect(stateHash(race)).toBe(hashes.get(step));
      expect(JSON.stringify([race.cars, race.events, race.officials.state, race.control?.state])).toBe(views.get(step));
    }
    expect(stateHash(at(tape, rec.step))).toBe(rec.hash);
  });

  it('wielokrotne oglądanie niczego nie zmienia w zapisie ani w klasyfikacji', () => {
    const before = JSON.stringify(rec);
    const order = at(tape, rec.step)
      .order()
      .map((c) => [c.driverId, c.finishTime, c.penalty]);
    for (let i = 0; i < 3; i++) {
      const race = at(tape, 100);
      while (race.step < rec.step) race.advance();
      expect(race.order().map((c) => [c.driverId, c.finishTime, c.penalty])).toEqual(order);
    }
    expect(JSON.stringify(rec)).toBe(before);
  });

  it('trzyma ograniczoną liczbę stanów', () => {
    const long = ready(raced({ laps: 16, track: 'monaco' }, 3));
    expect(long.size.states).toBeLessThanOrEqual(MOST_STATES);
    expect(long.size.characters).toBeLessThan(25e6);
  });

  it('ślady spisane krok po kroku zaczynają się na starcie i kończą z wyścigiem', () => {
    const { trail } = tape;
    expect(trail.count(5)).toBe(0);
    expect(trail.count(60)).toBe(10);
    expect(trail.drives(0)).toHaveLength(rec.config.grid.length);
    expect(trail.slides.length).toBeGreaterThan(0);
    const middle = trail.slides[trail.slides.length >> 1]!.step;
    const next = trail.slideAfter(middle);
    expect(trail.slides[next - 1]!.step).toBe(middle);
    expect(trail.slides[next]?.step ?? Infinity).toBeGreaterThan(middle);
    expect(new Trail().slideAfter(10)).toBe(0);
  });
});

describe('zły zapis', () => {
  const rec = raced({ laps: 1 }, 5);
  const reason = (change: Partial<Recording>): string | null => {
    const tape = new Tape({ ...rec, ...change }, PLAYER_ID);
    while (!tape.prepare(1000));
    expect(tape.ready).toBe(false);
    return tape.problem;
  };
  it('inna wersja gry, przepisów i zmieniona obsada mają własny powód', () => {
    expect(reason({ model: 21 })).toMatch(/wersji/);
    expect(reason({ model: rec.model + 1 })).toMatch(/wersji/);
    expect(reason({ rules: 'stare' })).toMatch(/przepisach/);
    expect(reason({ config: { ...rec.config, laps: 2 } })).toMatch(/uszkodzony/);
    expect(reason({ step: 1.5 })).toMatch(/uszkodzony/);
  });
  it('zapis, który daje inny wyścig, nie jest pokazywany', () => {
    expect(reason({ hash: '00000000' })).toMatch(/nie zgadza się/);
    const command = { type: 'tempo', step: 900, driverId: PLAYER_ID, tempo: 'save' } as const;
    expect(reason({ commands: [command] })).toMatch(/nie zgadza się/);
    const config = { ...rec.config, trackId: 'nie-ma' };
    expect(reason({ config, configMark: configMark(config) })).toMatch(/nie zgadza się/);
  });
});

describe('ważne chwile', () => {
  const kinds = (rec: Recording) => ready(rec).moments;
  it('start i meta są zawsze, a fragmenty mieszczą się w wyścigu i idą po kolei', () => {
    for (const seed of [1, 2, 3]) {
      const list = kinds(raced({ laps: 3 }, seed));
      expect(list[0]!.kind).toBe('start');
      expect(list.some((m) => m.kind === 'finish')).toBe(true);
      expect(list.length).toBeLessThanOrEqual(20);
      list.forEach((m, i) => {
        expect(m.from).toBeLessThan(m.step);
        expect(m.to).toBeGreaterThan(m.step);
        if (i) expect(m.step).toBeGreaterThanOrEqual(list[i - 1]!.step);
      });
    }
  });
  it('zmiana pozycji przez zjazd do boksu to postój, a nie wyprzedzenie', () => {
    let leader = '';
    // ziarno spokojnego wyścigu i mniejsza stawka: lista ma najwyżej 20 chwil i w bardzo ciekawym wyścigu postój
    // przegrywa z walką
    const rec = raced({ laps: 5, cars: 5 }, 4, (race) => {
      if (race.step !== 6000) return;
      leader = race.order()[0]!.driverId;
      race.submit({ type: 'pit', step: 6000, driverId: leader, compound: 'H', lap: 2 });
    });
    const list = kinds(rec);
    const stop = list.find((m) => m.kind === 'pit' && m.who === leader)!;
    expect(stop.places[0]).toBe(1);
    expect(stop.places[1]).toBeGreaterThan(1);
    const during = (m: { step: number }): boolean => m.step > stop.step && m.step < stop.to - 300;
    expect(list.filter((m) => m.kind === 'pass' && during(m) && [m.who, m.other].includes(leader))).toEqual([]);
  });
  it('wypadek z Safety Carem ma na liście jedno i drugie', () => {
    const list = kinds(record(run(trial('safety-car')!.config)));
    expect(list.some((m) => m.kind === 'crash')).toBe(true);
    expect(list.some((m) => m.kind === 'sc' || m.kind === 'vsc')).toBe(true);
  });
});
