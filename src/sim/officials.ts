/**
 * Dyrekcja i sędziowie w wyścigu: żółta flaga w odcinku, limity toru, oddawanie pozycji, zapis incydentów i kary.
 * Klasa zbiera fakty z toru i pamięta sprawy w toku. O winie i karze decydują czyste funkcje z rules/stewards.ts.
 * Cały stan jest zwykłym obiektem, więc przechodzi przez sieć i zapis bez żadnego tłumaczenia.
 */
import { GAME } from '../rules/fia2025.ts';
import {
  advantageRuling,
  collisionRuling,
  escalated,
  limitsRuling,
  missedPass,
  type CollisionFacts,
  type Party,
  type PassKind,
  type Ruling,
} from '../rules/stewards.ts';
import type { RuleId } from '../rules/types.ts';
import type { Claim } from './battle/driver.ts';
import type { Touch } from './contact.ts';
import { zoneAhead } from './corners.ts';
import { textMark } from './mark.ts';
import { CAR, CONTACT, START, type Tempo } from './params.ts';
import { around } from './seen.ts';
import { halfAt, mod, type Track } from './track.ts';
import type { CarState, EventKind } from './types.ts';

export type IncidentKind = 'contact' | 'limits' | 'advantage';

/** Położenie auta w zapisie incydentu, 20 razy na sekundę. */
export interface Sample {
  readonly t: number;
  /** Metry od linii startu, w bok od osi toru i prędkość w km/h, zaokrąglone. */
  readonly s: number;
  readonly d: number;
  readonly v: number;
}

export interface Evidence {
  readonly driverId: string;
  readonly position: number;
  /** Pozycja w chwili decyzji. */
  after: number;
  readonly speed: number;
  readonly acceleration: number;
  readonly lateral: number;
  readonly tempo: Tempo;
  /** Ile sekund wcześniej ruszyła obrona albo null. */
  readonly defence: number | null;
  readonly path: Sample[];
}

export interface Incident {
  readonly id: number;
  readonly kind: IncidentKind;
  readonly step: number;
  readonly time: number;
  readonly lap: number;
  readonly corner: string;
  /** Sektor 1, 2 albo 3 i odcinek flagowy. */
  readonly sector: number;
  readonly flagSector: number;
  readonly yellow: boolean;
  /** Pierwszy jest ten, kto uderzył albo wyjechał poza tor. */
  readonly cars: Evidence[];
  /** Odległość środków aut wzdłuż toru i w poprzek (m). */
  readonly gap: number | null;
  readonly side: number | null;
  readonly closing: number | null;
  level: 0 | 1 | 2 | 3;
  facts: CollisionFacts | null;
  noted: boolean;
  ruling: (Ruling & { readonly time: number; readonly driverId: string | null }) | null;
}

export interface Penalty {
  readonly driverId: string;
  readonly seconds: number;
  readonly rule: RuleId;
  readonly reason: string;
  readonly incident: number;
  readonly lap: number;
  readonly corner: string;
  readonly time: number;
  /** Kara do odbycia w alei; null to zwykłe sekundy, które można odstać przy zmianie opon. */
  readonly pass: PassKind | null;
  /** Czas odbycia kary w boksie albo null, gdy dolicza się ją do wyniku. */
  served: number | null;
}

/** Dług wobec jednego rywala: pozycja zdobyta poza torem albo pod żółtą flagą. Każdy ma własny czas i własny koniec. */
export interface Debt {
  readonly rivalId: string;
  readonly until: number;
  readonly why: 'cut' | 'yellow';
  readonly incident: number;
  /** Gracz kazał zatrzymać tę pozycję. */
  keep: boolean;
  /** Zrobił to choć raz: odjazd od rywala nie zamyka wtedy sprawy. */
  refused: boolean;
}

interface Excursion {
  readonly late: boolean;
  readonly zone: number;
  /** Kto był przed tym autem, zanim wyjechało. */
  readonly ahead: string[];
  /** Chwila powrotu na tor albo null, gdy auto nadal jest poza nim. */
  back: number | null;
}

interface Episode {
  readonly a: number;
  readonly b: number;
  time: number;
  level: 1 | 2 | 3;
  incident: number | null;
}

