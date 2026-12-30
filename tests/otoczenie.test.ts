import { describe, expect, it } from 'vitest';
import { tracksideFacts } from '../src/app/trackside.ts';
import { peopleFrom } from '../src/app/people.ts';
import { pageOf } from '../src/render/trackside/screens.ts';
import { zonesOf } from '../src/render/scene/boards.ts';
import { GREEN_TIME, NO_FLAGS, signalsAt, type FlagFacts } from '../src/render/trackside/signals.ts';
import { problems } from '../src/render/trackside/check.ts';
import { houseAt } from '../src/render/trackside/houses.ts';
import { besideHouse, clearings, objectsOf } from '../src/render/trackside/objects.ts';
import { scenePath } from '../src/render/scene/path.ts';
import { automaticPlan, planFor } from '../src/render/trackside/places.ts';
import { GAME } from '../src/rules/fia2025.ts';
import type { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { getTrack, mod, TRACKS } from '../src/sim/track.ts';
import { buildTrackside } from '../tools/otoczenie/bez-ekranu.ts';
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
      const { objects, wrong } = objectsOf(track, { lane: pitLane(track) });
      // literówka w nazwie poprawki albo przesunięta liczba metrów zostałaby niezauważona
      expect(wrong).toEqual([]);
      expect(new Set(objects.map((o) => o.id)).size).toBe(objects.length);
      for (const { id } of objects)
        expect(objectsOf(track, { plan: { ...plan, off: [...plan.off, id] } }).objects.map((o) => o.id)).not.toContain(
          id,
        );
      expect(clearings(track).every((c) => c.every(Number.isFinite))).toBe(true);
    });

    it(`${id}: znaki mówią to samo co wyścig: liczby do skrętu, strefy DRS, sektory i meta`, () => {
      const { objects } = objectsOf(track, { lane: pitLane(track) });
      const at = (kind: string) => objects.filter((o) => o.kind === kind);
      const turns = zonesOf(track).map((z) => z.turnIn);
      for (const b of at('tablica'))
        expect(Math.min(...turns.map((s) => mod(s - b.s, track.length))), b.id).toBeCloseTo(Number(b.text), 5);
      expect(at('drs-pomiar').map((o) => o.s)).toEqual(track.drs.map((z) => z.detection));
      expect(at('drs-strefa').map((o) => o.s)).toEqual(track.drs.flatMap((z) => [z.activation, z.activation]));
      for (const side of [-1, 1])
        expect(
          at('sektor')
            .filter((o) => o.side === side)
            .map((o) => [o.text, o.s]),
        ).toEqual(track.sectorEnds.map((s, i) => [`S${i + 2}`, s]));
      expect(at('meta').map((o) => o.side)).toEqual([-1, 1]);
      for (const o of at('meta')) expect(o.s).toBeLessThan(1);
    });

    it(`${id}: żaden znak nie wystaje nad jezdnię i każdy ma na czym stać`, () => {
      const { trackside, notes } = buildTrackside(track);
      expect(notes.filter((n) => n.kind !== 'tłok' && n.kind !== 'widok')).toEqual([]);
      // panele, tablice i ekrany z listy naprawdę powstały
      const built = new Set(trackside.spots.map((x) => x.id));
      for (const o of trackside.list.objects)
        if (/^(tablica|drs|sektor|meta|panel|telebim|wieza)/.test(o.kind)) expect(built.has(o.id), o.id).toBe(true);
      trackside.dispose();
    });

    it(`${id}: tor bez własnego planu też dostaje panele wystarczająco gęsto`, () => {
      const { lights } = automaticPlan(track);
      lights.forEach((p, i) => expect(mod(lights[(i + 1) % lights.length]!.s - p.s, track.length)).toBeLessThan(270));
    });
  }
});

describe('znaki w mieście stoją przed domami, a nie w nich', () => {
  const track = getTrack('monaco');
  const { list, spots } = buildTrackside(track).trackside;
  const outer = ({ s, side, face }: (typeof spots)[number]): number => {
    const i = Math.round(s / track.ds) % track.n;
    const [x, z, tx, tz] = [track.x[i]!, track.z[i]!, track.tx[i]!, track.tz[i]!];
    return Math.max(...face.map(([u, , v]) => ((v - z) * tx - (u - x) * tz) * side));
  };

  it('tablice przed Sainte-Dévote i Mirabeau mieszczą się między ścianą a jezdnią, z zachowaną wielkością liczb', () => {
    for (const id of ['tablica-50-sainte-devote', 'tablica-100-mirabeau', 'tablica-50-mirabeau']) {
      const spot = spots.find((x) => x.id === id)!;
      const house = houseAt(track, spot.s, spot.side);
      expect(house, `${id}: dom stoi tuż za bandą`).toBeLessThan(10);
      expect(outer(spot), id).toBeLessThan(house);
      const [a, b] = [spot.face[0]!, spot.face[1]!];
      expect(Math.hypot(a[0] - b[0], a[2] - b[2]), id).toBeGreaterThan(2.3);
    }
  });

  it('budki, kamery i wozy za bandą mają wolne miejsce albo przesunęły się do najbliższej luki', () => {
    const plan = planFor(track);
    const moved = list.objects
      .filter((o) => o.kind === 'posterunek')
      .map((o) => {
        const was = plan.fix[o.id]?.s ?? plan.posts.find((p) => o.id === `posterunek-${p.name}`)!.s;
        const d = mod(o.s - was, track.length);
        return Math.min(d, track.length - d);
      });
    expect(Math.max(...moved)).toBeGreaterThan(0);
    expect(Math.max(...moved)).toBeLessThanOrEqual(30);
    for (const o of list.objects) expect(besideHouse(track, o, o.s), o.id).toBe(true);
  });

  it('kontrola widzi znak w ścianie: bez odsunięcia tablica 100 przed Mirabeau wchodziła w dom', () => {
    const path = scenePath(track);
    const spot = spots.find((x) => x.id === 'tablica-100-mirabeau')!;
    const p = path.at(spot.s);
    const face = spot.face.map(([x, y, z]) => [x - p.tz * spot.side, y, z + p.tx * spot.side] as const);
    const notes = problems(track, path, { ...list, objects: [] }, [{ ...spot, face }]);
    expect(notes.map((n) => n.kind)).toContain('ściana');
  });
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

  it('tablice DRS są przekreślone, gdy dyrekcja wyłączy DRS albo wyścig jest zneutralizowany', () => {
    const race = fullRace(2);
    while (race.phase !== 'racing') race.advance();
    expect(facts(race).drsClosed).toBe(false);
    race.submit({ type: 'direction', step: race.step, driverId: 'prz', drsEnabled: false });
    race.advance();
    expect(facts(race).drsClosed).toBe(true);
    race.submit({ type: 'direction', step: race.step, driverId: 'prz', drsEnabled: true });
    race.advance();
    expect(facts(race).drsClosed).toBe(false);
    race.drs.state.neutral = true;
    expect(facts(race).drsClosed).toBe(true);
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
    // ostrzeżenie zajmuje cały ekran i nie czeka na swoją kolej wśród wyników
    expect(pageOf(f)).toBe('safety');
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
