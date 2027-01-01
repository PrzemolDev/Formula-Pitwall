/**
 * Tor jako zamknięta nitka w metrach: środek jezdni, linia jazdy, krzywizna, sektory i zakręty.
 *
 * Moduł nie zna grafiki ani przeglądarki. Używa wyłącznie działań + - * / i pierwiastka,
 * których wynik jest identyczny w każdym środowisku zgodnym z IEEE 754. Dzięki temu serwer
 * i przeglądarka zbudują dokładnie ten sam tor.
 *
 * Układ: x na wschód, z na południe (jak w scenie 3D), s = droga wzdłuż środka jezdni od linii
 * startu, lat = przesunięcie w bok, dodatnie w prawo od kierunku jazdy.
 */
import { INTERLAGOS_LENGTH, INTERLAGOS_X, INTERLAGOS_Z } from './interlagosLine.ts';
import { MONACO_X, MONACO_Z } from './monacoLine.ts';
import { WALLS, type Walls } from './walls.ts';
import { MONZA_GPS } from './monzaGps.ts';
import { WET } from './params.ts';
import { POZNAN_LENGTH, POZNAN_X, POZNAN_Z } from './poznanLine.ts';
import { SPA_LENGTH, SPA_X, SPA_Z } from './spaLine.ts';
import { SPIELBERG_X, SPIELBERG_Z } from './spielbergLine.ts';
import { pitEntryLanes } from './pit/line.ts';
import { fightLanes } from './routes.ts';

export interface CornerInfo {
  readonly name: string;
  /** Kierunki kolejnych łuków: R = prawo, L = lewo. */
  readonly turns: string;
  /** Punkt najmniejszej prędkości na linii jazdy, w metrach od linii startu. */
  readonly s: number;
}

/** Strefa DRS: drogi od linii startu w metrach. Kończy ją pierwsze hamowanie, a najdalej skręt w następny zakręt. */
export interface DrsZone {
  readonly name: string;
  readonly detection: number;
  readonly activation: number;
}

/**
 * 0: linia wyścigowa. ±1: lewa (-) albo prawa (+) część jezdni, do jazdy obok siebie.
 * ±2: ciasny tor przy samej krawędzi, którym jedzie auto broniące wewnętrznej. Pozostałe opisuje routes.ts:
 * ±3: nurkowanie po wewnętrznej z szerokim wyjściem, ±4: drugi łuk szykany, ±5: środek jezdni, ±7: późny szczyt,
 * ±8: długi łuk po zewnętrznej, ±9: wczesne odsunięcie przed hamowaniem, ±10: proste wyjście.
 * ±6: zjazd do alei serwisowej (pit/line.ts). Nie służy do walki, więc nie ma go na liście LANES.
 */
type Half = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type LaneId = 0 | Half | -1 | -2 | -3 | -4 | -5 | -6 | -7 | -8 | -9 | -10;
export const LANES: readonly LaneId[] = [-10, -9, -8, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 8, 9, 10];

/** Tor jazdy: położenie w poprzek jezdni i wszystko, co wynika z jego kształtu. */
export interface Lane {
  readonly id: LaneId;
  readonly lat: Float64Array;
  /** Zmiana położenia bocznego na metr drogi. */
  readonly slope: Float64Array;
  /** Krzywizna bez znaku (1/m), z której wynika dozwolona prędkość. */
  readonly curvature: Float64Array;
  /** Krzywizna ze znakiem, dodatnia w prawo. */
  readonly signed: Float64Array;
  /** Metry toru jazdy na metr środka jezdni. */
  readonly scale: Float64Array;
}

/**
 * O ile metrów lewy i prawy tor jazdy mogą wejść za środek jezdni. Mają ten sam kształt przesunięty w bok,
 * więc na Monzy dzieli je wszędzie ponad 3 m, a na wąskich ulicach Monako ponad 2,9 m. Między bokami aut zostaje
 * wtedy około metra (pilnuje tego test).
 */
const LANE_OVERLAP = 1.4;
/** Na wąskim torze tory jazdy mniej zachodzą za środek, żeby w większości miejsc dalej dzieliło je tyle metrów. */
const LANE_GAP = 3.3;
/** Najdalej od krawędzi, na ile odchodzi auto broniące wewnętrznej: po tej stronie nie zmieści się już drugie. */
const DEFENCE_INNER = 2.4;
/** Obrona trzyma się krawędzi na tylu metrach przed zakrętem i kończy to tyle metrów przed skrętem. */
const GUARD_LENGTH = 700;
const GUARD_END = 60;

