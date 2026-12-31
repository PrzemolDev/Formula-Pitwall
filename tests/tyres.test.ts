import { describe, expect, it } from 'vitest';
import { calmFeel, tyreView } from '../src/app/tyres.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { tyreForecast } from '../src/sim/forecast.ts';
import { limits, press } from '../src/sim/motion.ts';
import { CAR, DRY_COMPOUNDS, DT, TEMPO, TEMPOS, TYRES, type Compound, type Tempo } from '../src/sim/params.ts';
import {
  brakeLimit,
  gripLeft,
  gripProfile,
  profileSpeed,
  resistance,
  speedProfile,
  withGrip,
} from '../src/sim/profile.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import type { CarState } from '../src/sim/types.ts';
import { fitTyres, freshTyres, tyreFeel, tyreGrip, wearGrip } from '../src/sim/tyres.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';

const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'] as const;
const solo = (trackId: string, laps: number, tempo: Tempo = 'normal', tyres: Compound = 'M', seed = 0): Race =>
  new Race({ trackId, laps, seed, grid: [{ driverId: 'prz', slot: 0, pace: 1, tempo, tyres }] });
const laps = (race: Race): number => race.cars[0]!.distance / race.track.length;
/** Droga w okrążeniach od startu do kondycji zero. */
function life(race: Race): number {
  while (race.cars[0]!.tyres.wear > 0 && race.phase !== 'finished') race.advance();
  return laps(race);
}

describe('zużycie', () => {
  it.each(TRACKS)('%s: im szybsze tempo, tym wcześniej kończą się opony, a trwałość rośnie z dystansem', (track) => {
    const race = solo(track, 10, 'normal');
    const { stretch } = race.track;
    const normal = life(race) / stretch;
    // na wolnym torze i twardych oponach spokojna jazda dojeżdża do mety, więc te próby mierzą krótszy wyścig
    const [save, attack] = (['save', 'attack'] as const).map((tempo) => {
      const short = solo(track, 12, tempo);
      (short as { track: unknown }).track = getTrack(track);
      return life(short);
    }) as [number, number];
    console.log(track, 'pośrednie do zera:', [save, normal, attack].map((v) => v.toFixed(2)).join(' / '));
    expect(attack).toBeLessThan(normal - 0.8);
    expect(normal).toBeLessThan(save - 0.8);
    expect(save).toBeLessThan(9.5);
    expect(normal).toBeGreaterThan(6);
    expect(normal).toBeLessThan(7.2);
  });

  it('na 10 okrążeń jest prawdziwy wybór: twarde i Oszczędzaj bez postoju albo postój i Normalnie', () => {
    // komplet z większym zapasem kończył się tu przed metą w każdym tempie, więc postój był przymusem
    const calm = solo('monza', 10, 'save', 'H');
    life(calm);
    expect(calm.phase).toBe('finished');
    expect(calm.cars[0]!.tyres.wear).toBeGreaterThan(0);
    expect(life(solo('monza', 10, 'attack', 'H'))).toBeLessThan(8.5);
  });

  it.each(TRACKS)('%s: 5 okrążeń da się przejechać atakiem na pośrednich bez zjazdu', (track) => {
    const race = solo(track, 5, 'attack');
    while (race.phase !== 'finished') race.advance();
    expect(race.cars[0]!.tyres.wear).toBeGreaterThan(0);
    expect(race.events.some((e) => e.kind === 'tyres-gone')).toBe(false);
  });

  it('przyczepność spada najpierw łagodnie, a od 5% kondycji opona wyraźnie puszcza', () => {
    const at = Array.from({ length: 101 }, (_, k) => wearGrip(1 - k / 100));
    const drops = at.slice(1).map((v, k) => at[k]! - v);
    expect(Math.min(...drops)).toBeGreaterThan(0);
    // do 6% coraz szybciej, ale tak łagodnie, że kierowca może spokojnie zaryzykować
    drops.slice(1, 94).forEach((d, k) => expect(d).toBeGreaterThanOrEqual(drops[k]! - 1e-12));
    expect(Math.max(...drops.slice(0, 94))).toBeLessThan(0.006);
    expect(at[50]!).toBeGreaterThan(0.97);
    expect(at[80]!).toBeGreaterThan(0.94);
    expect(at[90]!).toBeGreaterThan(0.92);
    // na 5% traci od razu tyle, że czuć to w pierwszym zakręcie, i dalej jest tylko gorzej
    expect(at[95]!).toBeLessThan(at[90]! - 0.08);
    expect(at[100]!).toBeLessThan(0.75);
  });

  it('na torze bez alei skończona opona nie pęka: jest zgłaszana raz na komplet, a auto powoli dojeżdża do mety', () => {
    const race = solo('monza', 8, 'attack', 'S');
    (race as { pits: unknown }).pits = null;
    const car = race.cars[0]!;
    let changed = false;
    while (race.phase !== 'finished') {
      race.advance();
      if (!changed && car.lapTimes.length === 5) {
        fitTyres(car, 'M');
        changed = true;
      }
    }
    expect(race.events.filter((e) => e.kind === 'tyres-gone').map((e) => e.lead)).toEqual([0]);
    expect(car.lapTimes[4]!).toBeGreaterThan(car.lapTimes[1]! + 6);
    expect(car.lapTimes[6]!).toBeLessThan(car.lapTimes[1]! + 2);
  });

  it('nowy komplet zeruje zużycie i temperaturę, a pamięta numer i miejsce założenia', () => {
    const race = solo('monza', 3);
    for (let i = 0; i < 6000; i++) race.advance();
    const car = race.cars[0]!;
    fitTyres(car, 'H');
    expect(car.tyres).toEqual({ ...freshTyres('H', 1, car.distance), wear: 1, temperature: TYRES.blanket });
    expect(() => fitTyres(car, 'X' as Compound)).toThrow(/mieszanka/);
  });
});

