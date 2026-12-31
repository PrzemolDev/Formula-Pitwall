import { describe, expect, it } from 'vitest';
import { detectionVerdict } from '../src/rules/drs.ts';
import { braking } from '../src/sim/motion.ts';
import { DrsSystem } from '../src/sim/drs.ts';
import { DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import { chase } from '../tools/poscig.ts';
import type { RaceConfig } from '../src/sim/types.ts';

const track = getTrack('monza');
const L = track.length;
const no = (): boolean => false;

/** Dwa auta z ciasnego startu, drugie zawsze tuż za pierwszym. */
const two = (extra: Partial<RaceConfig> = {}, laps = 3): Race =>
  new Race({
    trackId: 'monza',
    laps,
    grid: ['lem', 'prz'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const })),
    ...extra,
  });
const run = (race: Race, until: (r: Race) => boolean, each?: () => void): Race => {
  while (!until(race) && race.phase !== 'finished') {
    race.advance();
    each?.();
  }
  return race;
};

describe('DRS: strefy Monzy', () => {
  const { zones } = new DrsSystem(track, 1, 'on');
  it('dwie strefy leżą tam, gdzie na mapie FIA, i kończą się na skręcie w następny zakręt', () => {
    const at = (name: string): number => track.corners.find((c) => c.name === name)!.s;
    expect(zones[0]!.detection).toBeCloseTo(at('Lesmo 2') - 95, 6);
    expect(zones[0]!.activation).toBeCloseTo(at('Lesmo 2') + 170, 6);
    expect(zones[1]!.detection).toBeCloseTo(at('Parabolica') + 20, 6);
    expect(zones[1]!.activation).toBe(12);
    expect(zones[0]!.end).toBeLessThan(at('Variante Ascari'));
    expect(zones[1]!.end).toBeLessThan(at('Variante del Rettifilo'));
  });
});

describe('DRS: pomiar', () => {
  const verdict = (gap: number | null) => detectionVerdict({ gap, enabled: true, neutral: false, yellow: false });
  it('0,999 s wystarcza, a 1,000 s i 1,001 s nie; liczy się czas bez zaokrąglenia', () => {
    expect([0.999, 0.9996, 1, 1.001].map((g) => verdict(g).allowed)).toEqual([true, true, false, false]);
    expect(verdict(1).reason).toBe('za daleko');
    expect(verdict(null)).toMatchObject({ allowed: false, reason: 'brak auta z przodu', rule: 'DRS-03' });
  });
  it('zakaz dyrekcji i żółta flaga są ważniejsze niż mała strata', () => {
    expect(detectionVerdict({ gap: 0.2, enabled: false, neutral: false, yellow: true }).reason).toBe(
      'wyłączony przez dyrekcję',
    );
    expect(detectionVerdict({ gap: 0.2, enabled: true, neutral: false, yellow: true }).reason).toBe(
      'żółta flaga w strefie',
    );
  });

  const system = (gap: number | null): DrsSystem => {
    const s = new DrsSystem(track, 2, 'on');
    if (gap !== null) s.detect(1, 0, 100, 1, false);
    s.detect(1, 1, 100 + (gap ?? 0), 1, false);
    return s;
  };
  it('zgoda z końca pierwszego okrążenia otwiera skrzydło 12 m za linią, już na drugim', () => {
    const s = system(0.2);
    expect(s.view(1, L - 100, 1, no).status).toBe('locked');
    expect(s.update(1, L - 100, 1, no, false)).toBe(false);
    expect(s.update(1, L + 11, 2, no, false)).toBe(false);
    expect(s.view(1, L + 11, 2, no).status).toBe('ready');
    expect(s.update(1, L + 13, 2, no, false)).toBe(true);
    expect(s.view(1, L + 13, 2, no).status).toBe('open');
  });
  it('kto jest jeszcze na pierwszym okrążeniu, ma blokadę, nawet gdy lider jest już na drugim', () => {
    const s = system(0.2);
    expect(s.update(1, L + 13, 1, no, false)).toBe(false);
    expect(s.press(1, 300, 1, no)).toBeNull();
    expect(s.update(1, L + 300, 1, no, false)).toBe(false);
  });
  it('bez auta z przodu, bez pomiaru i poza strefą skrzydło jest zamknięte, z właściwym powodem', () => {
    const alone = system(null);
    expect(alone.update(1, L + 50, 2, no, false)).toBe(false);
    expect(alone.view(1, L + 50, 2, no)).toMatchObject({ status: 'far', reason: 'brak auta z przodu' });
    const none = new DrsSystem(track, 1, 'on');
    expect(none.view(0, L + 50, 2, no)).toMatchObject({ status: 'far', reason: 'brak pomiaru' });
    expect(none.view(0, L + 1500, 2, no).status).toBe('outside');
    expect(system(1.001).view(1, L + 50, 2, no)).toMatchObject({
      status: 'far',
      reason: 'za daleko',
      gap: 1.0010000000000048,
    });
  });
  it('zgoda dotyczy jednej strefy i jednego przejazdu', () => {
    const s = system(0.5);
    s.update(1, L + 13, 2, no, false);
    s.close(1);
    expect(s.update(1, L + 200, 2, no, false)).toBe(false);
    expect(s.view(1, L + 200, 2, no).status).toBe('used');
    s.update(1, L + 2800, 2, no, false);
    expect(s.view(1, L + 2800, 2, no)).toMatchObject({ status: 'far', reason: 'brak pomiaru' });
    s.update(1, 2 * L + 13, 3, no, false);
    expect(s.open(1)).toBe(false);
  });
  it('żółta flaga w strefie, wyłączenie systemu i utrata panowania zamykają skrzydło i kasują zgodę', () => {
    const cases: Array<(s: DrsSystem) => void> = [
      (s) => s.update(1, L + 60, 2, (z) => z === 1, false),
      (s) => ((s.state.enabled = false), s.update(1, L + 60, 2, no, false)),
      (s) => s.update(1, L + 60, 2, no, true),
    ];
    for (const act of cases) {
      const s = system(0.5);
      s.update(1, L + 13, 2, no, false);
      act(s);
      expect(s.open(1)).toBe(false);
      s.state.enabled = true;
      expect(s.update(1, L + 100, 2, no, false)).toBe(false);
    }
    // żółta w pierwszej strefie nie rusza drugiej
    const other = system(0.5);
    expect(other.update(1, L + 13, 2, (z) => z === 0, false)).toBe(true);
  });
  it('długa strefa próbna otwiera się wcześniej, ale nadal dopiero na drugim okrążeniu', () => {
    const s = new DrsSystem(track, 2, 'long');
    s.detect(1, 0, 100, 2, false);
    s.detect(1, 1, 100.4, 2, false);
    expect(s.update(1, 2 * L - 300, 2, no, false)).toBe(true);
    const early = new DrsSystem(track, 2, 'long');
    early.detect(1, 0, 100, 1, false);
    early.detect(1, 1, 100.4, 1, false);
    expect(early.update(1, L - 300, 1, no, false)).toBe(false);
    expect(early.update(1, L + 1, 2, no, false)).toBe(true);
  });
});

