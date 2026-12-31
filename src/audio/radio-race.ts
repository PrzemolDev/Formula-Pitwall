/**
 * Rozmowy w wyścigu, które wymagają pamięci: jak zmieniał się odstęp, kto kogo wyprzedził, kto zjechał i co z tego wyszło.
 * Klasa tylko czyta stan i podaje zdania do kolejki radia. Każde ma warunek sprawdzany jeszcze raz tuż przed odtworzeniem.
 * O rywalach mówi wyłącznie to, co widać z zewnątrz.
 */
import type { ExitSeen, RadioDetail } from '../app/radio-detail.ts';
import type { Surface, WeatherView } from '../app/weather-view.ts';
import type { RaceEvent } from '../sim/types.ts';
import type { LineId, RadioFacts } from './radio.ts';
import {
  before,
  calm,
  CHAT,
  clear,
  DANGER,
  moving,
  near,
  ORDER,
  PLACE,
  RIVAL,
  still,
  type Desk,
  type Extra,
  type Reply,
  type Valid,
} from './radio-when.ts';

/** Odstępy, które mają nagranie: wartość, dopuszczalna różnica i zdania o aucie z tyłu i z przodu (s). */
const GAPS = [
  [0.5, 0.12, 'za-05', 'do-05'],
  [1, 0.15, 'za-1', 'do-1'],
  [1.5, 0.17, 'za-15', 'do-15'],
  [2, 0.22, 'za-2', 'do-2'],
  [3, 0.35, 'za-3', 'do-3'],
  [5, 0.5, 'za-5', 'do-5'],
] as const satisfies ReadonlyArray<readonly [number, number, LineId, LineId]>;
/** W odpowiedzi na pytanie kierowcy wystarczy najbliższe zdanie, o ile różnica nie myli. */
const ASKED = 1.35;

/** Zdanie o odstępie, które mieści się w tolerancji, albo null: dokładną liczbę i tak widać na ekranie. */
export function gapLine(gap: number | null | undefined, behind: boolean, loose = 1): LineId | null {
  if (gap === null || gap === undefined) return null;
  const known = GAPS.filter(([value, off]) => Math.abs(gap - value) <= off * loose);
  const [best] = known.sort((a, b) => Math.abs(gap - a[0]) - Math.abs(gap - b[0]));
  return best ? best[behind ? 2 : 3] : null;
}

/** Zysk na okrążeniu (s), od którego można mówić, że ktoś jest szybszy, i do którego tempo jest takie samo. */
const FASTER = 0.12;
const SAME = 0.09;
/** Jaka część całej różnicy musi pochodzić z jednego sektora, żeby warto było go nazwać. */
const MAINLY = 0.55;
/** Rywal, który wyprzedził gracza nie dawniej niż tyle sekund temu, jest tym, któremu odebrano miejsce. */
const LATELY = 150;
/** Od tylu okrążeń różnicy komplet jest wyraźnie świeższy. */
const FRESHER = 5;
const SLICKS = 'SMH';
const wetWord = (s: Surface): boolean => s === 'damp' || s === 'wet' || s === 'flooded';
const SECTOR = ['s1', 's2', 's3'] as const;

interface Lap {
  readonly lap: number;
  readonly sectors: readonly [number, number, number];
  readonly time: number;
}

const NOTHING = {
  /** Od kiedy trwa coś, co musi się utrzymać (s). */
  held: { hot: 0, tow: 0, close: 0, faraway: 0, frontFight: 0, backFight: 0, good: 0, flat: 0 },
  stops: { asked: '', before: null as string | null, gained: false },
};

export class RaceTalk {
  private readonly desk: Desk;
  /** Kto na bieżącym okrążeniu jechał bez przeszkód i czyste okrążenia każdego auta. */
  private dirty = new Set<string>();
  private laps = new Map<string, Lap[]>();
  /** Ostatni odstęp, o którym gracz usłyszał, osobno do auta z przodu i z tyłu. */
  private told = { ahead: { id: '', gap: 99 }, behind: { id: '', gap: 99 } };
  private lostTo = new Map<string, number>();
  private hit = -Infinity;
  /** Kto jest bezpośrednio z przodu i od którego okrążenia gracz za nim jedzie. */
  private chase = { id: '', lap: 0 };
  private held = { ...NOTHING.held };
  private drs = { allowed: false, last: '', opened: false, since: -Infinity };
  private low = false;
  /** Komplet, o którym inżynier już mówił, i zdania, które padają raz na komplet. */
  private set = { id: -1, said: new Set<string>() };
  private heat = 0;
  /** Kto z sąsiadów zjechał i czyje zjazdy mogą zmienić kolejność. */
  private stops = { ...NOTHING.stops };
  private rivals = new Map<string, { ahead: boolean; time: number }>();
  /** Stan sprzed Safety Cara. */
  private flag = { ahead: null as number | null, behind: null as number | null, since: -1, compared: true };
  private sky: { view: WeatherView | null; wetSince: number; inter: boolean } = {
    view: null,
    wetSince: 0,
    inter: false,
  };
  private warned = false;
  private spun = false;
  private attacked = -Infinity;

  constructor(desk: Desk) {
    this.desk = desk;
  }

  reset(): void {
    this.dirty.clear();
    this.laps.clear();
    this.lostTo.clear();
    this.rivals.clear();
    this.told = { ahead: { id: '', gap: 99 }, behind: { id: '', gap: 99 } };
    this.hit = this.attacked = -Infinity;
    this.chase = { id: '', lap: 0 };
    this.held = { ...NOTHING.held };
    this.drs = { allowed: false, last: '', opened: false, since: -Infinity };
    this.low = this.warned = this.spun = false;
    this.set = { id: -1, said: new Set() };
    this.heat = 0;
    this.stops = { ...NOTHING.stops };
    this.flag = { ahead: null, behind: null, since: -1, compared: true };
    this.sky = { view: null, wetSince: 0, inter: false };
  }

