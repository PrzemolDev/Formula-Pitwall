/** Dane pod ekranami menu: zaproszenia, profil, historia, sezon, klawisze i dowolna długość wyścigu. */
import { describe, expect, it, vi } from 'vitest';
import { addLivery, MOST_LIVERIES, readLiveries } from '../src/app/garage.ts';
import { addRecord, duelOf, readRecord, recordOf, statsOf, type RaceRecord } from '../src/app/history.ts';
import { readInvitation } from '../src/app/invitation.ts';
import { actionOf, assign, DEFAULT_KEYS, readKeys } from '../src/app/keys.ts';
import { peopleFrom } from '../src/app/people.ts';
import { DEFAULT_PREFS, readPrefs } from '../src/app/prefs.ts';
import { readProfile, writeProfile } from '../src/app/profile-file.ts';
import { allowed, routeOf } from '../src/app/route.ts';
import { closeSeason, newSeason, nextRound, readCareer, standings, withResult } from '../src/app/season.ts';
import { TEAM_LOOKS } from '../src/render/teams.ts';
import { lapsAt } from '../src/sim/forecast.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, lapsOn, setupConfig, withPlayers, withTyres } from '../src/sim/setup.ts';
import { getTrack, TRACKS, tyreStretch } from '../src/sim/track.ts';
import { freshTyres } from '../src/sim/tyres.ts';
import { life, plansFor } from '../src/ui/menu/plans.ts';
import { lapsWord, minutes } from '../src/ui/menu/words.ts';
import { Wire, world } from './net-helpers.ts';

// półka malowań i historia sprawdzają, czy zapis się udał, więc potrzebują pamięci przeglądarki
const memory = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
});

/** Prawdziwy krótki wyścig: jeden na cały plik, bo liczy się kilka sekund. */
const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 1 }, 7));
while (race.phase !== 'finished') race.advance();
const record = (id: string, change: Partial<RaceRecord> = {}): RaceRecord => ({
  ...recordOf(race, {
    id,
    at: 1000,
    where: 'solo',
    me: 'prz',
    people: peopleFrom({ prz: 'Ola' }),
    humans: new Set(['prz']),
  }),
  ...change,
});

describe('zaproszenie', () => {
  it('czyta link, adres z kodem i sam kod, gdy adres jest znany', () => {
    const want = { address: '192.0.2.1:5317', room: 'X7K92abc' };
    expect(readInvitation('http://192.0.2.1:5317/?pokoj=X7K92abc', null)).toEqual(want);
    expect(readInvitation('  192.0.2.1:5317 X7K92abc ', null)).toEqual(want);
    expect(readInvitation('192.0.2.1 X7K92abc', null)).toEqual(want);
    expect(readInvitation('X7K92abc', '192.0.2.1:5317')).toEqual(want);
    expect(readInvitation('http://192.0.2.1:5317/?pokoj=X7K92abc#lobby', null)).toEqual(want);
  });
  it('mówi, czego brakuje, i nie otwiera niczego obcego', () => {
    expect(readInvitation('', null)).toMatch(/Wklej link/);
    expect(readInvitation('X7K92abc', null)).toMatch(/adresu gospodarza/);
    expect(readInvitation('192.0.2.1:5317', null)).toMatch(/Dopisz/);
    for (const bad of [
      'javascript:alert(1)',
      'http://a.pl/?pokoj=<script>',
      'http://a.pl/inna?pokoj=X7K92abc',
      'dwa słowa tu',
    ])
      expect(typeof readInvitation(bad, '192.0.2.1:5317')).toBe('string');
  });
});

