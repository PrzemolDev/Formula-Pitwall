import { describe, expect, it } from 'vitest';
import { CameraRig, projectGround } from '../src/render/camera.ts';
import { distanceBoards } from '../src/render/scene/boards.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { brakingZones } from '../src/sim/corners.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import { MONACO_X, MONACO_Z } from '../src/sim/monacoLine.ts';
import type { Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { record, replay, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, raceConfig, setupConfig } from '../src/sim/setup.ts';
import { getTrack, LANES, TRACKS } from '../src/sim/track.ts';
import { bodies, finish } from './helpers.ts';

const t = getTrack('monaco');

describe('tor Monako', () => {
  it('leży na nitce z danych, więc nie rozmija się z budynkami', () => {
    let worst = 0;
    for (let i = 0; i < t.n; i++) {
      let best = Infinity;
      const N = MONACO_X.length;
      for (let k = 0; k < N; k++) {
        const [ax, az] = [MONACO_X[k]!, MONACO_Z[k]!];
        const [dx, dz] = [MONACO_X[(k + 1) % N]! - ax, MONACO_Z[(k + 1) % N]! - az];
        const u = Math.min(1, Math.max(0, ((t.x[i]! - ax) * dx + (t.z[i]! - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(t.x[i]! - ax - dx * u, t.z[i]! - az - dz * u));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThan(0.8);
    expect(Math.abs(t.length - 3337)).toBeLessThan(3337 * 0.015);
  });

  it('ma zakręty we właściwej kolejności i kierunkach', () => {
    expect(t.corners.map((c) => c.name)).toEqual([
      'Sainte Dévote',
      'Massenet',
      'Casino',
      'Mirabeau',
      'Nawrót',
      'Portier',
      'Tunel',
      'Nouvelle Chicane',
      'Tabac',
      'Basen',
      'La Rascasse',
      'Antony Noghès',
    ]);
    const s = t.corners.map((c) => c.s);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    for (const c of t.corners.filter((c) => c.turns.length === 1))
      expect(Math.sign(t.curvature[Math.round(c.s / t.ds) % t.n]!), c.name).toBe(c.turns === 'R' ? 1 : -1);
    for (const z of brakingZones(t)) expect(z.brake).toBeLessThan(z.turnIn);
  });

  it('strefa DRS biegnie przez linię mety i kończy się przed Sainte Dévote', () => {
    const [zone, ...more] = new DrsSystem(t, 1, 'on').zones;
    expect(more).toEqual([]);
    expect(zone!.detection).toBeLessThan(zone!.activation);
    expect(zone!.activation).toBeGreaterThan(t.corners.at(-1)!.s);
    expect(zone!.end).toBeLessThan(t.corners[0]!.s);
  });

  it('jezdnia wznosi się o około 40 m i nie ma uskoków, a tablice stoją przy torze', () => {
    const path = scenePath(t);
    expect(Math.max(...path.Y) - Math.min(...path.Y)).toBeGreaterThan(38);
    for (let i = 0; i < path.N; i++)
      expect(Math.abs(path.Y[(i + 1) % path.N]! - path.Y[i]!) / path.ds).toBeLessThan(0.12);
    expect(path.at(t.corners[2]!.s).y).toBeGreaterThan(path.at(t.corners[7]!.s).y + 30);
    expect(distanceBoards(t).length).toBeGreaterThanOrEqual(9);
  });
});

describe('tory jazdy obok siebie', () => {
  it('lewy i prawy dzieli ponad 3 m, w wąskim Monako ponad 2,9 m, i żaden nie wychodzi z jezdni', () => {
    for (const { id } of TRACKS) {
      const track = getTrack(id);
      for (let i = 0; i < track.n; i++) {
        for (const left of [-1, -2] as const)
          for (const right of [1, 2] as const)
            expect(track.lanes[right].lat[i]! - track.lanes[left].lat[i]!).toBeGreaterThan(id === 'monaco' ? 2.9 : 3);
        for (const lane of LANES) expect(Math.abs(track.lanes[lane].lat[i]!)).toBeLessThan(track.halfWidth - 1);
      }
    }
  });
});

describe('wyścig w Monako', () => {
  it.each(['normal', 'attack', 'save'] as Tempo[])('tempo %s: wszyscy dojeżdżają, auta się nie przenikają', (tempo) => {
    const race = new Race(raceConfig(3, 'close', 'monaco'));
    race.submit({ type: 'tempo', step: 0, driverId: 'prz', tempo });
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    for (const c of race.cars) {
      expect(c.lapTimes).toHaveLength(3);
      for (const lap of c.lapTimes) expect(lap).toBeGreaterThan(60);
      expect(c.finishTime!).toBeLessThan(300);
    }
  });

  it('zapis wyścigu odtwarza się co do bitu i pamięta tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monaco' }));
    race.submit({ type: 'tempo', step: 300, driverId: 'prz', tempo: 'attack' });
    finish(race);
    const saved = JSON.parse(JSON.stringify(record(race))) as ReturnType<typeof record>;
    expect(saved.config.trackId).toBe('monaco');
    expect(stateHash(replay(saved))).toBe(stateHash(race));
  });
});

describe('kamera w Monako', () => {
  it('jedzie na wysokości jezdni i trzyma auto w kadrze na podjeździe i zjeździe', () => {
    const path = scenePath(t);
    const rig = new CameraRig(path);
    const view = { x: 300, y: 80, w: 1000, h: 560 };
    const screen = { w: 1366, h: 768 };
    const target = (s: number) => ({ ...path.at(s), s });
    rig.update(target(0), view, screen, 0, true);
    for (let s = 0; s < t.length; s += 1) {
      const c = rig.update(target(s), view, screen, 1 / 60);
      const p = target(s);
      expect(Math.abs(c.y - p.y)).toBeLessThan(2);
      const [x, y] = projectGround(c, p.x, p.z, screen.w / screen.h);
      expect(Math.abs(x)).toBeLessThan(0.7);
      expect(Math.abs(y)).toBeLessThan(0.7);
    }
  });
});