  /** Powrót do trwającego wyścigu: to, co już obowiązuje, nie jest nowiną, a zaczęte okrążenie nie nadaje się do porównań. */
  resume({ detail, weather, wear = 1 }: RadioFacts): void {
    this.reset();
    if (!detail) return;
    this.drs.allowed = detail.drs.allowed;
    this.heat = detail.hot;
    const passed = [
      ...(wear < 0.72 ? ['zapas'] : []),
      ...(wear < 0.5 ? ['polowa'] : []),
      ...(wear < 0.29 ? ['koncza'] : []),
    ];
    this.set = { id: detail.set, said: new Set(passed) };
    this.sky.view = weather ?? null;
    this.sky.inter = Object.values(detail.field).some((c) => c.compound === 'I');
    for (const id of Object.keys(detail.field)) this.dirty.add(id);
  }

  /** Uwaga: czeka na dłuższą ciszę i pada tylko podczas spokojnej jazdy. */
  private chat(id: LineId, topic: string, rest: number, valid: Valid, x: Extra = {}): void {
    this.desk.add(id, { rank: CHAT, wait: 9, topic, rest, ...x, valid: (f) => calm(f) && valid(f) });
  }
  /** Raz na komplet opon. */
  private once(what: string): boolean {
    if (this.set.said.has(what)) return false;
    this.set.said.add(what);
    return true;
  }

  // ---- zdarzenia ----

  event(e: RaceEvent, f: RadioFacts): void {
    const { desk } = this;
    const mine = e.driverId === f.me;
    const { detail } = f;
    if ((e.kind === 'contact' || e.kind === 'wall') && (mine || e.rivalId === f.me)) this.hit = e.time;
    if (e.kind === 'attack' && !mine && e.rivalId === f.me) this.attacked = e.time;
    if (mine) {
      if (e.kind === 'boost')
        desk.add('k-boost', { rank: CHAT, full: true, now: true, wait: 1.5, topic: 'boost', rest: 200, valid: clear });
      if (e.kind === 'lockup' && (f.ahead ?? 9) < 0.9)
        this.chat('k-slizga', 'za rywalem', 280, (g) => (g.ahead ?? 9) < 1.2, { full: true, wait: 4 });
      if (e.kind === 'ruling' && e.reason.startsWith('warning')) this.warned = true;
      if (e.kind === 'pit-entry') this.stops.before = this.stops.asked = '';
      if (e.kind === 'pit-exit') this.stopped(f);
      return;
    }
    if (!detail) return;
    switch (e.kind) {
      case 'hazard': {
        const wreck = detail.wrecks.find((w) => w.driverId === e.driverId);
        if (!wreck || f.neutral) return;
        const there: Valid = (g) => moving(g) && !!g.detail?.wrecks.some((w) => w.driverId === e.driverId);
        // stojące na torze auto jest zagrożeniem, a stojące obok tylko wymaga uwagi
        if (wreck.onTrack)
          desk.add('bolid-na-torze', {
            ...{ rank: DANGER, wait: 5, topic: 'wrak', rest: 25, reply: 'k-widze-wrak', valid: there },
          });
        else
          desk.add('bolid-obok', {
            ...{ rank: ORDER, wait: 7, topic: 'wrak', rest: 25, reply: 'k-widze-wrak' },
            valid: (g) => there(g) && !g.neutral,
          });
        return;
      }
      case 'cleared':
        desk.add('wrak-usuniety', {
          ...{ rank: RIVAL, wait: 5, topic: 'sluzby', rest: 8 },
          valid: (g) => moving(g) && !g.inPit && !g.detail?.wrecks.length,
        });
        return;
      case 'retired':
        if (e.driverId === near(f, 1) || (f.ahead === null && before(f, e.driverId, f.me)))
          desk.add('rywal-odpadl', {
            ...{ rank: PLACE, wait: 12, topic: 'odpadl', rest: 10 },
            valid: (g) => moving(g) && !g.yellow && !!g.detail?.field[e.driverId]?.out && before(g, g.me, e.driverId),
          });
        return;
      case 'pit-entry':
        return this.pitted(e.driverId, f);
      case 'pit-exit':
        return this.returned(e.driverId, f, detail);
    }
  }

  /** Miejsce zdobyte na torze: zdanie, które pasuje do tego, jak do tego doszło. */
  gained(rival: string, f: RadioFacts): { readonly id: LineId; readonly reply?: Reply } {
    const lost = this.lostTo.get(rival);
    this.lostTo.delete(rival);
    if (lost !== undefined && f.time - lost < LATELY) return { id: 'odzyskane', reply: 'k-odzyskane' };
    if ((f.detail?.boosted ?? 99) < 7)
      return { id: 'boost-udany', reply: this.desk.next('k-dzieki-krotko', 'k-mam-go') };
    if (this.chase.lap >= 3) return { id: 'k-przeszedlem' };
    const clean = f.time - this.hit > 20;
    const ids: [LineId, ...LineId[]] = ['przed-nim-1', 'przed-nim-2', 'przed-nim-3', 'przed-nim-5'];
    const id = this.desk.next(...ids);
    return { id: id === 'przed-nim-3' && clean && this.desk.often('czysty', 2) ? 'przed-nim-4' : id };
  }
  lost(rival: string, f: RadioFacts): void {
    this.lostTo.set(rival, f.time);
  }

