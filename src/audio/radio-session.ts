/**
 * Rozmowy w treningu i kwalifikacjach. O okrążeniu inżynier mówi to, co zapisała symulacja: ruch, błąd, flagę i czystość.
 * Na okrążeniu pomiarowym milczy poza zagrożeniem i krótką wiadomością o dobrym sektorze, a wynik podaje dopiero wtedy,
 * gdy jest pewny. W sesji z jednym okrążeniem nigdy nie obiecuje następnej próby.
 */
import type { RunDetail } from '../app/radio-detail.ts';
import type { Attempt } from '../rules/qualifying.ts';
import type { RaceEvent } from '../sim/types.ts';
import { isClean, type PracticeLap } from '../weekend/practice.ts';
import type { LineId, RadioFacts } from './radio.ts';
import { CHAT, DANGER, ORDER, RIVAL, type Desk, type Extra, type Valid } from './radio-when.ts';

/** Zysk (s), od którego sektor jest dobry, i strata, od której warto nazwać sektor. */
const BETTER = 0.04;
const LOSES = 0.15;
/** Przerwa między ocenami zepsutych okrążeń w treningu, w sekundach. */
const SPOILT_REST = 240;
/** Zapas i brak do awansu (s), które są naprawdę małe. */
const EDGE = 0.15;
/** Tyle sekund auto czeka w garażu, zanim inżynier powie dlaczego. */
const WAITS = 3;

const clean = (a: Attempt): boolean => isClean(a as unknown as PracticeLap);
/** Kolejne czyste okrążenia na bieżącym komplecie, w tym samym tempie. */
function stint(attempts: readonly Attempt[]): readonly Attempt[] {
  const last = attempts.at(-1);
  return attempts.filter((a) => clean(a) && a.run!.set === last?.run?.set && a.run!.tempo === last.run.tempo);
}

export class SessionTalk {
  private readonly desk: Desk;
  private waited = 0;
  private held = false;
  private near = false;
  private space = false;
  private sectors = 0;
  private told = new Set<string>();
  private slips = 0;

  constructor(desk: Desk) {
    this.desk = desk;
  }
  reset(): void {
    this.waited = this.sectors = this.slips = 0;
    this.held = this.near = this.space = false;
    this.told.clear();
  }

  private once(what: string): boolean {
    if (this.told.has(what)) return false;
    this.told.add(what);
    return true;
  }
  private say(id: LineId, valid: Valid, x: Extra = {}): void {
    this.desk.add(id, { rank: ORDER, wait: 8, valid, ...x });
  }

  // ---- zdarzenia ----

  /** Zwraca true, gdy zdanie z tego zdarzenia zastępuje zwykłe. */
  event(e: RaceEvent, f: RadioFacts): boolean {
    const { session, detail } = f;
    const run = detail?.run;
    if (!session || !run) return false;
    const { kind, part } = session;
    const same: Valid = (g) => g.session?.part === part && g.session.phase !== 'break';
    if (e.kind === 'part-start') {
      this.told.clear();
      if (kind !== 'quali' || !run.active) return false;
      this.opening(part);
      return true;
    }
    if (e.kind === 'part-flag') {
      if (session.timed && run.active)
        this.say('kw-flaga', (g) => g.session?.timed === true && g.session.phase === 'flag', {
          ...{ hot: true, wait: 4, full: true },
        });
      return true;
    }
    if (e.driverId !== f.me) return false;
    switch (e.kind) {
      case 'run-go':
        this.leaving(e.reason, run, kind, f);
        return true;
      case 'run-late':
        this.say('kw-spozniony', (g) => !g.session?.timed);
        return true;
      case 'run-traffic': {
        const lead = Math.min(3, Math.max(1, e.lead));
        if (kind === 'practice')
          this.say(`tr-ruch-${lead as 1 | 2 | 3}`, same, { topic: 'okrazenie', reply: 'k-tr-ruch', wait: 12 });
        else this.say('kw-ruch', same, { rank: RIVAL, topic: 'ruch', rest: 60, reply: 'k-kw-ruch', wait: 12 });
        return true;
      }
      case 'run-plan':
        this.plan(e.reason, run, f, same);
        return true;
      case 'impeding':
        this.say('kw-blokada', () => true, { topic: 'blokada', rest: 40, wait: 10 });
        return true;
      case 'lockup':
      case 'wide':
        return this.slip(e.kind, session.timed);
      default:
        return false;
    }
  }

