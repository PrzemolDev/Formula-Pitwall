/**
 * Aleja serwisowa jako osobna droga: metr po metrze położenie, kierunek, odpowiadające miejsce na torze i największa
 * prędkość. Dane pochodzą z mapy toru, więc nowy tor nie wymaga żadnego kodu.
 *
 * u: metry wzdłuż osi szybkiego pasa od początku alei. w: metry w bok od tej osi, dodatnie w stronę garaży.
 * Droga auta w wyścigu (distance) rośnie w alei tak samo jak na torze, więc okrążenia, kolejność i odstępy liczą się
 * bez wyjątków, a linię startu auto mija w alei dokładnie raz, na jej przedłużeniu.
 */
import { brakingZones } from '../corners.ts';
import { CAR } from '../params.ts';
import { brakeLimit, resistance, V_MAX } from '../profile.ts';
import { halfAt, mod, type Track } from '../track.ts';
import { PIT_DATA, type PitData } from './data.ts';
import { PIT } from './params.ts';

export interface PitLane {
  readonly data: PitData;
  /** Strona toru, po której biegnie aleja, i strona alei, po której są garaże: 1 to prawa. */
  readonly side: -1 | 1;
  readonly garages: -1 | 1;
  /** Liczba próbek co metr, od 0 do length. */
  readonly n: number;
  readonly length: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly y: Float64Array;
  /** Jednostkowy kierunek jazdy. */
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  /** Droga na torze względem linii startu: przed linią ujemna, za linią dodatnia. */
  readonly s: Float64Array;
  /** Położenie w bok od osi toru, dodatnie w prawo, tak jak u aut na torze. */
  readonly lateral: Float64Array;
  /** Największa prędkość bez innych aut: zakręty, hamowanie do ogranicznika i sam ogranicznik. */
  readonly top: Float64Array;
  readonly limit: number;
  readonly limitFrom: number;
  readonly limitTo: number;
  readonly line: number;
  readonly stalls: readonly number[];
  /** Droga zjazdu na stanowisko i wyjazdu z niego: przy gęstych stanowiskach krótsza, żeby minąć sąsiadów. */
  readonly turnIn: number;
  readonly merged: number;
  /** Tu kierowca przechodzi z toru do alei i z alei na tor. */
  readonly enter: number;
  readonly leave: number;
  /** Między tymi miejscami auto jest za krawędzią toru i nikt z jadących po torze go nie uwzględnia. */
  readonly hiddenFrom: number;
  readonly hiddenTo: number;
  /** Te same miejsca na torze oraz ostatnie chwile na wezwanie; metry od linii startu, od 0 do długości toru. */
  readonly entry: number;
  readonly exit: number;
  /** Ile metrów przed wjazdem mija ostatnia chwila na wezwanie, a od kiedy kierowca trzyma się strony alei. */
  readonly decide: number;
  readonly hug: number;
  /** Ile metrów przed wjazdem kierowca przestaje walczyć i szykuje się do zjazdu. Nie mniej niż hug. */
  readonly settle: number;
}

/** Odczyt próbek alei z interpolacją liniową. Poza końcami obowiązuje ostatnia próbka. */
export function along(lane: Pick<PitLane, 'n'>, A: Float64Array, u: number): number {
  if (u <= 0) return A[0]!;
  const last = lane.n - 1;
  if (u >= last) return A[last]!;
  const i = Math.floor(u);
  return A[i]! + (A[i + 1]! - A[i]!) * (u - i);
}

/** Miejsce w alei, któremu odpowiada droga względem linii startu. */
export function uOf(lane: PitLane, rel: number): number {
  let lo = 0;
  let hi = lane.n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lane.s[mid]! <= rel) lo = mid;
    else hi = mid;
  }
  const step = lane.s[hi]! - lane.s[lo]!;
  const t = step > 0 ? (rel - lane.s[lo]!) / step : 0;
  return lo + (t < 0 ? 0 : t > 1 ? 1 : t);
}

/** Droga toru względem linii startu, od minus pół okrążenia do pół okrążenia. */
export const relative = (track: Track, distance: number): number => {
  const s = mod(distance, track.length);
  return s > track.length / 2 ? s - track.length : s;
};

type Shape = Pick<
  Track,
  'x' | 'z' | 'tx' | 'tz' | 'n' | 'ds' | 'length' | 'curvature' | 'halfWidth' | 'halves' | 'hold'
>;

