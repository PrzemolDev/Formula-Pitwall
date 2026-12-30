import { describe, expect, it } from 'vitest';
import { crowdFacts } from '../src/app/crowd-facts.ts';
import { audience, fansOf } from '../src/render/life/fans.ts';
import { Beat, Pace } from '../src/render/life/pace.ts';
import { fights, heardCheers, hushAt, type SeenCar } from '../src/render/life/pulse.ts';
import type { CrowdStand } from '../src/render/scene/seats.ts';
import { NO_FLAGS, signalsAt, SIGNALS } from '../src/render/trackside/signals.ts';
import { SIGHT, Watchers, type Watcher } from '../src/render/trackside/watchers.ts';
import { DT } from '../src/sim/params.ts';
import { LIGHTS_OUT_STEP, Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack, mod, TRACKS } from '../src/sim/track.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import { buildTrackside } from '../tools/otoczenie/bez-ekranu.ts';
import { loop } from './petla.ts';

const CLOCK = LIGHTS_OUT_STEP * DT;
const car = (id: string, distance: number, more: Partial<SeenCar> = {}): SeenCar => ({
  ...{ id, distance, x: distance, z: 0, racing: true, onTrack: true },
  ...more,
});

describe('na co reaguje publiczność', () => {
  it('wstaje przy walce koło w koło, a przy samotnym aucie i dublowaniu siedzi', () => {
    expect(fights([car('a', 1000), car('b', 996)], 5000)).toEqual([{ s: 998, weight: 1 }]);
    expect(fights([car('a', 1000), car('b', 960)], 5000)).toEqual([]);
    // dublowany jest obok na jezdni, ale o całe okrążenie z tyłu
    expect(fights([car('a', 6000), car('b', 998)], 5000)).toEqual([]);
    expect(fights([car('a', 1000), car('b', 996, { racing: false })], 5000)).toEqual([]);
  });

  /** Wyścig z podstawionym zapisem zdarzeń: samo wyprzedzenie, boksy, wypadek. */
  const withEvents = (events: ReadonlyArray<Partial<RaceEvent> & Pick<RaceEvent, 'kind' | 'time'>>): Race => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 3 }, 1));
    race.events.push(...events.map((e) => ({ driverId: 'prz', rivalId: 'fer', lead: 0, ...e }) as RaceEvent));
    return race;
  };
  const cheersAt = (race: Race): number[] => crowdFacts(race).cheers.map((c) => c.at - CLOCK);

  it('wiwatuje po potwierdzonym wyprzedzeniu, a nie po zmianie kolejności w boksach', () => {
    expect(cheersAt(withEvents([{ kind: 'pass', time: 60 }]))).toEqual([60]);
    expect(
      cheersAt(withEvents([{ kind: 'pit-in', time: 60 } as never, { kind: 'pit-out', time: 85 } as never])),
    ).toEqual([]);
  });
  it('robi przerwę między owacjami i nie cieszy się z cudzych kłopotów ani w neutralizacji', () => {
    expect(cheersAt(withEvents([60, 63, 70].map((time) => ({ kind: 'pass', time }))))).toEqual([60, 70]);
    expect(
      cheersAt(
        withEvents([
          { kind: 'spin', time: 58, driverId: 'fer' },
          { kind: 'pass', time: 60 },
        ]),
      ),
    ).toEqual([]);
    const caution = withEvents([
      { kind: 'vsc', time: 50 },
      { kind: 'pass', time: 60 },
    ]);
    expect(cheersAt(caution)).toEqual([]);
    expect(hushAt(crowdFacts(caution).hush, 70 + CLOCK)).toBe(1);
    expect(hushAt(crowdFacts(caution).hush, 40 + CLOCK)).toBe(0);
  });
  it('po powrocie do gry i przewinięciu nie dogrywa dawnych owacji', () => {
    const { cheers } = crowdFacts(withEvents([{ kind: 'pass', time: 60 }]));
    expect(heardCheers(cheers, 59 + CLOCK, 4)).toEqual([]);
    expect(heardCheers(cheers, 61 + CLOCK, 4)).toHaveLength(1);
    expect(heardCheers(cheers, 200 + CLOCK, 4)).toEqual([]);
  });
  it('prawdziwy wyścig: owacje tylko tam, gdzie zapisano wyprzedzenie albo metę', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 3 }, 7));
    while (!race.over && race.step < 60 * 60 * 12) race.advance();
    const real = [
      ...race.events.filter((e) => e.kind === 'pass').map((e) => e.time),
      ...race.cars.flatMap((c) => c.finishTime ?? []),
    ];
    const at = cheersAt(race);
    expect(at.length).toBeGreaterThan(0);
    for (const t of at) expect(Math.min(...real.map((r) => Math.abs(r - t)))).toBeLessThan(1e-6);
  });
});

