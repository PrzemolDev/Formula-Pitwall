import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inOrder, page, type Tile } from '../tools/dev/arkusz.ts';
import {
  allTasks,
  chosen,
  laptopResult,
  markdown,
  outcome,
  overall,
  parse,
  saved,
  spread,
  type Done,
  type Task,
} from '../tools/dev/audit.ts';
import { exactRuns, proofFor, sameWork, TWINS, WORKFLOW, type Job, type Run } from '../tools/dev/ci.ts';
import { differ, stock, type Index } from '../tools/dev/compare.ts';
import { namesPrint, ROOT, sha as digest } from '../tools/dev/env.ts';
import { shotState, verdictFor } from '../tools/dev/obrazy.ts';
import { smallest, ssim, type Picture } from '../tools/dev/png.ts';
import type { ReportData } from '../tools/dev/report.ts';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const task = (id: string, cores = 1, more: Partial<Task> = {}): Task => ({
  ...{ id, about: '', args: [], cores, usual: 1, memory: 1, bench: 'narzedzia', ...more },
});

describe('dowód z GitHub Actions', () => {
  const run: Run = {
    ...{ id: 7, event: 'push', status: 'completed', conclusion: 'success', head_sha: SHA, path: WORKFLOW },
    html_url: 'https://github.com/x/y/actions/runs/7',
  };
  const twin = TWINS[1]!;
  const job: Job = {
    ...{ name: twin.job, status: 'completed', conclusion: 'success', head_sha: SHA, html_url: 'https://github.com/x' },
    steps: [{ name: `Run ${twin.step}`, conclusion: 'success' }],
  };
  it('liczy się tylko dla dokładnie tego commita, zadania i kroku', () => {
    expect(proofFor(twin, run, [job], SHA).state).toBe('dobry');
    expect(proofFor(twin, run, [job], OTHER)).toMatchObject({ state: 'brak', why: expect.stringContaining(SHA) });
    expect(proofFor(twin, run, [{ ...job, head_sha: OTHER }], SHA).state).toBe('brak');
    expect(proofFor(twin, run, [{ ...job, conclusion: 'skipped' }], SHA).state).toBe('brak');
    expect(proofFor(twin, run, [{ ...job, steps: [] }], SHA).state).toBe('brak');
    expect(proofFor(twin, run, [], SHA).state).toBe('brak');
    expect(proofFor(twin, undefined, [], SHA).state).toBe('brak');
  });
  it('trwające zadanie każe czekać, a nie zakładać sukces', () => {
    const going = { ...run, status: 'in_progress', conclusion: null };
    expect(proofFor(twin, going, [{ ...job, status: 'in_progress', conclusion: null }], SHA).state).toBe('trwa');
    expect(proofFor(twin, going, [], SHA).state).toBe('trwa');
  });
  it('przebieg pull requesta sprawdza próbne scalenie, więc nie jest dowodem', () => {
    const pull = { ...run, id: 9, event: 'pull_request' };
    expect(exactRuns([pull, run, { ...run, id: 8, head_sha: OTHER }, { ...run, id: 3 }], SHA).map((r) => r.id)).toEqual(
      [7, 3],
    );
  });
  it('plik przebiegu nadal robi to, co zakłada audyt', () => {
    const workflow = readFileSync(join(ROOT, WORKFLOW), 'utf8');
    const here = { node: 'v22.1.0', platform: 'linux' };
    expect(sameWork(workflow, here)).toBeNull();
    expect(sameWork(workflow, { ...here, node: 'v24.1.0' })).toContain('Node 22');
    expect(sameWork(workflow, { ...here, platform: 'win32' })).toContain('win32');
    expect(sameWork(workflow.replace('/6', '/5'), here)).toContain('nie ma już');
    expect(sameWork(null, here)).toContain('nie ma');
  });
});

const picture = (paint: (x: number, y: number) => number, width = 240, height = 120): Picture => {
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) rgb.fill(paint(x, y), (y * width + x) * 3, (y * width + x) * 3 + 3);
  return { width, height, rgb };
};

