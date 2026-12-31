/** Etap 15: nagłe hamowanie na prostej, spokojny zjazd do obrony, tarki, odpowiedzialność za żółtą flagę i nauka kierowcy. */
import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { brakingNeed } from '../src/sim/battle/hazard.ts';
import { learned, lessonOf, watchedGuard, type Habit } from '../src/sim/battle/rival-memory.ts';
import { kerbKind, kerbRoom, KERB_USE } from '../src/sim/kerbs.ts';
import { zoneAhead } from '../src/sim/corners.ts';
import { BATTLE, CAR } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { getTrack, wallFace } from '../src/sim/track.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { brakes, makeRunner } from '../tools/serie-walki.ts';

const run = await makeRunner();
const braked = (id: string) => {
  const job = brakes().find((j) => j.id === id)!;
  return run(job) as Extract<ReturnType<typeof run>, { least: number }>;
};

describe('nagłe hamowanie auta z przodu', () => {
  it('potrzebne hamowanie rośnie, gdy miejsca jest mniej albo auto z przodu zwalnia mocniej', () => {
    expect(brakingNeed(30, 60, 60, 0)).toBe(0);
    expect(brakingNeed(20, 70, 50, 0)).toBeCloseTo(10);
    expect(brakingNeed(10, 70, 60, 20)).toBeGreaterThan(brakingNeed(20, 70, 60, 20));
    expect(brakingNeed(20, 70, 60, 30)).toBeGreaterThan(brakingNeed(20, 70, 60, 10));
  });

  // w każdej z tych prób wersja 0.4.8 uderzała w auto z przodu
  it('z wolną stroną po lewej albo po prawej zjeżdża na nią, zamiast stawać za hamującymi', () => {
    for (const [id, least] of [
      ['monza/3950/lewa/0.25/attack/28', 200],
      ['monza/2750/prawa/0.25/normal/28', 170],
      ['spielberg/400/prawa/0.4/normal/28', 120],
    ] as const) {
      const r = braked(id);
      expect(r.contacts, id).toBe(0);
      expect(r.least, id).toBeGreaterThan(least);
      expect(r.place, id).toBe(1);
    }
  });

  it('gdy obok nie ma miejsca, hamuje za nimi, nie szarpie i w nikogo nie wjeżdża', () => {
    for (const at of ['monza/2750', 'spielberg/1350'])
      for (const gap of [0.25, 0.6]) {
        const r = braked(`${at}/brak/${gap}/attack/28`);
        expect(r.contacts).toBe(0);
        expect(r.closest).toBeGreaterThan(0.5);
      }
  });

  it('gdy wolną stronę zajmuje czwarte auto, nie zajeżdża mu drogi', () => {
    for (const id of ['monza/2750/zamyka/0.4/attack/28', 'spielberg/400/zamyka/0.25/attack/28'])
      expect(braked(id).contacts, id).toBe(0);
  });
});

/** Dwaj ludzie: lider stale trzyma Q, drugi go goni. */
const duel = (trackId: string): RaceConfig => ({
  ...{ trackId, laps: 9, seed: 1, drs: 'on' },
  grid: [
    { driverId: 'kolega', slot: 0, pace: 1, tempo: 'normal' },
    { driverId: 'ja', slot: 1, pace: 1.004, tempo: 'attack' },
  ],
});
const defend = (race: Race): void => {
  if (race.step % 15 === 0) race.submit({ type: 'defend', step: race.step, driverId: 'kolega' });
};

