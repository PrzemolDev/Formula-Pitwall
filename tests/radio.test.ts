import { afterEach, describe, expect, it, vi } from 'vitest';
import { Radio, type LineId, type RadioFacts, type RadioMode } from '../src/audio/radio.ts';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };
import { FULL_VOICES, fullVoices, type HeardCar } from '../src/audio/sound.ts';
import { recorded } from '../src/audio/voices.ts';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { LOCAL } from '../src/local.ts';
import { Race } from '../src/sim/race.ts';
import { raceConfig } from '../src/sim/setup.ts';
import type { EventKind, RaceEvent } from '../src/sim/types.ts';
import { randomRace } from '../tools/losowy-wyscig.ts';

const FACTS: RadioFacts = {
  ...{ time: 100, toStart: 0, track: 'monza', me: 'prz', names: { prz: 'Marta', lem: 'Olek', var: 'Varga' } },
  ...{ order: ['var', 'prz', 'lem'], grid: 2, lap: 2, laps: 5, ahead: 3, behind: 3, yellow: false, trouble: false },
  ...{ mustGiveBack: false, pending: false, penalty: 0, finished: false, over: false },
};
const event = (kind: EventKind, driverId: string, rivalId: string | null, x: Partial<RaceEvent> = {}): RaceEvent => ({
  ...{ step: 0, time: 100, kind, driverId, rivalId, corner: 'Ascari', lap: 2, inside: true, lead: 0 },
  ...{ reason: '', rule: null },
  ...x,
});

/** Radio z zapisem tego, co padło, i ręcznie przesuwanym czasem. */
function setup(mode: RadioMode = 'standard', racing = true) {
  const said: string[] = [];
  const radio = new Radio({ say: (id) => said.push(id), hush: () => said.push('cisza') });
  radio.mode = mode;
  let now = FACTS;
  const run = (seconds: number, change: Partial<RadioFacts> = {}): string[] => {
    now = { ...now, ...change };
    const from = said.length;
    for (let i = 0; i < seconds * 20; i++) {
      now = { ...now, time: now.time + 0.05 };
      radio.update(now, 0.05);
    }
    return said.slice(from);
  };
  if (racing) run(0.1);
  const tell = (e: RaceEvent, change: Partial<RadioFacts> = {}): void => {
    now = { ...now, ...change };
    radio.event({ ...e, time: now.time }, now);
  };
  return { radio, said, run, tell };
}
const LONG: Readonly<Record<string, number>> = {
  ...{ 'pogoda-za-2-4': 6, 'doganiasz-s1': 4.6, 'doganiasz-s2': 4.6, 'doganiasz-s3': 4.6 },
};
const BASE = (id: string | undefined): string => (id ?? '').replace(/-\d$/, '');

