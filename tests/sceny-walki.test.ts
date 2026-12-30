import { describe, expect, it } from 'vitest';
import { pack, unpack } from '../src/net/protocol.ts';
import { habitOf, known, type Habit } from '../src/sim/battle/rival-memory.ts';
import { NOTEBOOK, WITHOUT, type Decision } from '../src/sim/battle/skills.ts';
import type { DriverMemory } from '../src/sim/battle/driver.ts';
import { brakingZones } from '../src/sim/corners.ts';
import { INTACT } from '../src/sim/damage.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { getTrack } from '../src/sim/track.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import { stage, until, type Placed, type Scene, type Staged } from '../tools/scena.ts';

interface Run {
  readonly st: Staged;
  readonly closest: number;
  /** Zdarzenia gracza jako „rodzaj|powód”, w kolejności. */
  readonly mine: string[];
  readonly events: readonly RaceEvent[];
  readonly order: string;
  readonly diary: Decision[];
}
/** Rozgrywa scenę do podanej odległości za zakrętem. */
function play(
  scene: Scene,
  after = 300,
  each?: (race: Race, since: number) => void,
  mind?: (memory: DriverMemory, time: number) => DriverMemory,
): Run {
  let st = stage(scene);
  if (mind) {
    const save = st.race.save();
    const drivers = save.drivers.map((d, i) => (d && scene.cars[i]!.id === 'ja' ? mind(d, st.race.time) : d));
    st = { ...st, race: Race.load(st.config, { ...save, drivers }) };
  }
  const [from, start] = [st.race.events.length, st.race.time];
  const diary: Decision[] = [];
  NOTEBOOK.write = (d) => diary.push(d);
  try {
    const closest = until(st, st.zone.exit + after, (race) => each?.(race, race.time - start));
    const events = st.race.events.slice(from);
    const mine = events.filter((e) => e.driverId === 'ja').map((e) => `${e.kind}|${e.reason}`);
    const order = st.race
      .order()
      .map((c) => c.driverId)
      .join(' ');
    return { st, closest, mine, events, order, diary };
  } finally {
    NOTEBOOK.write = null;
  }
}
const me = (back: number, x: Partial<Placed> = {}): Placed => ({ id: 'ja', back, tempo: 'attack', ...x });
const guards = { rival: { tempos: [], defends: true } };