interface State {
  /** Odcinek flagowy → do kiedy świeci żółta. */
  yellow: number[];
  /** Odcinki, w których flaga świeciła w poprzednim kroku. */
  lit: boolean[];
  /** Auta, przez które świeci teraz żółta flaga w danym odcinku. */
  cause: string[][];
  limits: number[];
  excursions: Array<Excursion | null>;
  /** Pozycje do oddania, osobno dla każdego auta. */
  duties: Debt[][];
  incidents: Incident[];
  penalties: Penalty[];
  episodes: Episode[];
  paths: Sample[][];
}

/** To, co sędziowie widzą o kierowcy oprócz ruchu auta. */
export interface DriverFacts {
  readonly claim: Claim | null;
  readonly movedAt: number;
}

export type Announce = (
  kind: EventKind,
  car: CarState,
  extra: { rivalId?: string | null; lead?: number; reason?: string; rule?: RuleId | null; corner?: string },
) => void;

const SAMPLE_EVERY = 3;
const BEFORE = 100;
const AFTER = 3;
const round = (v: number, digits: number): number => Math.round(v * digits) / digits;

export class Officials {
  readonly sectors: number;
  state: State;
  /** Trening i kwalifikacje: wyjazd poza tor kasuje okrążenie, a nie prowadzi do kary czasowej. */
  session = false;
  /**
   * Ostatnie okrążenie, na którego końcu auto może zjechać po karę nałożoną teraz; null, gdy zjazdu już nie będzie.
   * Bez alei (undefined) wszystkie kary są czasowe. Ustawia to wyścig, bo sędziowie nie znają alei.
   */
  passUntil: ((car: CarState) => number | null) | undefined;
  private readonly track: Track;
  private readonly announce: Announce;

  constructor(track: Track, cars: number, announce: Announce) {
    this.track = track;
    this.announce = announce;
    this.sectors = Math.round(track.length / GAME.flagSector);
    const each = <T>(make: () => T): T[] => Array.from({ length: cars }, make);
    this.state = {
      // przed startem czas wyścigu jest ujemny, więc „nigdy” musi być dużo wcześniej
      yellow: Array.from({ length: this.sectors }, () => -1000),
      lit: Array.from({ length: this.sectors }, () => false),
      cause: Array.from({ length: this.sectors }, () => []),
      limits: each(() => 0),
      excursions: each(() => null),
      duties: each(() => []),
      incidents: [],
      penalties: [],
      episodes: [],
      paths: each(() => []),
    };
  }

  // ---- stan do zapisu i sieci ----

  save(): State {
    return JSON.parse(JSON.stringify(this.state)) as State;
  }
  load(state: State): void {
    this.state = JSON.parse(JSON.stringify(state)) as State;
  }
  /** Skrót wszystkiego, od czego zależą dalsze decyzje. Próbki toru jazdy są tylko dowodem, więc ich tu nie ma. */
  mark(): number {
    const { paths: _, incidents, ...rest } = this.state;
    return textMark(
      JSON.stringify([rest, incidents.map(({ id, level, noted, ruling }) => [id, level, noted, ruling])]),
    );
  }

  // ---- żółta flaga ----

  sectorOf(distance: number): number {
    return Math.floor((mod(distance, this.track.length) / this.track.length) * this.sectors);
  }

  /** Czy w tym miejscu trzeba zwolnić: odcinek z flagą albo ostatnie metry przed nim. */
  yellowAt(distance: number, time: number): boolean {
    return this.yellowSector(distance, time) !== null;
  }
  /** Numer odcinka, z którego powodu trzeba tu zwolnić, albo null. */
  yellowSector(distance: number, time: number): number | null {
    const near = [this.sectorOf(distance), this.sectorOf(distance + GAME.flagWarning)];
    return near.find((k) => this.state.yellow[k]! > time) ?? null;
  }

  /** Czy żółta flaga w odcinku tego auta albo tuż za nim świeci tylko z jego powodu. */
  private caused(car: CarState, time: number): boolean {
    const { yellow, cause } = this.state;
    const near = [car.distance, car.distance - CAR.length * 4, car.distance + GAME.flagWarning].map((s) =>
      this.sectorOf(s),
    );
    const lit = near.filter((k) => yellow[k]! > time);
    return lit.length > 0 && lit.every((k) => cause[k]!.length === 1 && cause[k]![0] === car.driverId);
  }