describe('obrona i odpowiedź na nią', () => {
  it('broniący się nie hamuje na środku prostej, żeby zmienić stronę', () => {
    // w wersji 0.4.8 auto trzymające Q hamowało tak na Monzy z opóźnieniem prawie 30 m/s² i wytracało 25 km/h
    const race = new Race(duel('monza'));
    const he = race.car('kolega');
    let hardest = 0;
    while (he.lap < 4 && race.time < 300) {
      defend(race);
      race.advance();
      if (zoneAhead(race.track, he.distance).toBrake > 300 && he.lap >= 2)
        hardest = Math.max(hardest, -he.acceleration);
    }
    expect(hardest).toBeLessThan(12);
    expect(he.lap).toBe(4);
  });

  it('zapis w trakcie walki przenosi doświadczenie, omijanie i kolejkę, a dalszy ciąg jest co do bitu ten sam', () => {
    const config = duel('monza');
    const race = new Race(config);
    let saved: string | null = null;
    while (race.time < 230) {
      defend(race);
      race.advance();
      const mind = race.save().drivers;
      if (!saved && race.time > 150 && mind.some((d) => d?.habits.some((h) => h.lessons.length > 0)))
        saved = pack(race.save());
    }
    expect(saved).not.toBeNull();
    const again = Race.load(config, unpack(saved!));
    while (again.time < 230) {
      defend(again);
      again.advance();
    }
    expect(stateHash(again)).toBe(stateHash(race));
  });

  it('po zmianie zwyczaju rywala dawne obserwacje od razu tracą wagę', () => {
    const habit = { closed: 5, open: 0 } as Habit;
    expect(watchedGuard(habit, true, 1)).toEqual({ closed: 6, open: 0 });
    const changed = watchedGuard(habit, false, 1);
    expect(changed.open).toBe(1);
    expect(changed.closed).toBeCloseTo(5 * BATTLE.habitBroken);
  });

  it('uczy się toru, który nie wychodzi, a gdy rywal jedzie inaczej, zapomina', () => {
    let lessons = learned([], 1, true, 0.3);
    for (let i = 0; i < 3; i++) lessons = learned(lessons, 1, true, 0.3);
    const seen = (x: typeof lessons): Habit => ({ lessons: x }) as Habit;
    expect(lessonOf(seen(lessons), 1, true)).toBeGreaterThan(0.15);
    // zamknięta i otwarta wewnętrzna to dwie różne sytuacje
    expect(lessonOf(seen(lessons), 1, false)).toBe(0);
    const after = learned(lessons, 1, true, -BATTLE.lessonMost);
    expect(lessonOf(seen(after), 1, true)).toBeLessThan(0);
    // pojedynczy przypadek zmienia prognozę mniej niż kilka takich samych
    expect(lessonOf(seen(learned([], 1, true, 0.3)), 1, true)).toBeLessThan(lessonOf(seen(lessons), 1, true));
  });
});

describe('tarki', () => {
  it('kierowca korzysta z nich tylko tam, gdzie leżą, i nigdy przy bandzie ani w ulewie', () => {
    for (const id of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])
      for (const side of [-1, 1] as const) {
        const track = getTrack(id);
        const room = kerbRoom(track, side);
        expect(Math.max(...room)).toBeLessThanOrEqual(KERB_USE + 1e-9);
        room.forEach((r, i) => {
          if (r > 0.05) expect(wallFace(track, i * track.ds, side)).toBeGreaterThan(track.halfWidth + CAR.width / 4);
        });
        expect(Math.max(...kerbRoom(getTrack(id, true), side))).toBe(0);
      }
    expect(kerbKind(0.01, 0, 0, 1)).toBe('inner');
    expect(kerbKind(0, -0.01, 0, 1)).toBe('outer');
    expect(kerbKind(0, 0, 0, 1)).toBeNull();
  });
});

describe('żółta flaga', () => {
  it('ominięcie auta, przez które flaga świeci, nie każe oddawać pozycji; inne wyprzedzenie w tym miejscu tak', () => {
    for (const other of [false, true]) {
      const race = new Race({
        ...{ trackId: 'monza', laps: 9, seed: 1 },
        grid: ['ja', 'wolny', 'trzeci'].map((driverId, slot) => ({
          driverId,
          slot,
          pace: 1,
          tempo: 'normal' as const,
        })),
      });
      const { cars, officials } = race;
      const facts = cars.map(() => ({ claim: null, movedAt: -100 }));
      const at = (id: string): number => cars.findIndex((c) => c.driverId === id);
      const [ja, wolny, trzeci] = ['ja', 'wolny', 'trzeci'].map((id) => cars[at(id)]!) as [never, never, never];
      const put = (car: object, x: object): void => void Object.assign(car, { lap: 1, ...x });
      put(ja, { distance: 3010, speed: 60 });
      put(wolny, { distance: 3000, speed: 4 });
      put(trzeci, { distance: 3005, speed: 58 });
      officials.update(cars, facts, 1, 60, false);
      expect(officials.yellowAt(3000, 60)).toBe(true);
      officials.passed(at('ja'), at(other ? 'trzeci' : 'wolny'), cars, facts, 0, 60);
      expect(race.dutyOf('ja').length).toBe(other ? 1 : 0);
    }
  });
});