describe('radio', () => {
  afterEach(() => vi.restoreAllMocks());

  it('każda kwestia ma nagranie, tekst i prawdziwą długość', () => {
    for (const [id, { text, seconds, who }] of Object.entries(LINES)) {
      expect(recorded(id as LineId), id).toMatch(/^data:audio/);
      expect(text.length).toBeGreaterThan(3);
      expect(seconds).toBeGreaterThan(0.3);
      // te zdania padają tylko wtedy, gdy jest na nie czas: prognoza i porównanie sektorów w spokojnej jeździe
      expect(seconds, id).toBeLessThan(LONG[id] ?? 4);
      expect(who).toBe(id.startsWith('k-') ? 'driver' : 'engineer');
    }
  });

  it('mówi jedna osoba naraz, a zagrożenie przerywa mniej ważne zdanie', () => {
    const { radio, run, tell } = setup();
    tell(event('pass', 'prz', 'var'), { order: ['prz', 'var', 'lem'] });
    expect(run(0.2)).toEqual(['prowadzisz']);
    tell(event('spin', 'prz', null), { trouble: true });
    expect(run(0.2)).toEqual(['cisza', 'obrot']);
    expect(radio.caption?.who).toBe('engineer');
    tell(event('noted', 'prz', 'var'), { pending: true });
    // sędziowie czekają na koniec poprzedniego zdania
    expect(run(0.5)).toEqual([]);
    expect(run(2.5)).toEqual(['sprawdzaja']);
  });

  it('w alei serwisowej milczy o walce, a mówi dalej o tym, co ważne', () => {
    const { run, tell } = setup();
    tell(event('pass', 'prz', 'var'), { order: ['prz', 'var', 'lem'], inPit: true });
    expect(run(3, { behind: 0.4 })).toEqual([]);
    tell(event('noted', 'prz', 'var'), { pending: true });
    expect(run(1)).toEqual(['sprawdzaja']);
  });

  it('nie mówi o tym, co przestało być prawdą albo się zestarzało', () => {
    const { run, tell } = setup();
    tell(event('noted', 'prz', 'var'), { pending: true });
    run(0.1);
    tell(event('pass', 'prz', 'var'), { order: ['prz', 'var', 'lem'] });
    // zanim radio się zwolni, rywal odzyskał pozycję
    expect(run(8, { order: ['var', 'prz', 'lem'] })).toEqual([]);
  });

  it('po ponownym połączeniu nie odtwarza zaległych rozmów', () => {
    const { radio, run } = setup();
    radio.event(event('pass', 'prz', 'var', { time: 100 }), { ...FACTS, time: 140 });
    expect(run(3, { time: 140, yellow: true, lap: 5 })).toEqual([]);
    radio.reset();
    expect(radio.caption).toBeNull();
    expect(run(3)).toEqual([]);
  });

  it('„znów broni” pada dopiero przy następnej obronie tego samego rywala', () => {
    const { run, tell } = setup();
    tell(event('defend', 'var', 'prz'));
    expect(BASE(run(6)[0])).toBe('broni');
    tell(event('hold', 'var', 'prz'));
    expect(run(20)).toEqual([]);
    tell(event('defend', 'var', 'prz'));
    expect(BASE(run(6)[0])).toBe('znow-broni');
    // ta sama rada nie wraca od razu
    run(10);
    tell(event('defend', 'var', 'prz'));
    expect(run(6)).toEqual([]);
  });

  it('chwali obronę tylko wtedy, gdy rywal naprawdę atakował', () => {
    const { run, tell } = setup();
    tell(event('attack', 'prz', 'lem'), { order: ['prz', 'lem', 'var'] });
    tell(event('yield', 'lem', 'prz'));
    expect(run(6)).toEqual([]);
    tell(event('attack', 'lem', 'prz'));
    expect(run(6).map(BASE)).toEqual(['atak-wew']);
    tell(event('yield', 'lem', 'prz'));
    expect(run(6).map(BASE)).toEqual(['obronione']);
  });

  it('tryby: tylko ważne, pełne rozmowy z kierowcą i same napisy bez dźwięku', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const drive = (mode: RadioMode) => {
      const t = setup(mode);
      t.tell(event('attack', 'lem', 'prz'));
      const attack = t.run(6);
      t.tell(event('ruling', 'prz', 'lem', { lead: 5, reason: 'penalty|najechanie na tył', rule: 'KARA-10' }));
      const text = t.run(0.2).length ? '' : t.radio.caption?.text;
      t.run(6);
      return { attack, all: t.said, text };
    };
    expect(drive('important')).toMatchObject({ attack: [], all: ['kara-kontakt-5'] });
    expect(drive('standard').all).toEqual(['atak-wew', 'kara-kontakt-5', 'k-zrozumialem']);
    expect(drive('captions')).toMatchObject({ all: [], text: LINES['kara-kontakt-5'].text });
    const t = setup('full');
    t.tell(event('pass', 'prz', 'var'), { order: ['prz', 'var', 'lem'] });
    expect(t.run(6)).toHaveLength(2);
    const s = setup('standard');
    s.tell(event('pass', 'prz', 'var'), { order: ['prz', 'var', 'lem'] });
    expect(s.run(6)).toHaveLength(1);
  });

  it('zwycięstwo ogłasza dopiero, gdy sędziowie nie mogą go już odebrać', () => {
    // pierwszy wariant każdego zdania: o samych wariantach mówi osobny test
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const first = { order: ['prz', 'var', 'lem'], finished: true };
    const clean = setup();
    expect(clean.run(6, first)[0]).toBe('wygrana-monza');
    const waiting = setup();
    expect(waiting.run(6, { ...first, pending: true })).toEqual(['meta-czekamy']);
    expect(waiting.run(6, { over: true, pending: false })[0]).toBe('po-decyzji-wygrana');
    const lost = setup();
    expect(lost.run(6, { ...first, penalty: 5 })).toEqual(['meta-kary']);
    expect(lost.run(6, { over: true, order: ['var', 'prz', 'lem'] })[0]).toBe('po-decyzji-strata');
    const close = setup();
    expect(close.run(6, { finished: true, ahead: 0.4 })).toEqual(['zabraklo', 'k-szkoda']);
  });

  it('próbę radia słychać raz, a po niej zdanie przed startem zdąży się skończyć', () => {
    const { radio, run } = setup('standard', false);
    expect(run(4, { time: -5.8, toStart: 5.8, lap: 0 })[0]).toBe('proba');
    radio.reset();
    expect(run(3, { time: -5.8, toStart: 5.8 })[0]).toMatch(/^start-(\d|monza)$/);
    radio.reset();
    // za późno na całe zdanie
    expect(run(1, { time: -1, toStart: 1 })).toEqual([]);
  });

  it('prywatne kwestie z imieniem zastępują zwykłe tylko u osoby o tym imieniu', () => {
    // pierwszy wariant każdego zdania: o samych wariantach mówi osobny test
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const line = { who: 'engineer', text: 'Marta, zjazd na tym okrążeniu.', seconds: 1.5 } as const;
    Object.assign(LOCAL.lines, { 'box-marta': line, 'proba-marta': line, 'tuz-za-olek': line });
    try {
      const start = setup('standard', false);
      expect(start.run(4, { time: -5.8, toStart: 5.8, lap: 0 })[0]).toBe('proba-marta');
      const own = setup();
      expect(own.run(8, { box: { compound: 'H', lap: 3 } })).toEqual(['box-nastepne', 'k-przyjalem']);
      expect(own.run(8, { lap: 3 })).toEqual(['box-marta', 'k-zjezdzam']);
      expect(own.radio.caption).toBeDefined();
      const other = setup();
      const names = { prz: 'Olek', lem: 'Marta', var: 'Varga' };
      other.run(8, { names, box: { compound: 'H', lap: 3 } });
      expect(other.run(8, { lap: 3 })).toEqual(['box-h', 'k-zjezdzam']);
    } finally {
      for (const id of Object.keys(LOCAL.lines)) delete LOCAL.lines[id];
    }
  });

  it('przy 30 i 60 klatkach mówi to samo, a wyścig z radiem kończy się tak samo jak bez niego', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const drive = (every: number): { said: string[]; hash: string } => {
      const race = randomRace(4, 5);
      const people = { ...peopleFrom(), d02: { ...peopleFrom()['prz']! } };
      const said: string[] = [];
      const radio = new Radio({ say: (id) => said.push(id), hush: () => said.push('cisza') });
      radio.mode = 'full';
      for (let read = 0; race.phase !== 'finished';) {
        for (let i = 0; i < Math.max(1, every); i++) race.advance();
        if (!every) continue;
        const f = radioFacts(race, 'd02', people);
        for (; read < race.events.length; read++) radio.event(race.events[read]!, f);
        radio.update(f, every / 60);
      }
      return { said, hash: race.cars.map((c) => `${c.driverId} ${c.finishTime} ${c.distance}`).join() };
    };
    const [none, sixty, thirty] = [drive(0), drive(1), drive(2)];
    expect(sixty.said.length).toBeGreaterThan(8);
    expect(thirty.said).toEqual(sixty.said);
    expect(sixty.hash).toBe(none.hash);
  });

  it('fakty dla radia zgadzają się z wyścigiem od pierwszego kroku', () => {
    const race = new Race(raceConfig(1));
    race.advance();
    const f = radioFacts(race, 'prz', peopleFrom());
    expect(f.toStart).toBeGreaterThan(5);
    expect(f.order[f.grid - 1]).toBe('prz');
    expect(f.finished || f.over || f.pending || f.mustGiveBack).toBe(false);
  });
});