export interface Track {
  readonly id: string;
  readonly name: string;
  /** Długość okrążenia w metrach. */
  readonly length: number;
  /** Liczba próbek i odstęp między nimi. */
  readonly n: number;
  readonly ds: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** Jednostkowy kierunek jazdy. */
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  /** Krzywizna środka jezdni ze znakiem (1/m), dodatnia w prawo. */
  readonly curvature: Float64Array;
  /** Boczne położenie linii jazdy. */
  readonly lineLat: Float64Array;
  /** Bezwzględna krzywizna linii jazdy (1/m). */
  readonly lineCurvature: Float64Array;
  /** Metry linii jazdy przypadające na metr środka jezdni. */
  readonly lineScale: Float64Array;
  /** Tory jazdy do walki: wyścigowy oraz lewy i prawy, które nigdy na siebie nie zachodzą. */
  readonly lanes: Readonly<Record<LaneId, Lane>>;
  /** Końce sektorów 1 i 2; sektor 3 kończy się na linii mety. */
  readonly sectorEnds: readonly [number, number];
  readonly corners: readonly CornerInfo[];
  readonly drs: readonly DrsZone[];
  /** Połowa szerokości jezdni w grze, a na torze o zmiennej szerokości jej zwykła wartość. */
  readonly halfWidth: number;
  /** Tor o zmiennej szerokości: połowa szerokości w każdej próbce. Bez niej wszędzie obowiązuje halfWidth. Czyta ją halfAt. */
  readonly halves?: Float64Array;
  /** Jak daleko od środka jezdni może znaleźć się środek auta, zanim dotknie bariery: z lewej i z prawej. */
  readonly walls: readonly [Float64Array, Float64Array];
  /** Gdzie bandy nie ma, na przykład przy wjeździe do alei: auto zatrzymuje się tam samo i od niczego się nie odbija. */
  readonly open: readonly [Uint8Array, Uint8Array];
  readonly asphalt: Asphalt;
  /** Ile razy wolniej zużywają się opony w długim wyścigu (tyreStretch). W najkrótszych: 1. */
  readonly stretch: number;
  /**
   * Ile energii wraca z hamulców w porównaniu z Monzą. Dobrane tak, żeby na każdym torze sam automat zużywał prawie
   * wszystko, co odzyska, a dodatkowy Boost miał swoją cenę.
   */
  readonly recovery: number;
  /** Ulewa: ten sam tor z wodą na asfalcie. hold: jaka część przyczepności na nim zostaje (1 na suchym). */
  readonly wet: boolean;
  readonly hold: number;
  /** Zmienna pogoda: woda na torze w tym wyścigu. Taki tor jest własnością jednego wyścigu, a geometrię ma wspólną. */
  readonly water?: TrackWater;
}
/** To, co o wodzie na torze trzeba wiedzieć do jazdy, obrazu i dźwięku. 0: sucho, 1: jak w stałej ulewie. */
export interface TrackWater {
  at(distance: number, lateral: number): number;
  rainAt(distance: number): number;
  /** Średnia na linii jazdy z ostatniego przeliczenia i jaką część przyczepności suchego toru dają przy niej właściwe opony. */
  readonly level: number;
  readonly hold: number;
}

/**
 * Jak asfalt traktuje opony. Mnożniki są dobrane tak, żeby komplet wystarczał na podobną liczbę okrążeń na każdym torze,
 * choć okrążenia różnią się długością i liczbą zakrętów.
 */
export interface Asphalt {
  /** Zużycie przy tym samym obciążeniu. */
  readonly wear: number;
  /** Nagrzewanie przy tym samym obciążeniu. */
  readonly heat: number;
  /** Jaka część tego zużycia zostaje w ulewie. Bez podania cała. */
  readonly rain?: number;
}

export interface TrackSource {
  id: string;
  name: string;
  /** Kształt: punkty GPS (długość i szerokość geograficzna) albo gotowa, równo podzielona nitka w metrach. */
  gps?: ReadonlyArray<readonly [number, number]>;
  line?: { readonly x: readonly number[]; readonly z: readonly number[] };
  /** Promień wygładzania (m). GPS wymaga większego, gotowa nitka mniejszego, bo większy ścina ciasne nawroty. */
  smoothing: number;
  /** Długość, w której podane są wszystkie metry niżej. */
  officialLength: number;
  sectorEnds: readonly [number, number];
  halfWidth: number;
  /** Połowa szerokości w kolejnych, równych odcinkach okrążenia: tylko tor, na którym ulice mają różną szerokość. */
  halves?: readonly number[];
  /** Bandy toru spoza walls.ts, w tym samym zapisie. */
  walls?: Walls;
  asphalt: Asphalt;
  recovery: number;
  /** Tyle metrów dzieli wszędzie tory jazdy po lewej i po prawej. Bez tej wartości zostają tam, gdzie wypadły. */
  apart?: number;
  /** Zakresy, w których szukamy najwolniejszego punktu nazwanego zakrętu. */
  corners: ReadonlyArray<{ name: string; turns: string; from: number; to: number }>;
  /** Tak jak na mapie FIA: metry od zakrętu (numer na liście corners) albo od linii mety, gdy numeru nie ma. */
  drs: ReadonlyArray<{
    name: string;
    detection: readonly [number | null, number];
    activation: readonly [number | null, number];
  }>;
}

const SAMPLE = 2.5;
/** Tor bez opisanych band (w trakcie budowy): dalej niż tyle metrów od osi toru środek auta nie wyjedzie. */
const FAR_WALL = 10.4;
/** Połowa szerokości auta i 10 cm luzu. */
export const WALL_GAP = 1.1;
export const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Rzut GPS na płaszczyznę. Na obszarze 2 km błąd wobec dokładnej projekcji jest pomijalny. */
function project(gps: NonNullable<TrackSource['gps']>): Array<[number, number]> {
  let lon0 = 0;
  let lat0 = 0;
  for (const [lon, lat] of gps) {
    lon0 += lon / gps.length;
    lat0 += lat / gps.length;
  }
  // cos(szerokości) z szeregu Taylora: bez Math.cos, którego ostatni bit zależy od silnika JS
  const a = (lat0 * 3.141592653589793) / 180;
  const a2 = a * a;
  const cos = 1 - a2 / 2 + (a2 * a2) / 24 - (a2 * a2 * a2) / 720 + (a2 * a2 * a2 * a2) / 40320;
  const M = 111194.9; // metry na stopień dla kuli o promieniu 6371 km
  return gps.map(([lon, lat]) => [(lon - lon0) * M * cos, -(lat - lat0) * M]);
}

