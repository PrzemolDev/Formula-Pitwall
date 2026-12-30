import { describe, expect, it } from 'vitest';
import { TEAM_LOOKS } from '../src/render/teams.ts';
import { PIT_DATA } from '../src/sim/pit/data.ts';
import { Race } from '../src/sim/race.ts';
import {
  DEFAULT_SETUP,
  DRIVERS,
  LAYOUT_CHOICES,
  PLAYER_ID,
  PLAYER_PLACE,
  setupConfig,
  startOrder,
  withPlace,
  withPlayers,
} from '../src/sim/setup.ts';
import { TRACKS } from '../src/sim/track.ts';

const config = (laps = 1) => setupConfig({ ...DEFAULT_SETUP, laps }, 5);
const PLACES = DRIVERS.map((_, i) => i + 1);

describe('stawka pięciu bolidów', () => {
  it('każdy ma własny numer, skrót, zespół, barwy i stanowisko na każdym torze', () => {
    expect(DRIVERS).toHaveLength(5);
    for (const key of ['id', 'number', 'code', 'name', 'team'] as const)
      expect(new Set(DRIVERS.map((d) => d[key])).size).toBe(5);
    expect(new Set(DRIVERS.map((d) => TEAM_LOOKS[d.id]!.c1)).size).toBe(5);
    for (const { id } of TRACKS) {
      const stalls = PIT_DATA[id]!.stalls.length;
      expect(new Set(DRIVERS.map((d) => d.team % stalls)).size).toBe(5);
    }
  });
  it('każdy rywal ma swój plan tempa i swój zjazd', () => {
    const { grid } = setupConfig({ ...DEFAULT_SETUP, laps: 10 }, 5);
    const rivals = grid.filter((g) => g.driverId !== PLAYER_ID);
    expect(new Set(rivals.map((g) => JSON.stringify(g.rival!.tempos))).size).toBe(4);
    for (const g of rivals) expect(g.rival!.stops).toHaveLength(1);
  });
});

describe('pole startowe gracza', () => {
  it('bez wyboru gracz rusza z tego samego miejsca co dotąd', () => {
    expect(PLAYER_PLACE).toBe(3);
    expect(startOrder()).toEqual(DRIVERS.map((d) => d.id));
    expect(withPlace(config(), PLAYER_ID, PLAYER_PLACE)).toEqual(config());
  });
  it.each(PLACES)('P%i: gracz stoi na wybranym polu, a rywale zachowują kolejność', (place) => {
    for (const layout of LAYOUT_CHOICES) {
      const base = setupConfig({ ...DEFAULT_SETUP, layout }, 5);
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
  });
  it.each([1, 5])('wyścig z P%i rusza w tej kolejności i wszyscy dojeżdżają', (place) => {
    const race = new Race(withPlayers(withPlace(config(), PLAYER_ID, place), new Set([PLAYER_ID])));
    expect(race.order().map((c) => c.driverId)).toEqual(startOrder(PLAYER_ID, place));
    while (race.phase !== 'finished') race.advance();
    for (const c of race.cars) expect(c.finishTime ?? c.out).not.toBeNull();
  });
});