  /** Początek części kwalifikacji. */
  opening(part: number): void {
    const id = (['kw-q1', 'kw-q2', 'kw-q3'] as const)[part];
    if (id)
      this.say(id, (g) => g.session?.part === part && g.session.stage === 'garage', {
        // poza trybem pełnym o drugiej części mówi już samo zdanie o awansie
        ...{ full: part === 1, wait: 10, reply: 'k-przyjalem' as const },
      });
  }

  /** Wyjazd z garażu: po co i na czym. */
  private leaving(compound: string, run: RunDetail, kind: string, f: RadioFacts): void {
    const { desk } = this;
    if (kind === 'lap') return;
    const out: Valid = (g) => g.session?.stage === 'out' || g.session?.stage === 'prep';
    if (this.held) {
      this.held = false;
      return this.say('kw-luka', out, { wait: 4 });
    }
    if (kind === 'quali')
      return this.say('kw-wyjazd', out, { rank: RIVAL, full: true, topic: 'wyjazd', rest: 150, wait: 6 });
    const long = run.programme === 'race';
    const tyres = compound === 'H' ? 'tr-twarde' : compound === 'M' ? 'tr-posrednie' : null;
    // o oponach mówi za pierwszym razem, gdy są inne niż poprzednio
    if (tyres && this.once(tyres) && f.detail!.run!.attempts.length > 0)
      return this.say(tyres, out, { ...(compound === 'H' && { reply: 'k-tr-twarde' }) });
    const id = long ? desk.next('tr-dlugi-1', 'tr-dlugi-2') : desk.next('tr-szybki-1', 'tr-szybki-2');
    this.say(id, out, { reply: long ? 'k-tr-notuj' : 'k-przyjalem' });
  }

  /** Co dalej po próbie. Powód podaje symulacja, więc zdanie nie zgaduje decyzji. */
  private plan(why: string, run: RunDetail, f: RadioFacts, same: Valid): void {
    const { desk } = this;
    const practice = f.session!.kind === 'practice';
    const home: Valid = (g) => same(g) && (g.session!.stage === 'in' || g.session!.stage === 'garage');
    const extra: Extra = { rank: RIVAL, topic: 'co dalej', wait: 16, reply: 'k-tr-wracam' };
    const good = run.attempts.filter(clean).length;
    switch (why) {
      case 'cool':
        return this.say('kw-chlodz', (g) => same(g) && g.session!.stage === 'cool', { ...extra, reply: 'k-jasne' });
      case 'worn':
        return this.say('tr-zuzyte', home, extra);
      case 'time':
        return this.say('kw-koniec-czasu', home, extra);
      case 'fresh':
        return this.say('kw-nowe', (g) => home(g) && (g.detail?.run?.latest ?? 0) > 0, extra);
      case 'safe':
        return this.say('kw-zapas', (g) => home(g) && (g.detail?.run?.margin ?? 0) > 0.3, {
          ...extra,
          reply: 'k-jasne',
        });
      case 'programme':
        if (practice && good < 2) return this.say('tr-malo', home, { ...extra, rest: 200, reply: 'k-jasne' });
        return this.say(desk.next('tr-dane-1', 'tr-dane-2'), home, extra);
    }
  }

