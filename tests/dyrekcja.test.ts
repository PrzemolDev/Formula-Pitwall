/** Dyrekcja wyścigu po wypadku: żółta flaga, VSC i Safety Car. O wszystkim decyduje gra, tak samo u każdego gracza. */
import { describe, expect, it } from 'vitest';
import { controlView } from '../src/app/control-view.ts';
import { messageFor } from '../src/app/messages.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { assess, type HazardFacts } from '../src/rules/control.ts';
import type { ControlPhase } from '../src/sim/control.ts';
import { CAR } from '../src/sim/params.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { skipToTrial, trial, type TrialId } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { stateHash } from '../src/sim/replay.ts';
import { escortMove, type SafetyCarState } from '../src/sim/safety-car.ts';
import { around, SAFETY_CAR_ID } from '../src/sim/seen.ts';
import { getTrack, mod } from '../src/sim/track.ts';
import type { CarState, EventKind, GridEntry, RaceConfig } from '../src/sim/types.ts';
import { wreck } from './helpers.ts';

const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'] as const;
const until = (race: Race, ready: () => boolean, onStep?: () => void): void => {
  while (!ready()) {
    if (race.over || race.time > 2500) throw new Error('Nie doczekano się.');
    race.advance();
    onStep?.();
  }
};
const phase = (race: Race): ControlPhase => race.control!.state.phase;
const count = (race: Race, kind: EventKind): number => race.events.filter((e) => e.kind === kind).length;
const field = (cars: number, laps: number, trackId = 'monza', seed = 5): RaceConfig => ({
  trackId,
  laps,
  seed,
  grid: Array.from({ length: cars }, (_, slot): GridEntry => ({
    driverId: `d${String(slot).padStart(2, '0')}`,
    slot,
    pace: 1.002 - slot * 0.0004,
    tempo: 'normal',
    box: Math.floor(slot / 2),
    rival: { defends: slot % 2 === 0, tempos: [], stops: [] },
  })),
});
/** Rozstrzygnięte wypadki z tej samej próby co na ekranie startowym. */
const started = (id: TrialId): Race => {
  const { config, from } = trial(id)!;
  const race = new Race(config);
  skipToTrial(race, from);
  return race;
};
/** Pilnuje przez całą neutralizację tego, co nigdy nie może się zdarzyć. */
function watch(race: Race) {
  const bad: string[] = [];
  let order: string[] = [];
  let seen = race.events.length;
  let calm = 0;
  const free = (c: CarState): boolean => !c.out && !c.burst && !c.trouble && !c.pit;
  const step = (): void => {
    const { control, cars, track, time } = race;
    const at = `${time.toFixed(1)} s`;
    // od uderzenia do zabrania auta zawsze jest flaga w tym miejscu
    for (const c of cars)
      if (c.out && !c.out.cleared && !race.officials.yellowAt(c.distance, time))
        bad.push(`${at}: brak flagi przy ${c.driverId}`);
    const sc = control!.state.safetyCar;
    if (sc && !sc.pit)
      for (const c of cars) {
        if (c.pit || c.out?.cleared || Math.abs(sc.lateral - c.lateral) > CAR.width - 0.05) continue;
        if (Math.abs(around(sc.distance, c.distance, track.length)) < CAR.length - 0.4)
          bad.push(`${at}: SC na aucie ${c.driverId}`);
      }
    calm = control!.neutral ? calm + 1 : 0;
    // po kilku sekundach hamowania do wspólnego tempa kolejność na torze się nie zmienia
    const now = cars
      .filter(free)
      .sort((a, b) => b.distance - a.distance)
      .map((c) => c.driverId);
    if (
      calm > 360 &&
      now.length === order.length &&
      now.join() !== order.join() &&
      [...now].sort().join() === [...order].sort().join()
    )
      bad.push(`${at}: zmiana kolejności ${order} na ${now}`);
    order = now;
    for (; seen < race.events.length; seen++) {
      const e = race.events[seen]!;
      if (calm > 0 && (e.kind === 'contact' || e.kind === 'drs')) bad.push(`${at}: ${e.kind} ${e.driverId}`);
    }
    if (control!.neutral && cars.some((c) => c.drs)) bad.push(`${at}: otwarty DRS`);
  };
  return { bad, step };
}