describe('głosy silników przy dużej stawce', () => {
  const car = (id: string, away: number): HeardCar => ({ id, away, right: 0, speed: 60, acceleration: 0 });
  it('pełny silnik mają śledzone auto i najbliższe, a przy podobnej odległości głos nie przeskakuje', () => {
    const cars = Array.from({ length: 22 }, (_, i) => car(`a${i}`, i * 10));
    const first = fullVoices(cars, 'a21', () => false);
    expect(first.size).toBe(FULL_VOICES);
    expect(first.has('a21') && first.has('a0')).toBe(true);
    expect(first.has('a5')).toBe(false);
    // a5 zbliża się na chwilę bardziej niż a4, ale za mało, żeby odebrać mu głos
    const moved = cars.map((c) => (c.id === 'a5' ? car('a5', 38) : c));
    expect(fullVoices(moved, 'a21', (id) => first.has(id))).toEqual(first);
    expect(fullVoices(cars.slice(0, 4), 'a0', () => false).size).toBe(4);
  });
});

describe('radio w alei serwisowej', () => {
  const PIT = {
    ...{ coming: false, queued: false, hold: false, retry: false, penaltyLeft: 0 },
    penalised: false,
    clean: true,
  };
  const box = { compound: 'M', lap: 2 } as const;

  it('kierowca potwierdza dopiero zjazd przyjęty przez grę, a odwołany nie pada', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, tell } = setup();
    tell(event('pit-refused', 'prz', null, { reason: 'za późno na to okrążenie, najbliższy zjazd za okrążenie' }));
    expect(run(6)).toEqual(['box-odmowa']);
    expect(run(7, { box })).toEqual(['box-m', 'k-zjezdzam']);
    tell(event('pit-cancel', 'prz', null), { box: null });
    expect(run(8)).toEqual(['zostan', 'k-zostaje']);
    // zmiana zdania, zanim radio zdążyło się odezwać
    tell(event('pit-cancel', 'prz', null), { box: null });
    expect(run(8)).toEqual([]);
  });

  it('zjazd zaplanowany na później jest zapowiedziany i przypomniany, a cudze wezwanie milczy', () => {
    // pierwszy wariant każdego zdania: o samych wariantach mówi osobny test
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, tell } = setup();
    expect(run(8, { box: { compound: 'H', lap: 3 } })).toEqual(['box-nastepne', 'k-przyjalem']);
    expect(run(8, { lap: 3 })).toEqual(['box-h', 'k-zjezdzam']);
    tell(event('pit-order', 'lem', null, { reason: 'S', lead: 3 }));
    expect(run(5)).toEqual([]);
  });

  it('zjazd za kilka okrążeń kierowca tylko przyjmuje, a zapowiedź pada okrążenie wcześniej', () => {
    // pierwszy wariant każdego zdania: o samych wariantach mówi osobny test
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run } = setup();
    expect(run(8, { box: { compound: 'H', lap: 6 } })).toEqual(['k-przyjalem']);
    expect(run(8, { box: { compound: 'M', lap: 7 } })).toEqual(['k-przyjalem']);
    expect(run(8, { lap: 3 })).toEqual([]);
    expect(run(8, { lap: 6 })).toEqual(['box-nastepne', 'k-przyjalem']);
    expect(run(8, { lap: 7 })).toEqual(['box-m', 'k-zjezdzam']);
  });

  it('czekaj pada tylko, gdy auto naprawdę czeka, a jedź przerywa je razem ze światłem', () => {
    const { run, tell } = setup();
    const stand = { inPit: true, pit: PIT };
    run(1, stand);
    // luka otworzyła się od razu: spóźnionego polecenia nie ma, więc i nie ma czego odwoływać
    tell(event('pit-hold', 'prz', 'lem'));
    expect(run(1)).toEqual([]);
    tell(event('pit-release', 'prz', null));
    expect(run(2)).toEqual([]);
    tell(event('pit-hold', 'prz', 'lem'), { pit: { ...PIT, hold: true } });
    expect(run(0.5)).toEqual(['czekaj']);
    tell(event('pit-release', 'prz', null), { pit: PIT });
    expect(run(0.1)).toEqual(['cisza', 'jedz']);
  });

  it('kłopot z kołem i czekanie na rywala to dwa różne zdania', () => {
    const { run } = setup();
    run(1, { inPit: true, pit: PIT });
    expect(run(3, { pit: { ...PIT, retry: true } })).toEqual(['kolo']);
  });

  it('kara przed zaplanowanym zjazdem nie jest zapowiadana na metę', () => {
    const ruling = event('ruling', 'prz', 'var', { reason: 'penalty|', rule: 'KARA-1', lead: 5 });
    const plain = setup();
    plain.tell(ruling);
    expect(plain.run(1)).toEqual(['kara-kontakt-5']);
    const planned = setup();
    planned.run(8, { box });
    planned.tell(ruling);
    expect(planned.run(1)).toEqual(['kara-w-boksie-5']);
  });

  it('po wyjeździe mówi, kto naprawdę jest obok', () => {
    const after = (change: Partial<RadioFacts>): string[] => {
      const { run, tell } = setup();
      run(1, { inPit: true, pit: PIT, ahead: null, behind: null });
      tell(event('pit-exit', 'prz', null), { inPit: false, pit: null, ...change });
      return run(1);
    };
    expect(after({ ahead: 9, behind: 1.2 })).toEqual(['wyjazd-przed']);
    expect(after({ ahead: 1.2, behind: 9, aheadPitted: true })).toEqual(['wyjazd-za']);
    expect(after({ ahead: 1.2, behind: 9 })).toEqual(['wyjazd-za-nim']);
    expect(after({ ahead: 9, behind: 9 })).toEqual(['wyjazd']);
  });

  it('po powrocie do gry nie powtarza wezwania', () => {
    const { run } = setup('standard', false);
    expect(run(6, { box })).toEqual([]);
  });
});

