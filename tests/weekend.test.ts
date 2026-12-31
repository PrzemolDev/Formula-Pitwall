import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { keepWeekend, lastWeekend } from '../server/weekend-store.ts';
import { newSeason, standings, withResult, withSprint, type SeasonPlan } from '../src/app/season.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { TRACKS } from '../src/sim/track.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, FORMAT_CHOICES, roster, type RaceSetup } from '../src/sim/setup.ts';
import {
  checkWeekend,
  configOf,
  fitFormat,
  forecastOf,
  gridOf,
  infoOf,
  newWeekend,
  nextSession,
  pointsOf,
  readResult,
  sessionsOf,
  sprintLaps,
  withSession,
  type SavedWeekend,
  type SessionPlan,
  type SessionResult,
  type Weekend,
} from '../src/weekend/weekend.ts';
import { Wire, world, type Player } from './net-helpers.ts';

const setup = (more: Partial<RaceSetup> = {}): RaceSetup =>
  ({ ...DEFAULT_SETUP, track: 'spielberg', cars: 5, laps: 9, format: 'sprint', ...more }) as RaceSetup;
const fresh = (more: Partial<RaceSetup> = {}): Weekend => newWeekend('proba', setup(more), 5, 6, { prz: 'Ola' });
/** Wynik wymyślony, bez jazdy: order od pierwszego, out: kto odpadł. */
const made = (plan: SessionPlan, order: readonly string[], out: readonly string[] = [], drops = []): SessionResult => ({
  ...{ id: plan.id, drops, parts: [] },
  rows: order.map((driverId, i) => ({
    ...{ driverId, place: i + 1, compound: 'S' as const, note: '', part: 0, laps: [] },
    time: out.includes(driverId) ? null : 100 + i,
    points: plan.points[i] && !out.includes(driverId) ? plan.points[i]! : 0,
    out: out.includes(driverId),
  })),
});

describe('program weekendu', () => {
  it.each(FORMAT_CHOICES)('%s: na każdym torze, dla 5 i 10 aut program ma czas, dystans i punkty', (format) => {
    for (const { id } of TRACKS)
      for (const cars of [5, 10] as const) {
        const plan = sessionsOf(setup({ track: id, cars, format, practice: true }));
        expect(plan.at(-1)!.id).toBe('race');
        for (const s of plan) {
          expect(s.seconds).toBeGreaterThan(60);
          expect(s.points.length > 0).toBe(s.kind === 'race');
          expect(s.points.length).toBeLessThanOrEqual(cars);
        }
      }
  });
  it('kolejność sesji w każdym przebiegu', () => {
    const ids = (more: Partial<RaceSetup>): string =>
      sessionsOf(setup(more))
        .map((s) => s.id)
        .join(' ');
    expect(ids({ format: 'race', practice: true })).toBe('race');
    expect(ids({ format: 'short' })).toBe('lap race');
    expect(ids({ format: 'full', practice: true })).toBe('practice quali race');
    expect(ids({ format: 'sprint' })).toBe('sprint-lap sprint quali race');
  });
  it('sprint ma jedną trzecią dystansu, najmniej 3 okrążenia, a za krótkie Grand Prix jest wydłużane', () => {
    expect([6, 9, 15, 53].map(sprintLaps)).toEqual([3, 3, 5, 18]);
    expect(fitFormat(setup({ laps: 3 })).laps).toBe(6);
    expect(fitFormat(setup({ laps: 3, format: 'short' })).laps).toBe(3);
  });
});

