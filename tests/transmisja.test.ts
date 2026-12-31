/** Kamery transmisyjne, reżyser, odtwarzacz powtórki i prezentacja: to, co da się sprawdzić bez obrazu. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Director, SAME_CAR } from '../src/app/broadcast/director.ts';
import { DEFAULT_KEYS, readKeys } from '../src/app/keys.ts';
import { peopleFrom } from '../src/app/people.ts';
import { ReplayPlayer } from '../src/app/replay/player.ts';
import { findReplay, keepReplay, MOST_REPLAYS, readReplays } from '../src/app/replay/store.ts';
import { replayView } from '../src/app/replay/view.ts';
import { Broadcast, type Angle } from '../src/render/broadcast/angles.ts';
import { CAMERAS } from '../src/render/broadcast/cameras.data.ts';
import { gridShot, INTRO, introAt } from '../src/render/broadcast/intro.ts';
import { RecordedMarks } from '../src/render/recorded-marks.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { Wear } from '../src/render/scene/wear.ts';
import { Skids } from '../src/render/trackside/skids.ts';
import { DT, STEPS_PER_SECOND } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, type Recording } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack, TRACKS } from '../src/sim/track.ts';

const people = peopleFrom({ prz: 'Gracz' });
const raceOf = (track: string, laps: number, seed: number, more = {}): Race =>
  new Race(setupConfig({ ...DEFAULT_SETUP, track, laps, ...more }, seed));
const finished = (race: Race): Race => {
  while (race.phase !== 'finished') race.advance();
  return race;
};
let saved: Recording | null = null;
const recording = (): Recording => (saved ??= record(finished(raceOf('spielberg', 3, 11))));
const opened = (): ReplayPlayer => {
  const player = new ReplayPlayer({ recording: recording(), people, me: 'prz' });
  while (!player.race) player.prepare(1000);
  return player;
};

describe('kamery z pobocza', () => {
  it.each(TRACKS.map((t) => t.id))('%s: każda kamera stoi poza jezdnią i widzi swój odcinek', (id) => {
    const track = getTrack(id);
    const path = scenePath(track);
    const { side, air } = CAMERAS[id]!;
    expect(side.length).toBeGreaterThan(6);
    expect(air).toMatch(/^[012]+$/);
    expect(Math.abs(air.length - path.len / 20)).toBeLessThan(2);
    let covered = 0;
    for (const [x, y, z, from, to] of side) {
      const [off, i] = path.near(x, z);
      expect(off).toBeGreaterThan(track.halfWidth + 3);
      expect(y).toBeGreaterThan(path.Y[i]! - 4);
      covered += to > from ? to - from : to - from + path.len;
    }
    expect(covered / path.len).toBeGreaterThan(0.9);
    expect(covered / path.len).toBeLessThan(1.01);
  });

  it('bez dobrego widoku i na torze bez danych zostaje śmigłowiec', () => {
    const b = new Broadcast(1000, { side: [[0, 3, 0, 100, 400]], air: '2'.repeat(25) + '0'.repeat(25) });
    const car = { x: 30, y: 0, z: 0, s: 200 };
    expect(b.side(car, [], 1.7, DT, false)).not.toBeNull();
    expect(b.side({ ...car, s: 500 }, [], 1.7, DT, false)).toBeNull();
    const heli = { x: 0, y: 0, z: 0, dist: 64, tilt: 0.8, head: 0 };
    expect(b.air(heli, 200, DT, true)!.dist).toBeGreaterThan(64);
    expect(b.air(heli, 700, DT, true)).toBeNull();
    const none = new Broadcast(1000, undefined);
    expect(none.side(car, [], 1.7, DT, false)).toBeNull();
    expect(none.sees('side', 200)).toBe(false);
  });

  it('kadr przesuwa się płynnie na walczącą parę, a po cięciu ustawia się od razu', () => {
    const b = new Broadcast(1000, {
      side: [
        [0, 3, 0, 0, 500],
        [200, 3, 0, 500, 0],
      ],
      air: '',
    });
    const car = { x: 40, y: 0, z: 0, s: 100 };
    const rival = { x: 40, y: 0, z: 20, s: 120 };
    b.side(car, [], 1.7, DT, true);
    const first = b.side(car, [rival], 1.7, DT, false)!.look[2];
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(1);
    let last = first;
    for (let i = 0; i < 240; i++) last = b.side(car, [rival], 1.7, DT, false)!.look[2];
    expect(last).toBeCloseTo(10, 1);
    expect(b.side({ ...car, s: 510 }, [{ ...rival, s: 530 }], 1.7, DT, false)!.look[2]).toBe(10);
  });
});

describe('automatyczny reżyser', () => {
  /** Cały wyścig oczami reżysera: chwile, w których zmienił auto albo kamerę. */
  const film = (race: Race, usable: (a: Angle) => boolean = () => true, calm = false) => {
    const director = new Director();
    director.reset('prz');
    const cuts: Array<{ t: number; follow: string; angle: Angle; pit: boolean }> = [];
    while (race.phase === 'countdown') race.advance();
    for (let t = 0; race.phase !== 'finished'; t += 0.1) {
      for (let i = 0; i < 6; i++) race.advance();
      const c = director.update(race, 0.1, calm, usable);
      const last = cuts.at(-1);
      if (last?.follow !== c.follow || last.angle !== c.angle)
        cuts.push({ t, ...c, pit: race.car(c.follow).pit !== null });
    }
    return cuts;
  };

  it('tnie rzadko, nie skacze między dwoma autami i nie rusza wyścigu', () => {
    const [watched, plain] = [raceOf('spielberg', 5, 3), raceOf('spielberg', 5, 3)];
    const cuts = film(watched);
    while (plain.step < watched.step) plain.advance();
    expect(stateHash(watched)).toBe(stateHash(plain));
    expect(cuts.length).toBeGreaterThan(5);
    const gaps = cuts.slice(1).map((c, i) => c.t - cuts[i]!.t);
    expect(Math.min(...gaps)).toBeGreaterThan(1.4);
    expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeGreaterThan(5);
    // powrót do tego samego auta po krótkiej wizycie u drugiego
    const cars = cuts.filter((c, i) => c.follow !== cuts[i - 1]?.follow);
    const back = cars.filter(
      (c, i) => i > 1 && cars[i - 2]!.follow === c.follow && c.t - cars[i - 1]!.t < SAME_CAR / 2,
    );
    expect(back.length).toBeLessThanOrEqual(1);
  });

  it('nie używa kamer bez widoku, a przy spokojnym obrazie zostaje przy śmigłowcu', () => {
    const board = film(raceOf('monza', 1, 5), (a) => a === 'board');
    expect(new Set(board.map((c) => c.angle))).not.toContain('side');
    expect(new Set(board.map((c) => c.angle))).not.toContain('air');
    expect(new Set(film(raceOf('monza', 1, 5), () => true, true).map((c) => c.angle))).toEqual(new Set(['heli']));
  });

  it('zamiana pozycji przez zjazd do boksu nie jest dla niego wyprzedzeniem', () => {
    const race = raceOf('monza', 3, 8);
    while (race.phase === 'countdown' || race.time < 20) race.advance();
    const leader = race.order()[0]!;
    race.submit({ step: race.step + 1, driverId: leader.driverId, type: 'pit', compound: 'S', lap: 1 });
    const me = race.car(leader.driverId);
    while (!me.pit && race.time < 150) race.advance();
    const before = race.order().indexOf(me);
    let read = race.events.length;
    // cały pobyt w alei: rywale go mijają, ale nikt go nie wyprzedził na torze
    while (me.pit) {
      race.advance();
      for (; read < race.events.length; read++)
        expect(race.events[read]).not.toMatchObject({ kind: 'pass', rivalId: me.driverId });
    }
    expect(me.pits.length).toBe(1);
    expect(race.order().indexOf(me)).toBeGreaterThan(before);
  });
});

