/** Wóz z dźwigiem i porządkowi przy rozbitym aucie: kolejność pracy, dojazd na każdym torze i bezpieczne miejsca ludzi. */
import { describe, expect, it } from 'vitest';
import { Director } from '../src/app/broadcast/director.ts';
import { Motion } from '../src/app/poses.ts';
import { Tape } from '../src/app/replay/tape.ts';
import { REACH, RescueSites, TRUCK_HALF, type RescuePlan } from '../src/render/rescue/plan.ts';
import { BED, craneScene, crewScene } from '../src/render/rescue/scene.ts';
import {
  ARRIVE,
  isOver,
  LEAVE,
  rescueStage,
  WORK,
  type RescueClock,
  isSwitchedOff,
} from '../src/render/rescue/timeline.ts';
import { Ground } from '../src/render/trackside/ground.ts';
import { automaticPlan, planFor, type Side, type TrackPlan } from '../src/render/trackside/places.ts';
import { GAME } from '../src/rules/fia2025.ts';
import { NEUTRAL } from '../src/sim/params.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack, TRACKS, type Track } from '../src/sim/track.ts';
import { buildTrackside } from '../tools/otoczenie/bez-ekranu.ts';

/** Zegar auta, które stoi od 0 i znika po tylu sekundach. */
const clock = (t: number, clearAt: number): RescueClock =>
  t < clearAt ? { since: t, left: clearAt - t, gone: null } : { since: t, left: 0, gone: t - clearAt };
const sitesOf = (track: Track, plan: TrackPlan = planFor(track)): RescueSites => {
  const { path, trackside } = buildTrackside(track);
  const ground = new Ground(path, track, pitLane(track));
  return new RescueSites({ track, ground, plan, objects: trackside.list.objects, stands: path.stands ?? [] });
};
/** Auta stoją na poboczu po obu stronach, a na ulicy przy samej bandzie. */
const wrecks = (track: Track, sites: RescueSites, each: number): RescuePlan[] => {
  const out: RescuePlan[] = [];
  for (let s = 0; s < track.length; s += each)
    for (const side of [-1, 1] as const) {
      const lateral = Math.min(track.halfWidth + 2.6, sites.wall(s, side) - 2.2);
      out.push(sites.plan(s, side * lateral));
    }
  return out;
};

describe('przebieg pracy służb', () => {
  it('auto znika dopiero pod zamkniętą plandeką albo za parawanem', () => {
    for (let left = 14; left > 0.02; left -= 0.02) {
      const stage = rescueStage({ since: 40 - left, left, gone: null });
      if (stage.hidden && stage.walls < 1) expect(left).toBeLessThan(3);
    }
    // parawan jest zamknięty w chwili, w której auto przestaje być rysowane
    const first = rescueStage({ since: 30, left: 5.39, gone: null });
    expect([first.hidden, first.walls, first.roof]).toEqual([true, 1, 1]);
    expect(rescueStage({ since: 40, left: 0.001, gone: null }).cover).toBeGreaterThan(0.999);
  });

  it('podnosi, przenosi i opuszcza po kolei, a po zabraniu auta nikogo nie ma już po stronie toru', () => {
    const at = (left: number) => rescueStage({ since: 40 - left, left, gone: null });
    expect(at(WORK)).toMatchObject({ arrive: 1, cross: 0, reach: 0, lift: 0 });
    expect(at(8.5)).toMatchObject({ cross: 1, reach: 1, hook: 1, lift: 0 });
    expect(at(5.8)).toMatchObject({ lift: 1, lower: 0, cover: 0 });
    expect(at(1.4)).toMatchObject({ swing: 1, lower: 1, cover: 0 });
    for (const gone of [0, 1, 5, LEAVE]) expect(rescueStage({ since: 60, left: 0, gone }).cross).toBe(0);
  });

  it('nawet przy najkrótszej możliwej pracy wóz zdąży dojechać, zanim ktoś wejdzie na pobocze', () => {
    const shortest = GAME.decision + Math.min(NEUTRAL.yellowWork, NEUTRAL.vscWork, NEUTRAL.scWork);
    expect(shortest - WORK).toBeGreaterThanOrEqual(ARRIVE[1]);
  });

  it('gdy służby czekają na zebranie stawki, stoją gotowe za bandą', () => {
    for (const since of [6, 60, 180])
      expect(rescueStage({ since, left: null, gone: null })).toMatchObject({ arrive: 1, cross: 0, reach: 0, lift: 0 });
  });
});