describe('zapisy gracza', () => {
  it('uszkodzone albo cudze dane nie psują gry', () => {
    for (const bad of [null, 5, 'x', [], {}, { season: { id: 1 } }, { scale: 'duża' }]) {
      expect(readPrefs(bad)).toEqual(DEFAULT_PREFS);
      expect(readKeys(bad)).toEqual(DEFAULT_KEYS);
      expect(readCareer(bad)).toEqual({ season: null, past: [] });
      expect(readLiveries(bad)).toEqual([]);
      expect(readRecord(bad)).toBeNull();
    }
    for (const bad of ['', '{', '[]', '{"plik":"inny"}']) expect(readProfile(bad)).toBeNull();
  });
  it('profil z pliku wraca taki sam, a złe części zastępują wartości domyślne', () => {
    const profile = {
      nick: 'Ola',
      look: { ...TEAM_LOOKS['prz']!, number: 42, team: 'Zorza GP' },
      liveries: addLivery([], 'Morska', TEAM_LOOKS['lem']!)!,
      history: [record('a')],
      career: {
        season: newSeason(
          {
            name: 'Liga',
            rounds: 2,
            laps: 53,
            format: 'race',
            practice: false,
            cars: 10,
            night: 'never',
            rain: 'never',
            changing: 'never',
          },
          5,
        ),
        past: [],
      },
      prefs: { ...DEFAULT_PREFS, scale: 110 },
      keys: assign(DEFAULT_KEYS, 'box', 'KeyV'),
    };
    const text = writeProfile(profile);
    expect(readProfile(text)).toEqual(profile);
    expect(readProfile(text.replace('"scale":110', '"scale":9000'))!.prefs.scale).toBeLessThanOrEqual(130);
  });
  it('półka malowań ma granicę', () => {
    let list = readLiveries([]);
    for (let i = 0; i < MOST_LIVERIES; i++) list = addLivery(list, `M${i}`, TEAM_LOOKS['prz']!)!;
    expect(list).toHaveLength(MOST_LIVERIES);
    expect(addLivery(list, 'nadmiar', TEAM_LOOKS['prz']!)).toBeNull();
  });
  it('zajęty klawisz zamienia się miejscami, a klawiatura numeryczna zastępuje cyfry', () => {
    const keys = assign(DEFAULT_KEYS, 'attack', 'KeyB');
    expect([keys.attack, keys.box]).toEqual(['KeyB', 'Digit3']);
    expect(actionOf(keys, 'Numpad3')).toBe('box');
    expect(actionOf(keys, 'KeyP')).toBeNull();
  });
});

describe('historia i sezon', () => {
  it('ten sam wyścig zapisany dwa razy jest jednym wyścigiem', () => {
    const twice = addRecord(addRecord([], record('a')), record('a'));
    expect(twice).toHaveLength(1);
    expect(statsOf(twice)).toEqual(statsOf([record('a')]));
    expect(addRecord(twice, record('b'))).toHaveLength(2);
  });
  it('zapis przechodzi przez pamięć przeglądarki bez zmian, a pojedynek liczy się z historii', () => {
    const r = record('a');
    expect(readRecord(JSON.parse(JSON.stringify(r)))).toEqual(r);
    const duel = duelOf(r, [r, record('b')])!;
    expect(duel.score[0] + duel.score[1]).toBe(2);
  });
  it('druga próba dopisania tej samej rundy nic nie zmienia', () => {
    const season = newSeason(
      {
        name: '',
        rounds: 2,
        laps: 3,
        format: 'race',
        practice: false,
        cars: 5,
        night: 'every',
        rain: 'every',
        changing: 'never',
      },
      1,
    );
    expect(season.name).not.toBe('');
    const one = withResult(season, 0, record('a'));
    expect(nextRound(one)).toBe(1);
    expect(withResult(one, 0, record('b'))).toBe(one);
    // odświeżona strona próbuje dopisać ten sam wyścig do następnej rundy
    expect(withResult(one, 1, record('a'))).toBe(one);
    const two = withResult(one, 1, record('b'));
    expect(nextRound(two)).toBeNull();
    const table = standings(two);
    expect(table.map((r) => r.points)).toEqual([50, 36, 30, 24, 20, 16, 12, 8, 4, 2]);
    const past = closeSeason({ season: two, past: [] }, 'prz', 9);
    expect(past.season).toBeNull();
    expect(past.past[0]).toMatchObject({ rounds: 2, champion: table[0]!.name });
    expect(readCareer(JSON.parse(JSON.stringify(past)))).toEqual(past);
  });
});