  /** Kierowca sam zgłasza kłopot: dopiero gdy się powtarza i nie w trakcie szybkiego okrążenia. */
  private slip(kind: 'lockup' | 'wide' | string, timed: boolean): boolean {
    this.slips++;
    if (this.slips % 2 || !timed) return true;
    this.say(kind === 'lockup' ? 'k-tr-przod' : 'k-tr-tyl', (g) => !g.session?.timed && g.session?.phase === 'run', {
      ...{ rank: CHAT, wait: 60, topic: 'prowadzenie', rest: 240 },
    });
    return true;
  }

  /**
   * Własny czas: null, gdy wystarczy zwykłe zdanie. Trening ocenia dane, a kwalifikacje miejsce. what: best albo slower.
   */
  lap(what: string, place: number, f: RadioFacts, still: Valid): boolean {
    const { desk } = this;
    const { session, detail } = f;
    const run = detail?.run;
    const last = run?.attempts.at(-1);
    if (!session || !run || !last) return false;
    const { kind, go } = session;
    const x: Extra = { topic: 'okrazenie', wait: 8 };
    if (kind === 'practice') {
      // w długim przejeździe jedno okrążenie przechodzi w drugie, więc ocena nie ma na co czekać
      const x: Extra = { topic: 'okrazenie', wait: 8, hot: run.programme === 'race' };
      const marks = last.run;
      // zepsute okrążenia lubią iść seriami, a gracz widzi je w wynikach: drugi raz z rzędu nie trzeba tego mówić
      if (marks?.flag) return this.settle('tr-flaga', still, { ...x, topic: 'kółko z flagą', rest: SPOILT_REST });
      if (marks?.error)
        return this.settle('tr-blad', still, {
          ...x,
          ...{ topic: 'kółko z błędem', rest: SPOILT_REST, reply: 'k-tr-blad' },
        });
      if (!clean(last)) return false;
      if (what === 'best' && place === 1)
        return this.settle('tr-rekord', still, { ...x, reply: desk.next('k-tr-siedzialo', 'k-tr-dobrze') });
      const laps = stint(run.attempts);
      const [a, b, c] = laps.slice(-3).map((l) => l.time);
      const set = last.run!.set;
      if (a !== undefined && b !== undefined && c !== undefined) {
        const spread = Math.max(a, b, c) - Math.min(a, b, c);
        if (b > a + 0.08 && c > b + 0.08 && this.once(`spadek ${set}`))
          return this.settle('tr-spadek', still, { ...x, reply: 'k-tr-siadaja' });
        const first = laps[0]!.time;
        if (laps.length > 3 && c < first + 0.15 && last.run!.worn < 0.75 && this.once(`trzymaja ${set}`))
          return this.settle('tr-trzymaja', still, x);
        if (spread < 0.25 && this.once(`rowno ${set}`)) {
          // o następnym okrążeniu wolno mówić tylko wtedy, gdy auto naprawdę je zaczęło
          const again = f.session!.timed && last.run!.worn > 0.6;
          const id = again
            ? desk.next('tr-rowno-1', 'tr-rowno-2', 'tr-rowno-3')
            : desk.next('tr-rowno-2', 'tr-rowno-3');
          return this.settle(id, id === 'tr-rowno-1' ? (g) => still(g) && g.session?.timed === true : still, {
            ...x,
            ...{ reply: id === 'tr-rowno-1' ? 'k-tr-jeszcze' : 'k-tr-siedzialo', hot: true },
          });
        }
      }
      return false;
    }
    if (kind === 'lap') return false;
    const { margin } = run;
    const best = what === 'best';
    if (best && place === 1 && go > 0)
      return this.settle(desk.next('kw-pierwszy', 'sesja-pierwszy'), (g) => still(g) && g.session!.place === 1, {
        ...{ ...x, reply: 'k-kw-dobre' },
      });
    if (go > 0 && margin !== null && place > go && margin > -EDGE)
      return this.settle('kw-malo', (g) => still(g) && g.session!.place > go, { ...x, reply: 'k-kw-lepiej' });
    if (best && go > 0 && margin !== null && place <= go && margin < EDGE)
      return this.settle(
        'kw-granica',
        (g) => still(g) && g.session!.place <= go && (g.detail?.run?.margin ?? 9) < EDGE,
        x,
      );
    return false;
  }
  private settle(id: LineId, valid: Valid, x: Extra): true {
    this.say(id, valid, x);
    return true;
  }

