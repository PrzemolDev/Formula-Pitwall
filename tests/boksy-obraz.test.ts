import { describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { tyreView } from '../src/app/tyres.ts';
import { pitLive, pitView } from '../src/app/pit-view.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { planStop } from '../src/sim/pit/crew.ts';
import { PIT } from '../src/sim/pit/params.ts';
import { skipToTrial, trial, TRIAL_LAP } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { getTrack } from '../src/sim/track.ts';
import { filmShot } from '../src/render/pit/film.ts';
import { crewScene, fitted, lifts, type CrewInput } from '../src/render/pit/moves.ts';

const stop = planStop({ at: 1000, penalty: 0, key: 'obraz', crew: 'sure', forceRetry: 2 });
const input = (step: number, more: Partial<CrewInput> = {}): CrewInput => ({
  toStall: 0,
  runFrom: 60,
  runTo: 25,
  side: 1,
  garage: 6,
  stop,
  step,
  old: 'M',
  fresh: 'H',
  ...more,
});

describe('ekipa na stanowisku', () => {
  it('gdy auto dojeżdża, ma na miejscach 17 osób: 12 przy kołach, dwa podnośniki, dwóch przy aucie i kontrolera', () => {
    for (const toStall of [25, 5, 0]) {
      const roles = crewScene(input(900, { toStall, stop: null })).figures.map((f) => f.role);
      const count = (r: string): number => roles.filter((x) => x === r).length;
      expect(roles).toHaveLength(17);
      expect([count('gun'), count('off'), count('on')]).toEqual([4, 4, 4]);
      expect([count('front'), count('rear'), count('steady'), count('control')]).toEqual([1, 1, 2, 1]);
    }
  });

  it('nikt nie skacze między klatkami, a zapytany dwa razy o ten sam krok daje ten sam obraz', () => {
    const end = { ...stop, release: stop.ready };
    let last = crewScene(input(stop.at));
    expect(crewScene(input(900, { toStall: 200, stop: null })).figures).toEqual([]);
    for (let step = stop.at + 0.5; step < stop.ready + 120; step += 0.5) {
      const now = crewScene(input(step, { stop: end }));
      now.figures.forEach((f, i) => {
        const p = last.figures[i]!;
        expect(Math.hypot(f.x - p.x, f.z - p.z)).toBeLessThan(0.05);
      });
      last = now;
    }
    expect(crewScene(input(1100.25))).toEqual(crewScene(input(1100.25)));
  });

  it('przy piaście nigdy nie ma dwóch opon naraz, a zdjęte i nowe koło nie wchodzą w siebie', () => {
    for (let step = stop.at; step < stop.ready; step += 0.5) {
      const { wheels } = crewScene(input(step));
      wheels.forEach((a, i) => {
        for (const b of wheels.slice(i + 1))
          expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2])).toBeGreaterThan(0.3);
      });
    }
    for (const w of stop.wheels) {
      expect(fitted(w, w.off[0] - 1)).toBe('old');
      expect(fitted(w, w.off[1])).toBe('none');
      expect(fitted(w, w.on[1])).toBe('new');
    }
  });

  it('koła schodzą dopiero z podniesionego auta, a auto rusza opuszczone', () => {
    for (const w of stop.wheels) expect(lifts(stop, w.off[0])).toEqual({ front: 1, rear: 1 });
    expect(lifts(stop, stop.ready)).toEqual({ front: 0, rear: 0 });
  });
});

describe('ujęcia kamery', () => {
  it('idą po kolei: dojazd, zmiana kół, powrót', () => {
    const lane = pitLane(getTrack('monza'))!;
    const stall = lane.stalls[0]!;
    const shot = (u: number, phase: 'in' | 'stop' | 'out', sinceRelease: number | null = null) =>
      filmShot(lane, { u, phase, sinceRelease, rival: null }, stall)?.name;
    expect(shot(lane.enter, 'in')).toBeUndefined();
    expect(shot(stall - 80, 'in')).toBe('approach');
    expect(shot(stall - PIT.turnIn + 6, 'in')).toBe('change');
    expect(shot(stall, 'stop')).toBe('change');
    expect(shot(stall + 1, 'out', 0.3)).toBe('change');
    expect(shot(stall + 30, 'out', 3)).toBe('exit');
  });
});

