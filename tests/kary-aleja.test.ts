/** Przejazd karny i Stop & Go: odbycie, terminy, brak podwójnej kary i wyraźna różnica od zwykłego postoju. */
import { describe, expect, it } from 'vitest';
import { pitView } from '../src/app/pit-view.ts';
import { tyreView } from '../src/app/tyres.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { escalated, limitsRuling, missedPass, type PassKind, type Ruling } from '../src/rules/stewards.ts';
import { DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { PIT } from '../src/sim/pit/params.ts';
import { trial } from '../src/sim/pit/trials.ts';
import { stateHash } from '../src/sim/replay.ts';
import { TRACKS } from '../src/sim/track.ts';
import type { RaceConfig } from '../src/sim/types.ts';

const ME = 'prz';
const solo = (kind: PassKind, more: Partial<RaceConfig> = {}): Race =>
  new Race({
    trackId: 'monza',
    laps: 4,
    grid: [{ driverId: ME, slot: 0, pace: 1, tempo: 'normal' }],
    trial: { passes: { [ME]: kind } },
    ...more,
  });
const until = (race: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (race.over) throw new Error('Wyścig skończył się wcześniej.');
    race.advance();
  }
  return race;
};
const finish = (race: Race): Race => {
  while (!race.over) race.advance();
  return race;
};
const serve = (race: Race, lap: number): void => {
  race.submit({ type: 'serve', step: race.step, driverId: ME, lap });
  race.advance();
};
const said = (race: Race, kind: string) => race.events.filter((e) => e.kind === kind && e.driverId === ME);
const running = (race: Race): Race => until(race, () => race.car(ME).lap === 1 && race.time > 20);

describe('odbycie kary', () => {
  it('przejazd: auto ani razu nie staje, nikt nie dotyka opon, a sekundy znikają', () => {
    const race = running(solo('drive'));
    const car = race.car(ME);
    expect([car.penalty, car.passPenalty]).toEqual([missedPass('drive'), missedPass('drive')]);
    serve(race, 1);
    until(race, () => car.pit !== null);
    let slowest = Infinity;
    const worn = car.tyres.wear;
    until(race, () => {
      slowest = Math.min(slowest, car.speed);
      return car.pit === null;
    });
    expect(slowest * 3.6).toBeGreaterThan(50);
    expect(car.tyres.wear).toBeLessThanOrEqual(worn);
    expect(car.pits.at(-1)).toMatchObject({ compound: null, pass: 'drive' });
    expect([car.penalty, car.passPenalty, car.pass]).toEqual([0, 0, null]);
    expect(said(race, 'served')).toHaveLength(1);
    expect(said(race, 'unserved')).toHaveLength(0);
  });

  it.each(TRACKS.flatMap((t) => (['drive', 'stop'] as const).map((kind) => [t.id, kind] as const)))(
    '%s, %s: poza zjazdem na stanowisko auto jedzie szybkim pasem i wraca na tor po asfalcie',
    (trackId, kind) => {
      const race = running(solo(kind, { trackId }));
      const car = race.car(ME);
      serve(race, 1);
      until(race, () => car.pit !== null);
      const lane = pitLane(race.track)!;
      const stall = lane.stalls[car.pit!.box]!;
      let widest = 0;
      let last = Infinity;
      until(race, () => {
        const { pit } = car;
        if (!pit) return true;
        const parking = kind === 'stop' && Math.abs(pit.u - stall) < 25;
        if (!parking && pit.u > lane.enter + PIT.settle) widest = Math.max(widest, Math.abs(pit.w));
        last = pit.w;
        return false;
      });
      expect(widest).toBeLessThan(0.05);
      expect(Math.abs(last)).toBeLessThan(0.05);
      // zjechał z alei na jezdnię, a nie na trawę obok niej
      expect(Math.abs(car.lateral)).toBeLessThan(race.track.halfWidth);
    },
  );

  it('Stop & Go: auto stoi dziesięć sekund bez obsługi i wyjeżdża na tych samych oponach', () => {
    const race = running(solo('stop'));
    const car = race.car(ME);
    serve(race, 1);
    until(race, () => car.pit !== null);
    let standing = 0;
    const { compound, wear } = car.tyres;
    until(race, () => {
      if (car.speed < 0.05) standing++;
      return car.pit === null;
    });
    expect(standing * DT).toBeGreaterThanOrEqual(10);
    expect(standing * DT).toBeLessThan(11.5);
    expect(car.tyres.compound).toBe(compound);
    expect(car.tyres.wear).toBeLessThanOrEqual(wear);
    expect(car.pits.at(-1)).toMatchObject({ compound: null, pass: 'stop' });
    expect(car.penalty).toBe(0);
    expect(said(race, 'pit-service')).toHaveLength(0);
  });

  it('zwykły postój nie odbywa przejazdu, a zjazd po karę bez kary jest odrzucony', () => {
    const race = running(solo('drive'));
    const car = race.car(ME);
    race.submit({ type: 'pit', step: race.step, driverId: ME, compound: 'M', lap: 1 });
    until(race, () => car.pits.length === 1);
    expect(car.pits[0]!.compound).toBe('M');
    expect(car.pass?.kind).toBe('drive');
    const clean = running(solo('drive', { trial: {} }));
    serve(clean, 1);
    expect(said(clean, 'pit-refused').at(-1)!.reason).toMatch(/nie masz kary/);
  });

  it('pokazuje karę i termin, a po odbyciu niczego nie dolicza na mecie', () => {
    const race = running(solo('stop'));
    const view = () => pitView(race, ME, null, tyreView(race, ME, null));
    expect(view()!.owed).toEqual({ kind: 'stop', until: 2, missed: missedPass('stop') });
    serve(race, 1);
    finish(race);
    const car = race.car(ME);
    expect(car.penalty).toBe(0);
    expect(car.pits).toHaveLength(1);
  });
});

