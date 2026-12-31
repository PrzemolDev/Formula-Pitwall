import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { answered, type Feint } from '../src/sim/battle/feint.ts';
import { dodge, NO_DODGE, waterOn } from '../src/sim/battle/rain.ts';
import { guardChance, habitOf, known, recall, type Habits } from '../src/sim/battle/rival-memory.ts';
import { caution, laterWorth, type Situation } from '../src/sim/battle/situation.ts';
import { NOTEBOOK, type Decision } from '../src/sim/battle/skills.ts';
import { PERSONA_IDS, PERSONAS, tacticalSteps, traitsOf, type Persona } from '../src/sim/battle/traits.ts';
import { BATTLE, CAR } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig, withPlayers, type RaceSetup } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import type { GridEntry, RaceConfig, RaceEvent } from '../src/sim/types.ts';
import { mistBehind, puddleAt, puddleGrip, roofOf, soaked, underWheels, waterMap } from '../src/sim/water.ts';

const IDS = ['prz', 'lem', 'fer', 'var'] as const;
type Mode = 'normal' | 'attack' | 'save';

/** Wyścig czterech aut, w którym `tempo` obowiązuje wszystkich od świateł. */
const config = (
  x: Partial<RaceConfig> & { tempo?: Mode; each?: (i: number) => Partial<GridEntry> } = {},
): RaceConfig => {
  const { tempo = 'normal', each, ...rest } = x;
  return {
    ...{ trackId: 'monza', laps: 3, seed: 5, drs: 'on', contacts: 'full', crew: 'sure' },
    grid: IDS.map((driverId, i) => ({
      ...{ driverId, slot: i, pace: 1, tempo, tyres: 'M' as const, box: i },
      rival: { tempos: [], defends: true },
      ...each?.(i),
    })),
    ...rest,
  };
};
const drive = (race: Race, until = Infinity): Race => {
  while (race.phase !== 'finished' && race.step < until) race.advance();
  return race;
};
/** Decyzje zapisane w dzienniku programisty podczas jazdy. */
function diary(race: Race): Decision[] {
  const out: Decision[] = [];
  NOTEBOOK.write = (d) => out.push(d);
  try {
    drive(race);
  } finally {
    NOTEBOOK.write = null;
  }
  return out;
}

describe('1. pamięć o rywalu', () => {
  const usual = BATTLE.guardLikely;
  const seen = (h: Habits, id: string, zone: number, closed: boolean, time: number, grip = 0.95): Habits =>
    recall(h, id, zone, time, grip, (x) => (closed ? { closed: x.closed + 1 } : { open: x.open + 1 }));
  const three = [1, 2, 3].reduce<Habits>((h, lap) => seen(h, 'lem', 4, true, lap * 82), []);

  it('po trzech podobnych obronach spodziewa się czwartej, a po zmianie zachowania zmienia zdanie', () => {
    const chance = (h: Habits): number => guardChance(habitOf(h, 'lem', 4), usual);
    expect(chance([])).toBe(usual);
    expect(chance(three)).toBeGreaterThan(usual + 0.25);
    const changed = [4, 5, 6].reduce<Habits>((h, lap) => seen(h, 'lem', 4, false, lap * 82), three);
    expect(chance(changed)).toBeLessThan(chance(three) - 0.15);
    // jedna obserwacja nie robi z rywala obrońcy
    expect(chance(seen([], 'lem', 4, true, 82))).toBeLessThan(0.6);
  });

  it('nie przenosi historii na innego rywala ani na inny zakręt', () => {
    expect(known(habitOf(three, 'fer', 4))).toBe(0);
    expect(known(habitOf(three, 'lem', 5))).toBe(0);
    expect(guardChance(habitOf(three, 'fer', 4), usual)).toBe(usual);
  });

  it('stare obserwacje i sprzed wymiany opon ważą mniej', () => {
    const later = (time: number, grip: number): number => seen(three, 'lem', 4, true, time, grip)[0]!.closed;
    expect(later(1000, 0.9)).toBeLessThan(later(330, 0.9));
    expect(later(330, 1.05)).toBeLessThan(later(330, 0.9) - 0.5);
  });
});