describe.each(TRACKS.map((t) => t.id))('dojazd służb: %s', (id) => {
  const track = getTrack(id);
  const sites = sitesOf(track);
  const plans = wrecks(track, sites, track.length / 45);

  it('każde miejsce ma sposób usunięcia auta, a wóz stoi za bandą i sięga hakiem', () => {
    for (const p of plans) {
      if (p.method === 'oslona') continue;
      expect(Math.hypot(p.at - p.s, p.away - Math.abs(p.lateral)) % track.length, `${p.s}`).toBeLessThanOrEqual(REACH);
      const wall = sites.wall(p.at, p.side);
      if (p.method === 'dzwig') expect(p.away - TRUCK_HALF, `${p.s}`).toBeGreaterThan(wall);
      else expect(p.away - TRUCK_HALF, `${p.s}`).toBeGreaterThan(track.halfWidth + 7);
    }
    expect(plans.filter((p) => p.method !== 'oslona').length / plans.length).toBeGreaterThan(0.5);
  });

  it('nikt nie stoi bliżej jezdni niż rozbite auto, a po jego zabraniu wszyscy są za bandą', () => {
    for (const plan of plans)
      for (const [clearAt, scale] of [
        [17.5, 1],
        [60, 1.6],
      ] as const)
        for (let t = 0; t < clearAt + LEAVE; t += 0.7) {
          const now = clock(t, clearAt);
          const wall = (along: number): number => sites.wall(plan.s + along, plan.side);
          const crew = crewScene({
            ...{ plan, clock: now, stage: rescueStage(now), wall, scale, count: 3 },
            wheel: { along: 21, away: wall(21) - 0.55 },
          });
          for (const p of crew) {
            expect(p.away, `${plan.s} ${t}`).toBeGreaterThanOrEqual(
              Math.min(Math.abs(plan.lateral), wall(p.along)) - 1e-6,
            );
            // zanim zacznie się praca i od chwili zabrania auta każdy jest za bandą albo za wozem na poboczu
            if (now.gone === null && now.left! > 0.6 && now.left! < WORK) continue;
            const safe = plan.method === 'pobocze' ? plan.away : wall(p.along);
            expect(p.away, `${plan.s} ${t}`).toBeGreaterThanOrEqual(safe);
          }
        }
  });

  it('wiszące auto nie wraca nad jezdnię i ląduje dokładnie na platformie', () => {
    for (const p of plans) {
      if (p.method === 'oslona') continue;
      // miejsce auta w układzie wozu stojącego równolegle do toru
      const z = -p.side * p.dir * (p.away - Math.abs(p.lateral));
      const x = p.dir * (p.s - p.at);
      const reach = Math.abs(z) + 0.6 + Math.abs(x);
      for (let left = 9; left > 0; left -= 0.1) {
        const { car } = craneScene(rescueStage({ since: 40, left, gone: null }), { x, y: 0, z }, p.high);
        expect(Math.abs(car.z)).toBeLessThan(reach);
      }
      const { car } = craneScene(rescueStage({ since: 40, left: 0.01, gone: null }), { x, y: 0, z }, p.high);
      expect(car.x).toBeCloseTo(BED.middle, 5);
      expect(car.y).toBeCloseTo(BED.top, 5);
      expect(car.z).toBeCloseTo(0, 5);
    }
  });
});

describe('dojazd w planie toru', () => {
  const track = getTrack('monza');
  it('nowy tor działa bez żadnego wpisu, tylko z planem automatycznym', () => {
    const sites = sitesOf(track, automaticPlan(track));
    for (const p of wrecks(track, sites, 200)) expect(['dzwig', 'pobocze', 'oslona']).toContain(p.method);
  });

  it('wpis w planie wybiera stronę przyjazdu i sposób na danym odcinku', () => {
    const from = (s: number) => {
      const sites = sitesOf(track, { ...planFor(track), rescue: { access: [{ s, side: 1 }] } });
      return sites.plan(1300, 8.5).dir;
    };
    // wóz jedzie od punktu dojazdu w stronę auta
    expect([from(1200), from(1400)]).toEqual([1, -1]);
    const spots = [{ from: 1250, to: 1350, side: 1 as Side, how: 'oslona' as const }];
    const sites = sitesOf(track, { ...planFor(track), rescue: { spots } });
    expect(sites.plan(1300, 8.5).method).toBe('oslona');
    expect(sites.plan(1300, -8.5).method).not.toBe('oslona');
    expect(sites.plan(1500, 8.5).method).not.toBe('oslona');
  });
});

