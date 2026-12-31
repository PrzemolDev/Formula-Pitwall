import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Race } from '../src/sim/race.ts';
import { takeProfile } from '../tools/dev/browser.ts';
import { judge } from '../tools/dev/compare.ts';
import { badPicture, difference, readPng, shrink, sideBySide, writePng, type Picture } from '../tools/dev/png.ts';
import { SCENARIOS } from '../tools/dev/env.ts';
import { compare, runRace } from '../tools/dev/race.ts';
import { EXIT, Report, type Case } from '../tools/dev/report.ts';
import { configOf, loadScenarios, missingIn, readScenario } from '../tools/dev/scenario.ts';
import { smoothness } from '../tools/dev/visual.ts';
import { inShort, testsFor, trials, trialsFor, withinBudget } from '../tools/dev/suites.ts';

const short = readScenario({ id: 'proba', laps: 1 }, 'proba');
const picture = (
  paint: (x: number, y: number) => readonly [number, number, number],
  width = 40,
  height = 30,
): Picture => {
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgb.set(paint(x, y), (y * width + x) * 3);
  return { width, height, rgb };
};

describe('scenariusze', () => {
  it('nieznany tor w obcym pliku nie zatrzymuje wybranego scenariusza, a sprawdzenie całości go wykrywa', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scenariusze-'));
    try {
      writeFileSync(join(dir, 'dobry.json'), JSON.stringify({ id: 'dobry' }));
      writeFileSync(join(dir, 'nowy.json'), JSON.stringify({ id: 'nowy', track: 'nieznany' }));
      expect(loadScenarios(dir, ['dobry']).map((s) => s.id)).toEqual(['dobry']);
      expect(() => loadScenarios(dir, ['nowy'])).toThrow('nie ma toru „nieznany”');
      expect(() => loadScenarios(dir)).toThrow('nie ma toru „nieznany”');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it('wszystkie pliki są poprawne i dają konfigurację', () => {
    for (const s of loadScenarios(SCENARIOS)) expect(configOf(s, s.seed).grid.length, s.id).toBeGreaterThan(0);
  });
  it('literówka w polu jest błędem, a nie cichym pominięciem', () => {
    expect(() => readScenario({ id: 'x', lapz: 3 }, 'x')).toThrow('lapz');
    expect(() => readScenario({ id: 'x', track: 'atlantyda' }, 'x')).toThrow('atlantyda');
  });
  it('nieznane grze ustawienie pomija scenariusz, a dzień i sucho znaczą dotychczasową grę', () => {
    expect(missingIn({ nieznane: 'tak' })).toEqual(['nieznane=tak']);
    const r = runRace({ ...short, setup: { nieznane: 'tak' } }, 1);
    expect([r.status, r.steps]).toEqual(['SKIP', 0]);
  });
});

describe('kontrola wyścigu', () => {
  it('dobry wyścig przechodzi, a złamana zasada ma pierwszy zły krok i historię', () => {
    expect(runRace(short, 1).problems).toEqual([]);
    const spoil = (race: Race): void => {
      if (race.step === 1500) race.cars[0]!.speed = NaN;
    };
    const advance = Race.prototype.advance;
    try {
      Race.prototype.advance = function (this: Race): void {
        spoil(this);
        if (this.step < 1500) return advance.call(this);
        // dalej tylko licznik, bo popsuty wyścig nie musi się skończyć
        Object.assign(this, { step: this.step + 1 });
      };
      const r = runRace(short, 1, { stopAt: 1510 });
      expect(r.status).toBe('FAIL');
      expect(r.problems[0]).toMatchObject({ rule: 'liczby są poprawne', step: 1501, driverId: 'fer' });
      expect(r.history.length).toBeGreaterThan(50);
    } finally {
      Race.prototype.advance = advance;
    }
  });
  it('niespełnione oczekiwanie i nieistniejąca liczba są błędem', () => {
    const race = new Race(configOf(short, 1));
    expect(compare({ finished: 4 }, { finished: { eq: 4 }, 'events.sc': { max: 0 } }, race)).toEqual([]);
    expect(compare({ finished: 3 }, { finished: { eq: 4 } }, race)).toHaveLength(1);
    expect(compare({ finished: 4 }, { finishedd: { min: 0 } }, race)).toHaveLength(1);
  });
});

describe('zrzuty', () => {
  const lively = picture((x, y) => [x * 6, y * 8, (x * y) % 256]);
  it('zapis i odczyt PNG dają ten sam obraz', () => {
    expect(readPng(writePng(lively))).toEqual(lively);
  });
  it('wykrywa brak pliku, pustą klatkę, zły rozmiar i ucięty plik', () => {
    const good = writePng(lively);
    expect(badPicture(good, 40, 30)).toBeNull();
    expect(badPicture(null, 40, 30)).toContain('brak');
    expect(badPicture(writePng(picture(() => [0, 0, 0])), 40, 30)).toContain('pusta');
    expect(badPicture(good, 80, 60)).toContain('rozmiar');
    expect(badPicture(good.subarray(0, 60), 40, 30)).not.toBeNull();
  });
  it('mapa różnic liczy zmienione punkty', () => {
    const changed = picture((x, y) => (x < 4 ? [255, 255, 255] : [x * 6, y * 8, (x * y) % 256]));
    expect(difference(lively, lively).percent).toBe(0);
    expect(difference(lively, changed).percent).toBeCloseTo(10, 0);
  });
  it('pomniejsza przez uśrednienie i składa obrazy obok siebie', () => {
    const half = shrink(
      picture((x) => (x % 2 ? [100, 0, 0] : [0, 0, 0])),
      2,
    );
    expect([half.width, half.height, half.rgb[0]]).toEqual([20, 15, 50]);
    const both = sideBySide([lively, half].map((p) => ({ ...p, height: 15 })));
    expect([both.width, both.height]).toEqual([60, 15]);
    expect(both.rgb[40 * 3]).toBe(50);
  });
  it('porównanie z wzorcem wskazuje miejsce zmiany i brakujący panel', () => {
    const corner = picture((x, y) => (x > 30 && y > 22 ? [255, 255, 255] : [x * 6, y * 8, (x * y) % 256]));
    const panels = { before: ['tower', 'topbar'], now: ['tower', 'topbar'] };
    expect(judge(lively, lively, 0, panels).problems).toEqual([]);
    const [found] = judge(lively, corner, 1, panels).problems;
    expect(found!.actual).toContain('u dołu po prawej');
    // zmiana mniejsza niż tolerancja ujęcia przechodzi, ale zniknięcie panelu nigdy
    expect(judge(lively, corner, 20, panels).problems).toEqual([]);
    const gone = judge(lively, lively, 100, { ...panels, now: ['topbar'] }).problems;
    expect(gone).toEqual([{ rule: 'panele na ekranie', expected: 'tower', actual: 'zniknęły' }]);
  });
});

describe('profil przeglądarki', () => {
  it('równoległe przebiegi biorą różne stałe foldery, a ślad po zabitym nie blokuje', () => {
    const dir = mkdtempSync(join(tmpdir(), 'profile-'));
    writeFileSync(join(dir, 'pitwall-profil-1.zajety'), '999999999');
    const [a, b] = [takeProfile(dir), takeProfile(dir)];
    expect([a.path, b.path].map((p) => p.slice(-1))).toEqual(['1', '2']);
    rmSync(a.lock);
    expect(takeProfile(dir).path).toBe(a.path);
  });
});

describe('płynność', () => {
  it('liczy średnią, percentyle i najwolniejszy procent klatek', () => {
    // 98 klatek po 5 ms i dwie po 50 ms
    const s = smoothness([...Array.from({ length: 98 }, () => 5), 50, 50]);
    expect(s).toEqual({ fps: 169.5, p50: 5, p95: 5, p99: 50, low1: 20 });
    expect(smoothness([]).fps).toBe(0);
  });
});

describe('raport', () => {
  const base: Case = {
    id: 'a',
    kind: 'wyścig',
    status: 'PASS',
    required: true,
    seconds: 1,
    note: '',
    problems: [],
    again: '',
  };
  const verdict = (...cases: Array<Partial<Case>>): string => {
    const log = console.log;
    console.log = () => undefined;
    try {
      const r = new Report('proba', mkdtempSync(join(tmpdir(), 'raport-')), '');
      for (const c of cases) r.add({ ...base, ...c });
      const code = r.finish();
      const saved = JSON.parse(readFileSync(join(r.dir, 'raport.json'), 'utf8')) as { verdict: keyof typeof EXIT };
      expect(EXIT[saved.verdict]).toBe(code);
      return saved.verdict;
    } finally {
      console.log = log;
    }
  };
  it('pominięta wymagana próba nie daje zielonego wyniku, a pusty przebieg jest awarią', () => {
    expect(verdict({})).toBe('PASS');
    expect(verdict({}, { status: 'SKIP', required: false })).toBe('PASS');
    expect(verdict({}, { status: 'SKIP' })).toBe('NIEPEŁNY');
    expect(verdict({ status: 'FAIL' }, { status: 'SKIP' })).toBe('FAIL');
    expect(verdict({ status: 'FAIL' }, { status: 'ERROR' })).toBe('ERROR');
    expect(verdict()).toBe('ERROR');
  });
});

describe('wybór testów po zmianie', () => {
  /** Czasy na stałe, bo zmierzone na tym komputerze zmieniają się z każdym przebiegiem. */
  const lasts = (key: string): number => (key.endsWith('uszkodzenia.test.ts') ? 8 : 5);
  it('błąd testu to treść i miejsce, bez stosu', () => {
    const stack =
      'AssertionError: jest 1, ma być 2\n    at C:\\gra\\tests\\state.test.ts:12:4\n    at vitest/run.js:1:1';
    expect(inShort(stack)).toBe('AssertionError: jest 1, ma być 2 (tests/state.test.ts:12)');
  });
  it('zmiana uszkodzeń uruchamia ich testy, a niewybrane są wymienione', () => {
    const { run, left } = withinBudget(testsFor(['src/sim/damage.ts']), 12, lasts);
    expect(run).toContain('tests/uszkodzenia.test.ts');
    expect(left.length).toBeGreaterThan(0);
  });
  it('najbliższy test idzie także wtedy, gdy sam nie mieści się w budżecie', () => {
    expect(withinBudget(testsFor(['src/sim/damage.ts']), 4, lasts).run).toContain('tests/uszkodzenia.test.ts');
  });
  it('plik bez reguły uruchamia wszystkie próby w przeglądarce', () => {
    expect(trials().length).toBeGreaterThan(20);
    expect(trialsFor(['src/cos-nowego.ts']).length).toBe(trials().length);
    expect(trialsFor(['docs/x.md'])).toEqual([]);
    expect(new Set(trialsFor(['src/audio/radio.ts']).map((t) => t.name))).toEqual(new Set(['radio', 'dzwiek']));
  });
});
