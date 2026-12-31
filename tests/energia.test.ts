/** Energia i Boost: wspólny, ograniczony zapas, jedno naciśnięcie to jeden impuls, te same zasady dla gracza i rywali. */
import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { boostVerdict, type BoostFacts } from '../src/rules/energy.ts';
import { impulses, nextStore, support } from '../src/sim/energy.ts';
import { ENERGY, STEPS_PER_SECOND, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { skipToTrial, trial } from '../src/sim/pit/trials.ts';
import { chance } from '../src/sim/pit/crew.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { chase } from '../tools/poscig.ts';

const ME = 'prz';
const solo = (more: Partial<RaceConfig> = {}, tempo: Tempo = 'normal'): Race =>
  new Race({ trackId: 'monza', laps: 3, grid: [{ driverId: ME, slot: 0, pace: 1, tempo }], ...more });
const press = (race: Race, driverId = ME): void => {
  race.submit({ type: 'boost', step: race.step, driverId });
  race.advance();
};
const until = (race: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (race.over) throw new Error('Wyścig skończył się wcześniej.');
    race.advance();
  }
  return race;
};
const said = (race: Race, kind: string) => race.events.filter((e) => e.kind === kind && e.driverId === ME);
/** Środek prostej start-meta na drugim okrążeniu. */
const straight = (race: Race): Race => until(race, () => race.car(ME).distance > race.track.length + 60);

describe('zapas energii', () => {
  it('zawsze mieści się między pustą a pełną baterią i wraca tylko przy hamowaniu', () => {
    for (const trackId of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])
      for (const tempo of ['save', 'attack'] as const) {
        const race = solo({ trackId }, tempo);
        const car = race.car(ME);
        let least = 1;
        while (!race.over) {
          const before = car.energy;
          race.advance();
          expect(car.energy).toBeGreaterThanOrEqual(0);
          expect(car.energy).toBeLessThanOrEqual(1);
          if (car.energy > before) expect(car.acceleration).toBeLessThan(0);
          least = Math.min(least, car.energy);
        }
        // sam automat nie zostawia gracza bez energii na impuls, a jednak naprawdę z niej korzysta
        expect(least).toBeLessThan(0.75);
      }
  });

  it('granice są twarde nawet przy skrajnych wartościach', () => {
    expect(nextStore(1, { spent: 0, gained: 1e6 })).toBe(1);
    expect(nextStore(0, { spent: 1e6, gained: 0 })).toBe(0);
    expect(support({ store: 0, boosting: true, last: true }, 60, 900, true)).toBe(0);
    expect([1, 0.5, 0.249, 0].map(impulses)).toEqual([4, 2, 0, 0]);
  });

  it('klikanie bez przerwy daje najwyżej tyle impulsów, ile jest energii', () => {
    const race = straight(solo());
    const car = race.car(ME);
    const store = car.energy;
    for (let k = 0; k < 12 * STEPS_PER_SECOND; k++) press(race);
    expect(car.boosts).toBeGreaterThan(0);
    // energia odzyskana w tym czasie na hamulcach to najwyżej jeden dodatkowy impuls
    expect(car.boosts).toBeLessThanOrEqual(impulses(store) + 1);
    expect(car.energy).toBeGreaterThanOrEqual(0);
  });

  it('postój w boksach nie ładuje baterii', () => {
    const race = new Race(trial('czysty')!.config);
    skipToTrial(race);
    const car = race.car(ME);
    race.submit({ type: 'pit', step: race.step, driverId: ME, compound: 'M', lap: 2 });
    until(race, () => car.pit !== null && car.speed < 0.5);
    const standing = car.energy;
    until(race, () => car.pit === null);
    expect(car.energy).toBeLessThanOrEqual(standing + 1e-9);
  });
});

