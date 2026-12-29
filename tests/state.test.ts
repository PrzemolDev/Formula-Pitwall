import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { Race } from '../src/sim/race.ts';
import { configMark, record, replay, stateHash, verify } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { finish, fullRace } from './helpers.ts';

/** Wyścig z poleceniami rozrzuconymi po całym dystansie, żeby stan zawierał atak, obronę i oczekujące prośby. */
function busy(): Race {
  const race = fullRace(3, 'attack');
  for (let step = 600; step < 15000; step += 410)
    race.submit(
      step % 3
        ? { type: 'defend', step, driverId: 'prz' }
        : { type: 'tempo', step, driverId: 'prz', tempo: step % 2 ? 'normal' : 'attack' },
    );
  return race;
}

describe('przeniesienie stanu wyścigu', () => {
  it('wyścig wczytany w dowolnej chwili biegnie dalej bit w bit tak samo', () => {
    const original = busy();
    const copies: Race[] = [];
    // start, odliczanie, pierwsza szykana, środek dystansu, końcówka i jazda po mecie
    const moments = new Set([0, 100, 348, 1012, 1210, 2600, 5777, 9001, 14999, 15500]);
    while (!original.over) {
      if (moments.has(original.step)) {
        const copy = Race.load(raceConfig(3), unpack(pack(original.save())));
        expect(stateHash(copy)).toBe(stateHash(original));
        copies.push(copy);
      }
      original.advance();
      if (original.step % 7 === 0) for (const c of copies) while (c.step < original.step) c.advance();
      if (original.step % 600 === 0)
        for (const c of copies) if (c.step === original.step) expect(stateHash(c)).toBe(stateHash(original));
    }
    expect(copies).toHaveLength(moments.size);
    for (const c of copies) {
      while (!c.over) c.advance();
      expect(stateHash(c)).toBe(stateHash(original));
      expect(c.events).toEqual(original.events);
      expect(c.timing.gap(c.cars, 0, 1)).toEqual(original.timing.gap(original.cars, 0, 1));
    }
  });

  it('stan innej obsady jest odrzucany', () => {
    const saved = fullRace(3).save();
    const config = raceConfig(3);
    expect(() => Race.load({ ...config, grid: [...config.grid].reverse() }, saved)).toThrow(/nie pasuje/);
  });
});

describe('zapis wyścigu', () => {
  it('zmieniona obsada jest wykrywana od razu, a zmieniony przebieg przy porównaniu stanu', () => {
    const race = finish(busy());
    const rec = JSON.parse(JSON.stringify(record(race)));
    expect(verify(rec).matches).toBe(true);
    const grid = rec.config.grid.map((g: object, i: number) => (i ? g : { ...g, pace: 0.99 }));
    expect(() => replay({ ...rec, config: { ...rec.config, grid } })).toThrow(/obsadę/);
    expect(verify({ ...rec, commands: rec.commands.slice(1) }).matches).toBe(false);
  });

  it('skrót konfiguracji nie zależy od kolejności pól', () => {
    const { trackId, laps, grid } = raceConfig(3);
    expect(configMark({ grid, laps, trackId })).toBe(configMark({ trackId, laps, grid }));
  });
});
