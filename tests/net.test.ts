import { afterEach, describe, expect, it } from 'vitest';
import { PlayClock } from '../src/net/clock.ts';
import { CHECK_EVERY, cleanName, readClient } from '../src/net/protocol.ts';
import { verify, type Recording } from '../src/sim/replay.ts';
import { RaceSession } from '../src/sim/session.ts';
import { raceConfig } from '../src/sim/setup.ts';
import type { Tempo } from '../src/sim/params.ts';
import type { Race } from '../src/sim/race.ts';
import { random } from './helpers.ts';
import { HOLD } from '../server/room.ts';
import { HOST_KEY, Wire, world } from './net-helpers.ts';

let w: ReturnType<typeof world>;
afterEach(() => w?.stop());
const table = (race: { order(): Array<{ driverId: string; finishTime: number | null; lapTimes: number[] }> }) =>
  race.order().map((c) => [c.driverId, c.finishTime, c.lapTimes]);

describe('zajęte miejsce prowadzi tylko człowiek', () => {
  it('plan rywala nie zmienia tempa ani nie włącza obrony w bolidzie drugiego gracza', () => {
    const s = new RaceSession(
      raceConfig(3),
      new Map([
        ['host', 'prz'],
        ['player2', 'lem'],
      ]),
    );
    const lem = s.race.car('lem');
    const wanted: Array<[number, Tempo]> = [
      [900, 'attack'],
      [1400, 'save'],
      [2600, 'attack'],
      [6400, 'normal'],
    ];
    let now: Tempo = 'normal';
    // przejazd przez 3000 i 8200 m: tam plan #24 zmieniał tempo
    while (lem.distance < 9000) {
      const order = wanted.find(([step]) => step === s.race.step);
      if (order) {
        now = order[1];
        expect(s.setTempo('player2', 'lem', now).ok).toBe(true);
      }
      s.race.advance();
      expect(lem.tempo).toBe(now);
    }
    expect(s.race.events.some((e) => e.driverId === 'lem' && e.kind === 'defend')).toBe(false);
    // wolne auta nadal jadą według planu
    expect(s.race.config.grid.filter((g) => g.rival).map((g) => g.driverId)).toEqual(['fer', 'var', 'sor']);
  });
});