describe('adresy ekranów', () => {
  it('obcy adres nie otwiera niczego, a ekrany pokoju wymagają pokoju', () => {
    expect(routeOf('#garaz')).toBe('garaz');
    for (const bad of ['', '#', '#plan', '#GARAZ', '#wyscig']) expect(routeOf(bad)).toBeNull();
    expect(allowed('lobby', false)).toBe('pokoj');
    expect(allowed('lobby', true)).toBe('lobby');
  });
});

describe('dowolna liczba okrążeń', () => {
  it('najwięcej tyle, ile ma prawdziwe Grand Prix na tym torze', () => {
    expect(Object.fromEntries(TRACKS.map((t) => [t.id, t.laps]))).toMatchObject({
      monza: 53,
      monaco: 78,
      spielberg: 71,
      spa: 44,
      interlagos: 71,
      poznan: 75,
    });
    // pełny dystans to co najmniej 305 km, a w Monako 260 km
    for (const t of TRACKS) expect(t.laps * t.length).toBeGreaterThan(t.id === 'monaco' ? 260000 : 305000);
    expect([
      lapsOn('monza', 78),
      lapsOn('monaco', 78),
      lapsOn('monza', 0),
      lapsOn('monza', NaN),
      lapsOn('monza', 17),
    ]).toEqual([53, 78, 1, 1, 17]);
  });
  it('krótki wyścig ma dokładnie ten sam tor, a w dłuższym zmienia się tylko zużycie opon', () => {
    const base = getTrack('monza');
    for (const laps of [0, 1, 3, 5]) expect(getTrack('monza', false, laps)).toBe(base);
    const long = getTrack('monza', false, 53);
    const { asphalt, stretch, ...rest } = long;
    const { asphalt: before, stretch: one, ...same } = base;
    expect(rest).toEqual(same);
    expect(long.x).toBe(base.x);
    expect([one, asphalt.heat]).toEqual([1, before.heat]);
    expect(asphalt.wear * stretch).toBeCloseTo(before.wear, 10);
    expect(getTrack('monza', false, 53)).toBe(long);
  });
  it('przelicznik dystansu rośnie bez skoków od najkrótszego wyścigu do pełnego Grand Prix, także na torze bez profilu', () => {
    for (const info of [...TRACKS, { laps: 60 }]) {
      const all = Array.from({ length: info.laps }, (_, k) => tyreStretch(info, k + 1));
      expect(all.slice(0, 5)).toEqual([1, 1, 1, 1, 1]);
      for (let k = 1; k < all.length; k++) {
        expect(all[k]!).toBeGreaterThanOrEqual(all[k - 1]!);
        expect(all[k]! - all[k - 1]!).toBeLessThan(0.13);
      }
      // pełny dystans: profil toru mówi, jaką jego część przejeżdża komplet pośrednich
      expect((all.at(-1)! * 7.1) / info.laps).toBeCloseTo(('medium' in info ? info.medium : undefined) ?? 0.65, 6);
    }
  });
  it('krótki wyścig po długim i znowu długi: każdy ma swoje opony, a tor nie pamięta poprzedniego dystansu', () => {
    const wear = (laps: number): number => getTrack('spielberg', false, laps).asphalt.wear;
    const [short, full] = [wear(5), wear(71)];
    expect(full).toBeLessThan(short / 5);
    expect([wear(5), wear(71), wear(5)]).toEqual([short, full, short]);
    expect(getTrack('spielberg', true, 71).stretch).toBe(getTrack('spielberg', false, 71).stretch);
  });
  it('w długim wyścigu opony starczają na odpowiednio więcej, a szybka prognoza zgadza się z dokładną', () => {
    for (const id of ['monza', 'monaco'])
      for (const compound of ['S', 'M', 'H'] as const)
        for (const wear of [1, 0.7, 0.45, 0.2]) {
          const car = { tyres: { ...freshTyres(compound, 0, 0), wear, temperature: 90 }, distance: 1234 };
          const short = lapsAt(getTrack(id), car, 'normal');
          const track = getTrack(id, false, 50);
          const long = lapsAt(track, car, 'normal');
          // na zużytej oponie liczy się też, w których zakrętach się kończy, stąd ułamek okrążenia zapasu
          const off = Math.abs(long / track.stretch - short);
          expect(off, `${id} ${compound} ${wear}: ${short} i ${long}`).toBeLessThan(0.02 * short + 0.15);
        }
  });
  it('plan na pełne Grand Prix ma jeden albo dwa postoje', () => {
    for (const t of TRACKS)
      for (const { parts } of plansFor(getTrack(t.id, false, t.laps), t.laps)) {
        expect(parts.reduce((n, [, laps]) => n + laps, 0)).toBe(t.laps);
        expect(parts.length).toBeGreaterThan(1);
        expect(parts.length).toBeLessThan(4);
      }
  });
  it('plan bez postoju mówi, ile okrążeń trzeba oszczędzać, gdy opony w normalnym tempie nie dojadą do mety', () => {
    let saved = 0;
    for (const { id } of TRACKS)
      for (let laps = 3; laps <= 14; laps++) {
        const track = getTrack(id, false, laps);
        for (const { parts, saving } of plansFor(track, laps)) {
          if (parts.length > 1) expect(saving).toBe(0);
          else if (life(track, parts[0]![0]) < laps) expect(saving, `${id} ${laps}`).toBeGreaterThan(0);
          if (saving) saved++;
        }
      }
    expect(saved).toBeGreaterThan(5);
  });
  it('gospodarz ustawia dowolny dystans, serwer nie przyjmuje dłuższego niż prawdziwy, a krótszy tor go skraca', () => {
    const w = world();
    const host = w.join(new Wire(), true);
    w.run(1);
    host.client.setup({ track: 'monaco', laps: 78 });
    w.run(0.5);
    expect(w.room.state).toMatchObject({ track: 'monaco', laps: 78 });
    host.client.setup({ track: 'monza' });
    w.run(0.5);
    expect(w.room.state).toMatchObject({ track: 'monza', laps: 53 });
    for (const laps of [54, 0, 2.5, -3, 1e9]) {
      host.raw(JSON.stringify({ t: 'setup', ...DEFAULT_SETUP, laps }));
      w.run(0.2);
      expect(w.room.state.laps).toBe(53);
    }
    w.stop();
  });
  it('teksty: odmiana i godziny', () => {
    expect([1, 3, 17, 53, 78].map(lapsWord)).toEqual([
      '1 okrążenie',
      '3 okrążenia',
      '17 okrążeń',
      '53 okrążenia',
      '78 okrążeń',
    ]);
    expect(minutes({ track: 'monza', laps: 53, weather: 'dry' })).toBe('1 godz. 12 min');
    expect(minutes({ track: 'monza', laps: 3, weather: 'dry' })).toBe('4 minuty');
  });
  it('opony na start wybrane przez graczy trafiają do wyścigu', () => {
    const config = withTyres(withPlayers(setupConfig({ ...DEFAULT_SETUP, laps: 20 }, 3), new Set(['prz', 'lem'])), {
      prz: 'S',
      lem: 'H',
    });
    const cars = new Race(config).cars;
    expect(Object.fromEntries(cars.map((c) => [c.driverId, c.tyres.compound]))).toMatchObject({ prz: 'S', lem: 'H' });
  });
});