describe('odtwarzacz', () => {
  it('przewinięcie pokazuje to samo co oglądanie od startu, w obie strony', () => {
    const line = opened();
    line.seek(1);
    const steps = [700, 2500, 4100, 6000];
    const seen = steps.map((step) => {
      line.playing = true;
      while (line.step < step) line.advance(DT);
      return { hash: stateHash(line.race!), poses: line.race!.cars.map((c) => [c.distance, c.damage, c.pit, c.tyres]) };
    });
    const jump = opened();
    for (const i of [3, 0, 2, 1]) {
      jump.seek(steps[i]!);
      expect(jump.step).toBe(steps[i]);
      expect(stateHash(jump.race!)).toBe(seen[i]!.hash);
      expect(jump.race!.cars.map((c) => [c.distance, c.damage, c.pit, c.tyres])).toEqual(seen[i]!.poses);
      // obraz stoi dokładnie w tym kroku
      expect(jump.poses().map((p) => p.distance)).toEqual(jump.race!.cars.map((c) => c.distance));
    }
  });

  it('zdarzenia sprzed przewinięcia nie wracają, a każde następne przychodzi raz', () => {
    const player = opened();
    const at = player.tape.last - 600;
    player.seek(at);
    const known = player.race!.events.length;
    expect(player.advance(DT).every((e) => e.step >= at)).toBe(true);
    let count = 0;
    player.playing = true;
    while (player.playing) count += player.advance(DT).length;
    expect(known + count).toBeLessThanOrEqual(player.race!.events.length);
    expect(player.step).toBe(player.tape.last);
    // po końcu odtwarzanie zaczyna się od nowa
    player.toggle();
    expect([player.playing, player.step]).toEqual([true, 1]);
  });

  it('prędkość zmienia tylko tempo zegara', () => {
    for (const [rate, steps] of [
      [0.25, 15],
      [0.5, 30],
      [1, 60],
      [2, 120],
    ] as const) {
      const player = opened();
      player.seek(1000);
      player.rate = rate;
      for (let i = 0; i < 60; i++) player.advance(1 / 60);
      expect(player.step - 1000, `${rate}`).toBe(steps);
    }
    const paused = opened();
    paused.playing = false;
    const { step } = paused;
    paused.advance(1);
    expect(paused.step).toBe(step);
  });

  it('same ważne chwile idą po kolei i kończą się pauzą', () => {
    const player = opened();
    const { moments } = player.tape;
    player.only = true;
    player.open(moments[0]!);
    const seen = new Set<number>();
    let watched = 0;
    while (player.playing && watched < 5000) {
      player.advance(0.1);
      watched++;
      if (player.moment) seen.add(moments.indexOf(player.moment));
    }
    expect(player.playing).toBe(false);
    expect(seen.size).toBeGreaterThanOrEqual(Math.min(3, moments.length));
    expect(watched * 0.1).toBeLessThan(player.tape.last / STEPS_PER_SECOND);
  });

  it('nie zmienia zapisu, a panele pokazują tylko to, co widać z trybun', () => {
    const before = JSON.stringify(recording());
    const player = opened();
    player.seek(player.tape.last);
    const view = replayView(player);
    expect(view.rows.map((r) => r.id).sort()).toEqual(player.race!.cars.map((c) => c.driverId).sort());
    expect(JSON.stringify(view)).not.toMatch(/tempo|energy|box|plan/i);
    expect(JSON.stringify(recording())).toBe(before);
  });
});

