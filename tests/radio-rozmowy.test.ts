/** Rozmowy z drugiego etapu radia: każda sytuacja ma przypadek, w którym zdanie pada, i taki, w którym radio milczy. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RadioDetail, RivalSeen, RunDetail } from '../src/app/radio-detail.ts';
import type { WeatherView } from '../src/app/weather-view.ts';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };
import { gapLine } from '../src/audio/radio-race.ts';
import { Radio, type RadioFacts, type RadioMode, type SessionFacts } from '../src/audio/radio.ts';
import type { Attempt } from '../src/rules/qualifying.ts';
import type { EventKind, RaceEvent } from '../src/sim/types.ts';

const seen = (x: Partial<RivalSeen> = {}): RivalSeen => ({
  ...{ pit: false, out: false, trouble: false, compound: 'M', age: 3, stops: 0, drsOpen: false, lap: 4, best: 90 },
  ...x,
});
const FIELD = { var: seen(), prz: seen(), lem: seen(), ala: seen() };
const DETAIL: RadioDetail = {
  drs: { allowed: true, wet: false, granted: false, open: false, gap: null, zone: null },
  ...{ energy: 0.5, boostReady: true, boosted: Infinity, hot: -10, compound: 'M', set: 1, age: 3, best: 90 },
  ...{ field: FIELD, gaps: [3, 3, 3], wrecks: [], stop: null },
  sector: () => null,
  drift: () => 0,
  window: () => null,
  reaches: () => false,
  exit: () => null,
};
const FACTS: RadioFacts = {
  ...{ time: 200, toStart: 0, track: 'monza', me: 'prz', names: {} },
  ...{ order: ['var', 'prz', 'lem', 'ala'], grid: 2, lap: 4, laps: 40, ahead: 3.4, behind: 3.4, yellow: false },
  ...{ trouble: false, neutral: false, heat: 8, wear: 0.9, hurt: null, box: null, inPit: false },
  ...{ mustGiveBack: false, pending: false, penalty: 0, finished: false, over: false, detail: DETAIL },
};

type Change = Omit<Partial<RadioFacts>, 'detail'> & { readonly detail?: Partial<RadioDetail> };
/** Radio, które ma już za sobą długą ciszę, więc słychać także uwagi. */
function setup(mode: RadioMode = 'standard', start: Change = {}) {
  const said: string[] = [];
  const radio = new Radio({ say: (id) => said.push(id), hush: () => undefined });
  radio.mode = mode;
  const mix = (f: RadioFacts, { detail, ...rest }: Change): RadioFacts => ({
    ...f,
    ...rest,
    detail: { ...f.detail!, ...detail },
  });
  let now = mix(FACTS, start);
  const run = (seconds: number, change: Change = {}): string[] => {
    now = mix(now, change);
    const from = said.length;
    for (let i = 0; i < seconds * 20; i++) {
      now = { ...now, time: now.time + 0.05 };
      radio.update(now, 0.05);
    }
    return said.slice(from);
  };
  const tell = (kind: EventKind, driverId: string, x: Partial<RaceEvent> = {}, change: Change = {}): void => {
    now = mix(now, change);
    const e = { step: 0, time: now.time, kind, driverId, rivalId: null, corner: '', lap: 4, inside: true, lead: 0 };
    radio.event({ ...e, reason: '', rule: null, ...x }, now);
  };
  run(30);
  said.length = 0;
  return { radio, said, run, tell };
}
const others = (x: Partial<Record<keyof typeof FIELD, Partial<RivalSeen>>>): RadioDetail['field'] => ({
  ...FIELD,
  ...Object.fromEntries(Object.entries(x).map(([id, r]) => [id, seen(r)])),
});

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0));
afterEach(() => vi.restoreAllMocks());

describe('odstępy i tempo', () => {
  it('odstęp słowami pada tylko wtedy, gdy mieści się w tolerancji', () => {
    expect(gapLine(1.05, true)).toBe('za-1');
    expect(gapLine(2.1, false)).toBe('do-2');
    expect(gapLine(5.4, true)).toBe('za-5');
    for (const gap of [0.2, 0.75, 2.45, 4.1, 8, null]) expect(gapLine(gap, true), `${gap}`).toBeNull();
  });

  it('na linii mety podaje odstęp raz, a po zmianie sytuacji nie powtarza starego', () => {
    const { run } = setup();
    expect(run(8, { lap: 5, behind: 2 })).toEqual(['za-2']);
    // ten sam odstęp okrążenie później nie jest nowiną
    expect(run(40, { lap: 6 })).toEqual([]);
    const late = setup();
    late.run(0.1, { lap: 5, behind: 2 });
    late.said.length = 0;
    const changed = setup('standard');
    changed.tell('noted', 'prz', { rivalId: 'var' }, { pending: true });
    changed.run(0.3);
    expect(changed.run(20, { lap: 5, behind: 2 }).length).toBe(0);
  });

  /** Cztery okrążenia, z których drugie można zepsuć: przez ile sekund każdy sektor jechał gracz, a przez ile rywale. */
  const drive = (mine: readonly number[], rival: readonly number[], change: Change = {}, spoil: Change = {}) => {
    const t = setup('full');
    const sector: RadioDetail['sector'] = (id, _, k) => (id === 'prz' ? mine[k]! : rival[k]!);
    const at = (lap: number, x: Change): string[] => {
      const field = Object.fromEntries(Object.entries(FIELD).map(([id, c]) => [id, { ...c, lap }]));
      return t.run(40, { ...x, lap, detail: { ...x.detail, field, sector, best: 60 } });
    };
    at(5, change);
    at(6, { ...change, ...spoil });
    return [...at(7, { ...change, yellow: false }), ...at(8, change)];
  };

  it('porównuje sektory dopiero po dwóch czystych okrążeniach obu aut', () => {
    const near = { ahead: 3.9, behind: 9 };
    expect(drive([30, 30, 30], [30, 30.3, 30], near)).toEqual(['doganiasz-s2', 'k-tam-czuje']);
    expect(drive([30, 30, 30.4], [30, 30, 30], near)).toEqual(['tracisz-s3', 'k-popracuje']);
    // różnica rozłożona po równo: nie ma czego nazwać
    expect(drive([30, 30, 30], [30.1, 30.1, 30.1], near)[0]).toBe('doganiasz-2');
    // żółta flaga na jednym z okrążeń psuje porównanie
    expect(drive([30, 30, 30], [30, 30.3, 30], near, { yellow: true }).join()).not.toContain('doganiasz');
  });

  it('o rywalu, który odrabia, i o równym tempie mówi z okrążeń, a nie z chwilowego odstępu', () => {
    expect(drive([30, 30, 30.3], [30, 30, 30], { ahead: 9, behind: 2.5 })).toEqual(['odrabia', 'k-pilnuje']);
    expect(drive([30, 30, 30], [30, 30, 30.05], { ahead: 3.9, behind: 9 })).toEqual(['rowne-tempo']);
    expect(drive([30, 30, 30.3], [30, 30, 30], { ahead: 9, behind: 7 })).not.toContain('odrabia');
  });

  it('kierowca pyta tylko w pełnych rozmowach i dostaje odpowiedź z tej chwili', () => {
    const ask = (mode: RadioMode): string[] => {
      const t = setup(mode);
      // zimne opony mają własne zdania, więc pytanie dotyczy odstępu
      return t.run(12, { lap: 5, ahead: 3.42, behind: 9, heat: -1 });
    };
    expect(ask('full')).toEqual(['k-ile-przede-mna', 'do-3']);
    expect(ask('standard')).toEqual([]);
  });
});