/** Zagęszcza łamaną dośrodkową krzywą Catmulla-Roma (przechodzi przez każdy punkt, bez pętli). */
function spline(points: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const n = points.length;
  const at = (i: number): [number, number] => points[mod(i, n)]!;
  const knot = (a: [number, number], b: [number, number]): number =>
    Math.sqrt(Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]))) || 1e-6;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const t1 = knot(p0, p1);
    const t2 = t1 + knot(p1, p2);
    const t3 = t2 + knot(p2, p3);
    const steps = 24;
    for (let k = 0; k < steps; k++) {
      const t = t1 + ((t2 - t1) * k) / steps;
      const point = [0, 1].map((c) => {
        const [a, b, d, e] = [p0[c]!, p1[c]!, p2[c]!, p3[c]!];
        const A1 = (a * (t1 - t) + b * t) / t1;
        const A2 = (b * (t2 - t) + d * (t - t1)) / (t2 - t1);
        const A3 = (d * (t3 - t) + e * (t - t2)) / (t3 - t2);
        const B1 = (A1 * (t2 - t) + A2 * t) / t2;
        const B2 = (A2 * (t3 - t) + A3 * (t - t1)) / (t3 - t1);
        return (B1 * (t2 - t) + B2 * (t - t1)) / (t2 - t1);
      });
      out.push([point[0]!, point[1]!]);
    }
  }
  return out;
}

function cumulative(points: Array<[number, number]>): number[] {
  const L = [0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    L.push(L[i]! + Math.sqrt(dx * dx + dz * dz));
  }
  return L;
}

function resample(points: Array<[number, number]>, n: number): [Float64Array, Float64Array, number] {
  const L = cumulative(points);
  const length = L[points.length]!;
  const X = new Float64Array(n);
  const Z = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (i * length) / n;
    while (L[j + 1]! < s) j++;
    const t = (s - L[j]!) / (L[j + 1]! - L[j]!);
    const a = points[j]!;
    const b = points[(j + 1) % points.length]!;
    X[i] = a[0] + (b[0] - a[0]) * t;
    Z[i] = a[1] + (b[1] - a[1]) * t;
  }
  return [X, Z, length];
}

/** Wygładzanie po pętli jądrem (1 - u²)³: kształtem bliskie Gaussowi, ale bez funkcji wykładniczej. */
export function smoothLoop(A: Float64Array, radius: number, ds: number): Float64Array {
  const n = A.length;
  const R = Math.max(1, Math.round(radius / ds));
  const w: number[] = [];
  let sum = 0;
  for (let k = -R; k <= R; k++) {
    const u = k / (R + 1);
    const v = (1 - u * u) * (1 - u * u) * (1 - u * u);
    w.push(v);
    sum += v;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = -R; k <= R; k++) v += A[mod(i + k, n)]! * w[k + R]!;
    out[i] = v / sum;
  }
  return out;
}

type Shape = Pick<Track, 'x' | 'z' | 'tx' | 'tz'>;

/** Odstęp punktów listwy (próbki) i liczba przebiegów, od skali zgrubnej do dokładnej. */
const WHOLE = [
  [24, 160],
  [12, 200],
  [6, 240],
  [3, 200],
] as const;
/** Poprawka gotowego toru na krótkim odcinku. */
const PART = [
  [12, 120],
  [6, 160],
  [3, 160],
] as const;

/**
 * Linia jazdy o małej krzywiźnie: wygięta listwa dociśnięta do podanych granic.
 * active: próbki, które wolno przesuwać; bez nich układa się cała pętla od środka między granicami.
 */
export function bendLine(
  { x: X, z: Z, tx: TX, tz: TZ }: Shape,
  start: Float64Array | null,
  low: Float64Array,
  high: Float64Array,
  ds: number,
  active: readonly number[] | null = null,
): Float64Array {
  const n = X.length;
  const D = start ? Float64Array.from(start) : new Float64Array(n).map((_, i) => (low[i]! + high[i]!) / 2);
  const count = active ? active.length : n;
  const px = (i: number): number => X[i]! - TZ[i]! * D[i]!;
  const pz = (i: number): number => Z[i]! + TX[i]! * D[i]!;
  for (const [stride, rounds] of active ? PART : WHOLE) {
    for (let r = 0; r < rounds; r++) {
      for (let k = 0; k < count; k++) {
        const i = active ? active[k]! : k;
        const a = mod(i - stride, n);
        const b = (i + stride) % n;
        const a2 = mod(i - 2 * stride, n);
        const b2 = (i + 2 * stride) % n;
        const mx = (4 * (px(a) + px(b)) - px(a2) - px(b2)) / 6;
        const mz = (4 * (pz(a) + pz(b)) - pz(a2) - pz(b2)) / 6;
        const d = (mx - X[i]!) * -TZ[i]! + (mz - Z[i]!) * TX[i]!;
        const v = D[i]! + (d - D[i]!) * 0.7;
        D[i] = v > high[i]! ? high[i]! : v < low[i]! ? low[i]! : v;
      }
    }
  }
  return smoothLoop(D, 14, ds);
}

/** Długość, nachylenie i krzywizna toru jazdy odsuniętego od środka jezdni o D. */
export function measure(
  { x: X, z: Z, tx: TX, tz: TZ }: Shape,
  D: Float64Array,
  ds: number,
): Pick<Lane, 'slope' | 'curvature' | 'signed' | 'scale'> {
  const n = X.length;
  const scale = new Float64Array(n);
  const slope = new Float64Array(n);
  const bend = new Float64Array(n);
  const turn = new Float64Array(n);
  const lx = X.map((v, i) => v - TZ[i]! * D[i]!);
  const lz = Z.map((v, i) => v + TX[i]! * D[i]!);
  for (let i = 0; i < n; i++) {
    const b = (i + 1) % n;
    const dx = lx[b]! - lx[i]!;
    const dz = lz[b]! - lz[i]!;
    scale[i] = Math.sqrt(dx * dx + dz * dz) / ds;
    slope[i] = (D[b]! - D[mod(i - 1, n)]!) / (2 * ds);
    // krzywizna okręgu przez trzy punkty oddalone o około 7,5 m
    const p = mod(i - 3, n);
    const q = (i + 3) % n;
    const ax = lx[i]! - lx[p]!;
    const az = lz[i]! - lz[p]!;
    const bx = lx[q]! - lx[i]!;
    const bz = lz[q]! - lz[i]!;
    const cx = ax + bx;
    const cz = az + bz;
    const cross = ax * bz - az * bx;
    const den = Math.sqrt((ax * ax + az * az) * (bx * bx + bz * bz) * (cx * cx + cz * cz));
    bend[i] = (2 * (cross < 0 ? -cross : cross)) / den;
    turn[i] = (2 * cross) / den;
  }
  return { scale, slope, curvature: smoothLoop(bend, 8, ds), signed: smoothLoop(turn, 8, ds) };
}