describe('pokój', () => {
  it('gospodarz dostaje #17, goście kolejne auta, szósta osoba nie wchodzi', () => {
    w = world();
    const early = w.join();
    w.run(1);
    const host = w.join(new Wire(), true);
    w.run(1);
    const others = [w.join(), w.join(), w.join()];
    w.run(1);
    expect(host.client.driverId).toBe('prz');
    expect(early.client.driverId).toBe('lem');
    expect(others.map((p) => p.client.driverId)).toEqual(['fer', 'var', 'sor']);
    const sixth = w.join();
    w.run(1);
    expect(sixth.client.status).toBe('lost');
    expect(sixth.client.problem).toMatch(/pełny/);
    // miejsce się zwalnia: szósta osoba wchodzi sama, bez odświeżania strony
    host.client.freeSeat('fer');
    w.run(3);
    expect(sixth.client.status).toBe('online');
    expect(sixth.client.driverId).toBe('fer');
  });

  it('zgubiona pierwsza odpowiedź serwera nie zajmuje drugiego miejsca', () => {
    // próba z audytu: 100 ms w jedną stronę, łącze milknie po 250 ms na 7 s
    w = world();
    w.join(new Wire(), true);
    w.run(1);
    const guests = [new Wire(100), new Wire(100), new Wire(100)].map((wire) => {
      const p = w.join(wire);
      w.run(0.25);
      wire.broken = true;
      return p;
    });
    expect(w.room.state.players).toHaveLength(4);
    expect(guests.every((p) => p.client.driverId === null)).toBe(true);
    w.run(7);
    guests.forEach((p) => (p.wire.broken = false));
    w.run(15);
    expect(w.room.state.players).toHaveLength(4);
    expect(guests.map((p) => [p.client.status, p.client.driverId])).toEqual([
      ['online', 'lem'],
      ['online', 'fer'],
      ['online', 'var'],
    ]);
  });

  it('odświeżenie strony przed pierwszą odpowiedzią też wraca na to samo miejsce', () => {
    w = world();
    w.join(new Wire(), true);
    const guest = w.join(new Wire(100));
    w.run(0.25);
    guest.refresh();
    w.run(2);
    expect(guest.client.driverId).toBe('lem');
    expect(w.room.state.players).toHaveLength(2);
  });

  it('stary link i nieznana wersja gry są odrzucane ze zrozumiałym powodem', () => {
    w = world();
    const wrong = w.join(new Wire(), false, 'inny');
    w.run(1);
    expect(wrong.client.problem).toMatch(/nieaktualny/);
  });

  it('wyścig zaczyna tylko gospodarz i dopiero, gdy wszyscy są gotowi', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.client.start();
    guest.client.setup({ laps: 10, layout: 'spread' });
    w.run(1);
    expect(guest.client.problem).toMatch(/tylko gospodarz/);
    expect(w.room.state).toMatchObject({ phase: 'lobby', laps: 3 });
    host.client.start();
    w.run(0.1);
    expect(host.client.problem).toMatch(/gotowość: Lemar/);
    guest.client.setReady(true);
    host.client.setup({ laps: 10, layout: 'spread' });
    w.run(1);
    // zmiana zasad kasuje gotowość
    expect(w.room.state.waiting).toMatch(/Lemar/);
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(1);
    expect(w.room.race!.config).toMatchObject({ laps: 10 });
    expect(host.session.race.config).toEqual(guest.session.race.config);
  });

  it('auto można zmienić na wolne, ale nie na zajęte', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.client.takeSeat('var');
    w.run(1);
    expect(guest.client.driverId).toBe('var');
    guest.client.takeSeat('prz');
    w.run(0.1);
    expect(guest.client.driverId).toBe('var');
    host.client.freeSeat('var');
    w.run(1);
    expect(guest.client.status).toBe('refused');
    expect(w.room.state.players).toHaveLength(1);
  });

  it('miejsce osoby bez połączenia zwalnia się w pokoju po minucie, a miejsce gospodarza nigdy', () => {
    w = world();
    const all = [w.join(new Wire(), true), w.join()];
    w.run(1);
    all.forEach((p) => p.client.stop());
    w.run(30);
    expect(w.room.state.players).toHaveLength(2);
    w.run(40);
    expect(w.room.state.players.map((p) => p.driverId)).toEqual(['prz']);
  });
});

