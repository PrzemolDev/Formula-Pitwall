import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { lapsAt } from '../src/sim/forecast.ts';
import { FixedLoop } from '../src/sim/loop.ts';
import { DT, STEPS_PER_SECOND } from '../src/sim/params.ts';
import { stopWindow, suggested } from '../src/sim/pit/advice.ts';
import { startPlans } from '../src/sim/pit/plan.ts';
import { planStop, usualService } from '../src/sim/pit/crew.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { PIT } from '../src/sim/pit/params.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import type { Compound } from '../src/sim/pit/state.ts';
import { skipToTrial, trial, TRIAL_LAP, type TrialId } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, raceConfig, setupConfig } from '../src/sim/setup.ts';
import { getTrack, TRACKS } from '../src/sim/track.ts';
import { freshTyres } from '../src/sim/tyres.ts';
import type { EventKind, RaceConfig } from '../src/sim/types.ts';
import { crowd } from '../tools/boksy.ts';

const ME = 'prz';
/** Próba od miejsca, w którym gracz dostaje sterowanie. */
function begin(id: TrialId): Race {
  const { config } = trial(id)!;
  const race = new Race({ ...config, grid: config.grid.map((g) => (g.driverId === ME ? { ...g } : g)) });
  skipToTrial(race);
  return race;
}
const box = (race: Race, compound: Compound | null = 'M', lap = TRIAL_LAP, driverId = ME): void => {
  race.submit({ type: 'pit', step: race.step, driverId, compound, lap });
  race.advance();
};
const until = (race: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (race.over) throw new Error('Wyścig skończył się wcześniej.');
    race.advance();
  }
  return race;
};
const visit = (race: Race, n = 1) => until(race, () => race.car(ME).pits.length >= n).car(ME).pits[n - 1]!;
const kinds = (race: Race, driverId = ME): EventKind[] =>
  race.events.filter((e) => e.driverId === driverId && e.kind.startsWith('pit')).map((e) => e.kind);
const solo = (laps = 4, more: Partial<RaceConfig> = {}): Race =>
  new Race({ trackId: 'monza', laps, grid: [{ driverId: ME, slot: 0, pace: 1, tempo: 'normal' }], ...more });

describe('aleja jako droga', () => {
  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: droga w wyścigu rośnie bez skoków, a jedenaście stanowisk leży w strefie limitu',
    (id) => {
      const track = getTrack(id);
      const lane = pitLane(track)!;
      for (let i = 1; i < lane.n; i++) expect(lane.s[i]!).toBeGreaterThan(lane.s[i - 1]!);
      expect(lane.s[0]!).toBeLessThan(0);
      expect(lane.s[lane.n - 1]!).toBeGreaterThan(0);
      expect(lane.stalls).toHaveLength(11);
      lane.stalls.forEach((u, i) => {
        expect(u).toBeGreaterThan(lane.limitFrom + PIT.turnIn);
        expect(u).toBeLessThan(lane.limitTo);
        if (i) expect(u - lane.stalls[i - 1]!).toBeGreaterThan(12);
      });
    },
  );

  it('w Monako garaże stoją między aleją a torem, a na Monzy po drugiej stronie', () => {
    const monza = pitLane(getTrack('monza'))!;
    const monaco = pitLane(getTrack('monaco'))!;
    expect(monza.garages).toBe(monza.side);
    expect(monaco.garages).toBe(-monaco.side);
  });
});

describe('praca mechaników', () => {
  it('czysty postój trwa od 2,2 do 3,0 s, a kolejność prac przy każdym kole jest zachowana', () => {
    for (let k = 0; k < 400; k++) {
      const s = planStop({ at: 100, penalty: 0, key: `test:${k}`, crew: 'sure' });
      expect((s.ready - s.at) * DT).toBeGreaterThanOrEqual(2.2);
      expect((s.ready - s.at) * DT).toBeLessThanOrEqual(3);
      for (const w of s.wheels) {
        expect(w.off[0]).toBeGreaterThanOrEqual(Math.max(w.gunOff[1], s.frontUp[1], s.rearUp[1]));
        expect(w.on[0]).toBeGreaterThanOrEqual(w.off[1]);
        expect(w.gunOn[0]).toBeGreaterThanOrEqual(w.on[1]);
        expect(s.down[0]).toBeGreaterThan(w.done);
      }
    }
    expect(usualService).toBeGreaterThan(2.4);
    expect(usualService).toBeLessThan(2.8);
  });

  it('kara przesuwa całą pracę, a błąd przy kole zdarza się tylko, gdy gospodarz go włączył', () => {
    const plain = planStop({ at: 0, penalty: 0, key: 'a', crew: 'sure' });
    const late = planStop({ at: 0, penalty: 5, key: 'a', crew: 'sure' });
    expect(late.service).toBe(5 * STEPS_PER_SECOND);
    expect(late.frontUp[0]).toBeGreaterThanOrEqual(late.service);
    expect(late.ready - plain.ready).toBe(5 * STEPS_PER_SECOND);
    const slips = (crew: 'sure' | 'real'): number =>
      Array.from({ length: 1000 }, (_, k) => planStop({ at: 0, penalty: 0, key: `b:${k}`, crew })).filter((s) =>
        s.wheels.some((w) => w.retry),
      ).length;
    expect(slips('sure')).toBe(0);
    expect(slips('real')).toBeGreaterThan(30);
    expect(slips('real')).toBeLessThan(120);
  });
});