describe('stan dla przycisków', () => {
  const start = (id: string): Race => {
    const race = new Race(trial(id)!.config);
    skipToTrial(race);
    return race;
  };

  it('każde koło przechodzi swoje stany, a zegar postoju po zielonym świetle stoi', () => {
    const race = start('kolo');
    race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: 'H', lap: TRIAL_LAP });
    while (race.car('prz').pit?.phase !== 'stop') race.advance();
    const seen = [0, 1, 2, 3].map(() => new Set<string>());
    while (!race.car('prz').pit!.stop!.release) {
      pitLive(race, 'prz')!.wheels.forEach((s, i) => seen[i]!.add(s));
      race.advance();
    }
    seen.forEach((s, i) =>
      expect([...s]).toEqual(['waiting', 'off', 'bare', 'on', ...(i === 3 ? ['retry'] : []), 'done']),
    );
    const { standing } = pitLive(race, 'prz')!;
    for (let k = 0; k < 60; k++) race.advance();
    expect(pitLive(race, 'prz')!.standing).toBe(standing);
    while (race.car('prz').pit) race.advance();
    expect(pitView(race, 'prz', null, tyreView(race, 'prz', null))!.summary).toBe(race.car('prz').pits[0]);
  });

  it('przed punktem decyzji uprzedza o ostatnim bezpiecznym zjeździe, a gdy H nie wystarczą, mówi to wprost', () => {
    const seen = (tempo: 'normal' | 'attack', laps: number, wear: number, lap: number) => {
      const grid = [{ driverId: 'prz', slot: 0, pace: 1, tempo, box: 0 }];
      const race = new Race({ trackId: 'monza', laps, grid });
      const car = race.car('prz');
      while (car.distance < race.track.length * (lap - 0.4)) race.advance();
      car.tyres = { ...car.tyres, wear };
      return pitView(race, 'prz', null, tyreView(race, 'prz', null))!;
    };
    // zapas na więcej niż jedno okrążenie: jeszcze nie ma pośpiechu
    expect(seen('normal', 10, 0.45, 5)).toMatchObject({ lastSafe: false, short: false });
    // zapas bliski zeru: to okrążenie jest ostatnie, a w ataku ten sam stan opon kończy się wcześniej
    expect(seen('normal', 10, 0.15, 5)).toMatchObject({ lastSafe: true, short: false });
    const wear = 0.26;
    expect([seen('normal', 10, wear, 5).lastSafe, seen('attack', 10, wear, 5).lastSafe]).toEqual([false, true]);
    // zjazd na początku długiego wyścigu: nawet twarde nie dojadą do mety w tym tempie
    expect(seen('attack', 10, 0.15, 2)).toMatchObject({ lastSafe: true, short: true });
  });

  it('na ostatnim okrążeniu mówi, że zjazdu już nie ma', () => {
    const race = start('czysty');
    while (race.car('prz').lap < race.config.laps) race.advance();
    expect(pitView(race, 'prz', null, tyreView(race, 'prz', null))!.blocked).toMatch(/przed metą/);
  });

  it('radio nie straszy rywalem, który stoi w alei', () => {
    const race = start('kolejka');
    const order = (): string[] => race.order().map((c) => c.driverId);
    while (race.car('lem').pit?.phase !== 'stop') race.advance();
    while (order().indexOf('lem') < order().indexOf('prz')) race.advance();
    while (order()[order().indexOf('prz') + 1] !== 'lem' && race.car('lem').pit) race.advance();
    expect(race.car('lem').pit).not.toBeNull();
    expect(radioFacts(race, 'prz', peopleFrom()).behind).toBeNull();
  });
});