  /** Czy żółta flaga świeci w którymkolwiek odcinku między dwoma punktami toru. */
  yellowBetween(from: number, to: number, time: number): boolean {
    const { yellow } = this.state;
    if (!yellow.some((t) => t > time)) return false;
    const last = this.sectorOf(to);
    for (let k = this.sectorOf(from); ; k = (k + 1) % this.sectors) {
      if (yellow[k]! > time) return true;
      if (k === last) return false;
    }
  }

  private flags(cars: readonly CarState[], time: number): void {
    const { yellow, lit, cause } = this.state;
    const until = time + GAME.yellowTail;
    let who: CarState | null = null;
    for (const c of cars) {
      // postój i ogranicznik w alei nikomu na torze nie zagrażają
      if (c.finishTime !== null || c.pit || c.out?.cleared) continue;
      const slow = c.speed < GAME.slowCar && time > START.lights * 2;
      // rozbite auto ma flagę od uderzenia do uprzątnięcia, także zaraz po starcie i zanim stanie
      if (c.trouble?.kind !== 'spin' && !slow && !c.out) continue;
      const at = this.sectorOf(c.distance);
      if (yellow[at]! <= time) cause[at] = [];
      if (!cause[at]!.includes(c.driverId)) cause[at]!.push(c.driverId);
      yellow[at] = until;
      who = c;
    }
    yellow.forEach((t, k) => {
      const now = t > time;
      if (now === lit[k]) return;
      lit[k] = now;
      const car = who ?? cars[0]!;
      const middle = ((k + 0.5) / this.sectors) * this.track.length;
      this.announce(now ? 'yellow' : 'green', car, {
        rule: 'FLAG-02',
        lead: k,
        corner: zoneAhead(this.track, middle).zone.name,
      });
    });
  }

  // ---- zderzenia ----

  /**
   * Zapisuje kontakt. Zwraca siłę, jeśli jest nowa albo większa niż dotąd w tym samym starciu, więc przeciągłe
   * ocieranie się nie powtarza skutków co krok.
   */
  touch(
    t: Touch,
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
    full: boolean,
  ): 0 | 1 | 2 | 3 {
    const a = Math.min(t.striker, t.struck);
    const b = Math.max(t.striker, t.struck);
    const { episodes } = this.state;
    let episode = episodes.find((e) => e.a === a && e.b === b);
    if (episode && time - episode.time > CONTACT.episode) {
      episodes.splice(episodes.indexOf(episode), 1);
      episode = undefined;
    }
    const known = episode?.level ?? 0;
    const striker = cars[t.striker]!;
    const struck = cars[t.struck]!;
    if (episode) episode.time = time;
    else {
      episode = { a, b, time, level: t.level, incident: null };
      episodes.push(episode);
      striker.contacts++;
      struck.contacts++;
    }
    if (t.level <= known) return 0;
    episode.level = t.level;
    this.announce('contact', striker, { rivalId: struck.driverId, lead: t.level, rule: 'WALKA-14' });
    if (!full || striker.finishTime !== null || struck.finishTime !== null) return t.level;
    const collision = this.collisionFacts(t, cars, facts, time);
    const open = episode.incident === null ? null : this.state.incidents[episode.incident]!;
    if (open) {
      // mocniejsze uderzenie w tym samym starciu: ta sama sprawa, tylko poważniejszy skutek
      open.level = t.level;
      open.facts = { ...open.facts!, level: t.level };
    } else {
      const incident = this.open('contact', [t.striker, t.struck], cars, facts, step, time, t);
      incident.facts = collision;
      episode.incident = incident.id;
    }
    return t.level;
  }

  private collisionFacts(
    t: Touch,
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    time: number,
  ): CollisionFacts {
    const party = (i: number, j: number): Party => {
      const me = cars[i]!;
      const other = cars[j]!;
      const { claim, movedAt } = facts[i]!;
      const mine = claim?.rivalId === other.driverId ? claim : null;
      const z = zoneAhead(this.track, me.distance);
      const braking = z.toBrake <= 0 && z.toTurnIn > 0;
      const side = other.lateral >= me.lateral ? 1 : -1;
      return {
        attacking: mine !== null || (me.mode === 'attack' && me.rivalId === other.driverId),
        entitled: mine ? mine.allowed : null,
        tooFast: (mine !== null && mine.ratio > GAME.controlledEntry) || me.trouble?.cause === 'late',
        moved: braking && time - movedAt < 1,
        room: Math.max(0, halfAt(this.track, me.distance) - side * me.lateral - CAR.width / 2),
        helpless: me.trouble !== null && me.trouble.cause !== 'late',
      };
    };
    const striker = cars[t.striker]!;
    return {
      rear: t.rear,
      level: t.level,
      striker: party(t.striker, t.struck),
      struck: party(t.struck, t.striker),
      yellow: this.yellowAt(striker.distance, time),
      firstLap: striker.lap <= 1,
      lostByStriker: 0,
      lostByStruck: 0,
    };
  }

