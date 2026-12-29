/* Przebieg alei serwisowej jako osobna nitka, metry.
   Przeniesione z prezentacji 25 torów. Kształty i położenia pochodzą z danych o prawdziwych miejscach, wygląd jest własny. */
import { clamp, lerp, mod, smooth } from './core.js';

/* o: { side, in, out, E, X, inner }, g: { s0, s1, lane } odcinek przy garażach */
export function pitPath(P, o, g, surf) {
  const sd = o.side,
    len = P.len,
    pts = [],
    put = (s, d) => {
      const q = P.at(s, d * sd);
      pts.push([q.x, q.z]);
    },
    h = (s) => P.HW[P.idx(s)[0]];
  put(o.in - 40, h(o.in) - 1.8);
  put(o.in, h(o.in) - 0.8);
  o.E.forEach(([s, d, xz]) => (xz ? pts.push([s, d]) : put(s, d))); /* trzeci element: punkt podany wprost jako x, z */
  const a = Math.max(g.s0 - 8, (o.E.length ? (o.E[o.E.length - 1][2] ? -1e9 : o.E[o.E.length - 1][0]) : o.in) + 28),
    b = Math.min(g.s1 + 8, (o.X.length ? o.X[0][0] : o.out) - 28),
    n = Math.max(1, Math.round((b - a) / 18));
  if (g.at)
    for (let k = 0; k <= 20; k++) {
      const q = g.at(lerp(g.s0 - 4, g.s1 + 4, k / 20));
      pts.push([q.x, q.z]);
    }
  else for (let k = 0; k <= n; k++) put(lerp(a, b, k / n), g.lane);
  o.X.forEach(([s, d, xz]) => (xz ? pts.push([s, d]) : put(s, d)));
  {
    const e = P.at(o.out, 0),
      c = o.X[o.X.length - 1],
      es = o.X.length && c[1] < 0 ? -1 : 1;
    put(o.out, es * (h(o.out) - 0.8));
    put(o.out + 40, es * (h(o.out) - 1.8));
  }
  /* krzywa Catmulla-Roma, potem równe odstępy i wygładzenie */
  const cr = [],
    kn = (p, q) => Math.max(1e-3, Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1])));
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i],
      p2 = pts[i + 1],
      p0 = pts[i - 1] || [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]],
      p3 = pts[i + 2] || [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]],
      t1 = kn(p0, p1),
      t2 = t1 + kn(p1, p2),
      t3 = t2 + kn(p2, p3),
      m = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 1.5));
    for (let k = 0; k < m; k++) {
      const t = t1 + ((t2 - t1) * k) / m;
      cr.push(
        [0, 1].map((c) => {
          const A = (p0[c] * (t1 - t) + p1[c] * t) / t1,
            B = (p1[c] * (t2 - t) + p2[c] * (t - t1)) / (t2 - t1),
            C = (p2[c] * (t3 - t) + p3[c] * (t - t2)) / (t3 - t2),
            D = (A * (t2 - t) + B * t) / t2,
            E = (B * (t3 - t) + C * (t - t1)) / (t3 - t1);
          return (D * (t2 - t) + E * (t - t1)) / (t2 - t1);
        }),
      );
    }
  }
  cr.push(pts[pts.length - 1]);
  const res = (q, st) => {
    const L = [0];
    for (let i = 1; i < q.length; i++) L.push(L[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
    const T = L[L.length - 1],
      m = Math.round(T / st),
      out = [];
    let j = 0;
    for (let i = 0; i <= m; i++) {
      const s = (T * i) / m;
      while (j < q.length - 2 && L[j + 1] < s) j++;
      const f = (s - L[j]) / (L[j + 1] - L[j] || 1);
      out.push([lerp(q[j][0], q[j + 1][0], f), lerp(q[j][1], q[j + 1][1], f)]);
    }
    return out;
  };
  let Q = res(cr, 2.5);
  for (let r = 0; r < 14; r++)
    Q = Q.map((p, i) =>
      i && i < Q.length - 1
        ? [(Q[i - 1][0] + 2 * p[0] + Q[i + 1][0]) / 4, (Q[i - 1][1] + 2 * p[1] + Q[i + 1][1]) / 4]
        : p,
    );
  Q = res(Q, 2.5);
  const N = Q.length,
    F = () => new Float32Array(N),
    X = F(),
    Z = F(),
    Y = F(),
    TX = F(),
    TZ = F(),
    S = F(),
    LAT = F(),
    D = F(),
    TUN = new Uint8Array(N),
    TR = new Int32Array(N);
  let ds = 0;
  Q.forEach(([x, z], i) => {
    X[i] = x;
    Z[i] = z;
    if (i) ds += Math.hypot(x - Q[i - 1][0], z - Q[i - 1][1]);
  });
  ds /= N - 1;
  let last = P.idx(o.in - 40)[0];
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(N - 1, i + 1),
      dx = X[b] - X[a],
      dz = Z[b] - Z[a],
      l = Math.hypot(dx, dz) || 1;
    TX[i] = dx / l;
    TZ[i] = dz / l;
    const [d, q] = P.near(X[i], Z[i], 130);
    D[i] = d;
    TR[i] = q;
    LAT[i] = (X[i] - P.X[q]) * -P.TZ[q] + (Z[i] - P.Z[q]) * P.TX[q];
    let s = q * P.ds;
    if (s > len / 2) s -= len;
    S[i] = s;
    Y[i] = surf ? surf(X[i], Z[i]) : P.Y[q];
  }
  /* tunel: aleja przechodzi na drugą stronę toru */
  for (let i = 20; i < N - 20; i++)
    if (D[i] < P.HW[TR[i]] + 1 && Math.min(i, N - 1 - i) * ds > 60) {
      let l = i,
        r = i;
      while (l > 0 && Math.abs(LAT[l]) < 16) l--;
      while (r < N - 1 && Math.abs(LAT[r]) < 13) r++;
      if (LAT[l] * LAT[r] < 0) for (let k = l; k <= r; k++) TUN[k] = 1;
    }
  const C = 20,
    map = new Map(),
    key = (a, b) => a * 65537 + b;
  for (let i = 0; i < N; i++) {
    const k = key(Math.floor(X[i] / C), Math.floor(Z[i] / C));
    let a = map.get(k);
    if (!a) map.set(k, (a = []));
    a.push(i);
  }
  /* odległość od osi alei (do 20 m) i numer punktu */
  const near = (x, z) => {
    const a = Math.floor(x / C),
      b = Math.floor(z / C);
    let m = 1e9,
      j = -1;
    for (let u = a - 1; u <= a + 1; u++)
      for (let v = b - 1; v <= b + 1; v++) {
        const c = map.get(key(u, v));
        if (c)
          for (const i of c) {
            const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
            if (d < m) {
              m = d;
              j = i;
            }
          }
      }
    return [Math.sqrt(m), j];
  };
  /* odcinek z ograniczeniem prędkości: od 45 m przed garażami do 35 m za nimi */
  const at = (s) => {
      const q = g.at ? g.at(s) : P.at(s, g.lane * sd),
        e = (i) => Math.hypot(X[i] - q.x, Z[i] - q.z);
      let j = 0;
      for (let i = 1; i < N; i++) if (e(i) < e(j)) j = i;
      return j;
    },
    i0 = Math.max(0, at(g.s0 - 45)),
    i1 = Math.min(N - 1, at(g.s1 + 35));
  return { N, ds, len: ds * (N - 1), X, Y, Z, TX, TZ, S, LAT, D, TR, TUN, near, i0, i1, HW: F().fill(0), K: F() };
}
