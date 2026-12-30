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
const BASE = (id: string | undefined): string => (id ?? '').replace(/-\d$/, '');

describe('radio', () => {
  afterEach(() => vi.restoreAllMocks());

  it('każda kwestia ma nagranie, tekst i prawdziwą długość', () => {
    for (const [id, { text, seconds, who }] of Object.entries(LINES)) {
      expect(recorded(id as LineId), id).toMatch(/^data:audio/);
      expect(text.length).toBeGreaterThan(3);
      expect(seconds).toBeGreaterThan(0.3);
      expect(seconds).toBeLessThan(4);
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
    expect(run(6)).toEqual(['atak-wew']);
    tell(event('yield', 'lem', 'prz'));
    expect(run(6)).toEqual(['obronione']);
  });

  it('tryby: tylko ważne, pełne rozmowy z kierowcą i same napisy bez dźwięku', () => {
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
    expect(BASE(run(3, { time: -5.8, toStart: 5.8 })[0])).toBe('start');
    radio.reset();
    // za późno na całe zdanie
    expect(run(1, { time: -1, toStart: 1 })).toEqual([]);
  });

  it('prywatne kwestie z imieniem zastępują zwykłe tylko u osoby o tym imieniu', () => {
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
    const { run, tell } = setup();
    expect(run(8, { box: { compound: 'H', lap: 3 } })).toEqual(['box-nastepne', 'k-przyjalem']);
    expect(run(8, { lap: 3 })).toEqual(['box-h', 'k-zjezdzam']);
    tell(event('pit-order', 'lem', null, { reason: 'S', lead: 3 }));
    expect(run(5)).toEqual([]);
  });

  it('zjazd za kilka okrążeń kierowca tylko przyjmuje, a zapowiedź pada okrążenie wcześniej', () => {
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
    const { run, tell } = setup();
    run(1, { yellow: true });
    tell(event('vsc', 'lem', null), { neutral: true });
    expect(
      run(4)
        .filter((id) => id !== 'cisza')
        .at(-1),
    ).toBe('vsc');
    expect(run(20, { yellow: false, ahead: 0.5, behind: 0.5 })).toEqual([]);
    tell(event('vsc-ending', 'lem', null));
    expect(run(3)).toEqual(['vsc-koniec']);
    tell(event('vsc-end', 'lem', null), { neutral: false, ahead: 6, behind: 6 });
    expect(run(0.2)).toEqual(['zielona']);
  });

  it('przed restartem lider słyszy co innego niż reszta, a tani postój jest podpowiedziany raz', () => {
    const behind = setup();
    behind.tell(event('sc-in', 'var', null), { neutral: true, restarts: false });
    expect(behind.run(0.2)).toEqual(['sc-zjezdza']);
    const leads = setup();
    leads.tell(event('sc-in', 'var', null), { neutral: true, restarts: true });
    expect(leads.run(0.2)).toEqual(['sc-lider']);
    const cheap = setup();
    expect(cheap.run(20, { neutral: true, cheapStop: true })).toEqual(['tani-postoj']);
  });
});

describe('radio: kierowca mówi, co naprawdę robi', () => {
  type Mind = NonNullable<RadioFacts['intent']>;
  const mind = (x: Partial<Mind> = {}): Mind => ({
    ...{ mode: 'free', rivalId: null, guarding: false, waits: null, weak: null, feints: false },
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
