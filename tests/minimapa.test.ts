import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Game, Snapshot } from '../src/app/game.ts';
import { mapView, SectorLog } from '../src/app/map-view.ts';
import { peopleFrom } from '../src/app/people.ts';
import { tyreView } from '../src/app/tyres.ts';
import { pitView } from '../src/app/pit-view.ts';
import { GAME } from '../src/rules/fia2025.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { driver, raceConfig } from '../src/sim/setup.ts';
import { getTrack, mod } from '../src/sim/track.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { flagsOf, MapFrame, pieces, placeLabels, sectorAt, type Point } from '../src/ui/map/geometry.ts';
import { hintOf, type HintFacts } from '../src/ui/map/hint.ts';
import { TrackMap } from '../src/ui/TrackMap.tsx';
import { grid22 } from '../tools/stawka.ts';
import { fullRace, random } from './helpers.ts';

const ME = 'prz';
const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'] as const;
const race = (trackId: string, more: Partial<RaceConfig> = {}): Race =>
  new Race({ ...raceConfig(3), trackId, drs: 'on', ...more });
const until = (r: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (r.over) throw new Error('Wyścig skończył się wcześniej.');
    r.advance();
  }
  return r;
};
const yellowOf = (r: Race): Array<readonly [number, number]> => {
  const each = r.track.length / r.officials.sectors;
  return r.officials.state.yellow.flatMap((t, k) => (t > r.time ? [[k * each, (k + 1) * each] as const] : []));
};

/** Obraz mapy taki jak w grze, z prawdziwego wyścigu. Pozostałych pól obrazu mapa nie czyta. */
function draw(r: Race, log = new SectorLog()): string {
  const people = peopleFrom();
  const look = people[ME]!.look;
  const order = r.order();
  log.read(r.car(ME), 'test');
  const pit = pitView(r, ME, null, tyreView(r, ME, null));
  const s = {
    me: ME,
    people: Object.fromEntries(order.map((c) => [c.driverId, people[c.driverId] ?? { name: '', code: '', look }])),
    track: { name: r.track.name },
    yellow: yellowOf(r),
    drs: r.drsView(ME),
    map: mapView(r, ME, pit, log),
    pit,
    rows: order.map((c) => ({
      ...{ id: c.driverId, lap: c.lap, distance: c.distance, finishTime: c.finishTime, burst: false, out: c.out },
      inPit: c.pit ? (c.pit.phase === 'stop' ? 'stop' : 'lane') : null,
    })),
  };
  return renderToStaticMarkup(
    createElement(TrackMap, { game: { track: r.track } as Game, s: s as unknown as Snapshot }),
  );
}
const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0;

