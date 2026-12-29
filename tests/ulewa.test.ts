import { afterEach, describe, expect, it } from 'vitest';
import { rainLoop } from '../src/audio/synth.ts';
import { Radio, type RadioFacts } from '../src/audio/radio.ts';
import { rearLight } from '../src/render/scene/rear-lights.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import { puddleAt } from '../src/sim/water.ts';
import { finish } from './helpers.ts';
import { Wire, world } from './net-helpers.ts';

const race = (change: Partial<RaceSetup>, seed = 7): Race =>
  new Race(setupConfig({ ...DEFAULT_SETUP, ...change }, seed));
const RAIN = { weather: 'rain' } as const;

describe('ulewa w wyścigu', () => {
  it('wszyscy ruszają na W i po każdym zjeździe dostają świeży komplet W', () => {
    const r = race({ ...RAIN, laps: 5, stops: 'one' });
    expect(r.cars.map((c) => c.tyres.compound)).toEqual(['W', 'W', 'W', 'W']);
    r.submit({ type: 'pit', step: 0, driverId: 'prz', compound: 'W', lap: 2 });
    finish(r);
    const stops = r.cars.flatMap((c) => c.pits);
    expect(stops.length).toBeGreaterThanOrEqual(2);
    for (const p of stops) expect(p.compound).toBe('W');
    for (const c of r.cars) expect(c.tyres.compound).toBe('W');
    expect(r.car('prz').tyres.set).toBe(1);
  });

  it('rywal z planem zjazdu po S albo H w ulewie też dostaje W', () => {
    const { grid, ...config } = setupConfig({ ...DEFAULT_SETUP, ...RAIN, laps: 5 }, 7);
    const planned = grid.map((g, i) => ({
      ...g,
      rival: { defends: false, tempos: [], stops: [{ lap: 2, compound: i % 2 ? ('S' as const) : ('H' as const) }] },
    }));
    const r = finish(new Race({ ...config, grid: planned }));
    const fitted = r.cars.flatMap((c) => c.pits.map((p) => p.compound));
    expect(fitted.length).toBeGreaterThanOrEqual(3);
    expect(new Set(fitted)).toEqual(new Set(['W']));
  });

  it('symulacja nie przyjmie opon na suchy tor w ulewie ani W na suchym, także z ręcznie dopisanego polecenia', () => {
    for (const [change, wrong] of [
      [RAIN, ['S', 'M', 'H']],
      [{}, ['W']],
    ] as const)
      for (const compound of wrong) {
        const r = race(change);
        expect(() => r.submit({ type: 'pit', step: 0, driverId: 'prz', compound, lap: 1 })).toThrow();
        expect(r.car('prz').box).toBeNull();
      }
  });

  it('DRS jest wyłączony, nawet gdy ustawienia mówią inaczej, a na suchym działa jak dotąd', () => {
    const wet = race({ ...RAIN, drs: 'long', laps: 3 });
    let opened = 0;
    finish(wet, () => (opened += wet.cars.filter((c) => c.drs).length));
    expect(opened).toBe(0);
    const dry = race({ laps: 3 });
    finish(dry, () => (opened += dry.cars.filter((c) => c.drs).length));
    expect(opened).toBeGreaterThan(0);
  });

  it('w ulewie okrążenie jest wyraźnie wolniejsze, ale jazda pozostaje płynna', () => {
    const lap = (change: Partial<RaceSetup>): number => {
      const r = finish(race({ ...change, laps: 3 }));
      return Math.min(...r.cars.flatMap((c) => c.lapTimes));
    };
    for (const track of ['monza', 'monaco', 'spielberg']) {
      const [dry, wet] = [lap({ track }), lap({ track, ...RAIN })];
      expect(wet / dry).toBeGreaterThan(1.06);
      expect(wet / dry).toBeLessThan(1.25);
    }
  });

  it('noc nie zmienia niczego w wyścigu: te same polecenia dają ten sam wynik co do kroku', () => {
    for (const weather of ['dry', 'rain'] as const) {
      const [day, night] = (['day', 'night'] as const).map((timeOfDay) => {
        const r = race({ weather, timeOfDay, laps: 3 });
        r.submit({ type: 'tempo', step: 600, driverId: 'prz', tempo: 'attack' });
        return finish(r);
      });
      expect(JSON.stringify(night!.cars)).toBe(JSON.stringify(day!.cars));
    }
  });

  it('zapis wyścigu pamięta porę dnia i pogodę, a dawny zapis bez nich to suchy dzień', () => {
    const r = race({ ...RAIN, timeOfDay: 'night' });
    for (let i = 0; i < 1500; i++) r.advance();
    const back = verify(record(r));
    expect(back.matches).toBe(true);
    expect(back.race.config).toMatchObject({ timeOfDay: 'night', weather: 'rain' });
    const { timeOfDay: _, weather: __, ...old } = setupConfig(DEFAULT_SETUP, 7);
    const plain = new Race(old);
    expect(plain.track.wet).toBe(false);
    const now = race({});
    for (let i = 0; i < 1500; i++) {
      plain.advance();
      now.advance();
    }
    expect(JSON.stringify(plain.cars)).toBe(JSON.stringify(now.cars));
  });

  it('mokry i suchy tor to osobne obiekty: ulewa nie zostawia śladu w następnym wyścigu', () => {
    const before = JSON.stringify(finish(race({})).cars);
    finish(race(RAIN));
    expect(JSON.stringify(finish(race({})).cars)).toBe(before);
    expect(getTrack('monza')).not.toBe(getTrack('monza', true));
    expect(getTrack('monza').hold).toBe(1);
  });
});