describe('DRS: strefy, które na siebie zachodzą', () => {
  const ring = getTrack('spielberg');
  const [up, down, start] = [0, 1, 2];
  it('na Spielbergu pomiar do następnej strefy wypada przed końcem poprzedniej', () => {
    const { zones } = new DrsSystem(ring, 1, 'on');
    expect(zones[down]!.detection).toBeLessThan(zones[up]!.end);
    expect(zones[up]!.detection).toBeLessThan(zones[start]!.end);
  });
  it('zgoda z takiego pomiaru czeka na swoją strefę, a skrzydło zamyka się między strefami', () => {
    const s = new DrsSystem(ring, 2, 'on');
    const [first, second] = s.zones as readonly [(typeof s.zones)[0], (typeof s.zones)[0]];
    const measure = (zone: number, time: number): void => {
      s.detect(zone, 0, time, 2, false);
      s.detect(zone, 1, time + 0.4, 2, false);
    };
    measure(up, 100);
    expect(s.update(1, first.activation + 1, 2, no, false)).toBe(true);
    measure(down, 120);
    s.update(1, second.detection + 5, 2, no, false);
    expect(s.open(1)).toBe(true);
    expect(s.view(1, second.detection + 5, 2, no).zone).toBe(first.name);
    // zgoda na drugą strefę nie pozwala przejechać zakrętu między nimi z otwartym skrzydłem
    s.update(1, first.end + 1, 2, no, false);
    expect(s.open(1)).toBe(false);
    expect(s.view(1, first.end + 1, 2, no)).toMatchObject({ status: 'ready', zone: second.name });
    expect(s.update(1, second.activation + 1, 2, no, false)).toBe(true);
  });
  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: kto jedzie tuż za rywalem, otwiera skrzydło w każdej strefie, nigdy na hamulcu i nigdy między strefami',
    (trackId) => {
      const race = two({ trackId, drs: 'on' }, 4);
      const { zones } = race.drs;
      const used = new Set<number>();
      run(race, no, () => {
        for (const c of race.cars) {
          if (!c.drs) continue;
          const at = c.distance % race.track.length;
          const zone = zones.findIndex(({ activation: a, end: b }) =>
            a < b ? at >= a - 2 && at < b + 2 : at >= a - 2 || at < b + 2,
          );
          expect(zone, `${c.driverId} ${at.toFixed(0)} m`).toBeGreaterThanOrEqual(0);
          expect(braking(c.speed - c.acceleration / 60, c.acceleration)).toBe(false);
          used.add(zone);
        }
      });
      expect([...used].sort()).toEqual(zones.map((_, k) => k));
    },
  );
});

