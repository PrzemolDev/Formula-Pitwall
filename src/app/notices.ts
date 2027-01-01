/**
 * Ważne komunikaty jazdy: plansza u góry ekranu jak w transmisji telewizyjnej. Podaje fakty, a nie polecenia: pojawia się,
 * mówi jedno i znika. Mówią o bezpieczeństwie, wraku, DRS i pogodzie, a walka o pozycję
 * zostaje w messages.ts. Tablica niczego nie rozstrzyga: czyta zdarzenia i stan wyścigu, a każdy wpis ma czas wyścigu, do
 * którego obowiązuje. Dzięki temu powrót do gry nie odtwarza starych powiadomień.
 */
import { zoneAhead } from '../sim/corners.ts';
import { halfAt } from '../sim/track.ts';
import { lapsAt } from '../sim/forecast.ts';
import { freshTyres } from '../sim/tyres.ts';
import type { DrsView } from '../sim/drs.ts';
import type { Race } from '../sim/race.ts';
import { drsIn, type CarState, type RaceEvent } from '../sim/types.ts';
import { fallingOf, type Falling } from '../sim/weather.ts';

export type NoticeTone = 'danger' | 'info' | 'go';
export type NoticeIcon = 'warn' | 'flag' | 'wrench' | 'drs' | 'rain' | 'car';
export interface Notice {
  /** Ten sam wpis zachowuje nazwę, więc jego odświeżenie nie pokazuje banera od nowa. */
  readonly id: string;
  readonly tone: NoticeTone;
  readonly icon: NoticeIcon;
  readonly title: string;
  readonly note: string;
  /** Szczegół pomiaru, tylko w trybie zaawansowanym. */
  readonly detail: string | null;
  /** Dotyczy własnego bolidu, więc przy oglądaniu rywala trzeba to powiedzieć. */
  readonly own: boolean;
}

/** Od najmniej ważnych: osiągi, własne decyzje, bezpieczeństwo. */
type Rank = 1 | 2 | 3;
interface Held extends Notice {
  readonly rank: Rank;
  readonly from: number;
  readonly until: number;
}

/** Tyle sekund wyścigu widać informację, decyzję i wiadomość o wypadku. */
const SHOWN: Readonly<Record<Rank, number>> = { 1: 2.5, 2: 3, 3: 4 };
/** Potwierdzenie otwartego skrzydła jest krótkie, bo stan i tak zostaje przy poleceniach. */
const OPENED = 1.8;
/** W automacie okno gotowości krótsze niż tyle sekund przechodzi prosto w otwarte skrzydło. */
const WINDOW = 0.4;
/** Tak długa przerwa (s) to powrót do gry albo przewinięcie, a nie jazda. */
const JUMP = 2;
/** Od tylu sekund straty odstęp nic nie mówi, a do tylu warto podać każdy pomiar, bo do zgody brakuje niewiele. */
export const ALONE = 10;
const CLOSE = 1.5;
/** Tyle sekund deszcz musi się ustalić, zanim baner powie o następnej zmianie. */
const SETTLED = 20;

/** Powody odpadnięcia ze zdarzenia „retired” słowami gracza. */
const RETIRED: Readonly<Record<string, string>> = { 'uszkodzone zawieszenie': 'połamane zawieszenie' };
const CRASHED = 'auto rozbite o barierę';
/** Obrót, po którym auto uderza w bandę. */
const LOST = 'utrata panowania';

export const seconds = (gap: number): string => `${gap.toFixed(2).replace('.', ',')} s`;
export const alone = (gap: number | null): boolean => gap === null || gap >= ALONE;

/** Dlaczego skrzydło się nie otworzy, z prawdziwym odstępem z linii pomiaru. */
export function drsReason(reason: string, gap: number | null, race: Race): string {
  if (reason.startsWith('od ')) return `dostępny ${reason}`;
  switch (reason) {
    case 'za daleko':
      return alone(gap) ? 'brak rywala przed Tobą' : `za daleko, na pomiarze było ${seconds(gap!)}`;
    case 'brak auta z przodu':
      return 'brak rywala przed Tobą';
    case 'wyłączony przez dyrekcję':
      if (race.config.weather === 'rain') return 'wyłączony przez deszcz';
      return drsIn(race.config) === 'off' ? 'wyłączony w ustawieniach wyścigu' : reason;
    case 'wyłączony, mokry tor':
      return 'wyłączony przez deszcz';
    default:
      return reason;
  }
}