/** Odcinki (numery próbek) przed zakrętami skręcającymi w daną stronę, na których obrona trzyma się krawędzi. */
function guardedStretches(
  line: Pick<Lane, 'curvature'>,
  ds: number,
  corners: TrackSource['corners'],
  side: -1 | 1,
  /** Zakręty są tak blisko siebie, że krawędzi można się trzymać dopiero za końcem poprzedniego. */
  tight: boolean,
): Array<[number, number]> {
  const n = line.curvature.length;
  return corners.flatMap(({ turns, from, to }, k): Array<[number, number]> => {
    if ((turns[0] === 'R' ? 1 : -1) !== side) return [];
    // pierwszy punkt wyraźnego skrętu w zakresie zakrętu
    let turn = Math.round(from / ds);
    while (turn * ds < to && line.curvature[turn % n]! < 0.0035) turn++;
    const end = turn - Math.round(GUARD_END / ds);
    const start = end - Math.round(GUARD_LENGTH / ds);
    if (!tight) return [[start, end]];
    const before = corners[(k + corners.length - 1) % corners.length]!.to - (k ? 0 : n * ds);
    return [[Math.max(start, Math.round(before / ds)), end]];
  });
}

/** Tor z samego opisu. Gra bierze tory z getTrack, a testy budują stąd sztuczną pętlę, której nie ma w menu. */
export function buildTrack(src: TrackSource, wet = false): Track {
  const n = Math.round(src.officialLength / SAMPLE);
  const { gps, line: ready } = src;
  const shape = ready ? ready.x.map((x, i): [number, number] => [x, ready.z[i]!]) : spline(project(gps!));
  let [X, Z] = resample(shape, n);
  X = smoothLoop(X, src.smoothing, SAMPLE);
  Z = smoothLoop(Z, src.smoothing, SAMPLE);
  // wygładzenie zaburza równe odstępy, więc próbkujemy jeszcze raz
  let length: number;
  [X, Z, length] = resample(
    Array.from(X, (x, i): [number, number] => [x, Z[i]!]),
    n,
  );
  // rzut GPS skalujemy do długości oficjalnej. Gotowa nitka zostaje na swoim miejscu, bo wokół niej stoją prawdziwe
  // budynki, więc to metry z opisu toru dopasowują się do jej długości.
  const metres = ready ? length / src.officialLength : 1;
  if (!ready) {
    const scale = src.officialLength / length;
    X = X.map((v) => v * scale);
    Z = Z.map((v) => v * scale);
    length = src.officialLength;
  }
  const ds = length / n;
  const ranges = src.corners.map((c) => ({ ...c, from: c.from * metres, to: c.to * metres }));

  const TX = new Float64Array(n);
  const TZ = new Float64Array(n);
  const K = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n);
    const b = (i + 1) % n;
    const dx = X[b]! - X[a]!;
    const dz = Z[b]! - Z[a]!;
    const l = Math.sqrt(dx * dx + dz * dz);
    TX[i] = dx / l;
    TZ[i] = dz / l;
  }
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n);
    const b = (i + 1) % n;
    K[i] = (TX[a]! * TZ[b]! - TZ[a]! * TX[b]!) / (2 * ds);
  }

  // auto ma około 2 m szerokości: linia nie wychodzi bliżej niż 1,5 m od krawędzi
  const half = src.halves ? resampled(src.halves, n) : null;
  const edge = src.halfWidth - 1.5;
  const overlap = Math.min(LANE_OVERLAP, edge - LANE_GAP);
  /** Granice toru jazdy, liczone z połowy szerokości: jedna liczba albo, przy zmiennej szerokości, cała pętla. */
  const across = (f: (edge: number, overlap: number) => number): number | Float64Array =>
    half ? half.map((h) => f(h - 1.5, Math.min(LANE_OVERLAP, h - 1.5 - LANE_GAP))) : f(edge, overlap);
  const centre: Shape = { x: X, z: Z, tx: TX, tz: TZ };
  const lane = (id: LaneId, low: number | Float64Array, high: number | Float64Array): Lane => {
    const limit = (v: number | Float64Array): Float64Array => (typeof v === 'number' ? new Float64Array(n).fill(v) : v);
    const D = bendLine(centre, null, limit(low), limit(high), ds);
    return { id, lat: D, ...measure(centre, D, ds) };
  };
  const line = lane(
    0,
    across((e) => -e),
    across((e) => e),
  );
  // tor obrony: do początku skrętu przy krawędzi, a w zakręcie i za nim tak szeroko jak zwykły tor po tej stronie
  const guard = (side: -1 | 1): Float64Array => {
    const inner = new Float64Array(n).map(
      (_, i) => -side * (half ? Math.min(LANE_OVERLAP, half[i]! - 1.5 - LANE_GAP) : overlap),
    );
    for (const [from, to] of guardedStretches(line, ds, ranges, side, !!ready)) {
      for (let i = from; i <= to; i++) {
        const k = mod(i, n);
        inner[k] = side * (half ? Math.min(DEFENCE_INNER, half[k]! - 1.6) : DEFENCE_INNER);
      }
    }
    return smoothLoop(inner, 25, ds);
  };
  const sides = {
    [-2]: lane(
      -2,
      across((e) => -e),
      guard(-1),
    ),
    [-1]: lane(
      -1,
      across((e) => -e),
      across((_, o) => o),
    ),
    1: lane(
      1,
      across((_, o) => -o),
      across((e) => e),
    ),
    2: lane(
      2,
      guard(1),
      across((e) => e),
    ),
  };
  const plain = { ...sides, 0: line, ...(src.apart ? spread(centre, Object.values(sides), src.apart, ds, half) : {}) };
  const lineCurvature = line.curvature;

  const corners = ranges.map(({ name, turns, from, to }) => {
    let best = Math.round(from / ds);
    for (let i = best; i * ds <= to; i++) if (lineCurvature[i % n]! > lineCurvature[best % n]!) best = i;
    return { name, turns, s: best * ds };
  });

  // między odcinkami granica zmienia się liniowo, a odcinki mają już najmniejszą wartość z sąsiedztwa
  const wall = (cells: readonly number[] | undefined): Float64Array =>
    new Float64Array(n).map((_, i) => {
      if (!cells) return FAR_WALL;
      const f = (i * cells.length) / n;
      const k = Math.floor(f);
      const a = Math.abs(cells[k]!);
      return (a + (Math.abs(cells[(k + 1) % cells.length]!) - a) * (f - k)) / 10 - WALL_GAP;
    });
  const opening = (cells: readonly number[] | undefined): Uint8Array =>
    new Uint8Array(n).map((_, i) => (cells && cells[Math.round((i * cells.length) / n) % cells.length]! < 0 ? 1 : 0));
  // każdy tor ma mieć swoje bandy w walls.ts; pilnuje tego test, a tor w trakcie budowy ma je wszędzie daleko
  const walls = src.walls ?? WALLS[src.id];

  const from = (corner: number | null): number => (corner === null ? 0 : corners[corner]!.s);
  const track: Track = {
    id: src.id,
    name: src.name,
    length,
    n,
    ds,
    x: X,
    z: Z,
    tx: TX,
    tz: TZ,
    curvature: K,
    lineLat: line.lat,
    lineCurvature,
    lineScale: line.scale,
    // trasy do walki powstają na końcu, bo potrzebują stref hamowania z linii wyścigowej
    lanes: plain as unknown as Track['lanes'],
    sectorEnds: [src.sectorEnds[0] * metres, src.sectorEnds[1] * metres],
    corners,
    drs: src.drs.map(({ name, detection, activation }) => ({
      name,
      detection: mod(from(detection[0]) + detection[1] * metres, length),
      activation: mod(from(activation[0]) + activation[1] * metres, length),
    })),
    halfWidth: src.halfWidth,
    ...(half ? { halves: half } : {}),
    stretch: 1,
    asphalt: wet
      ? { wear: src.asphalt.wear * (src.asphalt.rain ?? 1), heat: src.asphalt.heat * WET.heat }
      : src.asphalt,
    recovery: src.recovery * (wet ? WET.recovery : 1),
    wet,
    hold: wet ? WET.hold : 1,
    walls: [wall(walls?.[0]), wall(walls?.[1])],
    open: [opening(walls?.[0]), opening(walls?.[1])],
  };
  const full = { ...track, lanes: { ...plain, ...fightLanes(track, overlap) } as unknown as Track['lanes'] };
  return { ...full, lanes: { ...full.lanes, ...pitEntryLanes(full) } };
}

