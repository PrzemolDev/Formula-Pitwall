import { describe, expect, it } from 'vitest';
import {
  defenceVerdict,
  leadNeeded,
  moveVerdict,
  roomVerdict,
  type DefenceFacts,
  type RoomFacts,
} from '../src/rules/racecraft.ts';
import { allow, compareMoments, forbid, resolve } from '../src/rules/types.ts';

const room = (f: Partial<RoomFacts>): ReturnType<typeof roomVerdict> =>
  roomVerdict({
    lead: 0.5,
    inside: true,
    speedRatio: 1,
    withinTrack: true,
    settled: true,
    abreast: 2,
    beingLapped: false,
    ...f,
  });
const facts: DefenceFacts = { moves: 0, braking: false, alongside: false, gapBehind: 0.5, beingLapped: false };

describe('prawo do miejsca w zakręcie', () => {
  it('po wewnętrznej wystarcza oś dokładnie przy lusterku, milimetr mniej już nie', () => {
    const need = leadNeeded(true);
    expect(need).toBeCloseTo(-1.27, 9);
    expect(room({ lead: need }).allowed).toBe(true);
    expect(room({ lead: need - 0.001 }).allowed).toBe(false);
  });

  it('po zewnętrznej oś musi być przed osią rywala, równo nie wystarcza', () => {
    expect(room({ inside: false, lead: 0 }).allowed).toBe(false);
    expect(room({ inside: false, lead: 0.001 }).allowed).toBe(true);
  });

  it('samo położenie nie wystarcza: liczy się kontrola, szerokość toru, moment manewru i liczba aut', () => {
    expect(room({ speedRatio: 1.2 })).toMatchObject({ allowed: false, reason: 'za szybko na wejściu' });
    expect(room({ withinTrack: false }).allowed).toBe(false);
    expect(room({ settled: false }).allowed).toBe(false);
    expect(room({ abreast: 3 })).toMatchObject({ allowed: false, rule: 'WALKA-03' });
    expect(room({ beingLapped: true })).toMatchObject({ allowed: false, rule: 'WALKA-11' });
  });
});

describe('obrona', () => {
  it('jest dozwolona, gdy ktoś jedzie blisko z tyłu, i niedozwolona dla auta dublowanego', () => {
    expect(defenceVerdict(facts).allowed).toBe(true);
    expect(defenceVerdict({ ...facts, gapBehind: null }).allowed).toBe(false);
    expect(defenceVerdict({ ...facts, gapBehind: 1.6 }).allowed).toBe(false);
    expect(defenceVerdict({ ...facts, beingLapped: true })).toMatchObject({ allowed: false, rule: 'WALKA-11' });
  });

  it('daje jeden ruch na prostej, nigdy podczas hamowania ani gdy rywal jest obok', () => {
    expect(moveVerdict(facts).allowed).toBe(true);
    expect(moveVerdict({ ...facts, moves: 1 })).toMatchObject({ allowed: false, rule: 'WALKA-05' });
    expect(moveVerdict({ ...facts, braking: true })).toMatchObject({ allowed: false, rule: 'WALKA-07' });
    expect(moveVerdict({ ...facts, alongside: true })).toMatchObject({ allowed: false, rule: 'WALKA-06' });
  });
});

describe('fundament przepisów', () => {
  it('zakaz zawsze wygrywa ze zgodą, niezależnie od kolejności', () => {
    const no = forbid('WALKA-07', 'nie');
    expect(resolve([allow('WALKA-05'), no]).allowed).toBe(false);
    expect(resolve([no, allow('WALKA-05')]).allowed).toBe(false);
    expect(resolve([allow('WALKA-05')]).allowed).toBe(true);
  });

  it('zdarzenia układają się według czasu, potem ważności, a na końcu identyfikatora', () => {
    const e = [
      { time: 2, priority: 0, driverId: 'a' },
      { time: 1, priority: 1, driverId: 'a' },
      { time: 1, priority: 0, driverId: 'c' },
      { time: 1, priority: 0, driverId: 'b' },
    ];
    expect([...e].sort(compareMoments).map((x) => e.indexOf(x))).toEqual([3, 2, 1, 0]);
    expect(
      [...e]
        .reverse()
        .sort(compareMoments)
        .map((x) => e.indexOf(x)),
    ).toEqual([3, 2, 1, 0]);
  });
});