/** To, co tablica pamięta z poprzedniego spojrzenia, żeby zauważyć zmianę. */
interface Seen {
  readonly time: number;
  readonly drs: DrsView;
  readonly allowed: boolean;
  readonly result: string;
  readonly yellow: boolean;
  readonly working: readonly string[];
  readonly falling: Falling;
  readonly lap: number;
  readonly spun: boolean;
}

export class NoticeBoard {
  private held: Held[] = [];
  private seen: Seen | null = null;
  private race: Race | null = null;
  /** Wynik ostatniego pomiaru, o którym gracz już wie. */
  private told = '';
  /** Dyrekcja pozwoliła na DRS, a plansza jeszcze tego nie powiedziała. */
  private owed = false;
  /** Automat: od kiedy skrzydło mogłoby się otworzyć. */
  private ready: number | null = null;
  /** Komplet opon, o którym już powiedział, że zużywa się inaczej, niż zakładał plan. */
  private judged = -1;
  /** Kiedy ostatnio mówił o początku albo końcu deszczu. */
  private weather = -Infinity;

  reset(): void {
    this.held = [];
    this.seen = this.race = this.ready = null;
    this.told = '';
    this.judged = -1;
    this.owed = false;
    this.weather = -Infinity;
  }

  private put(id: string, rank: Rank, time: number, n: Partial<Notice> & Pick<Notice, 'title' | 'note'>, shown = 0) {
    this.held = this.held.filter((h) => h.id !== id);
    this.held.push({
      ...{ tone: rank === 3 ? 'danger' : 'info', icon: 'warn', detail: null, own: false, ...n },
      ...{ id, rank, from: time, until: time + (shown || SHOWN[rank]) },
    });
  }
  private drop(id: string): void {
    this.held = this.held.filter((h) => h.id !== id);
  }

  /** Zdarzenie z rejestru wyścigu. Dawne nie szkodzi: jego czas już minął. */
  event(e: RaceEvent, race: Race, me: string, code: (driverId: string) => string): void {
    const { kind, corner, time, reason, driverId } = e;
    const mine = driverId === me;
    const who = code(driverId);
    const crash = `wypadek-${driverId}`;
    switch (kind) {
      case 'spin':
        if (!mine && reason === LOST)
          this.put(crash, 3, time, { icon: 'warn', title: `${who} traci panowanie`, note: corner }, 3);
        return;
      case 'burst':
        this.put(
          crash,
          3,
          time,
          mine
            ? { own: true, title: 'Pękła opona!', note: e.lead ? 'auto wpada w poślizg' : corner }
            : { title: `Pękła opona: ${who}`, note: corner },
        );
        return;
      case 'retired': {
        const why = RETIRED[reason] ?? CRASHED;
        if (mine) {
          this.put(crash, 3, time, { own: true, title: 'Koniec wyścigu', note: `${why}, ${corner}` });
          return;
        }
        // dwa auta z jednego zderzenia to jedna wiadomość
        const other = this.held.find((h) => h.id !== crash && h.title === `Wypadek: ${corner}` && h.until > time);
        if (other) this.put(other.id, 3, time, { title: other.title, note: `${who}, ${other.note}` });
        else this.put(crash, 3, time, { title: `Wypadek: ${corner}`, note: `${who} odpada, ${why}` });
        return;
      }
      case 'hazard': {
        // auto za linią toru nie blokuje przejazdu, więc nie ma czego udawać
        const car = race.cars.find((c) => c.driverId === driverId);
        const on = !!car && Math.abs(car.lateral) < halfAt(race.track, car.distance);
        const title = on ? 'Uwaga, bolid na torze' : 'Bolid stoi przy torze';
        this.put(crash, 3, time, { title, note: `${mine ? 'Twoje auto' : who}, ${corner}` }, 3);
        return;
      }
      case 'vsc':
        if (!corner) this.put('vsc', 3, time, { icon: 'flag', title: 'VSC do mety', note: 'Safety Car już nie zdąży' });
        return;
      case 'sc-stays':
        this.put('kolejny', 3, time, { title: 'Kolejny wypadek', note: `${who}, Safety Car zostaje` });
        return;
      case 'cleared': {
        const left = race.control?.state.hazards.length ?? 0;
        this.drop(`praca-${driverId}`);
        this.put('zabrany', 2, time, {
          ...{ icon: 'wrench' as const, tone: 'go' as const, title: 'Wrak usunięty' },
          note: `${who}, ${corner}${left ? `. Do zabrania jeszcze ${left}` : ''}`,
        });
        return;
      }
      case 'drs-refused':
        if (mine)
          this.put('drs-nie', 2, time, {
            ...{ own: true, icon: 'drs' as const, title: 'DRS niedostępny' },
            note: drsReason(reason, race.drsView(me).gap, race),
          });
        return;
      default:
        return;
    }
  }

