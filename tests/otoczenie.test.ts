import { describe, expect, it } from 'vitest';
import { tracksideFacts } from '../src/app/trackside.ts';
import { peopleFrom } from '../src/app/people.ts';
import { pageOf } from '../src/render/trackside/screens.ts';
import { GREEN_TIME, NO_FLAGS, signalsAt, type FlagFacts } from '../src/render/trackside/signals.ts';
import { automaticPlan, clearings, placed, planFor } from '../src/render/trackside/places.ts';
import { GAME } from '../src/rules/fia2025.ts';
import type { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { getTrack, mod, TRACKS } from '../src/sim/track.ts';
import { spinRace } from '../tools/sceny.ts';
import { finish, fullRace } from './helpers.ts';

const people = peopleFrom();
const facts = (race: Race) => tracksideFacts(race, people, 'prz');
const sectorsOf = (length: number): number => Math.round(length / GAME.flagSector);

describe('panele i flagi pokazują stan wyścigu', () => {
  for (const { id } of TRACKS) {
    const track = getTrack(id);
    const places = [...planFor(track).lights].sort((a, b) => a.s - b.s);
    const n = sectorsOf(track.length);
    const each = track.length / n;
    const flags = (lit: readonly number[], time = 100): FlagFacts => ({
      ...NO_FLAGS,
      length: track.length,
      time,
      yellow: Array.from({ length: n }, (_, k) => (lit.includes(k) ? 105 : -1000)),
    });

    it(`${id}: żółta świeci w całym zagrożonym odcinku i na panelu przed nim, także przez linię mety`, () => {
      for (let k = 0; k < n; k++) {
        const signals = signalsAt(places, flags([k]));
        const start = k * each - GAME.flagWarning;
        places.forEach(({ s }, i) => {
          if (mod(s - start, track.length) < each + GAME.flagWarning) expect(signals[i], `${k}/${s}`).toBe('yellow');
        });
        // kierowca mija co najmniej jeden zapalony panel, zanim zacznie się ostrzegany odcinek
        const before = places.filter((_, i) => signals[i] === 'yellow').map(({ s }) => mod(start - s, track.length));
        expect(Math.min(...before)).toBeLessThan(620);
        // za zagrożeniem jest dokładnie jeden zielony panel, a reszta toru jest ciemna
        expect(signals.filter((x) => x === 'green')).toHaveLength(1);
        const green = places[signals.indexOf('green')]!.s;
        expect(mod(green - (k + 1) * each, track.length)).toBeLessThan(620);
        expect(signals.filter((x) => x === 'off').length).toBeGreaterThan(places.length - 9);
      }
    });

    it(`${id}: po odwołaniu panele są chwilę zielone, a potem gasną`, () => {
      const lit = signalsAt(places, flags([3])).filter((s) => s === 'yellow').length;
      const cleared = signalsAt(places, flags([3], 105 + GREEN_TIME / 2));
      expect(cleared.filter((s) => s === 'green')).toHaveLength(lit);
      expect(new Set(signalsAt(places, flags([3], 105 + GREEN_TIME)))).toEqual(new Set(['off']));
    });

    it(`${id}: czerwona zajmuje wszystkie panele, a samochód bezpieczeństwa zostawia żółtą przy zdarzeniu`, () => {
      expect(new Set(signalsAt(places, { ...flags([2]), red: true }))).toEqual(new Set(['red']));
      expect(new Set(signalsAt(places, { ...flags([2]), sc: true }))).toEqual(new Set(['sc', 'yellow']));
      expect(new Set(signalsAt(places, { ...flags([]), vsc: true }))).toEqual(new Set(['vsc']));
    });

    it(`${id}: plan mieści się na torze, nazwy się nie powtarzają i każdy obiekt da się wyłączyć osobno`, () => {
      const plan = planFor(track);
      const all = [plan.lights, plan.posts, plan.screens, plan.cameras, plan.photographers, plan.towers].flat();
      for (const { s } of all) expect(s >= 0 && s < track.length).toBe(true);
      expect(new Set(plan.posts.map((p) => p.name)).size).toBe(plan.posts.length);
      const [first] = plan.lights;
      expect(placed({ ...plan, off: ['panel-1'] }, 'panel-1', first!)).toBeNull();
      expect(placed({ ...plan, fix: { 'panel-1': { up: 2 } } }, 'panel-1', first!)).toEqual({ ...first, up: 2 });
      expect(clearings(track).every((c) => c.every(Number.isFinite))).toBe(true);
    });

    it(`${id}: tor bez własnego planu też dostaje panele wystarczająco gęsto`, () => {
      const { lights } = automaticPlan(track);
      lights.forEach((p, i) => expect(mod(lights[(i + 1) % lights.length]!.s - p.s, track.length)).toBeLessThan(270));
    });
  }
});

describe('telebimy opowiadają ten sam wyścig', () => {
  it('odliczanie, wyścig, zmiana pozycji i wyniki idą po sobie, a odczyt niczego nie zmienia w wyścigu', () => {
    const watched = fullRace(2);
    const seen = new Set<string>();
    finish(watched, () => {
      if (watched.step % 6) return;
      const f = facts(watched);
      seen.add(pageOf(f));
      expect(f.lights).toBe(watched.lights);
      expect(f.order.map((e) => e.id)).toEqual(watched.order().map((c) => c.driverId));
      if (f.fight) expect(f.order[f.fight.position]!.id).toBe(f.fight.behind);
      if (f.swap) expect(f.order[f.swap.position - 1]!.id).toBe(f.swap.winner);
    });
    for (const page of ['lights', 'race', 'map', 'fight', 'swap', 'result']) expect([...seen]).toContain(page);
    expect(stateHash(watched)).toBe(stateHash(finish(fullRace(2))));
    // nowy wyścig zaczyna się bez śladu po poprzednim
    const again = facts(fullRace(2));
    expect(again).toMatchObject({ result: null, swap: null, incident: null, fight: null });
    expect(signalsAt(planFor(getTrack('monza')).lights, again.flags).every((s) => s === 'off')).toBe(true);
  });

  it('wyniki są wstępne, dopóki ktoś jedzie, a potem końcowe', () => {
    const race = fullRace(1);
    while (race.cars.every((c) => c.finishTime === null)) race.advance();
    expect(facts(race).result).toEqual({ provisional: true });
    finish(race);
    expect(facts(race).result).toEqual({ provisional: false });
  });

  it('po obrocie auta w Monako ekran i panele ostrzegają o tym samym miejscu, a potem wszystko gaśnie', () => {
    // obrót jest częścią sceny: od 0.4.7 kierowcy w Monako sami prawie nie wpadają w obrót
    const race = spinRace(raceConfig(3, 'close', 'monaco'), 1900);
    const places = [...planFor(race.track).lights].sort((a, b) => a.s - b.s);
    const yellow = (): number[] =>
      signalsAt(places, facts(race).flags).flatMap((s, i) => (s === 'yellow' ? [places[i]!.s] : []));
    const spin = () => race.events.find((e) => e.kind === 'spin');
    while (!(spin() && yellow().length) && race.phase !== 'finished') race.advance();
    const f = facts(race);
    expect(pageOf(f)).toBe('incident');
    expect(race.track.corners.map((c) => c.name)).toContain(f.incident!.corner);
    expect(f.incident!.cars).toContain(spin()!.driverId);
    // kto dopiero nadjeżdża, mija zapalony panel, zanim dojedzie do obróconego bolidu
    const spun = mod(race.car(spin()!.driverId).distance, race.track.length);
    expect(yellow().some((s) => s < spun - 100)).toBe(true);
    const since = race.time;
    while (yellow().length) race.advance();
    expect(race.time - since).toBeLessThan(20);
    const until = race.time + GREEN_TIME + 0.1;
    while (race.time < until) race.advance();
    expect(signalsAt(places, facts(race).flags).every((s) => s === 'off')).toBe(true);
  });
});
