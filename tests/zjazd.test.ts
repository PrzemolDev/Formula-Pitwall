/** Dojazd do alei: ustawienie się do wjazdu, prawdziwy powód odmowy i pęknięta opona przed aleją, w niej i za nią. */
import { describe, expect, it } from 'vitest';
import { pitMessage } from '../src/app/pit-messages.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { brakingZones } from '../src/sim/corners.ts';
import { PIT_MISS } from '../src/sim/pit/names.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import type { Compound } from '../src/sim/pit/state.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack } from '../src/sim/track.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import { stage, type Placed } from '../tools/scena.ts';
import { wreck } from './helpers.ts';

const ME = 'ja';
type Weather = 'dry' | 'rain';

/** Strefa hamowania tuż przed wjazdem do alei. */
function lastZone(id: string, wet: boolean): number {
  const track = getTrack(id, wet);
  const { entry } = pitLane(track)!;
  const before = brakingZones(track).map((z) => (entry - z.brake + track.length) % track.length);
  return before.indexOf(Math.min(...before));
}
interface Approach {
  readonly weather?: Weather;
  readonly tempo?: 'normal' | 'attack';
  readonly wear?: number;
  readonly lateral?: number;
  readonly rivals?: readonly Placed[];
  readonly track?: string;
  /** O ile zakrętów wcześniej zacząć. */
  readonly earlier?: number;
}
/** Auta 4,6 s przed ostatnim hamowaniem, a „ja” z przyjętym zjazdem na tym okrążeniu. */
function approach({ weather = 'dry', tempo = 'normal', wear = 0.6, lateral = 0, rivals = [], ...x }: Approach): Race {
  const track = x.track ?? 'spielberg';
  const { race } = stage({
    ...{
      track,
      zone: lastZone(track, weather === 'rain') - (x.earlier ?? 0),
      before: 4.6,
      config: { weather, drs: 'on' },
    },
    cars: [{ id: ME, back: 0.5, lateral, tempo }, ...rivals.map((r) => ({ ...r, back: r.back + 0.5 }))],
  });
  for (const c of race.cars) c.tyres = { ...c.tyres, wear: c.driverId === ME ? wear : 0.6 };
  order(race, ME, weather === 'rain' ? 'W' : 'H');
  return race;
}
const order = (race: Race, driverId: string, compound: Compound | null): void => {
  race.submit({ type: 'pit', step: race.step, driverId, compound, lap: race.car(driverId).lap });
  race.advance();
};
const rival = (id: string, back: number, lateral: number): Placed => ({ id, back, lateral, tempo: 'attack' });
const until = (race: Race, ready: () => boolean): Race => {
  while (!ready()) {
    if (race.over) throw new Error('Wyścig skończył się wcześniej.');
    race.advance();
  }
  return race;
};
const said = (race: Race, kind: string, driverId = ME): RaceEvent[] =>
  race.events.filter((e) => e.kind === kind && e.driverId === driverId);
/** Jedzie do rozstrzygnięcia zjazdu. */
const outcome = (race: Race, driverId = ME): string => {
  const decided = (): RaceEvent | undefined =>
    said(race, 'pit-entry', driverId)[0] ?? said(race, 'pit-refused', driverId)[0];
  until(race, () => decided() !== undefined);
  return decided()!.kind;
};