  /** Stan po odczytaniu zdarzeń: szuka zmian, o których nie ma osobnego zdarzenia, i cofa to, co przestało być prawdą. */
  look(race: Race, me: string, code: (driverId: string) => string): void {
    const { time } = race;
    const car = race.car(me);
    const before = this.race === race && this.seen && time >= this.seen.time && time - this.seen.time < JUMP;
    const old = before ? this.seen : null;
    if (this.race === race && this.seen && time === this.seen.time) return;
    this.race = race;
    this.held = this.held.filter((h) => h.until > time);
    const drs = race.drsView(me);
    const hazards = race.control?.state.hazards ?? [];
    const neutral = (race.control?.state.phase ?? 'none') !== 'none';
    const now: Seen = {
      ...{ time, drs, lap: car.lap },
      allowed: race.phase === 'racing' && !['locked', 'off', 'wet', 'neutral'].includes(drs.status),
      result: resultOf(drs),
      yellow: !neutral && race.phase === 'racing' && race.officials.yellowAt(car.distance, time),
      working: hazards.filter((h) => h.clearAt !== null).map((h) => h.driverId),
      falling: fallingOf(race.conditions?.rain ?? 0),
      spun: car.trouble?.kind === 'spin',
    };
    this.seen = now;
    const busy = !racingOn(race, car) || now.yellow || neutral;
    if (!old) {
      // stan sprzed powrotu do gry widać przy poleceniach, plansza mówi tylko o tym, co się zmienia
      this.told = now.result;
    } else {
      if (!busy) this.drs(old, now, time);
      this.track(old, now, time, race, car, code, neutral);
      this.announce(old, now, time, race, busy);
    }
    if (busy) for (const id of ['drs', 'drs-pomiar']) this.drop(id);
  }

  /**
   * „DRS dostępny”: raz, gdy dyrekcja pozwoli go używać, czyli na początku 2. okrążenia, po restarcie i po deszczu.
   * Dotyczy całej stawki, więc przy oglądaniu rywala brzmi tak samo, a wyniki pomiarów jej nie zasłaniają.
   * Żółta flaga, zjazd albo ważniejsza wiadomość w tej samej chwili tylko ją odkładają.
   */
  private announce(old: Seen, now: Seen, time: number, race: Race, busy: boolean): void {
    if (now.allowed !== old.allowed) this.owed = now.allowed;
    if (busy || !now.allowed) {
      const cut = this.held.find((h) => h.id === ALLOWED);
      if (cut && now.allowed && time - cut.from < NOTICED) this.owed = true;
      this.drop(ALLOWED);
      return;
    }
    if (!this.owed || this.held.some((h) => h.rank > 1)) return;
    this.owed = false;
    const note = race.session ? 'działa na okrążeniu pomiarowym' : MEASURED;
    this.put(ALLOWED, 2, time, { icon: 'drs', tone: 'go', title: 'DRS dostępny', note }, 4);
  }

