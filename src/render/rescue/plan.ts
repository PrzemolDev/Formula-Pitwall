/**
 * Skąd i jak służby zabierają auto z danego miejsca. Same liczby, bez grafiki. Wystarczą dane toru, które i tak istnieją:
 * bandy, ściany budynków, trybuny, aleja i to, co stoi za bandą. Nowy tor działa więc bez żadnego wpisu, a w planie toru
 * (`rescue` w places.ts) można podać punkty dojazdu i poprawić wybrany odcinek.
 */
import { underRoof } from '../../sim/water.ts';
import { mod, wallFace, type Track } from '../../sim/track.ts';
import type { CrowdStand } from '../scene/seats.ts';
import type { Ground } from '../trackside/ground.ts';
import { houseAt } from '../trackside/houses.ts';
import { clearOfTrack, type TrackObject } from '../trackside/objects.ts';
import type { Place, Side, TrackPlan } from '../trackside/places.ts';

/**
 * dzwig: wóz staje za bandą i przenosi auto nad nią. pobocze: banda jest daleko, więc wóz wjeżdża na szerokie pobocze i
 * staje jak najdalej od jezdni. oslona: za bandą nie ma miejsca, więc porządkowi zasłaniają auto parawanem.
 */
export type Method = 'dzwig' | 'pobocze' | 'oslona';

/** Połowa szerokości wozu i odstęp od bandy (m). */
export const TRUCK_HALF = 1.25;
const OFF_WALL = 0.75;
/** Najdalszy zasięg ramienia (m) i tyle metrów wóz stoi od auta na poboczu. */
export const REACH = 12;
const ON_VERGE = 9;
/** Wóz staje najwyżej tyle metrów od auta wzdłuż bandy. */
const ALONG = [0, -3, 3, -6, 6, -9, 9] as const;
/** Zajmowana przez stojący wóz długość: za dźwigiem jest platforma, przed nim kabina (m). */
export const TRUCK = { back: 6.9, front: 2.9 } as const;
/** Najdłuższy widoczny dojazd i odjazd (m). */
const WAY = 48;
const STEP = 3;
/** Porządkowi biegną za bandą z najbliższego posterunku, ale najwyżej z tak daleka (m). */
const RUN = 20;

export interface RescuePlan {
  readonly method: Method;
  readonly side: Side;
  /** Miejsce auta. */
  readonly s: number;
  readonly lateral: number;
  /** Miejsce podstawy dźwigu: metry od linii startu i od osi toru, bez znaku. */
  readonly at: number;
  readonly away: number;
  /** W którą stronę toru wóz stoi przodem. */
  readonly dir: Side;
  /** Długość dojazdu i odjazdu. Ujemny odjazd: wóz cofa tą samą drogą. */
  readonly from: number;
  readonly to: number;
  /** Nad bandą jest siatka, więc auto idzie wyżej. */
  readonly high: boolean;
  /** Skąd wzdłuż toru przychodzą porządkowi i jak daleko od osi toru czekają. */
  readonly crewFrom: number;
  readonly crewAway: number;
}

export interface Site {
  readonly track: Track;
  readonly ground: Ground;
  readonly plan: TrackPlan;
  readonly objects: readonly TrackObject[];
  readonly stands: readonly CrowdStand[];
}

/** To, przez co wóz nie przejedzie: metry zajęte za bandą od, do i w obie strony wzdłuż toru. */
const SOLID: Readonly<Partial<Record<TrackObject['kind'], readonly [number, number, number]>>> = {
  posterunek: [1.2, 4.2, 1.6],
  kamera: [1.2, 4.2, 1.6],
  fotograf: [0.4, 1.8, 2],
  woz: [2, 5, 3.4],
  telebim: [0.5, 6, 6],
  wieza: [0.5, 5, 3],
  zegar: [0.8, 2.6, 1.4],
};

/** Od linii startu w najkrótszą stronę. */
const gap = (a: number, b: number, length: number): number => mod(a - b + length / 2, length) - length / 2;

export class RescueSites {
  private readonly site: Site;
  constructor(site: Site) {
    this.site = site;
  }

  wall(s: number, side: Side): number {
    const { ground, track } = this.site;
    const wall = ground.barrier(mod(s, track.length), side);
    return Number.isFinite(wall) ? wall : wallFace(track, s, side);
  }