  /** Sąsiad zjechał do alei: to widać na ekranie i z auta. */
  private pitted(id: string, f: RadioFacts): void {
    const { desk } = this;
    if (f.neutral || f.inPit || f.finished || f.lap >= f.laps) return;
    const ahead = before(f, id, f.me);
    this.rivals.set(id, { ahead, time: f.time });
    const inside: Valid = (g) => clear(g) && !g.inPit && g.detail?.field[id]?.pit === true;
    const place = f.order.indexOf(f.me);
    const spot = f.order.indexOf(id);
    if (spot === place - 1)
      desk.add('przed-zjechal', {
        ...{ wait: 9, topic: 'rywal zjechal', rest: 20, reply: 'k-widze-zjechal' },
        // gdy rada mówi więcej (wolny tor i zapas opon), wystarczy ona sama
        valid: (g) => inside(g) && g.tip?.id !== 'rival-in' && g.tip?.id !== 'leader-in',
      });
    else if (spot === place + 1 && (f.detail?.gaps[place] ?? this.told.behind.gap) < 4) {
      const stop = f.detail?.window() ?? null;
      desk.add(stop && !f.box ? 'podcina-1' : 'podcina-2', {
        ...{ wait: 9, topic: 'rywal zjechal', rest: 20, reply: 'k-widze-zjechal', valid: inside },
      });
    }
  }

  /** Rywal wrócił na tor: na jakich oponach i kto na tym zyskał. */
  private returned(id: string, f: RadioFacts, { field }: RadioDetail): void {
    const was = this.rivals.get(id);
    const seen = field[id];
    if (!was || !seen || f.inPit) return;
    // auto z tyłu zostaje w pamięci do własnego postoju: dopiero wtedy wiadomo, kto wygrał podcięcie
    if (was.ahead) this.rivals.delete(id);
    const fresh: Valid = (g) => clear(g) && !g.inPit && g.time - f.time < 20;
    // gracz zjechał wcześniej i dzięki temu wyprzedził auto, które było przed nim
    if (was.ahead && this.stops.before === id && before(f, f.me, id)) {
      this.stops.gained = true;
      this.desk.add('podciecie-tak', {
        ...{ rank: PLACE, wait: 10, topic: 'podciecie', rest: 30, reply: 'k-podciecie' },
        valid: (g) => fresh(g) && before(g, g.me, id),
      });
      return;
    }
    const compound = seen.compound === 'S' ? 'rywal-miekkie' : seen.compound === 'H' ? 'rywal-twarde' : null;
    if (compound && Math.abs(f.order.indexOf(id) - f.order.indexOf(f.me)) <= 2)
      this.chat(compound, 'opony rywala', 60, fresh, { wait: 14 });
  }

  /** Własny postój: jak poszło mechanikom i czy ktoś zyskał na wcześniejszym zjeździe. */
  private stopped(f: RadioFacts): void {
    const { desk } = this;
    const stop = f.detail?.stop;
    const out: Valid = (g) => clear(g) && !g.inPit;
    // auto, które zjechało wcześniej, a teraz jest z przodu, choć przed postojem jechało z tyłu
    const passed = [...this.rivals].find(([id, r]) => !r.ahead && f.time - r.time < 150 && before(f, id, f.me));
    // komu z przodu gracz może teraz zagrozić świeżymi oponami
    this.stops.before = [near(f, 1), near(f, 2)].find((id) => id && !this.rivals.has(id)) ?? null;
    if (passed) {
      this.rivals.delete(passed[0]);
      desk.add('podciecie-nie', {
        ...{ rank: PLACE, wait: 14, topic: 'podciecie', rest: 30, reply: 'k-nic-straconego' },
        valid: (g) => out(g) && before(g, passed[0], g.me),
      });
    }
    if (!stop || f.neutral) return;
    if (stop.retry || stop.slower > 0.6 || stop.waited > 1.5)
      desk.add('postoj-wolny', { wait: 14, topic: 'postoj', rest: 30, reply: 'k-odrobimy', valid: out });
    else if (stop.slower < -0.12)
      desk.add('postoj-szybki', { wait: 14, topic: 'postoj', rest: 30, reply: 'k-dobry-postoj', valid: out });
  }

  // ---- każda chwila ----

  /** Pamięć okrążeń działa cały czas, a zdania padają dopiero po starcie. */
  watch(f: RadioFacts, last: RadioFacts, step: number): void {
    const { detail } = f;
    if (!detail) return;
    this.record(f, last, detail);
    this.flags(f, last, detail);
    this.weather(f, last);
    if (f.trouble && !f.burst) this.spun ||= true;
    else if (this.spun) {
      this.spun = false;
      this.desk.add('opanowane', {
        ...{ rank: RIVAL, wait: 6, topic: 'opanowane', rest: 60, reply: 'k-pod-kontrola' },
        valid: (g) => moving(g) && !g.neutral && !g.yellow && !g.burst,
      });
    }
    this.tyres(f, detail, step);
    if (!calm(f) || f.time < 20) return;
    this.wing(f, detail);
    this.battle(f, last, detail, step);
    if (f.lap > last.lap && last.lap > 0) this.line(f, detail);
    this.leading(f, last, detail);
    this.box(f, detail);
  }

  /** Okrążenie nadaje się do porównań tylko wtedy, gdy w całości przebiegło bez postoju, flagi i kłopotów. */
  private record(f: RadioFacts, last: RadioFacts, { field, sector }: RadioDetail): void {
    for (const [id, now] of Object.entries(field)) {
      const old = last.detail?.field[id];
      const bad = now.pit || now.out || now.trouble || f.neutral === true || f.yellow;
      if (old && now.lap > old.lap) {
        const lap = old.lap;
        const [a, b, c] = [0, 1, 2].map((k) => (lap > 0 ? sector(id, lap, k) : null));
        const list = this.laps.get(id) ?? [];
        // pierwsze okrążenie zaczyna się z pól startowych, więc nie porównuje się z niczym
        if (lap > 1 && !this.dirty.has(id) && a != null && b != null && c != null)
          list.push({ lap, sectors: [a, b, c], time: a + b + c });
        this.laps.set(id, list.slice(-4));
        this.dirty.delete(id);
      }
      if (bad) this.dirty.add(id);
    }
  }

