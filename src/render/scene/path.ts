/**
 * Nitka toru w postaci wygodnej dla sceny 3D. Cała geometria pochodzi z toru symulacji,
 * więc auta na ekranie jadą dokładnie po tym, po czym liczy je symulacja.
 */
import type * as THREE from 'three';
import { MONACO_X, MONACO_Y, MONACO_Z } from '../../sim/monacoLine.ts';
import { TEMPO } from '../../sim/params.ts';
import { pitLane } from '../../sim/pit/lane.ts';
import { SPIELBERG_X, SPIELBERG_Y, SPIELBERG_Z } from '../../sim/spielbergLine.ts';
import { speedProfile } from '../../sim/profile.ts';
import { halfAt, mod, sample, smoothLoop, WALL_GAP, type Track } from '../../sim/track.ts';
import { MONZA_HEIGHTS } from './heights/monza.ts';
import { INTERLAGOS_HEIGHTS } from './heights/interlagos.ts';
import { POZNAN_HEIGHTS } from './heights/poznan.ts';
import { SPA_HEIGHTS } from './heights/spa.ts';
import { clearings } from '../trackside/objects.ts';
import type { CrowdStand } from './seats.ts';

/** Połowa szerokości jezdni na Monzy; ta sama wartość jest w danych toru. */
export const HALF = 6.6;

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  i: number;
}

/** Odcinek bandy: dolne krawędzie od strony toru i z tyłu, w kierunku jazdy. */
export interface Rail {
  readonly front: readonly [Point, Point];
  readonly back: readonly [Point, Point];
  readonly height: number;
  /** Osłona z opon zamiast muru. */
  readonly corner: boolean;
  /** Nad bandą jest już siatka. */
  readonly net: boolean;
}
type Point = readonly [number, number, number];

export interface ScenePath {
  readonly id: string;
  readonly cfg: SceneConfig;
  readonly N: number;
  readonly ds: number;
  readonly len: number;
  readonly X: Float64Array;
  readonly Y: Float64Array;
  readonly Z: Float64Array;
  readonly TX: Float64Array;
  readonly TZ: Float64Array;
  readonly K: Float64Array;
  /** Krzywizna wygładzona, do rozmieszczania poboczy i tarek. */
  readonly KS: Float64Array;
  /** Linia jazdy. */
  readonly RL: Float64Array;
  /** Siła hamowania 0..1, do śladów gumy. */
  readonly BR: Float64Array;
  /** Zasięg pobocza po lewej i prawej. */
  readonly EXT: readonly [Float64Array, Float64Array];
  /** Połowa szerokości jezdni w każdej próbce. */
  readonly HW: Float32Array;
  /** Tor z generatora: bandy dokładnie tam, gdzie stoją w symulacji, a nie policzone z kształtu toru. */
  readonly walls?: {
    readonly BD: readonly [Float32Array, Float32Array];
    readonly open: readonly [Uint8Array, Uint8Array];
  };
  /** Odległość band od osi toru po lewej i prawej; wpisuje ją budowanie otoczenia. */
  BD?: readonly [Float32Array, Float32Array];
  /** Odcinki narysowanych band: na nich opierają się spoiny, opony i słupy z trackside/barriers.ts. */
  rails?: readonly Rail[];
  /** Wysokość ziemi pod bandą; bez niej banda stoi na poziomie jezdni. Czyta ją tools/bariery.mjs. */
  BG?: readonly [Float32Array, Float32Array];
  /** Wysokość ziemi w dowolnym punkcie obok toru, tylko na torze na zboczu; bez niej znaki stoją na poziomie jezdni. */
  GY?: (x: number, z: number) => number;
  /** Narysowane trybuny z rzędami siedzisk; wpisuje je budowanie otoczenia. */
  stands?: readonly CrowdStand[];
  /** Malowana widownia na stopniach trybun: osobna siatka, którą można przygasić tam, gdzie siedzą postacie. */
  crowd?: THREE.Mesh | null;
  /** Wysokość alei co metr na osi, na stanowiskach i przy garażach; bez niej aleja leży na poziomie toru. */
  LY?: readonly [Float32Array, Float32Array, Float32Array];
  readonly box: { x0: number; x1: number; z0: number; z1: number };
  near(x: number, z: number, step?: number): [number, number];
  idx(s: number): [number, number, number];
  at(s: number, d?: number, h?: number): PathPoint;
  line(s: number): number;
}