describe('radio o oponach, wypadku i neutralizacji', () => {
  it('przy 20% radzi, przy 10% ostrzega, przy 5% mówi, że auto traci przyczepność', () => {
    const say = (lead: number, reason: string, change: Partial<RadioFacts> = {}): string[] => {
      const { run, tell } = setup();
      tell(event('tyres-low', 'prz', null, { lead, reason }), change);
      return run(0.2);
    };
    expect(say(20, 'stop')).toEqual(['opony-20']);
    expect(say(20, 'enough')).toEqual(['opony-20-meta']);
    expect(say(20, 'last')).toEqual(['opony-10-koniec']);
    expect(say(20, 'boxed')).toEqual([]);
    expect(say(10, 'stop')).toEqual(['opony-10']);
    expect(say(10, 'last')).toEqual(['opony-10-koniec']);
    expect(say(10, 'boxed')).toEqual([]);
    expect(say(5, 'stop')).toEqual(['opony-5']);
    expect(say(5, 'boxed')).toEqual(['opony-5']);
    const { run, tell } = setup();
    tell(event('tyres-low', 'lem', null, { lead: 10, reason: 'stop' }));
    expect(run(1)).toEqual([]);
  });

  it('po pęknięciu mówi, co dalej, a po rozbiciu pyta kierowcę, który odpowiada', () => {
    const { run, tell } = setup();
    tell(event('burst', 'prz', null, { lead: 1 }), { trouble: true });
    expect(run(0.2)).toEqual(['pekla']);
    tell(event('retired', 'prz', null), { out: true });
    expect(run(8).filter((id) => id !== 'cisza')).toEqual(['rozbity', 'k-caly']);
    const last = setup();
    last.tell(event('burst', 'prz', null, { lead: 0 }), { lap: 5 });
    expect(last.run(0.2)).toEqual(['pekla-meta']);
  });

  it('o neutralizacji mówi każdemu, także gdy wypadek miał ktoś inny, i nie podaje wtedy odstępów', () => {
    // pierwszy wariant każdego zdania: o samych wariantach mówi osobny test
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, tell } = setup();
    run(1, { yellow: true });
    tell(event('vsc', 'lem', null), { neutral: true });
    expect(
      run(4)
        .filter((id) => id !== 'cisza')
        .at(-1),
    ).toMatch(/^vsc(-2)?$/);
    // jedyne, co wolno dodać, to że odstępy stoją
    const quiet = run(20, { yellow: false, ahead: 0.5, behind: 0.5 });
    expect(quiet.filter((id) => id !== 'k-vsc-zwalniam')).toEqual(['vsc-odstepy']);
    tell(event('vsc-ending', 'lem', null));
    expect(BASE(run(4)[0])).toBe('vsc-koniec');
    tell(event('vsc-end', 'lem', null), { neutral: false, ahead: 6, behind: 6 });
    expect(['zielona', 'vsc-zielona']).toContain(run(0.2)[0]);
  });

  it('przed restartem lider słyszy co innego niż reszta, a tani postój jest podpowiedziany raz', () => {
    const behind = setup();
    behind.tell(event('sc-in', 'var', null), { neutral: true, restarts: false });
    expect(behind.run(0.2).map(BASE)).toEqual(['sc-zjezdza']);
    const leads = setup();
    leads.tell(event('sc-in', 'var', null), { neutral: true, restarts: true });
    expect(leads.run(0.2).map(BASE)).toEqual(['sc-lider']);
    const cheap = setup();
    expect(cheap.run(20, { neutral: true, cheapStop: true })).toEqual(['tani-postoj']);
  });
});