describe('ocena wypadku', () => {
  const facts: HazardFacts = { outside: 6, toLine: 11, speed: 50, hit: 9, coming: 1, running: 3, others: 0 };
  it('S6-01: auto na linii jazdy zawsze sprowadza Safety Car', () => {
    for (const speed of [15, 45, 80])
      expect(assess({ ...facts, outside: -3, toLine: 1, speed, hit: 0 }).response).toBe('sc');
  });
  it('S6-02: auto daleko na poboczu to żółta flaga albo VSC, zależnie od miejsca', () => {
    expect(assess({ ...facts, speed: 20, hit: 2 }).response).toBe('yellow');
    expect(assess(facts).response).toBe('vsc');
  });
  it('im gorsze położenie, uderzenie i ruch, tym więcej punktów', () => {
    const { points } = assess(facts);
    for (const worse of [{ outside: 0.2 }, { speed: 80 }, { others: 1 }, { coming: 3 }] as const)
      expect(assess({ ...facts, ...worse }).points).toBeGreaterThan(points);
  });
});

describe('VSC', () => {
  it('gra sama je ogłasza i kończy: nikt nie wyprzedza, DRS nie działa, a flaga świeci do zabrania auta', () => {
    const race = started('vsc');
    const { bad, step } = watch(race);
    until(race, () => phase(race) === 'vsc', step);
    const [wrecked] = race.cars.filter((c) => c.out);
    const before = race.order().map((c) => c.driverId);
    expect(controlView(race, 'prz')).toMatchObject({ kind: 'vsc' });
    // na telefonie w pionie widać tylko krótką wersję, więc zakaz musi być także w niej
    for (const words of ['note', 'brief'] as const) expect(controlView(race, 'prz')![words]).toMatch(/nie wyprzedzaj/);
    until(race, () => phase(race) === 'vsc-ending', step);
    expect(controlView(race, 'prz')!.brief).toMatch(/nie wyprzedzaj/);
    expect(wrecked!.out!.cleared).toBe(true);
    until(race, () => phase(race) === 'none', step);
    expect(race.order().map((c) => c.driverId)).toEqual(before);
    expect(controlView(race, 'prz')).toMatchObject({ kind: 'green' });
    expect(bad).toEqual([]);
    expect([count(race, 'vsc'), count(race, 'vsc-ending'), count(race, 'vsc-end'), count(race, 'sc')]).toEqual([
      1, 1, 1, 0,
    ]);
    // wszyscy dowiadują się tego samego, a zapowiedź mówi, kto i gdzie
    const { events } = race;
    const said = messageFor(
      events.find((e) => e.kind === 'vsc')!,
      'var',
      (id) => id.toUpperCase(),
      1,
    );
    expect(JSON.stringify(said)).toMatch(/VSC.*LEM/);
    until(race, () => race.over, step);
    expect(race.cars.filter((c) => c.finishTime !== null)).toHaveLength(4);
  });

  it('S6-04: postój podczas neutralizacji kosztuje mniej i prognoza o tym wie', () => {
    const loss = (neutral: boolean): { said: number; real: number } => {
      const race = new Race(field(4, 6));
      const me = race.car('d00');
      until(race, () => me.lap === 2 && me.distance > race.track.length * 1.78);
      if (neutral) {
        wreck(race, 'd03', 'edge');
        until(race, () => race.control!.neutral);
      }
      race.submit({ type: 'pit', step: race.step, driverId: 'd00', compound: 'M', lap: 2 });
      for (let k = 0; k < 240; k++) race.advance();
      const said = pitForecast(race, 'd00')!;
      expect(said.cheap).toBe(neutral);
      until(race, () => me.pits.length === 1);
      return { said: said.loss, real: me.pits[0]!.loss };
    };
    const [usual, cheap] = [loss(false), loss(true)];
    expect(cheap.real).toBeLessThan(usual.real - 4);
    expect(Math.abs(cheap.said - cheap.real)).toBeLessThan(2.5);
    expect(Math.abs(usual.said - usual.real)).toBeLessThan(2.5);
  });

  it('S6-05: drugi wypadek na linii jazdy podczas VSC zmienia je w Safety Car bez chwili ścigania', () => {
    const race = started('vsc');
    until(race, () => phase(race) === 'vsc');
    wreck(race, 'var', 'line');
    until(
      race,
      () => phase(race) === 'sc',
      () => expect(race.control!.neutral).toBe(true),
    );
    expect(race.control!.state.hazards).toHaveLength(2);
    until(race, () => race.over);
    expect(race.cars.filter((c) => c.finishTime !== null)).toHaveLength(3);
  });
});