describe('walka, DRS i Boost', () => {
  const drs = (x: Partial<RadioDetail['drs']>): Change => ({ detail: { drs: { ...DETAIL.drs, ...x } } });

  it('DRS dozwolony pada w chwili, gdy system naprawdę zaczyna działać, i tylko raz', () => {
    const { run } = setup('standard', drs({ allowed: false }));
    expect(run(3)).toEqual([]);
    expect(run(3, drs({ allowed: true }))).toEqual(['drs-tak-1']);
    expect(run(20)).toEqual([]);
    // pod żółtą flagą czeka
    const wait = setup('standard', drs({ allowed: false }));
    expect(wait.run(5, { ...drs({ allowed: true }), yellow: true }).join()).not.toContain('drs');
    expect(wait.run(5, { yellow: false })).toContain('drs-tak-1');
  });

  it('o zgodzie mówi po serii odmów, a nie w każdej strefie', () => {
    const { run } = setup();
    run(4, drs({ zone: 'A', gap: 2 }));
    expect(run(4, { ...drs({ zone: 'B', gap: 0.8, granted: true }), ahead: 0.8 })).toContain('drs-masz-1');
    for (let k = 0; k < 4; k++) {
      expect(run(10, drs({ zone: null })).join()).not.toContain('drs-masz');
      run(3, drs({ zone: 'A', gap: 2 }));
      expect(run(4, drs({ zone: 'B', gap: 0.8, granted: true })).join()).not.toContain('drs-masz');
    }
  });

  it('brak zgody o włos i otwarte skrzydło rywala', () => {
    const { run } = setup();
    expect(run(6, { ...drs({ zone: 'A', gap: 1.1 }), ahead: 1.3 })).toContain('drs-brak');
    const far = setup();
    expect(far.run(6, { ...drs({ zone: 'A', gap: 1.9 }), ahead: 1.9 })).toEqual([]);
    const back = setup();
    expect(back.run(2, { behind: 0.8, detail: { field: others({ lem: { drsOpen: true } }) } })[0]).toBe('drs-rywal-1');
    const away = setup();
    expect(away.run(2, { detail: { field: others({ lem: { drsOpen: true } }) } })).toEqual([]);
  });

  it('otwarte skrzydło jest nowiną raz na długi czas', () => {
    const { run } = setup();
    expect(run(2, drs({ open: true, granted: true, zone: 'A', gap: 0.9 }))).toEqual(['drs-otwarte']);
    run(30, drs({}));
    expect(run(2, drs({ open: true, granted: true, zone: 'A', gap: 0.9 }))).toEqual([]);
  });

  it('cień, bateria i walka innych: po kilku sekundach, a nie po jednej chwili', () => {
    const tow = setup();
    expect(tow.run(3, { ahead: 0.5 })).not.toContain('cien-1');
    tow.run(4, { ahead: 3.4 });
    const fight = setup();
    expect(fight.run(12, { detail: { gaps: [3, 3, 0.3] } })).toEqual(['walcza-za']);
    const calm = setup();
    expect(calm.run(12, { detail: { gaps: [3, 3, 1.4] } })).toEqual([]);
    const ahead = setup('standard', { order: ['ala', 'var', 'prz', 'lem'], ahead: 2 });
    expect(ahead.run(12, { detail: { gaps: [0.3, 2, 3] } })).toEqual(['walcza-przed']);
    const empty = setup();
    expect(empty.run(8, { detail: { energy: 0.03 } })).toEqual(['boost-pusto']);
    const full = setup('standard', { detail: { energy: 0.2 } });
    expect(full.run(8, { ahead: 1.2, detail: { energy: 1 } })).toContain('boost-pelny');
    // bez rywala w pobliżu pełna bateria nic nie zmienia
    const alone = setup('standard', { detail: { energy: 0.2 } });
    expect(alone.run(8, { detail: { energy: 1 } })).toEqual([]);
  });

  it('odzyskane miejsce i udany Boost mają własne zdania, a zwykły manewr zwykłe', () => {
    const { run, tell } = setup('full');
    tell('pass', 'lem', { rivalId: 'prz' }, { order: ['var', 'lem', 'prz', 'ala'] });
    expect(run(8)[0]).toBe('za-nim-1');
    tell('pass', 'prz', { rivalId: 'lem' }, { order: ['var', 'prz', 'lem', 'ala'] });
    expect(run(8)).toEqual(['odzyskane', 'k-odzyskane']);
    const boost = setup();
    boost.tell('pass', 'prz', { rivalId: 'var' }, { order: ['ala', 'prz', 'var', 'lem'], detail: { boosted: 3 } });
    expect(boost.run(4)).toEqual(['boost-udany']);
    const plain = setup();
    plain.tell('pass', 'prz', { rivalId: 'var' }, { order: ['ala', 'prz', 'var', 'lem'] });
    expect(plain.run(4)).toEqual(['przed-nim-1']);
  });

  it('ucieczka z zasięgu DRS wymaga, żeby rywal wcześniej w nim był', () => {
    const { run } = setup('standard', { behind: 0.85 });
    run(20);
    expect(run(8, { behind: 1.4 })).toContain('drs-uciekles');
    const never = setup();
    expect(never.run(8, { behind: 1.4 }).join()).not.toContain('uciekles');
  });
});

