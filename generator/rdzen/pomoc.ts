/** Drobne rachunki na pętli i na płaszczyźnie, wspólne dla całego generatora. */
export type Pkt = readonly [number, number];
export const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const gladko = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};
export const odleglosc = (a: Pkt, b: Pkt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const dlugosc = (p: readonly Pkt[]): number => p.slice(1).reduce((s, q, i) => s + odleglosc(p[i]!, q), 0);
export const cm = (v: number): number => Math.round(v * 100) / 100;

/** Najkrótsza różnica dróg na pętli, od minus połowy do połowy jej długości. */
export const roznica = (a: number, b: number, L: number): number => mod(a - b + L / 2, L) - L / 2;

/** Równe odstępy na zamkniętej łamanej. */
export function rowno(p: readonly Pkt[], n: number): [Float64Array, Float64Array, number] {
  const m = p.length;
  const S = new Float64Array(m + 1);
  for (let i = 0; i < m; i++) S[i + 1] = S[i]! + odleglosc(p[i]!, p[(i + 1) % m]!);
  const L = S[m]!;
  const [X, Z] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0, j = 0; i < n; i++) {
    const s = (i * L) / n;
    while (j < m - 1 && S[j + 1]! <= s) j++;
    const t = (s - S[j]!) / (S[j + 1]! - S[j]! || 1);
    const [a, b] = [p[j]!, p[(j + 1) % m]!];
    X[i] = lerp(a[0], b[0], t);
    Z[i] = lerp(a[1], b[1], t);
  }
  return [X, Z, L];
}

/** Wygładzanie po pętli jądrem (1 - u²)³ o promieniu innym w każdej próbce. */
/** gdzie: tylko te próbki się liczą, reszta zostaje bez zmian. */
export function wygladz(A: Float64Array, r: (i: number) => number, ds: number, gdzie?: Uint8Array): Float64Array {
  const n = A.length;
  return A.map((v, i) => {
    if (gdzie && !gdzie[i]) return v;
    const R = Math.round(r(i) / ds);
    if (R < 1) return v;
    let [w, s] = [0, 0];
    for (let k = -R; k <= R; k++) {
      const u = k / (R + 1);
      const c = (1 - u * u) ** 3;
      w += c;
      s += c * A[mod(i + k, n)]!;
    }
    return s / w;
  });
}
/** Najmniejsza wartość w sąsiedztwie, a potem łagodne przejścia: wynik nigdzie nie przekracza danych. */
export function dolem(A: Float64Array, promien: number, ds: number): Float64Array {
  const n = A.length;
  const R = Math.max(1, Math.round(promien / ds));
  const m = A.map((_, i) => {
    let v = Infinity;
    for (let k = -R; k <= R; k++) v = Math.min(v, A[mod(i + k, n)]!);
    return v;
  });
  return wygladz(m, () => promien, ds);
}

export interface Kierunki {
  readonly TX: Float64Array;
  readonly TZ: Float64Array;
  readonly K: Float64Array;
}
export function kierunki(X: Float64Array, Z: Float64Array, ds: number): Kierunki {
  const n = X.length;
  const [TX, TZ] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    const [a, b] = [mod(i - 1, n), (i + 1) % n];
    const [dx, dz] = [X[b]! - X[a]!, Z[b]! - Z[a]!];
    const l = Math.hypot(dx, dz) || 1;
    TX[i] = dx / l;
    TZ[i] = dz / l;
  }
  const K = TX.map((_, i) => {
    const [a, b] = [mod(i - 1, n), (i + 1) % n];
    return (TX[a]! * TZ[b]! - TZ[a]! * TX[b]!) / (2 * ds);
  });
  return { TX, TZ, K };
}

export function wWielokacie(p: Pkt, w: readonly Pkt[]): boolean {
  let w1 = false;
  for (let i = 0, j = w.length - 1; i < w.length; j = i++) {
    const [a, b] = [w[i]!, w[j]!];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) w1 = !w1;
  }
  return w1;
}
export const pole = (w: readonly Pkt[]): number =>
  w.reduce((s, a, i) => {
    const b = w[(i + 1) % w.length]!;
    return s + (a[0] * b[1] - b[0] * a[1]) / 2;
  }, 0);
export const srodek = (w: readonly Pkt[]): [number, number] => [
  w.reduce((s, p) => s + p[0], 0) / w.length,
  w.reduce((s, p) => s + p[1], 0) / w.length,
];
/** Rzut punktu na odcinek: ułamek jego długości i odległość. */
export function naOdcinek(p: Pkt, a: Pkt, b: Pkt): [t: number, d: number] {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return [t, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t)];
}
/** Miejsce przecięcia odcinków AB i CD jako ułamki ich długości albo null. */
export function przeciecie(a: Pkt, b: Pkt, c: Pkt, d: Pkt): [number, number] | null {
  const [rx, rz, sx, sz] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const m = rx * sz - rz * sx;
  if (Math.abs(m) < 1e-9) return null;
  const [qx, qz] = [c[0] - a[0], c[1] - a[1]];
  const [t, u] = [(qx * sz - qz * sx) / m, (qx * rz - qz * rx) / m];
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

/** Odcinki w kratkach: szybkie pytanie, które z nich leżą blisko punktu. */
export class Kratki<T> {
  private readonly pola = new Map<number, Set<T>>();
  readonly bok: number;
  constructor(bok = 25) {
    this.bok = bok;
  }
  private static klucz(a: number, b: number): number {
    return (a + 32768) * 65536 + (b + 32768);
  }
  dodaj(a: Pkt, b: Pkt, co: T): void {
    const f = (v: number): number => Math.floor(v / this.bok);
    for (let i = f(Math.min(a[0], b[0])); i <= f(Math.max(a[0], b[0])); i++)
      for (let j = f(Math.min(a[1], b[1])); j <= f(Math.max(a[1], b[1])); j++) {
        const k = Kratki.klucz(i, j);
        const s = this.pola.get(k);
        if (s) s.add(co);
        else this.pola.set(k, new Set([co]));
      }
  }
  blisko(p: Pkt, r: number): Set<T> {
    const out = new Set<T>();
    const f = (v: number): number => Math.floor(v / this.bok);
    for (let i = f(p[0] - r); i <= f(p[0] + r); i++)
      for (let j = f(p[1] - r); j <= f(p[1] + r); j++)
        for (const t of this.pola.get(Kratki.klucz(i, j)) ?? []) out.add(t);
    return out;
  }
}
/** Wielokąty w kratkach, do szybkiego pytania, co leży w pobliżu punktu. */
export function klatka(ksztalty: ReadonlyArray<readonly Pkt[]>): Kratki<readonly Pkt[]> {
  const out = new Kratki<readonly Pkt[]>(30);
  for (const r of ksztalty) {
    const [xs, zs] = [r.map((q) => q[0]), r.map((q) => q[1])];
    out.dodaj([Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)], r);
  }
  return out;
}
