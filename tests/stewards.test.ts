import { describe, expect, it } from 'vitest';
import {
  advantageRuling,
  collisionRuling,
  limitsRuling,
  type CollisionFacts,
  type Party,
  type Ruling,
} from '../src/rules/stewards.ts';
import { ARTICLES } from '../src/rules/types.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { raceConfig } from '../src/sim/setup.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { raceWith, randomRace } from '../tools/losowy-wyscig.ts';
import { chase, type Trial } from '../tools/poscig.ts';
import { crashRace, lateChase } from '../tools/sceny.ts';
import { finish } from './helpers.ts';

const clean: Party = { attacking: false, entitled: null, tooFast: false, moved: false, room: 5, helpless: false };
const party = (p: Partial<Party> = {}): Party => ({ ...clean, ...p });
const side = (striker: Partial<Party>, struck: Partial<Party>, more: Partial<CollisionFacts> = {}): CollisionFacts => ({
  rear: false,
  level: 2,
  striker: party(striker),
  struck: party(struck),
  yellow: false,
  firstLap: false,
  lostByStriker: 0,
  lostByStruck: 0,
  ...more,
});
const late = { attacking: true, entitled: false, tooFast: true };

/** Dwadzieścia opisanych incydentów: sytuacja, decyzja, sekundy, kto i przepis. */
const INCIDENTS: ReadonlyArray<readonly [string, Ruling, Ruling['outcome'], number, Ruling['guilty'], string]> = [
  [
    '1. atak z za późnym hamowaniem, uderzenie bez straty pozycji',
    collisionRuling(side(late, {})),
    'penalty',
    5,
    'striker',
    'KARA-10',
  ],
  [
    '2. to samo, rywal stracił pozycję',
    collisionRuling(side(late, {}, { lostByStruck: 1 })),
    'penalty',
    10,
    'striker',
    'KARA-10',
  ],
  ['3. to samo, rywal się obrócił', collisionRuling(side(late, {}, { level: 3 })), 'penalty', 10, 'striker', 'KARA-10'],
  [
    '4. to samo na pierwszym okrążeniu, z obrotem: stopień łagodniej',
    collisionRuling(side(late, {}, { level: 3, firstLap: true })),
    'penalty',
    5,
    'striker',
    'KARA-10',
  ],
  [
    '5. to samo na pierwszym okrążeniu, bez skutków dla pozycji',
    collisionRuling(side(late, {}, { firstLap: true })),
    'warning',
    0,
    'striker',
    'KARA-10',
  ],
  [
    '6. za późne hamowanie, ale tylko otarcie',
    collisionRuling(side(late, {}, { level: 1 })),
    'none',
    0,
    'striker',
    'KARA-10',
  ],
  [
    '7. broniący nie zostawił miejsca autu, które miało do niego prawo',
    collisionRuling(side({ room: 1.2 }, { attacking: true, entitled: true })),
    'penalty',
    5,
    'striker',
    'KARA-11',
  ],
  [
    '8. ta sama sytuacja, ale zostawił 2,3 m',
    collisionRuling(side({ room: 2.3 }, { attacking: true, entitled: true })),
    'racing',
    0,
    null,
    'WALKA-14',
  ],
  [
    '9. atakujący z prawem do miejsca wjechał w broniącego, który nie zostawił miejsca',
    collisionRuling(side({ attacking: true, entitled: true }, { room: 1 })),
    'penalty',
    5,
    'struck',
    'KARA-11',
  ],
  [
    '10. zmiana kierunku podczas hamowania',
    collisionRuling(side({ moved: true }, { attacking: true, entitled: true })),
    'penalty',
    5,
    'striker',
    'KARA-11',
  ],
  [
    '11. zmiana kierunku i za późne hamowanie rywala',
    collisionRuling(side({ moved: true }, { attacking: true, tooFast: true })),
    'racing',
    0,
    null,
    'WALKA-14',
  ],
  ['12. dwa auta zbliżyły się do siebie na prostej', collisionRuling(side({}, {})), 'racing', 0, null, 'WALKA-14'],
  ['13. najechanie na tył', collisionRuling(side({}, {}, { rear: true })), 'penalty', 5, 'striker', 'KARA-10'],
  [
    '14. mocne najechanie na tył',
    collisionRuling(side({}, {}, { rear: true, level: 3 })),
    'penalty',
    10,
    'striker',
    'KARA-10',
  ],
  [
    '15. najechanie na obrócone auto',
    collisionRuling(side({}, { helpless: true }, { rear: true })),
    'racing',
    0,
    null,
    'WALKA-14',
  ],
  [
    '16. najechanie na obrócone auto w odcinku z żółtą flagą',
    collisionRuling(side({}, { helpless: true }, { rear: true, yellow: true })),
    'penalty',
    5,
    'striker',
    'KARA-10',
  ],
  [
    '17. auto wytrącone cudzym uderzeniem wpadło na trzecie',
    collisionRuling(side({ helpless: true }, {})),
    'racing',
    0,
    null,
    'WALKA-14',
  ],
  ['18. trzeci i czwarty wyjazd poza limity toru', limitsRuling(4), 'penalty', 5, 'striker', 'LIMIT-02'],
  [
    '19. pozycja zdobyta poza torem i oddana',
    advantageRuling({ returned: true, rivalGone: false, kept: false }),
    'none',
    0,
    'striker',
    'WALKA-09',
  ],
  [
    '20. pozycja zdobyta poza torem i świadomie zatrzymana',
    advantageRuling({ returned: false, rivalGone: false, kept: true }),
    'penalty',
    10,
    'striker',
    'KARA-08',
  ],
];

