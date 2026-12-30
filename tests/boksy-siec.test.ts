import { afterEach, describe, expect, it } from 'vitest';
import { readClient } from '../src/net/protocol.ts';
import type { Compound } from '../src/sim/pit/state.ts';
import { wreck } from './helpers.ts';
import { Wire, world, type Player } from './net-helpers.ts';

let w: ReturnType<typeof world>;
afterEach(() => w?.stop());
const box = (p: Player, driverId: string, compound: Compound | null, lap = 1) =>
  p.session.order('', driverId, { type: 'pit', compound, lap });
const server = (id: string) => w.room.race!.car(id);
/** Krótkie kroki czasu, aż coś zajdzie na serwerze. */
const until = (ready: () => boolean): void => {
  for (let i = 0; i < 8000 && !ready(); i++) w.run(0.05);
  expect(ready()).toBe(true);
};

describe('boksy w grze sieciowej', () => {
  it('wezwanie gościa widać u wszystkich, a cudzego auta nie da się wezwać', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(40, 20));
    w.run(20);
    box(guest!, 'lem', 'S');
    box(host!, 'lem', 'H');
    w.run(1);
    expect(host!.session.refusal).toMatch(/nie jest Twoje/);
    expect(server('lem').box).toEqual({ compound: 'S', lap: 1 });
    expect(host!.session.race.car('lem').box).toEqual({ compound: 'S', lap: 1 });
    box(guest!, 'lem', null);
    w.run(1);
    expect(server('lem').box).toBeNull();
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('przerwa w połączeniu w środku zmiany kół nie zmienia postoju, a po powrocie obraz się zgadza', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(50, 20));
    w.run(20);
    box(guest!, 'lem', 'H');
    until(() => server('lem').pit?.phase === 'stop');
    const planned = server('lem').pit!.stop!;
    w.run(1);
    guest!.wire.broken = true;
    w.run(10);
    expect(guest!.client.status).toBe('lost');
    guest!.wire.broken = false;
    w.run(8);
    expect(guest!.client.status).toBe('online');
    until(() => server('lem').pits.length === 1);
    w.run(1);
    const [visit] = server('lem').pits;
    expect(visit!.service).toBeCloseTo((planned.ready - planned.service) / 60, 9);
    expect(server('lem').tyres).toMatchObject({ compound: 'H', set: 1 });
    expect(guest!.session.race.car('lem').pits).toEqual(server('lem').pits);
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('drugi postój gościa z jego własnego polecenia: dwa komplety, ten sam plan i stan u wszystkich', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(40, 20));
    w.run(20);
    box(guest!, 'lem', 'M', 1);
    until(() => server('lem').pits.length === 1);
    // po pierwszym postoju nic nie zjeżdża samo: drugi zjazd jest dopiero po poleceniu
    expect(server('lem').box).toBeNull();
    box(guest!, 'lem', 'S', 2);
    w.run(1);
    expect(server('lem').box).toEqual({ compound: 'S', lap: 2 });
    until(() => server('lem').pits.length === 2);
    w.run(1);
    expect(server('lem').pits.map((p) => p.compound)).toEqual(['M', 'S']);
    expect(server('lem').tyres).toMatchObject({ compound: 'S', set: 2 });
    expect(guest!.session.race.car('lem').pits).toEqual(server('lem').pits);
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('odświeżenie strony podczas postoju wraca do tej samej chwili pracy mechaników', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(30));
    w.run(20);
    box(guest!, 'lem', 'M');
    until(() => server('lem').pit?.phase === 'stop');
    w.run(0.6);
    guest!.refresh();
    w.run(0.8);
    expect(guest!.client.restores).toBe(1);
    const mine = guest!.session.race.car('lem').pit!;
    expect(mine.phase).toBe('stop');
    expect(mine.stop!.wheels).toEqual(server('lem').pit!.stop!.wheels);
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('opona pękła w alei, a gość wrócił w trakcie postoju: nowe opony kończą sprawę u wszystkich', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(30));
    w.run(20);
    box(guest!, 'lem', 'H');
    until(() => server('lem').pit?.phase === 'in');
    const car = w.room.race!.car('lem');
    car.tyres = { ...car.tyres, wear: 1e-9 };
    until(() => server('lem').burst !== null && server('lem').pit?.phase === 'stop');
    // serwer dostał zmianę spoza gry, więc oba komputery pobierają od niego stan od nowa
    guest!.refresh();
    host!.refresh();
    until(() => server('lem').pits.length === 1);
    w.run(15);
    const mine = guest!.session.race.car('lem');
    expect(mine.tyres).toMatchObject({ compound: 'H', set: 1 });
    expect(mine).toMatchObject({ burst: null, trouble: null, out: null });
    expect(server('lem')).toMatchObject({ burst: null, trouble: null, out: null });
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('gospodarz wybiera zjazdy rywali i błędy mechaników, a rewanż ma inne ziarno', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    w.run(1);
    host.client.setup({ stops: 'one', crew: 'real' });
    w.run(1);
    expect(w.room.state).toMatchObject({ stops: 'one', crew: 'real' });
    const seeds = [0, 1].map(() => {
      host.client.start();
      w.run(1);
      const { config } = host.session.race;
      expect(config.crew).toBe('real');
      host.client.backToLobby();
      w.run(1);
      return config.seed;
    });
    expect(seeds[0]).not.toBe(seeds[1]);
  });

  it('niepoprawne wezwania są odrzucane, zanim dotkną wyścigu', () => {
    const send = (order: object) =>
      readClient(JSON.stringify({ t: 'cmd', race: 1, n: 1, driverId: 'lem', type: 'pit', ...order }));
    expect(send({ compound: 'M', lap: 2 })).not.toBeNull();
    expect(send({ compound: null, lap: 2 })).not.toBeNull();
    for (const bad of [{ compound: 'X', lap: 2 }, { compound: 'M' }, { compound: 'M', lap: 1.5 }, { lap: 2 }])
      expect(send(bad)).toBeNull();
  });
});

describe('wypadek w grze sieciowej', () => {
  it('gracz, który odpadł, wraca po przerwie w połączeniu i ogląda dalej ten sam wyścig za Safety Carem', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(50, 20));
    w.run(20);
    wreck(w.room.race!, 'lem', 'line');
    until(() => w.room.race!.control!.neutral);
    w.run(2);
    // wrak wstawiony tylko na serwerze: obaj gracze pobrali jego stan i zgadzają się co do decyzji dyrekcji
    expect(w.same([host!, guest!])).toBe(true);
    expect(guest!.session.race.car('lem').out).toEqual(server('lem').out);
    const { phase } = w.room.race!.control!.state;
    expect([host!, guest!].map((p) => p.session.race.control!.state.phase)).toEqual([phase, phase]);
    guest!.wire.broken = true;
    w.run(12);
    expect(guest!.client.status).toBe('lost');
    guest!.wire.broken = false;
    w.run(8);
    expect(guest!.client.status).toBe('online');
    guest!.refresh();
    w.run(2);
    expect(guest!.session.race.car('lem').out).toEqual(server('lem').out);
    expect(guest!.session.race.control!.state).toEqual(host!.session.race.control!.state);
    // rozbitym autem nie da się już sterować, a reszta jedzie do mety
    box(guest!, 'lem', 'S');
    w.run(1);
    expect(server('lem').box).toBeNull();
    until(() => w.room.race!.phase === 'finished');
    w.run(1);
    expect(w.same([host!, guest!])).toBe(true);
    expect(guest!.session.race.order().at(-1)!.driverId).toBe('lem');
  });
});
