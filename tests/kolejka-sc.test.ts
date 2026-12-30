import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { NO_COLUMN, series, seriesTime, swayAt } from '../src/sim/battle/column.ts';
import { NOTEBOOK, type ColumnNote } from '../src/sim/battle/skills.ts';
import { traitsOf } from '../src/sim/battle/traits.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { columnRace, columnRun, crash } from '../tools/kolejka-sc.ts';
import { bodyGap } from '../tools/poscig.ts';

const sways = (notes: readonly ColumnNote[]): ColumnNote[] => notes.filter((n) => n.phase === 'sway');

/** Prowadzi wyścig do chwili, w której podany kierowca jest w połowie skrętu. */
function middle(seed = 1): { race: Race; id: string; stop: () => void } {
  const race = columnRace({ track: 'monza', weather: 'dry', seed });
  while (race.car('wrak').distance < race.track.length * (1.15 + (seed % 5) * 0.12)) race.advance();
  crash(race);
  let last: ColumnNote | null = null;
  NOTEBOOK.column = (n) => (last = n.phase === 'sway' && n.driverId !== race.cars[0]!.driverId ? n : last);
  const note = (): ColumnNote | null => last;
  while (!note() || race.time < note()!.time + 1.2) {
    race.advance();
    if (race.time > 400) throw new Error('Nikt nie zaczął dogrzewać opon.');
  }
  return { race, id: note()!.driverId, stop: () => (NOTEBOOK.column = null) };
}

describe('dogrzewanie opon w kolejce za Safety Carem', () => {
  it('Monza: kierowcy skręcają w różnych chwilach, jedni najpierw robią odstęp, a kolejność i nadwozia są całe', () => {
    const without = columnRun({ track: 'monza', weather: 'dry', seed: 1, warming: false });
    const run = columnRun({ track: 'monza', weather: 'dry', seed: 1, warming: true });
    const starts = sways(run.notes);
    expect(sways(without.notes)).toHaveLength(0);
    expect(new Set(starts.map((n) => n.driverId)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(starts.map((n) => n.time)).size).toBeGreaterThan(starts.length / 2);
    expect(run.notes.some((n) => n.phase === 'gap')).toBe(true);
    expect([run.contacts, run.moved, run.givebacks]).toEqual([0, 0, 0]);
    expect(run.least).toBeGreaterThan(without.least - 0.5);
    // po zapowiedzi zjazdu nikt nie zaczyna nowej serii
    const called = run.race.events.find((e) => e.kind === 'sc-in')!;
    expect(starts.every((n) => n.time <= called.time)).toBe(true);
  });

  it('Monako i ulewa na Spielbergu: na ciasnym i na mokrym torze kierowcy jadą prosto', () => {
    const tight = columnRun({ track: 'monaco', weather: 'dry', seed: 1, warming: true });
    const wet = columnRun({ track: 'spielberg', weather: 'rain', seed: 1, warming: true });
    for (const run of [tight, wet]) expect([sways(run.notes).length, run.contacts, run.moved]).toEqual([0, 0, 0]);
  });

  it('poprzednik nagle hamuje w połowie skrętu: kierowca przerywa serię i nikt się nie zderza', () => {
    const { race, id, stop } = middle();
    const me = race.car(id);
    const front = [...race.cars]
      .filter((c) => c.distance > me.distance && !c.out)
      .sort((a, b) => a.distance - b.distance)[0]!;
    const notes: ColumnNote[] = [];
    NOTEBOOK.column = (n) => notes.push(n);
    const from = race.events.length;
    const before = front.speed;
    let least = Infinity;
    for (let k = 0; k < 60 * 8; k++) {
      race.advance();
      // auto z przodu traci prędkość tak, jakby kierowca wcisnął hamulec: razem 21 m/s², także gdy sam już hamuje
      if (k < 90) Object.assign(front, { speed: Math.max(15, before - 0.35 * (k + 1)), acceleration: -21 });
      for (const [i, a] of race.cars.entries())
        for (const b of race.cars.slice(i + 1))
          if (!a.out && !b.out) least = Math.min(least, bodyGap(a, b, race.track.length));
    }
    stop();
    expect(notes.find((n) => n.driverId === id)?.why).toBe('poprzednik hamuje');
    expect(race.events.slice(from).filter((e) => e.kind === 'contact')).toHaveLength(0);
    expect(least).toBeGreaterThan(1);
  });

  it('polecenie zjazdu do boksów kończy serię', () => {
    const { race, id, stop } = middle();
    const notes: ColumnNote[] = [];
    NOTEBOOK.column = (n) => notes.push(n);
    race.submit({ type: 'pit', step: race.step, driverId: id, compound: 'H', lap: race.car(id).lap });
    for (let k = 0; k < 60 * 90 && race.car(id).pit === null; k++) race.advance();
    stop();
    expect(race.car(id).pit).not.toBeNull();
    expect(notes.filter((n) => n.driverId === id && n.phase === 'sway' && race.time - n.time < 4)).toHaveLength(0);
  });

  it('wyścig przeniesiony na inny komputer w połowie skrętu toczy się dalej tak samo', () => {
    const { race, stop } = middle();
    stop();
    const copy = Race.load(race.config, unpack(pack(race.save())));
    for (let k = 0; k < 60 * 25; k++) {
      race.advance();
      copy.advance();
    }
    expect(stateHash(copy)).toBe(stateHash(race));
  });

  it('skręt jest łagodny, a serie tego samego kierowcy różnią się od siebie', () => {
    const plans = [0, 1, 2, 3].map((n) => series('ala', n, -15, traitsOf('balanced')));
    expect(new Set(plans.map((p) => p.wait)).size).toBe(4);
    for (const p of plans) {
      const c = { ...NO_COLUMN, phase: 'sway' as const, since: 0, until: p.swing, from: 0, to: p.reach * 2 };
      let most = 0;
      for (let t = 0.05; t < p.swing - 0.05; t += 0.05)
        most = Math.max(most, Math.abs(swayAt(c, t + 0.05) - 2 * swayAt(c, t) + swayAt(c, t - 0.05)) / 0.0025);
      expect(most).toBeLessThan(7.2);
      expect(seriesTime(p)).toBeLessThan(13);
    }
  });
});