describe('2. zwód', () => {
  it('odpowiedzią jest widoczny ruch rywala, a nie jego polecenie', () => {
    const f: Feint = { rivalId: 'lem', zone: 0, from: 0.2, since: 0, over: false };
    expect(answered(f, 0.2)).toBe(false);
    expect(answered(f, 0.2 + BATTLE.feintAnswer + 0.05)).toBe(true);
  });

  it('w wyścigu na jedną strefę przypada najwyżej jeden zwód, a zapis w jego trakcie niczego nie zmienia', () => {
    let feints = 0;
    // zwód jest rzadki, mniej więcej jeden na dwa takie wyścigi: w tych ziarnach występuje na pewno
    for (const seed of [6, 16, 28, 32]) {
      const c = config({ seed, laps: 5, each: (i) => ({ tempo: i ? 'attack' : 'normal' }) });
      const race = new Race(c);
      const copies: Race[] = [];
      let read = 0;
      while (race.phase !== 'finished') {
        race.advance();
        for (; read < race.events.length; read++) {
          const e = race.events[read]!;
          if (e.kind !== 'feint' || !e.inside) continue;
          feints++;
          if (copies.length < 2) copies.push(Race.load(c, unpack(pack(race.save()))));
        }
      }
      const starts = race.events.filter((e) => e.kind === 'feint' && e.inside);
      const places = starts.map((e) => `${e.driverId}|${e.lap}|${e.corner}`);
      expect(new Set(places).size).toBe(places.length);
      for (const copy of copies) expect(stateHash(drive(copy))).toBe(stateHash(race));
    }
    expect(feints).toBeGreaterThan(0);
  });
});

describe('3. presja', () => {
  const pressure = (race: Race, i: number): number =>
    (race as unknown as { runtime: { driver: { pressure: number } | null }[] }).runtime[i]!.driver!.pressure;

  it('rośnie, gdy ktoś długo jedzie blisko, i sama z siebie nie zmienia jazdy', () => {
    // goniący jest szybszy, ale oszczędza opony, więc siedzi na ogonie i nie próbuje wyprzedzać
    const run = (follower: boolean): { race: Race; most: number } => {
      const c = config({
        laps: 2,
        drs: 'off',
        each: (i) => ({ rival: undefined, tempo: i ? 'save' : 'normal', pace: i ? 1.012 : 1 }),
      });
      const race = new Race({ ...c, grid: c.grid.slice(0, follower ? 2 : 1) });
      let most = 0;
      while (race.phase !== 'finished') {
        race.advance();
        most = Math.max(most, pressure(race, 0));
      }
      return { race, most };
    };
    const [alone, chased] = [run(false), run(true)];
    expect(alone.most).toBe(0);
    expect(chased.most).toBeGreaterThan(0.3);
    expect(chased.race.car('prz').lapTimes).toEqual(alone.race.car('prz').lapTimes);
  });
});

describe('8. sytuacja w wyścigu', () => {
  const L = 5793;
  const now = (x: Partial<Situation>): Situation => ({ toFinish: 5 * L, toBox: null, wear: 0.8, heat: 10, ...x });

  it('ta sama okazja jest cenniejsza na końcu, a tuż przed zjazdem i na zużytych oponach musi być pewniejsza', () => {
    const at = (x: Partial<Situation>, tempo: Mode = 'normal', chased = false): number =>
      caution(now(x), tempo, 400, L, chased);
    expect(at({})).toBe(0);
    expect(at({ toFinish: 0.7 * L })).toBeLessThan(at({ toFinish: 1.5 * L }));
    expect(at({ toFinish: 1.5 * L })).toBeLessThan(0);
    expect(at({ toBox: 600 })).toBeGreaterThan(0);
    expect(at({ wear: 0.1 })).toBeGreaterThan(0);
    expect(at({}, 'normal', true)).toBeGreaterThan(0);
    // „Oszczędzaj” nie zamienia się w walkę nawet przed metą
    expect(at({ toFinish: 0.7 * L }, 'save')).toBe(0);
  });

  it('nie odkłada ataku na zakręt, do którego już nie dojedzie', () => {
    expect(laterWorth(now({ toFinish: 500 }), 900)).toBe(0);
    expect(laterWorth(now({ toBox: 500 }), 900)).toBe(0);
    expect(laterWorth(now({}), 900)).toBeGreaterThan(0);
  });
});

