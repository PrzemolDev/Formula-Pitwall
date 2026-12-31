import { describe, expect, it } from 'vitest';
import { POZNAN_RAILS } from '../src/render/scene/rails/poznan.ts';
import { clearOfWall } from '../src/render/clear-wall.ts';
import { stopAtWall } from '../src/sim/contact.ts';
import { CAR, DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack, openAt, TRACKS, wallAt, wallFace } from '../src/sim/track.ts';
import { halfAcross } from '../src/sim/trouble.ts';
import { WALLS } from '../src/sim/walls.ts';
import { inMotion } from '../tools/poscig.ts';

const SIDES = [-1, 1] as const;

describe.each(TRACKS.map((t) => t.id))('Bandy: %s', (id) => {
  const track = getTrack(id);

  it('tor ma bandy odczytane z obrazu, a jezdnia jest między nimi wolna', () => {
    // nowy tor bez tego kroku nie przejdzie: npm run build:plik && npm run bariery
    expect(WALLS[id], 'uruchom npm run bariery').toBeDefined();
    let solid = 0;
    for (const side of SIDES)
      for (let s = 0; s < track.length; s += 5) {
        expect(wallFace(track, s, side)).toBeGreaterThan(track.halfWidth + 0.5);
        if (!openAt(track, s, side)) solid++;
      }
    // zwykły tor jest ogrodzony prawie cały, a tam, gdzie bariery są z mapy, ma ich stać tyle, ile jest na niej
    const map = id === 'poznan' ? POZNAN_RAILS.flat() : null;
    const share = map ? map.filter((d) => d > 0).length / map.length - 0.03 : 0.8;
    expect(solid).toBeGreaterThan((track.length / 5) * 2 * share);
  });

  it('banda pod skosem nie ma fałszywych przerw na jedno pole', () => {
    // banda szybko odsuwająca się od toru bywała brana za pojedyncze słupki i auto nie miało tam w co uderzyć
    for (const side of [0, 1] as const) {
      const wall = WALLS[id]![side];
      const at = (k: number) => wall[(k + wall.length) % wall.length]!;
      const torn = wall.flatMap((d, k) => (d < 0 && at(k - 1) > 0 && at(k + 1) > 0 ? [k] : []));
      expect(torn, `strona ${side}: przerwy w polach`).toEqual([]);
    }
  });

  it('w każdym miejscu z bandą auto wyrzucone w bok uderza w nią, odbija się i zwalnia', () => {
    const edge = {
      limit: (s: number, side: -1 | 1) => wallAt(track, s, side),
      open: (s: number, side: -1 | 1) => openAt(track, s, side),
    };
    for (const side of SIDES)
      for (let s = 0; s < track.length; s += 10) {
        const car = { distance: s, lateral: 0, lateralSpeed: side * 9, speed: 50, acceleration: 0 };
        let hit = 0;
        for (let k = 0; k < 60 * 8 && !hit; k++) {
          car.lateral += car.lateralSpeed / 60;
          hit = stopAtWall(car, edge);
          expect(Math.abs(car.lateral)).toBeLessThanOrEqual(wallAt(track, s, side) + 1e-9);
        }
        if (openAt(track, s, side)) expect([hit, car.speed]).toEqual([0, 50]);
        else {
          expect(hit).toBeGreaterThanOrEqual(9);
          expect(car.speed).toBeLessThan(50);
          expect(car.lateralSpeed * side).toBeLessThan(-2);
        }
      }
  });

  describe('nadwozie nigdy nie wchodzi w bandę: pęknięte opony, obroty i wypadek', () => {
    let struck = 0;
    let wrecks = 0;
    // każdy wyścig jest osobnym testem: sześć wyścigów dziesięciu aut razem nie mieści się w limicie na wolnym komputerze
    it.each([1, 2, 3, 4, 5, 6])('wyścig %i', (seed) => {
      const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: id, laps: 3, scenario: 'crash' }, seed * 37));
      // pomiar w każdym kroku i dla każdego auta, a porównanie raz, na końcu
      let deepest = { into: -Infinity, step: 0, car: '' };
      let still = 0;
      while (race.phase !== 'finished' && still < 60 * 25) {
        // opona pęka po kolei każdemu autu w innym miejscu toru
        if (race.step % 900 === 899) {
          const c = race.cars[(race.step / 900) & 3]!;
          c.tyres = { ...c.tyres, wear: 1e-7 };
        }
        const yaws = race.cars.map((c) => c.trouble?.yaw ?? 0);
        race.advance();
        race.cars.forEach((c, i) => {
          if (c.pit || c.out?.cleared) return;
          const side = c.lateral < 0 ? -1 : 1;
          if (openAt(race.track, c.distance, side)) return;
          const reach = Math.abs(c.lateral) + halfAcross(yaws[i]!);
          const into = reach - wallFace(race.track, c.distance, side);
          if (!(into <= deepest.into)) deepest = { into, step: race.step, car: c.driverId };
        });
        if (race.cars.every((c) => c.out || c.finishTime !== null)) still++;
      }
      expect(deepest.into, JSON.stringify(deepest)).toBeLessThanOrEqual(0.02);
      struck += race.events.filter((e) => e.kind === 'wall').length;
      for (const c of race.cars)
        if (c.out && c.trouble?.rest && c.speed < 0.1) {
          wrecks++;
          // rozbite auto stoi przy bandzie prawie równolegle do niej i jej nie dotyka
          expect(Math.abs(Math.sin(c.trouble.yaw))).toBeLessThan(0.3);
        }
    });
    it('w tych wyścigach było co sprawdzać', () => {
      expect(struck).toBeGreaterThan(5);
      expect(wrecks).toBeGreaterThan(5);
    });
  });

  it('powiększone auto na widoku z góry też stoi przed bandą', () => {
    for (const side of SIDES)
      for (let s = 0; s < track.length; s += 25)
        for (const yaw of [1.6, 2.9, 4.4])
          for (const scale of [1, 1.6, 2.2]) {
            const lateral = side * wallAt(track, s, side);
            const seen = clearOfWall(track, { distance: s, lateral, yaw }, scale);
            if (openAt(track, s, side)) expect(seen).toBe(lateral);
            else expect(seen * side + halfAcross(yaw) * scale).toBeLessThan(wallFace(track, s, side));
          }
  });
});