describe('kibice na trybunach', () => {
  const track = getTrack('monza');
  const { path } = buildTrackside(track);
  const rows = Array.from({ length: 8 }, (_, k) => ({
    a: [0, 2 + k * 0.5, k] as const,
    b: [60, 2 + k * 0.5, k] as const,
    aisles: [0.5],
  }));
  const stand = { id: 'trybuna-A', side: 1, s: [100, 160], rows, face: [0, -1], roof: false } as unknown as CrowdStand;
  const people = (fill?: Record<string, number>, list = [stand]) =>
    fansOf(path, list, 0.42, fill).flatMap((b) => b.fans.map((f) => ({ ...f, stand: b.stand })));

  it('siedzą w rzędach, omijają przejście i zostawiają wolne miejsca', () => {
    const all = people();
    const places = 8 * Math.floor(60 / 0.6);
    expect(all.length).toBeGreaterThan(places * 0.6);
    expect(all.length).toBeLessThan(places);
    for (const f of all) {
      expect((f.y - 0.42 - 2) * 2).toBeCloseTo(Math.round((f.y - 0.42 - 2) * 2), 5);
      expect(Math.abs(f.x - 30)).toBeGreaterThan(0.4);
    }
    expect(new Set(all.map((f) => f.shirt)).size).toBeGreaterThan(8);
  });
  it('nie zmieniają się, gdy dojdzie inna trybuna, i nie powtarzają układu rzędów', () => {
    const more = people(undefined, [{ ...stand, id: 'trybuna-B' }, stand]).filter((f) => f.stand === 'trybuna-A');
    expect(more).toEqual(people());
    const row = (k: number): string =>
      people()
        .filter((f) => Math.abs(f.z - k) < 0.4)
        .map((f) => Math.round(f.x * 2))
        .join();
    expect(new Set([0, 1, 2, 3, 4].map(row)).size).toBe(5);
  });
  it('plan toru może opróżnić trybunę, a kontrola podaje powód', () => {
    const fill = { 'trybuna-A': 0, 'trybuna-literowka': 1 };
    expect(people(fill)).toEqual([]);
    expect(audience([stand], fansOf(path, [stand], 0.42, fill), fill).map((a) => a.reason)).toEqual([
      'pusta według planu toru',
      'plan toru podaje trybunę, której nie ma',
    ]);
    expect(people({ 'trybuna-A': 0.4 }).length).toBeLessThan(people().length * 0.7);
  });
  it('bez trybun nie ma publiczności', () => {
    expect(fansOf(path, [], 0.42)).toEqual([]);
  });
});

describe('kto za kim patrzy', () => {
  /** Osoba przy prostej wzdłuż osi x, patrząca na nadjeżdżające auta. */
  const one: Watcher = { s: 500, x: 500, z: 10, rest: Math.PI, reach: 2, speed: 3 };
  const run = (w: Watchers, from: number, to: number, cars: (t: number) => SeenCar[]): number => {
    for (let t = from; t <= to + 1e-9; t += 1 / 60) w.update(t, cars(t));
    return w.turns[0]!;
  };

  it('śledzi płynnie, a po odjeździe aut wraca powoli', () => {
    const w = new Watchers([one], 5000);
    const drive = (t: number): SeenCar[] => [car('a', 420 + 50 * t)];
    let before = 0;
    let most = 0;
    for (let t = 0; t < 1.6; t += 1 / 60) {
      w.update(t, drive(t));
      if (t > 0) most = Math.max(most, Math.abs(w.turns[0]! - before));
      before = w.turns[0]!;
    }
    expect(Math.abs(before)).toBeGreaterThan(0.3);
    expect(most).toBeLessThanOrEqual(3 / 60 + 1e-6);
    const held = run(w, 1.6, 2.4, () => []);
    expect(held).toBeCloseTo(before, 1);
    expect(Math.abs(run(w, 2.4, 14, () => []))).toBeLessThan(0.02);
  });
  it('skok w czasie daje ten sam obraz co zwykły przebieg', () => {
    const drive = (t: number): SeenCar[] => [car('a', 420 + 8 * t), car('b', 412 + 8 * t)];
    const steady = new Watchers([one], 5000);
    const jumped = new Watchers([one], 5000);
    const usual = run(steady, 0, 6, drive);
    jumped.update(1, drive(1));
    jumped.update(6, drive(6));
    expect(jumped.turns[0]).toBeCloseTo(usual, 1);
  });
  it('przy dwóch nitkach obok siebie nie patrzy przez mur na drugą', () => {
    // auto na drugiej nitce jest 20 m dalej, ale dojedzie tu dopiero za 700 m
    const w = new Watchers([one], 5000);
    expect(run(w, 0, 2, () => [car('a', 1200, { x: 500, z: 30 })])).toBe(0);
    expect(run(w, 2, 4, () => [car('b', 505, { onTrack: false })])).toBe(0);
    expect(SIGHT.city.coming).toBeLessThan(SIGHT.open.coming);
  });
  it('pauza i drobna poprawka z serwera niczego nie poruszają', () => {
    const beat = new Beat();
    expect(beat.next(5)).toEqual({ dt: 0, fresh: true });
    expect(beat.next(5)).toBeNull();
    expect(beat.next(4.98)).toBeNull();
    expect(beat.next(5.1)!.dt).toBeCloseTo(0.1);
    expect(beat.next(2)!.fresh).toBe(true);
    const pace = new Pace();
    expect([pace.now(9, 0.1, false), pace.now(9, 0.1, true), pace.now(9, 0.1, true)]).toEqual([9, 9.1, 9.2]);
  });
});

