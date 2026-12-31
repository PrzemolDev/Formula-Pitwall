import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Game, Snapshot } from '../src/app/game.ts';
import { DEFAULT_KEYS, readKeys } from '../src/app/keys.ts';
import { pitView } from '../src/app/pit-view.ts';
import { gapTrends } from '../src/app/trend.ts';
import { tyreView } from '../src/app/tyres.ts';
import { boostAllowed, boostVerdict, type BoostFacts } from '../src/rules/energy.ts';
import { defenceVerdict, moveVerdict } from '../src/rules/racecraft.ts';
import { Race } from '../src/sim/race.ts';
import { raceConfig } from '../src/sim/setup.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { PitBox } from '../src/ui/hud/Dock.tsx';
import { fitsFull, layoutOf } from '../src/ui/hud/layout.ts';
import { keyCap, passing, pitTile, SHORTEST, shortReason } from '../src/ui/hud/model.ts';

const ME = 'prz';
const race = (more: Partial<RaceConfig> = {}): Race => new Race({ ...raceConfig(3), drs: 'on', ...more });
const until = (r: Race, ready: (r: Race) => boolean): Race => {
  while (!ready(r)) {
    if (r.over) throw new Error('Wyścig skończył się wcześniej.');
    r.advance();
  }
  return r;
};

describe('układ HUD-u', () => {
  it('w każdym typowym oknie panele dostają co najmniej tyle miejsca, ile potrzebują', () => {
    for (const [w, h] of [
      [1280, 720],
      [1366, 768],
      [1920, 1080],
      [2560, 1440],
    ] as const)
      for (const scale of [80, 100, 130]) {
        const { zoom } = layoutOf(w, h, scale);
        expect(fitsFull(w, h)).toBe(true);
        expect(w / zoom).toBeGreaterThan(1265);
        expect(h / zoom).toBeGreaterThan(685);
      }
    expect(layoutOf(1366, 768, 100)).toEqual({ zoom: 1, compact: true, wide: false });
    expect(layoutOf(1920, 1080, 100)).toEqual({ zoom: 1, compact: false, wide: false });
    expect(layoutOf(2560, 1440, 100)).toEqual({ zoom: 1.25, compact: false, wide: true });
  });

  it('telefon i małe okno zostają przy prostym HUD-zie', () => {
    for (const [w, h] of [
      [844, 390],
      [390, 844],
      [1024, 576],
      [1200, 1900],
    ] as const)
      expect(fitsFull(w, h)).toBe(false);
  });
});

describe('polecenia', () => {
  it('każdy powód blokady ma napis, który mieści się na przycisku', () => {
    const free: BoostFacts = {
      ...{ waiting: false, opening: false, done: false, inPits: false, burst: false, loose: false },
      ...{ neutral: false, yellow: false, braking: false, turning: false },
    };
    const reasons = (Object.keys(free) as Array<keyof BoostFacts>).map(
      (k) => boostAllowed({ ...free, [k]: true }).reason,
    );
    reasons.push(boostVerdict({ ...free, enough: false }).reason);
    const calm = { beingLapped: false, gapBehind: 0.5, alongside: false, braking: false, moves: 0 };
    for (const change of [
      ...[{ beingLapped: true }, { gapBehind: null }, { alongside: true }, { braking: true }, { moves: 5 }],
    ]) {
      reasons.push(defenceVerdict({ ...calm, ...change }).reason);
      const move = moveVerdict({ ...calm, ...change });
      if (!move.allowed) reasons.push(move.reason);
    }
    // odmowa obrony podczas neutralizacji i powód, którego jeszcze nikt nie skrócił
    reasons.push('podczas neutralizacji nikt nie wyprzedza', 'zupełnie nowy, długi powód odmowy');
    expect(reasons.every(Boolean)).toBe(true);
    for (const r of reasons) expect(shortReason(r).length, `${r}: ${shortReason(r)}`).toBeLessThanOrEqual(SHORTEST);
  });

  it('każdy klawisz, który można przypisać, mieści się na przycisku', () => {
    expect(['Space', 'Enter', 'Numpad4', 'KeyB', 'Digit1'].map(keyCap)).toEqual(['␣', '↵', 'N4', 'B', '1']);
  });

  it('odpowiedź na „czy wolno wyprzedzać” zapowiada flagę przed autem i zna przejazd przez metę', () => {
    const at = (distance: number, more: object): Snapshot =>
      ({
        ...{ me: ME, phase: 'racing', control: null, yellow: [], yellowHere: null },
        rows: [{ id: ME, distance, finishTime: null, out: null, inPit: null }],
        ...more,
      }) as unknown as Snapshot;
    const yellow = [[0, 1800]] as const;
    expect(passing(at(5000, {}), 5793)).toEqual({ quiet: false, ban: null, flagAhead: false });
    expect(passing(at(5300, { yellow }), 5793).flagAhead).toBe(true);
    expect(passing(at(2500, { yellow }), 5793).flagAhead).toBe(false);
    expect(passing(at(100, { yellow, yellowHere: { corner: 'Ascari', who: null } }), 5793).ban).toMatch(/żółta flaga/);
  });

  it('nowy klawisz nie odbiera klawisza ustawionego przez gracza', () => {
    const { detail, ...old } = DEFAULT_KEYS;
    expect(readKeys(old)).toEqual(DEFAULT_KEYS);
    const mine = readKeys({ ...old, boost: detail });
    expect(mine.boost).toBe(detail);
    expect(mine.detail).not.toBe(detail);
    expect(new Set(Object.values(mine)).size).toBe(Object.keys(mine).length);
  });
});

