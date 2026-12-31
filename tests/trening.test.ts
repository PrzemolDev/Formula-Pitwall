/** Wnioski z treningu i odprawa przed wyścigiem, na wymyślonych okrążeniach, więc wynik jest znany z góry. */
import { describe, expect, it } from 'vitest';
import type { Compound } from '../src/sim/params.ts';
import { wearLap } from '../src/sim/forecast.ts';
import { DEFAULT_SETUP, type RaceSetup } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import { adviceFor, briefFor, studyOf } from '../src/weekend/briefing.ts';
import { fadeOf, isClean, type PracticeLap } from '../src/weekend/practice.ts';
import { forecastOf, newWeekend, sessionsOf, type SessionResult, type Weekend } from '../src/weekend/weekend.ts';

const ME = 'prz';
const RIVALS = ['fer', 'lem', 'tor'];
const LAPS = 20;
const track = getTrack('monza', false, LAPS);
const setup = (more: Partial<RaceSetup> = {}): RaceSetup =>
  ({ ...DEFAULT_SETUP, track: 'monza', cars: 10, laps: LAPS, format: 'full', practice: true, ...more }) as RaceSetup;

interface Made {
  readonly compound?: Compound;
  readonly set?: number;
  readonly tempo?: 'normal' | 'attack';
  /** Ile razy szybciej od wzorca zużywa się opona. */
  readonly factor?: number;
  readonly sectors?: readonly number[];
  readonly more?: object;
  readonly why?: string;
}
const lap = (order: number, time: number, m: Made = {}): PracticeLap => {
  const { compound = 'M', set = 1, tempo = 'normal', factor = 1, sectors, more, why = '' } = m;
  const wear = 1 - (order - 1) * 0.05;
  const used = wearLap(track, compound, tempo, wear) * factor;
  return {
    ...{ time, compound, why, sectors: sectors ?? [time / 3, time / 3, time / 3] },
    run: {
      ...{ tempo, mixed: false, set, order, wear, worn: wear - used, heat: 90, heated: 95, water: 0 },
      ...{ held: [0, 0, 0], error: false, flag: false, ...more },
    },
  };
};
const practice = (laps: Readonly<Record<string, readonly PracticeLap[]>>): SessionResult => ({
  ...{ id: 'practice', drops: [], parts: [] },
  rows: [ME, ...RIVALS].map((driverId, i) => ({
    ...{ driverId, place: i + 1, time: 80, compound: 'M' as const, note: '', part: 0, points: 0, out: false },
    laps: laps[driverId] ?? [],
  })),
});
const weekend = (results: SessionResult[] = [], more: Partial<RaceSetup> = {}): Weekend => ({
  ...newWeekend('w', setup(more), 5, 6, { [ME]: 'Ola' }),
  results,
});
const race = (w: Weekend) => sessionsOf(w.setup).at(-1)!;
const qualified = (order: readonly string[]): SessionResult => ({
  ...{ id: 'quali', drops: [], parts: [] },
  rows: order.map((driverId, i) => ({
    ...{ driverId, place: i + 1, time: 80, compound: 'S' as const, note: '', part: 0, points: 0, out: false, laps: [] },
  })),
});

describe('okrążenia do porównań', () => {
  it('odpada błąd, ruch, flaga, zmiana tempa i skasowany czas, a drobny ruch nie przeszkadza', () => {
    expect(isClean(lap(1, 80, { more: { held: [0.2, 0, 0.1] } }))).toBe(true);
    for (const more of [{ error: true }, { flag: true }, { mixed: true }, { held: [0, 0.6, 0] }])
      expect(isClean(lap(1, 80, { more }))).toBe(false);
    expect(isClean(lap(1, 80, { why: 'limity toru' }))).toBe(false);
  });

  it('spadek tempa liczy kolejność jazdy: rosnące czasy dają spadek, malejące nie, a jeden zły czas go nie zmienia', () => {
    const run = (times: readonly number[]) => fadeOf([times.map((t, i) => lap(i + 1, t))])!;
    expect(run([80, 80.1, 80.2, 80.3]).value).toBeCloseTo(0.1);
    // najgorsze minus najlepsze dałoby tu dodatni spadek, choć kierowca przyspieszał
    expect(run([80.3, 80.2, 80.1, 80]).value).toBeCloseTo(-0.1);
    expect(run([80, 80.1, 82, 80.3, 80.4]).value).toBeCloseTo(0.1);
  });

  it('nie miesza kompletów, tempa ani warunków i nie zgaduje z dwóch okrążeń', () => {
    expect(fadeOf([[lap(1, 80), lap(2, 80.1)]])).toBeNull();
    expect(fadeOf([[lap(1, 80), lap(2, 81, { set: 2 }), lap(3, 82, { tempo: 'attack' })]])).toBeNull();
    expect(fadeOf([[1, 2, 3].map((n) => lap(n, 80 + n, { more: { water: n * 0.1 } }))].flat(0))).toBeNull();
  });
});

