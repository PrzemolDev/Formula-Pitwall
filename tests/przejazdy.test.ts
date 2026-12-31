/** Przejazdy w treningu i kwalifikacjach: przygotowanie, tempo gracza, przerwana próba, programy i dane o okrążeniach. */
import { describe, expect, it } from 'vitest';
import { DT } from '../src/sim/params.ts';
import { sessionRules, type RunOrder, type SessionKind } from '../src/sim/quali.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { trackInfo } from '../src/sim/track.ts';

const ME = 'prz';
const open = (kind: SessionKind, cars = 5, human = true, seed = 3): Race => {
  const { lap, laps } = trackInfo('spielberg');
  const setup = { ...DEFAULT_SETUP, track: 'spielberg', cars, laps: 10 } as typeof DEFAULT_SETUP;
  return new Race(
    setupConfig(setup, seed, human ? undefined : new Set(), undefined, {
      session: sessionRules(kind, lap, cars),
      ...{ tyreLaps: laps, skyLaps: 14 },
    }),
  );
};
const mine = (race: Race) => race.session!.state.runners[race.cars.findIndex((c) => c.driverId === ME)]!;
const order = (race: Race, o: RunOrder): void => race.submit({ type: 'run', step: race.step, driverId: ME, ...o });
const until = (race: Race, done: () => boolean, limit = 900): void => {
  for (const end = race.step + limit / DT; !done() && race.step < end;) race.advance();
  expect(done(), 'sesja nie doszła do tej chwili').toBe(true);
};

describe('przejazdy', () => {
  it('przed linią auto się przygotowuje, a tempo wybrane na wyjeździe obowiązuje od początku próby', () => {
    const race = open('quali');
    order(race, { run: 'go', compound: 'S' });
    until(race, () => mine(race).stage === 'out');
    race.submit({ type: 'tempo', step: race.step, driverId: ME, tempo: 'normal' });
    until(race, () => mine(race).stage === 'prep', 200);
    until(race, () => mine(race).stage === 'timed', 60);
    expect(race.car(ME).tempo).toBe('normal');
  });

  it('przerwana próba nie daje czasu, auto zostaje na torze i zaczyna następną na tych samych oponach', () => {
    const race = open('quali');
    order(race, { run: 'go', compound: 'S' });
    until(race, () => mine(race).stage === 'timed');
    const { set } = race.car(ME).tyres;
    order(race, { run: 'abort' });
    until(race, () => mine(race).stage === 'abort', 5);
    until(race, () => mine(race).stage === 'timed', 300);
    expect(race.car(ME).tyres.set).toBe(set);
    expect(mine(race).attempts).toEqual([]);
    until(race, () => mine(race).attempts.length === 1, 200);
    expect(mine(race).attempts[0]!.why).toBe('');
  });

  it('długi przejazd w treningu liczy okrążenia jedno po drugim i opisuje każde z nich', () => {
    const race = open('practice');
    order(race, { run: 'program', program: 'race' });
    order(race, { run: 'go', compound: 'M' });
    until(race, () => mine(race).attempts.length >= 3, 500);
    const runs = mine(race).attempts.map((a) => a.run!);
    expect(runs.map((r) => r.order)).toEqual([1, 2, 3]);
    expect(new Set(runs.map((r) => r.set)).size).toBe(1);
    for (const r of runs) {
      expect(r.tempo).toBe('normal');
      expect(r.worn).toBeLessThan(r.wear);
      expect(r.held.length).toBe(3);
    }
  });

  it('program wybiera się tylko w treningu, a nieznany serwer odrzuca', () => {
    const race = open('quali');
    order(race, { run: 'program', program: 'race' });
    until(race, () => race.events.some((e) => e.kind === 'run-refused'), 2);
    expect(mine(race).program).toBe('engineer');
  });

  it('inżynierowie nie wypuszczają wszystkich naraz, a po próbie zawsze podają powód', () => {
    const race = open('quali', 10, false);
    const left: number[] = [];
    const was = race.session!.state.runners.map((r) => r.runs);
    until(race, () => {
      race.session!.state.runners.forEach((r, i) => {
        if (r.runs > was[i]!) left.push(race.time);
        was[i] = r.runs;
      });
      return race.session!.state.results.length === 1;
    });
    const gaps = left.slice(1).map((t, k) => t - left[k]!);
    expect(left.length).toBeGreaterThanOrEqual(10);
    expect(Math.min(...gaps)).toBeGreaterThan(1);
    const plans = race.events.filter((e) => e.kind === 'run-plan');
    expect(plans.length).toBeGreaterThan(0);
    for (const e of plans) expect(['cool', 'safe', 'worn', 'fresh', 'time']).toContain(e.reason);
  });
});