describe('radio: kierowca mówi, co naprawdę robi', () => {
  type Mind = NonNullable<RadioFacts['intent']>;
  const mind = (x: Partial<Mind> = {}): Mind => ({
    ...{ mode: 'free', rivalId: null, guarding: false, waits: null, weak: null, feints: false },
    ...{ exits: false, column: 'rest' },
    ...x,
  });
  const attack = mind({ mode: 'attack', rivalId: 'var' });

  it('zapowiada atak, a po czystym wyprzedzeniu sam go kończy', () => {
    const { radio, run, tell } = setup();
    tell(event('attack', 'prz', 'var', { inside: true, reason: 'po wewnętrznej' }), { intent: attack });
    expect(run(0.3)).toEqual(['k-wewnetrzna']);
    expect(radio.caption).toEqual({ who: 'driver', text: 'Jest miejsce po wewnętrznej.' });
    run(4);
    tell(event('pass', 'prz', 'var'), { order: ['lem', 'prz', 'var'], intent: mind() });
    expect(run(3)).toEqual(['k-przed-nim']);
  });

  it('po zamknięciu luki i żółtej fladze nie ma ani spóźnionej zapowiedzi, ani gratulacji', () => {
    const { run, tell } = setup();
    // radio jest zajęte, więc zapowiedź musi poczekać
    tell(event('noted', 'prz', 'var'), { pending: true });
    run(0.2);
    tell(event('attack', 'prz', 'var', { inside: true, reason: 'po wewnętrznej' }), { intent: attack });
    run(0.2);
    tell(event('yield', 'prz', 'var', { reason: 'za mało, by skręcić obok' }), {
      intent: mind({ mode: 'yield', rivalId: 'var' }),
    });
    const said = run(12, { yellow: true });
    expect(said.map(BASE)).toEqual(['zolta']);
  });

  it('żółta flaga przerywa zapowiedź, która już brzmi', () => {
    const { run, tell } = setup();
    tell(event('attack', 'prz', 'var', { inside: false, reason: 'po zewnętrznej' }), { intent: attack });
    expect(run(0.2)).toEqual(['k-zewnetrzna']);
    expect(run(0.3, { yellow: true }).map(BASE)).toEqual(['cisza', 'zolta']);
  });

  it('„znowu broni” mówi dopiero po dwóch obronach tego rywala i nie powtarza po inżynierze', () => {
    const outside = event('attack', 'prz', 'var', { inside: false, reason: 'po zewnętrznej' });
    const said = (defences: number, wait: number): string[] => {
      const { run, tell } = setup();
      for (let k = 0; k < defences; k++) {
        tell(event('defend', 'var', 'prz'), { intent: mind() });
        run(k + 1 < defences ? 30 : wait);
      }
      tell(outside, { intent: attack });
      return run(1);
    };
    expect(said(1, 10)).toEqual(['k-zewnetrzna']);
    // inżynier dopiero co powiedział, że rywal znów się broni
    expect(said(2, 10)).toEqual(['k-zewnetrzna']);
    expect(said(2, 60)).toEqual(['k-zewnetrzna-znowu']);
  });

  it('o krótkiej słabości rywala mówi tylko wtedy, gdy z niej korzysta, i nie wraca do niej co zakręt', () => {
    const { run, tell } = setup();
    const lock = event('chance', 'prz', 'var', { reason: 'blokada' });
    tell(lock, { intent: mind({ weak: 'var' }) });
    expect(run(3)).toEqual([]);
    tell(lock, { intent: attack });
    expect(run(3)).toEqual(['k-zblokowal']);
    run(6);
    tell(lock);
    expect(run(3)).toEqual([]);
    const slow = setup();
    slow.tell(event('chance', 'prz', 'var', { reason: 'wolno' }), { intent: mind({ weak: 'var' }) });
    expect(slow.run(3)).toEqual(['k-wyjscie']);
  });

  it('czeka za walczącymi, odkłada atak, pokazuje zwód i wychodzi z wody: każde zdanie zgadza się z zamiarem', () => {
    const say = (e: RaceEvent, change: Partial<RadioFacts>): string[] => {
      const { run, tell } = setup();
      tell(e, change);
      return run(3);
    };
    const gap = event('probe', 'prz', 'var', { reason: 'za luką' });
    expect(say(gap, { intent: mind() })).toEqual(['k-walcza']);
    expect(say(gap, { intent: attack })).toEqual([]);
    const later = event('plan', 'prz', 'var', { reason: 'atak w następnym zakręcie' });
    expect(say(later, { intent: mind({ waits: 'var' }) })).toEqual(['k-nastepny']);
    expect(say(later, { intent: mind() })).toEqual([]);
    const show = event('feint', 'prz', 'var', { inside: true });
    expect(say(show, { intent: mind({ feints: true }) })).toEqual(['k-zwod']);
    expect(say(show, { intent: mind() })).toEqual([]);
    expect(say(event('spray', 'prz', 'var'), { rain: true, intent: mind() })).toEqual(['k-woda']);
  });

  it('rywal nie słyszy prywatnych zamiarów, a przy samych napisach zdanie zostaje na ekranie', () => {
    const { run, tell } = setup();
    for (const kind of ['chance', 'feint', 'plan', 'probe', 'spray'] as const) {
      tell(event(kind, 'var', 'prz', { reason: 'blokada' }), { intent: attack });
      expect(run(2)).toEqual([]);
    }
    const mute = setup('captions');
    mute.tell(event('attack', 'prz', 'var', { inside: true, reason: 'po wewnętrznej' }), { intent: attack });
    expect(mute.run(0.3)).toEqual([]);
    expect(mute.radio.caption?.text).toBe('Jest miejsce po wewnętrznej.');
    const quiet = setup('important');
    quiet.tell(event('attack', 'prz', 'var', { inside: true, reason: 'po wewnętrznej' }), { intent: attack });
    expect(quiet.run(0.3)).toEqual([]);
    expect(quiet.radio.caption).toBeNull();
  });
});