describe('wnioski', () => {
  it('są zawsze trzy, a bez treningu nie ma żadnego', () => {
    expect(studyOf(weekend(), ME, null)).toBeNull();
    const some: ReadonlyArray<Readonly<Record<string, readonly PracticeLap[]>>> = [
      {},
      { [ME]: [lap(1, 80), lap(2, 80.1), lap(3, 80.2)] },
    ];
    for (const laps of some)
      expect(studyOf(weekend([practice(laps)]), ME, null)!.findings.map((f) => f.topic)).toEqual([
        'tyres',
        'stop',
        'where',
      ]);
  });

  it('własne okrążenia mają pierwszeństwo, potem stawka, a bez danych jest szacunek', () => {
    const three = [lap(1, 80), lap(2, 80.1), lap(3, 80.2)];
    const source = (laps: Record<string, PracticeLap[]>) =>
      studyOf(weekend([practice(laps)]), ME, null)!.findings[1]!.source;
    expect(source({ [ME]: three, fer: three })).toBe('own');
    expect(source({ [ME]: [lap(1, 80)], fer: three })).toBe('field');
    expect(source({})).toBe('estimate');
  });

  it('mała próba jest opisana jako wstępny wniosek', () => {
    const study = studyOf(weekend([practice({ [ME]: [lap(1, 80), lap(2, 80.1)] })]), ME, null)!;
    expect(study.findings[1]!.note).toMatch(/2 okrążeń, więc to wstępny wniosek/);
  });

  it('sektor ze stratą wychodzi z porównania do stawki na tych samych oponach', () => {
    const own = [lap(1, 80, { sectors: [26, 28.3, 26] }), lap(2, 80, { sectors: [26, 28.3, 26] })];
    const field = [lap(1, 80, { sectors: [26, 28, 26] })];
    const { findings } = studyOf(weekend([practice({ [ME]: own, fer: field, lem: field })]), ME, null)!;
    expect(findings[2]!.text).toMatch(/drugim sektorze: około 0,30 s/);
    // rywale na innych oponach nie są porównaniem
    const soft = [lap(1, 78, { compound: 'S' })];
    const other = studyOf(weekend([practice({ [ME]: own, fer: soft, lem: soft })]), ME, null)!;
    expect(other.findings[2]!.text).toMatch(/Za mało czystych okrążeń/);
  });
});

describe('odprawa przed wyścigiem', () => {
  it('bez treningu radzi to samo, co rachunek rywali, i daje drugą, inną możliwość', () => {
    const w = weekend();
    const { best, other, study } = briefFor(w, race(w), null, ME);
    expect(study).toBeNull();
    expect(best!.first).toBe(adviceFor(w, race(w), null, ME));
    expect(best!.parts.reduce((sum, [, n]) => sum + n, 0)).toBe(LAPS);
    for (const s of best!.stops) expect(s.from).toBeLessThanOrEqual(s.lap);
    expect(best!.why).not.toBe('');
    expect([other!.first, other!.stops.length]).not.toEqual([best!.first, best!.stops.length]);
  });

  it('większe zużycie z treningu przesuwa zjazd wcześniej, a wzorcowe niczego nie zmienia', () => {
    const with_ = (factor: number): number => {
      const laps = [1, 2, 3, 4, 5].map((n) => lap(n, 80 + n / 10, { factor }));
      const w = weekend([practice({ [ME]: laps })]);
      const brief = briefFor(w, race(w), null, ME);
      const medium = brief.all.find((p) => p.first === 'M')!;
      return medium.stops[0]?.to ?? LAPS;
    };
    const plain = weekend();
    const usual = briefFor(plain, race(plain), null, ME).all.find((p) => p.first === 'M')!;
    expect(with_(1)).toBe(usual.stops[0]?.to ?? LAPS);
    expect(with_(1.25)).toBeLessThan(with_(1));
  });

  it('nowy weekend nie zna wniosków z poprzedniego', () => {
    const w = weekend([practice({ [ME]: [1, 2, 3].map((n) => lap(n, 80, { factor: 1.3 })) })]);
    expect(briefFor(w, race(w), null, ME).study).not.toBeNull();
    const next = weekend();
    expect(briefFor(next, race(next), null, ME).study).toBeNull();
  });

  it('z dalekiego pola pierwszy przejazd nie jest krótszy niż z czoła', () => {
    const drivers = [...RIVALS, 'a', 'b', 'c', 'd', 'e', 'f'];
    const first = (order: string[]): number => {
      const w = weekend([practice({}), qualified(order)]);
      return briefFor(w, race(w), null, ME).best!.stops[0]?.lap ?? LAPS;
    };
    expect(first([...drivers, ME])).toBeGreaterThanOrEqual(first([ME, ...drivers]));
  });

  it('suchy trening przed mokrym wyścigiem ma ograniczoną przydatność', () => {
    const laps = [1, 2, 3].map((n) => lap(n, 80 + n / 10));
    const w = { ...weekend([practice({ [ME]: laps })], { weather: 'dynamic' }) };
    const dry = forecastOf(w, race(w))!;
    const rainy = { ...dry, rain: 0.6, outlook: [] };
    expect(briefFor(w, race(w), rainy, ME).limited).toMatch(/ograniczoną przydatność/);
  });
});