  /** Ile metrów za bandą jest wolnych: do ściany, trybuny, alei albo innego odcinka toru. */
  depth(at: number, side: Side): number {
    const { track, ground, stands } = this.site;
    const s = mod(at, track.length);
    const lane = ground.laneAt(s);
    if (lane !== null && lane * side > 0) return 0;
    const wall = this.wall(s, side);
    let most = houseAt(track, s, side, STEP) - wall;
    const p = ground.path.at(s);
    for (const stand of stands) {
      const [from, to] = stand.s;
      const row = stand.rows[0];
      if (!row || stand.side !== side || mod(s - from, track.length) > mod(to - from, track.length)) continue;
      const lateral = ([x, , z]: readonly [number, number, number]): number =>
        ((z - p.z) * p.tx - (x - p.x) * p.tz) * side;
      const along = ([x, , z]: readonly [number, number, number]): number => (x - p.x) * p.tx + (z - p.z) * p.tz;
      const [u, v] = [along(row.a), along(row.b)];
      const t = u === v ? 0.5 : Math.min(1, Math.max(0, u / (u - v)));
      most = Math.min(most, lateral(row.a) + (lateral(row.b) - lateral(row.a)) * t - 1.4 - wall);
    }
    for (const room of [6, 3.4]) if (!clearOfTrack(track, s, side * (wall + room), 2)) most = Math.min(most, room - 2);
    return Math.max(0, most);
  }

  /** Czy na tym skrawku za bandą stoi budka, kamera albo coś innego. */
  private taken(s: number, side: Side, from: number, to: number): boolean {
    const { objects, track } = this.site;
    return objects.some((o) => {
      const solid = SOLID[o.kind];
      if (!solid || o.side !== side || Math.abs(gap(o.s, s, track.length)) > solid[2] + STEP / 2) return false;
      const shift = o.away === undefined ? 0 : o.away - this.wall(o.s, side) - (solid[0] + solid[1]) / 2;
      return solid[0] + shift < to && solid[1] + shift > from;
    });
  }

  /** Miejsca policzone wcześniej, co metr: plan jednego auta pyta o te same po wiele razy, a powstaje w trakcie wyścigu. */
  private readonly lanes = new Map<number, number | null>();
  private lane(at: number, side: Side): number | null {
    const s = Math.round(mod(at, this.site.track.length));
    const key = s * side || side / 2;
    let lane = this.lanes.get(key);
    if (lane === undefined) this.lanes.set(key, (lane = this.findLane(s, side)));
    return lane;
  }

  /** Miejsce środka wozu za bandą: przy niej, a obok budki sędziów trochę dalej. Null: nie przejedzie. */
  private findLane(s: number, side: Side): number | null {
    const depth = this.depth(s, side);
    for (const off of [OFF_WALL + TRUCK_HALF, 5.8]) {
      if (depth < off + TRUCK_HALF + 0.15) return null;
      if (!this.taken(s, side, off - TRUCK_HALF, off + TRUCK_HALF)) return this.wall(s, side) + off;
    }
    return null;
  }

  /** Miejsce wozu na trasie dojazdu, tyle metrów od punktu postoju. Null: tędy się nie da. */
  way(plan: Pick<RescuePlan, 'method' | 'side' | 'at' | 'away'>, metres: number): number | null {
    const s = plan.at + metres;
    if (plan.method === 'dzwig') return this.lane(s, plan.side);
    const away = Math.min(plan.away, this.wall(s, plan.side) - OFF_WALL - TRUCK_HALF);
    return away >= plan.away - 3 ? away : null;
  }

  private length(plan: Pick<RescuePlan, 'method' | 'side' | 'at' | 'away'>, dir: Side): number {
    let long = 0;
    while (long < WAY && this.way(plan, dir * (long + STEP)) !== null) long += STEP;
    return long;
  }

  /** Najbliższe miejsce toru i odległość od osi dla punktu na mapie, szukane od podanego miejsca. */
  private project(x: number, z: number, from: number): { readonly s: number; readonly lateral: number } {
    const { path } = this.site.ground;
    let s = from;
    for (let k = 0; k < 3; k++) {
      const p = path.at(s);
      s += (x - p.x) * p.tx + (z - p.z) * p.tz;
    }
    const p = path.at(s);
    return { s, lateral: (z - p.z) * p.tx - (x - p.x) * p.tz };
  }