describe('geometria minimapy', () => {
  it('odcinek przez metę dzieli się na dwa kawałki o tej samej łącznej długości', () => {
    expect(pieces(1000, 100, 300)).toEqual([[100, 300]]);
    expect(pieces(1000, 900, 1150)).toEqual([
      [900, 1000],
      [0, 150],
    ]);
    expect(pieces(1000, -150, 50)).toEqual([
      [850, 1000],
      [0, 50],
    ]);
    // koniec dokładnie na linii nie zostawia pustego kawałka
    expect(pieces(1000, 900, 1000)).toEqual([[900, 1000]]);
  });

  it('strefy DRS: dwie na Monzy, jedna w Monako, a ta w Monako przechodzi przez metę', () => {
    const zones = (id: string) => race(id).drs.zones;
    expect(zones('monza')).toHaveLength(2);
    expect(zones('monaco')).toHaveLength(1);
    const [z] = zones('monaco');
    const L = getTrack('monaco').length;
    expect(z!.activation).toBeGreaterThan(z!.end);
    const [before, after] = pieces(L, z!.activation, z!.end);
    expect(before![1]).toBe(L);
    expect(after![0]).toBe(0);
    expect(before![1] - before![0] + after![1]).toBeCloseTo(mod(z!.end - z!.activation, L), 6);
  });

  it.each(TRACKS)(
    '%s: cały tor mieści się w panelu, a próbki są gęste na długim i rzadkie na krótkim odcinku',
    (id) => {
      const track = getTrack(id);
      for (const [w, h] of [
        [290, 164],
        [138, 74],
        [430, 250],
      ] as const) {
        const frame = new MapFrame(track, w, h, 15);
        const all = frame.run(0, track.length);
        for (const [x, y] of all) {
          expect(x).toBeGreaterThanOrEqual(14);
          expect(x).toBeLessThanOrEqual(w - 14);
          expect(y).toBeGreaterThanOrEqual(14);
          expect(y).toBeLessThanOrEqual(h - 14);
        }
        const step = (p: Point[]): number =>
          Math.max(...p.slice(1).map((b, i) => Math.hypot(b[0] - p[i]![0], b[1] - p[i]![1])));
        expect(step(all)).toBeLessThan(2.1);
        // Spielberg jest krótki i na najmniejszym panelu ma mniej punktów, choć leżą równie gęsto
        expect(all.length).toBeGreaterThan(id === 'spielberg' ? 75 : 80);
        expect(frame.run(0, 60).length).toBeLessThan(13);
      }
    },
  );

  it('żółta: sąsiednie odcinki łączą się także przez metę, dojazd jest objęty zakazem, znak stoi przy zagrożeniu', () => {
    const track = getTrack('monaco');
    const L = track.length;
    const flags = flagsOf(
      track,
      [
        [0, 400],
        [L - 400, L],
      ],
      GAME.flagWarning,
    );
    expect(flags).toHaveLength(1);
    expect(flags[0]!.to - flags[0]!.from).toBeCloseTo(800 + GAME.flagWarning, 6);
    expect(Math.min(flags[0]!.at, L - flags[0]!.at)).toBeCloseTo(0, 6);
    expect(
      flagsOf(
        track,
        [
          [0, 400],
          [1200, 1600],
        ],
        0,
      ).map((f) => f.sector),
    ).toEqual([0, 1]);
  });

  it.each(TRACKS)('%s: pogrubiony odcinek to dokładnie miejsca, w których sędziowie zakazują wyprzedzania', (id) => {
    const r = race(id);
    const { length } = r.track;
    for (const lit of [[0], [r.officials.sectors - 1, 0], [3, 4]]) {
      r.officials.state.yellow = r.officials.state.yellow.map((_, k) => (lit.includes(k) ? r.time + 9 : -1000));
      const drawn = flagsOf(r.track, yellowOf(r), GAME.flagWarning).flatMap((f) => pieces(length, f.from, f.to));
      for (let d = 0.5; d < length; d += 7)
        expect(drawn.some(([a, b]) => d >= a && d < b)).toBe(r.officials.yellowAt(d, r.time));
    }
  });

  it('w tłoku numery nie zachodzą na siebie, a najważniejszy ma pierwszeństwo', () => {
    const rnd = random(5);
    for (let n = 0; n < 200; n++) {
      const cars = Array.from({ length: 6 }, (_, i) => ({
        ...{ id: `${i}`, text: `${i}` },
        at: [100 + rnd() * 40, 80 + rnd() * 20] as const,
        normal: [0, 1] as const,
      }));
      const placed = placeLabels({ width: 290, height: 164 }, cars, []);
      expect(placed[0]!.id).toBe('0');
      placed.forEach((a, i) =>
        placed.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= 20 || Math.abs(a.y - b.y) >= 14).toBe(true)),
      );
    }
  });
});

