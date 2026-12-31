/**
 * Najważniejsze chwile wyścigu do listy pod powtórką. Powstają z rejestru zdarzeń i z odstępów na torze, czyli z tego,
 * co widać z trybun. Polecenia graczy i plany rywali nie są tu do niczego używane.
 */
import { WORK } from '../../render/rescue/timeline.ts';
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { LIGHTS_OUT_STEP, type Race } from '../../sim/race.ts';
import type { CarState, RaceEvent } from '../../sim/types.ts';

export type HighlightKind =
  | 'start'
  /** Wyprzedzenie na torze; swaps mówi, ile razy ta para zamieniła się miejscami. */
  | 'pass'
  /** Długa jazda blisko siebie bez zmiany pozycji. */
  | 'fight'
  | 'contact'
  | 'spin'
  | 'crash'
  /** Służby zabierają rozbite auto. */
  | 'services'
  | 'sc'
  | 'vsc'
  /** Postój: pozycja przed zjazdem i po powrocie na tor. */
  | 'pit'
  | 'finish';

export interface Highlight {
  readonly kind: HighlightKind;
  /** Krok samego zdarzenia oraz początek i koniec fragmentu, razem z zapasem. */
  readonly step: number;
  readonly from: number;
  readonly to: number;
  readonly who: string;
  readonly other: string | null;
  readonly lap: number;
  readonly corner: string;
  /** Pozycja, o którą chodziło, albo pozycje przed postojem i po nim. */
  readonly places: readonly number[];
  readonly swaps: number;
  readonly rating: number;
}

/** Tyle sekund widać przed zdarzeniem i po nim. */
export const LEAD = 6;
export const TAIL = 5;
/** Najwięcej chwil na liście. */
export const MOST = 20;
/** Zamiany tej samej pary w takim odstępie (s) to jeden pojedynek. */
const SAME_DUEL = 12;
/** Bliżej siebie (s) dwa pojedynki tej samej pary nie trafiają na listę osobno. */
const SAME = 20;
/** Walka: od takiego odstępu (s), do takiego i co najmniej tak długo (s). */
const FIGHT = { from: 0.8, to: 1.2, long: 8 };
/** Po starcie przez tyle sekund wszyscy jadą w grupie, więc liczy się sam start. */
const OPENING = 9;
/** Odstępy sprawdzają się co tyle kroków. */
const LOOK_EVERY = 15;

interface Battle {
  readonly ahead: string;
  readonly behind: string;
  readonly from: number;
  /** Ostatnia chwila z małym odstępem. */
  last: number;
  closest: number;
  at: number;
  lap: number;
  corner: string;
  place: number;
}
interface Stop {
  readonly step: number;
  readonly place: number;
  readonly lap: number;
}

const s = (seconds: number): number => Math.round(seconds * STEPS_PER_SECOND);

export class MomentLog {
  private readonly me: string;
  private readonly found: Highlight[] = [];
  private readonly battles = new Map<string, Battle>();
  private readonly stops = new Map<string, Stop>();
  private read = 0;

  constructor(me: string) {
    this.me = me;
  }

  /** Wywoływane po każdym kroku, od pierwszego. */
  note(race: Race): void {
    for (; this.read < race.events.length; this.read++) this.event(race, race.events[this.read]!);
    if (race.step % LOOK_EVERY === 0) this.look(race);
  }

  private add(
    kind: HighlightKind,
    step: number,
    who: string,
    rating: number,
    more: Partial<Omit<Highlight, 'kind' | 'step' | 'who' | 'rating'>> = {},
  ): void {
    const mine = who === this.me || more.other === this.me;
    this.found.push({
      ...{ kind, step, who, rating: rating + (mine ? 2 : 0) },
      ...{ from: step - s(LEAD), to: step + s(TAIL), other: null, lap: 1, corner: '', places: [], swaps: 1 },
      ...more,
    });
  }

  private event(race: Race, e: RaceEvent): void {
    const { kind, step, driverId: who, rivalId: other, lap, corner, lead } = e;
    const at = { other, lap, corner };
    const place = (id: string): number => race.order().findIndex((c) => c.driverId === id) + 1;
    if (kind === 'pass' && other) {
      if (race.time < OPENING) return;
      const places = [Math.min(place(who), place(other))];
      const same = this.found.findLast(
        (m) => m.kind === 'pass' && [m.who, m.other].includes(who) && [m.who, m.other].includes(other),
      );
      if (same && step - same.to < s(SAME_DUEL - TAIL)) {
        // te same dwa auta oddają sobie pozycję: jeden dłuższy fragment zamiast kilku prawie takich samych
        this.found.splice(this.found.indexOf(same), 1);
        const more = { ...at, places, from: same.from, swaps: same.swaps + 1 };
        this.add('pass', step, who, 9 - places[0]! + same.swaps * 1.5, more);
      } else this.add('pass', step, who, 8 - places[0]!, { ...at, places });
    } else if (kind === 'contact' && other && lead >= 2) this.add('contact', step, who, 4 + lead, at);
    else if (kind === 'spin') this.add('spin', step, who, 5, { lap, corner });
    else if (kind === 'retired') this.add('crash', step, who, 11, { lap, corner });
    else if (kind === 'cleared') {
      // cała praca przy aucie i odjazd wozu
      const more = { lap, corner, from: step - s(WORK + 1), to: step + s(TAIL) };
      this.add('services', step, who, 6, more);
    } else if (kind === 'sc' || kind === 'vsc') this.add(kind, step, who, kind === 'sc' ? 8 : 5, { lap, corner });
    else if (kind === 'pit-entry') this.stops.set(who, { step, place: place(who), lap });
    else if (kind === 'pit-exit') {
      const stop = this.stops.get(who);
      if (!stop) return;
      this.stops.delete(who);
      const halt = race.car(who).pits.at(-1);
      // fragment obejmuje zjazd, pracę mechaników i powrót, a długą jazdę przez aleję i tak można przewinąć
      const more = { lap: stop.lap, places: [stop.place, place(who)], from: stop.step, to: step + s(TAIL) };
      if (halt) this.add('pit', stop.step, who, 1, more);
    }
  }