describe('strategia i opony', () => {
  it('zjazd sąsiada: o autach daleko w stawce milczy', () => {
    const inPit = (id: 'var' | 'lem' | 'ala'): Change => ({ detail: { field: others({ [id]: { pit: true } }) } });
    const front = setup();
    front.tell('pit-entry', 'var', {}, inPit('var'));
    expect(front.run(6)).toEqual(['przed-zjechal']);
    const back = setup('standard', { detail: { window: () => [5, 8] } });
    back.tell('pit-entry', 'lem', {}, inPit('lem'));
    expect(back.run(6)).toEqual(['podcina-1']);
    // gracz nie ma już postoju, więc nikt go nie podcina
    const done = setup();
    done.tell('pit-entry', 'lem', {}, inPit('lem'));
    expect(done.run(6)).toEqual(['podcina-2']);
    const far = setup();
    far.tell('pit-entry', 'ala', {}, inPit('ala'));
    expect(far.run(6)).toEqual([]);
  });

  it('po przyjętym wezwaniu mówi, gdzie wypadnie wyjazd, a bez wezwania nie', () => {
    const { run } = setup();
    const exit = () => 'behind' as const;
    expect(run(10, { detail: { exit } })).toEqual([]);
    const said = run(14, { box: { compound: 'M', lap: 4 }, detail: { exit } });
    expect(said[0]).toMatch(/^box-m/);
    expect(said).toContain('wyjazd-za-kims');
  });

  it('chwali szybki postój i przyznaje wolny, a o zwykłym nie mówi', () => {
    const stop = (slower: number, retry = false): string[] => {
      const t = setup();
      t.tell('pit-exit', 'prz', {}, { detail: { stop: { slower, waited: 0, retry }, age: 0 } });
      return t.run(20);
    };
    expect(stop(-0.3)).toContain('postoj-szybki');
    expect(stop(1.2)).toContain('postoj-wolny');
    expect(stop(0.1, true)).toContain('postoj-wolny');
    expect(stop(0.1).join()).not.toContain('postoj-');
  });

  it('podcięcie ogłasza dopiero, gdy rywal wrócił na tor i kolejność jest znana', () => {
    const { run, tell } = setup();
    tell('pit-entry', 'prz', {}, { inPit: true });
    run(3);
    tell('pit-exit', 'prz', {}, { inPit: false, ahead: 15 });
    expect(run(12).join()).not.toContain('podciecie');
    tell('pit-entry', 'var', {}, { detail: { field: others({ var: { pit: true } }) } });
    run(15);
    tell('pit-exit', 'var', {}, { order: ['prz', 'var', 'lem', 'ala'], detail: { field: FIELD } });
    expect(run(6)).toContain('podciecie-tak');
    // rywal, który wyjechał z przodu, niczego nie stracił
    const lost = setup();
    lost.tell('pit-entry', 'prz', {}, { inPit: true });
    lost.tell('pit-exit', 'prz', {}, { inPit: false });
    lost.tell('pit-entry', 'var', {}, { detail: { field: others({ var: { pit: true } }) } });
    lost.run(15);
    lost.tell('pit-exit', 'var', {}, { detail: { field: FIELD } });
    expect(lost.run(6).join()).not.toContain('podciecie');
  });

  it('okno na postój zapowiada raz i nie wtedy, gdy zjazd jest już ustalony', () => {
    const window = () => [5, 8] as const;
    const { run } = setup();
    expect(run(20, { lap: 5, detail: { window } })).toContain('okno');
    expect(run(30, { lap: 6 }).join()).not.toContain('okno');
    const ordered = setup();
    expect(ordered.run(20, { lap: 5, box: { compound: 'H', lap: 8 }, detail: { window } }).join()).not.toContain(
      'okno',
    );
  });

  it('stan opon: połowa zgodnie z planem, szybsze zużycie i koniec, ale nie gdy wystarczą do mety', () => {
    const half = (x: Partial<RadioDetail>): string[] => setup().run(10, { wear: 0.48, detail: x });
    expect(half({ drift: () => 0 })).toEqual(['opony-polowa']);
    // zużycie inne niż w planie ocenia na linii mety
    expect(setup().run(10, { lap: 5, wear: 0.48, detail: { drift: () => -2 } })).toContain('zuzycie-szybsze');
    expect(half({ reaches: () => true })).toEqual([]);
    const end = setup('standard', { wear: 0.4 });
    expect(end.run(10, { wear: 0.28 })).toContain('opony-koncza');
    const boxed = setup('standard', { wear: 0.4, box: { compound: 'M', lap: 9 } });
    expect(boxed.run(10, { wear: 0.28 }).join()).not.toContain('opony-koncza');
  });

  it('przegrzane opony to stan, który trwa, a nie jeden zakręt', () => {
    const { run } = setup();
    expect(run(3, { detail: { hot: 6 } })).toEqual([]);
    run(5, { detail: { hot: -10 } });
    expect(run(40, { detail: { hot: 6 } })).toEqual(['opony-gorace']);
  });

  it('świeższe opony rywala z tyłu i starsze z przodu', () => {
    const tyres = (lem: number): Change => ({
      ...{ lap: 5, behind: 2.6 },
      detail: { age: 8, field: others({ lem: { age: lem }, var: { age: 8 } }) },
    });
    expect(setup().run(10, tyres(1))).toContain('swieze-za');
    expect(setup().run(10, tyres(7)).join()).not.toMatch(/swieze|stare/);
  });
});

