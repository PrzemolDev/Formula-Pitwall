/** Pomyłki kierowców: skąd bierze się szansa, co kosztuje błąd i że każdy komputer liczy to samo. */
import { afterEach, describe, expect, it } from 'vitest';
import { messageFor } from '../src/app/messages.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { CALM, errorChance, errorMetres, errorSize, ERROR_WHY, settle, spinShare } from '../src/sim/battle/error.ts';
import { PERSONAS } from '../src/sim/battle/traits.ts';
import { nextLuck } from '../src/sim/locks.ts';
import { ERROR } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import { stage, type Placed } from '../tools/scena.ts';
import { Wire, world } from './net-helpers.ts';

const ME = 'ja';
const { balanced } = PERSONAS;
const quiet = { ...CALM, fight: 0, spray: 0, wet: 0, worn: 0 };
const chance = (more: Partial<typeof quiet>): number => errorChance({ ...quiet, ...more }, balanced).chance;

describe('skąd bierze się pomyłka', () => {
  it('presja narasta przez wiele zakrętów i stopniowo schodzi, a sama bliskość niczego nie wymusza', () => {
    let nerves = CALM;
    for (let t = 0; t < 10; t += 0.1) nerves = settle(nerves, true, false, 0.1);
    expect(nerves.strain).toBeLessThan(0.2);
    for (let t = 0; t < ERROR.strainRise; t += 0.1) nerves = settle(nerves, true, false, 0.1);
    expect(nerves.strain).toBe(1);
    // nawet pełne napięcie to mniej niż jeden błąd na sto hamowań
    expect(chance({ strain: 1 })).toBeLessThan(0.01);
    for (let t = 0; t < 10; t += 0.1) nerves = settle(nerves, false, false, 0.1);
    expect(nerves.strain).toBeGreaterThan(0.5);
    expect(nerves.strain).toBeLessThan(1);
  });

  it('długi atak kosztuje, krótki prawie nic, a przełączenie tempa na chwilę niczego nie kasuje', () => {
    const after = (seconds: number, pushing: boolean, from = CALM) => {
      let nerves = from;
      for (let k = 0; k < seconds * 10; k++) nerves = settle(nerves, false, pushing, 0.1);
      return nerves;
    };
    const short = after(15, true);
    const long = after(ERROR.pushRise, true);
    expect(chance(short) - chance({})).toBeLessThan((chance(long) - chance({})) / 5);
    expect(after(3, false, long).push).toBeGreaterThan(0.9);
  });

  it('każde obciążenie dokłada się raz, a powodem jest to najcięższe', () => {
    for (const key of Object.keys(ERROR_WHY) as Array<keyof typeof ERROR_WHY>) {
      const one = errorChance({ ...quiet, [key]: 1 }, balanced);
      expect(one.chance).toBeGreaterThan(chance({}));
      expect(one.why).toBe(ERROR_WHY[key]);
    }
    const both = chance({ strain: 1, wet: 1 });
    expect(both).toBeCloseTo(chance({ strain: 1 }) + chance({ wet: 1 }) - chance({}), 12);
  });

  it('opanowany kierowca myli się rzadziej, ale nikt nie jest nieomylny', () => {
    const trial = { ...quiet, strain: 1, push: 1 };
    const [calm, wild] = [PERSONAS.defender, PERSONAS.aggressive].map((p) => errorChance(trial, p).chance);
    expect(calm).toBeLessThan(wild!);
    expect(calm).toBeGreaterThan(0);
  });

  it('w tempie „Oszczędzaj” kierowca hamuje z zapasem i myli się dwa razy rzadziej niż w zwykłym', () => {
    const [save, normal, attack] = (['save', 'normal', 'attack'] as const).map(
      (tempo) => errorChance({ ...quiet, wet: 1 }, balanced, tempo).chance,
    );
    expect(save! * 2).toBeCloseTo(normal!, 12);
    expect(attack).toBeGreaterThan(normal!);
  });

  it('większość pomyłek jest mała, a na suchym torze ze spokojną głową obrotów prawie nie ma', () => {
    const sizes = Array.from({ length: 1000 }, (_, k) => errorSize((k + 0.5) / 1000, 1)!);
    expect(sizes.filter((x) => x < ERROR.wide).length).toBeGreaterThan(500);
    expect(sizes.filter((x) => x > ERROR.snap).length).toBeLessThan(150);
    expect(errorSize(0.5, 0.4)).toBeNull();
    expect(errorMetres(0)).toBe(0);
    expect(errorMetres(ERROR.wide)).toBe(ERROR.least);
    expect(spinShare({ ...CALM, wet: 0, worn: 0 }, balanced)).toBeLessThan(0.0005);
    expect(spinShare({ strain: 1, push: 1, wet: 1, worn: 1 }, balanced)).toBeLessThan(0.02);
  });
});

