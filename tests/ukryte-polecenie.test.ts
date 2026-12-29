import { afterEach, describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import type { Seen } from '../src/sim/seen.ts';
import { CAR, type Tempo } from '../src/sim/params.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { Wire, world } from './net-helpers.ts';

const TEMPOS: readonly Tempo[] = ['save', 'normal', 'attack'];

/** Podmienia w obrazie toru samo polecenie tempa rywali, bez zmiany ich ruchu. */
function whisper(race: Race, tempo: Tempo): Race {
  const inner = race as unknown as { plan: (seen: readonly Seen[], at: number, ...rest: unknown[]) => unknown };
  const plan = inner.plan.bind(race);
  inner.plan = (seen, at, ...rest) =>
    plan(
      seen.map((c, i) => (i === at ? c : { ...c, tempo })),
      at,
      ...rest,
    );
  return race;
}

const config = (trackId: string): RaceConfig => ({
  trackId,
  laps: 2,
  seed: 7,
  drs: 'on',
  contacts: 'full',
  grid: ['a', 'b', 'c'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'attack' as const })),
});
const LIMIT = 60 * 150;
const drive = (race: Race, until = LIMIT): Race => {
  while (race.step < until && race.phase !== 'finished') race.advance();
  return race;
};

describe('kierowca nie zna polecenia tempa rywala, dopóki nie widać go w jeździe', () => {
  it('ten sam ruch lidera i inne polecenie dają co do bitu ten sam wyścig', () => {
    for (const trackId of ['monza', 'monaco']) {
      const plain = stateHash(drive(new Race(config(trackId))));
      for (const tempo of TEMPOS) expect(stateHash(drive(whisper(new Race(config(trackId)), tempo)))).toBe(plain);
    }
  });

  it('zapis w środku walki i wznowienie nic nie zmieniają, także gdy po wznowieniu polecenie wygląda inaczej', () => {
    for (const trackId of ['monza', 'monaco']) {
      const race = new Race(config(trackId));
      const saves: string[] = [];
      let close = 0;
      while (race.step < LIMIT && race.phase !== 'finished') {
        race.advance();
        if (race.step % 1200 !== 0) continue;
        saves.push(pack(race.save()));
        const places = race.order().map((c) => c.distance);
        if (places.some((d, i) => i > 0 && places[i - 1]! - d < 5 * CAR.length)) close++;
      }
      const plain = stateHash(race);
      // choć jeden zapis wypada w chwili, gdy auta jadą tuż za sobą
      expect(close).toBeGreaterThan(0);
      saves.forEach((text, k) => {
        const copy = (): Race => Race.load(config(trackId), unpack(text));
        expect(stateHash(drive(copy()))).toBe(plain);
        expect(stateHash(drive(whisper(copy(), TEMPOS[k % 3]!)))).toBe(plain);
      });
    }
  });
});

describe('dwa komputery', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());

  it('po zmianach tempa i odświeżeniu strony oba komputery i serwer mają ten sam stan, choć jeden widzi inne polecenia', () => {
    w = world();
    const all = w.race(new Wire(5), new Wire(60, 40, 3));
    // drugi komputer dostaje fałszywe polecenia rywali: gdyby kierowca z nich korzystał, stan by się rozjechał
    whisper(all[1]!.session.race, 'save');
    const orders: ReadonlyArray<readonly [Tempo, Tempo]> = [
      ['attack', 'normal'],
      ['save', 'attack'],
      ['normal', 'attack'],
      ['attack', 'attack'],
    ];
    orders.forEach((tempos, k) => {
      all.forEach((p, i) => p.session.setTempo('', p.client.driverId!, tempos[i]!));
      if (k === 1) all[0]!.session.defend('', all[0]!.client.driverId!);
      w.run(20);
      expect(w.same(all), `po zmianie ${k + 1}`).toBe(true);
      expect(all.map((p) => w.room.race!.car(p.client.driverId!).tempo)).toEqual([...tempos]);
      // rozjazd stanu gra naprawia sama, pobierając go z serwera, więc liczy się też to, że nie musiała
      expect(all[1]!.client.restores, `po zmianie ${k + 1}`).toBe(k < 3 ? 0 : 1);
      if (k !== 2) return;
      all[1]!.refresh();
      w.run(6);
      expect(all[1]!.client.restores).toBe(1);
      whisper(all[1]!.session.race, 'attack');
      w.run(4);
      expect(w.same(all), 'po odświeżeniu strony').toBe(true);
    });
    expect(w.room.race!.events.some((e) => e.kind === 'attack')).toBe(true);
  });
});