describe('jeden postój od przycisku do powrotu', () => {
  it('zdarzenia idą po kolei, opony są nowe, linia liczy się raz, a wyścig trwa do mety', () => {
    const race = begin('czysty');
    const forecast = pitForecast(race, ME)!;
    expect(race.car(ME).tyres).toMatchObject({ set: 0 });
    box(race, 'H');
    const result = visit(race);
    expect(kinds(race)).toEqual([
      'pit-order',
      'pit-entry',
      'pit-limit',
      'pit-stop',
      'pit-service',
      'pit-release',
      'pit-free',
      'pit-exit',
    ]);
    expect(result.service).toBeGreaterThanOrEqual(2.2);
    expect(result.service).toBeLessThanOrEqual(3);
    expect(result.standing).toBeCloseTo(result.service, 5);
    expect(Math.abs(result.loss - forecast.loss)).toBeLessThan(0.5);
    expect(result.lap).toBe(TRIAL_LAP);
    expect(race.car(ME).tyres).toMatchObject({ compound: 'H', set: 1 });
    until(race, () => race.over);
    expect(race.car(ME).lapTimes).toHaveLength(race.config.laps);
    expect(race.car(ME).pits).toHaveLength(1);
  });

  it('w alei nikt nie przekracza limitu, a DRS jest zamknięty', () => {
    const race = begin('ruch');
    box(race);
    let checked = 0;
    until(race, () => {
      for (const c of race.cars) {
        if (!c.pit) continue;
        expect(c.drs).toBe(false);
        if (!c.pit.limiter) continue;
        checked++;
        expect(c.speed * 3.6).toBeLessThanOrEqual(80);
      }
      return race.car(ME).pits.length > 0;
    });
    expect(checked).toBeGreaterThan(600);
  });

  it('gdy szybkim pasem nadjeżdża rywal, auto czeka, a rywal nie musi hamować', () => {
    const race = begin('ruch');
    box(race);
    const lem = race.car('lem');
    let slowest = Infinity;
    until(race, () => {
      if (race.car(ME).pit?.holdFor === 'lem') slowest = Math.min(slowest, lem.speed);
      return race.car(ME).pits.length > 0;
    });
    const result = race.car(ME).pits[0]!;
    expect(result.hold).toBeGreaterThan(0.2);
    expect(result.standing).toBeCloseTo(result.service + result.hold, 5);
    expect(kinds(race)).toContain('pit-hold');
    expect(slowest * 3.6).toBeGreaterThan(79);
  });

  it('kara 5 s jest odbyta raz: przed zmianą opon, i znika z wyniku', () => {
    const race = begin('kara');
    expect(race.car(ME).penalty).toBe(5);
    box(race);
    const forecast = pitForecast(race, ME)!;
    until(race, () => race.car(ME).pit?.phase === 'stop');
    // przez pięć sekund nikt nie dotyka auta
    const { service, frontUp } = race.car(ME).pit!.stop!;
    expect(frontUp[0]).toBeGreaterThanOrEqual(service);
    const result = visit(race);
    expect(result.penalty).toBeCloseTo(5, 5);
    expect(race.car(ME).penalty).toBe(0);
    expect(Math.abs(result.loss - forecast.loss)).toBeLessThan(0.5);
    until(race, () => race.over);
    expect(race.car(ME).penalty).toBe(0);
    expect(kinds(race).filter((k) => k === 'pit-penalty')).toHaveLength(1);
  });

  it('dwa auta zespołu: drugie czeka za pierwszym i na końcu każde ma swój komplet', () => {
    const race = begin('kolejka');
    box(race, 'H');
    const result = visit(race);
    expect(result.queue).toBeGreaterThan(1);
    expect(kinds(race)).toContain('pit-queue');
    expect(race.car('lem').tyres).toMatchObject({ compound: 'S', set: 1 });
    expect(race.car(ME).tyres).toMatchObject({ compound: 'H', set: 1 });
  });

  it('źle dokręcone koło wydłuża pracę i widać je w wyniku', () => {
    const race = begin('kolo');
    box(race);
    const result = visit(race);
    expect(result.retry).toBe(true);
    expect(result.service).toBeGreaterThan(3);
  });
});