describe('wspólny wyścig', () => {
  // czas w jedną stronę: 25, 50 i 100 ms daje 50, 100 i 200 ms w obie
  const links = [
    [2, 25, 10],
    [2, 50, 30],
    [4, 100, 60],
  ] as const;
  const recorded = new Map<number, Recording>();
  it.each(links)(
    '%i graczy, %i ms w jedną stronę i nierówne łącze: ten sam stan, wyniki i wyprzedzenia',
    (count, delay, jitter) => {
      const saved: Recording[] = [];
      w = world({ save: (_, r) => saved.push(r) });
      const wires = Array.from({ length: count }, (_, i) => new Wire(i ? delay : 1, i ? jitter : 1, i + 1));
      const all = w.race(...wires);
      const keys: Tempo[] = ['attack', 'save', 'normal'];
      for (let i = 0; i < 26; i++) {
        // tempo i obrona naciśnięte przez wszystkich w tej samej chwili
        all.forEach((p, k) => {
          const id = p.client.driverId!;
          if ((i + k) % 2) p.session.setTempo('', id, keys[(i + k) % 3]!);
          p.session.defend('', id);
          // drugi gracz otwiera DRS sam i nie chce oddawać pozycji
          if (k === 1) {
            if (i === 0) p.session.order('', id, { type: 'drs', drs: 'manual' });
            p.session.order('', id, { type: 'drs', drs: 'press' });
            p.session.order('', id, { type: 'keep', on: i % 2 === 0 });
          }
        });
        w.run(10);
        if (i % 5 === 0 && !w.room.race!.over) expect(w.same(all)).toBe(true);
      }
      // ostatnie z dziesięciu aut dojeżdża w różnym czasie, więc czeka się na metę, a nie na zegar
      const server = w.room.race!;
      for (let i = 0; i < 9 && !server.over; i++) w.run(10);
      w.run(5);
      expect(server.over).toBe(true);
      expect(server.events.some((e) => e.kind === 'drs')).toBe(true);
      for (const p of all) {
        expect(table(p.session.race)).toEqual(table(server));
        expect(p.session.race.events).toEqual(server.events);
        expect(p.client.restores).toBe(0);
      }
      expect(w.room.agreement.differences).toBe(0);
      expect(w.room.agreement.checks).toBeGreaterThan(40 * count);
      expect(saved).toHaveLength(1);
      recorded.set(delay, saved[0]!);
    },
  );
  // osobno, bo odtworzenie to jeszcze jeden cały wyścig, a limit czasu liczy się na jeden test
  it.each(links)('%i graczy, %i ms: zapis gospodarza z poprzedniej próby odtwarza ten sam wyścig', (_, delay) => {
    expect(verify(JSON.parse(JSON.stringify(recorded.get(delay)))).matches).toBe(true);
  });

  it('polecenie działa u wszystkich w kroku, w którym dotarło do serwera, a powtórzone nie działa drugi raz', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(100)) as [ReturnType<typeof w.join>, ReturnType<typeof w.join>];
    w.run(10);
    guest.session.setTempo('', 'lem', 'attack');
    expect(guest.session.pending).toBe('attack');
    const message = guest.wire.sent.findLast((t) => t.includes('"cmd"'))!;
    w.run(1);
    expect(guest.session.pending).toBe(null);
    const [first] = w.room.race!.log;
    expect(first).toMatchObject({ driverId: 'lem', tempo: 'attack' });
    expect(host.session.race.log).toEqual([first]);
    guest.session.setTempo('', 'lem', 'save');
    w.run(1);
    guest.raw(message);
    guest.raw(message);
    w.run(1);
    expect(w.room.race!.log).toHaveLength(2);
    expect(w.room.race!.car('lem').tempo).toBe('save');
    // wiadomości przychodzące w odwrotnej kolejności niż numery też nie cofają tempa
    expect(w.same([host, guest])).toBe(true);
  });

  it('polecenie, które dotarło przed punktem kontroli, a zadziała po nim, nie jest fałszywą różnicą stanu', () => {
    w = world();
    const [host, guest] = w.race(new Wire(5, 250, 3), new Wire(5)) as ReturnType<typeof w.join>[];
    // polecenia tuż po każdym punkcie kontroli: gospodarz jest wtedy kilkanaście kroków za serwerem
    for (let k = 1; k <= 12; k++) {
      while (w.room.race!.step < k * CHECK_EVERY + 2) w.run(0.008);
      guest!.session.setTempo('', 'lem', k % 2 ? 'attack' : 'save');
    }
    w.run(3);
    expect(w.room.agreement.checks).toBeGreaterThan(20);
    expect(w.room.agreement.differences).toBe(0);
    expect(host!.client.restores + guest!.client.restores).toBe(0);
  });

  it('światła czekają, aż wszyscy obejrzą prezentację, i zapalają się u wszystkich naraz', () => {
    w = world();
    const host = w.join(new Wire(20), true);
    const guest = w.join(new Wire(80, 20));
    host.watching = guest.watching = true;
    w.run(1);
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(5);
    expect(host.session.held && guest.session.held).toBe(true);
    host.watching = false;
    w.run(3);
    // gospodarz już skończył, ale gość jeszcze patrzy
    expect([w.room.race!.step, host.session.race.step, guest.session.race.step]).toEqual([0, 0, 0]);
    guest.watching = false;
    w.run(1);
    expect(host.session.held || guest.session.held).toBe(false);
    expect(host.session.race.step).toBeGreaterThan(30);
    expect(Math.abs(host.session.race.step - guest.session.race.step)).toBeLessThan(20);
    expect(w.same([host, guest])).toBe(true);
    // rewanż nie ma prezentacji, więc na nikogo nie czeka
    host.watching = guest.watching = true;
    host.client.start();
    w.run(1);
    expect(host.session.held).toBe(false);
    expect(w.room.race!.step).toBeGreaterThan(30);
  });

  it('kto nie zgłasza gotowości, wstrzymuje start najwyżej na chwilę, a rozłączony wcale', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.watching = true;
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(HOLD / 1000 - 1);
    expect(w.room.race!.step).toBe(0);
    w.run(2);
    expect(w.room.race!.step).toBeGreaterThan(30);
    host.client.backToLobby();
    w.run(1);
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(1);
    expect(w.room.race!.step).toBe(0);
    guest.client.stop();
    w.run(1);
    expect(w.room.race!.step).toBeGreaterThan(30);
  });

  it('odświeżenie strony w trakcie prezentacji nie blokuje startu', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    host.watching = guest.watching = true;
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(2);
    host.watching = false;
    guest.refresh();
    w.run(1);
    expect(guest.session.held).toBe(true);
    guest.watching = false;
    w.run(1);
    expect(w.room.race!.step).toBeGreaterThan(30);
    expect(w.same([host, guest])).toBe(true);
  });

  it('dwa szybkie kliknięcia rewanżu zaczynają jeden wyścig', () => {
    w = world();
    const [host] = w.race(new Wire(60), new Wire(60)) as ReturnType<typeof w.join>[];
    w.run(5);
    host!.client.start();
    expect(host!.client.starting).toBe(true);
    host!.client.start();
    // to samo z pominięciem blokady przycisku: powtórzona albo spóźniona wiadomość
    const message = host!.wire.sent.findLast((t) => t.includes('"start"'))!;
    host!.raw(message);
    w.run(1);
    host!.raw(message);
    w.run(1);
    expect(w.room.state.races).toBe(2);
    expect(host!.session.info.race).toBe(2);
    expect(host!.client.starting).toBe(false);
    // następny rewanż działa normalnie
    host!.client.start();
    w.run(1);
    expect(w.room.state.races).toBe(3);
  });

  it('powtórzone polecenie po odmowie znów dostaje odmowę, a brak odpowiedzi kończy czekanie', () => {
    w = world();
    const [, guest] = w.race(new Wire(1), new Wire(20)) as ReturnType<typeof w.join>[];
    w.run(12);
    // serwer odmawia poleceń dla cudzego auta
    guest!.session.defend('', 'prz');
    w.run(0.5);
    const reason = guest!.session.refusal;
    expect(reason).toBeTruthy();
    guest!.session.refusal = null;
    guest!.session.setTempo('', 'lem', 'attack');
    const n = JSON.parse(guest!.wire.sent.findLast((t) => t.includes('"defend"'))!).n as number;
    const answers: unknown[] = [];
    const answer = guest!.session.answer.bind(guest!.session);
    guest!.session.answer = (k, why) => (answers.push([k, why]), answer(k, why));
    guest!.raw(guest!.wire.sent.findLast((t) => t.includes('"defend"'))!);
    w.run(0.5);
    expect(answers).toContainEqual([n, reason]);
    // serwer odrzuca nadmiar wiadomości bez odpowiedzi: gracz nie może czekać bez końca
    guest!.wire.broken = true;
    guest!.session.setTempo('', 'lem', 'save');
    expect(guest!.session.pending).toBe('save');
    w.run(4.5);
    expect(guest!.session.pending).toBe(null);
    expect(guest!.session.refusal).toMatch(/nie dotarło/);
  });

  it('nie da się sterować cudzym ani wolnym autem', () => {
    w = world();
    const [, guest] = w.race(new Wire(1), new Wire(20));
    w.run(8);
    guest!.session.setTempo('', 'prz', 'save');
    w.run(1);
    expect(guest!.session.refusal).toMatch(/nie jest Twoje/);
    guest!.session.defend('', 'fer');
    w.run(1);
    expect(guest!.session.refusal).toMatch(/nie jest Twoje/);
    expect(w.room.race!.log).toHaveLength(0);
  });

  it('odświeżenie strony w trakcie wyścigu wraca do tego samego auta i bieżącej chwili', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(50, 20));
    w.run(100);
    guest!.session.setTempo('', 'lem', 'attack');
    w.run(5);
    guest!.refresh();
    w.run(1.5);
    expect(guest!.client.driverId).toBe('lem');
    expect(guest!.client.restores).toBe(1);
    expect(guest!.session.race.car('lem').tempo).toBe('attack');
    // powrót to jeden stan, a nie przeliczanie całego wyścigu
    expect(guest!.session.loop.behind).toBeLessThan(0.6);
    guest!.session.setTempo('', 'lem', 'save');
    w.run(2);
    expect(w.room.race!.car('lem').tempo).toBe('save');
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('przerwa 10 s: auto jedzie dalej w ostatnim tempie, a gracz sam wraca na swoje miejsce', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(50, 20));
    w.run(20);
    guest!.session.setTempo('', 'lem', 'attack');
    w.run(2);
    guest!.wire.broken = true;
    const from = w.room.race!.car('lem').distance;
    w.run(8);
    expect(w.room.state.players.find((p) => p.driverId === 'lem')!.online).toBe(false);
    expect(host!.client.room!.players.find((p) => p.driverId === 'lem')!.online).toBe(false);
    expect(guest!.client.status).toBe('lost');
    expect(guest!.session.defend('', 'lem').ok).toBe(false);
    expect(guest!.session.refusal).toMatch(/Brak połączenia/);
    w.run(2);
    guest!.wire.broken = false;
    w.run(7);
    expect(guest!.client.status).toBe('online');
    const lem = w.room.race!.car('lem');
    expect(lem.tempo).toBe('attack');
    expect(lem.distance - from).toBeGreaterThan(600);
    expect(w.same([host!, guest!])).toBe(true);
    // polecenie sprzed przerwy, które nie wyszło, nie działa po powrocie
    expect(w.room.race!.log).toHaveLength(1);
  });

  // cztery osoby co kilkanaście sekund zmieniają tempo i się bronią
  const quarrel = (number: number, until: () => boolean, seconds: number): ReturnType<(typeof w)['race']> => {
    const tempos: readonly Tempo[] = ['attack', 'attack', 'normal', 'save'];
    w?.stop();
    w = world();
    const all = w.race(new Wire(1), new Wire(30), new Wire(30), new Wire(30));
    const rnd = random(number);
    for (let i = 0; i < seconds * 2 && !until(); i++) {
      if (i % 24 === 0)
        for (const p of all) {
          p.session.setTempo('', p.client.driverId!, tempos[Math.floor(rnd() * 4)]!);
          if (rnd() < 0.3) p.session.defend('', p.client.driverId!);
        }
      w.run(0.5);
    }
    return all;
  };
  const refreshed = (all: ReturnType<(typeof w)['race']>): Race => {
    all[1]!.refresh();
    w.run(6);
    expect(all[1]!.client.restores).toBe(1);
    expect(w.same(all)).toBe(true);
    w.run(20);
    expect(w.same(all)).toBe(true);
    // przeglądarka jest o ułamek sekundy za serwerem, więc porównuje się sprawy już zamknięte
    const closed = (race: Race): string[] =>
      race.officials.state.incidents.filter((x) => x.ruling).map((x) => JSON.stringify(x));
    const mine = closed(all[1]!.session.race);
    expect(mine).toEqual(closed(w.room.race!).slice(0, mine.length));
    return all[1]!.session.race;
  };

  it('odświeżenie strony w chwili, gdy auto wypadło z toru: po powrocie ten sam stan i te same decyzje sędziów', () => {
    const all = quarrel(14, () => false, 40);
    // Zderzenie jest częścią sceny: na serwerze drugie auto dostaje dużo większą prędkość tuż za pierwszym.
    // Pozostałe przeglądarki muszą to same zauważyć i pobrać stan z serwera.
    const race = w.room.race!;
    const [front, back] = race.order();
    Object.assign(back!, {
      distance: front!.distance - 5.6,
      lateral: front!.lateral,
      lateralSpeed: 0,
      speed: front!.speed + 25,
    });
    const off = (): boolean => race.cars.some((c) => c.trouble) && race.officials.state.incidents.length > 0;
    for (let i = 0; i < 20 && !off(); i++) w.run(0.1);
    expect(off()).toBe(true);
    const mine = refreshed(all);
    expect(mine.officials.state.incidents.filter((x) => x.ruling).length).toBeGreaterThan(0);
  });

  // każdy numer jest osobnym testem, bo limit czasu liczy się na jeden test
  it.each([14, 15, 16])(
    'odświeżenie strony w sprzeczce bez ustawionego zderzenia (dawny numer %i): ten sam stan po powrocie',
    (number) => {
      const off = (): boolean =>
        w.room.race!.cars.some((c) => c.trouble) && w.room.race!.officials.state.incidents.length > 0;
      refreshed(quarrel(number, off, 90));
    },
  );

  it('gospodarz wybiera pięć okrążeń, wyścig bez DRS i samo lekkie odbicie, a wyścig rusza z tymi zasadami', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    w.run(1);
    host.client.setup({ laps: 5, drs: 'off', contacts: 'light' });
    w.run(1);
    expect(w.room.state).toMatchObject({ laps: 5, layout: 'close', drs: 'off', contacts: 'light' });
    host.client.start();
    w.run(1);
    expect(host.session.race.config).toMatchObject({ laps: 5, drs: 'off', contacts: 'light' });
    host.raw(
      JSON.stringify({
        t: 'setup',
        track: 'monza',
        laps: 4,
        layout: 'close',
        drs: 'on',
        contacts: 'full',
        stops: 'auto',
        crew: 'sure',
      }),
    );
    w.run(1);
    expect(host.client.problem).toMatch(/nie rozumie/);
  });

  it('gospodarz wybiera Monako, gość dostaje ten sam tor, a nieznany tor jest odrzucany', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    const guest = w.join();
    w.run(1);
    host.raw(
      JSON.stringify({
        t: 'setup',
        track: 'atlantyda',
        laps: 3,
        layout: 'close',
        drs: 'on',
        contacts: 'full',
        stops: 'auto',
        crew: 'sure',
      }),
    );
    w.run(1);
    expect(host.client.problem).toMatch(/nie rozumie/);
    expect(w.room.state.track).toBe('monza');
    host.client.setup({ track: 'monaco' });
    w.run(1);
    expect(guest.client.room!.track).toBe('monaco');
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(20);
    expect(host.session.race.track.id).toBe('monaco');
    expect(guest.session.race.track.id).toBe('monaco');
    expect(guest.session.race.cars[0]!.distance).toBeGreaterThan(100);
  });

  it('gospodarz włącza różne charaktery: gość widzi je przed startem i ma te same po powrocie do gry', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    const guest = w.join(new Wire(50, 20));
    w.run(1);
    expect(guest.client.room!.characters).toBe('equal');
    guest.client.setup({ characters: 'varied' });
    w.run(1);
    expect(w.room.state.characters).toBe('equal');
    host.client.setup({ characters: 'varied' });
    w.run(1);
    expect(guest.client.room!.characters).toBe('varied');
    const personas = (race: Race) => race.config.grid.map((e) => `${e.driverId} ${e.persona}`);
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(40);
    const first = personas(w.room.race!);
    expect(first).toContain('lem defender');
    expect(personas(guest.session.race)).toEqual(first);
    guest.refresh();
    w.run(2);
    expect(personas(guest.session.race)).toEqual(first);
    w.run(10);
    expect(w.same([host, guest])).toBe(true);
    expect(w.room.agreement.differences).toBe(0);
  });

  it('gospodarz wybiera osiągi i wyrównywanie: gość widzi je przed startem, a po powrocie do gry obowiązują dalej', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    const guest = w.join(new Wire(50, 20));
    w.run(1);
    expect(guest.client.room).toMatchObject({ carPace: 'equal', help: 'off' });
    guest.client.setup({ help: 'friendly' });
    w.run(1);
    expect(w.room.state.help).toBe('off');
    host.client.setup({ carPace: 'varied', help: 'friendly' });
    w.run(1);
    expect(guest.client.room).toMatchObject({ carPace: 'varied', help: 'friendly' });
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(40);
    const rules = { carPace: 'varied', help: 'friendly' };
    expect(w.room.race!.config).toMatchObject(rules);
    expect(guest.session.race.config).toMatchObject(rules);
    guest.refresh();
    w.run(12);
    expect(guest.session.race.config).toEqual(w.room.race!.config);
    expect(w.same([host, guest])).toBe(true);
    expect(w.room.agreement.differences).toBe(0);
  });

  it('zmieniony stan w przeglądarce zostaje wykryty i zastąpiony stanem serwera', () => {
    const saved: string[] = [];
    w = world({ save: (name) => saved.push(name) });
    const [host, guest] = w.race(new Wire(1), new Wire(30));
    w.run(20);
    guest!.session.race.car('lem').distance += 0.5;
    w.run(7);
    expect(w.room.agreement.differences).toBe(1);
    expect(guest!.client.restores).toBe(1);
    expect(saved[0]).toMatch(/roznica/);
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('rewanż bez nowych linków, powrót do pokoju i osoba, która dołączyła w trakcie', () => {
    w = world();
    const [host, guest] = w.race(new Wire(1), new Wire(30));
    w.run(5);
    const late = w.join(new Wire(10));
    w.run(1);
    expect(late.client.session).toBe(null);
    expect(late.client.room!.phase).toBe('race');
    guest!.client.start();
    w.run(1);
    expect(host!.session.info.race).toBe(1);
    host!.client.start();
    w.run(8);
    const all = [host!, guest!, late];
    expect(all.map((p) => p.session.info.race)).toEqual([2, 2, 2]);
    expect(all.map((p) => p.session.me)).toEqual(['prz', 'lem', 'fer']);
    expect(w.same(all)).toBe(true);
    // polecenie z poprzedniego wyścigu nic nie zmienia
    guest!.raw(JSON.stringify({ t: 'cmd', race: 1, n: 50, driverId: 'lem', type: 'defend' }));
    w.run(1);
    expect(w.room.race!.log).toHaveLength(0);
    host!.client.backToLobby();
    w.run(1);
    expect(all.every((p) => p.client.session === null && p.client.room!.phase === 'lobby')).toBe(true);
    expect(w.room.state.players).toHaveLength(3);
  });

  it('druga karta tej samej osoby przejmuje auto, a pierwsza się zatrzymuje', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    w.run(1);
    const second = w.join(new Wire(1), true);
    w.run(1);
    expect(second.client.driverId).toBe('prz');
    expect(second.client.status).toBe('online');
    expect(host.client.status).toBe('refused');
    expect(host.client.problem).toMatch(/innej karcie/);
    w.run(20);
    expect(second.client.status).toBe('online');
  });

  it('zacięcie komputera gospodarza nie przeskakuje wyścigu do przodu', () => {
    w = world();
    w.race(new Wire(1));
    w.run(10);
    const { step } = w.room.race!;
    w.room.update(performance.now() + 30_000);
    expect(w.room.race!.step - step).toBeLessThanOrEqual(61);
  });
});