describe('sędziowie: dwadzieścia opisanych incydentów', () => {
  it.each(INCIDENTS)('%s', (_, ruling, outcome, seconds, guilty, rule) => {
    expect(ruling).toMatchObject({ outcome, seconds, guilty, rule });
    expect(ruling.reason).not.toBe('');
    expect(ARTICLES[ruling.rule]).toBeTruthy();
  });
  it('limity toru: dwa wyjazdy bez skutku, trzeci to ostrzeżenie, a każdy następny 5 s', () => {
    expect([1, 2, 3, 4, 5].map((n) => limitsRuling(n).outcome)).toEqual([
      'none',
      'none',
      'warning',
      'penalty',
      'penalty',
    ]);
  });
  it('nieoddana pozycja na mecie kosztuje 5 s, a rywal, który sam odpadł, zamyka sprawę', () => {
    expect(advantageRuling({ returned: false, rivalGone: false, kept: false }).seconds).toBe(5);
    expect(advantageRuling({ returned: false, rivalGone: true, kept: false }).outcome).toBe('none');
  });
  it('wina musi sięgać 70%, żeby ktoś dostał karę', () => {
    for (const f of [side(late, { moved: true }), side({ attacking: true, entitled: false }, { moved: true })])
      expect(collisionRuling(f).outcome).toBe('racing');
  });
});

