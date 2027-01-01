/** Gdzie przy torze jest wolne miejsce: jezdnia, pobocze, banda i mur alei serwisowej. Bez grafiki. */
import { along, uOf, type PitLane } from '../../sim/pit/lane.ts';
import { halfAt, type Track } from '../../sim/track.ts';
import type { PathPoint, ScenePath } from '../scene/path.ts';
import { Frame, type V3 } from './kit.ts';
import { houseAt } from './houses.ts';
import type { Place, Side } from './places.ts';

/** Znak na poboczu stoi tyle metrów za krawędzią jezdni, a na ulicy wisi na bandzie tyle metrów nad nią. */
const VERGE = 4.2;
export const WALL_MOUNT = 1.35;
/** Znak nie dotyka ściany budynku i nie wystaje nad jezdnię (m). */
const FROM_HOUSE = 0.12;
const FROM_ROAD = 0.3;
/** Tędy jadą auta w alei: pół auta z zapasem po obu stronach jej osi (m). Nad tym pasem nic nie wisi. */
const LANE_HALF = 2.4;

export interface Stand {
  /** Odległość środka obiektu od osi toru, zawsze dodatnia. */
  readonly away: number;
  /** Obiekt wisi na bandzie zamiast stać na własnych nogach. */
  readonly wall: boolean;
}

export class Ground {
  readonly path: ScenePath;
  /** Połowa szerokości jezdni na linii startu. */
  readonly half: number;
  readonly lane: PitLane | null;
  private readonly track: Track;

  constructor(path: ScenePath, track: Track, lane: PitLane | null) {
    this.path = path;
    this.half = halfAt(track, 0);
    this.lane = lane;
    this.track = track;
  }
  /** Oś alei serwisowej obok tego miejsca toru (m od osi toru, ze znakiem strony) albo null. */
  laneAt(s: number): number | null {
    const { lane, path } = this;
    if (!lane) return null;
    const rel = s > path.len / 2 ? s - path.len : s;
    if (rel < lane.s[0]! || rel > lane.s[lane.n - 1]!) return null;
    return along(lane, lane.lateral, uOf(lane, rel));
  }
  /** Najdalej, dokąd może sięgać rzecz stojąca na murze między torem a aleją (m od osi toru). */
  beforeLane(s: number, side: Side): number {
    const lane = this.laneAt(s);
    if (lane === null || lane * side < 0) return Infinity;
    const free = Math.abs(lane) - LANE_HALF;
    return this.barrier(s, side) < free ? free : Infinity;
  }
  /** Odległość bandy albo muru alei od osi toru. */
  barrier(s: number, side: Side): number {
    const wall = this.path.BD?.[side > 0 ? 1 : 0][this.path.idx(s)[0]] ?? Infinity;
    const lane = this.laneAt(s);
    if (lane === null || lane * side < 0) return wall;
    const { city, pitWall = 4.4 } = this.path.cfg;
    const between = city ? Math.abs(lane) - 4.7 : Math.min(11.6, Math.abs(lane) - pitWall);
    if (between >= halfAt(this.track, s) + 1.1) return city ? Math.min(wall, between) : between;
    // przy wjeździe i wyjeździe nie ma muru: znak stoi dopiero za aleją
    return Math.abs(lane) + (city ? 4.7 : 7.4);
  }
  /**
   * Odsuwa znak wiszący na bandzie od ściany budynku i od alei serwisowej. Gdy między nimi a jezdnią jest za ciasno, znak się zmniejsza:
   * scale mówi, jaka część szerokości się mieści. face: narożniki znaku w zwykłym miejscu, bo tablica stoi skosem
   * i jest odchylona, więc sama szerokość nie wystarcza. over: ile metrów wolno jej wisieć nad skrajem jezdni.
   */
  beforeHouse(stand: Stand, { s, side }: Place, face: readonly V3[], over = 0): { away: number; scale: number } {
    if (!stand.wall) return { away: stand.away, scale: 1 };
    const p = this.path.at(s);
    const across = face.map(([x, , z]) => ((z - p.z) * p.tx - (x - p.x) * p.tz) * side - stand.away);
    const [from, to] = [Math.min(...across), Math.max(...across)];
    const most = Math.min(houseAt(this.track, s, side) - FROM_HOUSE, this.beforeLane(s, side));
    if (stand.away + to <= most) return { away: stand.away, scale: 1 };
    const least = halfAt(this.track, s) + FROM_ROAD - over;
    const scale = Math.min(1, Math.max(0, most - least) / (to - from));
    return { away: most - to * scale, scale };
  }
  /** Miejsce na tablicę o podanej szerokości, która nie wchodzi ani na jezdnię, ani w bandę. */
  board({ s, side, away, inset = 0 }: Place, width: number): Stand {
    if (away !== undefined) return { away, wall: false };
    const wall = this.barrier(s, side);
    const half = halfAt(this.track, s);
    const from = half + 0.9 + width / 2;
    const to = wall - width / 2 - 0.5;
    if (to >= from) return { away: Math.min(half + VERGE + width / 2, to), wall: false };
    return { away: wall + Math.min(0.35, width / 6) - inset, wall: true };
  }
  /** Miejsce małej tabliczki na bandzie. Za szerokim poboczem byłaby za daleko, więc tam stoi na własnych nogach. */
  onBarrier({ s, side, away, inset = 0 }: Place): Stand {
    if (away !== undefined) return { away, wall: false };
    const wall = this.barrier(s, side) + 0.3;
    const far = halfAt(this.track, s) + 7;
    return wall <= far ? { away: wall - inset, wall: true } : { away: far, wall: false };
  }
  /**
   * O ile kierunek kamery różni się od kierunku toru w tym miejscu (rad). Kamera wygładza kierunek i spóźnia się
   * za autem, więc w ciasnym zakręcie napis ustawiony do toru stałby dla niej bokiem.
   */
  turn(s: number): number {
    const here = this.path.at(s);
    let [x, z] = [0, 0];
    for (let d = -55; d <= 15; d += 5) {
      const p = this.path.at(s + d);
      x += p.tx;
      z += p.tz;
    }
    return Math.atan2(here.tx * z - here.tz * x, here.tx * x + here.tz * z);
  }
  /** Punkt obok toru na wysokości ziemi: na zboczu banda i słupki stoją wyżej albo niżej niż jezdnia. */
  at(s: number, lateral: number, up = 0): PathPoint {
    const p = this.path.at(s, lateral, up);
    const { GY } = this.path;
    if (GY && Math.abs(lateral) > halfAt(this.track, s) + 1) p.y = GY(p.x, p.z) + up;
    return p;
  }
  /** Układ obiektu: f biegnie z kierunkiem jazdy, yaw obraca go w prawo (rad). */
  frame(s: number, lateral: number, { up = 0, yaw = 0 } = {}): Frame {
    const p = this.at(s, lateral);
    return Frame.facing({ x: p.x, y: p.y + up, z: p.z }, Math.atan2(p.tz, p.tx) + yaw);
  }
}