describe('zmiana zdania i spóźnione polecenia', () => {
  /** Drugi egzemplarz tego samego wyścigu mówi, w którym kroku auto wjeżdża albo decyzja staje się ostateczna. */
  const stepWhen = (ready: (race: Race) => boolean): number => {
    const race = begin('czysty');
    box(race);
    return until(race, () => ready(race)).step;
  };
  const closing = stepWhen((r) => r.pits!.committed(r.car(ME)));

  it('odwołanie w ostatniej dozwolonej chwili działa, a krok później już nie', () => {
    const inTime = begin('czysty');
    box(inTime);
    until(inTime, () => inTime.step === closing - 1);
    box(inTime, null);
    expect(kinds(inTime)).toEqual(['pit-order', 'pit-cancel']);
    until(inTime, () => inTime.over);
    expect(inTime.car(ME).pits).toHaveLength(0);
    expect(inTime.car(ME).lapTimes).toHaveLength(inTime.config.laps);

    const late = begin('czysty');
    box(late);
    until(late, () => late.step === closing);
    box(late, null);
    expect(kinds(late)).toEqual(['pit-order', 'pit-refused']);
    expect(visit(late).compound).toBe('M');
  });

  it('opony można zmienić przed wjazdem, a w alei już nie', () => {
    const race = begin('czysty');
    box(race, 'M');
    box(race, 'S');
    until(race, () => race.car(ME).pit !== null);
    box(race, 'H');
    expect(kinds(race).at(-1)).toBe('pit-refused');
    expect(visit(race).compound).toBe('S');
  });

  it('spóźnione wezwanie nie zmienia się samo na następne okrążenie', () => {
    const race = begin('czysty');
    until(race, () => race.pits!.late(race.car(ME)));
    box(race);
    expect(race.car(ME).box).toBeNull();
    expect(race.events.at(-1)).toMatchObject({ kind: 'pit-refused', reason: expect.stringMatching(/za okrążenie/) });
    box(race, 'M', TRIAL_LAP + 1);
    expect(visit(race).lap).toBe(TRIAL_LAP + 1);
  });

  it('na ostatnim okrążeniu nie ma zjazdu', () => {
    const race = solo(3);
    until(race, () => race.car(ME).lap === 3);
    box(race, 'M', 3);
    expect(race.car(ME).box).toBeNull();
    expect(kinds(race)).toEqual(['pit-refused']);
    expect(pitForecast(race, ME)?.possible).not.toBe(true);
  });

  it('powtórzone to samo wezwanie nie daje drugiego postoju, a dwa zjazdy z rzędu dają dwa', () => {
    const race = solo();
    until(race, () => race.car(ME).lap === 1);
    box(race, 'M', 1);
    box(race, 'M', 1);
    expect(kinds(race)).toEqual(['pit-order']);
    visit(race);
    box(race, 'S', 2);
    visit(race, 2);
    until(race, () => race.over);
    expect(race.car(ME).pits.map((p) => [p.lap, p.compound])).toEqual([
      [1, 'M'],
      [2, 'S'],
    ]);
    expect(race.car(ME).tyres.set).toBe(2);
    expect(race.car(ME).lapTimes).toHaveLength(4);
  });
});

describe('zjazd z decyzji gry', () => {
  it('wolne auto z zepsutą oponą trafia do alei i dostaje nowy komplet', () => {
    const race = solo(4, { grid: [{ driverId: ME, slot: 0, pace: 0.35, tempo: 'normal' }] });
    until(race, () => race.car(ME).distance > 3000);
    expect(race.callToBox(ME, 'H')).toBe(1);
    const result = visit(race);
    expect(result).toMatchObject({ lap: 1, compound: 'H' });
    expect(race.car(ME).tyres.set).toBe(1);
  });

  it('przed metą bez zjazdu zwraca null, a wcześniejsze wezwanie gracza zostaje', () => {
    const last = solo(3);
    until(last, () => last.car(ME).lap === 3);
    expect(last.callToBox(ME, 'H')).toBeNull();
    const asked = begin('czysty');
    box(asked, 'S');
    expect(asked.callToBox(ME, 'H')).toBe(TRIAL_LAP);
    expect(asked.car(ME).box).toEqual({ compound: 'S', lap: TRIAL_LAP });
  });
});