describe('1. pamięć o rywalu w jeździe', () => {
  it('w wyścigu zapamiętuje, gdzie lider się broni; drugi rywal i nowy wyścig zaczynają od zera', () => {
    const { race, config } = stage({
      ...{ track: 'monza', zone: 0, before: 5, config: { drs: 'on' } },
      cars: [{ id: 'lider', back: 0, pace: 1.006, tempo: 'attack' }, me(0.5), { id: 'inny', back: 3 }],
    });
    const length = race.track.length;
    const lider = (): Habit => habitOf((race.save().drivers[1]! as DriverMemory).habits, 'lider', 0)!;
    let fresh: Habit | null = null;
    while (race.car('lider').distance < 3.5 * length) {
      if (!fresh && race.car('ja').distance > 0.5 * length) fresh = lider();
      const at = race.car('lider').distance % length;
      // lider prosi o obronę przed pierwszą szykaną na każdym okrążeniu
      if (at > 60 && at < 63) race.submit({ type: 'defend', step: race.step, driverId: 'lider' });
      race.advance();
    }
    const { habits } = race.save().drivers[1]! as DriverMemory;
    expect(fresh!.closed).toBeGreaterThan(0.9);
    // po dwóch kolejnych okrążeniach bez obserwacji z bliska pamięć blednie, ale niczego nie przekręca
    expect(lider().closed).toBeGreaterThan(0.6);
    expect(lider().open).toBe(0);
    expect(known(habitOf(habits, 'inny', 0))).toBe(0);
    expect((new Race(config).save().drivers[1]! as DriverMemory).habits).toEqual([]);
  });

  const scene: Scene = { track: 'monza', zone: 1, before: 5, cars: [{ id: 'a', back: 0 }, me(0.3, { faster: 1.03 })] };
  const closes = (race: Race): void => {
    const to = race.track.length + brakingZones(race.track)[1]!.brake - race.car('a').distance;
    if (to < 190 && to > 186) race.submit({ type: 'defend', step: race.step, driverId: 'a' });
  };
  /** Kierowca pamięta trzy podobne obrony tego rywala przed tym zakrętem. */
  const remembers = (rivalId: string) => (memory: DriverMemory, time: number) => ({
    ...memory,
    habits: [
      { rivalId, zone: 1, closed: 3, open: 0, brakes: 0, exit: 1, foiled: 2, passed: 0, time, grip: 0.95, lessons: [] },
    ],
  });

  it('po trzech podobnych obronach szykuje inny ruch, a gdy rywal zostawi wewnętrzną, i tak z niej korzysta', () => {
    const fresh = play(scene, 300, closes);
    expect(fresh.mine[0]).toBe('attack|po wewnętrznej');
    const closed = play(scene, 300, closes, remembers('a'));
    expect(closed.mine).toContain('feint|');
    expect(closed.mine).not.toContain('attack|po wewnętrznej');
    const open = play(scene, 300, undefined, remembers('a'));
    expect(open.mine).toContain('feint|');
    expect(open.mine).toContain('attack|po wewnętrznej');
    expect(open.order).toBe('ja a');
    expect(Math.min(closed.closest, open.closest)).toBeGreaterThan(0);
  });

  it('pamięć o jednym rywalu nie zmienia jazdy za drugim', () => {
    expect(play(scene, 300, closes, remembers('ktoś inny')).mine).toEqual(play(scene, 300, closes).mine);
  });
});

describe('2. zwód', () => {
  const scene: Scene = {
    ...{ track: 'monza', zone: 5, before: 4 },
    cars: [{ id: 'a', back: 0, entry: guards }, me(0.25)],
  };

  it('jeden ruch, po którym rywal sam zjeżdża bronić, a kierowca wybiera drugą stronę', () => {
    const { mine, closest, events } = play(scene, 1500);
    expect(mine.filter((e) => e === 'feint|')).toHaveLength(1);
    expect(mine).toContain('feint|rywal zjechał');
    expect(events.some((e) => e.driverId === 'a' && e.kind === 'defend')).toBe(true);
    // po zwodzie wraca na szeroką linię i nie pcha się w zamkniętą wewnętrzną; od etapu 15 rywal zjeżdża spokojniej,
    // więc na dalszy atak po zewnętrznej starcza drogi dopiero wtedy, gdy kierowca idzie tam od razu, bez zwodu
    expect(mine).not.toContain('attack|po wewnętrznej');
    expect(closest).toBeGreaterThan(0.2);
    const direct = play({ ...scene, cars: [scene.cars[0]!, me(0.4)] }, 1500);
    expect(direct.mine).toContain('attack|po zewnętrznej');
    expect(direct.order).toBe('ja a');
  });

  it('gdy rywal nie reaguje, nie ma drugiego zwodu przed tym zakrętem ani slalomu', () => {
    const [a] = scene.cars;
    let turns = 0;
    let way = 0;
    const { mine, closest } = play({ ...scene, cars: [{ ...a!, entry: {} }, me(0.25)] }, 200, (race) => {
      const { lateralSpeed: s, distance } = race.car('ja');
      // w samym zakręcie w bok wozi auto już tor jazdy, więc liczą się ruchy na prostej
      if (distance > race.track.length + brakingZones(race.track)[scene.zone]!.brake) return;
      if (Math.abs(s) > 1.5 && Math.sign(s) !== way) {
        way = Math.sign(s);
        turns++;
      }
    });
    expect(mine.filter((e) => e === 'feint|').length).toBeLessThanOrEqual(1);
    expect(turns).toBeLessThanOrEqual(3);
    expect(closest).toBeGreaterThan(0.2);
  });

  it('gdy trzecie auto zajmuje drogę powrotu, zwodu nie ma', () => {
    const { mine, closest } = play({ ...scene, cars: [...scene.cars, { id: 'c', back: 0.3, lateral: 3.5 }] }, 200);
    expect(mine).not.toContain('feint|');
    expect(closest).toBeGreaterThan(-0.01);
  });

  it('zapis w trakcie zwodu i powrót do gry dają ten sam ciąg dalszy', () => {
    const st = stage(scene);
    let copy: Race | null = null;
    const from = st.race.events.length;
    while (st.race.car('ja').distance < st.from + st.zone.exit + 500) {
      st.race.advance();
      copy?.advance();
      if (!copy && st.race.events.slice(from).some((e) => e.kind === 'feint'))
        copy = Race.load(st.config, unpack(pack(st.race.save())));
    }
    expect(copy).not.toBeNull();
    expect(stateHash(copy!)).toBe(stateHash(st.race));
  });
});

