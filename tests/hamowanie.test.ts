/** Hamowanie za rywalem (zlecenie do wersji 0.3.3): reakcja na auto z przodu nie może kosztować czasu po ustaniu zagrożenia. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { best, run, type Result } from '../tools/hamowanie.ts';
import { WITHOUT } from '../src/sim/battle/skills.ts';
import { Race } from '../src/sim/race.ts';

const [RETTIFILO, ROGGIA, ASCARI, PARABOLICA] = [0, 1, 4, 5];
type Case = Parameters<typeof run>[0];

const cases = (c: Partial<Case>): { c: Case; pair: Result; alone: Result } => {
  const full: Case = { kind: 'zwykłe', zone: RETTIFILO, gap: 0.2, mine: 'normal', his: 'normal', ...c };
  return { c: full, pair: run(full), alone: run(full, true) };
};

describe('hamowanie za rywalem', () => {
  // te próby mierzą samą jazdę za autem: od etapu 15 kierowca może zamiast niej zacząć manewr (zjazd na wolną stronę albo
  // plan wyjścia), a jego koszt i zysk sprawdza osobno ostatnia próba
  const all = { has: () => true } as unknown as ReadonlySet<string>;
  beforeEach(() => void WITHOUT.set('plan', all).set('hazard', all));
  afterEach(() => WITHOUT.clear());

  it('manewr zamiast jazdy za rywalem nigdy nie kończy się kontaktem, a po nagłym hamowaniu nie kosztuje czasu', () => {
    for (const kind of ['zwykłe', 'impuls'] as const)
      for (const zone of [RETTIFILO, ASCARI, PARABOLICA])
        for (const drs of [false, true]) {
          if (drs && zone !== RETTIFILO) continue;
          const plain = cases({ kind, zone, drs }).pair;
          WITHOUT.clear();
          const { pair } = cases({ kind, zone, drs });
          WITHOUT.set('plan', all).set('hazard', all);
          const name = `${kind}, zakręt ${zone}${drs ? ', DRS' : ''}`;
          expect(pair.contacts, name).toBe(0);
          expect(pair.minBody, name).toBeGreaterThan(1);
          // plan wyjścia oddaje czas w samym zakręcie, a zyskuje na następnej prostej, której ta próba już nie mierzy
          if (kind === 'impuls') expect(pair.time - plain.time, name).toBeLessThan(0.1);
        }
  });

  it('zwykłe hamowanie: szczyt zakrętu tak szybki jak solo i bez hamowania po ustaniu zagrożenia', () => {
    for (const zone of [RETTIFILO, ASCARI])
      for (const gap of [0.2, 0.4]) {
        const { c, pair, alone } = cases({ zone, gap });
        const name = `zakręt ${zone}, odstęp ${gap} s`;
        expect(pair.contacts, name).toBe(0);
        // w 0.3.2 na Rettifilo było to 70 zamiast 76 km/h
        expect(pair.apex, name).toBeGreaterThan(alone.apex * 0.96);
        expect(pair.wasted, name).toBeLessThan(0.1);
        expect(pair.time - best(c, pair, alone), name).toBeLessThan(0.2);
        expect(pair.minBody, name).toBeGreaterThan(4);
      }
  });

  it('krótki, mocny impuls: hamuje naprawdę mocno, a po puszczeniu hamulca przez rywala od razu wraca do swojego planu', () => {
    for (const zone of [RETTIFILO, PARABOLICA]) {
      const { c, pair, alone } = cases({ kind: 'impuls', zone });
      const early = pair.rows.filter((r) => r.t > 0.5 && r.t < 1.3);
      expect(Math.min(...early.map((r) => r.a))).toBeLessThan(-20);
      expect(pair.contacts).toBe(0);
      expect(pair.minBody).toBeGreaterThan(4);
      expect(pair.wasted).toBeLessThan(0.15);
      expect(pair.time - best(c, pair, alone)).toBeLessThan(0.2);
    }
  });

  it('obrona Q i rywal za trzecim autem: bez kontaktu i bez długiego hamowania po ustaniu zagrożenia', () => {
    for (const kind of ['obrona Q', 'za trzecim'] as const)
      for (const zone of [RETTIFILO, PARABOLICA]) {
        const { pair } = cases({ kind, zone, gap: 0.4 });
        expect(pair.contacts, `${kind} ${zone}`).toBe(0);
        expect(pair.wasted, `${kind} ${zone}`).toBeLessThan(0.2);
        expect(pair.minBody, `${kind} ${zone}`).toBeGreaterThan(3);
      }
  });

  it('stojące auto na drodze przejazdu: zatrzymuje się przed nim albo je omija, ale w nie nie wjeżdża', () => {
    for (const zone of [RETTIFILO, ROGGIA, ASCARI, PARABOLICA]) {
      const { pair } = cases({ kind: 'przeszkoda', zone, gap: 0.7 });
      expect(pair.contacts, `zakręt ${zone}`).toBe(0);
      expect(pair.minBody, `zakręt ${zone}`).toBeGreaterThan(1);
    }
  });

  it('po odpuszczonym ataku z otwartym DRS wraca na linię wyścigową, zamiast hamować na gorszym torze', () => {
    for (const kind of ['zwykłe', 'impuls'] as const) {
      const { c, pair, alone } = cases({ kind, zone: RETTIFILO, drs: true });
      expect(pair.contacts, kind).toBe(0);
      expect(pair.minBody, kind).toBeGreaterThan(4);
      // z odstępem do samego zderzaka kierowca zostawał po wewnętrznej i tracił tu ponad 0,5 s
      expect(pair.time - best(c, pair, alone), kind).toBeLessThan(0.3);
    }
  });

  it('zużyte opony u jednego z aut albo u obu: ani kontaktu, ani dłuższej straty za rywalem', () => {
    for (const [myWear, hisWear] of [
      [0.15, 0.15],
      [1, 0.15],
      [0.15, 1],
    ] as const)
      for (const kind of ['zwykłe', 'impuls'] as const)
        for (const zone of [RETTIFILO, ASCARI]) {
          const { c, pair, alone } = cases({ kind, zone, gap: 0.4, myWear, hisWear });
          const name = `${kind}, zakręt ${zone}, opony ${myWear} za ${hisWear}`;
          expect(pair.contacts, name).toBe(0);
          expect(pair.minBody, name).toBeGreaterThan(1.9);
          expect(pair.time - best(c, pair, alone), name).toBeLessThan(0.3);
        }
  });

  it('daleko za rywalem jedzie co do centymetra tak jak solo', () => {
    const { pair, alone } = cases({ zone: RETTIFILO, gap: 1.6 });
    expect(pair.time).toBeCloseTo(alone.time, 2);
    expect(pair.apex).toBeCloseTo(alone.apex, 2);
  });

  it('kolejność aut w tablicy nie zmienia jazdy aut jadących gęsiego', () => {
    const grid = ['a', 'b', 'c', 'd'].map((driverId, slot) => ({
      driverId,
      slot,
      pace: 1 + slot * 0.001,
      tempo: 'normal' as const,
    }));
    const [one, two] = [grid, [...grid].reverse()].map((g) => new Race({ trackId: 'monza', laps: 1, grid: g }));
    for (let k = 0; k < 60 * 45; k++) (one!.advance(), two!.advance());
    for (const { driverId } of grid) {
      const [x, y] = [one!.car(driverId), two!.car(driverId)];
      expect([y.distance, y.speed, y.lateral]).toEqual([x.distance, x.speed, x.lateral]);
    }
  });
});
