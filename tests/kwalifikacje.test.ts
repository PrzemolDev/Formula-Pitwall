import { describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { Radio, type LineId } from '../src/audio/radio.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import {
  classification,
  cutsFor,
  gridFor,
  rankPart,
  type Attempt,
  type Effort,
  type GridDrop,
} from '../src/rules/qualifying.ts';
import { INTACT } from '../src/sim/damage.ts';
import { DT } from '../src/sim/params.ts';
import { sessionRules, type RunOrder, type SessionKind } from '../src/sim/quali.ts';
import { Race, type SavedRace } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';
import { trackInfo } from '../src/sim/track.ts';
import type { RaceConfig } from '../src/sim/types.ts';

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `k${i}`);
const lap = (time: number, at = 1, why = ''): Attempt => ({ time, sectors: [], compound: 'S', at, why });
const effort = (driverId: string, attempts: Attempt[] = [], began = attempts.length > 0, left = began): Effort => ({
  ...{ driverId, attempts, began, left },
});

describe('tabela części', () => {
  it('liczy się najlepszy ważny czas, a skasowane okrążenie nie pomaga', () => {
    const rows = rankPart(
      [effort('a', [lap(80), lap(79)]), effort('b', [lap(70, 1, 'limity toru'), lap(79.5)])],
      ['a', 'b'],
      1,
    );
    expect(rows.map((r) => [r.driverId, r.best?.time, r.through])).toEqual([
      ['a', 79, true],
      ['b', 79.5, false],
    ]);
  });
  it('remis co do tysięcznej wygrywa ten, kto był pierwszy', () => {
    const rows = rankPart([effort('a', [lap(80.123, 50)]), effort('b', [lap(80.123, 40)])], ['a', 'b'], 1);
    expect(rows.map((r) => r.driverId)).toEqual(['b', 'a']);
  });
  it('bez czasu decyduje, jak daleko kto doszedł, a przy tym samym powodzie poprzednia kolejność', () => {
    const rows = rankPart(
      [
        effort('garaż2'),
        effort('wyjechał', [], false, true),
        effort('garaż1'),
        { ...effort('zaczął', [], true), bad: '' },
        { ...effort('wypadł', [], true), bad: 'limity toru' },
        effort('skasowany', [lap(75, 1, 'limity toru')]),
        effort('z czasem', [lap(99)]),
      ],
      ['garaż1', 'garaż2', 'wyjechał', 'wypadł', 'zaczął', 'skasowany', 'z czasem'],
      1,
    );
    expect(rows.map((r) => r.driverId)).toEqual([
      'z czasem',
      'skasowany',
      'wypadł',
      'zaczął',
      'wyjechał',
      'garaż1',
      'garaż2',
    ]);
    expect(rows.slice(1).map((r) => r.note)).toEqual([
      'limity toru',
      'limity toru',
      'nie ukończył okrążenia pomiarowego',
      'nie zdążył rozpocząć pomiaru',
      'nie wyjechał na tor',
      'nie wyjechał na tor',
    ]);
  });
  it.each([
    [10, [8, 5]],
    [5, [4, 3]],
  ])('%i aut: awans %j, a odpadli zostają w swojej grupie', (cars, cuts) => {
    expect(cutsFor(cars)).toEqual(cuts);
    const all = ids(cars);
    const q1 = rankPart(
      all.map((id, i) => effort(id, [lap(80 + i)])),
      all,
      cuts[0]!,
    );
    const second = q1.filter((r) => r.through).map((r) => r.driverId);
    // w następnych częściach kolejność się odwraca
    const q2 = rankPart(
      second.map((id, i) => effort(id, [lap(80 - i)])),
      second,
      cuts[1]!,
    );
    const third = q2.filter((r) => r.through).map((r) => r.driverId);
    const q3 = rankPart(
      third.map((id, i) => effort(id, [lap(80 - i)])),
      third,
      0,
    );
    const order = classification([q1, q2, q3]);
    expect(new Set(order).size).toBe(cars);
    expect(order.slice(cuts[0])).toEqual(all.slice(cuts[0]));
    expect(order.slice(cuts[1], cuts[0])).toEqual(q2.slice(cuts[1]).map((r) => r.driverId));
  });
});