describe('9. ulewa', () => {
  const monza = getTrack('monza', true);
  const monaco = getTrack('monaco', true);

  it('kałuże leżą w symulacji, są zawsze te same, a pod dachem i na suchym torze ich nie ma', () => {
    for (const track of [monza, monaco]) {
      expect(waterMap(track)).toEqual(waterMap(track));
      let wet = 0;
      for (let s = 0; s < track.length; s += 10) if ([-5, 0, 5].some((x) => puddleAt(track, s, x) > 0.2)) wet++;
      expect(wet).toBeGreaterThan(20);
    }
    const [from, to] = roofOf(monaco)!;
    for (let s = from + 5; s < to - 5; s += 5) expect(soaked(monaco, s) ? puddleAt(monaco, s, 0) : 0).toBe(0);
    const dry = getTrack('monza');
    for (let s = 0; s < dry.length; s += 50) expect(underWheels(dry, s, 0)).toBe(0);
  });

  it('woda zabiera więcej przyczepności przy dużej prędkości i głębszej kałuży', () => {
    expect(puddleGrip(0, 80)).toBe(1);
    expect(puddleGrip(0.8, 10)).toBeGreaterThan(puddleGrip(0.8, 70));
    expect(puddleGrip(0.8, 70)).toBeLessThan(puddleGrip(0.3, 70));
    expect(puddleGrip(1, 100)).toBeGreaterThan(0.6);
  });

  it('mgła zależy od odległości i prędkości auta z przodu, a z boku jej nie ma', () => {
    const at = 1000;
    const mist = (speed: number, gap: number, side = 0): number => mistBehind(monza, at, speed, gap, side);
    expect(mist(80, 15)).toBeGreaterThan(mist(80, 50));
    expect(mist(80, 15)).toBeGreaterThan(mist(30, 15));
    expect(mist(80, 15, 5)).toBeLessThan(mist(80, 15) / 2);
    expect(mist(80, 200)).toBe(0);
  });

  it('omija wodę, gdy jest dokąd, a gdy ktoś jedzie obok, zostaje i mówi, że lepsze miejsce jest zajęte', () => {
    const lane = monza.lanes[0];
    const edge = monza.halfWidth - 0.35 - CAR.width / 2;
    let moved = 0;
    let stayed = 0;
    for (let s = 100; s < monza.length; s += 60) {
      if (waterOn(monza, lane, s + 24, s + 160, 0, 80) < 0.005) continue;
      const run = (free: boolean): ReturnType<typeof dodge> =>
        dodge(
          monza,
          lane,
          s,
          80,
          NO_DODGE,
          0,
          edge,
          () => free,
          () => 0,
        );
      const [open, closed] = [run(true), run(false)];
      if (open.to.off !== 0) {
        moved++;
        const lost = (off: number): number => waterOn(monza, lane, s + 24, s + 160, off, 80);
        expect(lost(open.to.off)).toBeLessThan(lost(0));
      }
      expect(closed.to.off).toBe(0);
      if (closed.blocked) stayed++;
    }
    expect(moved).toBeGreaterThan(3);
    expect(stayed).toBe(moved);
  });

  it('pora dnia nie zmienia ani jednej decyzji, a wszyscy dojeżdżają na W', () => {
    const run = (timeOfDay: 'day' | 'night'): Race => drive(new Race(config({ weather: 'rain', timeOfDay, laps: 2 })));
    const [day, night] = [run('day'), run('night')];
    expect(night.cars.map((c) => c.lapTimes)).toEqual(day.cars.map((c) => c.lapTimes));
    expect(night.events.map((e) => [e.time, e.kind, e.driverId])).toEqual(
      day.events.map((e) => [e.time, e.kind, e.driverId]),
    );
    expect(day.cars.every((c) => c.finishTime !== null && c.tyres.compound === 'W')).toBe(true);
  });
});

describe('10. osobowości', () => {
  it('są cztery, każda cecha mieści się w granicach, a zrównoważona niczego nie zmienia', () => {
    expect(PERSONA_IDS).toHaveLength(4);
    for (const p of PERSONA_IDS)
      for (const value of Object.values(PERSONAS[p])) expect(Math.abs(value)).toBeLessThanOrEqual(1);
    expect(Object.values(traitsOf(undefined)).every((v) => v === 0)).toBe(true);
    for (const p of PERSONA_IDS) {
      const steps = tacticalSteps(traitsOf(p), BATTLE.thinkEvery);
      expect(Number.isInteger(steps)).toBe(true);
      expect(steps).toBeGreaterThanOrEqual(3);
    }
    const plain = drive(new Race(config()));
    const named = drive(new Race(config({ each: () => ({ persona: 'balanced' as Persona }) })));
    expect(named.cars.map((c) => c.lapTimes)).toEqual(plain.cars.map((c) => c.lapTimes));
  });

  it('charakter zmienia decyzje, a nie osiągi: samotne okrążenie jest co do bitu takie samo', () => {
    const lap = (persona: Persona): readonly number[] => {
      const c = config({ laps: 2, each: () => ({ persona }) });
      return drive(new Race({ ...c, grid: c.grid.slice(0, 1) })).car('prz').lapTimes;
    };
    for (const p of PERSONA_IDS) expect(lap(p)).toEqual(lap('balanced'));
    const race = (persona: Persona): RaceEvent[] =>
      drive(new Race(config({ laps: 5, tempo: 'attack', each: (i) => (i === 3 ? { persona } : {}) }))).events;
    const kinds = (list: RaceEvent[]): string => list.map((e) => `${e.kind}${e.time}`).join();
    expect(kinds(race('aggressive'))).not.toBe(kinds(race('patient')));
  });
});

