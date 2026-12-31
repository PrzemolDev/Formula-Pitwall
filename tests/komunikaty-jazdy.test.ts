/** Baner jazdy: kiedy mówi, co mówi i kiedy milknie. Wyścigi są prawdziwe, a tablica tylko je czyta. */
import { describe, expect, it } from 'vitest';
import { controlView } from '../src/app/control-view.ts';
import { NoticeBoard, yellowView, type Notice } from '../src/app/notices.ts';
import { Race } from '../src/sim/race.ts';
import { stateHash } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import type { CarState, DrsMode, RaceConfig } from '../src/sim/types.ts';
import { drsWord, shortReason, SHORTEST } from '../src/ui/hud/model.ts';

const ME = 'prz';
const code = (id: string): string => id.toUpperCase();

/** Dwa auta, moje tuż za rywalem. */
const chase = (mode: DrsMode, extra: Partial<RaceConfig> = {}): Race => {
  const race = new Race({
    ...{ trackId: 'monza', laps: 4 },
    grid: ['lem', ME].map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const })),
    ...extra,
  });
  race.drs.state.cars[1]!.mode = mode;
  return race;
};

/** Tablica prowadzona jak w grze: zdarzenia, potem stan. */
class Screen {
  readonly board = new NoticeBoard();
  /** Każdy pokazany baner raz, z chwilą pojawienia się i zniknięcia. */
  readonly shown: Array<Notice & { from: number; to: number }> = [];
  private read = 0;
  readonly race: Race;
  readonly me = ME;
  constructor(race: Race) {
    this.race = race;
  }
  look(): Notice | null {
    const { race } = this;
    for (; this.read < race.events.length; this.read++) this.board.event(race.events[this.read]!, race, this.me, code);
    this.board.look(race, this.me, code);
    const now = this.board.current;
    const last = this.shown.at(-1);
    if (now && last && last.id === now.id && last.title === now.title && last.to > race.time - 0.05)
      last.to = race.time;
    else if (now) this.shown.push({ ...now, from: race.time, to: race.time });
    return now;
  }
  /** Jedzie, aż warunek będzie spełniony; pilnuje, żeby próba się skończyła. */
  until(done: () => boolean, limit = 600): this {
    const end = this.race.time + limit;
    while (!done()) {
      if (this.race.time > end || this.race.phase === 'finished') throw new Error('warunek nie nastąpił');
      this.race.advance();
      this.look();
    }
    return this;
  }
  get titles(): string[] {
    return this.shown.map((n) => n.title);
  }
}
const drsOf = (race: Race) => race.drsView(ME);
const word = (race: Race): string => drsWord({ drs: drsOf(race), mood: { weather: 'dry', timeOfDay: 'day' } });