/** Najbliższe miejsce na torze: szuka w zakresie próbek i zwraca drogę oraz przesunięcie w bok. */
function project(track: Shape, px: number, pz: number, from: number, to: number): { s: number; side: number } {
  let least = Infinity;
  let s = 0;
  let side = 0;
  for (let k = from; k <= to; k++) {
    const i = mod(k, track.n);
    const j = (i + 1) % track.n;
    const dx = track.x[j]! - track.x[i]!;
    const dz = track.z[j]! - track.z[i]!;
    const l2 = dx * dx + dz * dz;
    let t = ((px - track.x[i]!) * dx + (pz - track.z[i]!) * dz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ox = px - track.x[i]! - dx * t;
    const oz = pz - track.z[i]! - dz * t;
    const d = ox * ox + oz * oz;
    if (d >= least) continue;
    least = d;
    s = (k + t) * track.ds;
    side = (oz * dx - ox * dz) / Math.sqrt(l2);
  }
  return { s, side };
}

export function buildLane(track: Shape, data: PitData): PitLane {
  const n = Math.floor(data.length) + 1;
  const [x, z, y, tx, tz, s, lateral, top] = Array.from({ length: 8 }, () => new Float64Array(n)) as [
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  const { points, side } = data;
  // równe odstępy co metr wzdłuż łamanej; długość łamanej dopasowujemy do długości z mapy
  const walk = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i]![0] - points[i - 1]![0];
    const dz = points[i]![1] - points[i - 1]![1];
    walk.push(walk[i - 1]! + Math.sqrt(dx * dx + dz * dz));
  }
  const total = walk.at(-1)!;
  for (let i = 0, k = 0; i < n; i++) {
    const at = (i / (n - 1)) * total;
    while (k < points.length - 2 && walk[k + 1]! < at) k++;
    const t = (at - walk[k]!) / (walk[k + 1]! - walk[k]!);
    const [a, b] = [points[k]!, points[k + 1]!];
    x[i] = a[0] + (b[0] - a[0]) * t;
    z[i] = a[1] + (b[1] - a[1]) * t;
    y[i] = a[2] + (b[2] - a[2]) * t;
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2);
    const b = Math.min(n - 1, i + 2);
    const dx = x[b]! - x[a]!;
    const dz = z[b]! - z[a]!;
    const l = Math.sqrt(dx * dx + dz * dz);
    tx[i] = dx / l;
    tz[i] = dz / l;
  }

  // Droga na torze. Przy wjeździe i wyjeździe, gdzie aleja biegnie tuż przy jezdni, to dokładny rzut na tor. Pośrodku
  // aleja może iść zupełnie inną drogą, więc tam droga rośnie równo, od wjazdu przez linię startu do wyjazdu.
  const reach = Math.round(30 / track.ds);
  const raw = new Float64Array(n);
  const follow = (start: number, step: 1 | -1): number => {
    let hint = project(track, x[start]!, z[start]!, 0, track.n - 1).s;
    let i = start;
    for (; i >= 0 && i < n; i += step) {
      const k = Math.round(hint / track.ds);
      const p = project(track, x[i]!, z[i]!, k - reach, k + reach);
      if (Math.abs(p.side) > halfAt(track, p.s) + 4 && Math.abs(i - start) > 5) break;
      raw[i] = hint = p.s;
    }
    return i - step;
  };
  const { line } = data;
  const head = Math.min(follow(0, 1), Math.floor(line) - 20);
  const tail = Math.max(follow(n - 1, -1), Math.ceil(line) + 20);
  const wrap = (v: number, before: boolean): number => {
    const m = mod(v, track.length);
    return before ? m - track.length : m;
  };
  const from = wrap(raw[head]!, true);
  const to = wrap(raw[tail]!, false);
  for (let i = 0; i < n; i++)
    s[i] =
      i <= head
        ? from + (raw[i]! - raw[head]!)
        : i >= tail
          ? to + (raw[i]! - raw[tail]!)
          : i <= line
            ? from + ((0 - from) * (i - head)) / (line - head)
            : (to * (i - line)) / (tail - line);
  for (let i = 1; i < n; i++) if (s[i]! < s[i - 1]! + 0.2) s[i] = s[i - 1]! + 0.2;
  const read = (A: Float64Array, at: number): number => {
    const f = mod(at, track.length) / track.ds;
    const i = Math.floor(f);
    return A[i % track.n]! + (A[(i + 1) % track.n]! - A[i % track.n]!) * (f - i);
  };
  for (let i = 0; i < n; i++)
    lateral[i] =
      (z[i]! - read(track.z, s[i]!)) * read(track.tx, s[i]!) - (x[i]! - read(track.x, s[i]!)) * read(track.tz, s[i]!);

  // największa prędkość: łuk osi alei, ogranicznik, a potem przejście wstecz jak w profilu toru
  const limit = data.limitKmh / 3.6;
  const limitTo = Math.min(data.limitTo, n - 2);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 6);
    const b = Math.min(n - 1, i + 6);
    const turn = tx[a]! * tz[b]! - tz[a]! * tx[b]!;
    const bend = Math.abs(turn) / Math.max(b - a, 1);
    const den = bend - PIT.lateral * track.hold * CAR.lateralAero;
    const v2 = den > 0 ? (PIT.lateral * track.hold * CAR.lateral) / den : V_MAX * V_MAX;
    top[i] = Math.min(V_MAX, Math.sqrt(v2));
    if (i >= Math.floor(data.limitFrom) && i <= Math.ceil(limitTo)) top[i] = Math.min(top[i]!, limit - PIT.underLimit);
  }
  for (let i = n - 2; i >= 0; i--) {
    const next = top[i + 1]!;
    const v = Math.sqrt(next * next + 2 * (PIT.brake * track.hold * brakeLimit(next) + resistance(next)));
    if (v < top[i]!) top[i] = v;
  }

  const spacing = Math.min(...data.stalls.slice(1).map((v, i) => v - data.stalls[i]!));
  const [inner, outer] = [-PIT.edge, PIT.visible];
  const first = (test: (i: number) => boolean): number => {
    for (let i = 0; i < n; i++) if (test(i)) return i;
    return 0;
  };
  const last = (test: (i: number) => boolean): number => {
    for (let i = n - 1; i >= 0; i--) if (test(i)) return i;
    return n - 1;
  };
  const off = (i: number, most: number): boolean => lateral[i]! * side > halfAt(track, s[i]!) + most;
  const enter = Math.max(
    1,
    first((i) => off(i, inner)),
  );
  const leave = Math.min(
    n - 2,
    last((i) => off(i, inner)),
  );
  return {
    data,
    side,
    garages: data.garages,
    n,
    length: n - 1,
    x,
    z,
    y,
    tx,
    tz,
    s,
    lateral,
    top,
    limit,
    limitFrom: data.limitFrom,
    limitTo,
    line: data.line,
    stalls: data.stalls,
    turnIn: Math.min(PIT.turnIn, spacing + 3),
    merged: Math.min(PIT.merged, spacing + 2.2),
    enter,
    leave,
    hiddenFrom: Math.max(
      enter,
      first((i) => off(i, outer)),
    ),
    hiddenTo: Math.min(
      leave,
      last((i) => off(i, outer)),
    ),
    entry: mod(s[enter]!, track.length),
    exit: mod(s[leave]!, track.length),
    decide: PIT.decideLeast,
    hug: PIT.decideLeast - 60,
    settle: PIT.decideLeast - 60,
  };
}

