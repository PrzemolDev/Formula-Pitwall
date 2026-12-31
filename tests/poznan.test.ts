import { describe, expect, it } from 'vitest';
import { scenePath } from '../src/render/scene/path.ts';
import { POZNAN } from '../src/render/scene/city/poznan.data.js';
import { POZNAN_RAILS } from '../src/render/scene/rails/poznan.ts';
import { planFor } from '../src/render/trackside/places.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { record, replay, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { POZNAN_X, POZNAN_Z } from '../src/sim/poznanLine.ts';
import { getTrack, mod } from '../src/sim/track.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodies, finish } from './helpers.ts';

const t = getTrack('poznan');
const corner = (name: string): number => t.corners.find((c) => c.name === name)!.s;

describe('Tor Poznań', () => {
  it('leży na nitce z danych w skali 1:1 i ma długość podaną przez operatora z dokładnością do 0,5%', () => {
    const N = POZNAN_X.length;
    let worst = 0;
    for (let i = 0; i < t.n; i++) {
      let best = Infinity;
      for (let k = 0; k < N; k++) {
        const [ax, az] = [POZNAN_X[k]!, POZNAN_Z[k]!];
        const [dx, dz] = [POZNAN_X[(k + 1) % N]! - ax, POZNAN_Z[(k + 1) % N]! - az];
        const u = Math.min(1, Math.max(0, ((t.x[i]! - ax) * dx + (t.z[i]! - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(t.x[i]! - ax - dx * u, t.z[i]! - az - dz * u));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThan(1);
    expect(Math.abs(t.length - 4083)).toBeLessThan(4083 * 0.005);
  });

  it('jedzie się zgodnie z zegarem: 9 zakrętów w prawo i 5 w lewo, po kolei i we właściwą stronę', () => {
    let turned = 0;
    for (let i = 0; i < t.n; i++) turned += t.curvature[i]! * t.ds;
    expect(turned).toBeCloseTo(2 * Math.PI, 0);
    const s = t.corners.map((c) => c.s);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    expect(t.corners.map((c) => c.turns).join('')).toBe('RRLLRRLRRLLRRR');
    for (const c of t.corners)
      expect(Math.sign(t.curvature[Math.round(c.s / t.ds) % t.n]!), c.name).toBe(c.turns === 'R' ? 1 : -1);
  });

  it('jezdnia ma na całej długości zmierzoną szerokość, bez poszerzonych zakrętów', () => {
    expect(2 * t.halfWidth).toBeGreaterThan(11.4);
    expect(2 * t.halfWidth).toBeLessThanOrEqual(12);
  });

  it('jedyna strefa DRS leży na prostej startowej i kończy się przed Dużą patelnią', () => {
    const { zones } = new DrsSystem(t, 1, 'on');
    expect(zones).toHaveLength(1);
    const zone = zones[0]!;
    expect(mod(zone.end - zone.activation, t.length)).toBeGreaterThan(350);
    expect(mod(corner('Duża patelnia') - zone.end, t.length)).toBeLessThan(400);
  });

  it('jest prawie płaski: tyle metrów różnicy, ile pokazuje pomiar GUGiK, i łagodne spadki', () => {
    const { Y, N, ds } = scenePath(t);
    const range = Math.max(...Y) - Math.min(...Y);
    expect(range).toBeGreaterThan(3);
    expect(range).toBeLessThan(3.7);
    for (let i = 0; i < N; i++) expect(Math.abs(Y[(i + 1) % N]! - Y[i]!) / ds).toBeLessThan(0.02);
  });

  it('aleja leży po prawej, ma limit 60 km/h i miejsce dla dziesięciu bolidów', () => {
    const lane = pitLane(t)!;
    expect(lane.side).toBe(1);
    expect(lane.data.limitKmh).toBe(60);
    expect(lane.data.stalls.length).toBeGreaterThanOrEqual(10);
    expect(lane.entry).toBeGreaterThan(corner('Zakręt 14'));
    expect(lane.exit).toBeLessThan(corner('Duża patelnia'));
  });

  it('bariery stoją tam, gdzie są na mapie, a reszta pobocza zostaje otwarta', () => {
    const share = ([, side]: [string, readonly number[]]): number => side.filter((d) => d > 0).length / side.length;
    for (const side of Object.entries(POZNAN_RAILS)) {
      expect(share(side), side[0]).toBeGreaterThan(0.4);
      expect(share(side), side[0]).toBeLessThan(0.9);
    }
  });

  it('wiadukt drogi technicznej zostawia nad jezdnią ponad 4,5 m', () => {
    expect(POZNAN.oval).toHaveLength(1);
    // płyta ma metr grubości
    expect(POZNAN.oval[0]!.up - 1).toBeGreaterThan(4.5);
  });

  it('nitki toru są od siebie dość daleko, żeby nikt nie skrócił okrążenia łącznikiem ani torem kartingowym', () => {
    let least = Infinity;
    for (let i = 0; i < t.n; i += 2)
      for (let k = i + 1; k < t.n; k += 2) {
        const along = Math.min(k - i, t.n - k + i) * t.ds;
        if (along > 200) least = Math.min(least, Math.hypot(t.x[i]! - t.x[k]!, t.z[i]! - t.z[k]!));
      }
    expect(least).toBeGreaterThan(2 * t.halfWidth + 20);
  });

  it('posterunki stoją przy sześciu prawdziwych wieżach, a telebimy po lewej, gdzie widzi je kamera', () => {
    const { lights, posts, screens } = planFor(t);
    expect(posts.filter((p) => p.name.startsWith('W'))).toHaveLength(6);
    const s = lights.map((p) => p.s).sort((a, b) => a - b);
    s.forEach((v, i) => expect(mod(s[(i + 1) % s.length]! - v, t.length)).toBeLessThan(450));
    for (const p of screens) expect(p.side).toBe(-1);
  });
});

describe('wyścig na Torze Poznań', () => {
  it('22 auta: wszyscy dojeżdżają, wyprzedzają w co najmniej trzech różnych zakrętach i nikt w nikogo nie wjeżdża', () => {
    const race = randomRace(22, 1, 'poznan');
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
    expect(new Set(race.events.filter((e) => e.kind === 'pass').map((e) => e.corner)).size).toBeGreaterThanOrEqual(3);
  });

  it('pełny wyścig ze zjazdami do boksów odtwarza się z zapisu co do bitu i pamięta tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'poznan', laps: 10 }));
    race.submit({ type: 'tempo', step: 300, driverId: 'prz', tempo: 'attack' });
    finish(race);
    expect(race.events.some((e) => e.kind === 'pit-stop')).toBe(true);
    const saved = JSON.parse(JSON.stringify(record(race))) as ReturnType<typeof record>;
    expect(saved.config.trackId).toBe('poznan');
    expect(stateHash(replay(saved))).toBe(stateHash(race));
  });

  it('okrążenie liczy się tylko po całej pętli: auto nigdy nie przeskakuje kawałka toru', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'poznan', laps: 3, cars: 10 }));
    const before = race.cars.map((c) => c.distance);
    let jump = 0;
    finish(race, () =>
      race.cars.forEach((c, i) => {
        jump = Math.max(jump, c.distance - before[i]!);
        before[i] = c.distance;
      }),
    );
    // najwyżej tyle, ile auto przejeżdża w jednym kroku przy 380 km/h
    expect(jump).toBeLessThan(380 / 3.6 / 60 + 0.05);
    for (const c of race.cars) if (c.finishTime !== null) expect(c.distance).toBeGreaterThan(3 * t.length);
  });
});