  /** O ile gracz był szybszy od rywala w każdym sektorze na dwóch ostatnich okrążeniach albo null, gdy nie da się porównać. */
  private compare(
    rival: string,
    f: RadioFacts,
  ): { readonly laps: readonly number[]; readonly sectors: number[] } | null {
    const pairs = [f.lap - 2, f.lap - 1].map((lap) =>
      [f.me, rival].map((id) => this.laps.get(id)?.find((l) => l.lap === lap)),
    );
    const good = pairs.flatMap(([a, b]) => (a && b ? [[a, b] as const] : []));
    if (good.length < 2) return null;
    return {
      laps: good.map(([a, b]) => b.time - a.time),
      sectors: [0, 1, 2].map((k) => good.reduce((sum, [a, b]) => sum + b.sectors[k]! - a.sectors[k]!, 0)),
    };
  }

  /** Raz na okrążenie, na linii mety: najciekawsza prawda o tempie. Jedna, więc reszta poczeka albo nie padnie wcale. */
  private line(f: RadioFacts, detail: RadioDetail): void {
    const { desk } = this;
    const { me, ahead, behind, lap } = f;
    const [front, back] = [near(f, 1), near(f, -1)];
    if (this.chase.id !== front) this.chase = { id: front, lap: 0 };
    else if (ahead !== null && ahead < 1.6) this.chase.lap++;
    else this.chase.lap = 0;
    if (lap >= f.laps - 1) return;
    const thisLap: Valid = (g) => g.lap === lap;
    const mine = this.laps.get(me) ?? [];
    const now = mine.at(-1)?.lap === lap - 1 ? mine.at(-1)! : null;
    const others = Object.entries(detail.field).flatMap(([id, c]) => (id !== me && c.best !== null ? [c.best] : []));
    const good = this.desk.next('k-dobre-tempo', 'k-dzieki-krotko');
    if (now && lap > 3 && detail.best !== null && now.time <= detail.best + 0.01) {
      // to samo okrążenie może być najlepsze w wyścigu albo tylko własne
      if (others.length > 0 && now.time < Math.min(...others))
        return desk.add('rekord-wyscigu', { wait: 6, topic: 'rekord', rest: 170, reply: good, valid: calm });
      if (desk.often('rekord', 2)) return this.chat('rekord-wlasny', 'rekord', 240, thisLap, { reply: good });
    }
    const versus = front && ahead !== null && ahead < 8 ? this.compare(front, f) : null;
    if (versus && ahead! > 0.9 && versus.laps.every((d) => d > FASTER)) {
      const k = this.main(versus.sectors);
      const id = k === null ? 'doganiasz-2' : (`doganiasz-${SECTOR[k]!}` as const);
      const reply = k === null ? 'k-zblizam' : 'k-tam-czuje';
      return this.chat(id, 'tempo z przodu', 130, still(front, 1, 9), { reply });
    }
    const chased = back && behind !== null && behind < 5 ? this.compare(back, f) : null;
    if (chased && behind! > 0.7 && chased.laps.every((d) => d < -FASTER))
      return this.chat('odrabia', 'tempo z tyłu', 130, still(back, -1, 6), { reply: 'k-pilnuje' });
    if (this.chase.lap >= 3)
      return this.chat('dlugo-za-nim', 'za rywalem', 300, still(front, 1, 2), {
        reply: desk.next('k-szukam', 'k-czekam-blad', 'k-nie-zblizam'),
      });
    if (versus && versus.laps.every((d) => d < -FASTER)) {
      const k = this.main(versus.sectors.map((s) => -s));
      if (k !== null)
        return this.chat(`tracisz-${SECTOR[k]!}` as const, 'tempo z przodu', 130, still(front, 1, 9), {
          reply: desk.next('k-popracuje', 'k-nie-zblizam'),
        });
    }
    if (versus && ahead! > 1 && versus.laps.every((d) => Math.abs(d) < SAME))
      return this.chat('rowne-tempo', 'tempo z przodu', 170, still(front, 1, 9));
    const three = mine.slice(-3);
    if (now && three.length === 3 && three[0]!.lap === lap - 3) {
      const times = three.map((l) => l.time);
      if (Math.max(...times) - Math.min(...times) < 0.15)
        return this.chat('rowne-okrazenia', 'rowno', 300, thisLap, { reply: good });
    }
    const alone: Valid = (g) => (g.ahead ?? 99) > 4.5 && (g.behind ?? 99) > 4.5;
    if (alone(f) && front && back && f.time > 90) return this.chat('pusto', 'pusto', 400, alone, { reply: 'k-swoje' });
    if (this.gap(f)) return;
    this.question(f, detail);
  }

  /** Sektor, z którego pochodzi większość różnicy, albo null. */
  private main(sectors: readonly number[]): number | null {
    const all = sectors.reduce((a, b) => a + b, 0);
    const k = sectors.indexOf(Math.max(...sectors));
    return sectors[k]! > 0.12 && sectors[k]! >= all * MAINLY ? k : null;
  }

  /** Odstęp słowami: tylko gdy wyraźnie się zmienił albo dotyczy kogoś innego niż ostatnio. */
  private gap(f: RadioFacts): boolean {
    const sides = [
      { behind: true, gap: f.behind, id: near(f, -1), old: this.told.behind },
      { behind: false, gap: f.ahead, id: near(f, 1), old: this.told.ahead },
    ].sort((a, b) => (a.gap ?? 99) - (b.gap ?? 99));
    for (const { behind, gap, id, old } of sides) {
      const line = gapLine(gap, behind);
      if (!line || (old.id === id && Math.abs(old.gap - gap!) < 0.45)) continue;
      const now = (g: RadioFacts): number | null => (behind ? g.behind : g.ahead);
      this.told[behind ? 'behind' : 'ahead'] = { id, gap: gap! };
      this.chat(line, behind ? 'odstep z tylu' : 'odstep z przodu', 100, (g) => {
        // zanim radio się zwolni, odstęp może być już inny
        return near(g, behind ? -1 : 1) === id && gapLine(now(g), behind, 1.2) === line;
      });
      return true;
    }
    return false;
  }