describe('temperatura', () => {
  it.each(TRACKS)(
    '%s: zimne po starcie, w normie przy „Normalnie”, przegrzane po długim ataku i chłodniejsze po odpoczynku',
    (track) => {
      const race = solo(track, 6);
      const car = race.cars[0]!;
      const drive = (tempo: Tempo, to: number): number => {
        car.tempo = tempo;
        let sum = 0;
        let n = 0;
        for (; laps(race) < to; n++) {
          race.advance();
          sum += car.tyres.temperature;
        }
        return sum / n;
      };
      expect(tyreFeel(car.tyres)).toBe('cold');
      drive('normal', 1);
      const { cold, hot } = TYRES.compounds.M;
      const calm = drive('normal', 2);
      expect(calm).toBeGreaterThan(cold);
      expect(calm).toBeLessThan(hot);
      drive('attack', 3);
      const pushed = drive('attack', 4);
      expect(pushed).toBeGreaterThan(hot);
      const { wear } = car.tyres;
      drive('save', 5);
      expect(drive('save', 5.5)).toBeLessThan(hot);
      // temperatura wróciła, zużycie zostało
      expect(car.tyres.wear).toBeLessThan(wear);
    },
  );

  it('za rywalem opony grzeją się mocniej niż na wolnym torze', () => {
    const grid = ['a', 'b'].map((driverId, slot) => ({
      driverId,
      slot,
      pace: slot ? 1 : 0.99,
      tempo: 'normal' as const,
    }));
    const race = new Race({ trackId: 'monaco', laps: 3, drs: 'off', grid });
    const free = new Race({ trackId: 'monaco', laps: 3, drs: 'off', grid: [grid[0]!] });
    let behind = 0;
    let ahead = 0;
    for (let i = 0; i < 9000; i++) {
      race.advance();
      free.advance();
      if (i > 4000 && race.cars[1]!.held) {
        behind += race.cars[1]!.tyres.temperature;
        ahead += free.cars[0]!.tyres.temperature;
      }
    }
    expect(behind).toBeGreaterThan(ahead);
  });
});

