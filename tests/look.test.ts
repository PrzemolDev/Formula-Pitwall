import { afterEach, describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';
import { cleanText, IMAGE_TEXT, isPicture, LOOK_TEXT, PLACES, readLook, type Look } from '../src/look/look.ts';
import { TEAM_LOOKS } from '../src/render/teams.ts';
import { DRIVERS } from '../src/sim/setup.ts';
import { Wire, world } from './net-helpers.ts';

/** Nagłówek PNG o podanych wymiarach i wypełnienie do podanej długości zapisu. */
const png = (w: number, h: number, length = 120): string => {
  const head = Buffer.alloc(33);
  head.write('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1');
  head.writeUInt32BE(w, 16);
  head.writeUInt32BE(h, 20);
  return `data:image/png;base64,${head.toString('base64')}`.padEnd(length, 'A');
};
const LOOK: Look = {
  p: 'waves',
  c1: '#112233',
  c2: '#abcdef',
  c3: '#000000',
  helmet: ['#ffffff', '#ff0000'],
  sponsors: { boki: { text: 'BAR U ZOSI' }, nos: { image: png(200, 100) } },
};

describe('wygląd bolidu', () => {
  it('poprawny wygląd przechodzi bez zmian, a barwy drużyn same spełniają te zasady', () => {
    expect(readLook(LOOK)).toEqual(LOOK);
    expect(readLook(JSON.parse(JSON.stringify(LOOK)))).toEqual(LOOK);
    for (const d of DRIVERS) expect(readLook(TEAM_LOOKS[d.id])).toEqual(TEAM_LOOKS[d.id]);
  });

  it('zły kolor, wzór albo kask odrzuca całość', () => {
    for (const bad of [
      null,
      'comet',
      [],
      { ...LOOK, p: 'toString' },
      { ...LOOK, c1: 'red' },
      { ...LOOK, c2: '#12345' },
      { ...LOOK, c3: 'url(https://example.com/a.png)' },
      { ...LOOK, helmet: ['#ffffff'] },
      { ...LOOK, helmet: null },
    ])
      expect(readLook(bad)).toBeNull();
  });

  it('zły sponsor znika, a reszta wyglądu zostaje', () => {
    const sponsors = {
      boki: { image: 'https://example.com/logo.png' },
      pokrywa: { image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
      tyl: { text: '  <b>Kowal</b>#1 i\u0000 synowie, spółka  ' },
      przod: { text: ' \u200b ' },
      nos: { image: png(4000, 4000) },
      obcy: { text: 'nie ma takiego miejsca' },
      __proto__: { plytkiTyl: { text: 'X' } },
    };
    const look = readLook({ ...LOOK, sponsors })!;
    expect(Object.keys(look.sponsors)).toEqual(['tyl']);
    expect(look.c1).toBe(LOOK.c1);
    expect((look.sponsors.tyl as { text: string }).text).toBe('bKowal/b1 i syno');
    expect(readLook({ ...LOOK, sponsors: 7 })!.sponsors).toEqual({});
  });

  it('obrazek musi być małym plikiem PNG, a jego wymiary sprawdza się przed rozpakowaniem', () => {
    expect(isPicture(png(512, 512))).toBe(true);
    expect(isPicture(png(513, 10))).toBe(false);
    expect(isPicture(png(0, 10))).toBe(false);
    expect(isPicture(png(100_000, 100_000))).toBe(false);
    expect(isPicture(png(64, 64, IMAGE_TEXT + 4))).toBe(false);
    expect(isPicture(`${png(64, 64)}"onload="x`)).toBe(false);
    expect(isPicture(png(64, 64).replace('png', 'gif'))).toBe(false);
    expect(isPicture('data:image/png;base64,AAAA')).toBe(false);
  });

  it('w trakcie pisania zostaje odstęp między słowami', () => {
    expect(cleanText('Bar ')).toBe('Bar ');
    expect(cleanText('  Bar   u  Zosi i Tomka')).toBe('Bar u Zosi i Tom');
  });

  it('wygląd dostaje tylko zajęte auto, a pozostałe jadą w barwach drużyn', () => {
    const people = peopleFrom({ prz: 'Ania' }, { prz: LOOK, lem: null });
    expect(people['prz']!.look).toBe(LOOK);
    expect(people['lem']!.look).toBe(TEAM_LOOKS['lem']);
    expect(people['fer']!.look).toBe(TEAM_LOOKS['fer']);
  });
});

describe('wygląd bolidu w pokoju', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());
  const looks = (p: { client: { looks: Record<string, Look | null> } }, id: string): Look | null =>
    p.client.looks[id] ?? null;

  it('pozostali widzą zmianę, także ci, którzy weszli później, i nikt nie zmieni cudzego auta', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    host.client.setLook(LOOK);
    w.run(1);
    expect(looks(guest, 'prz')).toEqual(LOOK);
    const late = w.join();
    w.run(1);
    expect(looks(late, 'prz')).toEqual(LOOK);
    late.raw(JSON.stringify({ t: 'look', driverId: 'prz', look: { ...LOOK, p: 'solid' } }));
    w.run(1);
    expect(looks(guest, 'prz')).toEqual(LOOK);
    expect(looks(guest, late.client.driverId!)!.p).toBe('solid');
    host.client.setLook(null);
    w.run(1);
    expect(looks(guest, 'prz')).toBeNull();
  });

  it('wygląd idzie za graczem po zmianie auta, a zwolnione auto wraca do barw drużyny', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.client.setLook(LOOK);
    w.run(1);
    guest.client.takeSeat('var');
    w.run(1);
    expect(looks(host, 'var')).toEqual(LOOK);
    expect(looks(host, 'lem')).toBeNull();
    host.client.freeSeat('var');
    w.run(1);
    expect(looks(host, 'var') === null || w.room.state.players.some((p) => p.driverId === 'var')).toBe(true);
  });

  it('po zerwanym połączeniu wygląd wraca bez żadnego kliknięcia', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join(new Wire(40));
    w.run(1);
    guest.client.setLook(LOOK);
    w.run(1);
    guest.wire.broken = true;
    w.run(8);
    host.client.setLook({ ...LOOK, p: 'ring' });
    w.run(1);
    guest.wire.broken = false;
    w.run(15);
    expect(guest.client.status).toBe('online');
    expect(looks(host, 'lem')).toEqual(LOOK);
    expect(looks(guest, 'prz')!.p).toBe('ring');
  });

  it('wygląd z obrazkiem w każdym miejscu mieści się w limicie, a zmiana wyglądu nie rusza wyścigu', () => {
    w = world();
    const [host, guest] = w.race(new Wire(20), new Wire(30));
    w.run(5);
    const image = png(512, 512, IMAGE_TEXT);
    const full: Look = { ...LOOK, sponsors: Object.fromEntries(PLACES.map((k) => [k, { image }])) };
    expect(JSON.stringify({ t: 'look', look: full }).length).toBeLessThan(LOOK_TEXT);
    host!.client.setLook(full);
    w.run(2);
    expect(looks(guest!, 'prz')).toEqual(full);
    expect(host!.client.status).toBe('online');
    expect(w.same([host!, guest!])).toBe(true);
  });

  it('niepoprawny wygląd z sieci nie dociera do nikogo', () => {
    w = world();
    const host = w.join(new Wire(), true);
    const guest = w.join();
    w.run(1);
    guest.raw(JSON.stringify({ t: 'look', look: { ...LOOK, c1: 'javascript:alert(1)' } }));
    guest.raw(JSON.stringify({ t: 'look' }));
    w.run(1);
    expect(looks(host, 'lem')).toBeNull();
    expect(host.client.status).toBe('online');
  });
});