interface SceneConfig {
  /** Miejsca warte pokazania: kamera za autem odsuwa się przy nich na chwilę. */
  readonly sights?: readonly Sight[];
  readonly theme: 'day';
  /** Ulice i ciasne pobocza: banda stoi tuż przy jezdni, więc znaki, kamery i budki są mniejsze i wiszą na niej. */
  readonly city: boolean;
  /** Tor stały z szerokimi poboczami: bandy wynikają z kształtu toru (verge.ts), a boksy z alei w symulacji. */
  readonly open?: boolean;
  /** Filmowe ujęcia postoju. W mieście kamera zostaje na górze, bo dachy i mury zasłoniłyby auto. */
  readonly film: boolean;
  /** Pobocza opadają i wznoszą się tak bardzo, że znaki i ekrany trzeba stawiać na ziemi, a nie na poziomie jezdni. */
  readonly slopes?: boolean;
  /** Bariery są z mapy (rails), więc linia bandy przeskakuje między nimi na ukos i miejscami ścina ich rogi. */
  readonly mapped?: boolean;
  /** Wjazd i wyjazd z alei serwisowej. */
  readonly pitIn: number;
  readonly pitOut: number;
  /** Strona alei na torze stałym: 1 po prawej, -1 po lewej. */
  readonly pitSide?: 1 | -1;
  /** Odległość muru od osi alei (m), gdy aleja biegnie tuż przy torze i zwykłe 4,4 m by się nie zmieściło. */
  readonly pitWall?: number;
  /** Bandy z symulacji i boksy według samej alei, także daleko od toru. Tak wyglądają tory z generatora. */
  readonly measured?: boolean;
  readonly corners: ReadonlyArray<readonly [string, number]>;
  /** Obiekty, których nie mogą zasłonić drzewa ani budynki: metry od linii startu, strona i promień wolnego miejsca. */
  readonly clear: ReadonlyArray<readonly [number, 1 | -1, number]>;
  /** Trybuny: początek, koniec, strona, liczba rzędów. */
  readonly stands: ReadonlyArray<readonly [number, number, 1 | -1, number]>;
}

/** Trybuny na Monzy stoją z danych mapy; tu są tylko odcinki, na których słychać publiczność. */
const MONZA_STANDS: SceneConfig['stands'] = [
  [5470, 5792, -1, 16],
  [1, 240, -1, 12],
  [350, 590, 1, 9],
  [690, 820, -1, 16],
  [1930, 2000, 1, 9],
  [3610, 3870, 1, 8],
  [3970, 4090, 1, 8],
  [4560, 4820, -1, 9],
  [5250, 5440, -1, 9],
];

/** Trybuny w Monako stoją z danych mapy; tu są tylko odcinki, na których słychać publiczność. */
const MONACO_STANDS: SceneConfig['stands'] = [
  [3010, 3180, -1, 8],
  [110, 260, 1, 8],
  [940, 1030, -1, 8],
  [2250, 2420, -1, 8],
  [2470, 2830, -1, 8],
];

/** Trybuny na Spielbergu też stoją z danych mapy; tu są tylko odcinki, na których słychać publiczność. */
const SPIELBERG_STANDS: SceneConfig['stands'] = [
  [4080, 4295, -1, 11],
  [5, 160, -1, 11],
  [285, 335, -1, 8],
  [440, 640, -1, 8],
  [660, 840, -1, 8],
  [1275, 1335, -1, 8],
  [2450, 2800, -1, 8],
  [3715, 3870, -1, 8],
];

/** Trybuny w Spa stoją z danych mapy; tu są tylko odcinki, na których słychać publiczność. */
const SPA_STANDS: SceneConfig['stands'] = [
  [6830, 6960, -1, 12],
  [190, 300, -1, 10],
  [440, 660, -1, 12],
  [690, 860, -1, 10],
  [1050, 1190, -1, 9],
];

/** Odcinki, na których słychać publiczność. Same trybuny stoją z danych mapy. */
const INTERLAGOS_STANDS: SceneConfig['stands'] = [
  [3850, 4290, 1, 12],
  [0, 180, 1, 12],
];