describe('kara nieodbyta', () => {
  it('po terminie sekundy zostają raz, a wynik jest zwykłą klasyfikacją', () => {
    const race = running(solo('drive'));
    const car = race.car(ME);
    until(race, () => car.lap === 3);
    race.advance();
    expect(car.pass).toBeNull();
    expect(said(race, 'unserved')).toHaveLength(1);
    finish(race);
    expect(car.penalty).toBe(missedPass('drive'));
    expect(said(race, 'unserved')).toHaveLength(1);
    expect(car.out).toBeFalsy();
  });

  it('nałożona, gdy zjazdu już nie będzie, od razu zamienia się w sekundy', () => {
    const race = solo('drive', { laps: 1 } as Partial<RaceConfig>);
    const car = race.car(ME);
    expect(car.pass).toBeNull();
    expect(car.penalty).toBe(missedPass('drive'));
    finish(race);
    expect(car.finishTime).not.toBeNull();
    expect(car.penalty).toBe(missedPass('drive'));
  });

  it('nieodbyta wcześniej kara nie miesza się z następną', () => {
    const race = running(solo('drive', { laps: 6 }));
    const car = race.car(ME);
    until(race, () => car.lap === 3);
    race.advance();
    race.officials.give(car, 0, race.time, 'stop');
    expect(car.penalty).toBe(missedPass('drive') + missedPass('stop'));
    serve(race, 3);
    until(race, () => car.pits.length === 1);
    expect(car.penalty).toBe(missedPass('drive'));
  });
});

describe('kara a reszta gry', () => {
  it('neutralizacja: nie wolno zjechać po karę, a termin czeka na zieloną flagę', () => {
    const { config } = trial('safety-car')!;
    const race = new Race({ ...config, laps: 8, trial: { ...config.trial, passes: { [ME]: 'drive' } } });
    const car = race.car(ME);
    until(race, () => race.control!.neutral && car.lap >= 1);
    race.advance();
    const lap = car.lap;
    serve(race, lap + 1);
    expect(said(race, 'pit-refused').at(-1)!.reason).toMatch(/neutralizacji/);
    until(race, () => !race.control!.neutral);
    race.advance();
    expect(car.pass).not.toBeNull();
    expect(car.pass!.until).toBeGreaterThanOrEqual(car.lap);
    expect(said(race, 'unserved')).toHaveLength(0);
    serve(race, race.pits!.nextLap(car));
    until(race, () => car.pass === null);
    expect(said(race, 'served')).toHaveLength(1);
  });

  it('pęknięta opona jest ważniejsza niż kara: auto zjeżdża po nowe opony', () => {
    const race = running(solo('drive', { laps: 6 }));
    const car = race.car(ME);
    serve(race, 1);
    expect(car.box?.penalty).toBe('drive');
    car.tyres = { ...car.tyres, wear: 0.0001 };
    until(race, () => car.pits.length === 1);
    expect(car.pits[0]!.compound).not.toBeNull();
    expect(car.burst).toBeNull();
  });

  it('zapis w połowie przejazdu wczytuje się co do bitu', () => {
    for (const kind of ['drive', 'stop'] as const) {
      const race = running(solo(kind));
      serve(race, 1);
      until(race, () => race.car(ME).pit !== null);
      for (let k = 0; k < 400; k++) race.advance();
      const copy = Race.load(race.config, unpack(pack(race.save())));
      for (let k = 0; k < 1500; k++) {
        race.advance();
        copy.advance();
      }
      expect(stateHash(copy)).toBe(stateHash(race));
    }
  });

  it('rywal prowadzony przez grę odbywa karę przy pierwszej okazji', () => {
    const grid = [ME, 'fer'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
    const rival = { tempos: [], defends: false };
    const race = new Race({
      ...{ trackId: 'monza', laps: 4, trial: { passes: { fer: 'drive' as const } } },
      grid: grid.map((g) => (g.driverId === 'fer' ? { ...g, rival } : g)),
    });
    until(race, () => race.car('fer').pits.length === 1);
    expect(race.car('fer').pits[0]).toMatchObject({ pass: 'drive', compound: null });
    expect(race.car('fer').pits[0]!.lap).toBe(1);
  });
});

describe('stopniowanie', () => {
  it('dwie kary czasowe, potem przejazd, potem Stop & Go; podczas czekania zwykłe sekundy', () => {
    const base: Ruling = limitsRuling(99);
    const kinds = [0, 1, 2, 3, 4].map((n) => escalated(base, n, false).pass ?? 'czas');
    expect(kinds).toEqual(['czas', 'czas', 'drive', 'stop', 'stop']);
    expect(escalated(base, 3, true)).toBe(base);
    const mild: Ruling = { ...base, outcome: 'warning', seconds: 0 };
    expect(escalated(mild, 5, false)).toBe(mild);
  });
});