describe('ulewa w sieci', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());

  it('gospodarz wybiera noc i ulewę, a serwer odrzuca opony na suchy tor', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    const guest = w.join(new Wire(40, 20));
    w.run(1);
    guest.client.setup({ weather: 'rain' });
    w.run(1);
    expect(w.room.state.weather).toBe('dry');
    host.client.setup({ timeOfDay: 'night', weather: 'rain' });
    w.run(1);
    expect(guest.client.room).toMatchObject({ timeOfDay: 'night', weather: 'rain' });
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(20);
    for (const p of [host, guest])
      expect(p.session.race.cars.map((c) => c.tyres.compound)).toEqual(['W', 'W', 'W', 'W']);
    guest.session.order('', 'lem', { type: 'pit', compound: 'S', lap: 1 });
    w.run(1);
    expect(guest.session.refusal).toMatch(/deszczowe W/);
    expect(w.room.race!.car('lem').box).toBeNull();
    guest.session.order('', 'lem', { type: 'pit', compound: 'W', lap: 1 });
    w.run(1);
    expect(w.room.race!.car('lem').box).toEqual({ compound: 'W', lap: 1 });
    // odświeżenie strony wraca do tej samej nocy i ulewy
    guest.refresh();
    w.run(3);
    expect(guest.session.race.config).toMatchObject({ timeOfDay: 'night', weather: 'rain' });
    expect(w.same([host, guest])).toBe(true);
  });

  it('po nocnej ulewie rewanż w suchy dzień zaczyna się bez W i z DRS', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    w.run(1);
    host.client.setup({ timeOfDay: 'night', weather: 'rain' });
    w.run(1);
    host.client.start();
    w.run(15);
    host.client.backToLobby();
    w.run(1);
    host.client.setup({ timeOfDay: 'day', weather: 'dry' });
    w.run(1);
    host.client.start();
    w.run(15);
    const { race: r } = host.session;
    expect(r.track.wet).toBe(false);
    expect(r.cars.some((c) => c.tyres.compound === 'W')).toBe(false);
    expect(r.config).toMatchObject({ timeOfDay: 'day', weather: 'dry', drs: 'on' });
    expect(stateHash(r)).toBeTruthy();
  });
});

describe('obraz i dźwięk ulewy', () => {
  it('czerwone światło w ulewie mruga cały czas, a na sucho pokazuje samo hamowanie', () => {
    const blinks = (braking: boolean): { low: number; high: number; flashes: number } => {
      const levels = Array.from({ length: 600 }, (_, i) => rearLight(true, braking, i / 60, 0.3));
      const flashes = levels.filter((v, i) => i > 0 && v > 0.7 && levels[i - 1]! <= 0.7).length;
      return { low: Math.min(...levels), high: Math.max(...levels), flashes };
    };
    const [free, braking] = [blinks(false), blinks(true)];
    expect(free.low).toBe(0);
    expect(braking.low).toBeGreaterThan(0.3);
    for (const { high, flashes } of [free, braking]) {
      expect(high).toBe(1);
      // więcej niż trzy błyski na sekundę męczyłyby oczy
      expect(flashes / 10).toBeGreaterThan(2);
      expect(flashes / 10).toBeLessThan(3);
    }
    expect(rearLight(false, false, 1, 0)).toBe(0);
    expect(rearLight(false, true, 1.3, 0)).toBe(1);
  });

  it('kałuże leżą przy krawędziach i zawsze w tych samych miejscach, a linia jazdy jest prawie wolna', () => {
    for (const id of ['monza', 'monaco', 'spielberg']) {
      const track = getTrack(id, true);
      const count = (lateral: number): number => {
        let wet = 0;
        for (let s = 0; s < track.length; s += 2) if (puddleAt(track, s, lateral) > 0) wet++;
        return wet / (track.length / 2);
      };
      const edge = count(track.halfWidth) + count(-track.halfWidth);
      expect(edge).toBeGreaterThan(0.1);
      expect(edge).toBeLessThan(0.9);
      expect(count(0)).toBeLessThan(edge / 2);
      expect(count(0)).toBe(count(0));
    }
  });

  it('pętla deszczu nie jest pusta ani przesterowana, a dach brzmi niżej', () => {
    const bright = (data: Float32Array): number => {
      let turns = 0;
      for (let i = 1; i < data.length; i++) if (data[i]! >= 0 !== data[i - 1]! >= 0) turns++;
      return turns / data.length;
    };
    const [open, roof] = [rainLoop(false), rainLoop(true)];
    for (const data of [open, roof]) {
      const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak).toBeCloseTo(0.8, 1);
      expect(Math.sqrt(data.reduce((m, v) => m + v * v, 0) / data.length)).toBeGreaterThan(0.03);
    }
    expect(bright(roof)).toBeLessThan(bright(open) * 0.7);
  });

  it('inżynier raz wyjaśnia brak DRS w ulewie i nie mówi o nim na sucho', () => {
    const said = (rain: boolean): string[] => {
      const lines: string[] = [];
      const radio = new Radio({ say: (id) => lines.push(id), hush: () => undefined });
      const facts = {
        ...{ time: 0, toStart: 0, track: 'monza', me: 'prz', names: {}, order: ['prz'], grid: 1, lap: 1, laps: 5 },
        ...{ ahead: null, behind: null, yellow: false, trouble: false, mustGiveBack: false, pending: false },
        ...{ penalty: 0, finished: false, over: false, rain },
      } satisfies RadioFacts;
      for (let t = 0; t < 200; t += 0.1) radio.update({ ...facts, time: t }, 0.1);
      return lines.filter((l) => l === 'deszcz-drs');
    };
    expect(said(true)).toHaveLength(1);
    expect(said(false)).toHaveLength(0);
  });
});