  private open(
    kind: IncidentKind,
    who: readonly number[],
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
    touch: Touch | null = null,
  ): Incident {
    const first = cars[who[0]!]!;
    const second = who[1] === undefined ? null : cars[who[1]]!;
    const at = mod(first.distance, this.track.length);
    const [one, two] = this.track.sectorEnds as readonly [number, number];
    const incident: Incident = {
      id: this.state.incidents.length,
      kind,
      step,
      time,
      lap: first.lap,
      corner: zoneAhead(this.track, first.distance).zone.name,
      sector: at < one ? 1 : at < two ? 2 : 3,
      flagSector: this.sectorOf(at) + 1,
      yellow: this.yellowAt(first.distance, time),
      cars: who.map((i) => {
        const c = cars[i]!;
        const position = this.position(cars, c);
        return {
          driverId: c.driverId,
          position,
          after: position,
          speed: c.speed,
          acceleration: c.acceleration,
          lateral: c.lateral,
          tempo: c.tempo,
          defence: facts[i]!.movedAt > 0 && time - facts[i]!.movedAt < 15 ? time - facts[i]!.movedAt : null,
          path: [...this.state.paths[i]!],
        };
      }),
      gap: second && around(first.distance, second.distance, this.track.length),
      side: second && second.lateral - first.lateral,
      closing: touch?.closing ?? null,
      level: touch?.level ?? 0,
      facts: null,
      noted: false,
      ruling: null,
    };
    this.state.incidents.push(incident);
    return incident;
  }

  /** Miejsce na torze według przejechanej drogi. */
  private position(cars: readonly CarState[], car: CarState): number {
    return 1 + cars.filter((c) => c !== car && c.distance > car.distance).length;
  }

  // ---- limity toru i korzyść ----

  private limitsOf(
    i: number,
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
  ): void {
    const { excursions, incidents, limits } = this.state;
    const car = cars[i]!;
    const outside = !car.pit && Math.abs(car.lateral) - CAR.width / 2 > halfAt(this.track, car.distance);
    const known = excursions[i];
    if (outside && !known && car.finishTime === null) {
      const late = car.trouble?.cause === 'late';
      const zone = zoneAhead(this.track, car.distance).index;
      excursions[i] = { late, zone, ahead: [...(car.trouble?.ahead ?? [])], back: null };
      // wypchnięcie i skutek kolizji nie liczą się do limitów
      const pushed = incidents.some(
        (x) => x.kind === 'contact' && time - x.time < 4 && x.cars.some((c) => c.driverId === car.driverId),
      );
      if (!late || pushed) return;
      const count = ++limits[i]!;
      if (this.session) return;
      const incident = this.open('limits', [i], cars, facts, step, time);
      incident.noted = true;
      this.announce('limits', car, { lead: count, rule: 'LIMIT-02', reason: `wyjazd nr ${count}` });
      this.decide(incident, limitsRuling(count), cars, time);
      return;
    }
    if (!known) return;
    if (outside) known.back = null;
    else known.back ??= time;
    if (known.back === null || time - known.back < 0.5 || car.trouble || car.out) return;
    excursions[i] = null;
    if (this.session || !known.late || car.finishTime !== null) return;
    const gained = cars.filter(
      (c) =>
        known.ahead.includes(c.driverId) && c.distance < car.distance && c.trouble === null && c.finishTime === null,
    );
    // kto stracił pozycję przez zderzenie z tym autem, tego sprawą zajmują się już sędziowie
    const honest = gained.filter((c) => !this.recentContact(c.driverId, car.driverId, time));
    if (honest.length) this.owe(i, honest, 'cut', cars, facts, step, time);
  }

  private recentContact(a: string, b: string, time: number): boolean {
    return this.state.incidents.some(
      (x) =>
        x.kind === 'contact' &&
        x.level > 1 &&
        time - x.time < 12 &&
        x.cars.some((c) => c.driverId === a) &&
        x.cars.some((c) => c.driverId === b),
    );
  }

