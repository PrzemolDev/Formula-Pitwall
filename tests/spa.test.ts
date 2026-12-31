import { describe, expect, it } from 'vitest';
import { distanceBoards } from '../src/render/scene/boards.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { planFor } from '../src/render/trackside/places.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { record, replay, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { SPA_X, SPA_Z } from '../src/sim/spaLine.ts';
import { getTrack, mod } from '../src/sim/track.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodies, finish } from './helpers.ts';

const t = getTrack('spa');
const corner = (name: string): number => t.corners.find((c) => c.name === name)!.s;

describe('tor Spa-Francorchamps', () => {
  it('leży na nitce z danych w skali 1:1 i ma długość z mapy FIA z dokładnością do 0,3%', () => {
    const N = SPA_X.length;
    let worst = 0;
    for (let i = 0; i < t.n; i++) {
      let best = Infinity;
      for (let k = 0; k < N; k++) {
        const [ax, az] = [SPA_X[k]!, SPA_Z[k]!];
        const [dx, dz] = [SPA_X[(k + 1) % N]! - ax, SPA_Z[(k + 1) % N]! - az];
        const u = Math.min(1, Math.max(0, ((t.x[i]! - ax) * dx + (t.z[i]! - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(t.x[i]! - ax - dx * u, t.z[i]! - az - dz * u));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThan(1);
    expect(Math.abs(t.length - 7004)).toBeLessThan(7004 * 0.003);
  });

  it('jedzie się zgodnie z zegarem, a zakręty idą po kolei i skręcają we właściwą stronę', () => {
    let turned = 0;
    for (let i = 0; i < t.n; i++) turned += t.curvature[i]! * t.ds;
    expect(turned).toBeCloseTo(2 * Math.PI, 0);
    const s = t.corners.map((c) => c.s);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    for (const c of t.corners.filter((c) => c.turns.length === 1))
      expect(Math.sign(t.curvature[Math.round(c.s / t.ds) % t.n]!), c.name).toBe(c.turns === 'R' ? 1 : -1);
  });

  it('DRS działa na Kemmel do Les Combes i na prostej startowej do La Source', () => {
    const { zones } = new DrsSystem(t, 1, 'on');
    expect(zones).toHaveLength(2);
    for (const [zone, name] of [
      [zones[0]!, 'Les Combes'],
      [zones[1]!, 'La Source'],
    ] as const) {
      const left = mod(corner(name) - zone.end, t.length);
      expect(left, name).toBeGreaterThan(5);
      expect(left, name).toBeLessThan(150);
    }
  });

  it('ma prawdziwe wzniesienia: dolinę przed Raidillon, szczyt przy Malmedy i dno przy Paul Frère', () => {
    const path = scenePath(t);
    const y = (s: number): number => path.at(s).y;
    const [top, low] = [Math.max(...path.Y), Math.min(...path.Y)];
    // zarządca i formula1.com podają 102 m między najniższym a najwyższym miejscem
    expect(top - low).toBeGreaterThan(98);
    expect(top - low).toBeLessThan(106);
    expect(Math.abs(path.Y.indexOf(top) * path.ds - corner('Malmedy'))).toBeLessThan(80);
    expect(Math.abs(path.Y.indexOf(low) * path.ds - corner('Paul Frère'))).toBeLessThan(80);
    expect(y(320) - y(910)).toBeGreaterThan(25);
    expect(y(1200) - y(910)).toBeGreaterThan(22);
    for (let i = 0; i < path.N; i++)
      expect(Math.abs(path.Y[(i + 1) % path.N]! - path.Y[i]!) / path.ds).toBeLessThan(0.18);
  });

  it('aleja zaczyna się w Bus Stop, kończy za La Source i mija linię startu między stanowiskami', () => {
    const lane = pitLane(t)!;
    expect(lane.side).toBe(1);
    expect(lane.data.limitKmh).toBe(80);
    expect(lane.data.stalls.length).toBeGreaterThanOrEqual(10);
    expect(lane.entry).toBeGreaterThan(corner('Bus Stop') - 100);
    expect(lane.exit).toBeGreaterThan(corner('La Source') + 100);
    expect(lane.exit).toBeLessThan(corner('Eau Rouge'));
    const start = lane.s.findIndex((s) => s >= 0);
    expect(start).toBeGreaterThan(lane.limitFrom);
    expect(start).toBeLessThan(lane.limitTo);
    expect(distanceBoards(t).length).toBeGreaterThanOrEqual(12);
  });

  it('panele i posterunki są w liczbie z mapy FIA, a telebimy stoją po lewej, gdzie widzi je kamera', () => {
    const { lights, posts, screens } = planFor(t);
    expect(lights).toHaveLength(21);
    expect(posts).toHaveLength(31);
    const s = lights.map((p) => p.s).sort((a, b) => a - b);
    s.forEach((v, i) => expect(mod(s[(i + 1) % s.length]! - v, t.length)).toBeLessThan(660));
    for (const p of screens) expect(p.side).toBe(-1);
  });
});

describe('wyścig w Spa', () => {
  it('22 auta: wszyscy dojeżdżają, wyprzedzają w co najmniej trzech różnych zakrętach i nikt w nikogo nie wjeżdża', () => {
    const race = randomRace(22, 1, 'spa');
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
    expect(new Set(race.events.filter((e) => e.kind === 'pass').map((e) => e.corner)).size).toBeGreaterThanOrEqual(3);
  });

  it('pełny wyścig ze zjazdami do boksów odtwarza się z zapisu co do bitu i pamięta tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'spa', laps: 10 }));
    race.submit({ type: 'tempo', step: 300, driverId: 'prz', tempo: 'attack' });
    finish(race);
    expect(race.events.some((e) => e.kind === 'pit-stop')).toBe(true);
    const saved = JSON.parse(JSON.stringify(record(race))) as ReturnType<typeof record>;
    expect(saved.config.trackId).toBe('spa');
    expect(stateHash(replay(saved))).toBe(stateHash(race));
  });
});