describe('ślady w powtórce', () => {
  it('guma i czarne ślady po przewinięciu są takie same jak po obejrzeniu od startu', () => {
    const { tape } = opened();
    const track = getTrack('spielberg');
    const path = scenePath(track);
    const world = () => {
      const [skids, wear] = [new Skids(), new Wear()];
      wear.setTrack(path, () => track.halfWidth);
      const marks = new RecordedMarks(tape.trail, tape.last);
      const show = (step: number, again: boolean): void =>
        marks.show(step, again, { skids, wear, path, halfWidth: () => track.halfWidth, dry: () => true });
      const look = () => [skids.mesh.geometry.attributes['aSkid']!.array.slice(), wear.rubber.slice()];
      return { show, look };
    };
    const [a, b] = [world(), world()];
    const stop = Math.round(tape.last * 0.6);
    for (let s = 1; s <= stop; s++) a.show(s, false);
    b.show(tape.last, true);
    b.show(200, true);
    b.show(stop, true);
    expect(b.look()).toEqual(a.look());
    expect(a.look()[1]!.some((v) => v > 0)).toBe(true);
  });
});

describe('zapisy powtórek', () => {
  const memory = new Map<string, string>();
  const stub = (limit = Infinity): void => {
    memory.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => memory.get(k) ?? null,
      removeItem: (k: string) => memory.delete(k),
      setItem: (k: string, v: string) => {
        if (v.length > limit) throw new Error('pełno');
        memory.set(k, v);
      },
    });
  };
  afterEach(() => vi.unstubAllGlobals());

  it('trzyma ostatnie wyścigi, a brak i niezgodność tłumaczy', () => {
    stub();
    const source = { recording: recording(), people, me: 'prz' };
    for (let i = 0; i < MOST_REPLAYS + 2; i++) keepReplay(`w${i}`, source);
    keepReplay('w7', source);
    expect(readReplays().map((r) => r.id)).toEqual(['w7', 'w6', 'w5', 'w4', 'w3', 'w2']);
    const found = findReplay('w7');
    expect([found.why, found.source?.recording]).toEqual([null, recording()]);
    expect(found.source?.people['prz']?.name).toBe('Gracz');
    expect(findReplay('w0').why).toMatch(/już nie ma/);
    keepReplay('stary', { ...source, recording: { ...recording(), model: 1 } });
    expect(findReplay('stary').why).toMatch(/wersj/);
  });

  it('pełna pamięć i uszkodzony zapis niczego nie psują', () => {
    const source = { recording: recording(), people, me: 'prz' };
    stub(9000);
    for (let i = 0; i < 6; i++) keepReplay(`w${i}`, source);
    expect(readReplays()[0]?.id).toBe('w5');
    expect(readReplays().length).toBeLessThan(6);
    memory.set('pitwall-powtorki', '[{"id":"x"},{"id":"y","me":"prz","recording":{},"people":{}},7]');
    expect(readReplays()).toEqual([]);
    expect(findReplay('x').source).toBeNull();
  });
});