describe('4. plan na następny zakręt', () => {
  /** O ile sekund przed rywalem (albo za nim, gdy ujemne) auto dojeżdża do drugiego następnego hamowania. */
  const later = (
    scene: Scene,
    planning: boolean,
  ): { gap: number; mine: string[]; diary: Decision[]; closest: number } => {
    if (!planning) WITHOUT.set('plan', new Set(['ja']));
    try {
      const zones = brakingZones(getTrack(scene.track));
      const from = zones[scene.zone]!;
      const goal = zones[scene.zone + 2]!.brake - from.exit;
      const seen = new Map<string, number>();
      const run = play(scene, goal + 60, (race) => {
        for (const c of race.cars)
          if (
            !seen.has(c.driverId) &&
            c.distance % race.track.length > zones[scene.zone + 2]!.brake &&
            c.distance > race.track.length
          )
            seen.set(c.driverId, race.time);
      });
      return { ...run, gap: seen.get('a')! - seen.get('ja')! };
    } finally {
      WITHOUT.clear();
    }
  };

  // Ta próba wymagała kiedyś, żeby odłożenie ataku się pojawiło. W 127 scenach „czekaj albo atakuj” czekanie prawie zawsze
  // przegrywało, a prognoza za bardzo wierzyła, że rywal nie obroni się w następnym zakręcie. Teraz liczy się to, czy
  // kierowca naprawdę porównuje oba sposoby i czy wybór się opłaca.
  it('porównuje atak teraz z przygotowaniem na kilka sposobów i wybiera to, co częściej się utrzymuje', () => {
    const scene: Scene = {
      ...{ track: 'monaco', zone: 0, before: 4 },
      cars: [{ id: 'a', back: 0, entry: guards }, me(0.25, { pace: 1.004 })],
    };
    const { diary, closest, gap } = later(scene, true);
    const note = diary.find((d) => d.driverId === 'ja' && d.options.some((o) => o.name.startsWith('przygotowanie')))!;
    expect(note.options.length).toBeGreaterThanOrEqual(3);
    const chosen = note.options.find((o) => o.out === undefined)!;
    for (const o of note.options) expect(chosen.chance, o.name).toBeGreaterThan(o.chance - 0.25);
    expect(closest).toBeGreaterThan(0);
    // dłuższy plan nie może wyjść gorzej niż patrzenie tylko na jeden zakręt
    expect(gap).toBeGreaterThanOrEqual(later(scene, false).gap - 0.05);
  });

  it('atak, który ma szanse, zaczyna od razu i w nieskończoność nie czeka nigdy', () => {
    // przy równych autach rywal czasem odzyskuje miejsce w cieniu na następnej prostej, a rozstrzygają o tym setne części
    // sekundy; dlatego liczą się wyprzedzenia w 21 scenach i średni zysk, a nie cztery wybrane odstępy
    const gains: number[] = [];
    let passes = 0;
    for (let k = 0; k <= 20; k++) {
      const back = 0.2 + k * 0.02;
      const cars = [{ id: 'a', back: 0 }, me(back)];
      const { mine, gap } = later({ track: 'monza', zone: 0, before: 6, cars }, true);
      expect(mine).not.toContain('plan|atak w następnym zakręcie');
      expect(
        mine.some((e) => e.startsWith('attack|') || e.startsWith('feint|')),
        `odstęp ${back}`,
      ).toBe(true);
      passes += mine.some((e) => e.startsWith('pass|')) ? 1 : 0;
      gains.push(gap);
    }
    expect(passes).toBeGreaterThanOrEqual(19);
    expect(gains.reduce((a, b) => a + b, 0) / gains.length).toBeGreaterThan(0.1);
    const long = play(
      { track: 'monaco', zone: 0, before: 6, cars: [{ id: 'a', back: 0 }, me(0.2, { pace: 1.004 })] },
      3000,
    );
    expect(long.mine.filter((e) => e === 'plan|atak w następnym zakręcie').length).toBeLessThanOrEqual(3);
  });

  it('namysł nad planem wyjścia nie zabiera kontry w szykanie', () => {
    // błąd z budowy 0.4.7: samo sprawdzenie planu blokowało kontrę, gdy kierowca jechał już po zewnętrznej
    const at = (back: number): Run =>
      play({ track: 'monza', zone: 0, before: 6, cars: [{ id: 'a', back: 0, entry: guards }, me(back)] }, 400);
    expect(at(0.15).mine.some((e) => e.startsWith('cutback|'))).toBe(true);
    // bez kontry i bez planu zostawał po tym zakręcie ponad 50 m z tyłu
    const { race } = at(0.2).st;
    expect(race.car('a').distance - race.car('ja').distance).toBeLessThan(20);
  });
});