  /** Pełne rozmowy: kierowca pyta, a inżynier odpowiada tym, co jest prawdą w chwili odpowiedzi. */
  private question(f: RadioFacts, detail: RadioDetail): void {
    const ask = (id: LineId, topic: string, reply: (g: RadioFacts) => LineId | null): boolean => {
      if (!reply(f)) return false;
      this.chat(id, topic, 260, (g) => reply(g) !== null, { full: true, reply });
      return true;
    };
    const far = (g: RadioFacts): LineId | null => gapLine(g.ahead, false, ASKED);
    const back = (g: RadioFacts): LineId | null => gapLine(g.behind, true, ASKED);
    const rubber = (g: RadioFacts): LineId | null => this.rubber(g);
    const turn = this.desk.often('pytanie', 2);
    if (turn && ask('k-co-z-oponami', 'pytanie o opony', rubber)) return;
    if ((f.behind ?? 99) < (f.ahead ?? 99) && ask('k-ile-za-mna', 'odstep z tylu', back)) return;
    if (ask('k-ile-przede-mna', 'odstep z przodu', far)) return;
    if (!f.box && detail.window() && f.laps - f.lap > 2)
      this.exitQuestion((g) => !g.box && (g.detail?.window() ?? null) !== null);
  }
  private exitQuestion(valid: Valid): void {
    const reply = (g: RadioFacts): LineId | null => exitLine(g.detail?.exit() ?? null);
    this.chat('k-jak-wyjazd', 'wyjazd', 260, (g) => valid(g) && reply(g) !== null, { full: true, reply });
  }

  /** Stan opon jednym zdaniem: najpierw to, co przeszkadza w jeździe. */
  private rubber({ detail, wear = 1, heat = 0 }: RadioFacts): LineId | null {
    if (!detail) return null;
    if (this.heat > 1 && detail.hot > 0) return 'opony-gorace';
    if (heat < 0) return null;
    if (detail.age > 2 && detail.reaches()) return 'opony-do-mety';
    if (wear > 0.7) return 'opony-zapas';
    return wear < 0.5 && wear > 0.3 ? 'opony-ponizej' : wear <= 0.3 ? 'opony-koncza' : null;
  }

  // ---- walka, DRS i Boost ----

  /** DRS: tylko ważna zmiana, a nie każda strefa na każdym okrążeniu. */
  private wing(f: RadioFacts, { drs, field }: RadioDetail): void {
    const { desk } = this;
    const own = this.drs;
    if (drs.allowed && !own.allowed && !drs.wet && !f.rain) {
      this.drs.since = f.time;
      const yes: Valid = (g) => calm(g) && g.detail?.drs.allowed === true && !g.detail.drs.open;
      desk.add(desk.next('drs-tak-1', 'drs-tak-2'), {
        rank: ORDER,
        wait: 8,
        topic: 'pogoda drs',
        rest: 60,
        valid: yes,
      });
    }
    own.allowed = drs.allowed;
    const id = near(f, -1);
    const back = field[id];
    if (back?.drsOpen && (f.behind ?? 9) < 1.1)
      desk.add(desk.next('drs-rywal-1', 'drs-rywal-2'), {
        ...{ now: true, wait: 0.6, topic: 'drs rywala', rest: 240 },
        valid: (g) => clear(g) && g.detail?.field[id]?.drsOpen === true && (g.behind ?? 9) < 1.2,
      });
    // zaraz po wiadomości, że DRS jest dozwolony, samo otwarcie nie jest już nowiną
    if (drs.open && !own.opened && f.time - own.since > 40) {
      own.opened = true;
      const open: Valid = (g) => clear(g) && g.detail?.drs.open === true;
      const attack = (f.ahead ?? 9) < 0.7;
      desk.add(attack ? 'k-mam-drs' : 'drs-otwarte', {
        ...{ now: true, wait: 0.6, topic: 'drs otwarte', rest: 300, valid: open },
      });
    } else if (!drs.open) own.opened = false;
    if (!drs.zone || !drs.allowed) return;
    // wynik pomiaru: zgoda po serii odmów albo odmowa o włos
    const result = drs.granted ? 'zgoda' : drs.gap !== null && drs.gap < 1.3 ? 'blisko' : 'daleko';
    if (result === own.last) return;
    const first = own.last !== '';
    own.last = result;
    if (result === 'zgoda' && first && !drs.open)
      desk.add(desk.next('drs-masz-1', 'drs-masz-2'), {
        ...{ now: true, wait: 1.5, topic: 'drs zgoda', rest: 280 },
        valid: (g) => clear(g) && g.detail?.drs.granted === true && !g.detail.drs.open,
      });
    else if (result === 'blisko')
      desk.add('drs-brak', {
        ...{ wait: 4, topic: 'drs brak', rest: 280 },
        valid: (g) => calm(g) && !g.detail?.drs.granted && (g.ahead ?? 9) < 1.6,
      });
  }