/** Odcinek, na którym słychać publiczność: jedyne miejsca dla widzów są przy prostej startowej. */
const POZNAN_STANDS: SceneConfig['stands'] = [[15, 150, 1, 24]];

/** Znany budynek przy torze: odcinek toru, z którego go widać (od, do), jego środek i wysokość (m). */
export interface Sight {
  readonly from: number;
  readonly to: number;
  readonly x: number;
  readonly z: number;
  readonly height: number;
}
export type SceneSettings = Pick<
  SceneConfig,
  | 'city'
  | 'open'
  | 'film'
  | 'slopes'
  | 'mapped'
  | 'measured'
  | 'pitIn'
  | 'pitOut'
  | 'pitSide'
  | 'pitWall'
  | 'stands'
  | 'sights'
>;
const SETTINGS: Record<string, SceneSettings> = {
  monza: { city: false, open: true, film: true, pitIn: 5249, pitOut: 465, stands: MONZA_STANDS },
  monaco: { city: true, film: true, pitIn: 2930, pitOut: 228, stands: MONACO_STANDS },
  spielberg: { city: true, film: true, slopes: true, pitIn: 3662, pitOut: 453, stands: SPIELBERG_STANDS },
  interlagos: {
    ...{ city: false, open: true, film: true, pitIn: 3890, pitOut: 930, pitSide: -1, pitWall: 3.1 },
    stands: INTERLAGOS_STANDS,
  },
  spa: { city: false, open: true, film: true, pitIn: 6561, pitOut: 400, stands: SPA_STANDS },
  poznan: {
    city: false,
    open: true,
    film: true,
    mapped: true,
    pitIn: 3935,
    pitOut: 288,
    pitWall: 3.1,
    stands: POZNAN_STANDS,
  },
};

/** Tor bez własnych ustawień, na przykład w trakcie budowy: zwykłe pobocza, bez trybun, a aleja tylko z danych toru. */
function newTrack(track: Track): (typeof SETTINGS)[string] {
  const lane = pitLane(track);
  return { city: false, film: false, pitIn: lane?.entry ?? track.length, pitOut: lane?.exit ?? 0, stands: [] };
}

/** Tory z prawdziwymi wysokościami: nitka z danych (x, wysokość, z). */
const HILLS: Readonly<Record<string, readonly [readonly number[], readonly number[], readonly number[]]>> = {
  monaco: [MONACO_X, MONACO_Y, MONACO_Z],
  spielberg: [SPIELBERG_X, SPIELBERG_Y, SPIELBERG_Z],
};

/** Tory, których wysokości zbudowało narzędzie: centymetry wprost w próbkach toru. */
const MEASURED: Record<string, readonly number[]> = {
  monza: MONZA_HEIGHTS,
  spa: SPA_HEIGHTS,
  interlagos: INTERLAGOS_HEIGHTS,
  poznan: POZNAN_HEIGHTS,
};

/** Dokłada ustawienia i wysokości (cm, po jednej na próbkę) toru spoza gry. Woła to tylko generator torów. */
export function addScene(id: string, settings: SceneSettings, heightsCm: readonly number[]): void {
  SETTINGS[id] = settings;
  MEASURED[id] = heightsCm;
}

/** Wysokość jezdni w punktach toru. Tor bez danych o wysokości jest płaski. */
function heights({ id, n, ds, x, z }: Track): Float64Array {
  const measured = MEASURED[id];
  if (measured?.length === n)
    return smoothLoop(
      Float64Array.from(measured, (cm) => cm / 100),
      8,
      ds,
    );
  const Y = new Float64Array(n);
  const source = HILLS[id];
  if (!source) return Y;
  const [LX, LY, LZ] = source;
  const N = LY.length;
  let k = 0;
  const far = (i: number, j: number): number => (LX[j % N]! - x[i]!) ** 2 + (LZ[j % N]! - z[i]!) ** 2;
  for (let i = 0; i < n; i++) {
    // oba opisy biegną tą samą drogą, więc najbliższy punkt jest zawsze tuż przed poprzednim albo za nim
    while (far(i, k + 1) < far(i, k)) k++;
    Y[i] = LY[k % N]!;
  }
  return smoothLoop(Y, 8, ds);
}