/** Hamowanie do pierwszej szykany Monzy z pomyłką o podanej sile (0..1), a bez niej z hamowaniem udanym. */
function braking(size: number | null, rivals: readonly Placed[] = []): Race {
  const { race } = stage({
    ...{ track: 'monza', zone: 0, before: 3, config: { weather: 'dry' } },
    cars: [{ id: ME, back: 0, lateral: 0 }, ...rivals],
  });
  race.advance();
  const error = size === null ? null : { size, metres: errorMetres(size), why: ERROR_WHY.strain };
  const saved = race.save();
  const drivers = saved.drivers.map((d, i) =>
    saved.cars[i]!.driverId === ME && d ? { ...d, braked: true, error, late: error?.metres ?? 0 } : d,
  );
  return Race.load(race.config, { ...saved, drivers });
}
/** Początek ciągu, z którego wypada najgorszy możliwy los: największa pomyłka. */
const LUCKY = (() => {
  for (let luck = 1; ; luck++) if (nextLuck(luck) < 4294967296 * 1e-6) return luck;
})();
const run = (race: Race, seconds: number): Race => {
  for (let k = 0; k < seconds * 60; k++) race.advance();
  return race;
};
const mine = (race: Race, kind: string): RaceEvent | undefined =>
  race.events.find((e) => e.kind === kind && e.driverId === ME);

describe('co kosztuje pomyłka', () => {
  /** O ile sekund później auto dojeżdża tam, gdzie po 20 s jest auto bez pomyłki. */
  const lost = (race: Race): number => {
    const clean = run(braking(null), 20).car(ME);
    return (clean.distance - run(race, 20).car(ME).distance) / clean.speed;
  };

  it('mała: zablokowane koło i ułamek sekundy, bez wyjazdu z toru', () => {
    const race = braking(0.15);
    const seconds = lost(race);
    expect(mine(race, 'lockup')!.reason).toBe(ERROR_WHY.strain);
    expect(mine(race, 'wide') ?? mine(race, 'spin')).toBeUndefined();
    expect(seconds).toBeGreaterThan(0);
    expect(seconds).toBeLessThan(0.5);
  });

  it('większa: auto wyjeżdża szeroko, wraca i traci więcej', () => {
    const race = braking(0.5);
    const seconds = lost(race);
    expect(mine(race, 'wide')!.reason).toBe(`za późne hamowanie: ${ERROR_WHY.strain}`);
    expect(seconds).toBeGreaterThan(0.6);
    expect(seconds).toBeLessThan(3);
    expect(race.car(ME)).toMatchObject({ trouble: null, out: null });
  });

  it('największa: obrót, po którym kierowca wraca, gdy tor jest wolny', () => {
    const race = braking(0.95);
    expect(lost(race)).toBeGreaterThan(2);
    expect(mine(race, 'spin')!.reason).toBe(`uślizg tyłu: ${ERROR_WHY.strain}`);
    run(race, 15);
    expect(race.car(ME)).toMatchObject({ trouble: null, out: null });
  });

  it('zapis w trakcie pomyłki i dalsza jazda dają ten sam wyścig', () => {
    const race = run(braking(0.5, [{ id: 'r', back: 0.5 }]), 3.5);
    const copy = Race.load(race.config, unpack(pack(race.save())));
    run(race, 15);
    run(copy, 15);
    expect(stateHash(copy)).toBe(stateHash(race));
  });
});

it('gracz dostaje krótki powód swojej pomyłki, a cudze blokady nie zasłaniają wiadomości', () => {
  const event = (kind: string, reason: string, driverId = ME) =>
    ({
      ...{ step: 1, time: 1, kind, driverId, rivalId: null, corner: 'X', lap: 1 },
      ...{ inside: false, lead: 60, reason, rule: null },
    }) as RaceEvent;
  const text = (e: RaceEvent): string | undefined => messageFor(e, ME, (id) => id, 1)?.text;
  expect(text(event('lockup', 'zużyte opony'))).toBe('Zablokowane koło: zużyte opony');
  expect(text(event('lockup', ''))).toBeUndefined();
  expect(text(event('lockup', 'zużyte opony', 'r'))).toBeUndefined();
  expect(text(event('wide', 'za późne hamowanie: mokry tor'))).toBe('Za późne hamowanie: mokry tor');
  expect(text(event('spin', 'uślizg tyłu: mokry tor'))).toMatch(/^Obrót: mokry tor\./);
});

describe('pomyłka w grze przez sieć', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());

  it('gość, który wraca do gry w trakcie obrotu, widzi to samo co gospodarz i serwer', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(40, 20));
    const race = (): Race => w.room.race!;
    const until = (ready: () => boolean): void => {
      for (let i = 0; i < 4000 && !ready(); i++) w.run(0.05);
      expect(ready()).toBe(true);
    };
    until(() => race().car('lem').lap === 2);
    // ustawiony los: najmocniejszy możliwy błąd na najbliższym dużym hamowaniu
    const { driver } = (
      race() as unknown as { runtime: Array<{ entry: { driverId: string }; driver: { luck: number } }> }
    ).runtime.find((r) => r.entry.driverId === 'lem')!;
    until(() => {
      driver.luck = LUCKY;
      return race().events.some((e) => e.driverId === 'lem' && e.reason.includes(': ') && e.kind === 'spin');
    });
    guest!.refresh();
    host!.refresh();
    w.run(12);
    expect(race().car('lem').out).toBeNull();
    expect(guest!.client.restores).toBe(1);
    expect(w.same([host!, guest!])).toBe(true);
  });
});