describe('jeden Boost', () => {
  it('jest krótki, kosztuje najwyżej ćwierć baterii i przyspiesza auto na prostej', () => {
    const [plain, pushed] = [solo(), solo()].map(straight) as [Race, Race];
    const before = pushed.car(ME).energy;
    press(pushed);
    plain.advance();
    let on = 0;
    while (pushed.car(ME).boost > 0) {
      pushed.advance();
      plain.advance();
      on++;
    }
    expect(on / STEPS_PER_SECOND).toBeGreaterThan(1);
    expect(on / STEPS_PER_SECOND).toBeLessThanOrEqual(ENERGY.longest + 0.1);
    expect(before - pushed.car(ME).energy).toBeLessThanOrEqual(ENERGY.impulse + 0.01);
    expect(pushed.car(ME).distance).toBeGreaterThan(plain.car(ME).distance + 1);
    // przewaga jednego impulsu to metry, a nie długości prostej
    expect(pushed.car(ME).distance).toBeLessThan(plain.car(ME).distance + 25);
  });

  it('drugie naciśnięcie w czasie impulsu niczego nie zmienia', () => {
    const [once, twice] = [solo(), solo()].map(straight) as [Race, Race];
    press(once);
    press(twice);
    for (let k = 0; k < 30; k++) {
      press(twice);
      once.advance();
    }
    expect(twice.car(ME).boosts).toBe(1);
    expect(twice.car(ME).distance).toBe(once.car(ME).distance);
    expect(twice.car(ME).energy).toBe(once.car(ME).energy);
  });

  it('nie rusza przed startem ani pod hamulcem i mówi dlaczego', () => {
    const race = solo();
    press(race);
    expect(said(race, 'boost-refused').at(-1)!.reason).toBe('czekaj na start');
    until(race, () => race.car(ME).speed > 60);
    press(race);
    expect(said(race, 'boost-refused').at(-1)!.reason).toBe('po 1. zakręcie');
    until(straight(race), () => race.car(ME).acceleration < -20);
    press(race);
    expect(said(race, 'boost-refused').at(-1)!.reason).toMatch(/zakręt|hamowanie/);
    expect(race.car(ME).boosts).toBe(0);
  });

  it('każda przeszkoda ma własny krótki powód', () => {
    const free: BoostFacts & { enough: boolean } = {
      ...{ waiting: false, opening: false, done: false, inPits: false, burst: false, loose: false },
      ...{ neutral: false, yellow: false, braking: false, turning: false, enough: true },
    };
    expect(boostVerdict(free).allowed).toBe(true);
    const flags = [
      'waiting',
      'opening',
      'done',
      'inPits',
      'burst',
      'loose',
      'neutral',
      'yellow',
      'braking',
      'turning',
    ] as const;
    const reasons = flags.map((f) => boostVerdict({ ...free, [f]: true }));
    expect(reasons.every((v) => !v.allowed && v.reason.length > 0 && v.reason.length <= 18)).toBe(true);
    expect(new Set(reasons.map((v) => v.reason)).size).toBe(flags.length);
    expect(boostVerdict({ ...free, enough: false }).reason).toBe('za mało energii');
  });

  it('neutralizacja przerywa impuls i sama go potem nie wznawia', () => {
    const race = new Race(trial('safety-car')!.config);
    const car = race.car(ME);
    until(race, () => {
      if (car.boost === 0 && race.boostAdvice(ME).allowed) press(race);
      return race.control?.neutral === true;
    });
    race.advance();
    expect(car.boost).toBe(0);
    const count = car.boosts;
    expect(race.boostAdvice(ME).reason).toBe('neutralizacja');
    press(race);
    until(race, () => !race.control?.neutral);
    for (let k = 0; k < 5 * STEPS_PER_SECOND && !race.over; k++) race.advance();
    expect(car.boosts).toBe(count);
  });
});

describe('Boost w pełnym wyścigu', () => {
  const field = (order: readonly number[]): Race => {
    const grid = ['fer', ME, 'lem', 'var'].map((driverId, slot) => ({
      driverId,
      slot,
      pace: 1,
      tempo: 'normal' as const,
    }));
    return new Race({ trackId: 'monza', laps: 3, seed: 7, grid: order.map((k) => grid[k]!) });
  };

  it('dwóch graczy naciska w tym samym kroku: wynik nie zależy od kolejności aut ani rozkazów', () => {
    const run = (order: readonly number[], first: string, second: string): string => {
      const race = field(order);
      while (race.time < 40) {
        if (race.step % 300 === 0)
          for (const driverId of [first, second]) race.submit({ type: 'boost', step: race.step, driverId });
        race.advance();
      }
      return race.cars
        .map((c) => `${c.driverId}:${c.distance}:${c.energy}:${c.boosts}`)
        .sort()
        .join('|');
    };
    expect(run([3, 1, 0, 2], 'lem', ME)).toBe(run([0, 1, 2, 3], ME, 'lem'));
  });

  it('zapis w środku impulsu wczytuje się co do bitu, a ponowne odtworzenie daje ten sam wyścig', () => {
    const race = straight(field([0, 1, 2, 3]));
    until(race, () => race.boostAdvice(ME).allowed);
    press(race);
    for (let k = 0; k < 40; k++) race.advance();
    expect(race.car(ME).boost).toBeGreaterThan(0);
    const copy = Race.load(race.config, unpack(pack(race.save())));
    for (let k = 0; k < 1200; k++) {
      race.advance();
      copy.advance();
    }
    expect(stateHash(copy)).toBe(stateHash(race));
    expect(verify(record(race)).matches).toBe(true);
  });
});

describe('automat bez dotykania przycisku', () => {
  it('prowadzący nie traci miejsca na samym starcie tylko dlatego, że rywale mają Boost', () => {
    let kept = 0;
    for (let seed = 40; seed < 48; seed++) {
      const race = new Race({
        ...{ trackId: 'monza', laps: 3, seed },
        grid: [ME, 'a', 'b', 'c'].map((driverId, i) => ({
          ...{ driverId, slot: i, box: i, tempo: 'normal' as const },
          // różnica osiągów do 0,3% w obie strony, ta sama co w `npm run energia`
          pace: i ? 0.997 + 0.006 * chance(`${seed}/${i}/0`) : 1,
          ...(i ? { rival: { tempos: [], defends: true } } : {}),
        })),
      });
      until(race, () => race.car(ME).lap === 2);
      if (race.order()[0]!.driverId === ME) kept++;
    }
    // przed zakazem do pierwszego zakrętu: 0 z 8
    expect(kept).toBeGreaterThanOrEqual(5);
  });
});

describe('atak ze wszystkim naraz', () => {
  it('tunel, DRS i Boost pomagają, ale nie gwarantują wyprzedzenia', () => {
    const gaps = [0.25, 0.35, 0.45, 0.55, 0.65];
    const won = (more: object): number =>
      gaps.filter((gap) => {
        const { race } = chase({ place: 'Rettifilo', gap, me: 'normal', energy: 0.6, further: 500, ...more });
        return race.car('gracz').distance > race.car('rywal').distance;
      }).length;
    const all = won({ drs: true, boost: true });
    const answered = won({ drs: true, boost: true, rivalBoost: true, defence: 0 });
    expect(all).toBeGreaterThanOrEqual(won({}));
    expect(answered).toBeLessThan(gaps.length);
  });
});