/** Dokłada aleję toru spoza gry (src/own-track.ts), zanim ktokolwiek zbuduje ten tor. Bez danych tor zostaje bez alei. */
export function addPit(id: string, data: PitData | null): void {
  const all = PIT_DATA as Record<string, PitData>;
  if (data) all[id] = data;
  else delete all[id];
}

const cache = new WeakMap<Track, PitLane | null>();

/** Aleja toru albo null, gdy tor nie ma jej danych. */
export function pitLane(track: Track): PitLane | null {
  const known = cache.get(track);
  if (known !== undefined) return known;
  const data = PIT_DATA[track.id];
  const lane = data ? withMoments(track, buildLane(track, data)) : null;
  cache.set(track, lane);
  return lane;
}

/** Ostatnia chwila na wezwanie to początek hamowania przed ostatnim zakrętem: potem kierowca jest już zajęty. */
function withMoments(track: Track, lane: PitLane): PitLane {
  let least = Infinity;
  let toApex = Infinity;
  for (const z of brakingZones(track)) {
    const d = mod(lane.entry - z.brake, track.length);
    if (d < least) [least, toApex] = [d, d - (z.apex - z.brake)];
  }
  const decide = Math.max(PIT.decideLeast, Math.min(PIT.decideMost, least));
  const hug = Math.min(PIT.lineMost, toApex > 150 ? toApex : decide - 60);
  // wjazd leży w samym ostatnim zakręcie: kto wejdzie w niego złym torem, ten już nie zdąży tego naprawić
  const settle = toApex > 150 ? hug : Math.max(hug, least + PIT.calm);
  return { ...lane, decide, hug, settle };
}
