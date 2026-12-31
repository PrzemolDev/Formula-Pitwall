import { describe, expect, it } from 'vitest';
import { TEAM_LOOKS } from '../src/render/teams.ts';
import { peopleFrom } from '../src/app/people.ts';
import { PIT_DATA } from '../src/sim/pit/data.ts';
import { Race } from '../src/sim/race.ts';
import {
  CAR_CHOICES,
  DEFAULT_SETUP,
  DRIVERS,
  LAYOUT_CHOICES,
  PLAYER_ID,
  PLAYER_PLACE,
  roster,
  setupConfig,
  startOrder,
  withPlace,
  withPlayers,
  type CarCount,
} from '../src/sim/setup.ts';
import { TRACKS } from '../src/sim/track.ts';
import { crossing } from './helpers.ts';

const config = (laps = 1, cars: CarCount = 5) => setupConfig({ ...DEFAULT_SETUP, laps, cars }, 5);
const places = (cars: number) => Array.from({ length: cars }, (_, i) => i + 1);
const solo = new Set([PLAYER_ID]);
describe('stawka', () => {
  it('każdy z dziesięciu ma własny numer, skrót, zespół, barwy, kask i stanowisko na każdym torze', () => {
    expect(DRIVERS).toHaveLength(Math.max(...CAR_CHOICES));
    const different = (values: readonly unknown[]) => expect(new Set(values).size).toBe(DRIVERS.length);
    for (const key of ['id', 'number', 'code', 'name', 'team'] as const) different(DRIVERS.map((d) => d[key]));
    different(DRIVERS.map((d) => TEAM_LOOKS[d.id]!.c1));
    different(DRIVERS.map((d) => TEAM_LOOKS[d.id]!.helmet.join()));
    for (const { id } of TRACKS) different(DRIVERS.map((d) => d.team % PIT_DATA[id]!.stalls.length));
  });
  it('mniejsza stawka to początek większej, a nowa gra zaczyna się od dziesięciu', () => {
    expect(DEFAULT_SETUP.cars).toBe(10);
    for (const cars of CAR_CHOICES) {
      const { grid } = config(3, cars);
      expect(grid.map((g) => g.driverId)).toEqual(roster(cars).map((d) => d.id));
      expect(new Set(grid.map((g) => g.box)).size).toBe(cars);
      expect(new Set(grid.map((g) => g.slot)).size).toBe(cars);
    }
  });
  it.each(CAR_CHOICES)('%i bolidów: każdy rywal ma swój plan tempa i swój zjazd', (cars) => {
    const { grid } = config(10, cars);
    const rivals = grid.filter((g) => g.driverId !== PLAYER_ID);
    expect(new Set(rivals.map((g) => JSON.stringify(g.rival!.tempos))).size).toBe(cars - 1);
    for (const g of rivals) expect(g.rival!.stops).toHaveLength(1);
  });
  it('bolid gracza ma plan tylko wtedy, gdy w pokoju nikt w nim nie siedzi', () => {
    const own = (humans?: ReadonlySet<string>) =>
      setupConfig({ ...DEFAULT_SETUP, laps: 10 }, 5, humans).grid.find((g) => g.driverId === PLAYER_ID)!;
    expect(own().rival).toBeUndefined();
    expect(own(new Set(['lem'])).rival!.stops).toHaveLength(1);
  });
  it('numer wybrany przez gracza nie powtarza się u żadnego rywala', () => {
    for (const { number, id } of DRIVERS.filter((d) => d.id !== PLAYER_ID)) {
      const people = peopleFrom({ [PLAYER_ID]: 'Ola' }, { [PLAYER_ID]: { ...TEAM_LOOKS[PLAYER_ID]!, number } });
      expect(people[PLAYER_ID]!.number).toBe(number);
      expect(people[id]!.number).not.toBe(number);
      expect(new Set(Object.values(people).map((p) => p.number)).size).toBe(DRIVERS.length);
      expect(new Set(Object.values(people).map((p) => p.code)).size).toBe(DRIVERS.length);
    }
  });
});

describe('pole startowe gracza', () => {
  it('bez wyboru gracz rusza z tego samego miejsca co dotąd', () => {
    expect(PLAYER_PLACE).toBe(3);
    for (const cars of CAR_CHOICES)
      expect(withPlace(config(1, cars), PLAYER_ID, PLAYER_PLACE)).toEqual(config(1, cars));
  });
  it.each(CAR_CHOICES)('%i bolidów: gracz stoi na wybranym polu, a rywale zachowują kolejność', (cars) => {
    for (const layout of LAYOUT_CHOICES) {
      const base = setupConfig({ ...DEFAULT_SETUP, cars, layout }, 5);
      for (const place of places(cars)) {
        const { grid } = withPlace(base, PLAYER_ID, place);
        expect(grid.map((g) => g.slot)).toEqual(base.grid.map((g) => g.slot));
        expect(grid[place - 1]!.driverId).toBe(PLAYER_ID);
        const rest = (list: typeof grid) => list.filter((g) => g.driverId !== PLAYER_ID).map((g) => g.driverId);
        expect(rest(grid)).toEqual(rest(base.grid));
        // zmienia się tylko pole: osiągi, plan i stanowisko jadą z kierowcą
        for (const { slot: _, ...own } of grid) {
          const { slot: __, ...before } = base.grid.find((g) => g.driverId === own.driverId)!;
          expect(own).toEqual(before);
        }
      }
    }
  });
  it.each([1, 5])('wyścig pięciu z P%i rusza w tej kolejności i wszyscy dojeżdżają', (place) => {
    const race = new Race(withPlayers(withPlace(config(), PLAYER_ID, place), solo));
    expect(race.order().map((c) => c.driverId)).toEqual(
      startOrder(
        PLAYER_ID,
        place,
        roster(5).map((d) => d.id),
      ),
    );
    while (race.phase !== 'finished') race.advance();
    for (const c of race.cars) expect(c.finishTime ?? c.out).not.toBeNull();
  });
  it.each(TRACKS.flatMap(({ id }) => LAYOUT_CHOICES.map((layout) => [id, layout] as const)))(
    '%s, %s: dziesięć aut mija linię po kolei, z pierwszym okrążeniem, i nikt na nikim nie stoi',
    (track, layout) => {
      const setup = { ...DEFAULT_SETUP, track, layout, laps: 2, cars: 10 } as const;
      const race = new Race(withPlayers(withPlace(setupConfig(setup, 11), PLAYER_ID, 10), solo));
      expect(race.order().at(-1)!.driverId).toBe(PLAYER_ID);
      for (const c of race.cars) expect([c.lap, c.lapTimes.length]).toEqual([0, 0]);
      while (race.phase !== 'finished') {
        race.advance();
        if (race.step % 3 === 0) expect(crossing(race)).toBeNull();
      }
      for (const c of race.cars) {
        expect(c.finishTime ?? c.out).not.toBeNull();
        // okrążenia razem z dojazdem do linii dają cały czas wyścigu
        if (!c.out) expect(c.lapTimes).toHaveLength(2);
      }
    },
  );
});