  /**
   * Odległość stojącego wozu od osi toru. Wóz jest prosty, a banda na łuku nie, więc liczą się rogi od strony toru.
   * Null: cały się tu nie zmieści.
   */
  private stand(at: number, side: Side, dir: Side): number | null {
    const middle = this.lane(at, side);
    if (middle === null) return null;
    const p = this.site.ground.path.at(at);
    const corner = (away: number, x: number, across: number): { readonly s: number; readonly out: number } => {
      const lateral = side * (away + across);
      const [ax, az] = [p.x + p.tx * dir * x - p.tz * lateral, p.z + p.tz * dir * x + p.tx * lateral];
      const found = this.project(ax, az, at + dir * x);
      return { s: found.s, out: side * found.lateral };
    };
    const along = [-TRUCK.back, -TRUCK.back / 2, 0, TRUCK.front];
    let away = middle;
    for (let k = 0; k < 3; k++)
      away += Math.max(
        0,
        ...along.map((x) => {
          const c = corner(away, x, -TRUCK_HALF);
          return this.wall(c.s, side) + OFF_WALL / 2 - c.out;
        }),
      );
    for (const x of along) {
      const near = corner(away, x, -TRUCK_HALF);
      const far = corner(away, x, TRUCK_HALF);
      const wall = this.wall(far.s, side);
      if (far.out + 0.1 > wall + this.depth(far.s, side)) return null;
      if (this.taken(far.s, side, near.out - wall, far.out - wall)) return null;
    }
    return away;
  }

  plan(distance: number, lateral: number): RescuePlan {
    const { track, plan } = this.site;
    const { length } = track;
    const s = mod(distance, length);
    const side: Side = lateral < 0 ? -1 : 1;
    const own = plan.rescue?.spots?.find(
      (x) => x.side === side && mod(s - x.from, length) <= mod(x.to - x.from, length),
    );
    const wall = this.wall(s, side);
    const across = wall - Math.abs(lateral);
    const access = this.nearest(plan.rescue?.access ?? [...plan.gates, ...plan.vehicles], s, side);
    // wóz przyjeżdża od strony najbliższego punktu dojazdu i dalej jedzie w tę samą stronę
    const toward: Side = access > 0 ? -1 : 1;
    const post = this.nearest(plan.posts, s, side);
    const crew = {
      crewFrom: Math.max(-RUN, Math.min(RUN, post === Infinity ? RUN : post)),
      crewAway: wall + Math.min(0.95, Math.max(0.35, this.depth(s, side) / 2)),
    };
    const high = plan.fences.some(
      ([from, to, on]) => on === side && mod(s - from + 8, length) <= mod(to - from, length) + 16,
    );
    const base = { side, s, lateral, high, ...crew };
    const covered: RescuePlan = { ...base, method: 'oslona', at: s, away: wall, dir: 1, from: 0, to: 0 };
    if (own?.how === 'oslona' || underRoof(track, s) > 0) return covered;
    const ways = (found: Pick<RescuePlan, 'method' | 'side' | 'at' | 'away'>, dir: Side): RescuePlan => {
      const from = this.length(found, -dir as Side);
      const to = this.length(found, dir);
      return { ...base, ...found, dir, from, to: to >= 20 || to >= from ? to : -from };
    };
    if (across > REACH - OFF_WALL - TRUCK_HALF) {
      const found = { method: 'pobocze', side, at: s, away: own?.away ?? Math.abs(lateral) + ON_VERGE } as const;
      return { ...ways(found, toward), crewAway: found.away + TRUCK_HALF + 0.7, crewFrom: 0 };
    }
    let best: RescuePlan | null = null;
    for (const m of ALONG)
      for (const dir of [toward, -toward as Side]) {
        const at = mod(s + m, length);
        const away = own?.away ?? this.stand(at, side, dir);
        if (away === null || Math.hypot(m, away - Math.abs(lateral)) > REACH) continue;
        const found = ways({ method: 'dzwig', side, at, away }, dir);
        const worth = (p: RescuePlan): number =>
          Math.min(p.from, 30) + Math.min(Math.abs(p.to), 30) - 2 * Math.abs(gap(p.at, s, length));
        if (!best || worth(found) > worth(best)) best = found;
      }
    return best ?? covered;
  }

  /** Metry wzdłuż toru do najbliższego miejsca z listy po tej stronie, ze znakiem, albo nieskończoność. */
  private nearest(places: readonly Place[], s: number, side: Side): number {
    let best = Infinity;
    for (const p of places) {
      if (p.side !== side) continue;
      const d = gap(p.s, s, this.site.track.length);
      if (Math.abs(d) < Math.abs(best)) best = d;
    }
    return best;
  }
}
