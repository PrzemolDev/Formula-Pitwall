/** Dodatkowe trasy kierowcy: kształt na torze i to, kiedy kierowca z nich korzysta. */
import { describe, expect, it } from 'vitest';
import { timeThrough } from '../src/sim/battle/foresee.ts';
import { brakingZones } from '../src/sim/corners.ts';
import { TEMPO } from '../src/sim/params.ts';
import { profileSpeed, speedProfile } from '../src/sim/profile.ts';
import type { Race } from '../src/sim/race.ts';
import { turnsBack } from '../src/sim/routes.ts';
import { getTrack, LANES, sample, TRACKS, type LaneId } from '../src/sim/track.ts';
import type { EventKind } from '../src/sim/types.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { bodies } from './helpers.ts';

describe.each(TRACKS.map((t) => t.id))('trasy na torze %s', (id) => {
  const track = getTrack(id);
  const zones = brakingZones(track);
  const at = (lane: number, s: number): number => sample(track, track.lanes[lane as LaneId].lat, s);

  it('każda trasa mieści się w jezdni i nigdzie nie skacze', () => {
    for (const lane of LANES)
      for (let i = 0; i < track.n; i++) {
        const { lat } = track.lanes[lane];
        expect(Math.abs(lat[i]!)).toBeLessThan(track.halfWidth - 1);
        expect(Math.abs(lat[(i + 1) % track.n]! - lat[i]!)).toBeLessThan(0.85);
      }
  });

  it('nurkowanie wchodzi po wewnętrznej, a za szczytem wykorzystuje całą szerokość', () => {
    const wider = zones.filter((z) => {
      const dive = 3 * z.inside;
      expect(Math.abs(at(dive, z.turnIn) - at(z.inside, z.turnIn))).toBeLessThan(1.2);
      let most = 0;
      for (let s = z.apex; s < z.exit + 40; s += 5) most = Math.max(most, (at(z.inside, s) - at(dive, s)) * z.inside);
      return most > 1.2;
    });
    expect(wider.length).toBeGreaterThanOrEqual(zones.length - 1);
  });

  it('każde dwie trasy dają inny przejazd: w bok o co najmniej metr albo inną prędkość na kilkudziesięciu metrach', () => {
    const profiles = new Map(LANES.map((lane) => [lane, speedProfile(track, TEMPO.normal, track.lanes[lane])]));
    for (const a of LANES)
      for (const b of LANES) {
        if (a >= b) continue;
        // drugi łuk szykany istnieje tylko tam, gdzie jest szykana w tę stronę: na Spielbergu lewo-prawo, w Spa tylko prawo-lewo
        const chicane = (lane: number): boolean =>
          Math.abs(lane) !== 4 || zones.some((z) => z.inside === -Math.sign(lane) && turnsBack(track, z));
        if (['spielberg', 'spa'].includes(id) && !(chicane(a) && chicane(b))) continue;
        let apart = 0;
        for (let s = 0; s < track.length; s += 5) {
          const [va, vb] = [profileSpeed(track, profiles.get(a)!, s), profileSpeed(track, profiles.get(b)!, s)];
          if (Math.abs(at(a, s) - at(b, s)) > 1 || Math.abs(va - vb) > 2) apart += 5;
        }
        expect(apart, `${a} i ${b}`).toBeGreaterThanOrEqual(50);
      }
  });

  it('późny szczyt wychodzi z pojedynczego zakrętu szybciej niż auto, które wjechało po wewnętrznej', () => {
    // w Spa są też łuki, w których auto prawie nie zwalnia, i Malmedy tuż za szykaną: tam późny szczyt nic nie daje,
    // a kierowca wybiera go tylko wtedy, gdy wychodzi szybciej
    // w Poznaniu Mała patelnia i Zakręt 14 to szybkie łuki, na których obie trasy trwają tyle samo co do setnej sekundy
    const slow: Readonly<Record<string, readonly string[]>> = {
      spa: ['La Source', 'Zakręt 9', 'Campus'],
      poznan: ['Duża patelnia', 'Zakręt Sławińskiego'],
    };
    const single = zones.filter((z) => !turnsBack(track, z) && (slow[id]?.includes(z.name) ?? true));
    for (const z of single) {
      const time = (id: number): number => {
        const lane = track.lanes[id as LaneId];
        const car = { distance: z.apex, params: TEMPO.normal, profile: speedProfile(track, TEMPO.normal, lane), lane };
        return timeThrough(track, car, 0, z.exit - z.apex + 120);
      };
      expect(time(-7 * z.inside), z.name).toBeLessThan(time(z.inside));
    }
    expect(single.length).toBeGreaterThan(0);
  });

  it('nurkowanie wychodzi z zakrętów szybciej niż zwykły tor po wewnętrznej', () => {
    const exit = (lane: number, s: number): number => {
      const l = track.lanes[lane as LaneId];
      return profileSpeed(track, speedProfile(track, TEMPO.normal, l), s);
    };
    const slowest = (lane: number, from: number, to: number): number => {
      let v = Infinity;
      for (let s = from; s < to; s += 5) v = Math.min(v, exit(lane, s));
      return v;
    };
    const better = zones.filter((z) => slowest(3 * z.inside, z.turnIn, z.exit) > slowest(z.inside, z.turnIn, z.exit));
    expect(better.length).toBeGreaterThanOrEqual(id === 'monza' ? 4 : 2);
  });

  it('środek leży na prostej między skrajnymi trasami i jest bliżej wewnętrznej', () => {
    for (const z of zones) {
      const from = zones.at(zones.indexOf(z) - 1)!.exit;
      const straight = (z.turnIn - from + 2 * track.length) % track.length;
      if (straight < 260) continue;
      const lateral = at(5 * z.inside, z.turnIn - 90) * z.inside;
      expect(lateral, z.name).toBeGreaterThan(0.3);
      expect(lateral, z.name).toBeLessThan(1.7);
    }
  });
});

