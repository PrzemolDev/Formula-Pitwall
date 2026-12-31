import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FixedLoop, MAX_STEPS } from '../src/sim/loop.ts';
import { record, replay, stateHash, verify } from '../src/sim/replay.ts';
import { RaceSession } from '../src/sim/session.ts';
import { PLAYER_ID, RIVAL_ID, raceConfig } from '../src/sim/setup.ts';
import type { Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { finish, fullRace } from './helpers.ts';

const ORDERS: ReadonlyArray<[number, Tempo]> = [
  [100, 'attack'],
  [1500, 'save'],
  [4000, 'normal'],
  [9000, 'attack'],
];

describe('ten sam wynik niezależnie od okoliczności', () => {
  it('30, 60, 120 i nieregularne klatki dają identyczny stan po tylu samych krokach', () => {
    const run = (frame: (i: number) => number): string => {
      const race = fullRace(3);
      for (const [step, tempo] of ORDERS) race.submit({ type: 'tempo', step, driverId: PLAYER_ID, tempo });
      const loop = new FixedLoop(() => race.step < 14000 && race.advance());
      for (let i = 0; race.step < 14000; i++) loop.advance(frame(i));
      return stateHash(race);
    };
    const expected = run(() => 1 / 60);
    expect(run(() => 1 / 30)).toBe(expected);
    expect(run(() => 1 / 120)).toBe(expected);
    expect(run((i) => [0.004, 0.031, 0.0167, 0.25][i % 4]!)).toBe(expected);
  });

  it('po 20 sekundach liczba kroków jest taka sama przy każdej liczbie klatek', () => {
    for (const fps of [30, 60, 120, 144]) {
      let steps = 0;
      const loop = new FixedLoop(() => steps++);
      for (let i = 0; i < 20 * fps; i++) loop.advance(1 / fps);
      expect(steps).toBe(1200);
    }
  });

  it('zapis konfiguracji i poleceń odtwarza cały wyścig bit w bit', () => {
    const race = fullRace(3);
    for (const [step, tempo] of ORDERS) race.submit({ type: 'tempo', step, driverId: PLAYER_ID, tempo });
    finish(race);
    const rec = JSON.parse(JSON.stringify(record(race)));
    expect(stateHash(replay(rec))).toBe(rec.hash);
    rec.commands.pop();
    expect(stateHash(replay(rec))).not.toBe(rec.hash);
  });

  it('skrót wykrywa zmianę każdej danej, od której zależy dalszy przebieg', () => {
    const at = (): Race => {
      const race = fullRace(3);
      for (let i = 0; i < 9000; i++) race.advance();
      return race;
    };
    const base = stateHash(at());
    expect(stateHash(at())).toBe(base);
    const changes: Array<(r: Race) => void> = [
      (r) => (r.car(PLAYER_ID).held = !r.car(PLAYER_ID).held),
      (r) => (r.car(PLAYER_ID).heldAt = 5),
      (r) => (r.car(PLAYER_ID).lapStart += 1e-9),
      (r) => (r.car(PLAYER_ID).lateralSpeed += 1e-9),
      (r) => (r.car(PLAYER_ID).defendUntil = 77),
      (r) => r.submit({ type: 'tempo', step: r.step + 10, driverId: PLAYER_ID, tempo: 'save' }),
    ];
    for (const change of changes) {
      const race = at();
      change(race);
      expect(stateHash(race)).not.toBe(base);
    }
  });

  it('zapis z innej wersji modelu jazdy jest odrzucany', () => {
    const rec = record(fullRace(3));
    expect(() => replay(rec)).not.toThrow();
    expect(() => replay({ ...rec, model: 21 })).toThrow(/wersji/);
    expect(() => replay({ ...rec, model: rec.model + 1 })).toThrow(/wersji/);
    // wersja 22 nie znała zmiennej pogody, a wyścig ze stałą pogodą jest w niej taki sam co do bitu
    expect(verify({ ...rec, model: 22 }).matches).toBe(true);
  });

  it('zapis zrobiony, zanim zadziała ostatnie polecenie, też się odtwarza', () => {
    const race = fullRace(3);
    while (race.step < 3000) race.advance();
    race.submit({ type: 'tempo', step: 3300, driverId: PLAYER_ID, tempo: 'attack' });
    race.submit({ type: 'defend', step: 3500, driverId: PLAYER_ID });
    const rec = JSON.parse(JSON.stringify(record(race)));
    const again = replay(rec);
    expect(stateHash(again)).toBe(rec.hash);
    // także dalszy ciąg jest ten sam, bo oczekujące polecenia nie zginęły
    expect(again.waiting).toHaveLength(2);
    while (race.step < 4200) {
      race.advance();
      again.advance();
    }
    expect(again.car(PLAYER_ID).tempo).toBe('attack');
    expect(stateHash(again)).toBe(stateHash(race));
  });

  it('zapis z błędną liczbą kroków kończy się czytelnym błędem, a nie zawieszeniem', () => {
    const race = finish(fullRace(1));
    while (!race.over) race.advance();
    const rec = record(race);
    expect(() => replay({ ...rec, step: rec.step + 1 })).toThrow(/niespójny/);
    for (const step of [-1, 1.5, NaN, Infinity]) expect(() => replay({ ...rec, step })).toThrow(/uszkodzony/);
    expect(() => replay({ ...rec, rules: 'fia-1999' })).toThrow(/przepisach/);
  });

  it('serwer i dwóch graczy liczą to samo mimo opóźnienia poleceń', () => {
    // polecenie dostaje numer kroku z przyszłości, a do każdego uczestnika dociera po innym czasie
    const copies = [0, 1, 2].map(() => new Race(raceConfig(3)));
    const orders = [
      { sent: 700, step: 715, driverId: 'prz', type: 'tempo', tempo: 'attack' },
      { sent: 900, step: 915, driverId: 'lem', type: 'defend' },
      { sent: 901, step: 915, driverId: 'prz', type: 'defend' },
      { sent: 5200, step: 5215, driverId: 'fer', type: 'tempo', tempo: 'save' },
    ] as const;
    const delays = [1, 7, 13];
    for (let now = 0; now < 9000; now++) {
      copies.forEach((race, k) => {
        for (const { sent, ...command } of orders) if (sent + delays[k]! === now) race.submit(command);
        race.advance();
      });
      if (now % 300 === 0) expect(new Set(copies.map((c) => stateHash(c))).size).toBe(1);
    }
    expect(new Set(copies.map((c) => stateHash(c))).size).toBe(1);
  });

  it('długa przerwa jest nadrabiana w porcjach, bez zgubienia ani jednego kroku', () => {
    let steps = 0;
    const loop = new FixedLoop(() => steps++);
    expect(loop.advance(600)).toBe(MAX_STEPS);
    for (let i = 0; i < 30; i++) loop.advance(0);
    expect(steps).toBe(36000);
  });

  it('trzy kolejne wyścigi od zera są identyczne', () => {
    const hashes = [1, 2, 3].map(() => stateHash(finish(fullRace(3, 'attack'))));
    expect(new Set(hashes).size).toBe(1);
  });
});

describe('uprawnienia', () => {
  it('gracz steruje tylko swoim autem', () => {
    const s = new RaceSession(raceConfig(3), new Map([['gracz-1', PLAYER_ID]]));
    expect(s.setTempo('gracz-1', PLAYER_ID, 'attack').ok).toBe(true);
    expect(s.setTempo('gracz-1', RIVAL_ID, 'save').ok).toBe(false);
    expect(s.setTempo('obcy', PLAYER_ID, 'save').ok).toBe(false);
    s.race.advance();
    expect(s.race.car(PLAYER_ID).tempo).toBe('attack');
    expect(s.race.car(RIVAL_ID).tempo).toBe('normal');
    expect(s.race.log).toHaveLength(1);
  });

  it('obronę też można włączyć tylko swojemu autu', () => {
    const s = new RaceSession(raceConfig(3), new Map([['gracz-1', PLAYER_ID]]));
    expect(s.defend('gracz-1', RIVAL_ID).ok).toBe(false);
    expect(s.defend('gracz-1', PLAYER_ID).ok).toBe(true);
  });

  it('dwóch graczy nie może dostać tego samego auta', () => {
    const seats = new Map([
      ['a', PLAYER_ID],
      ['b', PLAYER_ID],
    ]);
    expect(() => new RaceSession(raceConfig(3), seats)).toThrow();
  });
});

it('symulacja nie używa grafiki, przeglądarki, losowości ani funkcji zależnych od silnika', () => {
  const files = ['../src/sim/', '../src/rules/'].flatMap((dir) =>
    readdirSync(new URL(dir, import.meta.url), { recursive: true })
      .map((f) => String(f).replaceAll('\\', '/')) // na Windowsie lista ma ukośniki wsteczne
      .filter((f) => f.endsWith('.ts'))
      .map((f) => dir + f),
  );
  expect(files).toContain('../src/sim/battle/driver.ts');
  for (const file of files) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    expect(code, file).not.toMatch(/from '(three|react)|window|document|performance|Date\b/);
    expect(code, file).not.toMatch(/Math\.(random|sin|cos|tan|exp|pow|hypot|atan2|log)\b/);
  }
});