describe('radio w neutralizacji, na chłodnych oponach i w ulewie', () => {
  type Mind = NonNullable<RadioFacts['intent']>;
  type Escort = NonNullable<RadioFacts['escort']>;
  const mind = (x: Partial<Mind> = {}): Mind => ({
    ...{ mode: 'free', rivalId: null, guarding: false, waits: null, weak: null, feints: false },
    ...{ exits: false, column: 'rest' },
    ...x,
  });
  const escort = (x: Partial<Escort> = {}): Escort => ({
    ...{ place: 'far', formed: false, away: false, gone: false, free: false },
    ...x,
  });
  type Stage = ReturnType<typeof setup>;
  /** Safety Car wyjechał, a auto dogania kolejkę. */
  const chase = (s: Stage): void => {
    s.tell(event('sc', 'lem', null), { neutral: true, escort: escort(), heat: 4, intent: mind() });
    s.run(9);
  };
  const joined = (s: Stage, more: Partial<RadioFacts> = {}): void => {
    chase(s);
    s.run(6, { escort: escort({ place: 'near' }) });
    s.run(8, { escort: escort({ place: 'in' }), ...more });
  };
  const called = (s: Stage, more: Partial<RadioFacts> = {}): void => {
    joined(s, more);
    s.tell(event('sc-in', 'var', null));
    s.run(8);
  };

  const SCENES: readonly ((s: Stage) => void)[] = [
    (s) => joined(s),
    (s) => joined(s, { restarts: true }),
    (s) => {
      chase(s);
      s.run(8, { escort: escort({ place: 'in', formed: true }) });
      s.tell(event('sc-stays', 'lem', null));
      s.run(6);
    },
    // opony stygną, kierowca robi miejsce i je grzeje, a potem wracają do okna
    (s) => {
      joined(s);
      s.run(16, { heat: -3 });
      s.run(6, { intent: mind({ column: 'gap' }) });
      s.run(10, { intent: mind({ column: 'sway' }) });
      s.tell(event('sc-in', 'var', null), { intent: mind({ column: 'back' }) });
      s.run(12, { intent: mind(), heat: 5 });
    },
    (s) => {
      joined(s, { heat: -4 });
      s.run(40);
    },
    // zjazd, jazda za liderem do linii i wznowienie
    (s) => {
      called(s, { heat: -2 });
      s.run(14, { escort: escort({ away: true }) });
      s.run(4, { escort: escort({ away: true, gone: true }) });
      s.run(6, { escort: escort({ away: true, gone: true, free: true }), neutral: false, behind: 0.4, ahead: 2 });
      s.run(8);
    },
    (s) => {
      called(s, { restarts: true });
      s.run(8, { escort: escort({ away: true }) });
      s.run(4, { escort: escort({ away: true, gone: true }) });
      s.tell(event('sc-end', 'prz', null), { neutral: false, escort: escort({ away: true, gone: true, free: true }) });
      s.run(12, { ahead: 0.4, behind: 2, restarts: false });
    },
    (s) => {
      s.tell(event('vsc', 'lem', null), { neutral: true });
      s.run(20);
      s.tell(event('vsc-ending', 'lem', null));
      s.run(6);
      s.tell(event('vsc-end', 'lem', null), { neutral: false });
      s.run(6);
    },
    // tani zjazd: rada, zmiana planu, a w drugim razie kierowca zostaje
    (s) => {
      joined(s);
      s.run(8, { cheapStop: true, box: { compound: 'H', lap: 4 }, wear: 0.6 });
      s.run(10, { box: { compound: 'H', lap: 2 } });
    },
    (s) => {
      joined(s);
      s.run(10, { cheapStop: true, wear: 0.6 });
      s.run(6, { cheapStop: false, lap: 3 });
      s.tell(event('pit-entry', 'lem', null));
      s.run(6);
    },
    ...[1, 0].map((stopsLeft) => (s: Stage) => {
      s.tell(event('pit-exit', 'prz', null), { stopsLeft });
      s.run(16);
    }),
    // walka: zamknięte drzwi z planem i bez, brak miejsca i udana obrona
    ...[mind({ exits: true }), mind()].map((intent) => (s: Stage) => {
      for (let k = 0; k < 4; k++) {
        s.tell(event('yield', 'prz', 'var', { reason: 'rywal obronił wewnętrzną', rule: null }), { intent });
        s.run(45);
      }
    }),
    (s) => {
      s.tell(event('yield', 'prz', 'var', { reason: 'za mało, by skręcić obok', rule: null }));
      s.run(6);
      s.tell(event('attack', 'lem', 'prz'));
      s.run(8);
      s.tell(event('yield', 'lem', 'prz'));
      s.run(6);
    },
    (s) => {
      s.run(6, { rain: true, time: 200 });
      s.run(30, { ahead: 0.8 });
      s.run(90, { ahead: 5 });
      s.run(30, { ahead: 0.8 });
      s.tell(event('spin', 'var', null));
      s.run(80, { ahead: 5 });
      s.tell(event('lockup', 'prz', null));
      s.run(80);
      s.tell(event('wide', 'prz', null));
      s.run(6);
    },
  ];
  /** Kwestie dodane w etapie 15.7: 35 inżyniera i 25 kierowcy. */
  const NEW = Object.keys(LINES).slice(
    Object.keys(LINES).indexOf('sc-dojazd-1'),
    Object.keys(LINES).indexOf('box-i'),
  ) as LineId[];

  it('każda z 60 nowych kwestii ma sytuację, w której naprawdę pada', () => {
    expect(NEW.filter((id) => LINES[id].who === 'engineer')).toHaveLength(35);
    expect(NEW.filter((id) => LINES[id].who === 'driver')).toHaveLength(25);
    expect(new Set(Object.values(LINES).map((l) => l.text)).size).toBe(Object.keys(LINES).length);
    const heard = new Set<string>();
    for (const chance of [0, 0.4, 0.7]) {
      vi.spyOn(Math, 'random').mockReturnValue(chance);
      for (const scene of SCENES) {
        const s = setup('full');
        scene(s);
        for (const id of s.said) heard.add(id);
      }
    }
    expect(NEW.filter((id) => !heard.has(id))).toEqual([]);
  });

  it('każda kwestia o pogodzie ma sytuację, w której naprawdę pada', () => {
    const names = Object.keys(LINES);
    const SKY = names.slice(names.indexOf('box-i'), names.indexOf('sesja-start'));
    const heard = new Set<string>();
    const listen = (s: ReturnType<typeof setup>): void => s.said.forEach((id) => heard.add(id));
    const ahead = [{ from: 2, to: 4, falling: 'rain', chance: 70 }];
    const stops = [{ from: 1, to: 2, falling: 'none', chance: 80 }];
    const ids = [
      ...['to-i', 'sector-1', 'sector-2', 'sector-3', 'to-w', 'flood', 'back-i', 'to-slick'],
      ...['wait', 'home', 'drops', 'over', 'soon', 'ahead', 'heat'],
    ];
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (const id of ids) {
      const s = setup('full');
      const weather = { advice: { id, text: '', compound: null }, ahead: id === 'wait' ? stops : ahead, drsShut: true };
      const facts = { weather, neutral: false } as unknown as Partial<RadioFacts>;
      s.run(30, facts);
      if (id === 'to-i') {
        s.tell(event('drs-wet', 'prz', null));
        s.run(40);
        s.tell(event('drs-dry', 'prz', null), {
          weather: { ...weather, drsShut: false },
        } as unknown as Partial<RadioFacts>);
        s.run(12);
      }
      listen(s);
    }
    const missing = SKY.filter((id) => !heard.has(id));
    // zjazd po przejściówki i zapowiedź na starcie mają własne próby niżej
    expect(missing).toEqual(['box-i', 'pogoda-start-zmienna']);
    const pit = setup('full');
    pit.tell(event('pit-order', 'prz', null), { box: { compound: 'I', lap: 2 } } as unknown as Partial<RadioFacts>);
    expect(pit.run(8)).toContain('box-i');
    const start = setup('full', false);
    start.run(60, {
      ...{ time: 0.1, lap: 1, neutral: false },
      weather: { advice: null, ahead, drsShut: false },
    } as unknown as Partial<RadioFacts>);
    expect(start.said).toContain('pogoda-start-zmienna');
  });

  it('po zjeździe do alei, zmianie flagi i restarcie nie wracają stare sugestie', () => {
    const s = setup('full');
    joined(s, { heat: -4 });
    // rada o zjeździe i chłodnych oponach czeka na wolne radio, a flaga już się zmienia
    s.run(0.1, { cheapStop: true });
    s.tell(event('sc-end', 'var', null), {
      ...{ neutral: false, cheapStop: false, escort: escort({ away: true, free: true }) },
    });
    const after = s.run(20).map(BASE);
    expect(after).not.toContain('sc-postoj');
    expect(after).not.toContain('zimne');
    const pit = setup('full');
    joined(pit, { heat: -4 });
    pit.run(7);
    pit.tell(event('pit-entry', 'prz', null), { inPit: true });
    expect(pit.run(10).filter((id) => /zimne|sc-|k-grzeje/.test(id))).toEqual([]);
  });

  it('o cieple mówi tylko o całym komplecie, a o grzaniu wtedy, gdy kierowca naprawdę grzeje opony', () => {
    for (const id of NEW) expect(LINES[id].text).not.toMatch(/przód|tył/i);
    const warm = setup('full');
    joined(warm, { heat: 12 });
    warm.run(60);
    expect(warm.said.filter((id) => /zimne|grzeje|ciasno/.test(id))).toEqual([]);
  });

  it('kierowca raz odpowiada, a raz milczy, i nikt nie mówi dwa razy z rzędu tym samym zdaniem', () => {
    const answers: boolean[] = [];
    const calls: string[] = [];
    const { tell, run } = setup();
    for (let k = 0; k < 4; k++) {
      tell(event('vsc', 'lem', null), { neutral: true });
      const said = run(8);
      calls.push(said[0]!);
      answers.push(said.some((id) => id === 'k-vsc-zwalniam' || id === 'k-trzymam-tempo'));
      tell(event('vsc-end', 'lem', null), { neutral: false });
      run(20);
    }
    expect(new Set(answers).size).toBe(2);
    for (let k = 1; k < calls.length; k++) expect(calls[k]).not.toBe(calls[k - 1]);
  });
});