describe('wybór trasy w walce', () => {
  const races: Race[] = [];
  const events = (kind: EventKind): Array<{ race: Race; index: number }> =>
    races.flatMap((race) => race.events.flatMap((e, index) => (e.kind === kind ? [{ race, index }] : [])));

  // 0-19 to losowania sprzed opon (0.3.3), 20-39 doszły w 0.4.0: oba zestawy zostają jako próba regresji
  // od 0.4.7 kierowca opóźnia szczyt tylko wtedy, gdy naprawdę na tym zyska, więc w pojedynczym zakręcie robi to
  // rzadziej: pokazują to dodatkowe losowania 106 (Parabolica) i 157 (Lesmo 2)
  // od etapu 15 broniący się rzadziej zjeżdża na kontrę dopiero w chwili ataku, a częściej trzyma ją od początku:
  // zjazd „szeroko” pokazuje losowanie 155
  const seeds = [...Array(40).keys(), 106, 155, 157];
  it.each([0, 15, 30])('losowe wyścigi od %i. dojeżdżają do końca', (from) => {
    for (const seed of seeds.slice(from, from + 15)) {
      const race = randomRace(4, seed);
      while (race.phase !== 'finished') race.advance();
      expect(
        race.cars.every((c) => c.finishTime !== null || c.out),
        `losowanie ${seed}`,
      ).toBe(true);
      races.push(race);
    }
  });

  it('w czterdziestu wyścigach kierowcy używają środka, obrony środkiem, nurkowania i kontry', () => {
    expect(races.length).toBe(43);
    for (const kind of ['probe', 'dive', 'cutback', 'defend'] as const)
      expect(events(kind).length, kind).toBeGreaterThan(0);
    const defences = events('defend').map(({ race, index }) => race.events[index]!.reason);
    // od 0.4.7 broniący się wybiera też szeroką linię z kontrą, gdy zjazd na środek kosztowałby więcej
    for (const how of ['', 'środkiem', 'szeroko']) expect(defences).toContain(how);
    expect(new Set(defences).size).toBe(3);
  });

  it('na jeden zakręt przypada najwyżej jedna kontra tego samego kierowcy', () => {
    for (const { race, index } of events('cutback')) {
      const { driverId, corner, time } = race.events[index]!;
      const again = race.events.filter(
        (e) => e.kind === 'cutback' && e.driverId === driverId && e.corner === corner && Math.abs(e.time - time) < 15,
      );
      expect(again.length, `${corner} ${time.toFixed(1)}`).toBe(1);
    }
  });

  // od etapu 15 kierowca przejeżdża kontrę w myślach z rywalem przed sobą: w pojedynczym zakręcie, gdzie rywal zostaje
  // na środku drogi, nie zyskuje na niej nic, więc zamiast niej planuje lepsze wyjście, zanim ktoś go zaatakuje
  it('kontra przez drugi łuk pojawia się tylko w szykanach, a w pojedynczym zakręcie kierowca planuje wyjście', () => {
    const single = (race: Race, corner: string): boolean =>
      !turnsBack(
        race.track,
        brakingZones(race.track).find((z) => z.name === corner)!,
      );
    for (const { race, index } of events('cutback')) {
      const { corner, reason } = race.events[index]!;
      if (single(race, corner)) expect(reason, corner).toBe('późny szczyt');
    }
    const exits = events('plan').filter(
      ({ race, index }) => race.events[index]!.reason === 'lepsze wyjście' && single(race, race.events[index]!.corner),
    );
    expect(exits.length).toBeGreaterThan(0);
  });

  it('ten sam wyścig daje te same decyzje', () => {
    const again = randomRace(4, 3);
    while (again.phase !== 'finished') again.advance();
    expect(again.events).toEqual(races[3]!.events);
  });
});

describe('stare losowania na zużytych oponach', () => {
  it('auta nie zachodzą na siebie i wszyscy dojeżdżają do mety', () => {
    for (let seed = 0; seed < 20; seed += 2) {
      const race = randomRace(4, seed);
      for (const c of race.cars) c.tyres = { ...c.tyres, wear: 0.55, temperature: 85 };
      let least = Infinity;
      while (race.phase !== 'finished') {
        race.advance();
        if (race.step % 3 === 0) least = Math.min(least, bodies(race));
      }
      expect(least, `losowanie ${seed}`).toBeGreaterThan(-1e-6);
      expect(
        race.cars.every((c) => c.finishTime !== null),
        `losowanie ${seed}`,
      ).toBe(true);
      expect(Math.min(...race.cars.map((c) => c.tyres.wear))).toBeLessThan(0.2);
    }
  });
});