  private owe(
    i: number,
    rivals: readonly CarState[],
    why: Debt['why'],
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
  ): void {
    const known = this.state.duties[i]!;
    const fresh = rivals.filter((c) => !known.some((d) => d.rivalId === c.driverId));
    if (!fresh.length) return;
    const incident = this.open('advantage', [i, ...fresh.map((c) => cars.indexOf(c))], cars, facts, step, time);
    incident.noted = true;
    // nowy dług nie zmienia czasu starych, a wcześniejsza odmowa go nie dotyczy
    const until = time + GAME.giveBackTime;
    for (const { driverId } of fresh) {
      known.push({ rivalId: driverId, until, why, incident: incident.id, keep: false, refused: false });
      this.announce('giveback', cars[i]!, {
        rivalId: driverId,
        rule: why === 'cut' ? 'LIMIT-03' : 'FLAG-02',
        reason: why === 'cut' ? 'korzyść poza torem' : 'wyprzedzanie pod żółtą flagą',
      });
    }
  }

  /** Wyprzedzenie w odcinku z żółtą flagą: wolno minąć tylko auto, które wypadło, stoi albo samo ustępuje. */
  passed(
    i: number,
    j: number,
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
  ): void {
    const a = cars[i]!;
    const b = cars[j]!;
    if (!this.yellowAt(a.distance, time) || a.finishTime !== null || b.finishTime !== null) return;
    if (a.trouble || b.trouble || b.burst || b.out || this.state.excursions[j] || b.speed < GAME.slowCar) return;
    // flaga ostrzega właśnie przed tym autem, więc kto je omija, niczego nie zyskuje
    if (this.caused(b, time)) return;
    if (Math.abs(a.distance - b.distance) > this.track.length / 2) return;
    if (this.state.duties[j]!.some((d) => d.rivalId === a.driverId)) return;
    // auto, które właśnie wraca po obrocie, dopiero się rozpędza
    if (b.speed < a.speed * 0.6 || this.recentContact(a.driverId, b.driverId, time)) return;
    this.owe(i, [b], 'yellow', cars, facts, step, time);
  }

  keep(i: number, on: boolean): void {
    for (const d of this.state.duties[i]!) {
      d.keep = on;
      d.refused ||= on;
    }
  }

  /** Rywal, któremu auto ma teraz ustąpić, albo null. */
  giveTo(i: number, cars: readonly CarState[]): string | null {
    const debts = this.state.duties[i]!.filter((d) => !d.keep);
    if (!debts.length) return null;
    const me = cars[i]!;
    let best: CarState | null = null;
    for (const c of cars)
      if (
        debts.some((d) => d.rivalId === c.driverId) &&
        c.distance < me.distance + CAR.length &&
        (!best || c.distance > best.distance)
      )
        best = c;
    return best?.driverId ?? null;
  }

  /** Każdy dług rozlicza się osobno. Zwraca true, gdy właśnie skończył się ostatni. */
  private duty(i: number, cars: readonly CarState[], time: number): boolean {
    const debts = this.state.duties[i]!;
    if (!debts.length) return false;
    const me = cars[i]!;
    const settled = debts.filter((debt) => this.settle(debt, me, cars, time));
    if (!settled.length) return false;
    const left = debts.filter((d) => !settled.includes(d));
    this.state.duties[i] = left;
    for (const id of new Set(settled.map((d) => d.incident))) {
      // ostatni dług z tego samego zdarzenia zamyka je bez kary, jeśli żaden wcześniejszy jej nie dał
      const incident = this.state.incidents[id]!;
      if (!incident.ruling && !left.some((d) => d.incident === id))
        this.decide(incident, advantageRuling({ returned: true, rivalGone: false, kept: false }), cars, time);
    }
    return !left.length;
  }