describe('5. walka dwóch aut z przodu', () => {
  const pair = (track: string, zone: number, left: number, right: number, x: Partial<Placed> = {}): Scene => ({
    ...{ track, zone, before: 5 },
    cars: [
      { id: 'a', back: 0, lateral: left },
      { id: 'b', back: 0.01, lateral: right },
      me(0.2, { faster: 1.12, ...x }),
    ],
  });

  it('gdy z boku jest wolna jezdnia i dość przewagi, mija oba auta przed hamowaniem', () => {
    const { mine, order, closest } = play(pair('monza', 1, -4.6, -2));
    expect(mine).toContain('attack|obok dwóch aut');
    expect(order.startsWith('ja')).toBe(true);
    expect(closest).toBeGreaterThan(0.2);
  });

  it('gdy wolnej strony nie ma albo nie zdąży, nie pcha się obok dwóch aut i w nikogo nie wjeżdża', () => {
    for (const [track, zone] of [
      ['monza', 0],
      ['monza', 5],
      ['monaco', 0],
      ['spielberg', 1],
    ] as const) {
      const { mine, closest, events } = play(pair(track, zone, -1.3, 1.3, { back: 0.5, faster: 1.02 }));
      expect(mine).not.toContain('attack|obok dwóch aut');
      expect(closest).toBeGreaterThan(-0.01);
      expect(events.some((e) => e.kind === 'contact')).toBe(false);
    }
  });

  it('gdy luka między nimi może się jeszcze otworzyć, czeka za nią', () => {
    const { mine, closest } = play({ ...pair('monza', 0, -4, -1.6, { back: 0.4, faster: 1 }), before: 6 });
    expect(mine).toContain('probe|za luką');
    expect(closest).toBeGreaterThan(-0.01);
  });
});