  private drs(old: Seen, now: Seen, time: number): void {
    const { drs } = now;
    const put = (id: string, title: string, note: string, shown?: number, tone: NoticeTone = 'info'): void =>
      this.put(id, 1, time, { icon: 'drs', own: true, tone, title, note, detail: gapText(drs) }, shown);
    if (drs.open) {
      if (!old.drs.open) {
        this.drop('drs-nie');
        put('drs', 'DRS aktywny', '', OPENED, 'go');
        this.told = 'zgoda';
      }
      return;
    }
    if (old.drs.open) this.drop('drs');
    if (drs.status === 'ready' && drs.now && drs.mode === 'auto') {
      this.ready ??= time;
      if (time - this.ready > WINDOW) put('drs', ZONE, WING, 0, 'go');
      return;
    }
    this.ready = null;
    // plansza o DRS znika razem ze zgodą, a nie dopiero po swoim czasie
    if (drs.status !== 'ready') this.drop('drs');
    if (drs.now && !drs.armed && !old.drs.now) {
      put('drs', ZONE, WING, 3, 'go');
      return;
    }
    if (now.result === old.result) return;
    if (now.result === 'zgoda' && !drs.now) put('drs', 'DRS przyznany na następną prostą', '');
    else if (now.result === 'daleko' && (this.told !== now.result || drs.gap! < CLOSE))
      put('drs-pomiar', `Za daleko · ${seconds(drs.gap!)}`, 'na pomiarze DRS');
    else if (now.result === 'sam' && this.told !== now.result)
      put('drs-pomiar', 'Brak rywala przed Tobą', 'bez DRS na tej prostej');
    if (now.result) this.told = now.result;
  }

  private track(
    old: Seen,
    now: Seen,
    time: number,
    race: Race,
    car: CarState,
    code: (driverId: string) => string,
    neutral: boolean,
  ): void {
    const hazards = race.control?.state.hazards ?? [];
    for (const { driverId, corner } of hazards)
      if (now.working.includes(driverId) && !old.working.includes(driverId))
        this.put(`praca-${driverId}`, 2, time, {
          ...{ icon: 'wrench' as const, title: 'Służby usuwają bolid' },
          note: `${code(driverId)}, ${corner}`,
        });
    if (!racingOn(race, car)) return;
    if (old.yellow && !now.yellow && !neutral)
      this.put('zielona', 2, time, { icon: 'flag', tone: 'go', title: 'Zielona flaga', note: 'wolno wyprzedzać' }, 2.5);
    if (now.yellow || neutral) this.drop('zielona');
    if (old.drs.status !== 'wet' && now.drs.status === 'wet') {
      this.drop(ALLOWED);
      this.put('drs-deszcz', 1, time, { icon: 'rain', title: 'DRS wyłączony przez deszcz', note: 'tor jest mokry' }, 3);
    }
    // przy samej granicy deszcz mógłby zaczynać się i kończyć co chwilę
    const turned = (old.falling === 'none') !== (now.falling === 'none') && time - this.weather > SETTLED;
    if (turned) this.weather = time;
    if (turned && now.falling !== 'none')
      this.put('pogoda', 1, time, { icon: 'rain', title: 'Zaczyna padać', note: 'tor robi się śliski' });
    else if (turned)
      this.put('pogoda', 1, time, {
        icon: 'rain',
        title: 'Przestało padać',
        note: 'linia jazdy zaczyna wysychać',
      });
    if (old.spun && !now.spun)
      this.put('obrót', 1, time, { icon: 'car', own: true, title: 'Auto opanowane', note: 'kierowca wraca do tempa' });
    if (now.lap !== old.lap && !neutral && !now.yellow) this.wear(race, car, time);
    if (!race.session && now.lap === race.config.laps && old.lap === now.lap - 1 && now.lap > 1)
      this.put('okrążenie', 1, time, { icon: 'flag', title: 'Ostatnie okrążenie', note: '' });
  }

  /** Raz na komplet: opony trzymają wyraźnie dłużej albo krócej, niż zakładał plan dla tempa Normalnie. */
  private wear(race: Race, car: CarState, time: number): void {
    const { set } = car.tyres;
    const drift = this.judged === set ? 0 : driftOf(race, car);
    if (drift === 0) return;
    this.judged = set;
    const laps = LAPS_WORD[Math.abs(drift)] ?? `${Math.abs(drift)} okr.`;
    this.put('zużycie', 2, time, {
      ...{ icon: 'wrench' as const, own: true, tone: drift > 0 ? ('go' as const) : ('info' as const) },
      title: drift > 0 ? 'Opony trzymają lepiej' : 'Opony zużywają się szybciej',
      note: drift > 0 ? `możemy zostać ${laps} dłużej` : `zjazd wypada ${laps} wcześniej`,
    });
  }