/** Równo podzielona lista wartości, przeliczona na próbki toru. */
const resampled = (A: readonly number[], n: number): Float64Array =>
  new Float64Array(n).map((_, i) => {
    const f = (i * A.length) / n;
    const k = Math.floor(f);
    return A[k]! + (A[(k + 1) % A.length]! - A[k]!) * (f - k);
  });

/** Rozsuwa tory jazdy po dwóch stronach tam, gdzie schodzą się bliżej niż gap: każdy o połowę brakującej odległości. */
function spread(
  centre: Shape,
  sides: readonly Lane[],
  gap: number,
  ds: number,
  half: Float64Array | null,
): Record<number, Lane> {
  const n = centre.x.length;
  const [left, right] = [sides.filter((l) => l.id < 0), sides.filter((l) => l.id > 0)];
  const missing = Float64Array.from({ length: n }, (_, i) =>
    Math.max(0, gap - Math.min(...right.map((l) => l.lat[i]!)) + Math.max(...left.map((l) => l.lat[i]!))),
  );
  const reach = Math.round(30 / ds);
  const wide = missing.map((_, i) => {
    let most = 0;
    for (let k = -reach; k <= reach; k++) most = Math.max(most, missing[mod(i + k, n)]!);
    return most;
  });
  const push = smoothLoop(wide, 30, ds);
  return Object.fromEntries(
    sides.map(({ id, lat }) => {
      const moved = lat.map((d, i) => {
        const v = d + (Math.sign(id) * push[i]!) / 2;
        // na wąskiej ulicy tory nie mogą się rozsunąć poza jezdnię
        const most = half ? half[i]! - 1.25 : Infinity;
        return Math.max(-most, Math.min(most, v));
      });
      return [id, { id, lat: moved, ...measure(centre, moved, ds) }];
    }),
  );
}

/** Jak daleko w daną stronę może wyjechać środek auta. */
export const wallAt = (track: Track, s: number, side: -1 | 1): number =>
  sample(track, track.walls[side < 0 ? 0 : 1], s);
/** Lico bandy: metry od środka jezdni. */
export const wallFace = (track: Track, s: number, side: -1 | 1): number => wallAt(track, s, side) + WALL_GAP;
/** Połowa szerokości jezdni w tym miejscu. */
export const halfAt = (track: Pick<Track, 'halfWidth' | 'halves' | 'n' | 'ds' | 'length'>, s: number): number => {
  const { halves } = track;
  if (!halves) return track.halfWidth;
  const f = mod(s, track.length) / track.ds;
  const i = Math.floor(f);
  return halves[i % track.n]! + (halves[(i + 1) % track.n]! - halves[i % track.n]!) * (f - i);
};
/** Czy w tym miejscu nie ma bandy. */
export const openAt = (track: Track, s: number, side: -1 | 1): boolean =>
  track.open[side < 0 ? 0 : 1][Math.round(mod(s, track.length) / track.ds) % track.n] === 1;