describe('sędziowie: w wyścigu', () => {
  /** Atak, w którym kierowca się przelicza i ścina szykanę. */
  const CUT: Trial = { place: 'Rettifilo', gap: 0.375, rival: 'attack', paceMe: 1, further: 1900 };
  const cut = (extra: Partial<Trial> = {}) => chase({ ...CUT, ...extra });

  it('kierowca sam oddaje pozycję zdobytą poza torem i nie dostaje kary', () => {
    // spóźnienie jest częścią sceny: czy kierowca sam się na nie zdecyduje, zależy od jego jazdy, a nie od sędziów
    const { race, events } = lateChase(3.12, { ...CUT, gap: 0.325 });
    const kinds = events.map((e) => e.kind);
    expect(kinds).toContain('wide');
    expect(kinds.indexOf('gaveback')).toBeGreaterThan(kinds.indexOf('giveback'));
    expect(race.car('gracz').penalty).toBe(0);
    expect(race.officials.state.incidents.find((x) => x.kind === 'advantage')?.ruling?.outcome).toBe('none');
    // po oddaniu nie odbiera jej od razu przed tym samym zakrętem
    const back = events.find((e) => e.kind === 'gaveback')!;
    expect(
      events.some((e) => e.kind === 'attack' && e.driverId === 'gracz' && e.time > back.time && e.time < back.time + 5),
    ).toBe(false);
  });

  it('ten sam pościg bez wymuszonego spóźnienia: kto zyskał poza torem, oddaje pozycję i nikt nie dostaje kary', () => {
    const { race, events } = cut();
    const kinds = events.map((e) => e.kind);
    expect(kinds).toContain('attack');
    if (kinds.includes('giveback')) expect(kinds.indexOf('gaveback')).toBeGreaterThan(kinds.indexOf('giveback'));
    expect(kinds.includes('giveback') || !kinds.includes('wide')).toBe(true);
    expect(race.cars.map((c) => c.penalty)).toEqual([0, 0]);
    expect(race.car('gracz').contacts).toBe(0);
  });

  it('polecenie „Nie oddawaj” zatrzymuje pozycję i kosztuje 10 s, także gdy auto odjedzie rywalowi', () => {
    // spóźnienie należy do sceny, bo od 0.4.7 kierowca sam nie hamuje już tak późno, żeby ściąć szykanę
    const { race, events } = lateChase(3.12, { ...CUT, keep: true, gap: 0.375, rival: 'normal', paceMe: 1.004 });
    while (race.officials.state.incidents.find((x) => x.kind === 'advantage')!.ruling === null) race.advance();
    expect(events.map((e) => e.kind)).toContain('giveback');
    expect(race.car('gracz').penalty).toBe(10);
    expect(race.officials.state.penalties[0]).toMatchObject({ driverId: 'gracz', seconds: 10, rule: 'KARA-08' });
  });

  const clashes = (r: Race): number => r.officials.state.incidents.filter((x) => x.kind === 'contact').length;
  const busy = (): Race => finish(crashRace());
  // wyścigi, na których te próby działały wcześniej (67 i 74 miały po kilka kontaktów w 0.4.5); zostają jako regresja
  const earlier = (): Race[] => [51, 52, 67, 74].map((n) => finish(randomRace(10, n)));
  /** Te same wyścigi przejechane raz i użyte w kilku próbach, bo każda z nich tylko je czyta. */
  let driven: Race[] | null = null;
  const all = (): Race[] => (driven ??= [busy(), ...earlier()]);

  it('scena z czterema zderzeniami ma mocne, średnie i lekkie najechanie oraz uderzenie bokiem', () => {
    const race = busy();
    expect(clashes(race)).toBe(4);
    const seen = race.officials.state.incidents.map((x) => [x.facts!.rear, x.facts!.level, x.ruling!.outcome]);
    expect(seen.map(String).sort()).toEqual(
      [
        [false, 3, 'racing'],
        [true, 1, 'none'],
        [true, 2, 'penalty'],
        [true, 3, 'penalty'],
      ].map(String),
    );
  });

  it('każdy incydent ma komplet dowodów, a decyzja policzona ponownie z zapisu jest taka sama', () => {
    const races = all();
    const incidents = races.flatMap((r) => r.officials.state.incidents);
    const contacts = incidents.filter((x) => x.kind === 'contact');
    expect(contacts.length).toBeGreaterThan(2);
    for (const x of incidents) {
      expect(x.ruling, `incydent ${x.id}`).not.toBeNull();
      expect(x.corner).not.toBe('');
      expect(x.lap).toBeGreaterThan(0);
      expect([1, 2, 3]).toContain(x.sector);
      for (const e of x.cars) {
        expect(e.path.length).toBeGreaterThan(20);
        expect(e.path.length).toBeLessThanOrEqual(162);
      }
    }
    for (const x of contacts) {
      expect(x.cars.length).toBe(2);
      const again = collisionRuling(x.facts!);
      if (!x.ruling!.reason.startsWith('kara już')) expect(x.ruling).toMatchObject(again);
    }
  });

  it('każda kara ma powód, przepis z artykułem i zapis incydentu, a suma zgadza się z wynikiem', () => {
    for (const race of [...all(), finish(randomRace(10, 30)), finish(randomRace(4, 30))]) {
      for (const p of race.officials.state.penalties) {
        expect([5, 10]).toContain(p.seconds);
        expect(p.reason).not.toBe('');
        expect(ARTICLES[p.rule]).toBeTruthy();
        expect(race.officials.state.incidents[p.incident]!.ruling!.driverId).toBe(p.driverId);
      }
      for (const c of race.cars) {
        const sum = race.officials.state.penalties
          .filter((p) => p.driverId === c.driverId)
          .reduce((a, p) => a + p.seconds, 0);
        expect(c.penalty).toBe(sum);
      }
    }
  });

  it('kara dolicza się do czasu i może zmienić kolejność na mecie, a remis rozstrzyga kolejność przejazdu', () => {
    const config: RaceConfig = {
      trackId: 'monza',
      laps: 1,
      grid: ['a', 'b', 'c'].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const })),
    };
    const race = finish(new Race(config));
    const [first, second] = race.order();
    expect(first!.finishPlace).toBe(1);
    first!.penalty = 5;
    expect(race.order()[0]).toBe(second);
    first!.penalty = 0;
    second!.finishTime = first!.finishTime;
    expect(race.order()[0]).toBe(first);
  });

  it('ta sama sytuacja zawsze daje te same decyzje', () => {
    const again = [busy(), ...earlier()];
    all().forEach((a, i) => {
      const b = again[i]!;
      expect(JSON.stringify(a.officials.state.incidents)).toBe(JSON.stringify(b.officials.state.incidents));
      expect(stateHash(a)).toBe(stateHash(b));
    });
  });

  it('odcinki flagowe pokrywają cały tor, a pod żółtą nikt nie zyskuje pozycji na stałe', () => {
    // ten sam wyścig, który znajdowało szukanie od 52: wcześniejsze przejeżdżają od 0.4.7 bez żółtej flagi
    const race = raceWith('żółta flaga', 10, 63, (r) => r.events.some((e) => e.kind === 'yellow'));
    const seen = new Set<number>();
    for (let s = 0; s < race.track.length; s++) seen.add(race.officials.sectorOf(s));
    expect([...seen].sort((x, y) => x - y)).toEqual(Array.from({ length: race.officials.sectors }, (_, k) => k));
    finish(race);
    expect(race.events.some((e) => e.kind === 'yellow')).toBe(true);
    const owed = race.officials.state.incidents.filter((x) => x.kind === 'advantage');
    for (const x of owed) expect(x.ruling).not.toBeNull();
  });
});

