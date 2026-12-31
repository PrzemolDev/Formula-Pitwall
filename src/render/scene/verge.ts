/**
 * Bandy toru stałego: odległość od jezdni wynika tylko z kształtu toru i siły hamowania, a nie z domów czy wody.
 * Tę samą linię czytają rysowanie, narzędzia z tools/tory i przez nie bandy w symulacji (src/sim/walls.ts), dlatego
 * zmiana otoczenia nie może jej przesunąć.
 */
import { HALF, type ScenePath } from './path.ts';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mod = (i: number, n: number): number => ((i % n) + n) % n;

export interface OpenVerge {
  /** Odległość bandy od osi toru z lewej i z prawej, w próbkach toru. */
  readonly BD: readonly [Float32Array, Float32Array];
  /** Czy w tym miejscu banda naprawdę stoi. */
  standing(i: number, side: number): boolean;
  isPit(i: number): boolean;
}

export function openVerge(path: ScenePath): OpenVerge {
  const { N, ds, K, KS, BR, EXT, cfg } = path;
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
  const BD = [line(-1), line(1)] as const;
  /* banda stoi wszędzie poza aleją, miejscami bez pobocza i wnętrzem ciasnych łuków, gdzie zwinęłaby się w ostry klin
     tuż przy tarce */
  const room = (i: number, side: number): boolean =>
    !(side === (cfg.pitSide ?? 1) && isPit(i)) && reach(side)[i]! >= 13;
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
