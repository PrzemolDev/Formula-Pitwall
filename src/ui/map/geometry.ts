/**
 * Geometria minimapy: czyste funkcje bez Reacta i bez stanu wyścigu. Wszystkie wyniki są w pikselach ekranu, więc
 * grubość linii i znaczniki wyglądają tak samo na każdym torze. Liczy się raz po zmianie toru, stref albo rozmiaru.
 */
import { mod, sample, type Track } from '../../sim/track.ts';

export type Point = readonly [number, number];

/** To, czego mapa potrzebuje od alei serwisowej. Pasuje do PitLane, ale mapa działa także bez alei. */
export interface LaneShape {
  readonly n: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** Droga na torze względem linii startu i strona toru: 1 to prawa. */
  readonly s: Float64Array;
  readonly side: -1 | 1;
  readonly garages: -1 | 1;
  readonly enter: number;
  readonly leave: number;
  readonly exit: number;
}

export interface ZoneShape {
  readonly detection: number;
  readonly activation: number;
  readonly end: number;
}

/** Obrys toru, obrócony tak samo jak widok całego toru z helikoptera: zachód na górze. */
export function outline(track: Track, step: number): { d: string; box: string } {
  const points: string[] = [];
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < track.n; i += step) {
    const x = -track.z[i]!;
    const y = track.x[i]!;
    points.push(`${x.toFixed(0)} ${y.toFixed(0)}`);
    [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  }
  const m = 110;
  return { d: `M${points.join('L')}Z`, box: `${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}` };
}

/** Odcinek toru w metrach od linii. Odcinek przez linię mety to dwa kawałki: do końca okrążenia i od jego początku. */
export function pieces(length: number, from: number, to: number): Array<readonly [number, number]> {
  if (to - from >= length) return [[0, length]];
  const a = mod(from, length);
  const b = mod(to, length);
  if (b > a) return [[a, b]];
  return b > 0
    ? [
        [a, length],
        [0, b],
      ]
    : [[a, length]];
}

/** Numer sektora toru (0, 1, 2) w danym miejscu. */
export function sectorAt(track: Pick<Track, 'length' | 'sectorEnds'>, distance: number): 0 | 1 | 2 {
  const s = mod(distance, track.length);
  return s < track.sectorEnds[0] ? 0 : s < track.sectorEnds[1] ? 1 : 2;
}

export const pathOf = (points: readonly Point[]): string =>
  points.length ? `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}` : '';

/** Tyle pikseli dzieli najwyżej sąsiednie próbki: łuk jest gładki, a krótki odcinek nie ma zbędnych punktów. */
const PIXELS_PER_SAMPLE = 2;

export class MapFrame {
  readonly width: number;
  readonly height: number;
  /** Piksele na metr. */
  readonly scale: number;
  readonly track: Track;
  private readonly x0: number;
  private readonly y0: number;

  constructor(track: Track, width: number, height: number, margin: number) {
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < track.n; i++) {
      const x = -track.z[i]!;
      const y = track.x[i]!;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    this.track = track;
    this.width = width;
    this.height = height;
    const [w, h] = [Math.max(10, width - 2 * margin), Math.max(10, height - 2 * margin)];
    this.scale = Math.min(w / (x1 - x0), h / (y1 - y0));
    this.x0 = width / 2 - (this.scale * (x0 + x1)) / 2;
    this.y0 = height / 2 - (this.scale * (y0 + y1)) / 2;
  }

  /** Punkt świata gry na mapie. */
  place(x: number, z: number): Point {
    return [this.x0 - this.scale * z, this.y0 + this.scale * x];
  }

  /** Miejsce na torze; off to przesunięcie w bok w pikselach, dodatnie w prawo od kierunku jazdy. */
  at(distance: number, off = 0): Point {
    const { track } = this;
    const [x, y] = this.place(sample(track, track.x, distance), sample(track, track.z, distance));
    if (!off) return [x, y];
    const [dx, dy] = this.heading(distance);
    return [x - dy * off, y + dx * off];
  }