describe('Safety Car', () => {
  it.each([
    ['próba w Monako', () => started('safety-car'), 5],
    // ziarno 6: w 5 od etapu 15 aż trzy auta mają po starcie uszkodzone skrzydło i słusznie zjeżdżają w neutralizacji
    ['22 auta na Monzy', () => new Race(field(22, 6, 'monza', 6)), 22],
  ] as const)('%s: zbiera stawkę bez zmiany kolejności, zjeżdża i wznawia wyścig', (_, begin, cars) => {
    const race = begin();
    const { bad, step } = watch(race);
    if (cars === 22) {
      until(race, () => race.car('d08').distance > race.track.length * 1.3);
      wreck(race, 'd08', 'line');
    }
    until(race, () => phase(race) === 'sc', step);
    expect(controlView(race, race.cars[0]!.driverId)).toMatchObject({ kind: 'sc' });
    const seen = new Set<string>();
    const look = (): void => {
      step();
      const view = controlView(race, race.cars.at(-1)!.driverId);
      if (view?.kind === 'sc') seen.add(`${view.note}|${view.brief}`);
    };
    until(race, () => race.control!.onTrack, look);
    until(race, () => phase(race) === 'sc-in', look);
    // zapowiedź może paść, gdy ostatnie auta jeszcze dojeżdżają, ale przed zjazdem Safety Cara stawka jest cała
    until(race, () => !race.control!.onTrack, look);
    // zakaz jest w każdej chwili, w długiej i w krótkiej wersji
    expect(
      [...seen].filter((s) => !/nie wyprzedzaj.*\|nie wyprzedzaj|za linią mety\|wyprzedzaj za metą/.test(s)),
    ).toEqual([]);
    // stawka jest zebrana: od Safety Cara do ostatniego auta nikt nie zostawia wielkiej dziury
    // kto zjechał do boksu w czasie neutralizacji, na przykład po nowe skrzydło, ten dogania stawkę osobno
    const called = race.events.find((e) => e.kind === 'sc')!.time;
    const boxed = new Set(race.events.filter((e) => e.kind === 'pit-entry' && e.time > called).map((e) => e.driverId));
    expect(boxed.size).toBeLessThan(cars === 22 ? 3 : 1);
    const at = race.cars
      .filter((c) => !c.out && !c.pit && !boxed.has(c.driverId))
      .map((c) => c.distance)
      .sort((a, b) => b - a);
    at.slice(1).forEach((d, k) => expect(at[k]! - d).toBeLessThan(cars === 22 ? 260 : 120));
    until(race, () => phase(race) === 'restart' || phase(race) === 'none', step);
    const { safetyCar } = race.control!.state;
    expect(safetyCar!.pit).not.toBeNull();
    until(race, () => safetyCar !== null && race.control!.state.safetyCar!.pit?.phase === 'stop', step);
    until(race, () => race.over);
    expect(bad).toEqual([]);
    expect([count(race, 'sc'), count(race, 'sc-in'), count(race, 'sc-end')]).toEqual([1, 1, 1]);
    expect(race.cars.filter((c) => c.finishTime !== null)).toHaveLength(cars - 1);
  });

  it('S6-03: auta między Safety Carem a liderem dostają zielone światło i doganiają koniec stawki', () => {
    // dublowane auto jedzie tuż przed liderem, a Safety Car jest już na torze, zanim do niego dojedzie: gdy dopiero
    // wyjeżdża z alei, auto mija go i zielone światło nie jest potrzebne
    // bez planów rywali nikt nie zjeżdża po tani postój, więc kolejność na torze jest zawsze taka, jak ustawia ją próba
    const config = field(4, 8);
    const race = new Race({ ...config, grid: config.grid.map(({ rival: _, ...own }) => own) });
    const [leader, late] = [race.car('d00'), race.car('d03')];
    until(race, () => leader.distance > race.track.length * 2.7);
    late.distance = leader.distance + 220 - race.track.length;
    late.lap -= 1;
    late.lapTimes = late.lapTimes.slice(0, -1);
    wreck(race, 'd02', 'line');
    let waved = false;
    until(
      race,
      () => phase(race) === 'sc-in',
      () => (waved ||= race.control!.state.safetyCar!.waving),
    );
    expect(waved).toBe(true);
    // minęło Safety Cara i jedzie dalej dookoła toru na koniec kolejki, więc przed liderem jest już tylko Safety Car
    const { length } = race.track;
    const before = (distance: number): number => mod(distance - leader.distance, length);
    expect(before(late.distance)).toBeGreaterThan(before(race.control!.state.safetyCar!.distance));
    expect(late.distance).toBeLessThan(leader.distance);
    until(race, () => phase(race) === 'restart');
    expect(race.order().map((c) => c.driverId)).toEqual(['d00', 'd01', 'd03', 'd02']);
    until(race, () => phase(race) === 'none');
    // po restarcie dwaj pierwsi mogą się wyprzedzać, ale dublowany nie odzyskuje okrążenia
    until(race, () => race.over);
    expect(
      race
        .order()
        .slice(2)
        .map((c) => c.driverId),
    ).toEqual(['d03', 'd02']);
  });

  it('S6-06: nowy wypadek po zapowiedzi zjazdu zatrzymuje Safety Car na torze', () => {
    const race = started('safety-car');
    until(race, () => phase(race) === 'sc-in');
    const last = race
      .order()
      .filter((c) => !c.out)
      .at(-1)!;
    wreck(race, last.driverId, 'line');
    until(race, () => phase(race) === 'sc');
    expect(count(race, 'sc-stays')).toBe(1);
    until(race, () => race.over);
    expect(count(race, 'sc-end')).toBeLessThanOrEqual(1);
    expect(race.cars.filter((c) => c.finishTime !== null)).toHaveLength(3);
  });

  it('S6-07: po zjeździe Safety Cara do linii nikt nie zyskuje miejsca, a za linią wolno już walczyć', () => {
    const race = started('safety-car');
    until(race, () => phase(race) === 'sc-in' && !race.control!.onTrack);
    const order = race.order().map((c) => c.driverId);
    until(
      race,
      () => phase(race) === 'none',
      () => expect(race.order().map((c) => c.driverId)).toEqual(order),
    );
    expect(race.cars.every((c) => race.dutyOf(c.driverId).length === 0)).toBe(true);
  });

  // dwa wyścigi znalezione w losowych próbach: auto z pękniętą oponą wolno jedzie w kolejce za Safety Carem
  it.each([
    [515, 0, 21493.80610784359],
    [610, 1, 19567.744570572588],
  ])('auto z pękniętą oponą nie miesza w kolejce za Safety Carem (losowanie %i)', (seed, slot, fault) => {
    const base = setupConfig({ ...DEFAULT_SETUP, cars: 5, track: 'monaco', laps: 10 }, seed);
    const rival = { defends: false, tempos: [], stops: [], ...base.grid[slot]!.rival };
    const grid = base.grid.map((g, i) => (i === slot ? { ...g, rival: { ...rival, fault } } : g));
    const race = new Race({ ...base, grid });
    const { bad, step } = watch(race);
    until(race, () => race.over, step);
    expect(count(race, 'sc')).toBe(1);
    expect(bad).toEqual([]);
  });

  it('S6-08: wypadek pod koniec wyścigu nie wzywa Safety Cara, a stawka mija metę bez wyprzedzania', () => {
    const race = new Race(field(4, 3));
    until(race, () => race.car('d00').distance > race.track.length * 2.35);
    wreck(race, 'd02', 'line');
    until(race, () => race.control!.neutral);
    expect(phase(race)).toBe('vsc');
    const order = race.order().map((c) => c.driverId);
    until(race, () => race.over);
    expect(race.order().map((c) => c.driverId)).toEqual(order);
    expect(race.control!.state.phase).toBe('none');
  });
});