  // ---- każda chwila ----

  watch(f: RadioFacts, last: RadioFacts, step: number): void {
    const { session, detail } = f;
    const run = detail?.run;
    if (!session || !run || !run.active || session.kind === 'lap') return;
    this.garage(run, step);
    if (session.stage === 'abort' && last.session?.stage === 'timed')
      this.say('kw-przerwana', (g) => g.session?.stage === 'abort', {
        rank: RIVAL,
        now: true,
        topic: 'przerwana',
        rest: 20,
      });
    this.road(f, last, run);
    this.table(f, last, run);
    this.split(f, run);
    if (session.kind === 'practice') this.study(f, run);
  }

  private garage(run: RunDetail, step: number): void {
    this.waited = run.waiting ? this.waited + step : 0;
    if (this.waited < WAITS || this.held) return;
    this.held = true;
    this.say(this.desk.next('kw-czekaj-1', 'kw-czekaj-2'), (g) => g.detail?.run?.waiting === true, {
      ...{ topic: 'czekaj', rest: 60, reply: 'k-kw-czekam', wait: 5 },
    });
  }

  /** Ruch wokół auta, które nie walczy teraz o czas, i ostatnie metry przed próbą. */
  private road(f: RadioFacts, last: RadioFacts, run: RunDetail): void {
    const { desk } = this;
    const old = last.detail?.run?.way ?? null;
    const { way } = run;
    const slow: Valid = (g) => !g.session?.timed && !g.inPit;
    if (way && way.side !== 0 && old?.side !== way.side) {
      const ids = way.side > 0 ? (['kw-prawa-1', 'kw-prawa-2'] as const) : (['kw-lewa-1', 'kw-lewa-2'] as const);
      const id = desk.often('przepusc', 3) ? 'sesja-przepusc' : desk.next(ids[0], ids[1]);
      this.say(id, (g) => g.detail?.run?.way?.side === way.side, {
        ...{ rank: DANGER, wait: 2, topic: 'przepusc', rest: 14, reply: desk.next('k-kw-widze', 'k-kw-zostaje') },
      });
    } else if (way && way.side === 0 && !old)
      this.say('kw-zaraz', (g) => g.detail?.run?.way?.side === 0, { rank: DANGER, wait: 2, topic: 'zaraz', rest: 30 });
    if (way?.next && !old?.next)
      this.say(desk.next('kw-nastepny-1', 'kw-nastepny-2'), (g) => (g.detail?.run?.way?.side ?? 0) !== 0, {
        ...{ rank: DANGER, wait: 2, topic: 'nastepny', rest: 12 },
      });
    if (!way && old && old.side !== 0)
      this.say(desk.next('kw-czysto-1', 'kw-czysto-2'), (g) => slow(g) && !g.detail?.run?.way, {
        ...{ rank: RIVAL, now: true, wait: 3, topic: 'czysto', rest: 20 },
      });
    if (run.spacing && !this.space && !way)
      this.say('kw-zrob', (g) => g.detail?.run?.spacing === true, {
        rank: RIVAL,
        now: true,
        wait: 3,
        topic: 'miejsce',
        rest: 40,
      });
    this.space = run.spacing;
    if (run.nearLine && !this.near && !way) {
      const cold = (f.heat ?? 0) < 0;
      this.say(desk.next('kw-miejsce-1', 'kw-miejsce-2'), (g) => g.detail?.run?.nearLine === true, {
        ...{ rank: RIVAL, now: true, wait: 4, topic: 'miejsce', rest: 40, reply: cold ? 'k-kw-zimne' : 'k-kw-gotowe' },
      });
    }
    this.near = run.nearLine;
  }