describe('kierowca zna przyczepność', () => {
  it.each(TRACKS)('%s: profil pośredni nigdy nie jest szybszy niż dokładny dla tej przyczepności', (trackId) => {
    const track = getTrack(trackId);
    for (const lane of [0, 1, -1] as const)
      for (const tempo of TEMPOS)
        for (const [pace, grip] of [
          [1, 0.985],
          [1, 0.94],
          [0.9963, 0.971],
          [1.003, 0.9],
          [1, 0.823],
          [1, 0.66],
          [1.003, 1.012],
        ] as const) {
          const mixed = gripProfile(track, TEMPO[tempo], pace, grip, track.lanes[lane]);
          const exact = speedProfile(track, withGrip(TEMPO[tempo], pace, grip), track.lanes[lane]);
          let over = -Infinity;
          let lost = 0;
          for (let i = 0; i < track.n; i++) {
            const v = profileSpeed(track, mixed, i * track.ds);
            over = Math.max(over, v - exact.speed[i]!);
            lost += track.ds / v - track.ds / exact.speed[i]!;
          }
          expect(over, `${tempo} ${pace} ${grip} tor jazdy ${lane}`).toBeLessThan(1e-6);
          // a ostrożność prawie nic nie kosztuje: mniej niż 0,1 s na okrążeniu
          expect(lost).toBeLessThan(0.1);
        }
  });

  it.each(TRACKS)('%s: profil nie wymaga hamowania mocniejszego, niż pozwalają opony', (trackId) => {
    const track = getTrack(trackId);
    const [lane] = [track.lanes[0]];
    for (const grip of [1, 0.93, 0.87, 0.7]) {
      const p = gripProfile(track, TEMPO.attack, 1, grip);
      for (let i = 0; i < track.n; i++) {
        const v = profileSpeed(track, p, i * track.ds);
        const next = profileSpeed(track, p, (i + 1) * track.ds);
        const needed = (v * v - next * next) / (2 * track.ds * lane.scale[i]!);
        const share = 0.12 + 0.88 * gripLeft(next, lane.curvature[i]!, p.params.lateral);
        expect(needed).toBeLessThanOrEqual(brakeLimit(next) * grip * share * 1.002 + resistance(next) + 1e-6);
      }
    }
  });

  it('na zużytych oponach droga hamowania rośnie, a trakcja słabnie', () => {
    const stop = (wear: number): number => {
      const grip = wearGrip(wear);
      const params = withGrip(TEMPO.attack, 1, grip);
      let [v, a, s] = [300 / 3.6, 0, 0];
      while (v > 100 / 3.6) {
        ({ speed: v, acceleration: a } = press(-100, v, a, limits(v, 0, params, 0, grip)));
        s += v * DT;
      }
      return s;
    };
    const [fresh, late, gone] = [stop(1), stop(0.1), stop(0)];
    console.log(
      'hamowanie 300-100 km/h, nowe / 10% / 0%:',
      [fresh, late, gone].map((v) => v.toFixed(0)).join(' / '),
      'm',
    );
    expect(late).toBeGreaterThan(fresh * 1.04);
    expect(gone).toBeGreaterThan(fresh * 1.3);
    const pull = (grip: number): number => limits(25, 0, withGrip(TEMPO.normal, 1, grip), 0, grip).accel;
    expect(pull(wearGrip(0))).toBeLessThan(pull(1) * 0.8);
  });

  it.each(TRACKS)('%s: w całym życiu opon auto mieści się w ich przyczepności', (track) => {
    const race = solo(track, 7, 'attack');
    // bez alei opona nie pęka, więc widać całą drogę od nowej do skończonej
    (race as { pits: unknown }).pits = null;
    const car = race.cars[0]!;
    let most = 0;
    while (race.phase !== 'finished') {
      race.advance();
      const { speed: v, acceleration } = car;
      const used = -(acceleration + resistance(v)) / (brakeLimit(v) * tyreGrip(car.tyres));
      most = Math.max(most, used);
    }
    expect(race.cars[0]!.tyres.wear).toBe(0);
    // przyczepność zmienia się między krokami o ułamek procenta, a pedał ma skończoną szybkość
    expect(most).toBeLessThan(1.03);
    expect(race.events.some((e) => e.kind === 'wide' || e.kind === 'wall' || e.kind === 'limits')).toBe(false);
  });
});

