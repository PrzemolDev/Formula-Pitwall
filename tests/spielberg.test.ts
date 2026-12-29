import { describe, expect, it } from 'vitest';
import { distanceBoards } from '../src/render/scene/boards.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { planFor } from '../src/render/trackside/places.ts';
import { brakingZones } from '../src/sim/corners.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import type { Tempo } from '../src/sim/params.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { record, replay, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, raceConfig, setupConfig } from '../src/sim/setup.ts';
import { SPIELBERG_X, SPIELBERG_Z } from '../src/sim/spielbergLine.ts';
import { getTrack, LANES, mod } from '../src/sim/track.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodies, finish } from './helpers.ts';

const t = getTrack('spielberg');

describe('tor Spielberg', () => {
  it('leży na nitce z danych i ma właściwą długość, więc nie rozmija się z otoczeniem', () => {
    const N = SPIELBERG_X.length;
    let worst = 0;
    for (let i = 0; i < t.n; i++) {
      let best = Infinity;
      for (let k = 0; k < N; k++) {
        const [ax, az] = [SPIELBERG_X[k]!, SPIELBERG_Z[k]!];
        const [dx, dz] = [SPIELBERG_X[(k + 1) % N]! - ax, SPIELBERG_Z[(k + 1) % N]! - az];
        const u = Math.min(1, Math.max(0, ((t.x[i]! - ax) * dx + (t.z[i]! - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(t.x[i]! - ax - dx * u, t.z[i]! - az - dz * u));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThan(1);
    expect(Math.abs(t.length - 4326)).toBeLessThan(4326 * 0.01);
  });

  it('jedzie się zgodnie z zegarem, a zakręty idą po kolei i skręcają we właściwą stronę', () => {
    let turned = 0;
    for (let i = 0; i < t.n; i++) turned += t.curvature[i]! * t.ds;
    expect(turned).toBeCloseTo(2 * Math.PI, 0);
    const s = t.corners.map((c) => c.s);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    for (const c of t.corners.filter((c) => c.turns.length === 1))
      expect(Math.sign(t.curvature[Math.round(c.s / t.ds) % t.n]!), c.name).toBe(c.turns === 'R' ? 1 : -1);
    expect(brakingZones(t).length).toBeGreaterThanOrEqual(5);
  });

  it('trzy strefy DRS kończą się przed zakrętami 1, 3 i 4, a sektory dzielą okrążenie po kolei', () => {
    const { zones } = new DrsSystem(t, 1, 'on');
    expect(zones).toHaveLength(3);
    for (const [zone, corner] of [
      [zones[0]!, 'Zakręt 3'],
      [zones[1]!, 'Zakręt 4'],
      [zones[2]!, 'Zakręt 1'],
    ] as const) {
      const apex = t.corners.find((c) => c.name === corner)!.s;
      const left = mod(apex - zone.end, t.length);
      expect(left, corner).toBeGreaterThan(5);
      expect(left, corner).toBeLessThan(150);
    }
    const [first, second] = t.sectorEnds;
    expect(first).toBeLessThan(second!);
    expect(second).toBeLessThan(t.length);
  });

  it('wznosi się o ponad 60 m bez uskoków, najwyżej przy zakrętach 3 i 4', () => {
    const path = scenePath(t);
    expect(Math.max(...path.Y) - Math.min(...path.Y)).toBeGreaterThan(60);
    for (let i = 0; i < path.N; i++)
      expect(Math.abs(path.Y[(i + 1) % path.N]! - path.Y[i]!) / path.ds).toBeLessThan(0.14);
    const y = (name: string): number => path.at(t.corners.find((c) => c.name === name)!.s).y;
    expect(y('Zakręt 3')).toBeGreaterThan(y('Zakręt 1') + 30);
  });

  it('aleja mija linię startu między stanowiskami, a tablice odległości stoją przed każdym mocnym hamowaniem', () => {
    const lane = pitLane(t)!;
    expect(lane.side).toBe(1);
    expect(lane.data.limitKmh).toBe(80);
    const start = lane.s.findIndex((s) => s >= 0);
    expect(start).toBeGreaterThan(lane.limitFrom);
    expect(start).toBeLessThan(lane.limitTo);
    expect(distanceBoards(t).length).toBeGreaterThanOrEqual(9);
  });

  it('tory jazdy po obu stronach dzieli wszędzie ponad 3 m i mieszczą się w jezdni', () => {
    for (let i = 0; i < t.n; i++) {
      for (const left of [-1, -2] as const)
        for (const right of [1, 2] as const) expect(t.lanes[right].lat[i]! - t.lanes[left].lat[i]!).toBeGreaterThan(3);
      for (const lane of LANES) expect(Math.abs(t.lanes[lane].lat[i]!)).toBeLessThan(t.halfWidth - 1);
    }
  });

  it('panele są co najwyżej co 400 m, a telebimy stoją po lewej, gdzie widzi je kamera', () => {
    const { lights, posts, screens } = planFor(t);
    expect(lights).toHaveLength(16);
    expect(posts).toHaveLength(33);
    const s = lights.map((p) => p.s).sort((a, b) => a - b);
    s.forEach((v, i) => expect(mod(s[(i + 1) % s.length]! - v, t.length)).toBeLessThan(400));
    for (const p of screens) expect(p.side).toBe(-1);
  });
});

describe('wyścig na Spielbergu', () => {
  it.each(['normal', 'attack', 'save'] as Tempo[])('tempo %s: wszyscy dojeżdżają, auta się nie przenikają', (tempo) => {
    const race = new Race(raceConfig(3, 'close', 'spielberg'));
    race.submit({ type: 'tempo', step: 0, driverId: 'prz', tempo });
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    for (const c of race.cars) {
      expect(c.lapTimes).toHaveLength(3);
      for (const lap of c.lapTimes) expect(lap).toBeGreaterThan(60);
      expect(c.finishTime!).toBeLessThan(260);
    }
  });

  it('22 auta: wszyscy dojeżdżają, wyprzedzają w co najmniej trzech różnych zakrętach i nikt w nikogo nie wjeżdża', () => {
    const race = randomRace(22, 1, 'spielberg');
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
    expect(new Set(race.events.filter((e) => e.kind === 'pass').map((e) => e.corner)).size).toBeGreaterThanOrEqual(3);
  });

  it('pełny wyścig ze zjazdami do boksów odtwarza się z zapisu co do bitu i pamięta tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'spielberg', laps: 10 }));
    race.submit({ type: 'tempo', step: 300, driverId: 'prz', tempo: 'attack' });
    finish(race);
    expect(race.events.some((e) => e.kind === 'pit-stop')).toBe(true);
    const saved = JSON.parse(JSON.stringify(record(race))) as ReturnType<typeof record>;
    expect(saved.config.trackId).toBe('spielberg');
    expect(stateHash(replay(saved))).toBe(stateHash(race));
  });
});