describe('DRS: trzy różne rzeczy', () => {
  it('ręcznie: dozwolony, przyznany, dostępny dopiero za linią aktywacji, aktywny po otwarciu', () => {
    const s = new Screen(chase('manual'));
    const { race } = s;
    // zgoda dyrekcji przychodzi na linii mety, a nie na pierwszym okrążeniu
    s.until(() => race.car(ME).lap === 2);
    expect(s.look()).toMatchObject({ title: 'DRS dostępny', own: false });
    expect(s.titles).toEqual(['DRS dostępny']);
    s.until(() => drsOf(race).status === 'outside').until(() => drsOf(race).status === 'ready');
    expect(s.look()!.title).toBe('DRS przyznany na następną prostą');
    expect(word(race)).toBe('przyznany');
    s.until(() => drsOf(race).now);
    expect(s.look()).toMatchObject({ title: 'Strefa DRS', own: true });
    expect(word(race)).toBe('dostępny');
    race.submit({ type: 'drs', step: race.step, driverId: ME, drs: 'press' });
    s.until(() => drsOf(race).open, 1);
    expect(s.look()!.title).toBe('DRS aktywny');
    expect(word(race)).toBe('aktywny');
    s.until(() => !drsOf(race).open, 30);
    expect(s.look()?.title).not.toBe('DRS aktywny');
  });

  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    'na początku 2. okrążenia raz mówi „DRS dostępny”, także w automacie i bez rywala w zasięgu: %s',
    (trackId) => {
      for (const mode of ['auto', 'manual'] as const) {
        const s = new Screen(chase(mode, { trackId, laps: 4 }));
        const { race } = s;
        s.until(() => race.car(ME).lap === 3);
        const said = s.shown.filter((n) => n.title === 'DRS dostępny');
        expect(said, mode).toHaveLength(1);
        expect(said[0], mode).toMatchObject({ tone: 'go', own: false, note: 'gdy do rywala jest mniej niż 1 s' });
        expect(said[0]!.to - said[0]!.from, mode).toBeGreaterThan(3.5);
      }
    },
  );

  it('żółta flaga na linii mety tylko odkłada „DRS dostępny”, a drugi raz go nie ma', () => {
    const s = new Screen(chase('manual'));
    const { race } = s;
    s.until(() => race.car(ME).lap === 1 && race.car(ME).distance > race.track.length - 60);
    const flag = race.time + 6;
    s.until(() => {
      if (race.time < flag) race.officials.state.yellow[race.officials.sectorOf(race.car(ME).distance)] = race.time + 1;
      return race.car(ME).lap === 2 && race.time >= flag;
    });
    const early = s.shown.filter((n) => n.title === 'DRS dostępny');
    for (const n of early) expect(n.to - n.from).toBeLessThan(0.1);
    const after = s.shown.length;
    s.until(() => race.car(ME).lap === 3);
    const late = s.shown.slice(after).filter((n) => n.title === 'DRS dostępny');
    expect(late).toHaveLength(1);
    expect(late[0]!.to - late[0]!.from).toBeGreaterThan(3.5);
  });

  it('wyłączony w ustawieniach i w deszczu nie zapowiada DRS', () => {
    for (const extra of [{ drs: 'off' }, { weather: 'rain' }] as const) {
      const s = new Screen(chase('manual', extra));
      s.until(() => s.race.car(ME).lap === 3);
      expect(s.titles).not.toContain('DRS dostępny');
    }
  });

  it('plansza pojawia się raz na strefę i sama znika, a stan zostaje na kafelku', () => {
    const s = new Screen(chase('manual'));
    const { race } = s;
    // pierwszą prostą 2. okrążenia zajmuje „DRS dostępny”, więc patrzy na następną strefę
    s.until(() => drsOf(race).status === 'outside' && race.car(ME).lap === 2).until(() => drsOf(race).now);
    const from = s.shown.length;
    while (drsOf(race).now) {
      if (s.look()) expect(s.look()!.title).toBe('Strefa DRS');
      expect(word(race)).toBe('dostępny');
      race.advance();
    }
    s.look();
    expect(s.look()).toBeNull();
    const plates = s.shown.slice(from - 1);
    expect(plates).toHaveLength(1);
    expect(plates[0]!.to - plates[0]!.from).toBeGreaterThan(1);
    expect(plates[0]!.to - plates[0]!.from).toBeLessThan(3.1);
  });

  it('automat przechodzi prosto w „DRS aktywny”', () => {
    const s = new Screen(chase('auto'));
    s.until(() => drsOf(s.race).status === 'outside' && s.race.car(ME).lap === 2).until(() => drsOf(s.race).open);
    expect(s.look()!.title).toBe('DRS aktywny');
    expect(s.titles).not.toContain('Strefa DRS');
  });

  it('plansze podają fakty jak w transmisji: żadna nie każe naciskać klawisza', () => {
    const s = new Screen(chase('manual'));
    s.until(() => s.race.car(ME).lap === 4);
    expect(s.shown.length).toBeGreaterThan(3);
    for (const n of s.shown) expect(`${n.title} ${n.note}`).not.toMatch(/naciśnij|dotknij|kliknij|klawisz/i);
  });

  it('na granicy pomiaru mówi prawdziwym odstępem, a bez rywala nie podaje liczby', () => {
    const at = (gap: number | null): string[] => {
      const race = chase('manual');
      const s = new Screen(race);
      s.until(() => race.car(ME).lap === 2 && drsOf(race).status === 'outside');
      // pomiar podstawiony tuż przed linią: reszta drogi jest prawdziwa
      const detect = race.drs.detect.bind(race.drs);
      race.drs.detect = (zone, car, time, lap, yellow) => {
        if (car === 0) return;
        race.drs.state.last[zone] = gap === null ? null : { car: 0, time: time - gap };
        detect(zone, car, time, lap, yellow);
      };
      const before = s.shown.length;
      s.until(() => drsOf(race).status !== 'outside');
      s.look();
      return s.titles.slice(before);
    };
    expect(at(0.999)).toContain('DRS przyznany na następną prostą');
    expect(at(1)).toContain('Za daleko · 1,00 s');
    expect(at(1.24)).toContain('Za daleko · 1,24 s');
    expect(at(null)).toContain('Brak rywala przed Tobą');
    expect(at(25)).toContain('Brak rywala przed Tobą');
  });

  it('odmowa podaje powód, a zakaz z ustawień i z deszczu to dwie różne rzeczy', () => {
    const refusal = (extra: Partial<RaceConfig>): string => {
      const s = new Screen(chase('manual', extra));
      s.until(() => s.race.car(ME).lap === 2 && !drsOf(s.race).now && drsOf(s.race).status !== 'ready');
      s.race.submit({ type: 'drs', step: s.race.step, driverId: ME, drs: 'press' });
      s.until(() => s.race.events.some((e) => e.kind === 'drs-refused'), 1);
      expect(s.look()!.title).toBe('DRS niedostępny');
      return s.look()!.note;
    };
    expect(refusal({})).toBe('poza strefą');
    expect(refusal({ drs: 'off' })).toBe('wyłączony w ustawieniach wyścigu');
    expect(refusal({ weather: 'rain' })).toBe('wyłączony przez deszcz');
  });

  it('żółta flaga od razu zabiera planszę o DRS', () => {
    const s = new Screen(chase('manual'));
    const { race } = s;
    s.until(() => drsOf(race).now);
    race.officials.state.yellow[race.officials.sectorOf(race.car(ME).distance)] = race.time + 1;
    race.advance();
    expect(yellowView(race, ME)).not.toBeNull();
    expect(s.look()).toBeNull();
    // po fladze jedno zdanie, że znów wolno wyprzedzać
    s.until(() => yellowView(race, ME) === null, 30);
    expect(s.look()).toMatchObject({ title: 'Zielona flaga', note: 'wolno wyprzedzać' });
  });

  it('po powrocie do gry widać aktualny stan, a dawnych powiadomień nie ma', () => {
    const s = new Screen(chase('manual'));
    s.until(() => drsOf(s.race).now);
    expect(new Screen(s.race).look()).toBeNull();
    expect(word(s.race)).toBe('dostępny');
    const between = new Screen(chase('manual'));
    between.until(() => between.race.car(ME).lap === 3 && drsOf(between.race).status === 'outside');
    while (between.look()) between.race.advance();
    expect(new Screen(between.race).look()).toBeNull();
  });

  it('nie zależy od tego, ile razy na sekundę patrzy ekran, i nie zmienia wyścigu', () => {
    const plain = chase('auto');
    const seen = new Screen(chase('auto'));
    while (plain.time < 200) {
      plain.advance();
      seen.race.advance();
      if (plain.step % 2) seen.look();
    }
    expect(stateHash(seen.race)).toBe(stateHash(plain));
  });

  it('każde słowo na kafelku mieści się pod nazwą polecenia', () => {
    const drs = drsOf(chase('manual'));
    const mood = { weather: 'dry', timeOfDay: 'day' } as const;
    const words = [
      ...(['outside', 'far', 'open', 'used', 'off', 'wet', 'yellow', 'neutral', 'ready'] as const).map((status) => ({
        ...{ status, gap: 1.2, reason: 'za daleko' },
      })),
      ...['brak pomiaru', 'zgoda przepadła', 'tylko na okrążeniu pomiarowym', 'brak auta z przodu'].map((reason) => ({
        ...{ status: 'far' as const, gap: null, reason },
      })),
      ...[{ now: true }, { armed: true }].map((more) => ({ status: 'ready' as const, ...more })),
      { status: 'locked' as const, from: 12 },
    ].map((more) => shortReason(drsWord({ drs: { ...drs, ...more }, mood })));
    expect(new Set(words).size).toBe(words.length);
    for (const w of words) expect(w.length, w).toBeLessThanOrEqual(SHORTEST);
    expect(words).not.toContain('niedostępne');
  });
});