describe('ocena obrazu', () => {
  const road = picture((x) => 90 + (x % 7));
  // tylne światło: 5 × 5 punktów na obrazie 240 × 120, czyli mniej niż 0,1% całości
  const lamp = picture((x, y) => (x >= 100 && x < 105 && y >= 60 && y < 65 ? 250 : 90 + (x % 7)));
  const big = (p: Picture): { picture: Picture; panels: string[] } => ({ picture: p, panels: ['pasek'] });
  it('zniknięcie małego światła jest alarmem, choć cały obraz mieści się w tolerancji', () => {
    const d = differ(big(lamp), big(road), 0.1);
    expect(d.percent).toBeLessThan(0.1);
    expect(d.ssim).toBeGreaterThan(0.99);
    expect(smallest(lamp, road).percent).toBeLessThan(25);
    const wider = picture((x, y) => (x >= 96 && x < 103 && y >= 60 && y < 67 ? 250 : 90 + (x % 7)));
    expect(differ(big(wider), big(road), 1).problems.map((p) => p.rule)).toEqual(['drobny element']);
  });
  it('zniknięty panel jest alarmem także przy tym samym obrazie', () => {
    const d = differ(big(road), { picture: road, panels: [] }, 0.1);
    expect(d.problems.map((p) => p.rule)).toEqual(['panele na ekranie']);
    expect(shotState('odniesienie', d.problems, null)).toBe('błąd');
    expect(shotState('odniesienie', d.problems, { wynik: 'dobrze', opis: '' })).toBe('błąd');
  });
  it('łagodna zmiana barwy większego pola jest alarmem, a tej samej wersji nigdy', () => {
    // o 10 stopni na jednej ósmej obrazu: żaden punkt nie przekracza tolerancji
    const kerb = picture((x) => 90 + (x % 7) + (x < 30 ? 10 : 0));
    const d = differ(big(road), big(kerb), 0.1);
    expect(d.percent).toBe(0);
    expect(d.problems.map((p) => p.rule)).toEqual(['łagodna zmiana barwy']);
    expect(shotState('odniesienie', d.problems, null)).toBe('zmiana do oceny');
    expect(differ(big(road), big(road), 0.1).problems).toEqual([]);
  });
  it('SSIM odróżnia zmianę jasności od zniknięcia kształtu', () => {
    expect(ssim(road, road)).toEqual({ mean: 1, worst: 1 });
    expect(
      ssim(
        road,
        picture((x) => 98 + (x % 7)),
      ).worst,
    ).toBeGreaterThan(ssim(lamp, road).worst);
  });
  it('brak wzorca nigdy nie daje „zgodne”', () => {
    expect(shotState(null, [], null)).toBe('niepełne');
    expect(shotState('odniesienie', [], null)).toBe('bez zmian względem odniesienia');
    expect(shotState('wzorzec', [], null)).toBe('zgodne ze wzorcem');
    const changed = [{ rule: 'obraz jak wzorzec' }];
    expect(shotState('odniesienie', changed, null)).toBe('zmiana do oceny');
    expect(shotState('odniesienie', changed, { wynik: 'dobrze', opis: 'x' })).toBe('zmiana obejrzana');
    expect(shotState('wzorzec', changed, { wynik: 'dobrze', opis: 'x' })).toBe('inne niż wzorzec');
    expect(shotState('wzorzec', [], { wynik: 'usterka', opis: 'x' })).toBe('usterka');
  });
  it('ocena bierze najdokładniejszy klucz, a pusta się nie liczy', () => {
    const all = {
      '*': { wynik: 'dobrze', opis: 'reszta' },
      'monza/noc-ulewa': { wynik: 'usterka', opis: 'koła' },
      'monza/noc-ulewa/start': { wynik: null, opis: '' },
    } as const;
    expect(verdictFor(all, 'monza/noc-ulewa/start')?.opis).toBe('koła');
    expect(verdictFor(all, 'monaco/noc-ulewa/start')?.opis).toBe('reszta');
    expect(verdictFor({}, 'monza/noc-ulewa/start')).toBeNull();
  });
  it('wzorce: gotowe, brakujące i zrobione w innych warunkach są liczone osobno', () => {
    const one = { version: '1', build: 'x', browser: 'A/1', date: '', why: '', panels: [] };
    const index: Index = { a: { ...one, data: 'demonstracyjne' }, b: { ...one, browser: 'A/2' }, c: one, d: one };
    const s = stock(['a', 'b', 'c', 'd', 'e'], index, {
      ...{ browser: 'A/1', names: ['demonstracyjne'], exists: (k: string) => k !== 'd' },
    });
    expect(s.ready).toEqual(['a']);
    expect(s.missing).toEqual(['d', 'e']);
    expect(s.unfit.map((u) => u.key)).toEqual(['b', 'c']);
  });
});