export function scenePath(track: Track): ScenePath {
  const { n: N, ds, length: len, x: X, z: Z, tx: TX, tz: TZ } = track;
  const Y = heights(track);
  const KS = smoothLoop(track.curvature, 60, ds);
  const V = speedProfile(track, TEMPO.normal).speed;
  const raw = V.map((v, i) => Math.min(1, Math.max(0, (v * v - V[(i + 1) % N]! ** 2) / (2 * ds) / 34)));
  const BR = smoothLoop(raw, 28, ds);

  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < N; i++) {
    box.x0 = Math.min(box.x0, X[i]!);
    box.x1 = Math.max(box.x1, X[i]!);
    box.z0 = Math.min(box.z0, Z[i]!);
    box.z1 = Math.max(box.z1, Z[i]!);
  }

  const near = (x: number, z: number, step = 4): [number, number] => {
    let best = Infinity;
    let at = 0;
    const check = (i: number): void => {
      const d = (X[i]! - x) ** 2 + (Z[i]! - z) ** 2;
      if (d < best) [best, at] = [d, i];
    };
    for (let i = 0; i < N; i += step) check(i);
    const around = at;
    for (let k = -step; k <= step; k++) check(mod(around + k, N));
    return [Math.sqrt(best), at];
  };
  const idx = (s: number): [number, number, number] => {
    const f = mod(s, len) / ds;
    const i = Math.floor(f) % N;
    return [i, (i + 1) % N, f - Math.floor(f)];
  };
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  const at = (s: number, d = 0, h = 0): PathPoint => {
    const [i, j, t] = idx(s);
    const tx = mix(TX[i]!, TX[j]!, t);
    const tz = mix(TZ[i]!, TZ[j]!, t);
    return {
      x: mix(X[i]!, X[j]!, t) - tz * d,
      y: mix(Y[i]!, Y[j]!, t) + h,
      z: mix(Z[i]!, Z[j]!, t) + tx * d,
      tx,
      tz,
      i,
    };
  };

  // jak daleko sięga pobocze, żeby nie weszło na inny fragment toru
  const extent = (side: 1 | -1): Float64Array => {
    const E = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      let d = 10;
      for (; d < 46; d += 4) {
        const x = X[i]! - TZ[i]! * side * (d + 4);
        const z = Z[i]! + TX[i]! * side * (d + 4);
        if (near(x, z, 6)[0] < d + 2.8) break;
      }
      // po wewnętrznej łuku pobocze nie może sięgać za środek skrętu, bo siatka zawinęłaby się na siebie
      const inside = track.curvature[i]! * side;
      E[i] = inside > 0 ? Math.min(d, Math.max(halfAt(track, i * ds) + 1, 0.85 / inside)) : d;
    }
    const lowest = E.map((_, i) => {
      let v = 99;
      for (let k = -5; k <= 5; k++) v = Math.min(v, E[mod(i + k, N)]!);
      return v;
    });
    return smoothLoop(lowest, 24, ds);
  };

  const settings = SETTINGS[track.id] ?? newTrack(track);
  const walls = settings.measured && {
    BD: track.walls.map((A) => Float32Array.from(A, (v) => v + WALL_GAP)) as unknown as readonly [
      Float32Array,
      Float32Array,
    ],
    open: track.open,
  };
  const EXT = [extent(-1), extent(1)] as const;
  // pobocze sięga co najmniej za bandę, żeby nie stała na samym skraju siatki
  if (walls) EXT.forEach((E, q) => E.forEach((v, i) => (E[i] = Math.max(v, walls.BD[q]![i]! + 1.4))));

  return {
    id: track.id,
    ...(walls ? { walls } : {}),
    HW: Float32Array.from({ length: N }, (_, i) => halfAt(track, i * ds)),
    N,
    ds,
    len,
    X,
    Y,
    Z,
    TX,
    TZ,
    K: track.curvature,
    KS,
    RL: track.lineLat,
    BR,
    EXT,
    box,
    near,
    idx,
    at,
    line: (s) => sample(track, track.lineLat, s),
    cfg: {
      theme: 'day',
      ...settings,
      corners: track.corners.map((c) => [c.name, c.s] as const),
      clear: clearings(track),
    },
  };
}
