/**
 * Droga rozbitego auta od zatrzymania do zabrania przez służby. Czasy pracy służb są częścią zasad gry, więc próby
 * pilnują, żeby nikt ich po cichu nie skrócił ani nie wydłużył, i żeby żaden wrak nie został na torze na zawsze.
 */
import { describe, expect, it } from 'vitest';
import { WreckLog } from '../src/app/bug-report.ts';
import { Motion } from '../src/app/poses.ts';
import { Tape } from '../src/app/replay/tape.ts';
import { stillThere } from '../src/render/labels.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { NEUTRAL } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig } from '../src/sim/setup.ts';
import type { CarState } from '../src/sim/types.ts';
import { follow } from '../tools/wraki.ts';
import { wreck } from './helpers.ts';

const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'] as const;
const start = (track: string, laps: number, seed = 3): Race =>
  new Race(setupConfig({ ...DEFAULT_SETUP, track, laps, cars: 5 }, seed));
/** Jedzie, aż prowadzący przejedzie tyle okrążeń. */
const reach = (race: Race, laps: number): void => {
  while (Math.max(...race.cars.map((c) => c.distance)) < laps * race.track.length) race.advance();
};
const fromBack = (race: Race): CarState[] =>
  race.cars.filter((c) => !c.pit && !c.out).sort((a, b) => a.distance - b.distance);

describe('każdy wrak znika z toru', () => {
  it.each(TRACKS)('%s: także ten z ostatnich sekund wyścigu, a wyniki na służby nie czekają', (track) => {
    const race = start(track, 2);
    reach(race, 1.97);
    const out = wreck(race, fromBack(race)[0]!.driverId, 'edge');
    while (race.phase !== 'finished') race.advance();
    const results = race.time;
    expect(out.out!.cleared).toBe(false);
    follow(race);
    expect(race.over).toBe(true);
    expect(out.out!.cleared).toBe(true);
    expect(race.time).toBeGreaterThan(results);
    expect(race.time - out.out!.at).toBeLessThan(NEUTRAL.vscWork + 4);
  });

  it('auto rozbite już po mecie zwycięzcy też zostaje zabrane', () => {
    const race = start('monaco', 2);
    while (!race.cars.some((c) => c.finishTime !== null)) race.advance();
    const last = fromBack(race).find((c) => c.finishTime === null)!;
    wreck(race, last.driverId, 'line');
    const { wraki } = follow(race);
    expect(wraki.map((w) => [w.auto, w.zabrany !== null])).toEqual([[last.driverId, true]]);
  });

  it('auto uderzone podczas wracania na tor zostaje na miejscu i czeka na służby, a nie jedzie dalej', () => {
    const race = start('monza', 4);
    while (race.time < 40) race.advance();
    const i = race.cars.length - 1;
    const car = race.cars[i]!;
    // te same wejścia, którymi wyścig rozbija auto po obrocie i po uderzeniu
    const inside = race as unknown as {
      lose(i: number, kind: string, cause: string, side: number, hit: number, time: number): void;
      wreck(car: CarState, hit: number, time: number, torn: boolean): void;
    };
    inside.lose(i, 'spin', 'contact', 1, 9, race.time);
    while (car.trouble?.turning === null) race.advance();
    expect(car.trouble).not.toBeNull();
    inside.wreck(car, 15, race.time, false);
    const at = car.distance;
    const { wraki } = follow(race);
    expect(wraki).toHaveLength(1);
    expect(wraki[0]!.zabrany! - wraki[0]!.uderzenie).toBeLessThan(180);
    expect(car.distance - at).toBeLessThan(150);
  });
});

