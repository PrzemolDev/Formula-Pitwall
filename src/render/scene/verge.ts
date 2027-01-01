/**
 * Bandy toru stałego: odległość od jezdni wynika z kształtu toru i siły hamowania, a nie z domów czy wody. Tor, którego
 * bariery są na mapie, ma je dokładnie tam, gdzie stoją naprawdę, a bez bariery zostaje otwarte pobocze.
 * Tę samą linię czytają rysowanie, narzędzia z tools/tory i przez nie bandy w symulacji (src/sim/walls.ts), dlatego
 * zmiana otoczenia nie może jej przesunąć.
 */
import { HALF, type ScenePath } from './path.ts';
import { POZNAN_RAILS } from './rails/poznan.ts';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mod = (i: number, n: number): number => ((i % n) + n) % n;

/** Bariery odczytane z mapy przez tools/tory/bandy.ts: decymetry w równych odstępach, zero tam, gdzie ich nie ma. */
const RAILS: Readonly<Record<string, readonly [readonly number[], readonly number[]]>> = { poznan: POZNAN_RAILS };
/** Koniec bariery przechodzi w otwarte pobocze na tylu metrach. */
const FADE = 60;
/** Gdzie jedna bariera kończy się, a następna stoi dużo dalej, linia przechodzi do niej najwyżej z takim nachyleniem. */
const SLANT = 0.6;

export interface OpenVerge {
  /** Odległość bandy od osi toru z lewej i z prawej, w próbkach toru. */
  readonly BD: readonly [Float32Array, Float32Array];
  /** Czy w tym miejscu banda naprawdę stoi. */
  standing(i: number, side: number): boolean;
  isPit(i: number): boolean;
}

export function openVerge(path: ScenePath): OpenVerge {
  const { N, ds, K, KS, BR, EXT, cfg, walls } = path;
  if (walls)
    return {
      BD: walls.BD,
      standing: (i, side) => !walls.open[side > 0 ? 1 : 0][i],
      isPit: () => false,
    };
  const reach = (side: number): Float64Array => EXT[side > 0 ? 1 : 0];
  const isPit = (i: number): boolean => i * ds > cfg.pitIn || i * ds < cfg.pitOut;
  const barD = (i: number, side: number): number => {
    let out = 0;
    for (const o of [-24, -12, 0, 12]) out = Math.max(out, smooth(0.0022, 0.009, -KS[mod(i + o, N)]! * side));
    out = Math.max(out, BR[mod(i - 10, N)]! * 0.9);
    return Math.min(reach(side)[i]! - 2, lerp(HALF + 6.5, 44, out));
  };
  const line = (side: number): Float32Array => {
    const A = Float32Array.from({ length: N }, (_, i) => barD(i, side));
    return A.map((_, i) => {
      let v = 0;
      for (let k = -8; k <= 8; k++) v += A[mod(i + k, N)]!;
      return v / 17;
    });
  };
  const rails = RAILS[path.id];
  /** Odległość bariery z mapy w próbce toru albo zero. Mur alei liczy się osobno, więc tam mapy nie czytamy. */
  const onMap = (i: number, side: number): number => {
    const row = rails![side > 0 ? 1 : 0];
    if (side === (cfg.pitSide ?? 1) && isPit(i)) return 0;
    const u = (i / N) * row.length;
    const [a, b] = [row[Math.floor(u)]!, row[mod(Math.floor(u) + 1, row.length)]!];
    if (!a || !b) return 0;
    const d = Math.abs(a - b) > 15 ? Math.min(a, b) : lerp(a, b, u - Math.floor(u));
    return Math.min(reach(side)[i]! - 2, d / 10);
  };
  const real = rails && ([-1, 1] as const).map((side) => Float32Array.from({ length: N }, (_, i) => onMap(i, side)));
  const measured = (side: number): Float32Array => {
    const map = real![side > 0 ? 1 : 0]!;
    const plain = line(side);
    const D = map.map((d, i) => {
      if (d) return d;
      // w przerwie od końca bariery do zwykłego pobocza
      for (let k = 1; k * ds < FADE; k++)
        for (const o of [-k, k]) {
          const end = map[mod(i + o, N)]!;
          if (end) return lerp(end, plain[i]!, smooth(0, FADE, k * ds));
        }
      return plain[i]!;
    });
    for (const o of [1, -1])
      for (let k = 0; k < 2 * N; k++) {
        const i = mod(k * o, N);
        D[i] = Math.min(D[i]!, D[mod(i - o, N)]! + SLANT * ds);
      }
    return D;
  };
  const BD = rails ? ([measured(-1), measured(1)] as const) : ([line(-1), line(1)] as const);
  /* banda stoi wszędzie poza aleją, miejscami bez pobocza i wnętrzem ciasnych łuków, gdzie zwinęłaby się w ostry klin
     tuż przy tarce */
  /** Bariera z mapy stoi tam, gdzie linia bandy nie musiała od niej odejść, żeby ominąć przeskok. */
  const stands =
    real &&
    real.map((map, q) => {
      const own = Array.from(map, (d, i) => d > 0 && d - BD[q as 0 | 1][i]! < 0.6);
      // odstęp do 15 m między dwiema barierami to brama albo przeskok, a nie otwarte pobocze: tam banda biegnie dalej
      const near = (i: number, o: number): number => {
        for (let k = 1; k * ds <= 20; k++) if (own[mod(i + k * o, N)]) return k;
        return Infinity;
      };
      return own.map((yes, i) => yes || (near(i, -1) + near(i, 1) - 1) * ds < 15);
    });
  const room = (i: number, side: number): boolean =>
    (!stands || stands[side > 0 ? 1 : 0]![i]!) && !(side === (cfg.pitSide ?? 1) && isPit(i)) && reach(side)[i]! >= 13;
  const tight = (i: number, side: number): boolean => {
    let most = 0;
    for (let k = -9; k <= 9; k++) most = Math.max(most, K[mod(i + k, N)]! * side * BD[side > 0 ? 1 : 0][i]!);
    return most > 0.62;
  };
  /* przerwa krótsza niż 15 m to nie wnętrze łuku, tylko dziura w ogrodzeniu, więc banda biegnie tam dalej */
  const hole = (i: number, side: number): boolean => {
    let long = 1;
    for (const o of [-1, 1])
      for (let j = mod(i + o, N); !room(j, side) || tight(j, side); j = mod(j + o, N))
        if (!room(j, side) || ++long * ds >= 15) return false;
    return true;
  };
  const standing = (i: number, side: number): boolean => room(i, side) && (!tight(i, side) || hole(i, side));
  return { BD, standing, isPit };
}