describe('pola startowe', () => {
  const order = ids(10);
  const slotOf = (drops: GridDrop[]) => gridFor(order, drops).map((g) => g.driverId);
  it('bez kar nic się nie zmienia', () => expect(slotOf([])).toEqual(order));
  it('kara cofa o podaną liczbę pól, a powody widać u wszystkich, których dotyczy', () => {
    const grid = gridFor(order, [{ driverId: 'k1', places: 3, reason: 'kolizja' }]);
    expect(grid.map((g) => g.driverId).slice(0, 6)).toEqual(['k0', 'k2', 'k3', 'k4', 'k1', 'k5']);
    expect(grid.find((g) => g.driverId === 'k1')).toMatchObject({
      qualified: 2,
      slot: 5,
      why: 'kolizja: 3 pola w tył',
    });
    expect(grid.find((g) => g.driverId === 'k2')!.why).toBe('awans dzięki karom rywali');
    expect(grid[0]!.why).toBe('');
  });
  it('kary jednego kierowcy się sumują, a na końcu stawki nie ma dokąd cofnąć', () => {
    const drops = [
      { driverId: 'k7', places: 3, reason: 'kolizja' },
      { driverId: 'k7', places: 3, reason: 'blokowanie' },
    ];
    const last = gridFor(order, drops).at(-1)!;
    expect(last).toMatchObject({ driverId: 'k7', slot: 10 });
    expect(last.why).toMatch(/kolizja: 3 pola w tył, blokowanie: 3 pola w tył, ale dalej nie ma wolnego pola/);
  });
  it('przy każdym zestawie kar każde pole dostaje dokładnie jeden kierowca, a nikt ukarany nie zyskuje', () => {
    let dice = 7;
    const next = (n: number): number => (dice = (dice * 48271) % 2147483647) % n;
    for (let k = 0; k < 3000; k++) {
      const drops = Array.from({ length: next(8) }, () => ({
        driverId: `k${next(10)}`,
        places: 1 + next(9),
        reason: 'x',
      }));
      const grid = gridFor(order, drops);
      expect(new Set(grid.map((g) => g.driverId)).size).toBe(10);
      expect(grid.map((g) => g.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const free = grid.filter((g) => !drops.some((d) => d.driverId === g.driverId));
      expect(free.map((g) => g.qualified)).toEqual(free.map((g) => g.qualified).sort((a, b) => a - b));
      for (const g of grid) if (!free.includes(g)) expect(g.slot).toBeGreaterThanOrEqual(g.qualified - drops.length);
    }
  });
});

const config = (kind: SessionKind, more: Partial<RaceSetup> = {}, seed = 3, human = true): RaceConfig => {
  const setup = { ...DEFAULT_SETUP, track: 'spielberg', cars: 5, laps: 10, ...more } as RaceSetup;
  const { lap: typical, laps } = trackInfo(setup.track);
  return setupConfig(setup, seed, human ? undefined : new Set(), undefined, {
    session: sessionRules(kind, typical, setup.cars),
    ...{ tyreLaps: laps, skyLaps: 14 },
  });
};
const run = (race: Race, until: () => boolean, seconds = 2400): Race => {
  const limit = race.step + seconds / DT;
  while (!until() && race.step < limit && !race.over) race.advance();
  expect(until(), 'sesja nie doszła do tej chwili').toBe(true);
  return race;
};
const ended = (race: Race) => () => race.phase === 'finished';
const me = (race: Race) => race.session!.state.runners[race.cars.findIndex((c) => c.driverId === 'prz')]!;
const order = (race: Race, o: RunOrder): void => race.submit({ type: 'run', step: race.step, driverId: 'prz', ...o });

describe('sesja na torze', () => {
  it('zapis w każdej fazie i wczytanie dają tę samą sesję co do bitu', () => {
    const setup = config('quali', { weather: 'dynamic' }, 11, false);
    const race = new Race(setup);
    const saves: Array<[string, SavedRace]> = [];
    const seen = new Set<string>();
    run(race, () => {
      const { state } = race.session!;
      const now = `${state.part} ${state.phase}`;
      if (!seen.has(now)) {
        seen.add(now);
        saves.push([now, unpack(pack(race.save())) as SavedRace]);
      }
      return race.phase === 'finished';
    });
    // znacznik końca czasu bywa w tym samym kroku co koniec części, gdy nikt już nie jedzie
    expect([...seen].filter((n) => !n.endsWith('flag'))).toEqual([
      ...['0 run', '0 break', '1 run', '1 break', '2 run', '2 break', '2 done'],
    ]);
    const some = saves.filter(([n]) => ['0 break', '1 flag', '2 run'].includes(n));
    expect(some.length).toBe(3);
    for (const [name, saved] of some) {
      const copy = Race.load(setup, saved);
      run(copy, ended(copy));
      expect(stateHash(copy), name).toBe(stateHash(race));
      expect(copy.session!.state.results).toEqual(race.session!.state.results);
    }
    const { results } = race.session!.state;
    expect(results.map((rows) => rows.length)).toEqual([5, 4, 3]);
    expect(results.map((rows) => rows.filter((r) => r.through).length)).toEqual([4, 3, 0]);
    // miejsca na mecie sesji to klasyfikacja, każde dokładnie raz
    expect(race.cars.map((c) => c.finishPlace).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('jedno okrążenie: wszyscy jadą osobno, w tych samych warunkach i bez kontaktu', () => {
    const race = new Race(config('lap', { cars: 10, weather: 'dynamic' }));
    order(race, { run: 'go', compound: 'S' });
    run(race, ended(race));
    const [rows] = race.session!.state.results;
    expect(rows!.length).toBe(10);
    expect(rows!.filter((r) => r.best).length).toBeGreaterThanOrEqual(8);
    expect(race.events.filter((e) => e.kind === 'contact')).toEqual([]);
    const all = race.session!.state.runners.flatMap((r) => r.attempts);
    expect(all.length).toBeLessThanOrEqual(10);
    expect(me(race).attempts[0]?.compound).toBe('S');
  });

  it('gracz wybiera opony i chwilę wyjazdu, a bez decyzji inżynier wysyła go w ostatniej chwili', () => {
    const race = new Race(config('quali'));
    order(race, { run: 'go', compound: 'H' });
    run(race, () => me(race).stage === 'timed', 200);
    expect(race.car('prz').tyres.compound).toBe('H');
    order(race, { run: 'box' });
    run(race, () => me(race).stage === 'garage', 200);
    // przerwana próba nie daje czasu
    expect(me(race).attempts.every((a) => a.why)).toBe(true);
    run(race, () => race.session!.state.phase === 'break', 400);

    const idle = new Race(config('quali'));
    run(idle, () => me(idle).stage === 'out', 400);
    expect(idle.events.some((e) => e.kind === 'run-call' && e.driverId === 'prz')).toBe(true);
    run(idle, () => idle.session!.state.phase === 'break', 400);
    expect(me(idle).attempts.length).toBe(1);
  });

  it('kto zdąży minąć linię sekundę przed końcem, kończy okrążenie, a kto się spóźni, już nie zaczyna', () => {
    const late = (seconds: number): Race => {
      const race = new Race(config('quali'));
      const quali = race.session!;
      const i = race.cars.findIndex((c) => c.driverId === 'prz');
      // pierwszy wyjazd zaraz na początku, bo na niego inżynier wysyła gracza sam
      order(race, { run: 'go', compound: 'S' });
      run(race, () => me(race).stage === 'out', 30);
      order(race, { run: 'box' });
      run(race, () => race.time >= quali.deadline - quali.needs(i) - seconds, 600);
      expect(me(race).stage).toBe('garage');
      order(race, { run: 'go', compound: 'S' });
      return run(race, () => quali.state.phase === 'break', 400);
    };
    const inTime = late(1);
    expect(me(inTime).attempts.length).toBe(1);
    expect(me(inTime).attempts[0]!.at).toBeGreaterThan(inTime.session!.deadline);
    const tooLate = late(-15);
    expect(me(tooLate).attempts).toEqual([]);
    expect(tooLate.events.some((e) => e.kind === 'run-late' && e.driverId === 'prz')).toBe(true);
    expect(tooLate.session!.state.results[0]!.find((r) => r.driverId === 'prz')!.note).toBe(
      'nie zdążył rozpocząć pomiaru',
    );
  });

  it('kto odpadł, nie wyjedzie w następnej części, a jego miejsce się nie zmienia', () => {
    const race = new Race(config('quali'));
    order(race, { run: 'done' });
    run(race, () => race.session!.state.part === 1, 500);
    const [q1] = race.session!.state.results;
    expect(q1!.at(-1)).toMatchObject({ driverId: 'prz', through: false, note: 'nie wyjechał na tor' });
    order(race, { run: 'go', compound: 'S' });
    run(race, ended(race));
    expect(me(race).attempts).toEqual([]);
    expect(race.car('prz').finishPlace).toBe(5);
  });

  it('wypadek kasuje próbę, a w następnej części auto jest znowu sprawne', () => {
    const race = new Race(config('quali'));
    order(race, { run: 'go', compound: 'S' });
    run(race, () => me(race).attempts.length === 1 && me(race).stage === 'garage', 400);
    order(race, { run: 'go', compound: 'S' });
    run(race, () => race.session!.state.phase === 'break' || me(race).stage === 'timed', 400);
    const car = race.car('prz');
    car.out = { corner: 'zakręt próbny', time: race.time } as never;
    race.advance();
    expect(me(race).stage).toBe('done');
    run(race, () => race.session!.state.part === 1, 500);
    expect(race.car('prz').out).toBeNull();
    expect(race.car('prz').damage).toEqual(INTACT);
  });

  it('rozbite auto jest sprzątane z toru, jest żółta flaga, a reszta kończy swoje próby', () => {
    const race = new Race(config('quali', { track: 'monaco', cars: 10 }, 3, false));
    const { runners } = race.session!.state;
    const fast = (): number => runners.findIndex((r) => r.stage === 'timed');
    run(race, () => fast() >= 0, 300);
    const car = race.cars[fast()]!;
    const trouble = { kind: 'spin', cause: 'crash', since: race.time, side: 1, from: car.lateral, entry: 0, push: 0 };
    Object.assign(car, {
      trouble: { ...trouble, zone: 0, ahead: [], yaw: 1, turning: null },
      speed: 0,
      acceleration: 0,
    });
    car.out = { at: race.time, corner: 'próba', hit: 9, cleared: false } as never;
    run(race, () => race.session!.state.results.length === 1, 500);
    const kinds = race.events.map((e) => e.kind);
    for (const kind of ['yellow', 'cleared', 'green']) expect(kinds).toContain(kind);
    // w kwalifikacjach nie ma kolejki za Safety Carem: wystarcza żółta flaga
    expect(kinds).not.toContain('sc');
    const table = race.session!.state.results[0]!;
    expect(table.at(-1)!.driverId).toBe(car.driverId);
    expect(table.filter((r) => r.best !== null).length).toBeGreaterThanOrEqual(8);
  });

  it('trening kończy się od razu, gdy gracz ma dość', () => {
    const race = new Race(config('practice'));
    order(race, { run: 'go', compound: 'M' });
    run(race, () => me(race).attempts.length >= 1, 400);
    order(race, { run: 'done' });
    run(race, ended(race), 200);
    expect(race.session!.state.results[0]!.length).toBe(5);
  });

  it('dziesięć aut: 10, 8 i 5 w kolejnych częściach, a szybkie auto dostaje wolny tor', () => {
    const race = new Race(config('quali', { cars: 10, track: 'monaco' }, 5, false));
    run(race, ended(race), 3600);
    const { results, runners } = race.session!.state;
    expect(results.map((r) => r.length)).toEqual([10, 8, 5]);
    expect(new Set(classification(results)).size).toBe(10);
    expect(runners.length).toBe(10);
    const spoiled = race.events.filter((e) => e.kind === 'impeding').length;
    expect(spoiled).toBeLessThanOrEqual(3);
    // po końcu czasu nikt nie zaczyna nowej próby
    const flags = race.events.filter((e) => e.kind === 'part-flag');
    for (const flag of flags) {
      const end = race.events.find((e) => e.kind === 'part-end' && e.time >= flag.time)!;
      expect(race.events.filter((e) => e.kind === 'lap-start' && e.time > flag.time + DT && e.time < end.time)).toEqual(
        [],
      );
    }
  });

  it('deszcz w trakcie kwalifikacji: inżynierowie zmieniają opony, a każda część liczy tylko swoje czasy', () => {
    const race = new Race(config('quali', { cars: 10, weather: 'dynamic', sky: 'cycle' }, 5, false));
    const { state } = race.session!;
    const used = [new Set<string>(), new Set<string>(), new Set<string>()];
    run(
      race,
      () => {
        state.runners.forEach((r, i) => {
          if (r.stage === 'timed') used[state.part]!.add(race.cars[i]!.tyres.compound);
        });
        return race.phase === 'finished';
      },
      3600,
    );
    expect([...used[0]!]).toEqual(['S']);
    expect([...used[1]!].some((c) => c !== 'S')).toBe(true);
    expect(state.results.map((r) => r.length)).toEqual([10, 8, 5]);
    for (const rows of state.results) {
      const times = rows.flatMap((r) => (r.best ? [r.best.time] : []));
      expect(times).toEqual([...times].sort((x, y) => x - y));
      // kto nie ma czasu, jest za tymi, którzy go mają, i widzi powód
      expect(rows.slice(times.length).every((r) => !r.best && r.note)).toBe(true);
    }
    expect(new Set(classification(state.results)).size).toBe(10);
  });

  it('kto przytrzyma szybkie auto, traci trzy pola, a przepuszczający nie traci nic', () => {
    // to samo spotkanie dwa razy: raz wolne auto zjeżdża z drogi, raz uparcie na niej zostaje
    const meet = (stubborn: boolean) => {
      const race = new Race(config('quali', { cars: 5 }, 4, false));
      const { runners } = race.session!.state;
      const at = (...stages: string[]): number =>
        runners.findIndex((r, i) => stages.includes(r.stage) && !race.cars[i]!.pit);
      const early = (i: number): boolean => i >= 0 && race.cars[i]!.distance % race.track.length < 1200;
      run(race, () => early(at('timed')) && at('out', 'cool') >= 0, 900);
      const fast = race.cars[at('timed')]!;
      const slow = race.cars[at('out', 'cool')]!;
      // uparty kierowca nie robi miejsca i nie przyspiesza
      if (stubborn) Object.assign(race.session!, { giveWay: () => undefined, driving: () => null });
      const apart = (fast.distance - slow.distance) / race.track.length;
      slow.distance += Math.floor(apart) * race.track.length;
      while (slow.distance < fast.distance + 140) slow.distance += 10;
      const from = race.step;
      run(race, () => race.step > from + 40 / DT, 60);
      return { drops: race.session!.state.drops, slow: slow.driverId };
    };
    expect(meet(false).drops).toEqual([]);
    const { drops, slow } = meet(true);
    expect(drops).toEqual([{ driverId: slow, places: 3, reason: 'blokowanie na okrążeniu pomiarowym' }]);
  });

  it('radio mówi o sesji, a nie o mecie, postojach i okrążeniach wyścigu', () => {
    const race = new Race(config('quali', { weather: 'dynamic' }, 4));
    order(race, { run: 'auto', on: true });
    const people = peopleFrom();
    const said: LineId[] = [];
    const radio = new Radio({ say: (id) => said.push(id), hush: () => undefined });
    radio.mode = 'full';
    let read = 0;
    run(race, () => {
      if (race.step % 3 && race.phase !== 'finished') return false;
      const facts = radioFacts(race, 'prz', people);
      for (; read < race.events.length; read++) radio.event(race.events[read]!, facts);
      radio.update(facts, 3 * DT);
      return race.phase === 'finished';
    });
    const talk = said.filter((id) => !/^(proba|k-|zolta-|obrot|rozbity)/.test(id));
    expect(talk.filter((id) => !id.startsWith('sesja-'))).toEqual([]);
    expect(talk).toContain('sesja-na-czas');
    expect(talk.some((id) => ['sesja-awans', 'sesja-odpadamy'].includes(id))).toBe(true);
  });
});