describe('ludzie zza band', () => {
  const tracks = [...TRACKS.map(({ id }) => getTrack(id)), loop()];
  for (const track of tracks)
    it(`${track.id}: wszyscy stoją za bandą`, () => {
      const { path, trackside } = buildTrackside(track);
      const { workers } = trackside.posts.staff;
      expect(workers.length).toBeGreaterThan(10);
      for (const { role, s, at } of workers) {
        const [x, z] = [at.elements[12]!, at.elements[14]!];
        const side = trackside.list.objects.find((o) => o.s === s)!.side;
        const near = [-3, -2, -1, 0, 1, 2, 3].map((d) => {
          const p = path.at(s + d);
          return side * ((x - p.x) * -p.tz + (z - p.z) * p.tx);
        });
        const wall = Math.min(...[-2, 0, 2].map((d) => path.BD![side > 0 ? 1 : 0][path.idx(s + d)[0]]!));
        expect(Math.max(...near), `${role} ${Math.round(s)} m`).toBeGreaterThan(Math.min(wall, 40) - 0.2);
      }
      trackside.dispose();
    });

  it('sygnał jest ważny od razu, ręka dochodzi do góry chwilę później, a stary kolor nie zostaje', () => {
    const track = getTrack('monza');
    const { trackside } = buildTrackside(track);
    const { posts } = trackside;
    const flags = { ...NO_FLAGS, length: track.length, time: 100, yellow: [0, 0, 0, 0, 0, 0, 0, 0].map(() => -99) };
    const show = (more: object, time: number, calm = false) => {
      const all = signalsAt(posts.places, { ...flags, ...more });
      posts.set(all, [], time, calm, 1);
      all.forEach((signal, i) => expect(posts.shown(i).signal).toBe(signal));
      return posts.shown(3).raised;
    };
    expect(show({}, 10)).toBe(0);
    for (const kind of ['yellow', 'red', 'sc', 'vsc', 'green'] as const) {
      const on = kind === 'yellow' ? { yellow: flags.yellow.map(() => 999) } : { [kind]: true };
      const start = 20 + SIGNALS.indexOf(kind) * 10;
      show({}, start);
      const first = show(on, start + 1 / 60);
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThan(0.1);
      for (let k = 2; k < 25; k++) show(on, start + k / 60);
      expect(posts.shown(3).raised).toBe(1);
      show({}, start + 25 / 60);
      expect(posts.shown(3).signal).toBe('off');
    }
    // po przewinięciu i przy ograniczonym ruchu flaga jest od razu w górze
    expect(show({ red: true }, 500)).toBe(1);
    expect(show({}, 500.1, true)).toBe(0);
    trackside.dispose();
  });
  it('flagi zgadzają się z panelami także przez linię mety', () => {
    const track = getTrack('monza');
    const { trackside } = buildTrackside(track);
    const n = 20;
    const yellow = Array.from({ length: n }, (_, k) => (k === 0 ? 999 : -99));
    const facts = { ...NO_FLAGS, length: track.length, time: 100, yellow };
    for (const places of [trackside.posts.places, trackside['panels'].places]) {
      const lit = places.filter((_, i) => signalsAt(places, facts)[i] === 'yellow').map((p) => p.s);
      // odcinek za metą ma dojazd sprzed mety, więc ostrzeżenie zaczyna się przed linią
      expect(lit.some((s) => s < track.length / n)).toBe(true);
      expect(lit.some((s) => s > track.length - 500)).toBe(true);
      expect(lit.every((s) => mod(s + 600, track.length) < 600 + track.length / n)).toBe(true);
    }
    trackside.dispose();
  });
});