describe('flagi, Safety Car i pogoda', () => {
  const wreck = (onTrack: boolean, working = false) => ({ wrecks: [{ driverId: 'ala', onTrack, working }] });

  it('auto na torze jest zagrożeniem, a obok toru tylko uwagą', () => {
    const on = setup();
    on.tell('hazard', 'ala', {}, { detail: wreck(true) });
    expect(on.run(4)[0]).toBe('bolid-na-torze');
    const off = setup();
    off.tell('hazard', 'ala', {}, { detail: wreck(false) });
    expect(off.run(4)[0]).toBe('bolid-obok');
    // zanim radio się zwolniło, służby już je zabrały
    const gone = setup();
    gone.tell('hazard', 'ala', {}, { detail: { wrecks: [] } });
    expect(gone.run(4)).toEqual([]);
  });

  it('służby i usunięty wrak', () => {
    const { run, tell } = setup();
    run(8, { neutral: true, detail: wreck(true) });
    expect(run(16, { detail: wreck(true, true) })).toEqual(['sluzby']);
    tell('cleared', 'ala', {}, { detail: { wrecks: [] } });
    expect(run(6)).toEqual(['wrak-usuniety']);
    const quiet = setup();
    expect(quiet.run(8, { detail: wreck(false, true) })).toEqual([]);
  });

  it('żółta flaga przerywa uwagę i odpowiedź kierowcy', () => {
    const { run } = setup('full');
    const chat = run(3.2, { lap: 5, ahead: 3, behind: 9 });
    expect(chat.length).toBeGreaterThan(0);
    const t = setup('full');
    t.tell('pass', 'prz', { rivalId: 'var' }, { order: ['ala', 'prz', 'var', 'lem'] });
    expect(t.run(LINES['przed-nim-1'].seconds + 0.25)).toEqual(['przed-nim-1']);
    // odpowiedź miała paść za chwilę, a flaga jest pilniejsza
    expect(t.run(1, { yellow: true })).toEqual(['zolta-1']);
  });

  it('bilans Safety Cara wynika z odstępów sprzed neutralizacji', () => {
    const escort = { place: 'in', formed: true, away: false, gone: false, free: false } as never;
    const sc = (before: number): string[] => {
      const t = setup('standard', { order: ['prz', 'var', 'lem', 'ala'], ahead: null, behind: before });
      t.tell('sc', 'ala', {}, { neutral: true });
      t.run(14);
      return t.run(20, { behind: 0.9, escort });
    };
    expect(sc(12)).toContain('sc-strata');
    expect(sc(1.5)).not.toContain('sc-strata');
  });

  const sky = (x: Partial<WeatherView>): Change => ({
    weather: {
      ...{ falling: 'none', trend: 'steady', surface: 'dry', sectors: ['dry', 'dry', 'dry'], ahead: [], advice: null },
      ...{ drsShut: false, water: [] },
      ...x,
    } as WeatherView,
  });

  it('pogoda: mówi o zmianie, którą widać, a rada o oponach ma pierwszeństwo', () => {
    const { run } = setup('standard', sky({ falling: 'drizzle', sectors: ['damp', 'dry', 'dry'], surface: 'damp' }));
    expect(run(8, sky({ falling: 'rain', sectors: ['damp', 'dry', 'dry'], surface: 'damp' }))).toEqual([
      'pada-mocniej',
    ]);
    expect(run(20)).toEqual([]);
    expect(run(8, sky({ falling: 'rain', sectors: ['wet', 'wet', 'wet'], surface: 'wet' }))).toEqual(['caly-mokry']);
    const advised = setup('standard', sky({ falling: 'drizzle' }));
    const advice = { id: 'to-i', text: '', compound: 'I' } as const;
    expect(advised.run(8, sky({ falling: 'rain', advice })).join()).not.toContain('pada-mocniej');
    const drying = setup('standard', sky({ sectors: ['wet', 'wet', 'wet'], surface: 'wet' }));
    expect(drying.run(8, sky({ sectors: ['wet', 'line', 'wet'], surface: 'wet' }))).toEqual(['schnie-2']);
  });
});