describe('co przechodzi do następnej sesji', () => {
  const all = roster(5).map((d) => d.id);
  const [a, b, c, d, e] = all as [string, string, string, string, string];
  const played = (more: Partial<RaceSetup> = {}): Weekend => {
    let w = fresh(more);
    const [lap, sprint, quali] = sessionsOf(w.setup) as [SessionPlan, SessionPlan, SessionPlan];
    w = withSession(w, made(lap, [b, a, c, d, e]));
    w = withSession(w, made(sprint, [c, b, a, e, d], [d]));
    return withSession(w, made(quali, [e, d, c, b, a]));
  };
  it('sprint ustawiają jego kwalifikacje, a wyścig główne: wynik sprintu niczego tu nie zmienia', () => {
    const w = played();
    expect(gridOf(w, 'sprint')!.map((g) => g.driverId)).toEqual([b, a, c, d, e]);
    expect(gridOf(w, 'race')!.map((g) => g.driverId)).toEqual([e, d, c, b, a]);
    const config = configOf(w, nextSession(w)!, new Set(['prz']));
    expect([...config.grid].sort((x, y) => x.slot - y.slot).map((g) => g.driverId)).toEqual([e, d, c, b, a]);
    // kto odpadł w sprincie, jedzie w głównym wyścigu
    expect(config.grid.length).toBe(5);
  });
  it('punkty: sprint i wyścig osobno, odpadnięcie to zero, a suma się zgadza', () => {
    const w = played();
    const before = pointsOf(w);
    expect(Object.fromEntries(before.map((r) => [r.driverId, r.sprint]))).toEqual({
      [c]: 8,
      [b]: 7,
      [a]: 6,
      [e]: 5,
      [d]: 0,
    });
    const done = withSession(w, made(nextSession(w)!, [a, b, c, d, e]));
    expect(nextSession(done)).toBeNull();
    const rows = pointsOf(done);
    expect(rows.map((r) => r.total)).toEqual([31, 25, 23, 15, 12]);
    expect(rows.find((r) => r.driverId === a)).toMatchObject({ sprint: 6, race: 25, total: 31 });
  });
  it('ten sam wynik drugi raz albo z innej sesji nic nie dopisuje', () => {
    const w = played();
    const [lap, sprint] = sessionsOf(w.setup) as [SessionPlan, SessionPlan];
    expect(withSession(w, made(sprint, all))).toBe(w);
    expect(withSession(w, made(lap, all))).toBe(w);
    const over = withSession(w, made(nextSession(w)!, all));
    expect(withSession(over, made(sessionsOf(w.setup)[3]!, all))).toBe(over);
  });
  it('sprint: bez obowiązkowego postoju i na oponach głównego wyścigu', () => {
    let w = fresh({ stops: 'one', laps: 15 });
    w = withSession(w, made(nextSession(w)!, all));
    const config = configOf(w, nextSession(w)!, new Set(['prz']));
    expect(config).toMatchObject({ laps: 5, tyreLaps: 15 });
    // jeden postój z ustawień dotyczy głównego wyścigu
    expect(config.grid.every((g) => !g.rival?.stops?.length)).toBe(true);
  });
  it('zapis i odczyt nie losuje pogody ani rywali od nowa, a każda sesja ma własne ziarno', () => {
    const w = fresh({ weather: 'dynamic', sky: 'random' as never });
    const copy = unpack(pack(w)) as Weekend;
    const seen = new Set<number>();
    for (const plan of sessionsOf(w.setup)) {
      expect(forecastOf(copy, plan)).toEqual(forecastOf(w, plan));
      const config = configOf(w, plan, new Set(['prz']));
      expect(configOf(copy, plan, new Set(['prz']))).toEqual(config);
      seen.add(config.seed!);
    }
    expect(seen.size).toBe(4);
    // goście dostają opis bez ziaren
    expect(JSON.stringify(infoOf(w, null))).not.toMatch(/seed/i);
  });
  it('sezon: punkty sprintu i wyścigu, każde tylko raz', () => {
    const plan: SeasonPlan = {
      ...{ name: '', rounds: 2, laps: 9, cars: 5, night: 'never', rain: 'never', changing: 'never' },
      ...{ format: 'sprint', practice: false },
    };
    const record = (id: string, order: readonly string[]) =>
      ({ id, rows: order.map((rowId) => ({ id: rowId, out: null })) }) as never;
    let season = newSeason(plan, 3);
    season = withSprint(season, 0, record('s', [a, b, c, d, e]));
    season = withSprint(season, 0, record('s', [a, b, c, d, e]));
    const sprintOnly = standings(season).find((r) => r.id === a)!.points;
    expect(sprintOnly).toBe(8);
    season = withResult(season, 0, record('r', [b, a, c, d, e]));
    season = withResult(season, 0, record('r', [b, a, c, d, e]));
    expect(standings(season).find((r) => r.id === a)!.points).toBe(26);
  });
});