describe('ustawienie się do wjazdu', () => {
  it('Spielberg: z obu stron toru, na dobrych i zużytych oponach, w każdym tempie i pogodzie', () => {
    for (const weather of ['dry', 'rain'] as const)
      for (const tempo of ['normal', 'attack'] as const)
        for (const wear of [0.6, 0.15])
          for (const lateral of [-4, 4])
            expect(outcome(approach({ weather, tempo, wear, lateral })), `${weather} ${tempo} ${wear} ${lateral}`).toBe(
              'pit-entry',
            );
  });

  it('rywal od strony alei i jazda w grupie nie zabierają zjazdu, a nikt nikogo nie dotyka', () => {
    // wszystkie te układy kończyły się dawniej odmową
    const scenes: readonly Approach[] = [
      { lateral: -4, rivals: [rival('r', 0.05, 0.2)] },
      { lateral: 0, wear: 0.15, rivals: [rival('r', 0.05, 4.2)] },
      { lateral: -4, tempo: 'attack', rivals: [rival('r', -0.35, -4)] },
      { lateral: 0, tempo: 'attack', rivals: [rival('r', 0.3, 3.5), rival('q', -0.4, -3), rival('s', 0.7, 0)] },
      { lateral: -4, weather: 'rain', wear: 0.15, rivals: [rival('r', 0.25, 4)] },
      { lateral: -4, tempo: 'attack', track: 'monza', rivals: [rival('r', 0.05, 0.2)] },
    ];
    for (const scene of scenes) {
      const race = approach(scene);
      expect(outcome(race), JSON.stringify(scene)).toBe('pit-entry');
      expect(race.events.some((e) => e.kind === 'contact')).toBe(false);
    }
  });

  it('samotne auto traci na dojeździe najwyżej ułamek sekundy i nie zwalnia do pełzania', () => {
    const race = approach({ lateral: -4 });
    let least = Infinity;
    until(race, () => {
      least = Math.min(least, race.car(ME).speed);
      return race.car(ME).pit !== null;
    });
    expect(least).toBeGreaterThan(30);
  });

  it('dwa auta zjeżdżają na tym samym okrążeniu i oba dostają nowe opony', () => {
    const race = approach({ lateral: -4, rivals: [rival('r', 0.15, 4)] });
    order(race, 'r', 'M');
    until(race, () => race.cars.every((c) => c.pits.length === 1));
    expect(race.cars.map((c) => c.tyres.set)).toEqual([1, 1]);
    expect(race.events.some((e) => e.kind === 'contact' || e.kind === 'pit-refused')).toBe(false);
  });

  it('podczas neutralizacji zjazd działa tak samo', () => {
    const race = approach({ rivals: [rival('r', 0.6, -3), rival('w', -4, 0)] });
    wreck(race, 'w', 'edge');
    expect(outcome(race)).toBe('pit-entry');
  });

  it('odwołany zjazd zostawia auto na torze', () => {
    const race = approach({ lateral: 2 });
    order(race, ME, null);
    const { lap } = race.car(ME);
    until(race, () => race.car(ME).lap > lap);
    expect(said(race, 'pit-cancel')).toHaveLength(1);
    expect(said(race, 'pit-entry')).toHaveLength(0);
    expect(race.car(ME).tyres.set).toBe(0);
  });
});

describe('odmowa, gdy bezpiecznego wjazdu naprawdę nie ma', () => {
  /** Auto, które na wysokości wjazdu jest po drugiej stronie toru. */
  const missed = (x: Approach = {}, more?: (race: Race) => void): Race => {
    const race = approach(x);
    const { pits } = race;
    until(race, () => pits!.entryOn(race.car(ME).lap) - race.car(ME).distance < 12);
    race.car(ME).lateral = -4;
    more?.(race);
    until(race, () => said(race, 'pit-refused').length > 0);
    return race;
  };

  it('auto nie przeskakuje do alei, polecenie przechodzi na następne okrążenie, a opony zostają stare', () => {
    const race = missed();
    const [e] = said(race, 'pit-refused');
    expect(e!.reason).toBe(`${PIT_MISS.wide}, następna próba za okrążenie`);
    expect(race.car(ME).box).toMatchObject({ compound: 'H', lap: race.car(ME).lap + 1 });
    expect(race.car(ME).pit).toBeNull();
    expect(race.car(ME).tyres.set).toBe(0);
    expect(race.car(ME).tyres.wear).toBeGreaterThan(0.5);
  });

  it('powód mówi prawdę o rywalu i o wypadnięciu z toru', () => {
    const blocked = missed({ rivals: [rival('r', 0.5, 0)] }, (race) => {
      const { distance, speed } = race.car(ME);
      Object.assign(race.car('r'), { distance: distance + 1, speed, lateral: 3 });
    });
    expect(said(blocked, 'pit-refused')[0]!.reason).toMatch(PIT_MISS.blocked);
    const lost = missed({}, (race) => {
      race.car(ME).tyres = { ...race.car(ME).tyres, wear: 1e-9 };
    });
    expect(said(lost, 'pit-refused')[0]!.reason).toMatch(PIT_MISS.lost);
  });

  it('gracz dostaje krótkie ostrzeżenie o oponach, a tempo zostaje jego', () => {
    const text = (race: Race): string => pitMessage(said(race, 'pit-refused')[0]!, '', 1)!.text;
    const fine = missed();
    expect(said(fine, 'pit-refused')[0]!.lead).toBe(0);
    expect(text(fine)).toMatch(/za okrążenie$/);
    const worn = missed({ wear: 0.05 });
    expect(said(worn, 'pit-refused')[0]!.lead).toBeGreaterThan(0);
    expect(text(worn)).toMatch(/[Oo]pony/);
    expect(worn.car(ME).tempo).toBe('normal');
  });
});

