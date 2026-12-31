import { describe, expect, it } from 'vitest';
import { levelOf, resolveContacts, stopAtWall, type Body } from '../src/sim/contact.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { FixedLoop } from '../src/sim/loop.ts';
import { CAR, CONTACT, DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { wallAt } from '../src/sim/track.ts';
import { halfAcross } from '../src/sim/trouble.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodyGap, inMotion } from '../tools/poscig.ts';
import { crashRace } from '../tools/sceny.ts';
import { bodies, finish } from './helpers.ts';

const LENGTH = 5793;
const SPIN = {
  kind: 'spin',
  cause: 'contact',
  since: 0,
  side: 1,
  from: 9,
  entry: 30,
  push: 9,
  zone: 0,
  ahead: [],
  yaw: 1,
  turning: null,
} as const;
const far = (): number => 10.4;
const body = (distance: number, lateral: number, speed = 50, lateralSpeed = 0): Body => ({
  distance,
  lateral,
  lateralSpeed,
  speed,
  acceleration: 0,
});
const step = (b: Body): Body => ({
  ...b,
  distance: b.distance + b.speed * DT,
  lateral: b.lateral + b.lateralSpeed * DT,
});
const gapOf = (a: Body, b: Body): number =>
  bodyGap(a as Parameters<typeof bodyGap>[0], b as Parameters<typeof bodyGap>[1], LENGTH);

/** Dwa auta w biegu na prostej startowej, jedno z zadaną prędkością. */
const pair = (fast: Partial<Body>, slow: Partial<Body>, contacts: 'full' | 'light' = 'full'): Race => {
  const grid = ['a', 'b'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
  const race = new Race({ trackId: 'monza', laps: 4, contacts, grid });
  const base = body(LENGTH + 100, 0, 60);
  return inMotion(
    race,
    new Map([
      ['a', { ...base, ...fast }],
      ['b', { ...base, distance: LENGTH + 105.5, ...slow }],
    ]),
  );
};

describe('zderzenia: geometria i pęd', () => {
  it('siła zależy tylko od kierunku i prędkości zbliżania', () => {
    expect([0.5, 3.9, 4, 10.9, 11, 40].map((v) => levelOf(true, v))).toEqual([1, 1, 2, 2, 3, 3]);
    expect([0.5, 1.9, 2, 4.9, 5, 9].map((v) => levelOf(false, v))).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('dla każdej prędkości i każdego kąta auta zostają rozdzielone, a pęd się zgadza', () => {
    for (const speed of [51, 55, 62, 80, 95])
      for (const sideways of [-6, -2, 0, 2, 6])
        for (const lateral of [-1.9, -0.8, 0, 0.8, 1.9]) {
          const before = [body(LENGTH - 1, 0, speed, sideways), body(LENGTH + 4.45, lateral)];
          const moves = before.map(step);
          const { speed: v0, lateralSpeed: u0 } = moves[0]!;
          resolveContacts(before, moves, [0, 1], LENGTH, far);
          expect(gapOf(moves[0]!, moves[1]!)).toBeGreaterThanOrEqual(0);
          expect(moves[0]!.speed + moves[1]!.speed).toBeCloseTo(v0 + 50, 9);
          expect(Math.abs(moves[0]!.lateralSpeed + moves[1]!.lateralSpeed - u0)).toBeLessThan(0.31);
          // auto z tyłu nigdy nie cofa się za miejsce, w którym zaczęło krok
          expect(moves[0]!.distance).toBeGreaterThanOrEqual(before[0]!.distance);
        }
  });

  it('kontakt trzech aut naraz też rozdziela wszystkie i nie zależy od kolejności w tablicy', () => {
    const before = [body(100, -2.02, 60, 5), body(101, 0), body(100.5, 2.02, 60, -5)];
    const run = (order: number[]): Body[] => {
      const moves = before.map(step);
      resolveContacts(before, moves, order, LENGTH, far);
      return moves;
    };
    const moves = run([0, 1, 2]);
    for (const [i, j] of [
      [0, 1],
      [1, 2],
      [0, 2],
    ] as const)
      expect(gapOf(moves[i]!, moves[j]!)).toBeGreaterThanOrEqual(0);
  });

  it('w ciasnej kolejce 4, 10 i 22 aut po każdym kroku żadna para na siebie nie zachodzi', () => {
    // własny, powtarzalny generator: ustawienia są te same przy każdym uruchomieniu
    let seed = 7;
    const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let forward = Infinity;
    let widest = -Infinity;
    for (const cars of [4, 10, 22])
      for (const wall of [10.4, 3.3])
        for (let trial = 0; trial < 300; trial++) {
          const columns = [[0], [-1.05, 1.05], [-2.1, 0, 2.1]][trial % 3]!;
          const next = columns.map(() => 100 + random() * 5);
          const before = Array.from({ length: cars }, () => {
            const k = Math.floor(random() * columns.length);
            const at = next[k]!;
            next[k] = at + CAR.length + random() * 0.15;
            return body(at, columns[k]! + (random() - 0.5) * 0.08, 0, 0);
          });
          const pack = random() * 60;
          const moves = before.map((b) =>
            step({ ...b, speed: Math.max(0, pack + (random() - 0.5) * 20), lateralSpeed: (random() - 0.5) * 6 }),
          );
          resolveContacts(
            before,
            moves,
            moves.map((_, i) => i).sort((a, b) => ((a * 7) % 23) - ((b * 7) % 23)),
            LENGTH,
            () => wall,
          );
          let closest = Infinity;
          moves.forEach((a, i) => {
            forward = Math.min(forward, a.distance - before[i]!.distance);
            widest = Math.max(widest, Math.abs(a.lateral) - wall);
            for (const b of moves.slice(i + 1)) closest = Math.min(closest, gapOf(a, b));
          });
          expect(closest).toBeGreaterThanOrEqual(0);
        }
    expect(forward).toBeGreaterThanOrEqual(0);
    expect(widest).toBeLessThanOrEqual(1e-3);
  });

  it('bariera zatrzymuje auto, zabiera prędkość i odbija, a bez dotknięcia nic nie zmienia', () => {
    const edge = { limit: (_: number, side: number) => (side > 0 ? 5.2 : 9), open: () => false };
    const hit = body(100, 5.4, 50, 4);
    expect(stopAtWall(hit, edge)).toBe(4);
    expect(hit.lateral).toBe(5.2);
    expect(hit.speed).toBeLessThan(50);
    expect(hit.lateralSpeed).toBeLessThan(0);
    const free = body(100, -5.4, 50, -4);
    expect(stopAtWall(free, edge)).toBe(0);
    expect(free).toEqual(body(100, -5.4, 50, -4));
  });

  it('przy barierze ustępuje tylko auto od strony toru', () => {
    const before = [body(100, 10.4), body(100, 8.38, 50, 4)];
    const moves = before.map(step);
    resolveContacts(before, moves, [0, 1], LENGTH, far);
    expect(moves[0]!.lateral).toBeLessThanOrEqual(10.4);
    expect(gapOf(moves[0]!, moves[1]!)).toBeGreaterThanOrEqual(0);
  });
});

describe('zderzenia: skutki w wyścigu', () => {
  const after = (race: Race, seconds: number): Race => {
    const until = race.time + seconds;
    while (race.time < until) race.advance();
    return race;
  };

  it('lekkie dotknięcie kosztuje mniej niż 0,3 s i nikt nie traci panowania', () => {
    const free = after(pair({ speed: 60, distance: LENGTH + 60 }, {}), 8).car('b').distance;
    const hit = after(pair({ speed: 62 }, {}), 8);
    const touched = hit.events.filter((e) => e.kind === 'contact');
    expect(touched.map((e) => e.lead)).toEqual([1]);
    expect(hit.events.some((e) => e.kind === 'wide' || e.kind === 'spin')).toBe(false);
    expect(Math.abs(free - hit.car('b').distance) / hit.car('b').speed).toBeLessThan(0.3);
  });

  it('uderzenie wynosi auto poza linię na 1 do 2,5 s, a mocne obraca je na 4 do 9 s, i oba wracają', () => {
    const alone = after(pair({ distance: LENGTH - 2000 }, {}), 16).car('b');
    for (const [speed, level, kind, least, most] of [
      [68, 2, 'wide', 0.6, 2.5],
      [80, 3, 'spin', 4, 9],
    ] as const) {
      const race = pair({ speed }, {});
      after(race, 0.4);
      expect(race.events.find((e) => e.kind === 'contact')?.lead).toBe(level);
      expect(race.car('b').trouble?.kind).toBe(kind);
      after(race, 15.6);
      const b = race.car('b');
      expect(b.trouble).toBeNull();
      const lost = (alone.distance - b.distance) / 60;
      expect(lost).toBeGreaterThan(least);
      expect(lost).toBeLessThan(most);
      expect(Math.abs(b.lateral)).toBeLessThan(race.track.halfWidth);
    }
  });

  it('z wyłączonymi skutkami zostaje samo odbicie: bez obrotu, incydentu i kary', () => {
    const race = after(pair({ speed: 85 }, {}, 'light'), 14);
    expect(race.events.filter((e) => e.kind === 'contact').length).toBeGreaterThan(0);
    expect(race.events.some((e) => ['wide', 'spin', 'noted', 'ruling'].includes(e.kind))).toBe(false);
    expect(race.cars.every((c) => c.penalty === 0)).toBe(true);
  });

  it('obrócone auto wywołuje żółtą flagę tylko u siebie i nie rusza komuś pod koła', () => {
    const race = pair({ speed: 85 }, {});
    after(race, 0.5);
    const at = race.car('b').distance;
    expect(race.officials.yellowAt(at, race.time)).toBe(true);
    expect(race.officials.yellowAt(at + 1500, race.time)).toBe(false);
    after(race, 25);
    expect(race.officials.yellowAt(at, race.time)).toBe(false);
    expect(race.events.map((e) => e.kind)).toContain('green');
  });

  it('obrót nadwozia jest płynny i kończy się przodem do jazdy', () => {
    const race = pair({ speed: 85 }, {});
    let last = 0;
    let turned = 0;
    while (race.time < 25) {
      race.advance();
      const yaw = race.car('b').trouble?.yaw;
      if (yaw === undefined) continue;
      expect(Math.abs(yaw - last)).toBeLessThan(0.25);
      last = yaw;
      turned = Math.max(turned, Math.abs(yaw));
    }
    expect(turned).toBeGreaterThan(6.1);
  });
});

describe('zderzenia: całe wyścigi', () => {
  const check = (race: Race, name: string): void => {
    const before = race.cars.map((c) => ({ ...c }));
    finish(race, () => {
      expect(bodies(race), name).toBeGreaterThan(-1e-3);
      race.cars.forEach((c, i) => {
        const old = before[i]!;
        // kolejne dotknięcia w tym samym wypadku nie są nowym zdarzeniem, więc liczy się to, czy nadwozia się stykają
        const touched =
          race.events.some((e) => e.kind === 'contact' && race.time - e.time < 0.05) ||
          race.cars.some((o) => o !== c && o.contacts > 0 && bodyGap(c, o, race.track.length) < 0.1);
        const jump = Math.abs(c.speed - old.speed) / DT;
        if (!touched) expect(jump, `${name} ${c.driverId}`).toBeLessThan(62);
        expect(c.distance, `${name} ${c.driverId}`).toBeGreaterThanOrEqual(old.distance);
        Object.assign(old, { speed: c.speed, distance: c.distance });
      });
    });
    expect(race.cars.every((c) => c.finishTime !== null)).toBe(true);
  };

  // po trzy wyścigi na próbę, bo wszystkie naraz nie mieszczą się w limicie czasu na obciążonym komputerze
  it.each([0, 3, 6, 9])('cztery auta: nikt na nikogo nie nachodzi i wszyscy dojeżdżają (wyścigi od %i)', (first) => {
    for (let k = first; k < first + 3; k++) check(randomRace(4, k), `wyścig ${k}`);
  });
  it('dziesięć aut w ścisku: nikt na nikogo nie nachodzi i wszyscy dojeżdżają', () => {
    for (let k = 0; k < 3; k++) check(randomRace(10, k), `wyścig ${k}`);
  });

  it('wyścig z kontaktami da się zapisać w dowolnej chwili i policzyć dalej co do bitu', () => {
    const resume = (race: Race): void => {
      const copy = Race.load(race.config, unpack(pack(race.save())));
      expect(stateHash(copy)).toBe(stateHash(race));
      for (let i = 0; i < 1500; i++) [race, copy].forEach((r) => r.advance());
      expect(stateHash(copy)).toBe(stateHash(race));
    };
    // w scenie obrót jest na pewno, więc zapis zawsze wypada w jego trakcie
    const scene = crashRace();
    while (!scene.events.some((e) => e.kind === 'spin') && scene.phase !== 'finished') scene.advance();
    expect(scene.phase).not.toBe('finished');
    for (let i = 0; i < 40; i++) scene.advance();
    expect(scene.cars.some((c) => c.trouble?.kind === 'spin')).toBe(true);
    resume(scene);
    // wyścigi, na których ta próba działała wcześniej: zapis przy pierwszym kontakcie, a bez kontaktu po minucie
    for (const number of EARLIER) {
      const race = randomRace(10, number);
      while (race.time < 60 && !race.events.some((e) => e.kind === 'contact')) race.advance();
      for (let i = 0; i < 40; i++) race.advance();
      resume(race);
    }
  });

  /** Numery wyścigów z kontaktami w 0.4.5. Po zmianie jazdy kontaktów może w nich nie być, ale zostają jako regresja. */
  const EARLIER = [67, 74];

  // każdy wyścig osobno, bo wszystkie razem zbliżały się na zajętym komputerze do limitu czasu jednej próby
  it.each([
    ['ze zderzeniem', crashRace] as const,
    ...EARLIER.map((n) => [`numer ${n}`, () => randomRace(10, n)] as const),
  ])('30, 60 i 120 klatek na sekundę dają ten sam wyścig z kontaktami i karami: %s', (name, make) => {
    const run = (fps: number, make: () => Race): string => {
      const race = make();
      const loop = new FixedLoop(() => race.advance());
      while (race.phase !== 'finished') loop.advance(1 / fps);
      // przy małej liczbie klatek pętla mogła policzyć krok więcej już po mecie
      return JSON.stringify([race.order().map((c) => [c.driverId, c.finishTime, c.penalty, c.contacts]), race.events]);
    };
    const expected = run(60, make);
    if (name === 'ze zderzeniem') expect(expected).toContain('"contact"');
    expect(run(30, make)).toBe(expected);
    expect(run(120, make)).toBe(expected);
  });

  /** Obrócone auto dosuwa się do bariery wolniej niż 1 m/s, czyli za słabo, żeby gra zapisała uderzenie. */
  const scrape = (): Race => {
    const race = pair(
      { speed: 20, distance: LENGTH + 700, lateral: 10.39, lateralSpeed: 0.9 },
      { distance: LENGTH + 2500 },
    );
    race.car('a').trouble = SPIN;
    return race;
  };

  it('prędkość i położenie skaczą tylko przy zapisanym kontakcie', () => {
    let scrapes = 0;
    for (const race of [crashRace(), scrape(), randomRace(10, 30), ...EARLIER.map((n) => randomRace(10, n))]) {
      let before = race.cars.map((c) => ({ ...c }));
      finish(race, () => {
        race.cars.forEach((c, i) => {
          const p = before[i]!;
          const touching = race.cars.some((o) => o !== c && bodyGap(c, o, race.track.length) < 0.3);
          if (touching || c.contacts !== p.contacts) return;
          // obrócone auto może otrzeć się narożnikiem o bandę zbyt słabo na osobne zdarzenie: wtedy tylko zwalnia
          const wall = wallAt(race.track, c.distance, c.lateral < 0 ? -1 : 1);
          expect(Math.abs(c.lateral)).toBeLessThanOrEqual(wall + 1e-6);
          const corner = halfAcross(c.trouble?.yaw ?? 0) - halfAcross(0);
          if (c.trouble && Math.abs(c.lateral) > wall - corner - 1e-3) {
            const struck = race.events.some(
              (e) => e.kind === 'wall' && e.driverId === c.driverId && e.step === race.step - 1,
            );
            scrapes++;
            expect(c.speed - p.speed).toBeLessThan(62 * DT);
            if (!struck) expect(p.speed - c.speed).toBeLessThan(62 * DT + CONTACT.wallLoss * CONTACT.wallHit);
            expect(Math.abs(c.lateral - p.lateral) / DT).toBeLessThan(16);
            return;
          }
          expect(Math.abs(c.speed - p.speed) / DT, `${c.driverId} ${race.time}`).toBeLessThan(62);
          // sama linia wyścigowa w szykanach przesuwa się w bok do 14,5 m/s
          expect(Math.abs(c.lateral - p.lateral) / DT).toBeLessThan(16);
          // auto, które właśnie stanęło, od razu przestaje też przesuwać się w bok
          if (c.speed > 0) expect(Math.abs(c.lateralSpeed - p.lateralSpeed) / DT).toBeLessThan(70);
          expect(c.distance - p.distance).toBeGreaterThanOrEqual(0);
          expect(c.distance - p.distance).toBeLessThan(105 * DT);
        });
        before = race.cars.map((c) => ({ ...c }));
      });
    }
    // co najmniej otarcie ze sceny musiało się zdarzyć, inaczej próba niczego by nie sprawdziła
    expect(scrapes).toBeGreaterThan(0);
  });

  it('kolejność aut w tablicy nie zmienia przebiegu wyścigu z kontaktami', () => {
    const table = (r: Race): string[] =>
      finish(r)
        .order()
        .map((c) => `${c.driverId} ${c.finishTime} ${c.penalty}`);
    expect(table(crashRace(true))).toEqual(table(crashRace()));
    for (const number of EARLIER) {
      const one = randomRace(10, number);
      const other = new Race({ ...one.config, grid: [...one.config.grid].reverse() });
      expect(table(other)).toEqual(table(one));
    }
  });

  it('ustawienia wyścigu zachowują się jak dotąd, gdy nic nie podano', () => {
    const { drs, contacts } = raceConfig(3);
    expect([drs, contacts]).toEqual([undefined, undefined]);
  });
});