/** Odczyt tablicy toru z interpolacją liniową; s może być dowolną drogą całkowitą. */
export function sample(track: Track, A: Float64Array, s: number): number {
  const f = mod(s, track.length) / track.ds;
  const i = Math.floor(f);
  const t = f - i;
  const a = A[i % track.n]!;
  return a + (A[(i + 1) % track.n]! - a) * t;
}

const MONZA: TrackSource = {
  id: 'monza',
  name: 'Monza',
  gps: MONZA_GPS,
  smoothing: 13,
  officialLength: 5793,
  // granice sektorów są przybliżone: oficjalna mapa nie podaje ich położenia w metrach
  sectorEnds: [1960, 3900],
  // jezdnia w grze jest szersza niż prawdziwa (średnio około 9,4 m), żeby bolidy były czytelne z góry
  halfWidth: 6.6,
  // w ulewie auto dłużej jedzie tu na granicy przyczepności, a jeden zjazd ma nadal wystarczać na 10 okrążeń
  asphalt: { wear: 1, heat: 1, rain: 0.82 },
  recovery: 1,
  corners: [
    { name: 'Variante del Rettifilo', turns: 'RL', from: 560, to: 720 },
    { name: 'Curva Grande', turns: 'R', from: 850, to: 1500 },
    { name: 'Variante della Roggia', turns: 'LR', from: 1780, to: 1930 },
    { name: 'Lesmo 1', turns: 'R', from: 2130, to: 2370 },
    { name: 'Lesmo 2', turns: 'R', from: 2480, to: 2680 },
    { name: 'Variante Ascari', turns: 'LRL', from: 3560, to: 3900 },
    { name: 'Parabolica', turns: 'R', from: 4750, to: 5200 },
  ],
  // mapa toru FIA, Monza 2025; zakręt liczymy od jego najwolniejszego punktu, więc położenie jest przybliżone
  drs: [
    { name: 'za Lesmo 2', detection: [4, -95], activation: [4, 170] },
    { name: 'prosta startowa', detection: [6, 20], activation: [null, 12] },
  ],
};

const MONACO: TrackSource = {
  id: 'monaco',
  name: 'Monako',
  line: { x: MONACO_X, z: MONACO_Z },
  smoothing: 8,
  officialLength: 3329.79,
  // długości sektorów z mapy toru FIA
  sectorEnds: [1048.7, 2464.7],
  // prawdziwa szerokość: tu wyprzedza się bardzo trudno i tak ma być
  halfWidth: 5,
  // gładki asfalt ulic: na okrążeniu jest dużo zakrętów, a mało prostych do chłodzenia
  asphalt: { wear: 0.75, heat: 0.38 },
  recovery: 0.2,
  corners: [
    { name: 'Sainte Dévote', turns: 'R', from: 110, to: 290 },
    { name: 'Massenet', turns: 'L', from: 640, to: 823.5 },
    { name: 'Casino', turns: 'R', from: 823.5, to: 982 },
    { name: 'Mirabeau', turns: 'R', from: 1030, to: 1186 },
    { name: 'Nawrót', turns: 'L', from: 1186, to: 1300 },
    { name: 'Portier', turns: 'R', from: 1381, to: 1517 },
    { name: 'Tunel', turns: 'R', from: 1690, to: 1870 },
    { name: 'Nouvelle Chicane', turns: 'LR', from: 1995, to: 2202 },
    { name: 'Tabac', turns: 'L', from: 2280, to: 2447.5 },
    { name: 'Basen', turns: 'LRRLL', from: 2447.5, to: 2884.5 },
    { name: 'La Rascasse', turns: 'R', from: 2884.5, to: 2961 },
    { name: 'Antony Noghès', turns: 'R', from: 2961, to: 3095 },
  ],
  // opis strefy z notatek FIA, Monako 2025, przeliczony na metry od linii mety
  drs: [{ name: 'prosta startowa', detection: [null, 2800], activation: [null, 3023] }],
};

const SPIELBERG: TrackSource = {
  id: 'spielberg',
  name: 'Spielberg',
  line: { x: SPIELBERG_X, z: SPIELBERG_Z },
  smoothing: 8,
  officialLength: 4306.1,
  // długości sektorów z mapy toru FIA
  sectorEnds: [1083.4, 2772.6],
  // zarządca toru podaje 12-13 m szerokości
  halfWidth: 6,
  // krótkie okrążenie z mocnymi hamowaniami: opony grzeją się tu szybciej niż na Monzy, a bateria ładuje się częściej;
  // w ulewie jeden zjazd ma wystarczać na 10 okrążeń tak samo jak na innych torach
  asphalt: { wear: 0.95, heat: 0.7, rain: 0.85 },
  recovery: 0.5,
  // między zakrętem 4 i 5 obie strony schodziły się na 2,8 m
  apart: 3.15,
  corners: [
    { name: 'Zakręt 1', turns: 'R', from: 238, to: 418 },
    // zakręt 2 jedzie się pełnym gazem, więc nikt przed nim nie hamuje ani nie broni strony
    { name: 'Zakręt 3', turns: 'R', from: 1175, to: 1355 },
    { name: 'Zakręt 4', turns: 'R', from: 1988, to: 2168 },
    { name: 'Zakręt 5', turns: 'R', from: 2181, to: 2361 },
    { name: 'Zakręt 6', turns: 'L', from: 2513, to: 2693 },
    { name: 'Zakręt 7', turns: 'L', from: 2813, to: 2993 },
    { name: 'Zakręt 8', turns: 'R', from: 3006, to: 3186 },
    { name: 'Zakręt 9', turns: 'R', from: 3566, to: 3746 },
    { name: 'Zakręt 10', turns: 'R', from: 3766, to: 3946 },
  ],
  // położenie linii z mapy toru FIA, Austria 2025, w metrach od linii startu
  drs: [
    { name: 'pod górę do trójki', detection: [null, 155], activation: [null, 438] },
    { name: 'w dół do czwórki', detection: [null, 1210], activation: [null, 1375] },
    { name: 'prosta startowa', detection: [null, 3736], activation: [null, 3974] },
  ],
};