describe('zapis weekendu', () => {
  const folder = mkdtempSync(join(tmpdir(), 'weekend-'));
  afterEach(() => readdirSync(folder).forEach((f) => rmSync(join(folder, f))));
  const saved: SavedWeekend = { weekend: fresh(), live: null };
  it('serwer znajduje niedokończony weekend, a zamkniętego już nie proponuje, choć plik zostaje', () => {
    expect(lastWeekend(folder)).toEqual({ resume: null, notice: null });
    keepWeekend(folder, 'proba', saved);
    expect(lastWeekend(folder).resume).toEqual(saved);
    keepWeekend(folder, 'proba', null);
    expect(lastWeekend(folder)).toEqual({ resume: null, notice: null });
    expect(readdirSync(folder)).toEqual(['weekend-proba.json']);
  });
  it('zapis z innej wersji i uszkodzony dają wiadomość, a plik zostaje', () => {
    keepWeekend(folder, 'stary', { ...saved, weekend: { ...saved.weekend, version: 99 } });
    expect(lastWeekend(folder).resume).toBeNull();
    expect(lastWeekend(folder).notice).toMatch(/innej wersji gry.*Plik zostaje bez zmian/);
    writeFileSync(join(folder, 'weekend-stary.json'), '{"weekend"');
    expect(lastWeekend(folder).notice).toMatch(/Nie udało się odczytać/);
    expect(readdirSync(folder)).toEqual(['weekend-stary.json']);
  });
  it('podrobione i niepełne wyniki są odrzucane, a przerwana sesja z innego modelu zaczyna się od nowa', () => {
    const w = withSession(
      fresh(),
      made(
        nextSession(fresh())!,
        roster(5).map((d) => d.id),
      ),
    );
    expect(checkWeekend(unpack(pack({ weekend: w, live: null })))).toEqual({ ok: { weekend: w, live: null } });
    const twice = { ...w, results: [{ ...w.results[0]!, rows: w.results[0]!.rows.map(() => w.results[0]!.rows[0]!) }] };
    for (const v of [null, 5, {}, { weekend: twice }, { weekend: { ...w, results: [w.results[0], w.results[0]] } }])
      expect(checkWeekend(v)).toHaveProperty('problem');
    const live = { id: 'sprint', model: -1, from: 'Q2', saved: {} };
    expect(checkWeekend({ weekend: w, live })).toEqual({ ok: { weekend: w, live: null } });
  });
});

it('cały krótki weekend bez graczy: każda sesja się kończy i daje pełną tabelę', () => {
  let w = fresh({ format: 'short', laps: 3 });
  for (let plan; (plan = nextSession(w));) {
    const race = new Race(configOf(w, plan, new Set()));
    while (!race.over && race.time < 900) race.advance();
    const result = readResult(race, plan);
    expect(result.rows.map((r) => r.place)).toEqual([1, 2, 3, 4, 5]);
    w = withSession(w, result);
  }
  expect(pointsOf(w)[0]!.total).toBe(25);
});