describe('6. obrona', () => {
  it('gdy rywal przejdzie przed atakującym na drugą stronę, atak idzie dalej tam, gdzie jest auto, bez uderzenia w bok', () => {
    // Spielberg, prosta za Zakrętem 7: przed poprawką atakujący spychał rywala do krawędzi i uderzał w niego przy 300 km/h
    for (const back of [0.2, 0.3, 0.35, 0.4]) {
      const scene: Scene = { track: 'spielberg', zone: 4, before: 5, cars: [{ id: 'a', back: 0 }, me(back)] };
      const { events, closest } = play(scene, 300, hammer('a'));
      expect(events.some((e) => e.kind === 'contact')).toBe(false);
      expect(closest, `${back} s`).toBeGreaterThan(0.2);
    }
  });

  it('przed każdym zakrętem Spielbergu broni się przed jednym i przed dwoma autami bez kontaktu', () => {
    brakingZones(getTrack('spielberg')).forEach((_, zone) => {
      for (const cars of [
        [{ id: 'a', back: 0 }, me(0.3)],
        [{ id: 'a', back: 0 }, me(0.3, { lateral: -2 }), { ...me(0.31, { lateral: 2 }), id: 'c' }],
      ]) {
        const { events, closest } = play({ track: 'spielberg', zone, before: 5, cars }, 300, hammer('a'));
        expect(events.some((e) => e.kind === 'contact')).toBe(false);
        expect(closest, `strefa ${zone}, aut ${cars.length}`).toBeGreaterThan(0.05);
      }
    });
  });

  /** Rywal prosi o obronę na każdym kroku, na którym mógłby to zrobić człowiek z palcem na Q. */
  const hammer =
    (id: string) =>
    (race: Race, since: number): void => {
      if (since > 0.5 && race.step % 20 === 0) race.submit({ type: 'defend', step: race.step, driverId: id });
    };

  it('powtarzane Q nie daje dodatkowych ruchów ani zajeżdżania po rozpoczęciu hamowania', () => {
    for (const [track, zone] of [
      ['monza', 0],
      ['monza', 1],
      ['monaco', 0],
    ] as const) {
      const scene: Scene = { track, zone, before: 5, cars: [{ id: 'a', back: 0 }, me(0.3)] };
      let late = 0;
      const brake = stage(scene).zone.brake;
      const { events, closest } = play(scene, 100, (race, since) => {
        hammer('a')(race, since);
        const a = race.car('a');
        const at = a.distance - race.track.length;
        if (at > brake + 15 && events0(race, 'a', brake)) late++;
      });
      // jeden ruch na zakręt: prośba powtórzona już za szczytem dotyczy następnego
      const moves = events.filter((e) => e.driverId === 'a' && e.kind === 'defend').map((e) => e.corner);
      expect(new Set(moves).size).toBe(moves.length);
      expect(late).toBe(0);
      expect(events.some((e) => e.kind === 'contact')).toBe(false);
      expect(closest).toBeGreaterThan(0);
    }
  });

  it('z uszkodzonym skrzydłem broni się czysto, ale słabiej', () => {
    const run = (hurt: boolean): Run => {
      let done = !hurt;
      return play({ track: 'monza', zone: 1, before: 5, cars: [{ id: 'a', back: 0 }, me(0.4)] }, 400, (race, since) => {
        if (!done) race.car('a').damage = { ...INTACT, wing: [0.5, 0.5] };
        done = true;
        hammer('a')(race, since);
      });
    };
    const [whole, hurt] = [run(false), run(true)];
    expect(whole.order).toBe('a ja');
    expect(hurt.order).toBe('ja a');
    expect(Math.min(whole.closest, hurt.closest)).toBeGreaterThan(0.2);
  });

  it('przed dwoma autami jadącymi obok siebie broni się bez kontaktu', () => {
    for (const [track, zone] of [
      ['monza', 0],
      ['monza', 1],
      ['monaco', 0],
      ['monaco', 1],
    ] as const) {
      const cars = [{ id: 'a', back: 0 }, me(0.3, { lateral: -2 }), { ...me(0.31, { lateral: 2 }), id: 'c' }];
      const { events, closest } = play({ track, zone, before: 5, cars }, 400, hammer('a'));
      expect(events.some((e) => e.kind === 'contact')).toBe(false);
      expect(closest, `${track} ${zone}`).toBeGreaterThan(0.2);
    }
  });

  it('w dzienniku widać porównanie torów obrony i powód wyboru', () => {
    const { diary } = play(
      { track: 'monza', zone: 0, before: 6, cars: [{ id: 'a', back: 0 }, me(0.35)] },
      100,
      hammer('a'),
    );
    const guard = diary.find((d) => d.driverId === 'a' && d.options.some((o) => /środek|wewnętrzn/.test(o.name)));
    expect(guard).toBeDefined();
    expect(guard!.options.length).toBeGreaterThanOrEqual(2);
  });
});
/** Czy to auto zaczęło nowy ruch obronny po miejscu hamowania. */
const events0 = (race: Race, id: string, brake: number): boolean =>
  race.events.some(
    (e) =>
      e.kind === 'defend' &&
      e.driverId === id &&
      e.step === race.step &&
      race.car(id).distance % race.track.length > brake,
  );