describe('kilka wypadków i ostatnie auta', () => {
  it.each(TRACKS)('%s: dwa wraki w różnych sektorach mają swoje flagi do końca', (track) => {
    const race = new Race(field(6, 5, track));
    const L = race.track.length;
    until(race, () => race.car('d05').distance > L * 1.2);
    const { bad, step } = watch(race);
    wreck(race, 'd05', 'edge');
    until(race, () => race.car('d04').distance > L * 1.62, step);
    wreck(race, 'd04', 'edge');
    until(race, () => race.cars.every((c) => !c.out || c.out.cleared), step);
    until(race, () => !race.control!.neutral && phase(race) === 'none', step);
    expect(bad).toEqual([]);
    until(race, () => race.over);
    // kto przejechał więcej, ten jest wyżej, także wśród rozbitych
    expect(
      race
        .order()
        .slice(-2)
        .map((c) => c.driverId),
    ).toEqual(['d04', 'd05']);
  });

  it('kolejność rozbitych zależy od przejechanej drogi, a nie od kolejności wypadków ani aut w tablicy', () => {
    for (const reverse of [false, true]) {
      const config = field(4, 4);
      const race = new Race(reverse ? { ...config, grid: [...config.grid].reverse() } : config);
      until(race, () => race.car('d00').distance > race.track.length * 1.5);
      for (const id of ['d01', 'd03', 'd02']) {
        wreck(race, id, 'edge');
        for (let k = 0; k < 120; k++) race.advance();
      }
      // d02 minął miejsce, w którym stanął d01, zanim sam odpadł
      const way = (id: string): number => race.car(id).distance;
      expect(way('d02')).toBeGreaterThan(way('d01'));
      const far = ['d01', 'd02', 'd03'].sort((a, b) => way(b) - way(a));
      expect(far).not.toEqual(['d01', 'd03', 'd02']);
      expect(race.order().map((c) => c.driverId)).toEqual(['d00', ...far]);
      until(race, () => race.over);
      expect(race.order()[0]!.finishTime).not.toBeNull();
    }
  });

  it('gdy lider stoi w boksie, Safety Car nie wyjeżdża tuż za autem, które właśnie obejmuje prowadzenie', () => {
    // Lider zjeżdża tuż przed wezwaniem, a drugi, jadący blisko, mija wtedy wyjazd z alei. Oba wypadki, trzeciego i
    // czwartego auta, są ustawione w chwili zjazdu. Zjazd zależy od przebiegu wyścigu, więc liczy się pierwsze losowanie,
    // w którym ta sytuacja naprawdę powstała.
    const close = (race: Race): boolean => race.order()[0]!.distance - race.order()[1]!.distance < 100;
    const staged = [614, 640, 646, 601, 605, 619].some((seed) => {
      const race = new Race(
        setupConfig({ ...DEFAULT_SETUP, cars: 5, track: 'monza', laps: 10, carPace: 'varied' }, seed),
      );
      while (!race.over && !race.order()[0]!.pit) race.advance();
      if (race.over || !close(race)) return false;
      const [, second, ...rest] = race.order().map((c) => c.driverId);
      for (const id of rest.slice(0, 2)) wreck(race, id, 'line');
      until(race, () => count(race, 'sc-led') === 1);
      if (race.order()[0]!.driverId !== second) return false;
      const at = (kind: EventKind): number => race.events.find((e) => e.kind === kind)!.time;
      // przed poprawką nowy lider gonił Safety Cara 275 s
      expect(at('sc-led') - at('sc'), `losowanie ${seed}`).toBeLessThan(150);
      return true;
    });
    expect(staged).toBe(true);
  });

  it('gdy lider dopiero zjeżdża do boksu, Safety Car wyjeżdża przed autem, które po nim poprowadzi', () => {
    // dwa wypadki z losowania 565: prowadzący zjeżdżają po kolei, więc Safety Car stale trafiał na zjeżdżającego
    const base = setupConfig({ ...DEFAULT_SETUP, cars: 5, track: 'monza', laps: 10, carPace: 'varied' }, 565);
    const faults: Readonly<Record<string, number>> = { lem: 8260.505882523163, fer: 11797.327903618338 };
    const race = new Race({
      ...base,
      grid: base.grid.map((g) =>
        faults[g.driverId]
          ? { ...g, rival: { defends: false, tempos: [], ...g.rival, fault: faults[g.driverId]! } }
          : g,
      ),
    });
    // do wersji 0.4.5 fer rozbijał się w 174,3 s o niewidzialną ścianę; prawdziwa banda stoi tam dalej,
    // więc auto wróciłoby na tor, a próba dotyczy tego samego wypadku w tej samej chwili
    until(race, () => race.time > 174.3);
    expect(race.car('fer').trouble?.cause).toBe('burst');
    wreck(race, 'fer', 'edge');
    until(race, () => count(race, 'sc-led') === 1);
    const at = (kind: EventKind): number => race.events.find((e) => e.kind === kind)!.time;
    // przed poprawką lider ustawiał się za Safety Carem dopiero po 307 s
    expect(at('sc-led') - at('sc')).toBeLessThan(150);
  });

  it('gdy odpada ostatnie jadące auto, wyścig kończy się sam', () => {
    const race = new Race(field(3, 3));
    until(race, () => race.car('d00').distance > race.track.length * 1.3);
    wreck(race, 'd01', 'line');
    wreck(race, 'd02', 'edge');
    until(race, () => race.control!.neutral);
    wreck(race, 'd00', 'line');
    until(race, () => race.over);
    expect(race.time).toBeLessThan(400);
    const ways = race.order().map((c) => c.distance);
    expect(ways).toEqual([...ways].sort((a, b) => b - a));
  });
});