describe('rysunek minimapy', () => {
  it.each(TRACKS)('%s: grubość nitki i wielkość znaczników są te same na każdym torze', (id) => {
    const html = draw(race(id));
    expect(html).toContain('stroke-width="8.5"');
    expect(count(html, /stroke-width="4\.5"/g)).toBe(3);
    expect(count(html, /class="dot[^"]*" r="3\.6"/g)).toBe(4);
  });

  it('własny grot jest zawsze ostatni, więc nic go nie zasłania', () => {
    const svg = draw(race('monza')).split('</svg>')[0]!;
    const last = svg.lastIndexOf('<path');
    expect(svg.slice(last)).toContain('class="me"');
    expect(svg.slice(last)).toContain(`data-car="${ME}"`);
  });

  it('start 22 aut: każde stoi w swoim prawdziwym miejscu', () => {
    const grid = grid22();
    grid[9] = { ...grid[9]!, driverId: ME };
    const r = race('monza', { grid });
    const html = draw(r);
    expect(count(html, /data-car=/g)).toBe(22);
    const frame = new MapFrame(r.track, 274, 150, 15);
    for (const c of r.cars) {
      const [x, y] = frame.at(c.distance);
      const found = new RegExp(`data-car="${c.driverId}"[^>]*translate\\(([-\\d.]+) ([-\\d.]+)\\)`).exec(html)!;
      expect(Math.abs(Number(found[1]) - x)).toBeLessThan(0.06);
      expect(Math.abs(Number(found[2]) - y)).toBeLessThan(0.06);
    }
  });

  it('partner z zespołu ma pierścień, rywale nie', () => {
    expect(draw(race('monza'))).not.toContain('class="partner"');
    // CO-OP jeszcze nie ma w grze, więc na chwilę sadzamy rywala w tym samym zespole
    const mate = driver('lem') as { team: number };
    const { team } = mate;
    mate.team = driver(ME).team;
    const html = draw(race('monza'));
    mate.team = team;
    expect(count(html, /class="partner"/g)).toBe(1);
    expect(html).toMatch(/data-car="lem"[^>]*><circle class="partner"/);
  });

  it('DRS wyłączony: nie ma stref ani odliczania do pomiaru', () => {
    expect(count(draw(race('monza')), /class="zone/g)).toBe(2);
    expect(count(draw(race('monaco')), /class="zone/g)).toBe(1);
    const off = draw(race('monza', { drs: 'off' }));
    expect(off).not.toContain('class="zone');
    expect(off).toContain('DRS wyłączony');
  });

  it.each(TRACKS)('%s: strefa przygasa dokładnie wtedy, gdy żółta flaga ją zamyka', (id) => {
    const r = race(id);
    for (let k = 0; k < r.officials.sectors; k++) {
      r.officials.state.yellow = r.officials.state.yellow.map((_, i) => (i === k ? r.time + 9 : -1000));
      const closed = r.drs.zones.filter((z) => r.officials.yellowBetween(z.activation, z.end, r.time)).length;
      const html = draw(r);
      expect(count(html, /class="zone detail shut"/g)).toBe(closed);
      expect(html).toContain(`Żółta · S${sectorAt(r.track, ((k + 0.5) * r.track.length) / r.officials.sectors) + 1}`);
      expect(count(html, /class="warn"/g)).toBe(1);
    }
    r.officials.state.yellow = r.officials.state.yellow.map(() => -1000);
    expect(draw(r)).not.toContain('Żółta');
  });

  it('prosty widok pokazuje samą nitkę i start', () => {
    const r = race('monza');
    const html = renderToStaticMarkup(
      createElement(TrackMap, { game: { track: r.track } as Game, s: {} as Snapshot, still: true }),
    );
    expect(html).toContain('class="road"');
    expect(html).not.toContain('data-car');
  });
});

describe('informacja pod mapą', () => {
  const r = race('monaco');
  const [z] = r.drs.zones;
  const L = r.track.length;
  const facts: HintFacts = {
    ...{
      neutral: null,
      length: L,
      distance: L * 2 + z!.detection - 180,
      lap: 3,
      finished: false,
      burst: false,
      out: false,
      inPit: null,
      flags: [],
    },
    ...{ zones: r.drs.zones, drs: { ...r.drsView(ME), status: 'outside', zone: null, gap: null } },
  };
  const say = (more: Partial<HintFacts>): string => hintOf({ ...facts, ...more }).text;
  const drs = (more: Partial<HintFacts['drs']>) => ({ drs: { ...facts.drs, zone: z!.name, ...more } });

  it('mówi to, co stan gry: odległość, zmierzony odstęp, otwarte skrzydło', () => {
    expect(say({})).toBe('Do pomiaru 180 m');
    // przed strefą jest tylko przyznany: dostępny dopiero wtedy, gdy wolno otworzyć skrzydło
    expect(say(drs({ status: 'ready', gap: 0.742 }))).toBe('0,74 s · DRS przyznany');
    expect(say(drs({ status: 'ready', now: true, gap: 0.742 }))).toBe('0,74 s · DRS dostępny');
    expect(say(drs({ status: 'open', gap: 0.742 }))).toBe('DRS aktywny');
    expect(say(drs({ status: 'far', gap: 1.31 }))).toBe('1,31 s · za daleko na DRS');
    expect(say(drs({ status: 'far', gap: null }))).toBe('Nikt z przodu');
    expect(say({ zones: [] })).toBe('DRS wyłączony');
    expect(say({ inPit: 'stop' })).toBe('Postój w boksie');
  });

  it('żółta flaga ma pierwszeństwo przed wszystkim', () => {
    const flags = flagsOf(r.track, [[1500, 1900]], GAME.flagWarning);
    expect(say({ flags, ...drs({ status: 'open' }) })).toBe('Żółta · S2');
    expect(say({ flags, finished: true })).toBe('Żółta · S2');
  });

  it('na 1. okrążeniu odlicza tylko do pomiaru, który da DRS na drugim', () => {
    const locked = { ...facts.drs, status: 'locked' as const };
    expect(say({ lap: 0, distance: -40, drs: locked })).toBe('DRS od 2. okr.');
    const monza = race('monza');
    const [first, second] = monza.drs.zones;
    const base = { length: monza.track.length, zones: monza.drs.zones, lap: 1, drs: locked };
    expect(say({ ...base, distance: first!.detection - 100 })).toBe('DRS od 2. okr.');
    expect(say({ ...base, distance: second!.detection - 100 })).toBe('Do pomiaru 100 m');
  });
});

describe('dane minimapy', () => {
  it('czasy sektorów sumują się do czasu okrążenia, a różnica liczy się do wcześniejszych okrążeń', () => {
    const r = fullRace(3);
    const log = new SectorLog();
    const seen: number[][] = [[], [], []];
    until(r, () => {
      log.read(r.car(ME), 'a');
      log.view().forEach(({ last }, k) => {
        if (last !== null && seen[k]!.at(-1) !== last) seen[k]!.push(last);
      });
      return r.car(ME).finishTime !== null;
    });
    log.read(r.car(ME), 'a');
    const view = log.view();
    expect(view[2].last).not.toBeNull();
    if (seen[2]!.at(-1) !== view[2].last) seen[2]!.push(view[2].last!);
    r.car(ME).lapTimes.forEach((time, k) => expect(seen[0]![k]! + seen[1]![k]! + seen[2]![k]!).toBeCloseTo(time, 9));
    expect(view[1].delta).toBeCloseTo(seen[1]![2]! - Math.min(seen[1]![0]!, seen[1]![1]!), 9);
    // nowy wyścig zaczyna od kresek
    log.read(new Race(raceConfig(3)).car(ME), 'b');
    expect(log.view()).toEqual([0, 1, 2].map(() => ({ last: null, delta: null })));
  });

  it.each(TRACKS)('%s: znak powrotu zgadza się z prawdziwym postojem', (id) => {
    const r = race(id, { laps: 4, grid: [{ driverId: ME, slot: 0, pace: 1, tempo: 'normal' }] });
    const log = new SectorLog();
    const back = (): number | null => mapView(r, ME, pitView(r, ME, null, tyreView(r, ME, null)), log).back;
    until(r, () => r.car(ME).lap === 2);
    r.submit({ type: 'pit', step: r.step, driverId: ME, compound: 'M', lap: 2 });
    const { lane } = r.pits!;
    const entry = 2 * r.track.length + lane.entry - r.track.length;
    until(r, () => r.car(ME).distance > entry - 60);
    const [before, from] = [back()!, r.time];
    // tuż przed zielonym światłem
    until(r, () => r.step > (r.car(ME).pit?.stop?.ready ?? Infinity) - 30);
    const [late, then] = [back()!, r.time];
    until(r, () => r.car(ME).pit === null);
    const [now, at] = [r.car(ME).distance, r.time];

    // drugie auto jedzie bez postoju i w chwili wjazdu jest dokładnie w miejscu znaku
    const shadow = race(id, { laps: 4, grid: [{ driverId: ME, slot: 0, pace: 1, tempo: 'normal' }] });
    until(shadow, () => shadow.car(ME).distance >= before);
    const shift = shadow.time - from;
    const seconds = (a: number, b: number): number => Math.abs(a - b) / shadow.car(ME).speed;
    until(shadow, () => shadow.time >= then + shift);
    expect(seconds(shadow.car(ME).distance, late)).toBeLessThan(1);
    until(shadow, () => shadow.time >= at + shift);
    expect(seconds(shadow.car(ME).distance, now)).toBeLessThan(1);
  });

  it('auto w alei jest na odnodze, a nie na torze', () => {
    const r = race('monza', { laps: 4 });
    until(r, () => r.car(ME).lap === 2);
    r.submit({ type: 'pit', step: r.step, driverId: ME, compound: 'M', lap: 2 });
    until(r, () => r.car(ME).pit?.phase === 'stop');
    const html = draw(r);
    const [, x, y] = /class="me"[^>]*translate\(([-\d.]+) ([-\d.]+)\)/.exec(html)!;
    const frame = new MapFrame(r.track, 274, 150, 15);
    const [tx, ty] = frame.at(r.car(ME).distance);
    expect(Math.hypot(Number(x) - tx, Number(y) - ty)).toBeGreaterThan(7);
    expect(html).toContain('Postój w boksie');
    expect(pitLane(r.track)).not.toBeNull();
  });

  it('odczyt i rysowanie mapy nie zmieniają wyścigu: skrót stanu jest ten sam w każdej sekundzie', () => {
    for (const id of TRACKS) {
      const [plain, watched] = [race(id), race(id)];
      const log = new SectorLog();
      while (!plain.over) {
        plain.advance();
        watched.advance();
        if (watched.step % 60) continue;
        draw(watched, log);
        expect(stateHash(watched)).toBe(stateHash(plain));
      }
      expect(watched.over).toBe(true);
    }
  });
});
