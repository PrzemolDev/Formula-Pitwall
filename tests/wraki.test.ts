import { describe, expect, it } from 'vitest';
import { CAR } from '../src/sim/params.ts';
import type { GridEntry } from '../src/sim/types.ts';
import { Race } from '../src/sim/race.ts';
import { clearPath } from '../src/sim/safety-car.ts';
import { around } from '../src/sim/seen.ts';
import { wreck } from './helpers.ts';

const race = (trackId: string, cars = 3): Race => {
  const made = new Race({
    trackId,
    laps: 6,
    seed: 9,
    grid: Array.from({ length: cars }, (_, slot): GridEntry => ({
      ...{ driverId: `d${slot}`, slot, pace: 1.002 - slot * 0.0004, tempo: 'normal', box: slot },
      rival: { defends: false, tempos: [], stops: [] },
    })),
  });
  while (made.car('d0').distance < made.track.length * 1.4) made.advance();
  return made;
};

describe('rozbite auto na drodze', () => {
  it.each([
    ['monaco', 0],
    ['monaco', 1.6],
    ['monza', -1.2],
  ])('%s: auto zatrzymane tuż za wrakiem cofa, omija go i jedzie dalej (przesunięcie %f m)', (trackId, shift) => {
    const run = race(trackId);
    const out = wreck(run, 'd0', 'line');
    const stuck = run.car('d1');
    Object.assign(stuck, {
      distance: out.distance - CAR.length - 0.3,
      lateral: out.lateral + shift,
      lateralSpeed: 0,
      speed: 0,
    });
    // trzecie auto dojeżdża z tyłu i też nie może zostać za nimi na zawsze
    run.car('d2').distance = out.distance - 250;
    const contacts = run.events.filter((e) => e.kind === 'contact').length;
    for (let k = 0; k < 25 * 60; k++) run.advance();
    expect(around(out.distance, stuck.distance, run.track.length)).toBeGreaterThan(50);
    expect(around(out.distance, run.car('d2').distance, run.track.length)).toBeGreaterThan(20);
    expect(run.events.filter((e) => e.kind === 'contact').length).toBe(contacts);
  });

  it('dwa wraki po obu stronach wąskiej drogi: stojące auta przejeżdżają między nimi, a Safety Car nikogo nie dotyka', () => {
    const run = race('monaco', 6);
    const near = wreck(run, 'd3', 'line');
    const far = wreck(run, 'd1', 'line');
    Object.assign(near, { lateral: -1.5 });
    Object.assign(far, { lateral: 2.8, distance: near.distance + 17 });
    // dwa zdrowe auta zatrzymały się tuż przed pierwszym wrakiem
    [6.5, 15].forEach((gap, k) =>
      Object.assign(run.car(`d${4 + k}`), { distance: near.distance - gap, lateral: 1, lateralSpeed: 0, speed: 0 }),
    );
    let freed = Infinity;
    while (!run.over && run.step < 60 * 260) {
      run.advance();
      const past = ['d4', 'd5'].every((id) => around(far.distance, run.car(id).distance, run.track.length) > 20);
      if (past && freed === Infinity) freed = run.time;
      const { safetyCar: sc } = run.control!.state;
      if (sc && !sc.pit)
        for (const c of run.cars)
          if (!c.pit && !c.out?.cleared && Math.abs(sc.lateral - c.lateral) < CAR.width - 0.05)
            expect(
              Math.abs(around(sc.distance, c.distance, run.track.length)),
              `${c.driverId} ${run.time}`,
            ).toBeGreaterThan(CAR.length - 0.4);
    }
    expect(freed - near.out!.at).toBeLessThan(45);
    expect(run.events.filter((e) => e.kind === 'contact' && e.time > near.out!.at)).toEqual([]);
  });

  it('Safety Car wybiera miejsce, z którego mija kilka przeszkód naraz, a przy jednej jedzie stroną, gdzie jest więcej toru', () => {
    expect(clearPath(0, 0, [], 4)).toBe(0);
    expect(clearPath(3, 3, [-1], 4)).toBe(3);
    expect(clearPath(-1, -1, [-1.5], 4)).toBeGreaterThan(-1.5 + CAR.width);
    // z lewej stoi wrak, z prawej tuż przed nim auto: jedyne wolne miejsce jest na prawo od obu
    expect(clearPath(0, 0, [0.8, -1.7], 4)).toBeGreaterThan(0.8 + CAR.width);
    // wszystkich naraz ominąć się nie da, więc najpierw liczą się najbliższe
    expect(Math.abs(clearPath(0, 0, [-1.5, 2.8], 4) + 1.5)).toBeGreaterThan(CAR.width);
  });

  it('wrak, który nagle pojawia się przed rozpędzonym autem, zostaje ominięty bez kontaktu, z której strony by nie stał', () => {
    for (const [trackId, at, gap] of [
      ['monza', 0.811, 151],
      ['monza', 0.373, 199],
      ['monza', 0.432, 110],
      ['monaco', 0.3, 110],
      ['monaco', 0.62, 120],
    ] as const)
      for (const share of [-0.8, -0.3, 0.1, 0.5, 0.8]) {
        const run = new Race({
          trackId,
          laps: 6,
          seed: 3,
          grid: [0, 1].map((slot): GridEntry => ({ driverId: `d${slot}`, slot, pace: 1, tempo: 'normal' })),
        });
        const me = run.car('d1');
        while (me.distance < run.track.length * at) run.advance();
        const lateral = share * (run.track.halfWidth - 1);
        const out = wreck(run, 'd0', 'line');
        Object.assign(out, { lateral, distance: me.distance + gap });
        out.trouble = { ...out.trouble!, side: lateral > 0 ? 1 : -1, from: lateral };
        const contacts = run.events.length;
        for (let k = 0; k < 25 * 60 && around(out.distance, me.distance, run.track.length) < 20; k++) run.advance();
        expect(
          run.events.slice(contacts).filter((e) => e.kind === 'contact'),
          `${trackId} ${at} ${share}`,
        ).toEqual([]);
        expect(around(out.distance, me.distance, run.track.length)).toBeGreaterThan(19);
      }
  });

  it('stojące auto omija się z zapasem po tej stronie, po której jest więcej toru, także gdy odbiło się od bariery', () => {
    for (const [lateral, side] of [
      [-2.2, 1],
      [2.2, -1],
      [-0.8, -1],
    ] as const) {
      const run = race('monza', 2);
      const out = wreck(run, 'd0', 'line');
      Object.assign(out, { lateral, distance: out.distance + 150 });
      out.trouble = { ...out.trouble!, side, from: lateral };
      const car = run.car('d1');
      let closest = Infinity;
      for (let k = 0; k < 30 * 60; k++) {
        run.advance();
        if (Math.abs(around(out.distance, car.distance, run.track.length)) < CAR.length)
          closest = Math.min(closest, Math.abs(car.lateral - out.lateral));
      }
      expect(closest).toBeGreaterThan(CAR.width + 0.3);
      expect(closest).toBeLessThan(Infinity);
    }
  });

  it('żółta flaga świeci przy rozbitym aucie od pierwszego kroku do uprzątnięcia, w obu odcinkach naraz', () => {
    const run = race('monza', 4);
    const { sectors } = run.officials;
    const one = wreck(run, 'd1', 'line');
    const two = wreck(run, 'd2', 'edge');
    two.distance = one.distance - run.track.length / sectors;
    let steps = 0;
    while (!(one.out!.cleared && two.out!.cleared)) {
      run.advance();
      for (const c of [one, two]) if (!c.out!.cleared) expect(run.officials.yellowAt(c.distance, run.time)).toBe(true);
      if (++steps > 60 * 600) throw new Error('nikt ich nie uprzątnął');
    }
    expect(steps).toBeGreaterThan(60 * 15);
  });

  it('jedno spóźnione auto nie wstrzymuje służb: tor jest wolny w ułamku okrążenia od dojazdu lidera do Safety Cara', () => {
    const run = race('monaco', 5);
    wreck(run, 'd3', 'line');
    const when = (kind: string): number | undefined => run.events.findLast((e) => e.kind === kind)?.time;
    while (!when('sc-led')) {
      run.advance();
      // ostatnie auto jedzie pół okrążenia za resztą
      if (when('sc') && run.time - when('sc')! < 1)
        run.car('d4').distance = run.car('d0').distance - run.track.length * 0.6;
      if (run.time > 900) throw new Error('Safety Car nie zebrał stawki');
    }
    while (!when('cleared')) run.advance();
    expect(when('cleared')! - when('sc-led')!).toBeLessThan(45);
    while (!when('sc-end') && !run.over) run.advance();
    expect(when('sc-in')).toBeGreaterThan(when('sc-led')!);
  });
});