describe('zadania', () => {
  it('mieszczą się w rdzeniach, a karta graficzna idzie sama na końcu', async () => {
    let used = 0;
    const seen: string[] = [];
    const list = [task('karta', 1, { alone: true }), task('a', 3), task('b', 2), task('c', 1), task('d', 9)];
    await spread(list, 4, async (t) => {
      used += Math.min(4, t.cores);
      expect(used).toBeLessThanOrEqual(4);
      if (t.alone) expect(used).toBe(1);
      await new Promise((r) => setTimeout(r, 5));
      used -= Math.min(4, t.cores);
      seen.push(t.id);
    });
    expect(seen.at(-1)).toBe('karta');
    expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd', 'karta']);
  });
  it('mieszczą się w pamięci, ale zadanie większe od niej też się wykona', async () => {
    let taken = 0;
    const list = [task('duże', 1, { memory: 9 }), ...['a', 'b', 'c'].map((id) => task(id, 1, { memory: 2 }))];
    const seen = await spread(
      list,
      8,
      async (t) => {
        taken += t.memory;
        if (taken > 4) expect(taken).toBe(9);
        await new Promise((r) => setTimeout(r, 5));
        taken -= t.memory;
        return t.id;
      },
      4,
    );
    expect(seen).toHaveLength(4);
  });
  it('obejmują 12 zestawów zdjęć, sześć części testów i resztę test-full', () => {
    const all = allTasks();
    expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    expect(all.filter((t) => t.bench === 'zdjecia')).toHaveLength(12);
    for (const { task: id } of TWINS)
      expect(
        all.some((t) => t.id === id),
        id,
      ).toBe(true);
    // każda część test-full ma swoje zadanie; pogodę na Monzy robią zdjęcia
    const auto = readFileSync(join(ROOT, 'tools/dev/auto.ts'), 'utf8');
    const parts = [
      ...auto.slice(auto.indexOf('const PARTS'), auto.indexOf('const ONLY_IN_SOURCES')).matchAll(/^ {2}(\w+): /gm),
    ];
    const used = new Set(all.flatMap((t) => (t.args[1] === '--czesc' ? [t.args[2]] : [])));
    expect(parts.map((m) => m[1]).filter((p) => !used.has(p!))).toEqual(['pogoda']);
    expect(chosen(all, 'monza,typy').map((t) => t.id)).toHaveLength(5);
    expect(() => chosen(all, 'spa')).toThrow('spa');
  });
  it('literówka w opcji jest błędem', () => {
    expect(() => parse(['--bazaa', 'x'])).toThrow('bazaa');
    expect(() => parse(['--sha'])).toThrow('wartości');
    expect(parse(['--sha=x', '--bez-ci']).values.get('sha')).toBe('x');
  });

  const report = (verdict: string, cases: readonly object[] = []): string => JSON.stringify({ verdict, cases });
  it('proces, który padł, jest awarią, a jego wyniku nie da się wznowić', () => {
    const dir = mkdtempSync(join(tmpdir(), 'audyt-'));
    try {
      mkdirSync(join(dir, 'r'));
      const png = Buffer.from('obraz');
      writeFileSync(join(dir, 'r/a.png'), png);
      writeFileSync(join(dir, 'r/raport.json'), report('W TOKU', [{ id: 'x', status: 'PASS' }]));
      const done: Done = {
        ...{ key: 'k', code: 1, seconds: 1, when: '', report: 'r', files: { 'a.png': digest(png) }, note: '' },
      };
      expect(outcome(task('t'), dir, done, 'wykonane').status).toBe('ERROR');
      expect(outcome(task('t'), dir, { ...done, report: null }, 'wykonane').status).toBe('ERROR');
      writeFileSync(join(dir, 'r/raport.json'), report('PASS', [{ id: 'x', status: 'PASS' }]));
      expect(outcome(task('t'), dir, done, 'wykonane').status).toBe('PASS');
      expect(outcome(task('t'), dir, { ...done, code: null }, 'wykonane').status).toBe('ERROR');

      expect(saved(dir, 'k')).toBeNull();
      writeFileSync(join(dir, 'gotowe.json'), JSON.stringify(done));
      expect(saved(dir, 'k')).toEqual(done);
      expect(saved(dir, 'inne warunki')).toBeNull();
      writeFileSync(join(dir, 'r/a.png'), 'podmieniony');
      expect(saved(dir, 'k')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it('brak czegokolwiek wymaganego to nigdy PASS', () => {
    const [good, none] = [{ status: 'PASS' }, { status: 'NIEPEŁNY' }] as const;
    expect(overall([good], ['zgodne ze wzorcem', 'zmiana obejrzana'])).toBe('PASS');
    expect(overall([good], ['zmiana do oceny'])).toBe('NIEPEŁNY');
    expect(overall([good], ['niepełne'])).toBe('NIEPEŁNY');
    expect(overall([good, none], [])).toBe('NIEPEŁNY');
    expect(overall([none], ['usterka'])).toBe('FAIL');
    expect(overall([good, { status: 'ERROR' }], ['usterka'])).toBe('ERROR');
    expect(overall([], [])).toBe('ERROR');
  });
  it('pomiar z laptopa musi dotyczyć tego samego commita', () => {
    // nazwy prób i lista zmian jak w prawdziwym raporcie: audyt wkłada do kopii swoje narzędzia
    const data = (commit: string, status = 'PASS', changed = ['M tools/dev/auto.ts', '?? scenariusze/x.json']) =>
      ({
        code: { git: { commit, changed } },
        cases: ['suchy dzień, 4 auta', 'nocna ulewa, próbnie 22 auta'].map((id) => ({ id: `płynność: ${id}`, status })),
      }) as unknown as ReportData;
    expect(laptopResult(data(SHA), SHA).cases).toHaveLength(2);
    expect(laptopResult(data(SHA, 'PASS', [' M src/sim/race.ts']), SHA).why).toContain('zmienione pliki');
    const four = data(SHA);
    expect(laptopResult({ ...four, cases: four.cases.slice(0, 1) }, SHA).why).toContain('22');
    expect(laptopResult(data(OTHER), SHA).why).toContain('innego commita');
    expect(laptopResult(data(SHA, 'SKIP'), SHA).cases).toHaveLength(0);
    expect(laptopResult(null, SHA).cases).toHaveLength(0);
  });
});

describe('arkusz i raport', () => {
  const tile = (key: string, tone: Tile['tone'], percent: number, small = 0): Tile => ({
    ...{
      key,
      tone,
      percent,
      small,
      ssim: 1,
      track: 'monza',
      scenario: 'noc-ulewa',
      shot: 'start',
      state: tone,
      why: '<b>',
    },
    ...{ files: { now: 'a.png' }, before: 'wersja odniesienia' },
  });
  it('największe odstępstwa są pierwsze, a mały zniknięty element nie ginie na końcu', () => {
    const list = [
      tile('dobre', 'good', 0),
      tile('duza', 'look', 5),
      tile('lampa', 'look', 0.05, 90),
      tile('blad', 'bad', 0),
    ];
    expect(inOrder(list).map((t) => t.key)).toEqual(['blad', 'lampa', 'duza', 'dobre']);
    const html = page('Audyt', list, []);
    expect(html).not.toContain('<b></p>');
    expect(html.indexOf('blad')).toBeLessThan(html.indexOf('dobre'));
  });
  it('raport podaje błąd i polecenie, które powtarza tylko to zadanie', () => {
    const md = markdown(
      {
        ...{ wynik: 'FAIL', czescChmurowa: 'FAIL', sekundy: 3, badany: SHA, odniesienie: null, pr: null, zmiany: null },
        ...{
          pullRequest: null,
          narzedzia: { zgodneZBadanym: true, odcisk: 'x' },
          srodowisko: {},
          actions: { url: '', notes: [] },
        },
        ...{
          wzorce: { gotowe: 0, brakujace: 60, niezgodne: [] },
          etapy: { zadania: 3 },
          przebiegi: [],
          obrazy: [],
          ruch: [],
        },
        zadania: [
          {
            ...{ id: 'seria', opis: '', wynik: 'FAIL', zrodlo: 'wykonane', sekundy: 3, uwagi: 'krotki #3' },
            ...{ link: null, raport: null, powtorz: 'npm run audit -- --zadania seria' },
          },
        ],
      },
      [],
      () => 'npm run audit',
    );
    expect(md).toContain('**seria**: FAIL');
    expect(md).toContain('--zadania seria');
    expect(md).toContain('brakujące 60');
    expect(md).toContain('Najdłuższy etap: zadania');
  });
});

describe('nazwy w zbudowanej grze', () => {
  it('gra z innymi nazwami nie uchodzi za gotową', () => {
    const folder = mkdtempSync(join(tmpdir(), 'nazwy-'));
    try {
      writeFileSync(join(folder, 'ustawienia.json'), '{"a":1}');
      const first = namesPrint(folder);
      expect(first).not.toBe(namesPrint(null));
      expect(namesPrint(folder)).toBe(first);
      writeFileSync(join(folder, 'ustawienia.json'), '{"a":2}');
      expect(namesPrint(folder)).not.toBe(first);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