  /** Jednostkowy kierunek jazdy na mapie. */
  heading(distance: number): Point {
    const { track } = this;
    const dx = -sample(track, track.tz, distance);
    const dy = sample(track, track.tx, distance);
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  /** Kąt kierunku jazdy w stopniach, do obrócenia znacznika. */
  angle(distance: number): number {
    const [dx, dy] = this.heading(distance);
    return (Math.atan2(dy, dx) * 180) / Math.PI;
  }

  /** Punkty odcinka bez przejścia przez linię. Liczba próbek zależy od jego długości na ekranie. */
  run(from: number, to: number, off = 0): Point[] {
    const n = Math.max(1, Math.ceil(((to - from) * this.scale) / PIXELS_PER_SAMPLE));
    return Array.from({ length: n + 1 }, (_, k) => {
      // koniec okrążenia to ten sam punkt co jego początek
      return this.at(from + ((to - from) * k) / n, off);
    });
  }

  /** Ścieżka odcinka toru, także przez linię mety. */
  path(from: number, to: number, off = 0): string {
    return pieces(this.track.length, from, to)
      .map(([a, b]) => pathOf(this.run(a, b, off)))
      .join('');
  }
}

/**
 * Odnoga alei. Na małej mapie prawdziwa aleja zlewa się z prostą, więc jest odsunięta od nitki co najmniej o podaną
 * liczbę pikseli, a przy wjeździe i wyjeździe łagodnie do niej dochodzi. Położenie wzdłuż alei jest prawdziwe.
 */
export function lanePoint(frame: MapFrame, lane: LaneShape, u: number, apart: number): Point {
  const v = Math.max(lane.enter, Math.min(lane.leave, u));
  const i = Math.min(Math.floor(v), lane.n - 2);
  const t = v - i;
  const read = (A: Float64Array): number => A[i]! + (A[i + 1]! - A[i]!) * t;
  const [x, y] = frame.place(read(lane.x), read(lane.z));
  const s = read(lane.s);
  const [cx, cy] = frame.at(s);
  const [dx, dy] = frame.heading(s);
  const [nx, ny] = [-dy * lane.side, dx * lane.side];
  const far = (x - cx) * nx + (y - cy) * ny;
  const ramp = Math.min(1, ((v - lane.enter) * frame.scale) / 12, ((lane.leave - v) * frame.scale) / 12);
  const push = Math.max(0, apart * Math.max(0, ramp) - far);
  return [x + nx * push, y + ny * push];
}

export function lanePath(frame: MapFrame, lane: LaneShape, apart: number): string {
  const n = Math.max(2, Math.ceil(((lane.leave - lane.enter) * frame.scale) / PIXELS_PER_SAMPLE));
  return pathOf(
    Array.from({ length: n + 1 }, (_, k) =>
      lanePoint(frame, lane, lane.enter + ((lane.leave - lane.enter) * k) / n, apart),
    ),
  );
}

/** Kierunek jazdy w alei w stopniach. */
export function laneAngle(frame: MapFrame, lane: LaneShape, u: number, apart: number): number {
  const [ax, ay] = lanePoint(frame, lane, u - 6, apart);
  const [bx, by] = lanePoint(frame, lane, u + 6, apart);
  return (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
}

export interface Label {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

/**
 * Numery przy autach, od najważniejszego. Auto zawsze stoi w swoim prawdziwym miejscu; gdy obok nie ma wolnego
 * miejsca na numer, znika numer.
 */
export function placeLabels(
  frame: Pick<MapFrame, 'width' | 'height'>,
  cars: ReadonlyArray<{ readonly id: string; readonly text: string; readonly at: Point; readonly normal: Point }>,
  taken: readonly Point[],
  [w, h]: Point = [20, 14],
): Label[] {
  const placed: Label[] = [];
  // tak daleko napis nie dotyka własnego auta w żadnym kierunku
  const clear = Math.max(21, Math.ceil(Math.hypot(w / 2 + 5, h / 2 + 5)));
  for (const { id, text, at, normal } of cars) {
    for (const side of [15, -15, clear, -clear]) {
      const x = at[0] + normal[0] * side;
      const y = at[1] + normal[1] * side;
      if (x < w / 2 || y < h / 2 || x > frame.width - w / 2 || y > frame.height - h / 2) continue;
      if (placed.some((p) => Math.abs(p.x - x) < w && Math.abs(p.y - y) < h)) continue;
      if (taken.some(([px, py]) => Math.abs(px - x) < w / 2 + 5 && Math.abs(py - y) < h / 2 + 5)) continue;
      placed.push({ id, text, x, y });
      break;
    }
  }
  return placed;
}

export interface Flag {
  /** Odcinek objęty zakazem wyprzedzania, razem z dojazdem. */
  readonly from: number;
  readonly to: number;
  /** Miejsce znaku ostrzegawczego i sektor toru: środek odcinka, w którym jest zagrożenie. */
  readonly at: number;
  readonly sector: 0 | 1 | 2;
}

/** Łączy sąsiednie odcinki flagowe, także przez linię mety, w jeden. warning to długość dojazdu z zakazem. */
export function flagsOf(
  track: Pick<Track, 'length' | 'sectorEnds'>,
  yellow: ReadonlyArray<readonly [number, number]>,
  warning: number,
): Flag[] {
  const L = track.length;
  const runs: Array<[number, number]> = [];
  for (const [from, to] of [...yellow].sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && from - last[1] < 1) last[1] = to;
    else runs.push([from, to]);
  }
  const first = runs[0];
  const last = runs.at(-1);
  if (first && last && first !== last && first[0] < 1 && L - last[1] < 1) {
    runs.pop();
    first[0] = last[0] - L;
  }
  return runs.map(([from, to]) => {
    const at = mod((from + to) / 2, L);
    return { from: from - warning, to, at, sector: sectorAt(track, at) };
  });
}