  /** Najważniejszy wpis, a wśród równych najnowszy. */
  get current(): Notice | null {
    let best: Held | null = null;
    for (const h of this.held)
      if (!best || h.rank > best.rank || (h.rank === best.rank && h.from >= best.from)) best = h;
    return best;
  }
}

const LAPS_WORD: Readonly<Record<number, string>> = { 1: 'kółko', 2: 'dwa kółka', 3: 'trzy kółka', 4: 'cztery kółka' };
/** Od tylu okrążeń na komplecie widać już prawdziwe zużycie, a nie sam początek. */
const JUDGE_FROM = 3;
/** Różnica mniejsza niż taka część zasięgu nowego kompletu mieści się w dokładności prognozy. */
const JUDGE_PART = 0.06;
/**
 * O ile pełnych okrążeń dłużej (albo krócej, na minusie) wystarczą te opony, niż zakładał plan dla nowego kompletu. Zero,
 * gdy różnica nic nie zmienia: jest za mała, jest za wcześnie, pogoda się zmienia albo opony i tak dojadą do mety.
 */
export function driftOf(race: Race, car: CarState): number {
  const { track, water, session, pits, config } = race;
  if (water || session || !pits || car.box || car.lap >= config.laps) return 0;
  const { tyres, distance } = car;
  const driven = (distance - Math.max(0, tyres.fittedAt)) / track.length;
  if (driven < JUDGE_FROM) return 0;
  const left = lapsAt(track, car, 'normal');
  if (left >= config.laps - distance / track.length) return 0;
  const expected = lapsAt(track, { tyres: freshTyres(tyres.compound, 0, 0), distance: 0 }, 'normal');
  const drift = driven + left - expected;
  return Math.abs(drift) < Math.max(1, expected * JUDGE_PART) ? 0 : Math.trunc(drift);
}

const ALLOWED = 'drs-zgoda';
/** Krócej widoczna plansza mogła komuś umknąć, więc po przerwie wraca. */
const NOTICED = 1.5;
const MEASURED = 'gdy do rywala jest mniej niż 1 s';
/** Własna strefa w trybie ręcznym. „DRS dostępny” znaczy tylko zgodę dyrekcji na początku 2. okrążenia i po przerwie. */
const ZONE = 'Strefa DRS';
const WING = 'skrzydło gotowe';
const gapText = ({ gap }: DrsView): string | null => (alone(gap) ? null : `odstęp na pomiarze ${seconds(gap!)}`);
/** Czy auto gracza ściga się na torze: w alei, po mecie i w obrocie nie ma kogo zachęcać do DRS. */
const racingOn = (race: Race, car: CarState): boolean =>
  race.phase === 'racing' && !car.pit && !car.out && !car.burst && !car.trouble && car.finishTime === null;
/** Wynik ostatniego pomiaru jednym słowem, a między strefami pusty. */
const resultOf = ({ status, gap, reason }: DrsView): string =>
  status === 'ready' || status === 'open'
    ? 'zgoda'
    : status !== 'far'
      ? ''
      : reason === 'brak auta z przodu' || (reason === 'za daleko' && alone(gap))
        ? 'sam'
        : reason === 'za daleko'
          ? 'daleko'
          : '';

/** Gdzie i przez kogo świeci żółta flaga, której musi słuchać gracz. */
export interface YellowView {
  readonly corner: string;
  readonly who: string | null;
}
export function yellowView(race: Race, me: string): YellowView | null {
  const { officials, track, time } = race;
  const at = officials.yellowSector(race.car(me).distance, time);
  if (at === null) return null;
  const { cause } = officials.state;
  const car = race.cars.find((c) => cause[at]!.includes(c.driverId));
  // auto, które wraca na tor, jedzie dalej, więc nazwa odcinka jest pewniejsza niż jego położenie
  const corner = car?.out?.corner ?? zoneAhead(track, ((at + 0.5) / officials.sectors) * track.length).zone.name;
  return { corner, who: car?.driverId ?? null };
}