describe('10. równe szanse', () => {
  const grid = (names: readonly string[]): GridEntry[] =>
    names.map((driverId, i) => ({
      ...{ driverId, slot: i, pace: 1 + [0.002, 0, 0.003, -0.002][i]!, tyres: 'M' as const, box: i },
      tempo: i === 2 ? ('normal' as const) : ('attack' as const),
      rival: { tempos: [], defends: true },
    }));
  /** Czasy okrążeń w kolejności pól startowych. */
  const times = (race: Race): Array<readonly number[]> =>
    [...race.config.grid].sort((a, b) => a.slot - b.slot).map((e) => race.car(e.driverId).lapTimes);

  it('kolejność aut w konfiguracji nie wpływa na walkę', () => {
    for (const trackId of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos']) {
      const [a, b, c, d] = grid(IDS) as [GridEntry, GridEntry, GridEntry, GridEntry];
      const one = drive(new Race(config({ trackId, grid: [a, b, c, d] })));
      const two = drive(new Race(config({ trackId, grid: [d, b, a, c] })));
      expect(times(two)).toEqual(times(one));
    }
  });

  it('nazwa kierowcy nie wpływa na decyzje', () => {
    const plain = new Race(config({ grid: grid(IDS) }));
    const other = new Race(config({ grid: grid(['zz', 'qq', 'aa', 'mm']) }));
    // losy blokad, uślizgów i pomyłek wyznacza ziarno wyścigu razem z nazwą, więc do porównania muszą być te same
    plain.cars.forEach(({ lockLuck, slipLuck }, i) => Object.assign(other.cars[i]!, { lockLuck, slipLuck }));
    const [mine, theirs] = [plain.save(), other.save()];
    const drivers = theirs.drivers.map((d, i) => d && { ...d, luck: mine.drivers[i]!.luck });
    const same = Race.load(other.config, { ...theirs, drivers });
    expect(times(drive(same))).toEqual(times(drive(plain)));
  });

  it('charaktery trafiają do wyścigu tylko wtedy, gdy gospodarz je włączy, i należą do kierowcy, a nie do pola', () => {
    const personas = (characters: RaceSetup['characters'], layout: RaceSetup['layout'] = 'close') =>
      setupConfig({ ...DEFAULT_SETUP, characters, layout }).grid.map((e) => e.persona);
    expect(DEFAULT_SETUP.characters).toBe('equal');
    expect(personas('equal')).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(new Set(personas('varied'))).toEqual(new Set(PERSONA_IDS));
    expect(personas('varied', 'spread')).toEqual(personas('varied'));
    // miejsce zajęte przez człowieka zachowuje charakter, a traci plan rywala
    const taken = withPlayers(setupConfig({ ...DEFAULT_SETUP, characters: 'varied' }), new Set(['lem']));
    const lem = taken.grid.find((e) => e.driverId === 'lem')!;
    expect(lem.persona).toBe('defender');
    expect(lem.rival).toBeUndefined();
  });
});

describe('dziennik decyzji', () => {
  it('jest poza stanem wyścigu i podaje, co kierowca widział, rozważał i dlaczego wybrał', () => {
    const c = config({ laps: 5, tempo: 'attack' });
    const race = new Race(c);
    const list = diary(race);
    expect(stateHash(race)).toBe(stateHash(drive(new Race(c))));
    expect(list.length).toBeGreaterThan(10);
    for (const d of list) {
      expect(d.options.length).toBeGreaterThan(0);
      expect(d.choice.length + d.why.length).toBeGreaterThan(3);
      expect(d.driverId).not.toBe(d.rivalId);
    }
    expect(JSON.stringify(list)).not.toMatch(/"(box|asked|defendUntil|wear)"/);
  });
});
