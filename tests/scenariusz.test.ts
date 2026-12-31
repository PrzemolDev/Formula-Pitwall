import { describe, expect, it } from 'vitest';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig, withPlayers } from '../src/sim/setup.ts';
import { getTrack, wallAt, wallFace } from '../src/sim/track.ts';
import { halfAcross } from '../src/sim/trouble.ts';
import { wheelSpot } from '../src/render/scene/loose-wheel.ts';
import { controlView } from '../src/app/control-view.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { stateHash } from '../src/sim/replay.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { noticeOf } from './helpers.ts';

const config = (part: Partial<typeof DEFAULT_SETUP>, seed: number): RaceConfig =>
  setupConfig({ ...DEFAULT_SETUP, scenario: 'crash', ...part }, seed);
const victims = (race: Race) => race.cars.filter((c) => c.trouble?.cause === 'crash');
/** Liczy do chwili, w której Safety Car jest na torze, albo do końca wyścigu. */
function untilSafetyCar(race: Race): { out: boolean; at: number; yaw: number | null } {
  let at = 0;
  let yaw: number | null = null;
  while (race.phase !== 'finished') {
    const turned = victims(race)[0]?.trouble?.yaw ?? 0;
    race.advance();
    const [victim] = victims(race);
    if (victim?.out && yaw === null) yaw = turned;
    if (victim && !at) at = Math.max(...race.cars.map((c) => c.distance)) / race.track.length;
    if (race.control!.onTrack) return { out: true, at, yaw };
  }
  return { out: false, at, yaw };
}

describe('Scenariusz: wypadek w połowie', () => {
  for (const track of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])
    for (const [laps, from, to] of [
      [3, 1, 2],
      [5, 2, 3],
      [10, 4.5, 5.5],
    ] as const)
      it(`${track}, ${laps} okrążeń: bolid gry traci koło na barierze i wyjeżdża Safety Car`, () => {
        // w Spa przy drugim ziarnie jeden z kierowców rozbija się w ulewie sam, zanim przyjdzie kolej na scenariusz
        for (const seed of [1, track === 'spa' ? 3 : 2]) {
          const race = new Race(config({ track, laps, weather: seed === 1 ? 'dry' : 'rain' }, seed * 101));
          const { out, at, yaw } = untilSafetyCar(race);
          expect(out).toBe(true);
          expect(at).toBeGreaterThanOrEqual(from);
          // na odpowiednie miejsce i prędkość można poczekać najwyżej część okrążenia
          expect(at).toBeLessThan(to + 0.5);
          expect(victims(race)).toHaveLength(1);
          const victim = victims(race)[0]!;
          expect(victim.driverId).not.toBe('prz');
          expect(victim.out).toMatchObject({ cleared: false });
          const { wheel, lateral, distance } = victim.out!.torn!;
          expect(wheel % 2 === 0).toBe(lateral < 0);
          const side = lateral < 0 ? -1 : 1;
          // w chwili uderzenia bandy dotyka narożnik auta, a na koniec całe auto stoi przed nią
          expect(Math.abs(lateral) + halfAcross(yaw!)).toBeCloseTo(wallFace(race.track, distance, side), 0);
          const room = wallFace(race.track, victim.distance, side) - Math.abs(victim.lateral);
          expect(room - halfAcross(victim.trouble!.yaw)).toBeGreaterThan(0.35);
          expect(race.events.filter((e) => e.kind === 'sc' && e.driverId === victim.driverId)).toHaveLength(1);
        }
      });

  it('zwykły wyścig jest bit w bit taki sam jak bez tego pola', () => {
    const { scenario: _, ...old } = config({ scenario: 'none', laps: 3 }, 5);
    const [a, b] = [new Race(old), new Race({ ...old, scenario: 'none' })];
    for (let k = 0; k < 60 * 150; k++) [a, b].forEach((r) => r.advance());
    expect(stateHash(a)).toBe(stateHash(b));
    expect(victims(a)).toHaveLength(0);
  });

  it('rozbija się tylko bolid komputera, a gdy jadą sami ludzie, nikt', () => {
    const base = config({ laps: 3 }, 8);
    const one = new Race(
      withPlayers(base, new Set(base.grid.flatMap(({ driverId }) => (driverId === 'lem' ? [] : [driverId])))),
    );
    untilSafetyCar(one);
    expect(victims(one).map((c) => c.driverId)).toEqual(['lem']);
    const none = new Race(withPlayers(base, new Set(base.grid.map((g) => g.driverId))));
    while (none.phase !== 'finished') none.advance();
    expect(victims(none)).toHaveLength(0);
  });

  it('po powrocie do gry w połowie wypadku dalszy ciąg jest taki sam', () => {
    const a = new Race(config({ laps: 3, track: 'monaco' }, 21));
    while (!victims(a).length) a.advance();
    for (let k = 0; k < 20; k++) a.advance();
    const b = Race.load(a.config, unpack(pack(a.save())));
    for (let k = 0; k < 60 * 60; k++) [a, b].forEach((r) => r.advance());
    expect(stateHash(b)).toBe(stateHash(a));
    expect(b.car(victims(b)[0]!.driverId).out!.torn).toEqual(victims(a)[0]!.out!.torn);
  });

  it('urwane koło toczy się dalej niż auto i kładzie poza linią jazdy', () => {
    const track = getTrack('monza');
    const torn = { wheel: 1, distance: 900, lateral: 11.8, speed: 60 };
    const spots = Array.from({ length: 200 }, (_, k) => wheelSpot(track, torn, k / 20));
    for (const [k, s] of spots.entries()) {
      expect(s.height).toBeGreaterThan(0.15);
      expect(s.lateral).toBeLessThanOrEqual(wallAt(track, s.distance, 1));
      if (k) expect(s.distance).toBeGreaterThanOrEqual(spots[k - 1]!.distance);
    }
    const last = spots.at(-1)!;
    expect(last.lateral).toBeGreaterThan(track.halfWidth);
    expect(last.lean).toBeCloseTo(Math.PI / 2, 2);
    expect(wheelSpot(track, torn, 60)).toMatchObject({ lateral: last.lateral });
  });

  it('o utracie panowania i wypadku dowiaduje się gracz', () => {
    const race = new Race(config({ laps: 3 }, 4));
    untilSafetyCar(race);
    const texts = race.events.map((e) => noticeOf(race, e, 'prz'));
    for (const part of ['traci panowanie', 'Wypadek: ']) expect(texts.some((t) => t.includes(part))).toBe(true);
    expect(controlView(race, 'prz')?.title).toMatch(/^Safety Car/);
  });
});