describe('wiadomości z sieci', () => {
  it('niepoprawne wiadomości są odrzucane, zanim dotkną wyścigu', () => {
    const bad = [
      '',
      'nie json',
      '[]',
      'null',
      '{"t":"nic"}',
      '{"t":"cmd","race":1,"n":1,"driverId":"prz","type":"tempo","tempo":"turbo"}',
      '{"t":"cmd","race":1,"n":-1,"driverId":"prz","type":"defend"}',
      '{"t":"cmd","race":1,"n":1,"driverId":"nikt","type":"defend"}',
      '{"t":"setup","laps":9999,"layout":"close"}',
      `{"t":"name","name":"${'x'.repeat(500)}"}`,
    ];
    for (const text of bad) expect(readClient(text), text.slice(0, 60)).toBe(null);
    expect(readClient('{"t":"cmd","race":1,"n":1,"driverId":"prz","type":"defend"}')).not.toBe(null);
    expect(cleanName('  <b>Żó\u0000łw  #inf</b> ')).toBe('bŻółw inf/b');
  });

  it('zalew wiadomości jest ucinany', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    w.run(1);
    for (let i = 0; i < 500; i++) host.raw(`{"t":"name","name":"n${i}"}`);
    w.run(1);
    expect(Number(w.room.state.players[0]!.name.slice(1))).toBeLessThan(80);
    expect(HOST_KEY).toBeTruthy();
  });
});