/** Migawka z tym, czego potrzebuje kafelek boksów. */
function snapshot(r: Race, more: Partial<Snapshot> = {}): Snapshot {
  const car = r.car(ME);
  const me = { id: ME, out: car.out, finishTime: car.finishTime, position: 1, lap: car.lap };
  return {
    ...{ me: ME, rows: [me], net: null, answer: null, keys: DEFAULT_KEYS },
    pit: pitView(r, ME, null, tyreView(r, ME, null)),
    ...more,
  } as unknown as Snapshot;
}
const draw = (s: Snapshot): string =>
  renderToStaticMarkup(
    createElement(PitBox, { game: {} as Game, m: pitTile(s), open: false, toggle: () => undefined }),
  );

describe('kafelek boksów', () => {
  it('potwierdzony zjazd ma pełny numer okrążenia, status i oba przyciski, a po decyzji przyciski znikają', () => {
    const r = until(race({ laps: 60 }), (x) => x.car(ME).lap >= 1);
    expect(draw(snapshot(r))).toMatch(/Boksy.*Strategia/);
    r.submit({ type: 'pit', step: r.step, driverId: ME, lap: 57, compound: 'H' });
    r.advance();
    const set = draw(snapshot(r));
    expect(set).toMatch(/Zjazd, okr\. 57/);
    expect(set).toMatch(/potwierdzony/);
    expect(set).toMatch(/Zmień/);
    expect(set).toMatch(/Odwołaj/);
    const s = snapshot(r);
    const locked = draw({ ...s, pit: { ...s.pit!, committed: true } });
    expect(locked).toMatch(/już nie zmienisz/);
    expect(locked).not.toMatch(/Zmień|Odwołaj/);
  });
});

describe('zmiana odstępu', () => {
  it('milczy bez porównania, liczy ją w tym samym miejscu toru, a po zmianie pozycji i neutralizacji zaczyna od nowa', () => {
    const r = race({ laps: 6 });
    const L = r.track.length;
    until(r, (x) => x.car(ME).distance > 0.5 * L);
    const early = gapTrends(r, ME);
    for (const t of [early.ahead, early.behind]) if (t) expect(t.rate).toBeNull();

    let counted = 0;
    let resets = 0;
    while (!r.over && r.car(ME).distance < 5 * L) {
      for (let i = 0; i < 30; i++) r.advance();
      const since = r.time - 60;
      const fresh = r.events.some(
        (e) => e.kind === 'pass' && e.time > since && (e.driverId === ME || e.rivalId === ME),
      );
      const { ahead, behind } = gapTrends(r, ME);
      for (const t of [ahead, behind]) {
        if (!t) continue;
        if (fresh) {
          expect(t.rate).toBeNull();
          resets++;
        } else if (t.rate !== null) {
          counted++;
          // pierwszy i ostatni punkt wykresu to dokładnie te odstępy, z których powstała zmiana
          expect(t.history.at(-1)! - t.history[0]!).toBeCloseTo(t.rate, 9);
          expect(t.history.every((g) => g >= 0 && g < 60)).toBe(true);
        }
      }
    }
    expect(counted).toBeGreaterThan(20);
    expect(resets).toBeGreaterThan(0);
  });
});