describe('prognoza', () => {
  it.each(TRACKS)('%s: zgadza się z tym, na ile opony naprawdę wystarczyły', (track) => {
    for (const compound of DRY_COMPOUNDS)
      for (const tempo of TEMPOS) {
        const race = solo(track, 14, tempo, compound);
        // opony zwykłej trwałości: w wyścigu na 14 okrążeń spokojna jazda na twardych nie kończy się przed metą
        (race as { track: unknown }).track = getTrack(track);
        const said: Array<readonly [number, number]> = [];
        while (race.cars[0]!.tyres.wear > 0 && race.phase !== 'finished') {
          if (race.step % 2400 === 0 && race.cars[0]!.speed > 20)
            said.push([laps(race), tyreForecast(race.track, race.cars[0]!)[tempo]]);
          race.advance();
        }
        const end = laps(race);
        for (const [at, left] of said) expect(Math.abs(at + left - end), `${compound} ${tempo}`).toBeLessThan(0.25);
      }
  });

  it('jest czystą funkcją: niczego nie zmienia i daje dłuższe życie w spokojniejszym tempie', () => {
    const race = solo('monza', 5);
    for (let i = 0; i < 5000; i++) race.advance();
    const before = stateHash(race);
    const { save, normal, attack } = tyreForecast(race.track, race.cars[0]!);
    expect(save).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(attack);
    expect(stateHash(race)).toBe(before);
  });

  it('ekran ostrzega przy 20, 10, 5 i 0%, ale tylko gdy opony nie dotrwają do mety, a słowo o temperaturze nie miga', () => {
    const race = solo('monza', 10);
    const car = race.cars[0]!;
    const told: string[] = [];
    let view = tyreView(race, 'prz', null);
    let words = 0;
    while (laps(race) < 7.5 * race.track.stretch && told.at(-1) !== 'gone') {
      race.advance();
      if (race.step % 30) continue;
      const next = tyreView(race, 'prz', view);
      if (next.feel !== view.feel) words++;
      if (next.warning !== view.warning) told.push(`${next.warning}`);
      view = next;
    }
    expect(told).toEqual(['low', 'risk', 'loose', 'gone']);
    expect(words).toBeLessThan(6);
    expect(calmFeel({ ...car.tyres, temperature: TYRES.compounds.M.hot - 1 }, 'hot')).toBe('hot');
    expect(calmFeel({ ...car.tyres, temperature: TYRES.compounds.M.hot - 1 }, 'good')).toBe('good');
    // krótki wyścig: ten sam stan opon wystarcza do mety, więc nie ma o czym ostrzegać
    const short = solo('monza', 5);
    while (short.phase !== 'finished') {
      short.advance();
      if (short.step % 300 === 0) expect(tyreView(short, 'prz', null).warning).toBeNull();
    }
  });
});

describe('powtarzalność z oponami', () => {
  it('wyścig zapisany w dowolnej chwili, także po zmianie kompletu, biegnie dalej bit w bit tak samo', () => {
    const config = { ...raceConfig(5, 'close', 'monaco'), seed: 7 };
    const race = new Race(config);
    const copies: Race[] = [];
    while (race.step < 15000) {
      if (race.step === 9000)
        for (const r of [race, ...copies]) {
          while (r.step < 9000) r.advance();
          fitTyres(r.car('prz'), 'S');
        }
      if ([700, 5000, 9001, 12345].includes(race.step)) copies.push(Race.load(config, unpack(pack(race.save()))));
      race.advance();
    }
    for (const c of copies) {
      while (c.step < race.step) c.advance();
      expect(stateHash(c)).toBe(stateHash(race));
      expect(c.cars.map((x) => x.tyres)).toEqual(race.cars.map((x) => x.tyres));
    }
  });

  it('zapis wyścigu z ziarnem i mieszankami odtwarza się dokładnie, a inne ziarno daje inne blokady', () => {
    const config = (seed: number) => ({
      ...raceConfig(3),
      seed,
      grid: raceConfig(3).grid.map((g, i) => ({ ...g, tyres: DRY_COMPOUNDS[i % 3]!, tempo: 'attack' as const })),
    });
    const locks = (race: Race): number[] => {
      const out: number[] = [];
      while (race.phase !== 'finished') {
        race.advance();
        if (race.cars.some((c) => c.locked >= 0)) out.push(race.step);
      }
      return out;
    };
    const [a, b, other] = [new Race(config(1)), new Race(config(1)), new Race(config(2))];
    const first = locks(a);
    expect(first.length).toBeGreaterThan(10);
    expect(locks(b)).toEqual(first);
    expect(locks(other)).not.toEqual(first);
    // blokady wydłużają hamowanie, więc inne ziarno daje też inne czasy
    expect(other.cars.map((c) => c.finishTime)).not.toEqual(a.cars.map((c) => c.finishTime));
    expect(verify(JSON.parse(JSON.stringify(record(a)))).matches).toBe(true);
  });

  it('skrót stanu wykrywa zmianę opon', () => {
    const at = (change: (c: CarState) => void): string => {
      const race = solo('monza', 3);
      for (let i = 0; i < 2000; i++) race.advance();
      change(race.cars[0]!);
      return stateHash(race);
    };
    const base = at(() => undefined);
    for (const change of [
      (c: CarState) => (c.tyres = { ...c.tyres, wear: c.tyres.wear - 1e-12 }),
      (c: CarState) => (c.tyres = { ...c.tyres, temperature: c.tyres.temperature + 1e-9 }),
      (c: CarState) => (c.tyres = { ...c.tyres, compound: 'H' }),
      (c: CarState) => (c.tyres = { ...c.tyres, set: 1 }),
      (c: CarState) => (c.lockLuck += 1),
    ])
      expect(at(change)).not.toBe(base);
  });

  it('kolejność aut w tablicy nie wpływa na opony ani na blokady kół', () => {
    for (const [number, track] of [
      [3, 'monza'],
      [8, 'monaco'],
    ] as const) {
      const { config } = randomRace(6, number, track);
      const [one, two] = [new Race(config), new Race({ ...config, grid: [...config.grid].reverse() })];
      for (let i = 0; i < 9000; i++) {
        one.advance();
        two.advance();
        if (i % 500) continue;
        for (const c of one.cars) {
          const { tyres, locked, lockLuck, distance } = two.car(c.driverId);
          expect({ tyres, locked, lockLuck, distance }).toEqual({
            tyres: c.tyres,
            locked: c.locked,
            lockLuck: c.lockLuck,
            distance: c.distance,
          });
        }
      }
    }
  });
});