  /** Czy sprawa z tym rywalem jest już zamknięta: oddana, nieaktualna albo ukarana. */
  private settle(debt: Debt, me: CarState, cars: readonly CarState[], time: number): boolean {
    const { rivalId, refused } = debt;
    const rival = cars.find((c) => c.driverId === rivalId)!;
    const returned = rival.distance - me.distance > CAR.length;
    const out =
      rival.finishTime !== null ||
      rival.trouble !== null ||
      rival.pit !== null ||
      rival.burst !== null ||
      rival.out !== null;
    const gone = me.distance - rival.distance > GAME.giveBackGap * Math.max(me.speed, 20);
    const over = gone || time >= debt.until || me.finishTime !== null;
    if (!returned && !out && !over) return false;
    // kto oddawał, a rywal nie skorzystał, ten nie odpowiada za brak skutku; kto odmówił albo minął metę, ten tak
    const kept = !returned && !out && (refused || me.finishTime !== null);
    const ruling = advantageRuling({ returned, rivalGone: !kept, kept: refused });
    if (!kept) {
      this.announce(returned ? 'gaveback' : 'dropped', me, { rivalId, rule: 'WALKA-09', reason: ruling.reason });
      return true;
    }
    // jeden wyjazd to jedno przewinienie, więc druga zatrzymana pozycja z tego samego zdarzenia nie podwaja kary
    const incident = this.state.incidents[debt.incident]!;
    if (!incident.ruling) this.decide(incident, ruling, cars, time);
    return true;
  }

  // ---- decyzje ----

  private decide(incident: Incident, first: Ruling, cars: readonly CarState[], time: number): void {
    const driverId =
      first.guilty === null ? null : (incident.cars[first.guilty === 'striker' ? 0 : 1]?.driverId ?? null);
    const guilty = cars.find((c) => c.driverId === driverId);
    const earlier = this.state.penalties.filter((p) => p.driverId === driverId).length;
    const ruling = guilty && this.passUntil ? escalated(first, earlier, guilty.pass !== null) : first;
    incident.ruling = { ...ruling, time, driverId };
    for (const e of incident.cars)
      e.after = this.position(
        cars,
        cars.find((c) => c.driverId === e.driverId)!,
      );
    const car = cars.find((c) => c.driverId === (driverId ?? incident.cars[0]!.driverId))!;
    const other = incident.cars.find((c) => c.driverId !== car.driverId)?.driverId ?? null;
    if (ruling.outcome === 'penalty') {
      const { rule, reason, seconds, pass = null } = ruling;
      const { id, lap, corner } = incident;
      this.charge(car, { seconds, rule, reason, incident: id, lap, corner, time, pass });
    }
    if (incident.kind === 'advantage' && ruling.outcome === 'none') return;
    if (incident.kind === 'limits' && ruling.outcome === 'none') return;
    if (incident.kind === 'contact' && (incident.level === 1 || ruling.outcome === 'none')) return;
    this.announce('ruling', car, {
      rivalId: other,
      lead: ruling.seconds,
      reason: `${ruling.pass ?? ruling.outcome}|${ruling.reason}`,
      rule: ruling.rule,
      corner: incident.corner,
    });
  }

  /** Kara nałożona przed startem próby. Nie ma za nią incydentu, więc jego numer to -1. */
  give(car: CarState, seconds: number, time: number, pass: PassKind | null = null): void {
    const reason = 'kara nałożona przed próbą';
    this.charge(car, {
      ...{ seconds: pass ? missedPass(pass) : seconds, rule: pass ? 'KARA-03' : 'KARA-02', reason },
      ...{ incident: -1, lap: 0, corner: '', time, pass },
    });
  }

  /** Jedyne miejsce, w którym auto dostaje karę. Sekundy za przejazd liczą się od razu i znikają po jego odbyciu. */
  private charge(car: CarState, penalty: Omit<Penalty, 'driverId' | 'served'>): void {
    const { seconds, pass } = penalty;
    car.penalty += seconds;
    this.state.penalties.push({ ...penalty, driverId: car.driverId, served: null });
    if (!pass) return;
    car.passPenalty += seconds;
    const until = this.passUntil?.(car) ?? null;
    if (until !== null) car.pass = { kind: pass, until };
    else this.announce('unserved', car, { lead: seconds, reason: pass, rule: 'KARA-03' });
  }

  /** Przejazd albo Stop & Go odbyte w alei: doliczone za nie sekundy znikają. */
  passServed(car: CarState, time: number): void {
    const kind = car.pass?.kind;
    // wcześniejsza kara mogła zostać nieodbyta: czeka zawsze najwyżej jedna, ta ostatnia
    const penalty = this.state.penalties.findLast((p) => p.driverId === car.driverId && p.pass && p.served === null);
    if (!kind || !penalty) return;
    penalty.served = time;
    car.penalty -= penalty.seconds;
    car.passPenalty -= penalty.seconds;
    car.pass = null;
    this.announce('served', car, { reason: kind, rule: 'KARA-03' });
  }