describe('start i meta', () => {
  it('ocena startu zgadza się ze zmianą pozycji', () => {
    const start = (grid: number, order: readonly string[]): string => {
      const said: string[] = [];
      const radio = new Radio({ say: (id) => said.push(id), hush: () => undefined });
      for (let time = -1; time < 16; time += 0.05)
        radio.update({ ...FACTS, time, toStart: Math.max(0, -time), lap: 1, grid, order }, 0.05);
      return said.find((id) => id.startsWith('start-')) ?? '';
    };
    expect(start(2, ['prz', 'var', 'lem', 'ala'])).toBe('start-lider');
    expect(start(2, ['var', 'prz', 'lem', 'ala'])).toBe('start-rowno');
    expect(start(4, ['var', 'prz', 'lem', 'ala'])).toBe('start-zysk');
    expect(start(5, ['var', 'prz', 'lem', 'ala'])).toBe('start-duzy-zysk');
    expect(start(1, ['var', 'prz', 'lem', 'ala'])).toBe('start-strata');
  });

  it('końcówka: atak albo obrona tylko przy rywalu w zasięgu', () => {
    const two = (x: Change): string[] => setup('standard', { lap: 38 }).run(6, { lap: 39, ...x });
    expect(two({ ahead: 1.2 })).toContain('dwa-atak');
    expect(two({ behind: 1.2 })).toContain('dwa-obrona');
    expect(two({}).join()).not.toContain('dwa-');
  });

  it('wynik: powrót, strata i utrzymana pozycja', () => {
    const FULL = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
    const end = (grid: number, place: number): string => {
      const order = [...FULL];
      order.splice(place - 1, 0, 'prz');
      const field = Object.fromEntries(order.map((id) => [id, seen()]));
      return setup('standard', { grid, order, detail: { field } }).run(4, { finished: true })[0]!;
    };
    expect(end(9, 5)).toBe('powrot');
    expect(end(4, 8)).toBe('meta-strata');
    expect(end(6, 6)).toBe('meta-rowno');
    expect(end(5, 2)).toBe('drugi');
    expect(end(10, 1)).toBe('wygrana-powrot');
    expect(end(6, 5)).toBe('meta');
  });

  it('kierowca dziękuje za postój tylko wtedy, gdy postój dał miejsce', () => {
    const { run } = setup('standard', { order: ['var', 'lem', 'prz', 'ala'] });
    expect(run(10, { finished: true })).not.toContain('k-dzieki-postoj');
  });
});

