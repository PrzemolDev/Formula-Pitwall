import { describe, expect, it } from 'vitest';
import { BlackBox, reportFiles, withoutPrivate, type Caught } from '../src/app/bug-report.ts';
import { zip } from '../src/app/zip.ts';
import { Race } from '../src/sim/race.ts';
import { record } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, PLAYER_ID, setupConfig } from '../src/sim/setup.ts';
import { rerun } from '../tools/dev/bug.ts';
import { unzip } from '../tools/dev/zip.ts';

describe('zgłoszenie błędu', () => {
  it('paczka ZIP oddaje te same pliki, a uszkodzona nie przechodzi', () => {
    const files = { 'opis.txt': 'zażółć gęślą jaźń', 'obraz.png': new Uint8Array([0, 255, 80, 75, 5, 6, 1]) };
    const made = Buffer.from(zip(files));
    const back = unzip(made);
    expect([...back.keys()]).toEqual(Object.keys(files));
    expect(back.get('opis.txt')!.toString('utf8')).toBe(files['opis.txt']);
    expect([...back.get('obraz.png')!]).toEqual([...files['obraz.png']]);
    made[45]! ^= 1;
    expect(() => unzip(made)).toThrow(/uszkodzony/);
    expect(() => unzip(Buffer.from('nie zip'))).toThrow(/ZIP/);
  });

  it.each([
    ['at x (file:///C:/Users/Jan%20Kowalski/Desktop/gra.html:12:5)', 'at x (gra.html:12:5)'],
    ['brak pliku C:\\Users\\Jan Kowalski\\gra.html', 'brak pliku gra.html'],
    ['D:/Dokumenty/Moje gry/1-Gra/a.html', 'a.html'],
    ['/home/jan/gra/a.ts:3', 'a.ts:3'],
    ['ws://192.0.2.2:8080/gra?pokoj=ABC zamknięte', '(adres) zamknięte'],
    ['jan.kowalski@example.com', '(e-mail)'],
    ['Zosia wyprzedza Zosiaka', 'gracz lem wyprzedza Zosiaka'],
    ['Błąd: stan 3/4, tempo 12:30', 'Błąd: stan 3/4, tempo 12:30'],
  ])('usuwa prywatne dane: %s', (from, to) => {
    expect(withoutPrivate(from, { Zosia: 'gracz lem' })).toBe(to);
  });

  const drive = (): { race: Race; box: BlackBox } => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 3 }, 7));
    const box = new BlackBox();
    race.submit({ type: 'tempo', tempo: 'attack', driverId: PLAYER_ID, step: 900 });
    while (race.step < 2400) {
      race.advance();
      box.look(race);
    }
    return { race, box };
  };

  it('zapamiętuje ostatnie 20 sekund i odtwarza je co do kroku', () => {
    const { race, box } = drive();
    const past = box.of(race);
    expect(past).toHaveLength(200);
    expect(past.at(-1)!.krok - past[0]!.krok).toBe(199 * 6);
    const again = rerun(record(race), past);
    expect(again.problems).toEqual([]);
    expect(again.race.step).toBe(2400);
    // zapis z innego wyścigu nie miesza się z bieżącym
    expect(box.of(new Race(race.config))).toEqual([]);
  });

  it('wskazuje pierwszą chwilę, w której przebieg się różni', () => {
    const { race, box } = drive();
    const rec = record(race);
    const commands = rec.commands.map((c) => (c.step === 900 ? { ...c, step: 1500 } : c));
    const { problems } = rerun({ ...rec, commands }, box.of(race));
    expect(problems[0]!.rule).toMatch(/pierwsza różnica/);
    expect(problems[0]!.step).toBe(box.of(race)[0]!.krok);
  });

  it('nazwa gracza taka jak nazwa pola nie psuje raportu', async () => {
    const caught: Caught = {
      ...{ at: new Date(0), recording: null, history: [], names: { bledy: 'gracz prz' } },
      facts: { bledy: ['x'], sciezka: 'C:\\Gry\\a.html' },
      picture: Promise.resolve(null),
    };
    const files = await reportFiles(caught, '  ');
    expect(JSON.parse(files['raport.json'] as string)).toEqual({
      bledy: ['x'],
      sciezka: 'a.html',
      obrazZPanelami: null,
    });
    expect(files['opis.txt']).toBe('(bez opisu)\n');
    expect(files).not.toHaveProperty('wyscig.json');
  });
});