it('zajęte miejsce w poprzek toru zgadza się ze zwykłym sinusem i cosinusem', () => {
  for (let yaw = -7; yaw <= 7; yaw += 0.01)
    expect(halfAcross(yaw)).toBeCloseTo(
      (CAR.length * Math.abs(Math.sin(yaw)) + CAR.width * Math.abs(Math.cos(yaw))) / 2,
      7,
    );
});

it('banda ustawiona skosem do kierunku jazdy boli mocniej', () => {
  const hit = (slope: number): number =>
    stopAtWall(
      { distance: 100, lateral: 8, lateralSpeed: 3, speed: 60, acceleration: 0 },
      { limit: (s) => 7.9 - slope * (s - 100), open: () => false },
    );
  expect(hit(0)).toBe(3);
  expect(hit(0.1)).toBeCloseTo(9, 5);
});

it('auto, które stanęło przy zwężającej się bandzie, odjeżdża wzdłuż niej, a nie stoi', () => {
  const edge = { limit: (s: number) => Math.max(14, 40 - 0.6 * s), open: () => false };
  const car = { distance: 30, lateral: 22, lateralSpeed: 0, speed: 0, acceleration: 0 };
  let steps = 0;
  for (; car.distance < 45 && steps < 60 * 30; steps++) {
    car.speed += 4 * DT;
    car.lateralSpeed = 0;
    car.distance += car.speed * DT;
    stopAtWall(car, edge);
    expect(car.lateral).toBeLessThanOrEqual(edge.limit(car.distance) + 1e-9);
  }
  expect(steps * DT).toBeLessThan(12);
});

describe('auto rozbite o rywala, a nie o bandę', () => {
  it.each([
    ['monza', 1700],
    ['monza', 1850],
    ['monaco', 2300],
  ])('%s, %i m: nie odbija się od powietrza, tylko stacza się z toru i zostawia linię jazdy wolną', (trackId, at) => {
    const grid = ['a', 'b'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
    const race = new Race({ trackId, laps: 3, contacts: 'full', grid });
    const { length, halfWidth } = race.track;
    // mocne uderzenie bokiem na środku jezdni
    const base = { lateralSpeed: 0, acceleration: 0, speed: 45 };
    inMotion(
      race,
      new Map([
        ['a', { ...base, distance: length + at, lateral: -1.4, lateralSpeed: 12 }],
        ['b', { ...base, distance: length + at + 1, lateral: 1 }],
      ]),
    );
    for (let k = 0; k < 60 * 12 && !race.cars.some((c) => c.out?.cleared); k++) race.advance();
    const wrecks = race.cars.filter((c) => c.out);
    expect(wrecks.length).toBeGreaterThan(0);
    for (const c of wrecks) {
      expect(c.speed).toBe(0);
      expect(Math.abs(c.lateral)).toBeGreaterThan(trackId === 'monza' ? halfWidth : 2);
    }
  });
});