describe('trening i kwalifikacje', () => {
  const RUN: RunDetail = {
    ...{ active: true, waiting: false, way: null, spacing: false, nearLine: false, latest: 100, prep: 60 },
    ...{ programme: 'race', attempts: [], margin: null, sectors: [], own: null, tops: [30, 30, 30] },
  };
  const attempt = (time: number, x: Partial<NonNullable<Attempt['run']>> = {}): Attempt => ({
    ...{ time, sectors: [time / 3, time / 3, time / 3], compound: 'M', at: 0, why: '' },
    run: {
      ...{ tempo: 'normal', mixed: false, set: 1, order: 1, wear: 0.9, worn: 0.8, heat: 90, heated: 90, water: 0 },
      ...{ held: [0, 0, 0], error: false, flag: false },
      ...x,
    },
  });
  const session = (x: Partial<SessionFacts> = {}, run: Partial<RunDetail> = {}, more: Change = {}): Change => ({
    ...more,
    session: { ...{ kind: 'practice', phase: 'run', part: 0, go: 0, place: 3, stage: 'out', timed: false }, ...x },
    detail: { ...more.detail, run: { ...RUN, ...run } },
  });
  const quali = (x: Partial<SessionFacts> = {}, run: Partial<RunDetail> = {}, more: Change = {}): Change =>
    session({ kind: 'quali', go: 8, ...x }, run, more);

  it('trening: ocenia okrążenie tym, co zapisała symulacja', () => {
    const lap = (a: readonly Attempt[], reason = 'best|3'): string[] => {
      const t = setup('standard', session());
      t.tell('lap-done', 'prz', { reason }, session({}, { attempts: a }));
      return t.run(6);
    };
    expect(lap([attempt(90, { error: true })])).toEqual(['tr-blad']);
    expect(lap([attempt(90, { flag: true })])).toEqual(['tr-flaga']);
    expect(lap([attempt(90)], 'best|1')).toEqual(['tr-rekord']);
    expect(lap([attempt(90), attempt(90.15), attempt(90.3)], 'slower|3')).toEqual(['tr-spadek']);
    expect(lap([attempt(90), attempt(90.05), attempt(89.98)])).toEqual(['tr-rowno-2']);
    // dwa okrążenia to za mało na wniosek, a różne komplety nie dają się porównać
    expect(lap([attempt(90), attempt(90.05)]).join()).not.toMatch(/^tr-/);
    expect(lap([attempt(90, { set: 0 }), attempt(90.15), attempt(90.3)]).join()).not.toContain('tr-spadek');
  });

  it('trening: seria zepsutych albo wolniejszych okrążeń nie daje w kółko tego samego zdania', () => {
    const series = (reason: string, x: Partial<NonNullable<Attempt['run']>>, id: string, gap: number): number => {
      const t = setup('full', session());
      let said = 0;
      for (let i = 0; i < 3; i++) {
        t.tell('lap-done', 'prz', { reason }, session({}, { attempts: [attempt(90, x)] }));
        said += t.run(gap).filter((l) => l === id).length;
      }
      return said;
    };
    expect(series('best|3', { error: true }, 'tr-blad', 90)).toBe(1);
    expect(series('best|3', { flag: true }, 'tr-flaga', 90)).toBe(1);
    expect(series('slower|3', {}, 'sesja-gorzej', 80)).toBe(1);
    // po dłuższej przerwie to znów jest wiadomość
    expect(series('best|3', { error: true }, 'tr-blad', 250)).toBe(3);
  });

  it('ruch: sektor pochodzi z pomiaru, a nie z domysłu', () => {
    const t = setup('standard', session());
    t.tell('run-traffic', 'prz', { lead: 2 });
    expect(t.run(5)).toEqual(['tr-ruch-2']);
    const other = setup('standard', session());
    other.tell('run-traffic', 'lem', { lead: 2 });
    expect(other.run(5)).toEqual([]);
  });

  it('na okrążeniu pomiarowym czeka z uwagami, a zagrożenie mówi od razu', () => {
    const t = setup('standard', quali({ timed: true, stage: 'timed' }));
    t.tell('run-traffic', 'prz', { lead: 1 });
    expect(t.run(5)).toEqual([]);
    expect(t.run(4, quali({ timed: false, stage: 'in' }))).toEqual(['kw-ruch']);
    const danger = setup('standard', quali({ timed: true, stage: 'timed' }));
    expect(danger.run(2, { yellow: true })[0]).toBe('zolta-1');
  });

  it('dobry sektor porównuje z własnym najlepszym okrążeniem', () => {
    const on = { timed: true, stage: 'timed' };
    const own = [30, 30, 30];
    const t = setup('standard', quali(on, { own }));
    expect(t.run(2, quali(on, { own, sectors: [29.8] }))).toEqual(['kw-sektor']);
    const slow = setup('standard', quali(on, { own }));
    expect(slow.run(2, quali(on, { own, sectors: [30.2] }))).toEqual([]);
    const first = setup('standard', quali(on));
    expect(first.run(2, quali(on, { sectors: [29.8] }))).toEqual([]);
  });

  it('strona ustępowania zgadza się z tym, co robi auto', () => {
    const side = (s: -1 | 0 | 1): string =>
      setup('standard', quali()).run(3, quali({}, { way: { side: s, next: false } }))[0]!;
    // co trzeci raz pada zwykłe zdanie o przepuszczeniu
    const later = setup('standard', quali());
    later.run(3, quali({}, { way: { side: 1, next: false } }));
    expect(later.run(6, quali()).join()).toContain('kw-czysto');
    later.run(20);
    expect(later.run(3, quali({}, { way: { side: 1, next: false } }))[0]).toBe('kw-prawa-1');
    later.run(30, quali());
    expect(later.run(3, quali({}, { way: { side: -1, next: false } }))[0]).toBe('kw-lewa-1');
    expect(side(0)).toBe('kw-zaraz');
  });

  it('spadek poza awans: liczy, czy jest jeszcze czas na próbę', () => {
    const drop = (latest: number): string[] => {
      const t = setup('standard', quali({ place: 8, stage: 'garage' }, { margin: 0.1 }));
      return t.run(6, quali({ place: 9, stage: 'garage' }, { margin: -0.2, latest }));
    };
    expect(drop(300)).toEqual(['kw-spadek-2']);
    expect(drop(60)).toEqual(['kw-spadek-1']);
    expect(drop(-5)).toEqual(['kw-spadek-3']);
    const safe = setup('standard', quali({ place: 6, stage: 'garage' }, { margin: 0.4 }));
    expect(safe.run(6, quali({ place: 7, stage: 'garage' }, { margin: 0.3 }))).toEqual([]);
  });

  it('wyjazd i powrót: powód podaje symulacja, a zdanie pada także w alei', () => {
    const go = (reason: string, x: Change, mode: 'standard' | 'full' = 'standard'): string | undefined => {
      const t = setup(mode, x);
      t.tell('run-go', 'prz', { reason });
      return t.run(6)[0];
    };
    const out = { stage: 'out' };
    const alley = { inPit: true };
    const some = [attempt(90)];
    expect(go('S', quali(out, {}, alley), 'full')).toBe('kw-wyjazd');
    // zwykłe rozmowy nie zapowiadają każdego wyjazdu w kwalifikacjach, bo mówiłyby częściej niż dotąd
    expect(go('S', quali(out, {}, alley))).toBeUndefined();
    expect(go('H', session(out, { attempts: some }, alley))).toBe('tr-twarde');
    expect(go('M', session(out, { attempts: some }, alley))).toBe('tr-posrednie');
    expect(go('M', session(out, { programme: 'quali' }, alley))).toMatch(/^tr-szybki/);
    expect(go('M', session(out, {}, alley))).toMatch(/^tr-dlugi/);
    expect(go('S', quali({ stage: 'garage' }, {}, alley))).toBeUndefined();

    const plan = (reason: string, x: Change): string | undefined => {
      const t = setup('standard', x);
      t.tell('run-plan', 'prz', { reason });
      return t.run(6)[0];
    };
    const home = { stage: 'in' };
    expect(plan('fresh', quali(home))).toBe('kw-nowe');
    expect(plan('fresh', quali(home, { latest: -5 }))).toBeUndefined();
    expect(plan('safe', quali(home, { margin: 0.8 }))).toBe('kw-zapas');
    expect(plan('safe', quali(home, { margin: 0.1 }))).toBeUndefined();
    expect(plan('time', quali(home))).toBe('kw-koniec-czasu');
    expect(plan('called', quali(home))).toBeUndefined();
    expect(plan('programme', session(home, { attempts: [attempt(90), attempt(90.1)] }))).toMatch(/^tr-dane/);
    expect(plan('programme', session(home, { attempts: some }))).toBe('tr-malo');

    const late = setup('standard', quali({ stage: 'in' }));
    late.tell('run-late', 'prz');
    expect(late.run(4)).toEqual(['kw-spozniony']);
    const other = setup('standard', quali({ stage: 'in' }));
    other.tell('run-late', 'var');
    expect(other.run(4)).toEqual([]);
    const slow = setup('standard', quali({ stage: 'in' }));
    slow.tell('impeding', 'prz', { rivalId: 'var' });
    expect(slow.run(4)).toEqual(['kw-blokada']);
  });

  it('dwie mieszanki: dopiero gdy każda ma po dwa czyste okrążenia', () => {
    const on = (compounds: string[]): string[] => {
      const attempts = compounds.map((compound) => ({ ...attempt(90), compound }));
      return setup('standard', session({ stage: 'garage' })).run(
        12,
        session({ stage: 'garage' }, { attempts, own: [30, 30, 30], tops: [null, null, null] }, { inPit: true }),
      );
    };
    expect(on(['M', 'M', 'H', 'H'])).toContain('tr-dwie');
    expect(on(['M', 'M', 'H'])).not.toContain('tr-dwie');
  });

  it('kolejne auto za pierwszym: zostajemy po tej samej stronie', () => {
    const way = (next: boolean) => quali({ stage: 'cool' }, { way: { side: 1, next } as never });
    const t = setup('standard', quali({ stage: 'cool' }));
    t.run(5, way(false));
    expect(t.run(5, way(true))).toEqual(['kw-nastepny-1']);
    expect(t.run(5, way(true))).toEqual([]);
  });

  it('przerwaną próbę potwierdza raz, a ukończonej nie nazywa przerwaną', () => {
    const on = { timed: true, stage: 'timed' };
    expect(setup('standard', quali(on)).run(4, quali({ stage: 'abort' }))).toEqual(['kw-przerwana']);
    expect(setup('standard', quali(on)).run(4, quali({ stage: 'cool' }))).toEqual([]);
  });

  it('w garażu mówi o sektorach tylko z trzech czystych okrążeń i ze znanym czasem stawki', () => {
    const laps = [attempt(90), attempt(90.1), attempt(90.2)];
    const at = (own: number[], tops: Array<number | null> = [30, 30, 30], attempts = laps) =>
      setup('standard', session({ stage: 'garage' })).run(
        20,
        session({ stage: 'garage' }, { attempts, own, tops }, { inPit: true }),
      );
    expect(at([30, 30, 30])).toEqual(['tr-sektory']);
    expect(at([30, 30.6, 30])).toEqual(['tr-sektor-2']);
    expect(at([30, 30, 30], [30, null, 30])).toEqual([]);
    expect(at([30, 30, 30], undefined, laps.slice(1))).toEqual([]);
  });

  it('awans ogłasza dopiero po zamknięciu wyników', () => {
    const t = setup('standard', quali({ place: 2, phase: 'flag' }));
    expect(t.run(20)).toEqual([]);
    expect(t.run(4, quali({ place: 2, phase: 'break' }))).toEqual(['sesja-awans']);
  });

  it('jedno okrążenie: nie obiecuje następnej próby', () => {
    const t = setup('full', session({ kind: 'lap', place: 9 }));
    t.tell('lap-done', 'prz', { reason: 'best|9' }, session({ kind: 'lap', place: 9 }, { attempts: [attempt(90)] }));
    t.tell('run-plan', 'prz', { reason: 'cool' });
    const said = t.run(30).map((id) => LINES[id as keyof typeof LINES].text);
    expect(said.join(' ')).not.toMatch(/prób|jeszcze jed|Popraw|szybciej/);
  });

  it('czekanie w garażu tłumaczy dopiero po kilku sekundach, a po luce mówi o wyjeździe', () => {
    const t = setup('standard', quali({ stage: 'garage' }));
    expect(t.run(2, quali({ stage: 'garage' }, { waiting: true }))).toEqual([]);
    expect(t.run(6)).toEqual(['kw-czekaj-1']);
    t.tell('run-go', 'prz', { reason: 'S' }, quali({ stage: 'out' }));
    expect(t.run(4)).toEqual(['kw-luka']);
  });
});

