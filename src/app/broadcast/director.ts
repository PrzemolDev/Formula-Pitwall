/**
 * Automatyczny reżyser: wybiera, kogo pokazać i z której kamery. Ocenia to, co widać z trybun: odstępy, wyprzedzenia,
 * postoje, wypadki i finisz. Nie zna poleceń, tempa, baterii ani planów rywali. Niczego nie zmienia w wyścigu.
 */
import type { Angle } from '../../render/broadcast/angles.ts';
import { WORK } from '../../render/rescue/timeline.ts';
import type { Race } from '../../sim/race.ts';
import type { CarState, EventKind } from '../../sim/types.ts';

/** Ujęcie trwa co najmniej tyle sekund, a po tylu warto zmienić kamerę albo auto. */
export const SHORTEST = 5;
const LONGEST = 14;
/** Inne auto najwcześniej po tylu sekundach, chyba że stało się coś ważnego. */
export const SAME_CAR = 8;
/** Do poprzednio pokazywanej pary kamera wraca najwcześniej po tylu sekundach. */
const NO_RETURN = 12;
/** Zdarzenie jest ciekawe przez tyle sekund. */
const FRESH = 7;
/** Od takiego odstępu (s) auta walczą. */
const CLOSE = 1.2;
/** O tyle punktów nowe auto musi być ciekawsze od obecnego, żeby kamera je zmieniła. */
const MARGIN = 1.5;

export interface Choice {
  readonly follow: string;
  readonly angle: Angle;
}
interface Note {
  readonly at: number;
  readonly points: number;
}
/** Zdarzenia, które przyciągają kamerę. Zamiana pozycji przez zjazd do boksu nie jest wyprzedzeniem i tu nie trafia. */
const POINTS: Readonly<Partial<Record<EventKind, number>>> = { pass: 9, retired: 14, spin: 10, burst: 8, cleared: 4 };

const URGENT = 9.5;
/**
 * Praca służb przy wraku. Pod neutralizacją nikt nie walczy, więc reżyser tnie na nią od razu, a w zwykłej jeździe
 * wygrywa z nią każda walka.
 */
const SERVICES = { neutral: URGENT, racing: 3.5 } as const;
/** Kolejność ujęć walki i samotnej jazdy. */
const DUEL: readonly Angle[] = ['side', 'heli', 'air', 'side', 'board'];
const ALONE: readonly Angle[] = ['side', 'air', 'board'];

export class Director {
  private follow = '';
  private angle: Angle = 'heli';
  private since = 0;
  private sinceCar = 0;
  private turn = 0;
  private clock = 0;
  private read = -1;
  private readonly notes = new Map<string, Note>();
  /** Kiedy kamera ostatnio opuściła to auto (s zegara reżysera). */
  private readonly left = new Map<string, number>();
  private readonly gaps = new Map<string, { gap: number; at: number; closing: number }>();

  /** Zaczyna od nowa: po włączeniu, po przewinięciu i w nowym wyścigu. */
  reset(follow: string): void {
    this.follow = follow;
    this.angle = 'heli';
    this.since = this.sinceCar = 0;
    this.read = -1;
    this.notes.clear();
    this.left.clear();
    this.gaps.clear();
  }

  /**
   * dt: prawdziwy czas (s), więc przyspieszona powtórka nie skacze między ujęciami. usable: czy ta kamera widzi teraz
   * dobrze to auto. calm: gracz prosi o spokojny obraz, więc zostaje śmigłowiec.
   */
  update(race: Race, dt: number, calm: boolean, usable: (angle: Angle, car: CarState) => boolean): Choice {
    this.clock += dt;
    this.since += dt;
    this.sinceCar += dt;
    this.listen(race);
    const cars = race.order();
    const scores = new Map(cars.map((c, i) => [c.driverId, this.score(race, cars, i)]));
    const now = scores.get(this.follow) ?? -Infinity;
    let best = this.follow;
    let most = now;
    for (const [id, score] of scores) {
      const away = this.clock - (this.left.get(id) ?? -Infinity);
      const fair = score - (away < NO_RETURN && score < URGENT ? 100 : 0);
      if (fair > most) [best, most] = [id, fair];
    }
    const urgent = most >= URGENT && now < URGENT - 2;
    // na tym aucie nie ma już czego oglądać: jest po mecie albo zabrały je służby
    const over = now < -50;
    const may = (this.sinceCar >= SAME_CAR && this.since >= SHORTEST) || ((urgent || over) && this.since >= 2);
    if (best !== this.follow && may && (most > now + MARGIN || over)) {
      this.left.set(this.follow, this.clock);
      this.follow = best;
      this.sinceCar = 0;
      this.pick(race, calm, usable);
    } else {
      const car = cars.find((c) => c.driverId === this.follow);
      const lost = this.angle !== 'heli' && !!car && !usable(this.angle, car);
      if ((lost && this.since >= 1.5) || this.since >= LONGEST) this.pick(race, calm, usable);
    }
    if (calm) this.angle = 'heli';
    return { follow: this.follow, angle: this.angle };
  }

