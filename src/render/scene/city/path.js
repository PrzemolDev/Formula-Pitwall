/* Odczyt danych toru i geometria nitki. Skala 1:1, metry.
   Przeniesione z prezentacji 25 torów. Kształty i położenia pochodzą z danych o prawdziwych miejscach, wygląd jest własny. */
import { clamp, lerp, mod, smooth } from './core.js';

const bytes = (b) => {
  const s = atob(b),
    u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
};
export const dec = (b, K) => new K(bytes(b).buffer);
/* pierścień w decymetrach: pierwszy punkt, potem przyrosty */
export const ringOf = (r) => {
  const o = new Array(r.length / 2);
  let x = 0,
    z = 0;
  for (let i = 0; i < o.length; i++) {
    x += r[i * 2];
    z += r[i * 2 + 1];
    o[i] = [x / 10, z / 10];
  }
  return o;
};

/* guide: linia jazdy i siła hamowania z symulacji, żeby ślady gumy leżały tam, gdzie jeżdżą auta.
   own: gotowa nitka gry (ScenePath); wtedy dane mają tylko otoczenie, a tor jest dokładnie ten, po którym jadą auta */
export function makePath(D, M, guide, own) {
  const N = D.n,
    ds = D.ds,
    len = D.L,
    F = () => new Float32Array(N);
  const un = ([a, b]) => {
    const d = dec(b, Int16Array),
      o = F();
    let v = a;
    o[0] = v / 100;
    for (let i = 1; i < N; i++) {
      v += d[i - 1];
      o[i] = v / 100;
    }
    return o;
  };
  const X = own ? own.X : un(D.x),
    Z = own ? own.Z : un(D.z),
    Y = own ? own.Y : un(D.y),
    HW = own ? own.HW : F().fill(D.hw[0]);
  if (!own && D.hw[1]) dec(D.hw[1], Uint8Array).forEach((v, i) => (HW[i] = v / 20));
  const gauss = (A, sig) => {
    const R = Math.ceil((sig * 3) / ds),
      w = [],
      out = F();
    let sum = 0;
    for (let k = -R; k <= R; k++) {
      const v = Math.exp(-((k * ds) ** 2) / (2 * sig * sig));
      w.push(v);
      sum += v;
    }
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (let k = -R; k <= R; k++) v += A[mod(i + k, N)] * w[k + R];
      out[i] = v / sum;
    }
    return out;
  };
  const minf = (A, r) => {
    const o = F();
    for (let i = 0; i < N; i++) {
      let v = 1e9;
      for (let k = -r; k <= r; k++) v = Math.min(v, A[mod(i + k, N)]);
      o[i] = v;
    }
    return o;
  };
  const TX = own ? own.TX : F(),
    TZ = own ? own.TZ : F(),
    K = own ? own.K : F();
  for (let i = 0; i < N && !own; i++) {
    const a = mod(i - 1, N),
      b = (i + 1) % N,
      dx = X[b] - X[a],
      dz = Z[b] - Z[a],
      l = Math.hypot(dx, dz);
    TX[i] = dx / l;
    TZ[i] = dz / l;
  }
  for (let i = 0; i < N && !own; i++) {
    const a = mod(i - 1, N),
      b = (i + 1) % N;
    K[i] = (TX[a] * TZ[b] - TZ[a] * TX[b]) / (2 * ds);
  } // dodatnia = zakręt w prawo
  const KS = own ? own.KS : gauss(K, 22);
  /* pochylenie poprzeczne wybranych zakrętów */
  const BK = F();
  for (const c in M.bank || {}) {
    const q = D.cor.find((e) => e[0] === String(c)),
      [deg, L] = M.bank[c];
    if (!q) continue;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(mod(i * ds - q[1] + len / 2, len) - len / 2);
      BK[i] += q[2] * Math.tan((deg * Math.PI) / 180) * smooth(L / 2 + 35, L / 2 - 10, d);
    }
  }
  const { RL, BR } = own ?? guide(X, Z);
  let x0 = 1e9,
    x1 = -1e9,
    z0 = 1e9,
    z1 = -1e9;
  for (let i = 0; i < N; i++) {
    x0 = Math.min(x0, X[i]);
    x1 = Math.max(x1, X[i]);
    z0 = Math.min(z0, Z[i]);
    z1 = Math.max(z1, Z[i]);
  }

  /* wiadukt nad własnym torem (Suzuka): górna nitka nie kształtuje terenu */
  const deck = new Uint8Array(N);
  /* mosty toru z generatora: jezdnia nie kształtuje pod nimi terenu */
  for (const [a, b] of D.deck || [])
    for (let i = 0; i < N; i++) if (mod(i * ds - a, len) <= mod(b - a, len)) deck[i] = 1;
  if (D.cross)
    for (let i = 0; i < N; i++) if (Math.abs(mod(i * ds - D.cross[1] + len / 2, len) - len / 2) < 24) deck[i] = 1;

  /* szybkie szukanie najbliższych punktów */
  const C = 40,
    gx = x0 - 160,
    gz = z0 - 160,
    GW = Math.ceil((x1 - x0 + 320) / C),
    GH = Math.ceil((z1 - z0 + 320) / C),
    cells = Array.from({ length: GW * GH }, () => []);
  for (let i = 0; i < N; i++) cells[(((Z[i] - gz) / C) | 0) * GW + (((X[i] - gx) / C) | 0)].push(i);
  const near = (x, z, R = 130, noDeck) => {
    const cx = Math.floor((x - gx) / C),
      cz = Math.floor((z - gz) / C);
    let b = 1e12,
      bi = -1;
    for (let r = 0; r * C <= R + C; r++) {
      if (bi >= 0 && b < ((r - 1) * C) ** 2) break;
      for (let j = cz - r; j <= cz + r; j++) {
        if (j < 0 || j >= GH) continue;
        for (let i = cx - r; i <= cx + r; i += j === cz - r || j === cz + r ? 1 : 2 * r || 1) {
          if (i < 0 || i >= GW) continue;
          for (const q of cells[j * GW + i]) {
            if (noDeck && deck[q]) continue;
            const d = (X[q] - x) ** 2 + (Z[q] - z) ** 2;
            if (d < b) {
              b = d;
              bi = q;
            }
          }
        }
      }
    }
    return [Math.sqrt(b), bi];
  };
  /* uśredniona wysokość nitek w promieniu 80 m */
  const mix = (x, z) => {
    const cx = Math.floor((x - gx) / C),
      cz = Math.floor((z - gz) / C);
    let sw = 0,
      sy = 0,
      m = 1e12;
    for (let j = cz - 2; j <= cz + 2; j++)
      if (j >= 0 && j < GH)
        for (let i = cx - 2; i <= cx + 2; i++)
          if (i >= 0 && i < GW)
            for (const q of cells[j * GW + i]) {
              if (deck[q] || q % 2) continue;
              const d = (X[q] - x) ** 2 + (Z[q] - z) ** 2;
              if (d > 6400) continue;
              const w = 1 / (d + 9) ** 2;
              sw += w;
              sy += w * Y[q];
              if (d < m) m = d;
            }
    return sw ? [Math.sqrt(m), sy / sw] : null;
  };

  /* teren z modelu wysokości, dopasowany do toru */
  const TN = D.TN,
    HG = dec(D.h, Int16Array),
    ob = D.ob,
    os = ob[2] - ob[0];
  const dem = (x, z) => {
    const fx = clamp(((x - ob[0]) / os) * TN, 0, TN - 0.001),
      fz = clamp(((z - ob[1]) / os) * TN, 0, TN - 0.001),
      i = fx | 0,
      j = fz | 0,
      u = fx - i,
      v = fz - j,
      h = (a, b) => HG[b * (TN + 1) + a] / 10;
    return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
  };
  const ground = (x, z) => {
    const H = dem(x, z),
      m = mix(x, z);
    return m ? lerp(m[1], H, smooth(14, 76, m[0])) : H;
  };

  /* miejsce z boku toru: inna nitka, woda, budynki */
  const lims = D.lim.map((b) => {
      const u = dec(b, Uint8Array);
      return (i) => u[i] / 4;
    }),
    wls = D.wl.map((b) => {
      const u = dec(b, Uint8Array);
      return (i) => u[i] / 4;
    });
  /* MID: odległość do granicy z sąsiednim odcinkiem toru (środek między nitkami albo środek ciasnego łuku), MI: numer tamtego punktu */
  const EXT = [],
    WAT = [],
    MID = [],
    MI = [];
  [-1, 1].forEach((sd, q) => {
    if (own) {
      /* zasięg pobocza toru stałego policzyła już gra */
      const BD = own.walls?.BD[q];
      /* na moście pobocze kończy się za bandą, bo dalej ma być widać wodę i teren pod spodem */
      EXT.push(BD ? own.EXT[q].map((v, i) => (deck[i] ? Math.min(v, BD[i] + 0.45) : v)) : own.EXT[q]);
      WAT.push(F().map((_, i) => wls[q](i)));
      MID.push(F().fill(99));
      MI.push(new Int32Array(N).fill(-1));
      return;
    }
    const E = F(),
      W = F(),
      Q = F().fill(99),
      QI = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
      if (deck[i]) {
        E[i] = HW[i] + 1.4;
        continue;
      }
      const far = (d) => {
        const e = near(X[i] - TZ[i] * sd * d, Z[i] + TX[i] * sd * d, 60);
        return e[0] < d - 0.3 - d * 0.02 ? e[1] : -1;
      };
      let d = HW[i] + 0.3,
        hit = -1;
      for (; d < 46; d += 3) if ((hit = far(d)) >= 0) break;
      if (hit >= 0) {
        let a = Math.max(d - 3, HW[i] + 0.3);
        for (; a < d; a += 0.3) {
          const q = far(a);
          if (q >= 0) {
            hit = q;
            break;
          }
        }
        d = a;
        if (!deck[hit]) {
          Q[i] = d;
          QI[i] = hit;
        } else d = Math.max(d, HW[i] + 1.4);
      }
      E[i] = Math.min(d, 46);
      W[i] = wls[q](i);
      if (W[i] - 0.8 < E[i]) E[i] = Math.max(HW[i] + 1.6, W[i] - 0.8);
    }
    const A = gauss(minf(E, 3), 7);
    for (let i = 0; i < N; i++) A[i] = Math.min(Math.max(HW[i] + 1.2, A[i]), Math.max(HW[i] + 0.3, Q[i]));
    EXT.push(A);
    WAT.push(W);
    MID.push(Q);
    MI.push(QI);
  });
  const idx = (s) => {
    const f = mod(s, len) / ds,
      i = Math.floor(f) % N;
    return [i, (i + 1) % N, f - Math.floor(f)];
  };
  const samp = (A, s) => {
    const [i, j, t] = idx(s);
    return lerp(A[i], A[j], t);
  };
  /* wysokość jezdni przy pochyleniu: krawędź wewnętrzna zostaje na poziomie gruntu */
  const bankH = (i, d) => {
    const b = BK[i];
    if (!b) return 0;
    const h = HW[i] + 0.6;
    return -clamp(d, -h, h) * b + h * Math.abs(b);
  };
  const at = (s, d = 0, h = 0) => {
    const [i, j, t] = idx(s),
      tx = lerp(TX[i], TX[j], t),
      tz = lerp(TZ[i], TZ[j], t);
    return {
      x: lerp(X[i], X[j], t) - tz * d,
      y: lerp(Y[i] + bankH(i, d), Y[j] + bankH(j, d), t) + h,
      z: lerp(Z[i], Z[j], t) + tx * d,
      tx,
      tz,
      i,
    };
  };
  return {
    N,
    ds,
    len,
    X,
    Y,
    Z,
    TX,
    TZ,
    K,
    KS,
    BK,
    HW,
    RL,
    BR,
    EXT,
    WAT,
    MID,
    MI,
    lims,
    deck,
    near,
    ground,
    dem,
    idx,
    samp,
    at,
    bankH,
    gauss,
    minf,
    line: (s) => samp(RL, s),
    box: { x0, x1, z0, z1 },
  };
}