describe('zegar odtwarzania', () => {
  const play = (delay: (i: number) => number) => {
    const clock = new PlayClock(0);
    const arrivals = Array.from({ length: 400 }, (_, i) => ({ step: i * 3, at: i * 50 + delay(i) }));
    arrivals.forEach((a, i) => (a.at = Math.max(a.at, arrivals[i - 1]?.at ?? 0)));
    const speeds: number[] = [];
    let next = 0;
    for (let t = 0; t < 19000; t += 16) {
      while (arrivals[next] && arrivals[next]!.at <= t) clock.confirm(arrivals[next]!.step, arrivals[next++]!.at);
      const before = clock.position;
      clock.advance(0.016, t);
      if (t > 4000) speeds.push((clock.position - before) / 0.96);
      expect(clock.position).toBeLessThanOrEqual(clock.confirmed);
    }
    return { clock, speeds };
  };
  it('stałe opóźnienie i nierówność do 60 ms nie szarpią obrazem', () => {
    for (const delay of [() => 100, (i: number) => 100 + ((i * 37) % 61)]) {
      const { speeds } = play(delay);
      expect(Math.min(...speeds)).toBeGreaterThan(0.8);
      expect(Math.max(...speeds)).toBeLessThan(1.2);
    }
  });
  it('po zacięciu przeglądarki obraz wraca do bieżącej chwili w ciągu sekundy', () => {
    const clock = new PlayClock(0);
    // potwierdzenia co 50 ms z opóźnieniem 100 ms; od 3000 do 4600 ms strona stoi, a wiadomości czekają
    const frozen = (t: number): boolean => t > 3000 && t < 4600;
    let sent = 0;
    for (let t = 0; t < 8000; t += 16) {
      if (frozen(t)) continue;
      for (; sent * 50 + 100 <= t; sent++) clock.confirm(sent * 3, t);
      clock.advance(0.016, t);
      const server = ((t - 100) * 60) / 1000;
      if (t > 5200) expect(server - clock.position).toBeLessThan(12);
    }
  });
});