describe('równowaga temp', () => {
  type Plan = (car: CarState, last: number) => Tempo;
  /** Atak, dopóki opony się nie zagrzeją, potem odpoczynek: tak jedzie gracz, który patrzy na słowo o temperaturze. */
  const careful: Plan = ({ tyres, tempo }) => {
    const { hot } = TYRES.compounds[tyres.compound];
    if (tyres.temperature > hot - 1) return tempo === 'attack' ? 'normal' : tempo;
    return tyres.temperature < hot - 6 ? 'attack' : tempo;
  };
  const time = (track: string, count: number, plan: Plan, stop: number | null = null): number => {
    const race = solo(track, count);
    const car = race.cars[0]!;
    while (race.phase !== 'finished') {
      const done = car.lapTimes.length;
      car.tempo = plan(car, count);
      race.advance();
      if (car.lapTimes.length > done && done + 1 === stop) fitTyres(car, 'M');
    }
    return car.finishTime!;
  };

  it.each(TRACKS)('%s: rozsądne zmiany tempa wygrywają z każdym stałym, a ciągły atak nie wygrywa zawsze', (track) => {
    for (const [count, stop] of [
      [5, null],
      [10, 5],
    ] as const) {
      const [save, normal, attack] = TEMPOS.map((t) => time(track, count, () => t, stop)) as [number, number, number];
      const best = time(track, count, careful, stop);
      console.log(track, count, 'okr.', { save, normal, attack, best });
      expect(best).toBeLessThan(Math.min(save, normal, attack));
      expect(normal).toBeLessThan(attack);
      expect(normal).toBeLessThan(save);
      expect(attack - normal).toBeLessThan(count);
    }
  });

  it('jeden komplet na 10 okrążeń jest wolniejszy niż zjazd za 22 s', () => {
    for (const tempo of ['normal', 'attack'] as const)
      expect(time('monza', 10, () => tempo)).toBeGreaterThan(time('monza', 10, () => tempo, 5) + 22);
  });
});

it('przyczepność 1 to dokładnie dawne osiągi, więc świeża opona w normie jedzie jak przed zmianą', () => {
  expect(tyreGrip({ ...freshTyres('M', 0, 0), temperature: 85 })).toBe(1);
  const track = getTrack('monza');
  expect(gripProfile(track, TEMPO.normal, 1, 1).speed).toEqual(speedProfile(track, TEMPO.normal).speed);
  expect(limits(60, 0.001, TEMPO.normal, 0, 1)).toEqual(limits(60, 0.001, TEMPO.normal));
  expect(CAR.maxBrake).toBe(50);
});
