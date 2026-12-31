/** Uszkodzenia: skąd się biorą, ile kosztują, co da się naprawić i czy wszyscy widzą to samo. */
import { describe, expect, it } from 'vitest';
import { damageView } from '../src/app/damage-view.ts';
import { messageFor } from '../src/app/messages.ts';
import { pitView } from '../src/app/pit-view.ts';
import { tyreView } from '../src/app/tyres.ts';
import { pack, readClient, unpack } from '../src/net/protocol.ts';
import {
  Debris,
  flapSag,
  flapShape,
  noHurt,
  noseSwap,
  scratched,
  setHurt,
  shape,
  shellOf,
  WHOLE_CAR,
  wreckOf,
} from '../src/render/scene/wreck.ts';
import {
  crippled,
  gradeOf,
  handling,
  harmOf,
  INTACT,
  newWing,
  strike,
  undriveable,
  whole,
  worst,
  type Blow,
  type Damage,
} from '../src/sim/damage.ts';
import { FixedLoop } from '../src/sim/loop.ts';
import { DAMAGE, STEPS_PER_SECOND } from '../src/sim/params.ts';
import { usualService, wingTime } from '../src/sim/pit/crew.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { lapLoss, wingGain } from '../src/sim/pit/repair.ts';
import type { Compound } from '../src/sim/pit/state.ts';
import { skipToTrial, trial, TRIAL_LAP } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { getTrack } from '../src/sim/track.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';
import { inMotion } from '../tools/poscig.ts';
import * as THREE from 'three';
import { noticeOf } from './helpers.ts';

const ME = 'prz';
type Push = Partial<{ at: number; lateral: number; lateralSpeed: number; speed: number }>;
/** Dwa auta w biegu na prostej startowej: `a` uderza w `b`, które jest o 5,5 m dalej. */
function crash(a: Push, more: Partial<RaceConfig> = {}, order: readonly string[] = ['a', 'b']): Race {
  const grid = order.map((driverId) => ({
    driverId,
    slot: driverId === 'a' ? 0 : 1,
    pace: 1,
    tempo: 'normal' as const,
  }));
  const race = new Race({ trackId: 'monza', laps: 4, grid, ...more });
  const base = { lateral: 0, lateralSpeed: 0, speed: 60, acceleration: 0 };
  const L = race.track.length;
  const { at = 100, ...rest } = a;
  return inMotion(
    race,
    new Map([
      ['a', { ...base, ...rest, distance: L + at }],
      ['b', { ...base, distance: L + 105.5 }],
    ]) as Parameters<typeof inMotion>[1],
  );
}
const drive = (race: Race, seconds: number): Race => {
  for (let k = 0; k < seconds * STEPS_PER_SECOND; k++) race.advance();
  return race;
};
const until = (race: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (race.over) throw new Error('Wyścig skończył się wcześniej.');
    race.advance();
  }
  return race;
};
const load = (race: Race): Race => Race.load(race.config, unpack(pack(race.save())));
const solo = (damage: Partial<Damage> | null, laps = 3, more: Partial<RaceConfig> = {}): Race =>
  new Race({
    trackId: 'monza',
    laps,
    grid: [{ driverId: ME, slot: 0, pace: 1, tempo: 'normal' }],
    ...(damage && { trial: { damage: { [ME]: damage } } }),
    ...more,
  });
const box = (race: Race, wing?: boolean, compound: Compound = 'M', lap = TRIAL_LAP): void => {
  race.submit({ type: 'pit', step: race.step, driverId: ME, compound, lap, ...(wing === undefined ? {} : { wing }) });
  race.advance();
};
const begin = (id: 'skrzydlo' | 'zawieszenie'): Race => {
  const race = new Race(trial(id)!.config);
  skipToTrial(race);
  return race;
};
const view = (race: Race, wing: boolean | null = null) =>
  damageView(race, ME, pitView(race, ME, null, tyreView(race, ME, null), wing), wing);