it('przed startem i na pierwszych metrach nie świeci żadna żółta flaga', () => {
  const race = new Race(raceConfig(3));
  while (race.time < 5) {
    for (const car of race.cars) expect(race.officials.yellowAt(car.distance, race.time)).toBe(false);
    race.advance();
  }
});

describe('sędziowie: kilka pozycji do oddania', () => {
  /** Auto prz ma za sobą dwa auta, które minęło pod żółtą flagą. Położenia ustawiamy ręcznie. */
  const setUp = () => {
    const race = new Race(raceConfig(3));
    const { cars, officials } = race;
    const at = Object.fromEntries(cars.map((c, i) => [c.driverId, i])) as Record<'prz' | 'lem' | 'fer' | 'var', number>;
    const facts = cars.map(() => ({ claim: null, movedAt: -100 }));
    for (const c of cars) Object.assign(c, { speed: 60, lap: 1, distance: 100 });
    const put = (id: keyof typeof at, distance: number): void => {
      cars[at[id]]!.distance = distance;
    };
    put('prz', 3000);
    put('fer', 5000);
    const pass = (id: keyof typeof at, time: number): void => {
      put(id, 2990);
      officials.state.yellow.fill(time + 1);
      officials.passed(at.prz, at[id], cars, facts, 0, time);
    };
    const settle = (time: number): void => void officials.update(cars, facts, 1, time, false);
    const debts = () => race.dutyOf('prz').map((d) => [d.rivalId, d.until, d.keep]);
    return { race, officials, cars, at, put, pass, settle, debts };
  };

  it('każdy rywal ma własny czas, a odjazd od jednego nie zamyka sprawy drugiego', () => {
    const { put, pass, settle, debts, officials, race } = setUp();
    pass('lem', 0);
    pass('var', 10);
    expect(debts()).toEqual([
      ['lem', 30, false],
      ['var', 40, false],
    ]);
    // lem został daleko z tyłu z innego powodu
    put('lem', 2500);
    settle(12);
    expect(debts()).toEqual([['var', 40, false]]);
    put('var', 3010);
    settle(14);
    expect(debts()).toEqual([]);
    expect(officials.state.incidents.map((x) => x.ruling?.outcome)).toEqual(['none', 'none']);
    expect(race.car('prz').penalty).toBe(0);
  });
  it('kierowca ustępuje najpierw bliższemu, a potem drugiemu', () => {
    const { put, pass, settle, officials, cars, at } = setUp();
    pass('lem', 0);
    pass('var', 1);
    put('lem', 2960);
    expect(officials.giveTo(at.prz, cars)).toBe('var');
    put('var', 3010);
    settle(4);
    expect(officials.giveTo(at.prz, cars)).toBe('lem');
  });
  it('odmowa dotyczy tylko pozycji, które wtedy czekały', () => {
    const { put, pass, settle, debts, officials, cars, at, race } = setUp();
    pass('lem', 0);
    officials.keep(at.prz, true);
    pass('var', 5);
    expect(debts()).toEqual([
      ['lem', 30, true],
      ['var', 35, false],
    ]);
    expect(officials.giveTo(at.prz, cars)).toBe('var');
    put('var', 3010);
    settle(6);
    expect(race.car('prz').penalty).toBe(0);
    settle(30);
    expect(race.car('prz').penalty).toBe(10);
    expect(debts()).toEqual([]);
  });
  it('jeden wyjazd to najwyżej jedna kara, dwa osobne przewinienia to dwie', () => {
    for (const [second, seconds] of [
      [null, 10],
      [5, 20],
    ] as const) {
      const { pass, settle, officials, at, race } = setUp();
      pass('lem', 0);
      if (second === null) race.officials.state.duties[at.prz]!.push({ ...race.dutyOf('prz')[0]!, rivalId: 'var' });
      else pass('var', second);
      officials.keep(at.prz, true);
      settle(40);
      expect(race.car('prz').penalty).toBe(seconds);
    }
  });
});