describe('wypadek i służby', () => {
  const crash = (track = 'monza') => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track, laps: 6, cars: 5 }, 3));
    const s = new Screen(race);
    s.until(() => race.time > 60);
    const last = race.cars.filter((c) => c.driverId !== ME && !c.pit).sort((a, b) => a.distance - b.distance)[0]!;
    // to samo wejście, którym wyścig rozbija auto po uderzeniu w bandę
    (race as unknown as { wreck(c: CarState, hit: number, time: number, torn: boolean): void }).wreck(
      ...([last, 15, race.time, false] as const),
    );
    return { s, race, car: last };
  };
  it('kolejno: gdzie wypadek, że służby pracują i że wrak usunięty; to nie jest zapowiedź restartu', () => {
    const { s, race, car } = crash();
    const from = s.shown.length;
    s.until(() => car.out!.cleared).until(() => s.board.current === null || race.time > 400);
    const told = s.titles.slice(from);
    const order = [`Wypadek: ${car.out!.corner}`, 'Służby usuwają bolid', 'Wrak usunięty'].map((t) => told.indexOf(t));
    expect(
      order.every((k) => k >= 0),
      told.join(' | '),
    ).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const n of s.shown.slice(from)) expect(`${n.title} ${n.note}`).not.toMatch(/restart|wznow/i);
  });
  it('dwa auta z jednego miejsca to jedna wiadomość, a po pierwszym wraku słychać, ile jeszcze zostało', () => {
    const { s, race, car } = crash();
    s.until(() => race.events.some((e) => e.kind === 'retired'), 2);
    const e = race.events.find((x) => x.kind === 'retired')!;
    const other = race.cars.find((c) => c !== car && c.driverId !== ME)!.driverId;
    s.board.event({ ...e, driverId: other }, race, ME, code);
    expect(s.board.current!.title).toBe(`Wypadek: ${e.corner}`);
    for (const id of [other, car.driverId]) expect(s.board.current!.note).toContain(code(id));
  });
  it('bezpieczeństwo jest ważniejsze niż DRS', () => {
    const s = new Screen(chase('manual'));
    s.until(() => drsOf(s.race).now);
    const e = { kind: 'retired', driverId: 'lem', corner: 'Ascari', reason: '', time: s.race.time, lead: 9 } as never;
    s.board.event(e, s.race, ME, code);
    expect(s.look()!.title).toBe('Wypadek: Ascari');
  });
  it('żółta flaga mówi, gdzie obowiązuje', () => {
    const { s, race, car } = crash('spa');
    s.until(() => race.officials.state.yellow.some((t) => t > race.time), 5);
    const view = yellowView(race, car.driverId)!;
    expect(view).toMatchObject({ who: car.driverId, corner: car.out!.corner });
  });
  it('Safety Car, który zjeżdżał przy następnym wypadku, nie „wyjeżdża”, tylko wróci', () => {
    const { race } = crash();
    const c = race.control!.state;
    Object.assign(c, { phase: 'sc' });
    Object.assign(c.safetyCar!, { pit: { ...c.safetyCar!.pit, phase: 'in' } });
    expect(controlView(race, ME)!.title).toBe('Safety Car wróci na tor');
  });
});