  private look(race: Race): void {
    const order = race.order();
    const free = (c: CarState | undefined): c is CarState =>
      !!c && !c.pit && !c.out && c.finishTime === null && !c.trouble && c.speed > 15;
    const quiet = race.phase !== 'racing' || race.time < OPENING || !!race.control?.neutral;
    const seen = new Set<string>();
    if (!quiet)
      order.forEach((behind, i) => {
        const ahead = order[i - 1];
        if (!free(ahead) || !free(behind)) return;
        const gap = (ahead.distance - behind.distance) / behind.speed;
        const key = `${ahead.driverId} ${behind.driverId}`;
        const old = this.battles.get(key);
        if (gap > (old ? FIGHT.to : FIGHT.from)) return;
        seen.add(key);
        const { step } = race;
        const { lap } = behind;
        const battle = old ?? {
          ...{ ahead: ahead.driverId, behind: behind.driverId, from: step, last: step },
          ...{ closest: Infinity, at: step, lap, corner: '', place: i },
        };
        battle.last = step;
        if (gap < battle.closest) [battle.closest, battle.at, battle.lap, battle.place] = [gap, step, lap, i];
        this.battles.set(key, battle);
      });
    for (const [key, b] of this.battles) if (!seen.has(key)) this.close(key, b);
  }
  private close(key: string, b: Battle): void {
    this.battles.delete(key);
    const long = (b.last - b.from) / STEPS_PER_SECOND;
    if (long < FIGHT.long) return;
    const rating = 4 - b.place * 0.5 + Math.min(2, long / 30) + (0.8 - b.closest);
    this.add('fight', b.at, b.behind, rating, { other: b.ahead, lap: b.lap, places: [b.place] });
  }

  /** Zamyka listę po ostatnim kroku: wybiera najciekawsze chwile i układa je po kolei. */
  finish(race: Race): readonly Highlight[] {
    for (const [key, b] of this.battles) this.close(key, b);
    this.add('start', LIGHTS_OUT_STEP, race.config.grid.find((g) => g.slot === 0)?.driverId ?? '', 20, {
      from: LIGHTS_OUT_STEP - s(4),
      to: LIGHTS_OUT_STEP + s(OPENING + 2),
    });
    const winner = race.order()[0];
    if (winner?.finishTime != null)
      this.add('finish', LIGHTS_OUT_STEP + s(winner.finishTime), winner.driverId, 20, { lap: winner.lapTimes.length });
    const all = this.found.filter((m) => !this.covered(m)).sort((a, b) => b.rating - a.rating || a.step - b.step);
    // ta sama para tuż po sobie to dla widza jedna walka: zostaje jej ciekawsza chwila
    const pair = (m: Highlight): string => [m.who, m.other].sort().join();
    const duel = (m: Highlight): boolean => m.kind === 'pass' || m.kind === 'fight';
    const chosen: Highlight[] = [];
    for (const m of all) {
      if (chosen.length === MOST) break;
      const again =
        duel(m) && chosen.some((o) => duel(o) && pair(o) === pair(m) && Math.abs(o.step - m.step) < s(SAME));
      if (!again) chosen.push(m);
    }
    return chosen
      .sort((a, b) => a.step - b.step)
      .map((m) => ({ ...m, from: Math.max(0, m.from), to: Math.min(race.step, m.to) }));
  }
  /** Ta sama chwila opisana ważniejszym zdarzeniem: walka tuż przed wyprzedzeniem albo obrót w trakcie wypadku. */
  private covered(m: Highlight): boolean {
    const near = (o: Highlight): boolean => Math.abs(o.step - m.step) < s(LEAD + 2);
    const same = (o: Highlight): boolean =>
      [o.who, o.other].some((id) => id !== null && (id === m.who || id === m.other));
    const over: Readonly<Partial<Record<HighlightKind, readonly HighlightKind[]>>> = {
      fight: ['pass', 'contact', 'crash', 'spin', 'finish'],
      spin: ['crash', 'contact'],
      contact: ['crash'],
      vsc: ['sc'],
    };
    const by = over[m.kind];
    return !!by && this.found.some((o) => by.includes(o.kind) && near(o) && (m.kind === 'vsc' || same(o)));
  }
}