describe('pęknięta opona a zjazd', () => {
  const pop = (race: Race): void => {
    race.car(ME).tyres = { ...race.car(ME).tyres, wear: 1e-9 };
    race.advance();
  };

  it('w alei: nowy komplet kończy sprawę, stary poślizg nie wraca na torze, a uszkodzenia zostają', () => {
    const race = approach({ wear: 0.1 });
    until(race, () => race.car(ME).pit !== null);
    const wing = { ...race.car(ME).damage, wing: [0.2, 0] as const };
    Object.assign(race.car(ME), { damage: wing });
    pop(race);
    expect(said(race, 'burst')).toHaveLength(1);
    expect(race.car(ME).burst).not.toBeNull();
    const copy = Race.load(race.config, unpack(pack(race.save())));
    until(race, () => race.car(ME).pits.length === 1);
    const service = race.car(ME);
    expect(service).toMatchObject({ burst: null, trouble: null });
    expect(service.tyres).toMatchObject({ compound: 'H', set: 1 });
    expect(service.damage.wing).toEqual([0.2, 0]);
    // dawniej auto obracało się właśnie teraz, już na nowych oponach
    for (let k = 0; k < 60 * 40; k++) {
      race.advance();
      expect(race.car(ME).trouble).toBeNull();
    }
    expect(race.events.filter((e) => e.driverId === ME && ['spin', 'wall', 'retired'].includes(e.kind))).toEqual([]);
    while (copy.step < race.step) copy.advance();
    expect(stateHash(copy)).toBe(stateHash(race));
  });

  it('przed wjazdem: poślizg jest prawdziwy, a auto wraca do alei dopiero, gdy kierowca nad nim panuje', () => {
    const race = approach({ wear: 0.1, earlier: 1 });
    pop(race);
    expect(race.car(ME).trouble).toMatchObject({ kind: 'spin', cause: 'burst' });
    until(race, () => {
      if (race.car(ME).trouble) expect(race.car(ME).pit).toBeNull();
      return race.car(ME).pit !== null;
    });
    expect(race.car(ME).burst).not.toBeNull();
    until(race, () => race.car(ME).pits.length === 1);
    expect(race.car(ME)).toMatchObject({ burst: null, trouble: null });
  });

  it('po wyjeździe: nowe pęknięcie to nowe zdarzenie i znowu kończy się poślizgiem', () => {
    const race = approach({});
    until(race, () => race.car(ME).pits.length === 1);
    until(race, () => race.car(ME).speed > 60);
    pop(race);
    expect(race.car(ME).trouble).toMatchObject({ kind: 'spin', cause: 'burst' });
  });
});

it('cały wyścig ze zjazdami na Spielbergu odtwarza się co do bitu', () => {
  // na siedem okrążeń deszczowe opony wystarczają do mety, a na osiem część rywali woli postój
  const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'spielberg', laps: 8, weather: 'rain' }, 20261230));
  until(race, () => race.over);
  expect(race.cars.some((c) => c.pits.length > 0)).toBe(true);
  expect(verify(JSON.parse(JSON.stringify(record(race)))).matches).toBe(true);
});