describe('DRS: w wyścigu', () => {
  it('na pierwszym okrążeniu nigdy się nie otwiera, także po naciśnięciu D, a hamulec nigdy nie działa z otwartym', () => {
    const race = two();
    race.submit({ type: 'drs', step: 0, driverId: 'prz', drs: 'manual' });
    let opened = 0;
    run(race, no, () => {
      if (race.step % 20 === 0 && race.phase === 'racing')
        race.submit({ type: 'drs', step: race.step, driverId: 'prz', drs: 'press' });
      for (const c of race.cars) {
        if (!c.drs) continue;
        opened++;
        expect(c.lap).toBeGreaterThan(1);
        // o hamowaniu decyduje prędkość z początku kroku, tak samo jak w symulacji
        expect(braking(c.speed - c.acceleration / 60, c.acceleration)).toBe(false);
        expect(c.finishTime).toBeNull();
      }
    });
    expect(opened).toBeGreaterThan(100);
  });

  it('automat i przycisk naciśnięty przed strefą dają co do bitu ten sam przejazd', () => {
    const go = (manual: boolean): Race => {
      const race = two();
      if (manual) race.submit({ type: 'drs', step: 0, driverId: 'prz', drs: 'manual' });
      let asked = false;
      return run(
        race,
        (r) => r.car('prz').distance > 2 * L - 200,
        () => {
          const me = race.car('prz');
          if (
            manual &&
            !me.drs &&
            ['ready', 'locked'].includes(race.drsView('prz').status) &&
            race.drsView('prz').gap
          ) {
            if (!asked) race.submit({ type: 'drs', step: race.step, driverId: 'prz', drs: 'press' });
            asked = true;
          } else asked = false;
        },
      );
    };
    const [auto, manual] = [go(false), go(true)];
    expect(auto.events.filter((e) => e.kind === 'drs').length).toBeGreaterThan(0);
    expect(manual.car('prz').distance).toBe(auto.car('prz').distance);
    expect(manual.car('prz').speed).toBe(auto.car('prz').speed);
  });

  it('naciśnięcie bez zgody nic nie zmienia i podaje powód', () => {
    const race = run(two(), (r) => r.time > 20);
    race.submit({ type: 'drs', step: race.step, driverId: 'prz', drs: 'press' });
    race.advance();
    expect(race.events.at(-1)).toMatchObject({ kind: 'drs-refused', driverId: 'prz' });
    expect(race.car('prz').penalty).toBe(0);
  });

  it('dyrekcja zamyka otwarte skrzydło w następnym kroku, a po włączeniu stara zgoda nie wraca', () => {
    const race = run(two(), (r) => r.car('prz').drs);
    expect(race.car('prz').drs).toBe(true);
    const order = (drsEnabled: boolean): void =>
      race.submit({ type: 'direction', step: race.step, driverId: 'prz', drsEnabled });
    order(false);
    race.advance();
    expect(race.car('prz').drs).toBe(false);
    expect(race.drsView('prz').status).toBe('off');
    order(true);
    for (let i = 0; i < 60; i++) race.advance();
    expect(race.car('prz').drs).toBe(false);
  });

  it('wyścig bez DRS nigdy nie otwiera skrzydła, a powtórzony wyścig zaczyna bez zgody', () => {
    const off = run(two({ drs: 'off' }), no);
    expect(off.events.some((e) => e.kind === 'drs')).toBe(false);
    const again = two();
    expect(again.drs.state.cars.every((c) => !c.open && c.grants.every((g) => g === null))).toBe(true);
  });

  it('strata na linii pomiaru to dokładny czas między autami, a nie wartość z tabeli', () => {
    const race = two();
    const line = L + race.drs.zones[0]!.detection;
    const times: Record<string, number> = {};
    let before = race.cars.map((c) => c.distance);
    run(
      race,
      (r) => r.cars.every((c) => c.distance > line + 1),
      () => {
        race.cars.forEach((c, i) => {
          if (before[i]! < line && c.distance >= line)
            times[c.driverId] = race.time - DT + (DT * (line - before[i]!)) / (c.distance - before[i]!);
        });
        before = race.cars.map((c) => c.distance);
      },
    );
    const [first, second] = Object.entries(times).sort((a, b) => a[1] - b[1]);
    const i = race.cars.findIndex((c) => c.driverId === second![0]);
    expect(race.drs.state.cars[i]!.grants[0]!.gap).toBeCloseTo(second![1] - first![1], 9);
  });

  it('ten sam przejazd prostą startową: z DRS szybciej na końcu, a wejście w zakręt nadal bezpieczne', () => {
    const go = (drs: boolean) => chase({ place: 'Rettifilo', gap: 0.7, me: 'normal', drs });
    const [on, off] = [go(true), go(false)];
    expect(on.top - off.top).toBeGreaterThan(5);
    expect(on.top - off.top).toBeLessThan(22);
    expect(Math.abs(on.entry - off.entry)).toBeLessThan(15);
    expect(on.timeMe).toBeLessThan(off.timeMe);
    // sam DRS nie wystarcza do wyprzedzenia z 0,7 s straty
    expect(on.passed).toBe(false);
  });

  it('wynik nie zależy od podziału na klatki', () => {
    const go = (steps: number): string => {
      const race = new Race(raceConfig(3));
      while (race.step < 60 * 200) for (let i = 0; i < steps && race.step < 60 * 200; i++) race.advance();
      return stateHash(race);
    };
    expect(new Set([1, 2, 4].map(go)).size).toBe(1);
  });
});
