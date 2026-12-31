/** Stawka w pokoju: liczba bolidów niezależna od liczby ludzi, zmiana między wyścigami i powrót do właściwego auta. */
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_PLAYERS, readClient } from '../src/net/protocol.ts';
import { DEFAULT_SETUP, roster } from '../src/sim/setup.ts';
import { Wire, world } from './net-helpers.ts';

let w: ReturnType<typeof world>;
afterEach(() => w?.stop());
type Guest = ReturnType<ReturnType<typeof world>['join']>;
const everyoneReady = (guests: readonly Guest[]): void => {
  guests.forEach((p) => p.client.setReady(true));
  w.run(1);
};

describe('stawka w pokoju', () => {
  it('nowy pokój ma dziesięć bolidów, a ludzi mieści tylu co dotąd', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guests = Array.from({ length: MAX_PLAYERS }, () => w.join());
    w.run(1);
    expect(w.room.state.cars).toBe(10);
    expect(w.room.state.players).toHaveLength(MAX_PLAYERS);
    expect(guests.at(-1)!.client.problem).toMatch(/pełny/);
    everyoneReady(guests.slice(0, -1));
    host.client.start();
    w.run(1);
    const { grid } = w.room.race!.config;
    expect(grid).toHaveLength(10);
    expect(grid.filter((g) => g.rival)).toHaveLength(10 - MAX_PLAYERS);
  });

  it('dwoje ludzi jedzie z ośmioma botami, a wszyscy widzą ten sam wyścig', () => {
    w = world();
    const all = w.race(new Wire(1), new Wire(60, 40));
    w.run(60);
    expect(w.room.race!.cars).toHaveLength(10);
    expect(w.same(all)).toBe(true);
    expect(w.room.agreement.differences).toBe(0);
  });

  it('wolny bolid gospodarza dostaje plan, gdy gospodarz przesiądzie się na inny', () => {
    w = world();
    const host = w.join(new Wire(), true);
    w.run(1);
    host.client.setup({ laps: 10 });
    host.client.takeSeat('nov');
    w.run(1);
    host.client.start();
    w.run(1);
    const rivals = w.room.race!.config.grid.filter((g) => g.rival).map((g) => g.driverId);
    expect(rivals).toContain('prz');
    expect(rivals).not.toContain('nov');
  });

  it('mniejsza stawka nie zabiera miejsca bez zgody gospodarza, a przesadzony gracz dostaje wolny bolid', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.client.takeSeat('nov');
    w.run(1);
    host.client.setup({ cars: 5 });
    w.run(1);
    expect(w.room.state.cars).toBe(10);
    expect(host.client.problem).toMatch(/nie ma bolidu/);
    expect(guest.client.driverId).toBe('nov');
    host.client.setup({ cars: 5 }, true);
    w.run(1);
    expect(w.room.state.cars).toBe(5);
    expect(guest.client.driverId).toBe('lem');
    expect(guest.client.problem).toMatch(/mniej bolidów/);
    expect(w.room.state.players.map((p) => p.driverId).toSorted()).toEqual(['lem', 'prz']);
    // w małej stawce nie da się usiąść w bolidzie, który nie jedzie
    guest.client.takeSeat('nov');
    w.run(1);
    expect(guest.client.driverId).toBe('lem');
  });

  it('rewanż 5, 10 i znów 5: każdy wraca do swojego auta, także po odświeżeniu strony', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join(new Wire(30, 10));
    w.run(1);
    guest.client.takeSeat('var');
    w.run(1);
    for (const cars of [5, 10, 5] as const) {
      host.client.setup({ cars });
      w.run(1);
      // zmiana stawki cofa gotowość, tak jak każda zmiana zasad
      expect(w.room.state.waiting).toMatch(/gotowość/);
      everyoneReady([guest]);
      host.client.start();
      w.run(25);
      expect(w.room.race!.config.grid.map((g) => g.driverId)).toEqual(roster(cars).map((d) => d.id));
      guest.refresh();
      w.run(2);
      expect(guest.client.driverId).toBe('var');
      expect(guest.session.race.cars).toHaveLength(cars);
      guest.session.setTempo('', 'var', 'attack');
      w.run(1);
      expect(w.room.race!.car('var').tempo).toBe('attack');
      expect(w.same([host, guest])).toBe(true);
      host.client.backToLobby();
      w.run(1);
      expect(w.room.state).toMatchObject({ phase: 'lobby', cars });
      expect(w.room.state.players.map((p) => p.driverId)).toEqual(['prz', 'var']);
    }
  });

  it('serwer przyjmuje tylko stawkę z listy', () => {
    const setup = (cars: unknown) => readClient(JSON.stringify({ t: 'setup', ...DEFAULT_SETUP, cars }));
    expect(setup(5)).not.toBeNull();
    expect(setup(10)).not.toBeNull();
    for (const wrong of [0, 4, 7, 22, '10', null, undefined]) expect(setup(wrong)).toBeNull();
  });
});