describe('plan rywali i rada dla gracza', () => {
  it('przy dziesięciu okrążeniach zjazd wypada w połowie, a krótkie wyścigi go nie potrzebują', () => {
    for (const { id } of TRACKS) {
      for (const laps of [3, 5]) expect(startPlans(getTrack(id, false, laps), laps)[0]!.stops).toEqual([]);
      const one = startPlans(getTrack(id, false, 10), 10).filter((p) => p.first === 'M' && p.stops.length === 1);
      expect([5, 6]).toContain(one[0]!.stops[0]!.lap);
    }
  });

  it('w pełnym Grand Prix na Monzy najszybszy jest jeden postój, a na Spielbergu dwa', () => {
    const best = (id: string, laps: number): number[] => {
      const all = startPlans(getTrack(id, false, laps), laps);
      const time = (n: number): number => Math.min(...all.filter((p) => p.stops.length === n).map((p) => p.time));
      return [time(1), time(2)];
    };
    const [monza, spielberg] = [best('monza', 53), best('spielberg', 71)];
    expect(monza[0]!).toBeLessThan(monza[1]! - 3);
    expect(spielberg[1]!).toBeLessThan(spielberg[0]! - 4);
  });

  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: rada bierze się ze zużycia: opony muszą dotrwać do zjazdu, a nowe do mety',
    (id) => {
      const track = getTrack(id);
      const at = (tempo: 'save' | 'normal' | 'attack', laps: number, lap = 1) => {
        const car = { tyres: freshTyres('M', 0, 0), distance: (lap - 1) * track.length, lap };
        return stopWindow(track, laps, car, lapsAt(track, car, tempo), lapsAt(track, car, 'save'));
      };
      // im ostrzejsze tempo, tym wcześniej kończą się opony; krótkie wyścigi mieszczą się na jednym komplecie
      expect(at('attack', 10)).toEqual([5, 5]);
      expect([5, 6]).toContain(at('normal', 10)![0]);
      expect(at('normal', 10)![1]).toBe(6);
      expect([5, 6]).toContain(at('save', 10)![0]);
      expect(at('save', 10)![1]).toBe(8);
      for (const tempo of ['save', 'normal', 'attack'] as const)
        for (const laps of [3, 5]) expect(at(tempo, laps)).toBeNull();
      expect([1, 4, 5].map((left) => suggested(track, left, 'normal'))).toEqual(['S', 'S', 'M']);
      expect(['M', 'H']).toContain(suggested(track, 5, 'attack'));
      // żaden komplet nie przejedzie dziewięciu okrążeń w tempie Normalnie, więc rada to początek najszybszego planu:
      // z jeszcze jednym zjazdem albo na twardych i z częścią okrążeń na Oszczędzaj
      const rest = startPlans(track, 9, 'normal', 1)[0]!;
      if (rest.stops.length) expect(rest.stops).toHaveLength(1);
      else expect([rest.first, rest.saving! > 0]).toEqual(['H', true]);
      expect(suggested(track, 9, 'normal')).toBe(rest.first);
    },
  );

  it('rywal bez planu postoju zjeżdża sam, zanim skończą mu się opony, i dobiera komplet do mety', () => {
    const race = new Race(raceConfig(10));
    let least = 1;
    until(race, () => {
      for (const c of race.cars) if (c.driverId !== ME) least = Math.min(least, c.tyres.wear);
      return race.phase === 'finished';
    });
    for (const c of race.cars) if (c.driverId !== ME) expect(c.pits).toHaveLength(1);
    expect(least).toBeGreaterThan(0);
    // gracz, który nie posłuchał rady, traci oponę
    expect(race.events.filter((e) => e.kind === 'burst').map((e) => e.driverId)).toEqual([ME]);
  });

  it.each([5, 10] as const)(
    'w wyścigu %i aut na 10 okrążeń każdy rywal staje raz, według swojego planu albo okrążenie później, i dojeżdża do mety',
    (cars) => {
      const race = new Race(setupConfig({ ...DEFAULT_SETUP, laps: 10, cars }, 1));
      until(race, () => race.over);
      for (const c of race.cars) {
        // gracz nie słucha rad i jedzie na pękniętej oponie: może skończyć zdublowany, a gdy pęknie w zakręcie, w barierze
        if (c.driverId === ME) {
          expect(race.events.some((e) => e.kind === 'burst' && e.driverId === ME)).toBe(true);
          if (c.finishTime === null) expect(c.out).not.toBeNull();
          continue;
        }
        expect(c.finishTime).not.toBeNull();
        expect(c.lapTimes).toHaveLength(10);
        expect(c.pits).toHaveLength(1);
      }
      // zjazd można odłożyć o jedno okrążenie, gdy wyjazd wypadłby w korku
      const calls = race.events.filter((e) => e.kind === 'pit-order' && e.driverId !== ME);
      expect(calls).toHaveLength(cars - 1);
      for (const e of calls) {
        const { lap } = race.config.grid.find((g) => g.driverId === e.driverId)!.rival!.stops![0]!;
        expect([lap, lap + 1]).toContain(e.lead);
      }
      expect(race.events.some((e) => e.kind === 'burst' && e.driverId !== ME)).toBe(false);
    },
  );
});