describe('skąd się biorą uszkodzenia', () => {
  it('lekkie otarcie kołem zostawia najwyżej rysy: auto jedzie tak samo szybko', () => {
    const race = drive(crash({ speed: 62 }), 2);
    for (const c of race.cars) {
      expect(c.damage.paint[0] + c.damage.paint[1]).toBeGreaterThan(0);
      expect(handling(c.damage)).toEqual(handling(INTACT));
      expect(gradeOf(c.damage.wing)).toBe('none');
    }
    expect(race.events.filter((e) => e.kind === 'damage')).toHaveLength(0);
  });

  it('nos w tył rywala: jeden traci przednie skrzydło, drugi tylne i trochę podłogi', () => {
    const race = drive(crash({ speed: 70 }), 2);
    const [a, b] = race.cars;
    expect(worst(a!.damage)!.part).toBe('wing');
    expect([harmOf(a!.damage.rear), harmOf(a!.damage.arm)]).toEqual([0, 0]);
    expect(worst(b!.damage)!.part).toBe('rear');
    expect(harmOf(b!.damage.wing)).toBe(0);
    expect(harmOf(b!.damage.floor)).toBeGreaterThan(0);
  });

  it('uderzenie bokiem psuje tylko stronę, po której był rywal', () => {
    const race = drive(crash({ at: 105, lateral: -2.3, lateralSpeed: 8 }), 2);
    const [a, b] = race.cars;
    expect(a!.damage.floor[1]).toBeGreaterThan(0.3);
    expect(a!.damage.floor[0]).toBe(0);
    expect(b!.damage.floor[0]).toBeGreaterThan(0.3);
    expect(b!.damage.floor[1]).toBe(0);
  });

  it('to samo uderzenie w barierę boli mocniej niż w bok rywala, a mocniejsze zawsze bardziej', () => {
    const at = (kind: Blow['kind'], closing: number): number =>
      harmOf(strike(INTACT, { place: 'middle', left: 1, kind, closing }).arm);
    expect(at('wall', 5)).toBeGreaterThan(at('side', 5));
    let last = 0;
    for (let v = 2; v < 14; v += 0.5) {
      const now = at('wall', v);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it('jedno długie zetknięcie liczy się raz, a dopiero mocniejsze uderzenie dokłada różnicę', () => {
    const blow = (closing: number): Blow => ({ place: 'nose', left: 0.5, kind: 'rear', closing });
    const once = strike(INTACT, blow(9));
    expect(strike(once, blow(7), 9)).toBe(once);
    const parts = strike(strike(INTACT, blow(6)), blow(9), 6);
    for (const side of [0, 1] as const) expect(parts.wing[side]).toBeCloseTo(once.wing[side], 10);
    // auta stykające się przez wiele kroków: szkoda po pierwszym kroku już nie rośnie
    const race = crash({ speed: 70 });
    until(race, () => race.cars[0]!.damage !== INTACT);
    const first = race.cars[0]!.damage;
    drive(race, 1);
    expect(race.cars[0]!.damage).toBe(first);
    expect(race.events.filter((e) => e.kind === 'damage' && e.driverId === 'a')).toHaveLength(1);
  });

  it('kolejność aut na liście niczego nie zmienia', () => {
    for (const push of [{ speed: 74 }, { at: 103, lateral: -2.3, lateralSpeed: 7 }]) {
      const [one, two] = [['a', 'b'] as const, ['b', 'a'] as const].map((order) => drive(crash(push, {}, order), 2));
      for (const id of ['a', 'b']) expect(two!.car(id).damage).toEqual(one!.car(id).damage);
    }
  });

  it('bez uszkodzeń w ustawieniach i przy lekkich kontaktach auta zostają całe', () => {
    for (const more of [{ damage: false }, { contacts: 'light' as const }])
      for (const c of drive(crash({ speed: 78 }, more), 2).cars) expect(c.damage).toBe(INTACT);
  });

  it('uderzenie w koło zabiera część opony, ale samo jej nie kończy', () => {
    const race = drive(crash({ at: 105, lateral: -2.3, lateralSpeed: 8 }), 0.5);
    for (const c of race.cars) {
      expect(c.tyres.wear).toBeLessThan(0.9);
      expect(c.tyres.wear).toBeGreaterThanOrEqual(DAMAGE.tyreLeft);
      expect(c.burst).toBeNull();
    }
  });

  /** Monako, szybki odcinek przy barierze: auto `b` jest przy krawędzi, `a` jedzie za nim albo tuż obok. */
  const atWall = (a: Push, b: Push): Race => {
    const grid = ['a', 'b'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
    const race = new Race({ trackId: 'monaco', laps: 6, seed: 9, grid });
    const L = race.track.length;
    const base = { lateralSpeed: 0, speed: 46, acceleration: 0 };
    const edge = race.track.halfWidth - 1.2;
    return inMotion(
      race,
      new Map([
        ['a', { ...base, lateral: 1.6, ...a, distance: L + (a.at ?? 305) }],
        ['b', { ...base, distance: L + 305.5, lateral: edge, ...b }],
      ]) as Parameters<typeof inMotion>[1],
    );
  };

  it('bok w barierę: uszkodzona jest strona od bariery, a auto jedzie dalej', () => {
    const race = drive(atWall({ lateral: 0, at: 240 }, { lateralSpeed: 8 }), 12);
    const { damage, out, hits } = race.car('b');
    expect(race.events.some((e) => e.kind === 'wall' && e.driverId === 'b')).toBe(true);
    expect(damage.wing[1]).toBeGreaterThan(damage.wing[0]);
    expect(damage.arm[0]).toBe(0);
    expect(out).toBeNull();
    expect(hits.length).toBeLessThanOrEqual(1);
  });

  it('bardzo mocne uderzenie w barierę łamie zawieszenie, a o Safety Carze decyduje dyrekcja', () => {
    const race = drive(atWall({ lateral: 0, at: 240 }, { lateralSpeed: 11 }), 12);
    const car = race.car('b');
    expect(undriveable(car.damage)).toBe(true);
    expect(car.out).not.toBeNull();
    const kinds = race.events.map((e) => e.kind);
    expect(kinds.filter((k) => k === 'retired')).toHaveLength(1);
    expect(kinds.some((k) => ['hazard', 'vsc', 'sc'].includes(k))).toBe(true);
    // drugie auto nie brało w tym udziału
    expect(race.car('a').damage).toBe(INTACT);
  });

  it('dwa wraki po jednym zderzeniu: każdy odpada raz, a wyścig da się dokończyć', () => {
    const race = atWall({ lateralSpeed: 12, speed: 50 }, {});
    while (!race.over && race.time < 900) race.advance();
    expect(
      race.events
        .filter((e) => e.kind === 'retired')
        .map((e) => e.driverId)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(race.over).toBe(true);
  });
});

describe('ile kosztują', () => {
  const track = getTrack('monza');
  const times = (d: Partial<Damage> | null): number => {
    const race = solo(d, 3);
    while (!race.over) race.advance();
    return race.car(ME).lapTimes[1]!;
  };

  it('im gorszy stan, tym wolniejsze okrążenie, a prognoza zgadza się z prawdziwą jazdą', () => {
    const clean = times(null);
    for (const d of [
      { wing: [0, 0.3] },
      { wing: [0, 0.6] },
      { arm: [0.5, 0] },
      { floor: [0.8, 0.8] },
      { rear: [0.6, 0] },
    ] as const) {
      const lost = times(d as unknown as Partial<Damage>) - clean;
      expect(lost).toBeGreaterThan(0.05);
      expect(Math.abs(lost - lapLoss(track, { ...INTACT, ...d } as Damage, 'normal'))).toBeLessThan(0.75);
    }
  });

  it('na każdym tempie szkoda spowalnia, a rysy nie kosztują nic', () => {
    for (const tempo of ['save', 'normal', 'attack'] as const) {
      expect(lapLoss(track, { ...INTACT, paint: [1, 1] }, tempo)).toBe(0);
      let last = 0;
      for (const v of [0.2, 0.4, 0.6, 0.8, 1]) {
        const now = lapLoss(track, { ...INTACT, wing: [0, v] }, tempo);
        expect(now).toBeGreaterThan(last);
        last = now;
      }
    }
  });

  it('z poważną szkodą kierowca jedzie ostrożnie i mimo wszystko dojeżdża', () => {
    const race = solo({ wing: [1, 1], arm: [0.7, 0], floor: [1, 0], rear: [1, 1] });
    expect(crippled(race.car(ME).damage)).toBe(true);
    while (!race.over) race.advance();
    expect(race.car(ME).finishTime).not.toBeNull();
    expect(race.car(ME).out).toBeNull();
  });
});

describe('naprawa w boksie', () => {
  it('nowe skrzydło trwa dłużej niż same opony i wraca prawie całe tempo', () => {
    const race = begin('skrzydlo');
    const car = race.car(ME);
    const broken = lapLoss(race.track, car.damage, 'normal');
    expect(pitForecast(race, ME)!.repair).toBeCloseTo(wingTime, 5);
    box(race);
    until(race, () => car.pits.length > 0);
    const stop = car.pits[0]!;
    expect(stop.wing).toBe(true);
    expect(stop.service).toBeGreaterThan(usualService + 3);
    expect(Math.abs(stop.service - usualService - wingTime)).toBeLessThan(1.5);
    expect(car.damage.wing).toEqual([0, 0]);
    // rysy i reszta auta zostają takie, jakie były
    expect(car.damage.paint).toEqual([0.3, 1]);
    expect(broken).toBeGreaterThan(2);
    expect(lapLoss(race.track, car.damage, 'normal')).toBe(0);
    expect(race.events.filter((e) => e.kind === 'repaired')).toHaveLength(1);
  });

  it('gracz może zostawić stare skrzydło: postój jest zwykły, a szkoda zostaje', () => {
    const race = begin('skrzydlo');
    const { damage } = race.car(ME);
    box(race, false);
    expect(pitForecast(race, ME)!.repair).toBe(0);
    until(race, () => race.car(ME).pits.length > 0);
    expect(race.car(ME).pits[0]).toMatchObject({ wing: false });
    expect(race.car(ME).pits[0]!.service).toBeLessThan(usualService + 2);
    expect(race.car(ME).damage).toEqual(damage);
  });

  it('zmiana opon nie naprawia zawieszenia, podłogi ani tylnego skrzydła', () => {
    const race = begin('zawieszenie');
    const { damage } = race.car(ME);
    box(race);
    until(race, () => race.car(ME).pits.length > 0);
    expect(race.car(ME).damage).toEqual(damage);
    expect(race.car(ME).pits[0]!.wing).toBe(false);
  });

  it('auto nie rusza, dopóki skrzydło nie jest gotowe, a model zmienia się w tej samej chwili', () => {
    const race = begin('skrzydlo');
    const car = race.car(ME);
    box(race);
    until(race, () => car.pit?.stop != null);
    const { nose, ready } = car.pit!.stop!;
    expect(nose!.on[1]).toBeLessThanOrEqual(ready);
    until(race, () => race.step === nose!.on[1] - 1);
    expect(car.damage.wing).not.toEqual([0, 0]);
    race.advance();
    expect(car.damage.wing).toEqual([0, 0]);
    expect(car.speed).toBe(0);
  });

  it('kara, kolejka i nowe skrzydło w jednym postoju po prostu się dodają', () => {
    const { config } = trial('skrzydlo')!;
    const race = new Race({ ...config, trial: { ...config.trial, penalties: { [ME]: 5 } } });
    skipToTrial(race);
    box(race);
    until(race, () => race.car(ME).pits.length > 0);
    const [stop] = race.car(ME).pits;
    expect(stop!.penalty).toBeCloseTo(5, 5);
    expect(stop!.standing).toBeCloseTo(stop!.service + stop!.penalty + stop!.hold, 1);
    expect(race.car(ME).penalty).toBe(0);
  });

  it('rachunek naprawy: na końcu wyścigu się nie opłaca, wcześniej tak, a rada mówi to samo', () => {
    const d: Damage = { ...INTACT, wing: [0, 0.8] };
    const track = getTrack('monza');
    expect(wingGain(track, 10, d, 2, 'normal')).toBeGreaterThan(5);
    expect(wingGain(track, 10, d, 9, 'normal')).toBeLessThan(0);
    expect(wingGain(track, 10, newWing(d), 2, 'normal')).toBe(-Infinity);
    const long = begin('skrzydlo');
    expect(view(long)).toMatchObject({ part: 'wing', side: 'prawa strona', grade: 'serious', limp: true });
    expect(view(long)!.advice).not.toBe('stay');
    expect(view(long)!.wing).toMatchObject({ planned: true });
    expect(view(long, false)!.wing).toMatchObject({ planned: false });
    expect(view(begin('zawieszenie'))).toMatchObject({ advice: 'stay', wing: null });
  });

  it('rywal ze złamanym skrzydłem sam zjeżdża, gdy to się opłaca, a pod koniec jedzie dalej', () => {
    const run = (laps: number, from: number): Race => {
      const race = new Race({
        ...{ trackId: 'monza', laps },
        grid: [{ driverId: 'lem', slot: 0, pace: 1, tempo: 'normal', rival: { tempos: [], defends: false } }],
      });
      until(race, () => race.car('lem').lap === from && race.time > 5);
      race.car('lem').damage = { ...INTACT, wing: [0, 1] };
      until(race, () => race.car('lem').lap === from + 2 || race.over);
      return race;
    };
    expect(run(9, 1).car('lem').pits[0]).toMatchObject({ wing: true });
    expect(run(4, 3).car('lem').pits).toHaveLength(0);
  });
});

describe('ten sam wynik u wszystkich', () => {
  it('zapis w trakcie zderzenia i w trakcie wymiany skrzydła niczego nie zmienia', () => {
    const hit = crash({ speed: 72 });
    until(hit, () => hit.cars[0]!.damage !== INTACT);
    const stop = begin('skrzydlo');
    box(stop);
    until(stop, () => stop.car(ME).pit?.stop != null && stop.step > stop.car(ME).pit!.stop!.nose!.off[1]);
    for (const race of [hit, stop]) {
      const copy = load(race);
      expect(stateHash(copy)).toBe(stateHash(race));
      for (let k = 0; k < 900; k++) [race, copy].forEach((r) => r.advance());
      expect(stateHash(copy)).toBe(stateHash(race));
      expect(copy.cars.map((c) => c.damage)).toEqual(race.cars.map((c) => c.damage));
    }
  });

  it('powtórka i 30 klatek na sekundę dają ten sam wyścig ze szkodami', () => {
    const run = (fps: number): Race => {
      const race = begin('skrzydlo');
      race.submit({ type: 'pit', step: race.step, driverId: ME, compound: 'S', lap: TRIAL_LAP, wing: true });
      const loop = new FixedLoop(() => race.advance());
      for (let i = 0; i < 70 * fps; i++) loop.advance(1 / fps);
      return race;
    };
    const [slow, fast] = [run(30), run(60)];
    expect(stateHash(slow)).toBe(stateHash(fast));
    expect(verify(record(fast)).matches).toBe(true);
  });

  it('nowy wyścig zaczyna się całymi autami, a serwer odrzuca zły wybór skrzydła', () => {
    for (const c of new Race(randomRace(4, 1).config).cars) expect(c.damage).toBe(INTACT);
    const order = (wing: unknown): string =>
      JSON.stringify({ t: 'cmd', race: 1, n: 1, driverId: ME, type: 'pit', compound: 'M', lap: 2, wing });
    expect(readClient(order(true))).not.toBeNull();
    expect(readClient(order('tak'))).toBeNull();
  });
});

describe('co widać', () => {
  it('komunikat nazywa część i stronę, a rozbite zawieszenie ma własny tekst', () => {
    const race = drive(crash({ speed: 70 }), 1);
    const e = race.events.find((x) => x.kind === 'damage' && x.driverId === 'a')!;
    expect(messageFor(e, 'a', (id) => id, 2)!.text).toContain('Przednie skrzydło');
    expect(messageFor(e, 'b', (id) => id, 1)).toBeNull();
    const out = { ...e, kind: 'retired', reason: 'uszkodzone zawieszenie' } as const;
    expect(noticeOf(race, out, 'a')).toMatch(/^Koniec wyścigu.*połamane zawieszenie/);
    expect(noticeOf(race, out, 'b')).toMatch(/^Wypadek: .*A odpada, połamane zawieszenie/);
  });

  it('z modelu znikają tylko utracone kawałki po właściwej stronie i obie wersje pasują do siebie', () => {
    const plate = (z: number): THREE.BufferGeometry => new THREE.PlaneGeometry(1, 0.2).translate(0, 0, z);
    const shell = shellOf([
      ['Body', plate(0)],
      ['FrontWing', plate(0.6)],
      ['FrontWing_TipL', plate(-0.9)],
      ['FrontWing_TipR', plate(0.9)],
    ]);
    const triangles = (d: Damage): number => shape(shell, wreckOf(d)).index!.count / 3;
    expect(shape(shell, WHOLE_CAR)).toBe(shell.whole);
    expect(triangles({ ...INTACT, paint: [1, 1] })).toBe(8);
    expect(triangles({ ...INTACT, wing: [0, 0.5] })).toBe(6);
    // połowa skrzydła i końcówka po prawej
    expect(triangles({ ...INTACT, wing: [0, 0.9] })).toBe(4);
    expect(triangles({ ...INTACT, wing: [0.9, 0] })).toBe(6);
    const d = { ...INTACT, wing: [0, 0.5] } as Damage;
    expect(wreckOf(d)).toBe(wreckOf(d));
    expect(whole(newWing(d))).toBe(true);
  });

  it('każda część i strona ma osobny wygląd, a każdy wyższy stopień widać mocniej', () => {
    const parts = { wing: 'front', rear: 'rear', floor: 'floor' } as const;
    for (const [part, name] of Object.entries(parts))
      for (const side of [0, 1] as const) {
        const at = (harm: number) => wreckOf({ ...INTACT, [part]: side ? [0, harm] : [harm, 0] });
        const looks = [0.05, 0.2, 0.5, 0.9].map((harm) => at(harm).bend[name][side]);
        expect(looks[0]).toBe(0);
        expect(looks[1]).toBeGreaterThan(0);
        expect(looks[2]).toBeGreaterThan(looks[1]!);
        expect(looks[3]).toBeGreaterThan(looks[2]!);
        // lekkie uszkodzenie niczego nie urywa, a druga strona i inne części są całe
        expect(at(0.2)[name]).toEqual([0, 0]);
        const w = at(0.9);
        expect([w.bend[name][1 - side], w[name][1 - side]]).toEqual([0, 0]);
        for (const other of Object.values(parts)) if (other !== name) expect(w.bend[other]).toEqual([0, 0]);
        expect([w.tilt, w.toe]).toEqual([WHOLE_CAR.tilt, WHOLE_CAR.toe]);
      }
    // same rysy nie udają uszkodzenia żadnej części, a koło krzywi się tylko przy uszkodzonym zawieszeniu
    expect(wreckOf({ ...INTACT, paint: [1, 0] }).bend).toEqual(WHOLE_CAR.bend);
    const arm = [0.2, 0.45, 0.8].map((harm) => wreckOf({ ...INTACT, arm: [harm, 0] }));
    expect(arm.map((w) => w.tilt[1] + w.toe[1])).toEqual([0, 0, 0]);
    for (const k of [1, 2]) expect(arm[k]!.toe[0]).toBeGreaterThan(arm[k - 1]!.toe[0]);
  });

  it('w boksie z obrazu znika tylko uszkodzenie przodu', () => {
    const d: Damage = { wing: [0.9, 0.2], rear: [0.5, 0], floor: [0, 0.8], arm: [0.45, 0], paint: [1, 0.35] };
    const before = wreckOf(d);
    const rest = ({ rear, floor, tilt, toe, scratches, bend }: typeof before) => ({
      ...{ rear, floor, tilt, toe, scratches, bent: [bend.rear, bend.floor] },
    });
    for (const w of [noseSwap(before, false), noseSwap(before, true), wreckOf(newWing(d))])
      expect(rest(w)).toEqual(rest(before));
    expect(noseSwap(before, false).noNose).toBe(true);
    // nowy przód w rękach mechaników wygląda tak samo jak po ich odejściu
    expect(noseSwap(before, true)).toEqual(wreckOf(newWing(d)));
    expect(noseSwap(before, true)).toBe(noseSwap(before, true));
  });

  it('uszkodzenie jednego auta nie zmienia innych, choć mają wspólne bryły i program karty graficznej', () => {
    const cars = [noHurt(), noHurt()].map((hurt) => {
      const paint = new THREE.MeshStandardMaterial();
      scratched(paint, hurt);
      const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
      const program = { vertexShader, fragmentShader, uniforms: {} as Record<string, { value: unknown }> };
      paint.onBeforeCompile(program as never, null as never);
      return { hurt, paint, program };
    });
    const [a, b] = cars as [(typeof cars)[0], (typeof cars)[0]];
    setHurt(a.hurt, wreckOf({ ...INTACT, wing: [0.9, 0], rear: [0, 0.5], paint: [1, 0] }));
    expect(a.program.uniforms['uHurtL']!.value).toEqual(new THREE.Vector3(1, 0, 0));
    expect(a.program.uniforms['uHurtR']!.value).toEqual(new THREE.Vector3(0, 0.7, 0));
    for (const name of ['uHurtL', 'uHurtR'])
      expect(b.program.uniforms[name]!.value, name).toEqual(new THREE.Vector3(0, 0, 0));
    expect(b.program.uniforms['uScratches']!.value).toEqual(new THREE.Vector2(0, 0));
    expect(a.program.vertexShader).toBe(b.program.vertexShader);
    expect(a.paint.customProgramCacheKey()).toBe(b.paint.customProgramCacheKey());
    // każda podmiana trafiła w program three.js, także po jego aktualizacji
    for (const part of ['crumple(position)', 'vCar = position'])
      expect(a.program.vertexShader.split(part), part).toHaveLength(2);
    for (const part of ['float bare =', 'roughnessFactor, 0.85, bare'])
      expect(a.program.fragmentShader.split(part), part).toHaveLength(2);
    setHurt(a.hurt, WHOLE_CAR);
    expect(a.program.uniforms['uHurtL']!.value).toEqual(new THREE.Vector3());
  });

  it('klapa tylnego skrzydła opada razem z nim i traci połowę, której nie ma na czym zawiesić', () => {
    const flap = new THREE.PlaneGeometry(1.1, 0.1, 10, 1).rotateY(Math.PI / 2);
    const rear = (l: number, r: number) => wreckOf({ ...INTACT, rear: [l, r] });
    expect(flapShape(flap, rear(0.5, 0).rear)).toBe(flap);
    const left = flapShape(flap, rear(0.9, 0).rear);
    expect(flapShape(flap, rear(0.9, 0).rear)).toBe(left);
    const z = Array.from(left.index!.array, (v) => left.attributes['position']!.getZ(v));
    expect(Math.max(...z)).toBeCloseTo(0.55);
    expect(Math.min(...z)).toBeGreaterThan(-0.3);
    expect(flapSag(WHOLE_CAR)).toEqual({ roll: 0, down: 0 });
    expect(flapSag(rear(0.5, 0)).roll).toBeGreaterThan(0);
    expect(flapSag(rear(0, 0.5)).roll).toBeLessThan(0);
  });

  it('odłamki kładą się na pochyłej drodze, mają limit i po chwili znikają', () => {
    const debris = new Debris();
    const road = (x: number): number => x * 0.1;
    for (let k = 0; k < 9; k++) debris.burst({ x: 0, y: 0, z: 0 }, 40, 0, 11, '#ff0000', 1, road);
    expect(debris.mesh.count).toBe(48);
    const at = new THREE.Matrix4();
    for (let t = 0; t < 5; t += 1 / 30) debris.update(1 / 30);
    for (let i = 0; i < debris.mesh.count; i++) {
      debris.mesh.getMatrixAt(i, at);
      const { x, y } = new THREE.Vector3().setFromMatrixPosition(at);
      expect(Math.abs(y - road(x))).toBeLessThan(0.2);
    }
    for (let t = 0; t < 5; t += 1 / 30) debris.update(1 / 30);
    expect(debris.mesh.visible).toBe(false);
  });

  it('odłamki lecą tylko ze zdarzeń: najwyżej trzy na część w całym wyścigu, bo tyle jest stopni', () => {
    const race = drive(crash({ speed: 72 }), 20);
    for (const id of ['a', 'b'])
      for (const part of ['wing', 'rear', 'floor']) {
        const seen = race.events.filter(
          (e) => e.kind === 'damage' && e.driverId === id && e.reason.startsWith(`${part}|`),
        );
        expect(seen.length).toBeLessThanOrEqual(3);
        expect(new Set(seen.map((e) => e.reason.split('|')[2])).size).toBe(seen.length);
      }
  });

  it('zwykła jazda, także po tarkach, nie zostawia na aucie żadnego śladu', () => {
    const race = solo(null, 2);
    drive(race, 20);
    // środek auta na białej linii: koła z jednej strony jadą po tarce
    const wide = race.track.halfWidth;
    for (let k = 0; k < 6; k++) {
      const car = race.car(ME);
      Object.assign(car, { lateral: (k % 2 ? 1 : -1) * wide });
      drive(race, 2);
    }
    expect(race.events.some((e) => e.kind === 'wall')).toBe(false);
    expect(wreckOf(race.car(ME).damage)).toBe(WHOLE_CAR);
  });

  it('zapis, powrót i nowy wyścig: auto wygląda tak, jak mówi stan, a nie jak pamięta obraz', () => {
    const race = drive(crash({ speed: 72 }), 3);
    const look = wreckOf(race.car('a').damage);
    expect(look).not.toEqual(WHOLE_CAR);
    expect(wreckOf(load(race).car('a').damage)).toEqual(look);
    expect(wreckOf(new Race(race.config).car('a').damage)).toBe(WHOLE_CAR);
  });
});

describe('kierowca sam nie wjeżdża w barierę', () => {
  // przed poprawką: 11 to atak zaczęty w środku szybkiego przejazdu przez tor, a reszta to auto wyniesione poza swoim torem jazdy
  it.each([11, 16, 24, 46])(
    'Monako, losowanie %i: na pierwszym okrążeniu nikt nie uderza bez udziału rywala',
    (seed) => {
      const race = new Race({ ...randomRace(4, seed, 'monaco').config, laps: 5, seed });
      while (race.time < 45) race.advance();
      const touched = (id: string, time: number): boolean =>
        race.events.some((e) => e.kind === 'contact' && (e.driverId === id || e.rivalId === id) && e.time > time - 4);
      expect(race.events.filter((e) => e.kind === 'wall' && !touched(e.driverId, e.time))).toEqual([]);
    },
  );
});
