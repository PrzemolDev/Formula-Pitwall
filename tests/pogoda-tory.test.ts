import { describe, expect, it } from 'vitest';
import type { Compound } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';

/** Zmienna pogoda na nowych torach: samotna jazda, więc czasy różnią się tylko oponami i wodą, a nie ruchem. */
type Stop = readonly [lap: number, tyres: Compound];
const alone = (change: Partial<RaceSetup>, tyres: Compound): Race => {
  const config = setupConfig({ ...DEFAULT_SETUP, weather: 'dynamic', cars: 5, ...change }, 1);
  const me = config.grid.find((g) => g.driverId === 'prz')!;
  return new Race({ ...config, grid: [{ ...me, slot: 0, tyres }] });
};
const drive = (race: Race, stops: readonly Stop[]): number => {
  const car = race.car('prz');
  const left = [...stops];
  while (race.phase !== 'finished') {
    const next = left[0];
    if (next && car.lap === next[0] && !car.pit && !car.box) {
      race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: next[1], lap: next[0] });
      left.shift();
    }
    race.advance();
  }
  expect(car.pits.map((p) => [p.lap, p.compound])).toEqual(stops);
  return car.finishTime!;
};

describe('Spa: deszcz w środku wyścigu', () => {
  const setup = { track: 'spa', sky: 'cycle', laps: 20 } as const;

  it('front przechodzi nad torem odcinek po odcinku, więc początek deszczu nie jest wszędzie naraz', () => {
    const race = alone(setup, 'M');
    const water = race.water!;
    const wetAt = new Float64Array(water.zones);
    while (wetAt.some((t) => t === 0) && race.time < 1500) {
      race.advance();
      water.line.forEach((w, k) => (wetAt[k] ||= w > 0.1 ? race.time : 0));
    }
    expect(Math.min(...wetAt)).toBeGreaterThan(0);
    expect(Math.max(...wetAt) - Math.min(...wetAt)).toBeGreaterThan(15);
  });

  it('zjazd po przejściówki i z powrotem po slicki jest szybszy niż pozostanie na slickach', () => {
    const stay = drive(alone(setup, 'M'), [[13, 'S']]);
    const change = drive(alone(setup, 'M'), [
      [6, 'I'],
      [13, 'S'],
    ]);
    expect(stay - change).toBeGreaterThan(60);
  });
});

describe('Interlagos: start w ulewie i przesychająca linia', () => {
  const setup = { track: 'interlagos', sky: 'drying', laps: 20 } as const;

  it('linia jazdy schnie szybciej niż reszta jezdni, a tor poza nią długo zostaje mokry', () => {
    const race = alone(setup, 'W');
    const water = race.water!;
    expect(water.level).toBeGreaterThan(0.6);
    while (water.level > 0.12 && race.time < 1500) race.advance();
    expect(water.level).toBeLessThanOrEqual(0.12);
    expect(water.side.reduce((a, b) => a + b, 0) / water.zones).toBeGreaterThan(2 * water.level);
  });

  it('przejście z deszczowych przez przejściówki na slicki jest szybsze niż późny zjazd z deszczowych', () => {
    const change = drive(alone(setup, 'W'), [
      [3, 'I'],
      [7, 'M'],
    ]);
    const stay = drive(alone(setup, 'W'), [[12, 'M']]);
    expect(stay - change).toBeGreaterThan(20);
  });
});