  /** Termin minął albo wyścig się skończył: sekundy zostają w wyniku i kary nie da się już odbyć. */
  passMissed(car: CarState): void {
    if (!car.pass) return;
    const { kind } = car.pass;
    car.pass = null;
    this.announce('unserved', car, { lead: missedPass(kind), reason: kind, rule: 'KARA-03' });
  }

  /** Kary odbyte na stanowisku: każda jest odtąd zamknięta i nie dolicza się do wyniku. */
  serve(car: CarState, seconds: number, time: number): void {
    let left = seconds;
    for (const p of this.state.penalties) {
      if (p.driverId !== car.driverId || p.served !== null || p.pass || p.seconds > left) continue;
      p.served = time;
      left -= p.seconds;
    }
    car.penalty -= seconds - left;
  }

  /** final: wyścig się kończy, więc wszystkie sprawy trzeba zamknąć teraz. */
  private review(cars: readonly CarState[], time: number, final: boolean): void {
    for (const x of this.state.incidents) {
      if (x.ruling || x.kind !== 'contact') continue;
      const age = time - x.time;
      if (!x.noted && (age >= GAME.notedAfter || final)) {
        x.noted = true;
        if (x.level > 1)
          this.announce(
            'noted',
            cars.find((c) => c.driverId === x.cars[0]!.driverId)!,
            {
              rivalId: x.cars[1]!.driverId,
              lead: x.level,
              corner: x.corner,
            },
          );
      }
      if (age < GAME.decidedAfter && !final) continue;
      const lost = x.cars.map((e) => {
        const now = this.position(
          cars,
          cars.find((c) => c.driverId === e.driverId)!,
        );
        return Math.max(0, now - e.position);
      });
      const facts = { ...x.facts!, lostByStriker: lost[0]!, lostByStruck: lost[1]! };
      x.facts = facts;
      this.decide(x, this.once(x, collisionRuling(facts)), cars, time);
    }
  }

  /** Jeden błąd to jedna kara: następne kontakty z tego samego zdarzenia należą do już rozstrzygniętej sprawy. */
  private once(x: Incident, ruling: Ruling): Ruling {
    if (ruling.outcome !== 'penalty') return ruling;
    const guilty = x.cars[ruling.guilty === 'striker' ? 0 : 1]!.driverId;
    const same = this.state.incidents.find(
      (y) =>
        y !== x && y.ruling?.outcome === 'penalty' && y.ruling.driverId === guilty && Math.abs(x.time - y.time) < 5,
    );
    return same
      ? { ...ruling, outcome: 'none', seconds: 0, reason: `kara już w incydencie nr ${same.id + 1}` }
      : ruling;
  }

  private samples(cars: readonly CarState[], step: number, time: number): void {
    if (step % SAMPLE_EVERY !== 0) return;
    const { paths, incidents } = this.state;
    cars.forEach((c, i) => {
      const list = paths[i]!;
      list.push({
        t: round(time, 100),
        s: round(mod(c.distance, this.track.length), 10),
        d: round(c.lateral, 100),
        v: Math.round(c.speed * 3.6),
      });
      if (list.length > BEFORE) list.shift();
    });
    for (let k = incidents.length - 1; k >= 0; k--) {
      const x = incidents[k]!;
      if (time - x.time > AFTER + 1) break;
      if (time - x.time <= AFTER)
        for (const e of x.cars) e.path.push(paths[cars.findIndex((c) => c.driverId === e.driverId)]!.at(-1)!);
    }
  }

  /** Raz na krok, po wszystkich ruchach i pomiarach. Zwraca auta, które właśnie zamknęły sprawę oddania pozycji. */
  update(
    cars: readonly CarState[],
    facts: readonly DriverFacts[],
    step: number,
    time: number,
    final: boolean,
  ): number[] {
    this.samples(cars, step, time);
    this.flags(cars, time);
    cars.forEach((_, i) => this.limitsOf(i, cars, facts, step, time));
    const closed = cars.flatMap((_, i) => (this.duty(i, cars, time) ? [i] : []));
    if (this.state.incidents.length) this.review(cars, time, final);
    return closed;
  }
}
