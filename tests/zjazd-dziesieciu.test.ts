import { describe, expect, it } from 'vitest';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { TRACKS } from '../src/sim/track.ts';
import { crossing } from './helpers.ts';

describe('wspólny zjazd dziesięciu w ulewie', () => {
  it.each(TRACKS.map((t) => t.id))(
    '%s: każdy dostaje opony na swoim stanowisku i nikt nie czeka bez końca',
    (track) => {
      const base = setupConfig({ ...DEFAULT_SETUP, track, laps: 4, cars: 10, weather: 'rain', stops: 'none' }, 21);
      // wszyscy z tym samym planem: zjazd na koniec drugiego okrążenia
      const grid = base.grid.map((g) => ({
        ...g,
        rival: {
          defends: false,
          tempos: [{ from: 0, tempo: 'normal' as const }],
          stops: [{ lap: 2, compound: 'W' as const }],
        },
      }));
      const race = new Race({ ...base, grid });
      const inside = new Map<string, number>();
      while (race.phase !== 'finished' && race.time < 1200) {
        race.advance();
        if (race.step % 3 === 0) expect(crossing(race)).toBeNull();
        const standing = race.cars.filter((c) => c.pit?.phase === 'stop').map((c) => c.pit!.box);
        expect(new Set(standing).size).toBe(standing.length);
        for (const c of race.cars) if (c.pit) inside.set(c.driverId, (inside.get(c.driverId) ?? 0) + 1 / 60);
      }
      expect(race.phase).toBe('finished');
      for (const c of race.cars.filter((c) => !c.out)) {
        expect(c.pits).toHaveLength(1);
        expect(c.pits[0]!.lap).toBe(2);
        expect(inside.get(c.driverId)!).toBeLessThan(75);
      }
      expect(race.events.filter((e) => e.kind === 'pit-refused')).toEqual([]);
    },
  );
});