describe('zegar służb pochodzi z symulacji', () => {
  it('liczy do chwili zabrania auta, potem od niej, i niczego nie zmienia w wyścigu', () => {
    const start = () => new Race(setupConfig({ ...DEFAULT_SETUP, laps: 5, scenario: 'crash' }, 2));
    const [race, plain] = [start(), start()];
    const motion = new Motion();
    let last: RescueClock | null = null;
    let cleared: number | null = null;
    const seen = new Set<string>();
    for (let n = 0; n < 60 * 700 && !(last && isOver(last)); n++) {
      motion.remember(race);
      race.advance();
      plain.advance();
      const wreck = race.cars.find((c) => c.out);
      if (!wreck) continue;
      const pose = motion.poses(race, 1).find((p) => p.id === wreck.driverId)!;
      const now = pose.rescue;
      if (!now) continue;
      seen.add(now.gone !== null ? 'po' : now.left === null ? 'czeka' : 'praca');
      expect(pose.cleared).toBe(now.gone !== null);
      if (now.gone !== null) cleared ??= race.time;
      last = now;
    }
    expect([...seen]).toEqual(['czeka', 'praca', 'po']);
    expect(cleared).not.toBeNull();
    expect(stateHash(race)).toBe(stateHash(plain));
  }, 60_000);
});

describe('ujęcie i powtórka służb', () => {
  it('lampy rozbitego auta gasną dopiero, gdy porządkowi są przy nim', () => {
    const off = (left: number | null, gone: number | null = null) => isSwitchedOff({ since: 9, left, gone });
    expect([off(null), off(WORK), off(5), off(null, 1)]).toEqual([false, false, true, true]);
    expect(rescueStage({ since: 9, left: 8.9, gone: null }).cross).toBeGreaterThan(0.5);
  });

  it('reżyser pokazuje pracę pod neutralizacją z kamery przy wraku i sam z niej wychodzi', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 5, scenario: 'crash' }, 2));
    const director = new Director();
    director.reset('prz');
    const during = new Set<string>();
    let after = '';
    for (let done = Infinity; race.time < done && race.phase !== 'finished';) {
      for (let i = 0; i < 6; i++) race.advance();
      const { follow, angle } = director.update(race, 0.1, false, () => true);
      const wreck = race.cars.find((c) => c.out);
      if (!wreck) continue;
      const hazard = race.control!.state.hazards.find((h) => h.driverId === wreck.driverId);
      if (hazard?.clearAt && hazard.clearAt - race.time < 5) during.add(`${follow === wreck.driverId} ${angle}`);
      if (wreck.out!.cleared && done === Infinity) done = race.time + 9;
      after = `${follow === wreck.driverId}`;
    }
    expect([...during]).toEqual(['true side']);
    expect(after).toBe('false');
  }, 60_000);

  it('powtórka ma chwilę z pracą służb, a przewinięcie w obie strony pokazuje to samo', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 5, scenario: 'crash' }, 2));
    while (race.phase !== 'finished') race.advance();
    const tape = new Tape(record(race), 'prz');
    while (!tape.ready) tape.prepare(2000);
    const moment = tape.moments.find((m) => m.kind === 'services')!;
    expect((moment.step - moment.from) / 60).toBeGreaterThan(WORK);
    const look = (step: number) => {
      const at = tape.load(step);
      while (at.step < step) at.advance();
      const motion = new Motion();
      motion.remember(at);
      const { rescue, cleared } = motion.poses(at, 1).find((p) => p.id === moment.who)!;
      return JSON.stringify([rescue && rescueStage(rescue), cleared]);
    };
    const steps = [moment.from, moment.step - 300, moment.step - 60, moment.step + 60];
    const forward = steps.map(look);
    expect(new Set(forward).size).toBe(steps.length);
    expect([...steps].reverse().map(look).reverse()).toEqual(forward);
  }, 60_000);
});