describe('prezentacja', () => {
  it('ma dwie części, a w rewanżu przez sieć mieści się na początku odliczania', () => {
    expect(introAt(0, false)?.stage).toBe('track');
    expect(introAt(INTRO.track + 1, false)?.stage).toBe('grid');
    expect(introAt(INTRO.track + INTRO.grid, false)).toBeNull();
    expect(INTRO.track + INTRO.grid).toBeLessThan(10);
    expect(introAt(INTRO.live, true)).toBeNull();
    expect(INTRO.live).toBeLessThan(3);
  });

  it('przejazd po polach omija auta, także gdy pola leżą po obu stronach linii startu', () => {
    const cars = [6, 5798, 5790, 5782].map((s) => s % 5800);
    const seen = new Set<number>();
    for (let k = 0; k <= 1; k += 0.05) {
      const { eye, look, car } = gridShot(cars, 6.6, 5800, k);
      seen.add(car);
      expect(eye[1]).toBeGreaterThan(5);
      expect(eye[1]).toBeLessThan(6.6);
      expect(eye[0] - look[0]).toBeCloseTo(8.5);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });
});

it('zapisane wcześniej klawisze zostają, a nowe polecenia dostają wolny klawisz', () => {
  const { camera: _, director: __, ...old } = DEFAULT_KEYS;
  expect(readKeys(old)).toEqual(DEFAULT_KEYS);
  const taken = readKeys({ ...old, box: 'KeyC' });
  expect(taken.box).toBe('KeyC');
  expect(taken.camera).not.toBe('KeyC');
  expect(new Set(Object.values(taken)).size).toBe(Object.keys(taken).length);
});