  private battle(f: RadioFacts, last: RadioFacts, detail: RadioDetail, step: number): void {
    const { desk, held } = this;
    const { ahead, behind, order, me } = f;
    const { energy, gaps } = detail;
    const place = order.indexOf(me);
    const count = (what: keyof typeof held, on: boolean): number => (held[what] = on ? held[what] + step : 0);
    // cień: kilka sekund tuż za rywalem, a nie przelotne zbliżenie w zakręcie
    if (count('tow', ahead !== null && ahead < 0.75 && ahead > 0.2 && !detail.drs.open) > 5) {
      const close = still(near(f, 1), 1, 0.9);
      if (desk.often('cien', 3)) this.chat('k-cien', 'cien', 240, close, { full: true, wait: 4 });
      else this.chat(desk.next('cien-1', 'cien-2'), 'cien', 240, close, { wait: 4 });
      held.tow = -60;
    }
    if (energy < 0.35) this.low = true;
    if (energy > 0.97 && this.low && detail.boostReady) {
      this.low = false;
      const full: Valid = (g) => (g.detail?.energy ?? 0) > 0.9 && g.detail?.boostReady === true;
      if ((ahead ?? 9) < 1.5) this.chat('boost-pelny', 'bateria', 200, full);
    }
    if (energy > 0.6 && detail.boostReady && count('close', behind !== null && behind < 0.7) > 6) {
      this.chat('boost-obrona', 'bateria', 200, (g) => still(near(f, -1), -1, 1)(g) && (g.detail?.energy ?? 0) > 0.55);
      held.close = -60;
    }
    if (energy < 0.06 && (last.detail?.energy ?? 0) >= 0.06) {
      const empty: Valid = (g) => (g.detail?.energy ?? 1) < 0.12;
      this.chat(desk.mode === 'full' ? 'k-bateria' : 'boost-pusto', 'bateria', 200, empty, {
        ...{ wait: 4, reply: (g: RadioFacts) => (empty(g) ? 'boost-pusto' : null) },
      });
    }
    // rywale zajęci sobą: z tyłu to chwila oddechu, a z przodu okazja
    const pair = (k: number): boolean => (gaps[k] ?? 9) < 0.5;
    const rear: Valid = (g) => (g.behind ?? 0) > 1.4 && (g.detail?.gaps[g.order.indexOf(g.me) + 1] ?? 9) < 0.8;
    if (count('backFight', behind !== null && behind > 1.6 && behind < 6 && pair(place + 1)) > 5)
      this.chat('walcza-za', 'walcza za', 260, rear);
    const fore: Valid = (g) => (g.ahead ?? 9) < 3.5 && (g.detail?.gaps[g.order.indexOf(g.me) - 2] ?? 9) < 0.8;
    if (count('frontFight', place > 1 && ahead !== null && ahead > 0.8 && ahead < 3 && pair(place - 2)) > 4)
      this.chat('walcza-przed', 'walcza przed', 260, fore);
    // ostatnie spojrzenie: gracz wyrwał się z zasięgu DRS
    if (behind !== null && behind < 0.95) held.flat = Math.max(0, held.flat) + step;
    else if (held.flat > 15 && behind !== null && behind > 1.15) {
      held.flat = 0;
      if (detail.drs.allowed)
        this.chat('drs-uciekles', 'uciekasz', 140, (g) => (g.behind ?? 0) > 1.1 && (g.behind ?? 9) < 2.5, {
          ...{ rank: RIVAL, wait: 6, reply: 'k-uciekam' },
        });
    }
  }

  /** Prowadzenie zdobyte dzięki zjazdom innych: to nie to samo co wyprzedzenie. */
  private leading({ order, me }: RadioFacts, last: RadioFacts, { field }: RadioDetail): void {
    if (order[0] !== me || last.order[0] === me) return;
    const front = last.order.slice(0, last.order.indexOf(me));
    const stopped = Object.entries(field).filter(([id, c]) => id !== me && c.stops + Number(c.pit) > 0).length;
    if (front.length > 0 && front.every((id) => field[id]?.pit || (field[id]?.age ?? 9) < 1) && stopped > 1)
      this.desk.add('rywale-zjechali', {
        ...{ wait: 8, topic: 'zysk', rest: 8, valid: (g) => calm(g) && g.order[0] === me },
      });
  }

  // ---- opony i postój ----

  private tyres(f: RadioFacts, detail: RadioDetail, step: number): void {
    const { desk, held } = this;
    const { wear = 1, heat = 0 } = f;
    if (this.set.id !== detail.set) {
      this.set = { id: detail.set, said: new Set() };
      this.heat = detail.hot;
      held.good = held.hot = 0;
    }
    // w zakrętach temperatura skacze o kilkanaście stopni, więc liczy się średnia
    this.heat += (detail.hot - this.heat) * Math.min(1, step / 20);
    if (!calm(f) || f.time < 15 || f.rain) return;
    const slick = SLICKS.includes(detail.compound);
    if (heat < -3 && detail.age < 1.5 && detail.stop) {
      if (this.once('zimne'))
        this.chat('k-nie-trzymaja', 'opony temperatura', 0, (g) => (g.heat ?? 0) < 0, { full: true, wait: 6 });
      held.good = 0;
    } else held.good = heat > 2 ? held.good + step : 0;
    if (held.good > 4 && detail.age < 2.5 && detail.stop && slick && this.once('gotowe'))
      desk.add('opony-gotowe', {
        ...{
          wait: 8,
          topic: 'opony temperatura',
          valid: (g) => calm(g) && (g.heat ?? 0) > 0 && (g.detail?.hot ?? 9) < 0,
        },
      });
    held.hot = this.heat > 1.5 ? held.hot + step : 0;
    if (held.hot > 8 && f.tip?.id !== 'cool') {
      const hot: Valid = (g) => this.heat > 0.5 && g.tip?.id !== 'cool';
      const line = (g: RadioFacts): LineId | null => (hot(g) ? 'opony-gorace' : null);
      if (desk.mode === 'full') this.chat('k-za-gorace', 'przegrzane', 260, hot, { reply: line });
      else this.chat('opony-gorace', 'przegrzane', 260, hot);
      held.hot = -30;
    }
    if (detail.age < 1.5) return;
    if (wear < 0.72 && detail.age >= 4 && this.once('zapas'))
      this.chat('opony-zapas', 'stan opon', 90, (g) => (g.wear ?? 0) > 0.65, { reply: 'k-trzymaja' });
    if (wear < 0.5 && this.once('polowa')) {
      const drift = detail.drift();
      if (!detail.reaches())
        this.chat(drift === 0 ? 'opony-polowa' : 'opony-ponizej', 'stan opon', 60, (g) => (g.wear ?? 1) > 0.4, {
          wait: 14,
        });
    }
    if (wear < 0.29 && this.once('koncza') && !f.box && !detail.reaches()) {
      const end: Valid = (g) => !g.box && (g.wear ?? 1) > 0.21;
      const line = (g: RadioFacts): LineId | null => (end(g) ? 'opony-koncza' : null);
      if (desk.mode === 'full') this.chat('k-koncza-sie', 'stan opon', 60, end, { wait: 14, reply: line });
      else this.chat('opony-koncza', 'stan opon', 60, end, { wait: 14 });
    }
  }