  private pick(race: Race, calm: boolean, usable: (angle: Angle, car: CarState) => boolean): void {
    const car = race.car(this.follow);
    const before = this.angle;
    this.since = 0;
    this.angle = 'heli';
    if (calm) return;
    if (car.out) {
      if (usable('side', car)) this.angle = 'side';
      return;
    }
    const plan = (this.gaps.get(this.follow)?.gap ?? 99) < CLOSE ? DUEL : ALONE;
    for (let i = 0; i < plan.length; i++) {
      const next = plan[(this.turn + i) % plan.length]!;
      if (next === before || (next !== 'heli' && !usable(next, car))) continue;
      this.turn = (this.turn + i + 1) % plan.length;
      this.angle = next;
      return;
    }
  }

  private listen(race: Race): void {
    if (this.read < 0 || this.read > race.events.length) this.read = race.events.length;
    for (; this.read < race.events.length; this.read++) {
      const { kind, driverId, rivalId, lead } = race.events[this.read]!;
      const points = kind === 'contact' && lead >= 2 ? 7 + lead : POINTS[kind];
      if (!points) continue;
      this.notes.set(driverId, { at: race.time, points });
      if (kind === 'contact' && rivalId && !this.notes.has(rivalId))
        this.notes.set(rivalId, { at: race.time, points: 6 });
    }
  }

  /** Jak ciekawie jest teraz wokół tego auta. */
  private score(race: Race, cars: readonly CarState[], i: number): number {
    const car = cars[i]!;
    const { driverId: id, finishTime, out, pit } = car;
    const note = this.notes.get(id);
    const fresh = note && race.time - note.at < FRESH && race.time >= note.at ? note.points : 0;
    if (out?.cleared) return fresh || -100;
    if (out) {
      const { control } = race;
      const clearAt = control?.state.hazards.find((h) => h.driverId === id)?.clearAt ?? null;
      const working = clearAt !== null && clearAt - race.time < WORK;
      return fresh || (working ? SERVICES[control?.neutral ? 'neutral' : 'racing'] : -60);
    }
    if (finishTime !== null) return race.time - finishTime < 3 ? 8 - i : -100;
    // czoło stawki jest zawsze trochę ważniejsze
    let score = 2 - i * 0.25;
    if (pit) score = pit.stop ? 5.5 : 3;
    const ahead = cars[i - 1];
    if (ahead && !pit && !ahead.pit && !ahead.out && ahead.finishTime === null && car.speed > 15) {
      const gap = (ahead.distance - car.distance) / car.speed;
      const old = this.gaps.get(id);
      if (!old || race.time - old.at >= 1 || race.time < old.at)
        this.gaps.set(id, { gap, at: race.time, closing: old && race.time > old.at ? old.gap - gap : 0 });
      const closing = this.gaps.get(id)!.closing;
      if (gap < CLOSE && !race.control?.neutral) score += 5 * (1 - gap / CLOSE) + (3 - i * 0.3);
      if (gap < 3 && closing > 0.05) score += Math.min(1.5, closing * 5);
    } else this.gaps.delete(id);
    // ostatnie okrążenie: najważniejszy jest finisz czołówki
    if (car.lap === race.config.laps && race.track.length * race.config.laps - car.distance < 900) score += 4 - i * 0.5;
    return score + fresh;
  }
}