describe('ile trwa praca służb', () => {
  it('pod żółtą flagą i VSC termin liczy się od decyzji', () => {
    const vsc = start('monza', 3);
    reach(vsc, 1.3);
    wreck(vsc, fromBack(vsc)[0]!.driverId, 'edge');
    const [a] = follow(vsc).wraki;
    expect(a!.decyzja).toBe('vsc');
    expect(a!.zabrany! - a!.praca!).toBeCloseTo(NEUTRAL.vscWork, 1);

    const yellow = start('monza', 3);
    reach(yellow, 2.97);
    wreck(yellow, fromBack(yellow)[0]!.driverId, 'edge');
    const [b] = follow(yellow).wraki;
    expect(b!.decyzja).toBe('yellow');
    expect(b!.zabrany! - b!.praca!).toBeCloseTo(NEUTRAL.yellowWork, 1);
  });

  it('za Safety Carem służby wychodzą dopiero za zebraną stawką, a potem pracują tyle, ile mają', () => {
    const race = start('monaco', 6);
    reach(race, 1.3);
    wreck(race, fromBack(race)[0]!.driverId, 'line');
    const [w] = follow(race).wraki;
    expect(w!.decyzja).toBe('sc');
    expect(w!.praca! - w!.decyzjaO!).toBeGreaterThan(5);
    expect(w!.zabrany! - w!.praca!).toBeCloseTo(NEUTRAL.scWork, 1);
  });

  it('VSC zmienione w Safety Car nie gubi terminu pierwszego auta, a każde jest zabrane osobno', () => {
    const race = start('spielberg', 7);
    reach(race, 1.3);
    const [first, second] = fromBack(race) as [CarState, CarState];
    wreck(race, first.driverId, 'edge');
    for (let i = 0; i < 60 * 8; i++) race.advance();
    expect(race.control!.state.phase).toBe('vsc');
    wreck(race, second.driverId, 'line');
    let phaseSeen = false;
    while (!first.out!.cleared) {
      race.advance();
      phaseSeen ||= race.control!.state.phase === 'sc';
    }
    expect(phaseSeen).toBe(true);
    // jedno auto mniej to jeszcze nie zielona flaga
    expect(second.out!.cleared).toBe(false);
    expect(race.control!.neutral).toBe(true);
    expect(race.officials.yellowAt(second.distance, race.time)).toBe(true);
    follow(race);
    expect(second.out!.cleared).toBe(true);
  });
});

describe('po zabraniu auta nic po nim nie zostaje', () => {
  it('ani na obrazie, ani we flagach, prognozie boksu i na drodze innych aut', () => {
    const race = start('monza', 5);
    reach(race, 1.3);
    const out = wreck(race, fromBack(race)[0]!.driverId, 'line');
    const motion = new Motion();
    const seen = (): string[] => {
      motion.remember(race);
      return stillThere(motion.poses(race, 1)).map((p) => p.id);
    };
    race.advance();
    expect(seen()).toContain(out.driverId);
    while (!out.out!.cleared) race.advance();
    const near: string[] = [];
    const contacts = race.events.length;
    expect(seen()).not.toContain(out.driverId);
    expect(race.control!.state.hazards).toEqual([]);
    while (race.phase === 'racing') {
      race.advance();
      const f = race.step % 60 === 0 ? pitForecast(race, PLAYER_ID) : null;
      if (f?.near) near.push(f.near.driverId);
      if (f) expect(f.worst).toBeLessThanOrEqual(race.cars.length - 1);
    }
    expect(near).not.toContain(out.driverId);
    expect(race.events.slice(contacts).filter((e) => e.kind === 'contact' && e.rivalId === out.driverId)).toEqual([]);
    // wynik zostaje: rozbite auto jest w tabeli na ostatnim miejscu
    expect(race.order().at(-1)!.driverId).toBe(out.driverId);
  });

  it('powtórka przewinięta przed zabranie znów pokazuje wrak, a po nim pusty tor', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 3, cars: 5, scenario: 'crash' }, 4));
    const { wraki } = follow(race);
    const w = wraki[0]!;
    const tape = new Tape(record(race), PLAYER_ID);
    while (!tape.prepare(1000));
    expect(tape.problem).toBeNull();
    const there = (time: number): boolean => {
      // zegar wyścigu rusza dopiero po zgaśnięciu świateł
      const step = race.step + Math.round((time - race.time) * 60);
      const shown = tape.load(step);
      while (shown.step < step) shown.advance();
      const car = shown.car(w.auto);
      return !!car.out && !car.out.cleared;
    };
    const [before, after] = [w.uderzenie + 5, w.zabrany! + 3];
    expect([after, before, after, before, w.uderzenie - 5].map(there)).toEqual([false, true, false, true, false]);
  });
});

describe('oś czasu wraku w zgłoszeniu F8', () => {
  it('ma wszystkie chwile po kolei, nie zmienia wyścigu i zaczyna się od nowa w następnym', () => {
    const race = start('monaco', 6);
    const plain = start('monaco', 6);
    const log = new WreckLog();
    for (const r of [race, plain]) {
      reach(r, 1.3);
      wreck(r, fromBack(r)[0]!.driverId, 'line');
    }
    while (!race.cars.some((c) => c.out?.cleared)) {
      race.advance();
      log.look(race);
      plain.advance();
    }
    const [w] = log.of(race);
    const times = [w!.uderzenie, w!.stoi, w!.wykrycie, w!.decyzjaO, w!.praca, w!.zabrany] as number[];
    expect(times.every((t) => t !== null)).toBe(true);
    expect([...times.slice(3)].sort((a, b) => a - b)).toEqual(times.slice(3));
    expect(stateHash(race)).toBe(stateHash(plain));
    const next = start('monaco', 2);
    log.look(next);
    expect(log.of(next)).toEqual([]);
    expect(log.of(race)).toEqual([]);
  });
});