describe('7. chwilowa słabość rywala', () => {
  /** Rywal po uślizgu przez chwilę prawie nie przyspiesza. */
  const slides = (race: Race, since: number): void => {
    if (since > 1.6) return;
    const a = race.car('a');
    a.speed = Math.max(a.speed - 0.12, 30);
    a.acceleration = -1;
  };
  const scene = (extra: Placed[] = []): Scene => ({
    ...{ track: 'monza', zone: 0, before: 7 },
    cars: [{ id: 'a', back: 0 }, me(0.35, { tempo: 'normal' }), ...extra],
  });

  it('w „Normalnie” wykorzystuje błąd, gdy jest miejsce; bez błędu jedzie spokojnie, a zajętej strony nie forsuje', () => {
    const calm = play(scene(), 400);
    expect(calm.mine).toEqual([]);
    expect(calm.order).toBe('a ja');
    const open = play(scene(), 400, slides);
    expect(open.mine).toContain('chance|wolno');
    expect(open.order).toBe('ja a');
    expect(open.closest).toBeGreaterThan(0.5);
    const busy = play(scene([{ id: 'c', back: 0.05, lateral: 3.4 }]), 400, slides);
    expect(busy.order.indexOf('a')).toBeLessThan(busy.order.indexOf('ja'));
    expect(busy.events.some((e) => e.kind === 'contact')).toBe(false);
  });

  it('nie zmienia polecenia tempa i nie zwiększa osiągów', () => {
    const { st } = play(scene(), 400, slides);
    expect(st.race.car('ja').tempo).toBe('normal');
  });
});

describe('9. ulewa za innymi autami', () => {
  it('za dwoma autami ma dalej do rywala niż na suchym i nikt na nikogo nie najeżdża', () => {
    const run = (weather: 'dry' | 'rain'): { gap: number; contacts: number } => {
      const { st, events } = play(
        {
          ...{ track: 'monza', zone: 3, before: 7, config: { weather } },
          cars: [{ id: 'a', back: 0 }, { id: 'b', back: 0.5 }, me(1, { tempo: 'normal' })],
        },
        -250,
      );
      const { race } = st;
      return {
        gap: (race.car('b').distance - race.car('ja').distance) / race.car('ja').speed,
        contacts: events.filter((e) => e.kind === 'contact').length,
      };
    };
    const [dry, wet] = [run('dry'), run('rain')];
    expect(wet.gap).toBeGreaterThan(dry.gap);
    expect(dry.contacts + wet.contacts).toBe(0);
  });
});