  /** Okno na postój, zużycie inne niż w planie i to, na czym jadą sąsiedzi. Prognozy liczą się raz na okrążenie. */
  private asked = -1;
  private box(f: RadioFacts, detail: RadioDetail): void {
    const { desk } = this;
    // po przyjętym wezwaniu: gdzie gracz wróci na tor. Decyzja już zapadła, więc to tylko wiadomość
    if (f.box && !f.box.penalty && f.box.lap === f.lap) {
      const call = `${f.box.lap}${f.box.compound}`;
      if (this.stops.asked !== call) {
        this.stops.asked = call;
        const line = exitLine(detail.exit());
        if (line)
          desk.add(line, {
            ...{ rank: RIVAL, wait: 25, topic: 'wyjazd', rest: 30 },
            ...(line === 'wyjazd-czysto' && { reply: 'k-pytam-plan' as const }),
            valid: (g) => clear(g) && !g.inPit && !!g.box && exitLine(g.detail?.exit() ?? null) === line,
          });
      }
    }
    if (this.asked === f.lap || f.lap < 2 || f.lap >= f.laps) return;
    this.asked = f.lap;
    const { set } = this;
    const drift = detail.drift();
    if (drift !== 0 && this.once('zuzycie'))
      desk.add(drift > 0 ? 'trzymaja-dluzej' : 'zuzycie-szybsze', {
        ...{ rank: RIVAL, wait: 12, topic: 'stan opon', valid: (g) => calm(g) && !g.box && g.detail?.set === set.id },
        ...(drift > 0 && { reply: 'k-trzymaja' as const }),
      });
    const window = f.box ? null : detail.window();
    if (window) {
      const [from, to] = window;
      const free: Valid = (g) => calm(g) && !g.box && !g.tip;
      if (f.lap >= from && f.lap <= to && to > from && this.once('okno'))
        desk.add('okno', { rank: RIVAL, wait: 14, topic: 'okno', valid: free });
      else if (f.lap === from - 1 && f.lap > 2 && this.once('okno-blisko'))
        this.chat('okno-blisko', 'okno', 30, (g) => !g.box && !g.tip, { wait: 14 });
    }
    this.compounds(f, detail);
  }

  private compounds(f: RadioFacts, { field, age }: RadioDetail): void {
    if (f.weather || f.lap < 4) return;
    const [front, back] = [near(f, 1), near(f, -1)];
    const mine = `${this.set.id}`;
    const newer = back ? age - field[back]!.age : 0;
    const older = front ? field[front]!.age - age : 0;
    if (newer >= FRESHER && (f.behind ?? 9) < 3 && this.once(`swieze ${mine} ${back}`))
      this.chat('swieze-za', 'opony rywala', 90, still(back, -1, 4), { reply: 'k-pilnuje', wait: 14 });
    else if (older >= FRESHER && (f.ahead ?? 9) < 3 && this.once(`stare ${mine} ${front}`))
      this.chat('stare-przed', 'opony rywala', 90, still(front, 1, 4), { reply: 'k-nie-odpuszcze', wait: 14 });
  }

  // ---- flagi i uszkodzenia ----

  private flags(f: RadioFacts, last: RadioFacts, { wrecks, field }: RadioDetail): void {
    const { desk, flag } = this;
    if (f.neutral && !last.neutral) {
      const place = last.order.indexOf(last.me);
      Object.assign(flag, { since: f.time, compared: false });
      flag.ahead = place > 0 ? last.ahead : null;
      flag.behind = last.behind;
    }
    if (!f.neutral) flag.since = -1;
    const slow: Valid = (g) => moving(g) && !g.inPit && !!(g.neutral || g.yellow);
    const work = wrecks.some(
      (w) => w.working && !last.detail?.wrecks.some((o) => o.driverId === w.driverId && o.working),
    );
    if (work && (f.neutral || f.yellow))
      desk.add('sluzby', {
        ...{ rank: RIVAL, wait: 9, topic: 'sluzby', rest: 45 },
        valid: (g) => slow(g) && !!g.detail?.wrecks.some((w) => w.working),
      });
    const waiting = flag.since >= 0 && f.time - flag.since > 55 && !!f.escort && !f.escort.away;
    if (waiting && wrecks.some((w) => w.working))
      desk.add('czekamy', {
        ...{ rank: CHAT, wait: 8, topic: 'czekamy', rest: 90 },
        valid: (g) => !!g.neutral && !g.inPit && moving(g) && !!g.detail?.wrecks.some((w) => w.working),
      });
    // kolejka jest już zebrana: wtedy widać, komu Safety Car zabrał przewagę
    if (!flag.compared && f.escort?.place === 'in' && f.time - flag.since > 12) {
      flag.compared = true;
      const queue: Valid = (g) => !!g.neutral && g.escort?.place === 'in' && !g.escort.away && moving(g) && !g.inPit;
      const wide = (g: number | null): boolean => g !== null && g > 4;
      if (f.order[0] === f.me && wide(flag.behind) && (f.behind ?? 9) < 2.5)
        desk.add('sc-strata', { wait: 14, topic: 'sc bilans', rest: 60, reply: 'k-szkoda-przewagi', valid: queue });
      else if (wide(flag.ahead) && (f.ahead ?? 9) < 2.5 && !field[near(f, 1)]?.pit)
        desk.add('sc-zysk', { wait: 14, topic: 'sc bilans', rest: 60, reply: 'k-dobrze-wyszlo', valid: queue });
    }
    // wezwanie pod Safety Carem: mechanicy wiedzą. Zdanie pada dopiero po decyzji gracza
    if (f.neutral && f.box && !last.box && !f.box.penalty)
      desk.add('sc-mechanicy', {
        ...{ wait: 12, topic: 'mechanicy', rest: 40, valid: (g) => !!g.neutral && !!g.box && !g.inPit },
      });
    if (f.hurt?.planned && last.hurt && !last.hurt.planned && !f.inPit)
      desk.add('szkoda-postoj', {
        ...{ rank: RIVAL, wait: 10, topic: 'szkoda plan', rest: 60 },
        valid: (g) => moving(g) && !g.inPit && g.hurt?.planned === true,
      });
    if (this.warned && f.lap > last.lap && calm(f)) {
      this.warned = false;
      this.chat('kara-ostroznie', 'ostroznie', 300, (g) => !g.pending && g.penalty === f.penalty);
    }
  }