describe('tryby i pamięć', () => {
  it('nowa sesja nie wraca do poprzedniej rozmowy', () => {
    const t = setup('full');
    t.tell('pass', 'lem', { rivalId: 'prz' }, { order: ['var', 'lem', 'prz', 'ala'] });
    t.radio.reset();
    t.said.length = 0;
    expect(t.run(3)).toEqual([]);
    expect(t.radio.log).toEqual([]);
    // rywal z poprzedniej sesji nie jest już tym, któremu odebrano miejsce
    t.tell('pass', 'prz', { rivalId: 'lem' }, { order: ['var', 'prz', 'lem', 'ala'] });
    expect(t.run(4)[0]).toMatch(/^przed-nim/);
  });

  it('„Tylko ważne” pomija uwagi, a „Same napisy” pokazuje je bez dźwięku', () => {
    expect(setup('important').run(10, { lap: 5, behind: 2 })).toEqual([]);
    const t = setup('captions');
    expect(t.run(3, { lap: 5, behind: 2 })).toEqual([]);
    expect(t.radio.log[0]?.text).toBe(LINES['za-2'].text);
  });
});

describe('rzadkie sytuacje', () => {
  const full = (x: Change = {}) => setup('full', x);

  it('awaria auta z przodu daje miejsce, a auta z daleka nic nie zmienia', () => {
    const out = { order: ['prz', 'lem', 'ala', 'var'], detail: { field: others({ var: { out: true } }) } };
    const near = setup();
    near.tell('retired', 'var');
    expect(near.run(6, out)).toContain('rywal-odpadl');
    const far = setup('standard', { order: ['ala', 'var', 'prz', 'lem'] });
    far.tell('retired', 'ala');
    expect(far.run(6)).not.toContain('rywal-odpadl');
  });

  it('auto, które zjechało wcześniej i jest teraz z przodu, wygrało podcięcie', () => {
    const at = (order: string[]): string[] => {
      const t = setup();
      t.tell('pit-entry', 'lem', {}, { behind: 1 });
      t.run(20);
      t.tell('pit-exit', 'lem');
      t.run(5, { inPit: true });
      const change: Change = { inPit: false, order, detail: { stop: { slower: 0, waited: 0, retry: false } } };
      t.tell('pit-exit', 'prz', {}, change);
      return t.run(12);
    };
    expect(at(['var', 'lem', 'prz', 'ala'])).toContain('podciecie-nie');
    expect(at(['var', 'prz', 'lem', 'ala'])).not.toContain('podciecie-nie');
  });

  it('opony, które trzymają dłużej, i starsze opony rywala z przodu', () => {
    expect(full().run(10, { lap: 5, detail: { drift: () => 2 } })).toEqual(['trzymaja-dluzej', 'k-trzymaja']);
    expect(
      full().run(10, { lap: 5, detail: { drift: () => 2 }, box: { compound: 'H', lap: 9 } as never }),
    ).not.toContain('trzymaja-dluzej');
    const older = (age: number): Change => ({
      lap: 5,
      ahead: 2.6,
      detail: { age: 2, field: others({ var: { age } }) },
    });
    expect(setup().run(10, older(12))).toEqual(['stare-przed']);
    expect(setup().run(10, older(3)).join()).not.toContain('stare-przed');
  });

  it('prognoza wyjazdu: ruch na torze', () => {
    const call = (exit: 'crowd' | null): string[] =>
      setup().run(12, { box: { compound: 'H', lap: 4 } as never, detail: { exit: () => exit } });
    expect(call('crowd')).toContain('wyjazd-ruch');
    expect(call(null)).not.toContain('wyjazd-ruch');
  });

  it('Safety Car: mechanicy po decyzji gracza i praca służb, gdy kolejka długo czeka', () => {
    const sc: Change = { neutral: true, escort: { place: 'in', away: false } as never };
    const wrecks = [{ driverId: 'ala', working: true, onTrack: false, ahead: 900 }] as never;
    const t = setup('standard', { ahead: 3, behind: 3 });
    t.run(20, sc);
    expect(t.run(12, { box: { compound: 'H', lap: 4 } as never })).toContain('sc-mechanicy');
    const race = setup();
    expect(race.run(12, { box: { compound: 'H', lap: 4 } as never })).not.toContain('sc-mechanicy');
    expect(setup('standard').run(110, { ...sc, detail: { wrecks } })).toContain('czekamy');
    expect(setup('standard').run(110, sc)).not.toContain('czekamy');
  });

  it('Safety Car zabrał rywalowi przewagę, ale mała różnica to nie nowina', () => {
    const escort = { place: 'in', away: false } as never;
    const at = (before: number): string[] => {
      const t = setup('full', { ahead: before });
      t.run(14, { neutral: true });
      return t.run(20, { ahead: 0.9, escort });
    };
    expect(at(12)).toEqual(expect.arrayContaining(['sc-zysk', 'k-dobrze-wyszlo']));
    expect(at(1.5)).not.toContain('sc-zysk');
  });

  it('po ostrzeżeniu sędziów prosi o ostrożność raz, a bez ostrzeżenia wcale', () => {
    const t = setup();
    t.tell('ruling', 'prz', { reason: 'warning|contact' });
    t.run(30);
    expect(t.run(10, { lap: 5 })).toContain('kara-ostroznie');
    expect(t.run(10, { lap: 6 })).not.toContain('kara-ostroznie');
    expect(setup().run(10, { lap: 5 })).not.toContain('kara-ostroznie');
  });

  it('uszkodzenia: kierowca opisuje tę część, która jest uszkodzona', () => {
    const hit = (reason: string, pays: boolean): string[] => {
      const t = full({ hurt: { pays, planned: false } as never });
      t.tell('damage', 'prz', { reason });
      return t.run(9);
    };
    expect(hit('wing||heavy', true)).toEqual(['skrzydlo-ciezkie', 'k-skret']);
    expect(hit('rear||heavy', false)).toEqual(['tyl-uszkodzony', 'k-tyl-niespokojny']);
    expect(hit('wing||light', false)[1]).toBe('k-da-sie');
    expect(hit('rear||light', false)).toEqual([]);
  });

  it('naprawa przy postoju i brak zdania, gdy była w planie od początku', () => {
    const plan = (before: boolean): string[] =>
      setup('standard', { hurt: { pays: false, planned: before } as never }).run(8, {
        hurt: { pays: false, planned: true } as never,
      });
    expect(plan(false)).toContain('szkoda-postoj');
    expect(plan(true)).not.toContain('szkoda-postoj');
  });

  it('sucha linia i czysty radar pasują do tego, co widać na torze', () => {
    const view = (x: Partial<WeatherView>): Change => ({
      weather: {
        ...{
          falling: 'none',
          trend: 'steady',
          surface: 'dry',
          sectors: ['dry', 'dry', 'dry'],
          ahead: [],
          advice: null,
        },
        ...{ drsShut: false, water: [] },
        ...x,
      },
    });
    const wet = view({ surface: 'wet', sectors: ['wet', 'wet', 'wet'] });
    const line = view({ surface: 'line', sectors: ['line', 'line', 'line'] });
    expect(setup('standard', wet).run(8, line)).toContain('sucha-linia');
    expect(setup('standard', view({})).run(8, line)).not.toContain('sucha-linia');
    const cloud = view({ ahead: [{}] as never });
    expect(setup('standard', cloud).run(8, view({}))).toContain('radar-czysty');
    expect(setup('standard', view({})).run(8, view({}))).not.toContain('radar-czysty');
  });

  it('przed światłami: tor, pole i deszcz zgadzają się z wyścigiem, a przy krótkim odliczaniu radio milczy', () => {
    const grid = (x: Partial<RadioFacts>, toStart = 9): string | undefined => {
      const said: string[] = [];
      const radio = new Radio({ say: (id) => said.push(id), hush: () => undefined });
      const wait = (from: number): void => {
        for (let t = from; t > 0; t -= 0.05) radio.update({ ...FACTS, ...x, time: -t, toStart: t }, 0.05);
      };
      wait(9);
      said.length = 0;
      radio.reset();
      wait(toStart);
      return said[0];
    };
    const middle = { order: ['var', 'lem', 'prz', 'ala', 'x', 'y'], grid: 3 };
    for (const [track, id] of [
      ['monza', 'start-monza'],
      ['monaco', 'start-monako'],
      ['spielberg', 'start-spielberg'],
      ['spa', 'start-spa'],
      ['interlagos', 'start-interlagos'],
      ['poznan', 'start-poznan'],
    ] as const)
      expect(grid({ ...middle, track })).toBe(id);
    expect(grid({ ...middle, track: 'nieznany' })).toBe('start-1');
    expect(grid({ grid: 1 })).toBe('start-pierwszy');
    expect(grid({ grid: 4 })).toBe('start-z-tylu');
    expect(grid({ rain: true })).toMatch(/^start-(deszcz|mokro)$/);
    expect(grid(middle, 1.5)).toBeUndefined();
  });
});