  /** Miejsce zmienia się także wtedy, gdy gracz stoi w garażu: rywale poprawiają czasy. */
  private table(f: RadioFacts, last: RadioFacts, run: RunDetail): void {
    const { desk } = this;
    const { session } = f;
    const { go, place, part, phase, timed, kind } = session!;
    const was = last.session?.part === part ? last.session.place : place;
    // własny czas dopisany w tej samej chwili ma swoje zdanie
    const own = run.attempts.length !== (last.detail?.run?.attempts.length ?? 0);
    if (kind !== 'quali' || own || phase === 'break' || place <= was || run.margin === null || timed) return;
    const here: Valid = (g) => g.session?.part === part && g.session.phase !== 'break' && !g.session.timed;
    if (go > 0 && was <= go && place > go) {
      const { latest, prep } = run;
      const garage = session!.stage === 'garage';
      const out: Valid = (g) => here(g) && g.session!.place > go;
      if (!garage || phase !== 'run' || latest === null) return;
      if (latest < 0) return this.say('kw-spadek-3', out, { topic: 'miejsce w tabeli', rest: 20, wait: 12 });
      const many = latest > prep * 3;
      return this.say(many ? 'kw-spadek-2' : 'kw-spadek-1', (g) => out(g) && (g.detail?.run?.latest ?? -1) > 3, {
        ...{ topic: 'miejsce w tabeli', rest: 20, reply: 'k-kw-lepiej' },
      });
    }
    if (was === 1 && place > 1 && desk.mode !== 'important')
      this.say('kw-przebity', (g) => here(g) && g.session!.place > 1, { rank: RIVAL, topic: 'przebity', rest: 60 });
  }

  /** Dobry sektor na trwającej próbie: krótko i tylko wtedy, gdy jest z czym porównać. */
  private split({ session }: RadioFacts, run: RunDetail): void {
    const { length } = run.sectors;
    if (length === this.sectors) return;
    this.sectors = length;
    if (!session!.timed || !run.own || session!.kind !== 'quali') return;
    const better = (k: number): boolean => (run.sectors[k] ?? 9e9) < run.own![k]! - BETTER;
    const running: Valid = (g) => g.session?.timed === true && g.detail?.run?.sectors.length === length;
    const x: Extra = { rank: RIVAL, now: true, hot: true, wait: 1.5, topic: 'sektor', rest: 10 };
    if (length === 1 && better(0)) this.say('kw-sektor', running, x);
    else if (length === 2 && better(0) && better(1)) this.say('kw-dwa-sektory', running, x);
  }

  /** Wnioski z treningu: w garażu, raz, z porównywalnych okrążeń. */
  private study({ session }: RadioFacts, run: RunDetail): void {
    if (session!.stage !== 'garage' || session!.phase !== 'run' || !run.own) return;
    const stands: Valid = (g) => g.session?.stage === 'garage' && g.session.phase === 'run';
    const laps = run.attempts.filter(clean);
    const kinds = new Set(laps.map((l) => l.compound).filter((c) => laps.filter((l) => l.compound === c).length > 1));
    if (kinds.size > 1 && this.once('dwie mieszanki')) this.say('tr-dwie', stands, { rank: RIVAL, wait: 25 });
    if (laps.length < 3 || !this.once(`sektor ${Math.floor(laps.length / 4)}`)) return;
    const loss = run.own.map((s, k) => (run.tops[k] === null ? 0 : s - run.tops[k]!));
    const k = loss.indexOf(Math.max(...loss));
    if (loss[k]! < LOSES) {
      if (run.tops.every((top) => top !== null)) this.say('tr-sektory', stands, { rank: RIVAL, wait: 25 });
      return;
    }
    this.say((['tr-sektor-1', 'tr-sektor-2', 'tr-sektor-3'] as const)[k]!, stands, {
      ...{ rank: RIVAL, wait: 25, topic: 'sektor treningu', rest: 200, reply: 'k-popracuje' },
    });
  }
}
