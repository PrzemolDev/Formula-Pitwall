import { describe, expect, it } from 'vitest';
import { scenePath } from '../src/render/scene/path.ts';
import { planFor } from '../src/render/trackside/places.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { record, replay, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { INTERLAGOS_X, INTERLAGOS_Z } from '../src/sim/interlagosLine.ts';
import { getTrack, mod } from '../src/sim/track.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodies, finish } from './helpers.ts';

const t = getTrack('interlagos');
const corner = (name: string): number => t.corners.find((c) => c.name === name)!.s;

describe('tor Interlagos', () => {
  it('leży na nitce z danych w skali 1:1 i ma długość z mapy FIA z dokładnością do 0,5%', () => {
    const N = INTERLAGOS_X.length;
    let worst = 0;
    for (let i = 0; i < t.n; i++) {
      let best = Infinity;
      for (let k = 0; k < N; k++) {
        const [ax, az] = [INTERLAGOS_X[k]!, INTERLAGOS_Z[k]!];
        const [dx, dz] = [INTERLAGOS_X[(k + 1) % N]! - ax, INTERLAGOS_Z[(k + 1) % N]! - az];
        const u = Math.min(1, Math.max(0, ((t.x[i]! - ax) * dx + (t.z[i]! - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(t.x[i]! - ax - dx * u, t.z[i]! - az - dz * u));
      }
      worst = Math.max(worst, best);
    }
    expect(worst).toBeLessThan(1);
    expect(Math.abs(t.length - 4309)).toBeLessThan(4309 * 0.005);
  });

  it('jedzie się przeciwnie do zegara, a zakręty idą po kolei i skręcają we właściwą stronę', () => {
    let turned = 0;
    for (let i = 0; i < t.n; i++) turned += t.curvature[i]! * t.ds;
    expect(turned).toBeCloseTo(-2 * Math.PI, 0);
    const s = t.corners.map((c) => c.s);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    for (const c of t.corners.filter((c) => c.turns.length === 1))
      expect(Math.sign(t.curvature[Math.round(c.s / t.ds) % t.n]!), c.name).toBe(c.turns === 'R' ? 1 : -1);
  });

  it('DRS działa na Reta Oposta do Descida do Lago i na prostej startowej do S do Senna', () => {
    const { zones } = new DrsSystem(t, 1, 'on');
    expect(zones).toHaveLength(2);
    for (const [zone, name] of [
      [zones[0]!, 'Descida do Lago'],
      [zones[1]!, 'S do Senna'],
    ] as const) {
      const left = mod(corner(name) - zone.end, t.length);
      expect(left, name).toBeGreaterThan(5);
      expect(left, name).toBeLessThan(150);
    }
  });

  it('ma prawdziwe wzniesienia: najwyżej jest przy S do Senna, a od Junção do mety jedzie się pod górę', () => {
    const path = scenePath(t);
    const y = (s: number): number => path.at(s).y;
    const [top, low] = [Math.max(...path.Y), Math.min(...path.Y)];
    expect(top - low).toBeGreaterThan(38);
    expect(top - low).toBeLessThan(47);
    expect(Math.abs(path.Y.indexOf(top) * path.ds - corner('S do Senna'))).toBeLessThan(120);
    expect(Math.abs(path.Y.indexOf(low) * path.ds - corner('Descida do Lago'))).toBeLessThan(200);
    expect(y(0) - y(corner('Junção'))).toBeGreaterThan(20);
    for (let i = 0; i < path.N; i++)
      expect(Math.abs(path.Y[(i + 1) % path.N]! - path.Y[i]!) / path.ds).toBeLessThan(0.18);
  });

  it('aleja leży po lewej, zaczyna się na podjeździe i ma osobny wyjazd aż na Reta Oposta', () => {
    const lane = pitLane(t)!;
    expect(lane.side).toBe(-1);
    expect(lane.data.limitKmh).toBe(80);
    expect(lane.data.stalls.length).toBeGreaterThanOrEqual(10);
    expect(lane.entry).toBeGreaterThan(corner('Junção') + 400);
    expect(lane.exit).toBeGreaterThan(corner('Curva do Sol') + 100);
    expect(lane.exit).toBeLessThan(corner('Descida do Lago'));
    const start = lane.s.findIndex((s) => s >= 0);
    expect(start).toBeGreaterThan(lane.limitFrom);
    expect(start).toBeLessThan(lane.limitTo);
  });

  it('w środku toru auto nie liczy się jako stojące na sąsiedniej nitce', () => {
    // Bico de Pato: dwie nitki obok siebie, ale między nimi zawsze jest więcej niż pół jezdni i pobocze
    const near = Array.from({ length: t.n }, (_, i) => i).filter((i) => i * t.ds > 1900 && i * t.ds < 3100);
    let least = Infinity;
    for (const i of near)
      for (const k of near)
        if (Math.abs(i - k) * t.ds > 150) least = Math.min(least, Math.hypot(t.x[i]! - t.x[k]!, t.z[i]! - t.z[k]!));
    expect(least).toBeGreaterThan(2 * t.halfWidth + 6);
  });

  it('panele i posterunki są w liczbie z mapy FIA, a telebimy stoją po lewej, gdzie widzi je kamera', () => {
    const { lights, posts, screens } = planFor(t);
    expect(lights).toHaveLength(17);
    expect(posts).toHaveLength(19);
    const s = lights.map((p) => p.s).sort((a, b) => a - b);
    s.forEach((v, i) => expect(mod(s[(i + 1) % s.length]! - v, t.length)).toBeLessThan(450));
    for (const p of screens) expect(p.side).toBe(-1);
  });
});

describe('wyścig na Interlagos', () => {
  it('22 auta: wszyscy dojeżdżają, wyprzedzają w co najmniej trzech różnych zakrętach i nikt w nikogo nie wjeżdża', () => {
    const race = randomRace(22, 1, 'interlagos');
    let closest = Infinity;
    finish(race, () => (closest = Math.min(closest, bodies(race))));
    expect(closest).toBeGreaterThan(-0.05);
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
    expect(new Set(race.events.filter((e) => e.kind === 'pass').map((e) => e.corner)).size).toBeGreaterThanOrEqual(3);
  });

  it('pełny wyścig ze zjazdami do boksów odtwarza się z zapisu co do bitu i pamięta tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'interlagos', laps: 10 }));
    race.submit({ type: 'tempo', step: 300, driverId: 'prz', tempo: 'attack' });
    finish(race);
    expect(race.events.some((e) => e.kind === 'pit-stop')).toBe(true);
    const saved = JSON.parse(JSON.stringify(record(race))) as ReturnType<typeof record>;
    expect(saved.config.trackId).toBe('interlagos');
    expect(stateHash(replay(saved))).toBe(stateHash(race));
  });
});