describe('to samo u wszystkich', () => {
  it.each(['vsc', 'safety-car'] as const)(
    '%s: zapis w każdej fazie biegnie dalej bit w bit, a kolejność aut w tablicy nic nie zmienia',
    (id) => {
      const race = started(id);
      const { config } = race;
      const copies: Race[] = [];
      const phases: ControlPhase[] = [];
      const copy = (): void => void copies.push(Race.load(config, unpack(pack(race.save()))));
      copy();
      while (race.phase !== 'finished' && !(phases.length > 1 && phase(race) === 'none')) {
        race.advance();
        if (phases.at(-1) !== phase(race)) {
          phases.push(phase(race));
          copy();
        }
        // także w środku drogi Safety Cara przez aleję
        const { pit } = race.control!.state.safetyCar!;
        if (pit && pit.phase !== 'stop' && race.step % 400 === 0) copy();
      }
      expect(phases).toEqual(
        id === 'vsc' ? ['none', 'vsc', 'vsc-ending', 'none'] : ['none', 'sc', 'sc-in', 'restart', 'none'],
      );
      const other = new Race({ ...config, grid: [...config.grid].reverse() });
      for (const c of [...copies, other]) while (c.step < race.step) c.advance();
      for (const c of copies) expect(stateHash(c)).toBe(stateHash(race));
      for (const c of race.cars) expect(other.car(c.driverId)).toEqual(c);
      expect(other.control!.state.safetyCar).toEqual(race.control!.state.safetyCar);
    },
  );
});

describe('Safety Car omija rozbite auto', () => {
  it('także tuż za krótkim wyjazdem z alei, z którego wpada na tor szybko w poprzek', () => {
    // miejsce, prędkość i ruch w bok z wyścigu w Monako (numer 554), w którym otarł się o wrak
    const track = getTrack('monaco');
    const wreck = { distance: 267, lateral: -3.44, speed: 0 };
    let sc: SafetyCarState = {
      ...{ driverId: SAFETY_CAR_ID, distance: 232, lateral: 4.6, lateralSpeed: -7.9, speed: 23.6, acceleration: 0 },
      ...{ lane: 0, trouble: null, pit: null, waving: false, trail: [] },
    };
    const drive = { pace: 0.5, waving: false, pit: 0, side: 1 } as const;
    for (let step = 0; step < 60 * 12 && sc.distance < 300; step++) {
      sc = { ...sc, ...escortMove(track, sc, drive, [wreck]) };
      const beside = Math.abs(sc.lateral - wreck.lateral) > CAR.width;
      expect(beside || Math.abs(sc.distance - wreck.distance) > CAR.length, `krok ${step}`).toBe(true);
    }
    expect(sc.distance).toBeGreaterThan(300);
  });
});