describe('ten sam wynik u wszystkich', () => {
  it('zapis i wczytanie w trakcie wymiany kół, kary, kolejki i czekania nie zmienia ani jednego bitu', () => {
    for (const id of ['ruch', 'kara', 'kolejka', 'kolo'] as const) {
      const race = begin(id);
      box(race);
      const copies: Race[] = [];
      const save = (): void => void copies.push(Race.load(race.config, unpack(pack(race.save()))));
      until(race, () => race.car(ME).pit !== null);
      save();
      if (id === 'kolejka') {
        until(race, () => race.car(ME).pit!.queued !== null);
        save();
      }
      until(race, () => race.car(ME).pit!.phase === 'stop');
      save();
      const { off } = race.car(ME).pit!.stop!.wheels[1];
      until(race, () => race.step === off[1] - 3);
      save();
      if (id === 'ruch') {
        until(race, () => race.car(ME).pit!.holdFor !== null);
        save();
      }
      visit(race);
      for (let k = 0; k < 600; k++) race.advance();
      for (const c of copies) {
        while (c.step < race.step) c.advance();
        expect(stateHash(c)).toBe(stateHash(race));
        expect(c.car(ME).pits).toEqual(race.car(ME).pits);
      }
    }
  });

  it('30 i 60 klatek na sekundę dają ten sam postój', () => {
    const [slow, fast] = [30, 60].map((fps) => {
      const race = begin('ruch');
      const loop = new FixedLoop(() => race.advance());
      race.submit({ type: 'pit', step: race.step, driverId: ME, compound: 'S', lap: TRIAL_LAP });
      for (let i = 0; i < 60 * fps; i++) loop.advance(1 / fps);
      expect(race.car(ME).pits).toHaveLength(1);
      return stateHash(race);
    });
    expect(slow).toBe(fast);
  });

  it('powtórka z listy poleceń daje ten sam wyścig, a inne ziarno inne czasy postojów', () => {
    const service = [1, 2].map((seed) => {
      const race = solo(3, { seed });
      race.submit({ type: 'pit', step: 0, driverId: ME, compound: 'M', lap: 1 });
      until(race, () => race.over);
      expect(verify(JSON.parse(JSON.stringify(record(race)))).matches).toBe(true);
      return race.car(ME).pits[0]!.service;
    });
    expect(service[0]).not.toBe(service[1]);
  });

  it('wyścig bez zjazdów jest co do bitu taki sam, jak gdyby alei w ogóle nie było', () => {
    for (const id of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan']) {
      const race = new Race(raceConfig(3, 'close', id));
      const without = new Race(raceConfig(3, 'close', id));
      (without as { pits: unknown }).pits = null;
      for (const r of [race, without]) until(r, () => r.over);
      expect(stateHash(race)).toBe(stateHash(without));
    }
  });

  it('nieznane opony i ułamkowe okrążenie są odrzucane', () => {
    const race = solo();
    const send = (compound: unknown, lap: unknown) => () =>
      race.submit({ type: 'pit', step: 0, driverId: ME, compound, lap } as never);
    expect(send('X', 1)).toThrow(/Nieznane/);
    expect(send('M', 1.5)).toThrow(/Nieznane/);
  });
});

describe('tłok w alei', () => {
  it.each([
    ['monza', 12, 1],
    ['monaco', 10, 1],
    ['monza', 14, 0.45],
  ] as const)('%s, %i aut, tempo %f: nikt na nikogo nie wjeżdża i nikt nie gubi okrążenia', (trackId, cars, pace) => {
    const r = crowd({ trackId, seed: 3, cars, laps: 3, pace });
    expect(r.overlaps).toEqual([]);
    expect(r.wrongLaps).toBe(0);
    expect(r.stops).toBe(cars);
    expect(r.holds + r.queues).toBeGreaterThan(0);
    expect(r.fastest).toBeLessThanOrEqual(trackId === 'monaco' ? 60 : 80);
  });
});