const SPA: TrackSource = {
  id: 'spa',
  name: 'Spa-Francorchamps',
  line: { x: SPA_X, z: SPA_Z },
  smoothing: 8,
  officialLength: SPA_LENGTH,
  sectorEnds: [2124, 4908],
  // średnia szerokość toru to około 11 m, od 8 m w lesie do 16 m na polach startowych
  halfWidth: 5.5,
  asphalt: { wear: 0.62, heat: 0.7, rain: 0.85 },
  recovery: 0.7,
  apart: 3.15,
  corners: [
    { name: 'La Source', turns: 'R', from: 155, to: 335 },
    { name: 'Eau Rouge', turns: 'L', from: 860, to: 950 },
    { name: 'Raidillon', turns: 'RL', from: 955, to: 1170 },
    { name: 'Les Combes', turns: 'RL', from: 2200, to: 2430 },
    { name: 'Malmedy', turns: 'R', from: 2460, to: 2590 },
    { name: 'Bruxelles', turns: 'R', from: 2800, to: 3020 },
    { name: 'Zakręt 9', turns: 'L', from: 3080, to: 3230 },
    { name: 'Pouhon', turns: 'L', from: 3580, to: 4020 },
    { name: 'Fagnes', turns: 'RL', from: 4240, to: 4560 },
    { name: 'Campus', turns: 'R', from: 4710, to: 4870 },
    { name: 'Paul Frère', turns: 'R', from: 4950, to: 5130 },
    { name: 'Blanchimont', turns: 'L', from: 5660, to: 6100 },
    { name: 'Bus Stop', turns: 'RL', from: 6510, to: 6720 },
  ],
  drs: [
    { name: 'Kemmel', detection: [null, 660], activation: [null, 1474] },
    { name: 'prosta startowa', detection: [null, 6408], activation: [null, 6698] },
  ],
};

const INTERLAGOS: TrackSource = {
  id: 'interlagos',
  name: 'Interlagos',
  line: { x: INTERLAGOS_X, z: INTERLAGOS_Z },
  smoothing: 8,
  officialLength: INTERLAGOS_LENGTH,
  sectorEnds: [1178, 3115],
  // średnia szerokość toru to około 12 m
  halfWidth: 5.9,
  asphalt: { wear: 0.71, heat: 0.5, rain: 1 },
  recovery: 0.42,
  apart: 3.15,
  corners: [
    { name: 'S do Senna', turns: 'LR', from: 230, to: 515 },
    { name: 'Curva do Sol', turns: 'L', from: 520, to: 700 },
    { name: 'Descida do Lago', turns: 'L', from: 1293, to: 1640 },
    { name: 'Ferradura', turns: 'R', from: 1920, to: 2200 },
    { name: 'Laranjinha', turns: 'R', from: 2270, to: 2370 },
    { name: 'Pinheirinho', turns: 'L', from: 2400, to: 2540 },
    { name: 'Bico de Pato', turns: 'R', from: 2660, to: 2790 },
    { name: 'Mergulho', turns: 'L', from: 2850, to: 3040 },
    { name: 'Junção', turns: 'L', from: 3160, to: 3300 },
    { name: 'Arquibancadas', turns: 'L', from: 3850, to: 4060 },
  ],
  drs: [
    { name: 'Reta Oposta', detection: [null, 416], activation: [null, 772] },
    { name: 'prosta startowa', detection: [null, 3402], activation: [null, 3772] },
  ],
};

const POZNAN: TrackSource = {
  id: 'poznan',
  name: 'Tor Poznań',
  line: { x: POZNAN_X, z: POZNAN_Z },
  smoothing: 8,
  officialLength: POZNAN_LENGTH,
  // tor nie ma sektorów na stałe, więc to propozycja gry: trzy części o podobnym czasie, na prostych
  sectorEnds: [1340, 2745],
  // na zdjęciu lotniczym białe linie dzieli 11,5 m, z ich szerokością 11,7 m; operator podaje 12 m asfaltu
  halfWidth: 5.85,
  asphalt: { wear: 0.77, heat: 0.58, rain: 0.88 },
  recovery: 0.42,
  apart: 3.15,
  // numery według operatora, nazwy zwyczajowe tylko tam, gdzie podaje je więcej niż jedno źródło
  corners: [
    { name: 'Duża patelnia', turns: 'R', from: 360, to: 715 },
    { name: 'Zakręt 2', turns: 'R', from: 805, to: 1025 },
    { name: 'Zakręt Sławińskiego', turns: 'L', from: 1150, to: 1275 },
    { name: 'Zakręt 4', turns: 'L', from: 1410, to: 1567 },
    { name: 'Zakręt 5', turns: 'R', from: 1570, to: 1710 },
    { name: 'Mała patelnia', turns: 'R', from: 1965, to: 2080 },
    { name: 'Zakręt 7', turns: 'L', from: 2180, to: 2274 },
    { name: 'Zakręt 8', turns: 'R', from: 2277, to: 2460 },
    { name: 'Zakręt 9', turns: 'R', from: 2610, to: 2705 },
    { name: 'Zakręt 10', turns: 'L', from: 2790, to: 2865 },
    { name: 'Zakręt 11', turns: 'L', from: 3020, to: 3074 },
    { name: 'Zakręt 12', turns: 'R', from: 3076, to: 3134 },
    { name: 'Zakręt 13', turns: 'R', from: 3136, to: 3246 },
    { name: 'Zakręt 14', turns: 'R', from: 3665, to: 3850 },
  ],
  // jedyna prosta dość długa na DRS; pomiar odstępu przed ostatnim zakrętem
  drs: [{ name: 'prosta startowa', detection: [null, 3640], activation: [null, 3895] }],
};
const SOURCES: TrackSource[] = [MONZA, MONACO, SPIELBERG, SPA, INTERLAGOS, POZNAN];