describe('weekend w pokoju', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());
  const until = (met: () => boolean, seconds: number): void => {
    for (let i = 0; i < seconds && !met(); i++) w.run(1);
    expect(met()).toBe(true);
  };
  const enter = (options: Parameters<typeof world>[0], names: readonly string[]): Player[] => {
    w = world(options);
    return names.map((name, i) => {
      const p = w.join(new Wire(20, 10, i + 1), i === 0);
      w.run(1);
      p.client.setName(name);
      w.run(1);
      return p;
    });
  };
  const begin = ([host, ...guests]: Player[]): void => {
    guests.forEach((g) => g.client.setReady(true));
    w.run(1);
    host!.client.start();
    w.run(1.5);
  };

  it('krótkie GP: te same wyniki, pola i punkty u gospodarza, gościa i na serwerze', () => {
    const kept: Array<SavedWeekend | null> = [];
    const all = enter({ keep: (_, s) => kept.push(s) }, ['Ola', 'Jan']);
    const [host, guest] = all as [Player, Player];
    host.client.setup({ ...setup({ format: 'short', laps: 3 }) });
    w.run(1);
    expect(guest.client.room).toMatchObject({ format: 'short', laps: 3 });
    begin(all);
    expect(host.session.race.session?.rules.kind).toBe('lap');
    // ziaren pogody ani przyszłych sesji gość nie dostaje
    expect(JSON.stringify(guest.client.room)).not.toMatch(/skySeed/);
    guest.session.order('', 'lem', { type: 'run', run: 'go', compound: 'H' });
    until(() => w.room.race!.session!.timed(w.room.race!.cars.findIndex((x) => x.driverId === 'lem')), 120);
    expect(w.room.race!.car('lem').tyres.compound).toBe('H');
    expect(w.same(all)).toBe(true);
    until(() => w.room.state.weekend?.results.length === 1, 200);
    w.run(1);
    expect(guest.client.room!.weekend).toEqual(host.client.room!.weekend);
    const grid = gridOf(w.room.state.weekend!, 'race')!.map((g) => g.driverId);
    expect(new Set(grid).size).toBe(5);
    // w trakcie weekendu zasady są zamknięte
    host.client.setup({ laps: 9 });
    w.run(1);
    expect(w.room.state.laps).toBe(3);
    begin(all);
    const { config } = w.room.race!;
    expect([...config.grid].sort((x, y) => x.slot - y.slot).map((g) => g.driverId)).toEqual(grid);
    until(() => w.room.state.weekend?.results.length === 2, 500);
    w.run(1);
    expect(guest.client.room!.weekend!.results).toEqual(host.client.room!.weekend!.results);
    expect(pointsOf(guest.client.room!.weekend!)).toEqual(pointsOf(kept.at(-1)!.weekend));
    expect(kept.at(-1)!.weekend.results.length).toBe(2);
    expect(w.room.agreement.differences).toBe(0);
  });

  it('serwer zamknięty w przerwie po Q1: gracze wracają po nazwie, dalszy ciąg zaczyna się od Q2', () => {
    let last: SavedWeekend | null = null;
    const keep = (_: string, s: SavedWeekend | null): void => void (last = s && (unpack(pack(s)) as SavedWeekend));
    const first = enter({ keep }, ['Ola', 'Jan']);
    first[0]!.client.setup({ ...setup({ format: 'full', laps: 3 }) });
    w.run(1);
    begin(first);
    // gość wychodzi w trakcie Q1, więc jego przejazdy przejmuje inżynier
    w.run(5);
    first[1]!.wire.broken = true;
    until(() => last?.live != null, 400);
    const q1 = last!.live!.saved.session!.results[0]!;
    expect(q1.length).toBe(5);
    expect(q1.find((r) => r.driverId === 'lem')!.best).not.toBeNull();
    w.stop();

    const found = checkWeekend(last) as { ok: SavedWeekend };
    const again = enter({ keep, resume: found.ok }, ['Ola', 'Jan']);
    // miejsca są te same, choć przeglądarki dostały nowe klucze
    expect(again.map((p) => p.client.driverId)).toEqual(['prz', 'lem']);
    expect(w.room.state.weekend).toMatchObject({ from: 'Q2' });
    begin(again);
    expect(again[1]!.session.race.session!.state.results[0]).toEqual(q1);
    until(() => w.room.race!.session!.state.part === 1, 40);
    w.run(20);
    expect(w.same(again)).toBe(true);
    // odświeżenie strony w środku sesji
    again[1]!.refresh();
    w.run(2);
    expect(again[1]!.client.driverId).toBe('lem');
    expect(w.same(again)).toBe(true);
    expect(w.room.agreement.differences).toBe(0);
  });
});