  // ---- pogoda ----

  /** Zmiany, które widać na torze. O tym, jakie opony założyć, mówi osobna rada. */
  private weather(f: RadioFacts, last: RadioFacts): void {
    const { desk, sky } = this;
    const { weather: now, detail } = f;
    const old = sky.view;
    if (!now || !detail) return;
    if (now !== old) sky.view = now;
    if (!old || now === old || f.toStart > 0 || f.time < 12) return;
    const say = (id: LineId, topic: string, rest: number, valid: (w: WeatherView) => boolean, x: Extra = {}): void =>
      desk.add(id, {
        ...{ rank: RIVAL, wait: 10, topic, rest, ...x },
        valid: (g) => moving(g) && !g.inPit && !g.yellow && !!g.weather && !g.weather.advice && valid(g.weather),
      });
    const LEVELS = ['none', 'drizzle', 'rain', 'storm'];
    const level = (w: WeatherView): number => Math.max(0, LEVELS.indexOf(w.falling));
    const [was, is] = [level(old), level(now)];
    const damp = now.sectors.filter(wetWord).length;
    if (is > was && was > 0)
      say('pada-mocniej', 'deszcz', 90, (w) => level(w) >= is, { reply: desk.next('k-plywa', 'k-uwazam') });
    else if (is < was && is > 0) say('deszcz-slabnie', 'deszcz', 90, (w) => level(w) <= is && level(w) > 0);
    else if (is === 0 && was > 0 && damp > 0) say('przestalo', 'deszcz', 60, (w) => level(w) === 0);
    if (now.surface === 'flooded' && old.surface !== 'flooded')
      desk.add(desk.next('k-stoi-woda', 'k-leje'), {
        ...{ rank: CHAT, full: true, wait: 6, topic: 'woda na torze', rest: 200 },
        valid: (g) => moving(g) && g.weather?.surface === 'flooded' && level(g.weather) > 0,
      });
    if (damp === 3 && !old.sectors.every(wetWord))
      say('caly-mokry', 'nawierzchnia', 150, (w) => w.sectors.every(wetWord), { reply: 'k-coraz-mokro' });
    else if (now.surface === 'line' && old.surface !== 'line' && wetWord(old.surface))
      say('sucha-linia', 'nawierzchnia', 200, (w) => w.surface === 'line', { reply: 'k-lepsza' });
    else if (is === 0 && damp > 0) {
      const k = now.sectors.findIndex((s, i) => !wetWord(s) && wetWord(old.sectors[i]!));
      const id = (['schnie-1', 'schnie-2', 'schnie-3'] as const)[k];
      if (id) say(id, 'nawierzchnia', 60, (w) => !wetWord(w.sectors[k]!) && w.sectors.some(wetWord));
    }
    const slick = SLICKS.includes(detail.compound);
    sky.wetSince = !slick && damp > 1 && !now.advice && detail.age > 0.4 ? sky.wetSince + 1 : 0;
    // pogoda odświeża się co pół sekundy, więc to kilka sekund bez rady o zmianie
    if (sky.wetSince === 16 && detail.stop && this.once('dobre'))
      say('dobre-opony', 'opony na deszcz', 200, () => true, { reply: 'k-dobry-wybor' });
    const front = near(f, 1);
    if (!slick && damp > 1 && (f.ahead ?? 9) < 4 && SLICKS.includes(detail.field[front]?.compound ?? 'I'))
      if (this.once(`slicki ${front}`))
        desk.add('rywal-slicki', {
          ...{ wait: 10, topic: 'opony rywala', rest: 60 },
          valid: (g) => still(front, 1, 5)(g) && SLICKS.includes(g.detail?.field[front]?.compound ?? 'I'),
        });
    const inter = Object.entries(detail.field).some(([id, c]) => id !== f.me && c.compound === 'I' && !c.pit);
    if (inter && !sky.inter && slick && last.detail && f.time > 30)
      desk.add('rywal-przejsciowki', { rank: RIVAL, wait: 10, topic: 'opony rywala', rest: 60, valid: moving });
    sky.inter ||= inter;
    if (is === 0 && damp === 0 && !now.ahead.length && old.ahead.length > 0)
      desk.add('radar-czysty', {
        ...{ rank: CHAT, wait: 12, topic: 'radar', rest: 300 },
        valid: (g) => calm(g) && !!g.weather && !g.weather.ahead.length && !g.weather.advice,
      });
  }

  // ---- końcówka i wynik ----

  /** Własny postój dał pozycję: tylko wtedy kierowca może za niego dziękować. */
  get helped(): boolean {
    return this.stops.gained;
  }
  /** Rywal atakował gracza na ostatnich metrach. */
  defended(time: number): boolean {
    return time - this.attacked < 25;
  }
}

const EXITS: Readonly<Record<ExitSeen, LineId>> = {
  clear: 'wyjazd-czysto',
  crowd: 'wyjazd-ruch',
  behind: 'wyjazd-za-kims',
  ahead: 'wyjazd-przed-kims',
};
const exitLine = (seen: ExitSeen | null): LineId | null => seen && EXITS[seen];