/** Opis toru do menu. Nie wymaga budowania toru. */
export interface TrackInfo {
  readonly id: string;
  readonly name: string;
  /** Oficjalna długość okrążenia (m). */
  readonly length: number;
  /** Ile trwa zwykłe okrążenie w grze (s), do podania czasu wyścigu. */
  readonly lap: number;
  /** Ile okrążeń ma prawdziwe Grand Prix na tym torze (formula1.com, sezon 2026). Dłuższego wyścigu gra nie zaproponuje. */
  readonly laps: number;
  /**
   * Profil opon: jaką część pełnego Grand Prix przejeżdża jeden komplet pośrednich, zanim skończy się do zera. Mała część
   * oznacza tor na dwa postoje, duża na jeden. Bez podania MEDIUM_SHARE, czyli tor pośrodku.
   */
  readonly medium?: number;
  /** Ile sekund zwykły postój zabiera na tym torze, razem z przejazdem aleją. Do planowania przed startem. */
  readonly stop: number;
  /**
   * Ile sekund postój kosztuje przeciętnie ponad to, bo po wyjeździe trzeba dogrzać opony i wyprzedzić auta, które zostały
   * na torze. Na ulicach Monako najwięcej.
   */
  readonly traffic: number;
}
const LIST: TrackInfo[] = [
  { id: MONZA.id, name: MONZA.name, length: 5793, lap: 82, laps: 53, medium: 0.72, stop: 19.8, traffic: 1.5 },
  { id: MONACO.id, name: MONACO.name, length: 3337, lap: 73, laps: 78, medium: 0.82, stop: 16.2, traffic: 6 },
  { id: SPIELBERG.id, name: SPIELBERG.name, length: 4326, lap: 66, laps: 71, medium: 0.62, stop: 18.6, traffic: 1.5 },
  { id: SPA.id, name: SPA.name, length: 7004, lap: 105, laps: 44, stop: 16.2, traffic: 1.5 },
  { id: INTERLAGOS.id, name: INTERLAGOS.name, length: 4309, lap: 73, laps: 71, stop: 22.5, traffic: 1.5 },
  { id: POZNAN.id, name: POZNAN.name, length: 4083, lap: 66, laps: 75, stop: 20.8, traffic: 1.5 },
];
export const TRACKS: readonly TrackInfo[] = LIST;
/**
 * Dokłada tor spoza gry, na przykład z generatora torów (src/own-track.ts). Gra sama tego nie wywołuje, więc jej lista
 * torów jest zawsze ta sama. Tor o tym samym id zostaje zastąpiony.
 */
export function addTrack(source: TrackSource, info: TrackInfo): void {
  const put = <T extends { readonly id: string }>(list: T[], item: T): void => {
    const at = list.findIndex((t) => t.id === item.id);
    if (at < 0) list.push(item);
    else list[at] = item;
  };
  put(SOURCES, source);
  put(LIST, info);
  for (const key of [...cache.keys()]) if (key.split(' ')[0] === source.id) cache.delete(key);
}
export const trackInfo = (id: string): TrackInfo => TRACKS.find((t) => t.id === id) ?? TRACKS[0]!;

const cache = new Map<string, Track>();
/** Na tylu okrążeniach kończy się komplet pośrednich, gdy opony zużywają się w swoim zwykłym tempie. Podobnie na każdym torze. */
const MEDIUM_LAPS = 7.1;
/** Profil toru, który nie ma jeszcze własnego: między jednym a dwoma postojami. */
const MEDIUM_SHARE = 0.65;
/**
 * Ile razy wolniej zużywają się opony w wyścigu tej długości. Jedyny przelicznik dystansu: ten sam dla wszystkich aut,
 * mieszanek i pogody, ustalany raz przed startem. Komplet przejeżdża zawsze tę samą część wyścigu co w pełnym Grand Prix,
 * a najkrótsze wyścigi mają zwykłe zużycie (1). Sprawdzona była też potęga 0,9 z dystansu: opony trwały wtedy w wyścigu
 * na 10-15 okrążeń tyle, że jazda bez postoju wygrywała zawsze. 0 okrążeń oznacza tor bez podanego dystansu.
 */
export const tyreStretch = (
  { laps: full, medium = MEDIUM_SHARE }: Pick<TrackInfo, 'laps' | 'medium'>,
  laps: number,
): number => Math.max(1, (medium * Math.min(laps, full)) / MEDIUM_LAPS);
/**
 * wet: ten sam tor w czasie ulewy. To osobny obiekt, bo inne są na nim punkty hamowania i wszystkie wzorce czasu.
 * laps: długość wyścigu. Zmienia tylko tempo zużycia opon, więc geometria (te same tablice) jest wspólna.
 */
export function getTrack(id: string, wet = false, laps = 0): Track {
  const stretch = tyreStretch(trackInfo(id), laps);
  const key = `${id}${wet ? ' w deszczu' : ''}${stretch > 1 ? ` ${laps}` : ''}`;
  let t = cache.get(key);
  if (!t && stretch > 1) {
    const base = getTrack(id, wet);
    t = { ...base, stretch, asphalt: { ...base.asphalt, wear: base.asphalt.wear / stretch } };
    cache.set(key, t);
  }
  if (!t) {
    const source = SOURCES.find((s) => s.id === id);
    if (!source) throw new Error(`Nieznany tor: ${id}`);
    t = buildTrack(source, wet);
    cache.set(key, t);
  }
  return t;
}
