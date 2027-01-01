/* Części toru stałego, których nie ma na ulicach miasta: bandy z oponami za szerokim poboczem, budynek boksów przy
   alei z symulacji, stary tor betonowy, kładki dla widzów i zjazdy dróg pod jezdnię. Same bryły, bez wpływu na wyścig. */
import { along, uOf } from '../../../sim/pit/lane.ts';
import { PIT } from '../../../sim/pit/params.ts';
import { TEAMS } from '../../teams.ts';
import { lerp, mod, smooth } from './core.js';
import { ringOf } from './path.js';

/* ---------- aleja ---------- */
/* Umowna odległość osi alei leżącej poza torem: liczy się tylko różnica między nią a garażami. */
export const FAR = 20;
/* Boksy toru stałego wynikają z alei, którą jadą auta, więc garaże, mur i stanowiska stoją dokładnie przy niej. */
export function openPit(lane, far = false) {
  /* aleja poza torem, na przykład za rzędem domów: garaże mierzy się metrami alei i odległością od jej osi */
  if (far)
    return {
      ...{ far, side: lane.side, in: lane.s[0], out: lane.s[lane.n - 1], stalls: lane.stalls },
      face: { d: FAR + PIT.garages, s0: lane.stalls[0] - 7, s1: lane.stalls.at(-1) + 7, lane: FAR },
    };
  const at = lane.stalls.map((u) => along(lane, lane.s, u)),
    gap = (at.at(-1) - at[0]) / (at.length - 1),
    mid = Math.abs(along(lane, lane.lateral, lane.stalls[5]));
  return {
    side: lane.side,
    in: lane.s[0],
    out: lane.s[lane.n - 1],
    face: { d: mid + PIT.garages, s0: at[0] - gap / 2, s1: at.at(-1) + gap / 2, lane: mid },
    stalls: at,
  };
}

/* Ta sama postać co pitPath w pit.js, ale oś pochodzi wprost z symulacji, a nie z punktów wpisanych ręcznie. */
export function lanePath(P, lane, surf) {
  const st = 2,
    N = Math.floor((lane.n - 1) / st) + 1,
    F = () => new Float32Array(N),
    [X, Z, Y, TX, TZ, S, LAT, D] = Array.from({ length: 8 }, F),
    TR = new Int32Array(N),
    C = 20,
    cells = new Map(),
    key = (a, b) => a * 65537 + b;
  for (let k = 0; k < N; k++) {
    const u = k * st;
    X[k] = lane.x[u];
    Z[k] = lane.z[u];
    TX[k] = lane.tx[u];
    TZ[k] = lane.tz[u];
    [D[k], TR[k]] = P.near(X[k], Z[k], 130);
    /* stanowiska na osobnym placu mogą stać dalej od toru, niż sięga zwykłe szukanie */
    if (TR[k] < 0) [D[k], TR[k]] = P.near(X[k], Z[k], Math.max(300, P.len ?? 0));
    S[k] = lane.s[u];
    LAT[k] = lane.lateral[u];
    Y[k] = surf(X[k], Z[k]);
    const c = key(Math.floor(X[k] / C), Math.floor(Z[k] / C));
    if (!cells.has(c)) cells.set(c, []);
    cells.get(c).push(k);
  }
  const near = (x, z) => {
    const a = Math.floor(x / C),
      b = Math.floor(z / C);
    let m = 1e9,
      j = -1;
    for (let u = a - 1; u <= a + 1; u++)
      for (let v = b - 1; v <= b + 1; v++)
        for (const i of cells.get(key(u, v)) ?? []) {
          const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
          if (d < m) [m, j] = [d, i];
        }
    return [Math.sqrt(m), j];
  };
  return {
    ...{ N, ds: st, len: st * (N - 1), X, Y, Z, TX, TZ, S, LAT, D, TR, TUN: new Uint8Array(N), near },
    ...{ i0: Math.round(lane.limitFrom / st), i1: Math.round(lane.limitTo / st), HW: F(), K: F() },
  };
}

/* ---------- bandy ---------- */
/* Ściana w miejscu bandy z symulacji: na prostych mur z reklamami, przed zakrętem pas osłony i trzy rzędy opon. */
/* fine: krótsze odcinki. Na zewnątrz ciasnego łuku długi odcinek ścinałby go do środka, a na skarpie stałby za nisko. */
/* fence: siatka nad bandą na ulicach; deep(i, q): ile miejsca jest za bandą, zanim zacznie się dom. */
export function openBarriers({ P, verge, corn, solid, ads, kerb, fine = false, fence = null, deep = null }) {
  const { N, ds } = P,
    rails = [],
    st = fine ? 1 : 3,
    H = 1.15,
    /* reklamy powtarzają się całą liczbę razy, a ostatni odcinek kończy się dokładnie na linii startu */
    adLen = (N * ds) / Math.round((N * ds) / 64),
    wall = ['#d2d3d4', '#bfc2c5'];
  for (let i = 0; i < N; i += st)
    for (const side of [-1, 1]) {
      if (!verge.standing(i, side)) continue;
      const q = side > 0 ? 1 : 0,
        step = Math.min(st, N - i),
        j = (i + step) % N,
        a = { s: i * ds, d: P.BD[q][i], y: P.BG[q][i] },
        b = { s: (i + step) * ds, d: P.BD[q][j], y: P.BG[q][j] },
        v = (p, o, h) => {
          const r = P.at(p.s, (p.d + o) * side);
          return [r.x, p.y + h, r.z];
        },
        k = (i / 3) | 0,
        u0 = (a.s / adLen) % 1,
        u1 = u0 + (step * ds) / adLen,
        room = deep ? Math.min(deep(i, q), deep(j, q)) : 9,
        /* na wąskiej ulicy opony się nie mieszczą, więc zostaje sam mur */
        corner = (corn(i) > 0.3 || P.BR[i] > 0.3) && room > 0.8,
        band = k % 4 < 2 ? kerb[0] : '#f0ede6';
      (corner ? solid : ads).quad(
        v(a, 0, -0.3),
        v(b, 0, -0.3),
        v(b, 0, H),
        v(a, 0, H),
        corner ? band : '#fff',
        side > 0 ? [-u0, 0, -u1, 0, -u1, 1, -u0, 1] : [u0, 0, u1, 0, u1, 1, u0, 1],
      );
      const rows = corner ? [0.5, 1.3, 2.1, 2.9] : [1];
      const thick = Math.min(0.5, Math.max(0.12, room - 0.1) / rows.at(-1));
      let from = 0;
      rows.forEach((to, r) => {
        const color = !corner ? wall[k % 2] : r === 0 ? band : (r + k) % 2 ? '#33353a' : '#232528';
        solid.quad(v(a, from * thick, H), v(b, from * thick, H), v(b, to * thick, H), v(a, to * thick, H), color);
        from = to;
      });
      const t = from * thick;
      if (fence)
        fence.quad(v(a, t, H), v(b, t, H), v(b, t, H + 2.4), v(a, t, H + 2.4), '#fff', [
          ...[(i * ds) / 1.6, 0, ((i + step) * ds) / 1.6, 0, ((i + step) * ds) / 1.6, 1.5, (i * ds) / 1.6, 1.5],
        ]);
      solid.quad(v(b, t, -0.6), v(a, t, -0.6), v(a, t, H), v(b, t, H), corner ? '#1d1f22' : '#a7aaae');
      rails.push({
        front: [v(a, 0, 0), v(b, 0, 0)],
        back: [v(a, t, 0), v(b, t, 0)],
        ...{ height: H, corner, net: !!fence },
      });
    }
  return rails;
}

/* ---------- boksy i padok ---------- */
const inside = (ring, x, z) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i],
      [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
};

/* gap: odległość muru od osi alei. Tam, gdzie aleja biegnie tuż przy torze, mur musi stać bliżej niej. */
export function paddock({ P, D, lane, pit, surf, solid, lit, night, rain, gap = 4.4 }) {
  const sd = pit.side,
    { d: front } = pit.face,
    pt = (s, d, h = 0) => {
      const p = P.at(s, d * sd);
      p.y = surf(p.x, p.z) + h;
      return p;
    },
    ang = (p) => Math.atan2(-p.tz, p.tx),
    laneLat = (s) => Math.abs(along(lane, lane.lateral, uOf(lane, s)));
  /* przy ciasnym zakręcie prosto za garażami biegnie już kolejna nitka toru albo wyjazd z alei */
  const nearLane = (p) => {
    let d = Infinity;
    for (let u = 0; u < lane.n; u++) d = Math.min(d, Math.hypot(lane.x[u] - p.x, lane.z[u] - p.z));
    return d;
  };
  const onRoad = (p, gap) => {
    const [d, q] = P.near(p.x, p.z, 130);
    // za nitką po drugiej stronie padoku liczy się też jej pobocze, aż do bandy
    return d < (P.BD ? Math.max(P.BD[0][q], P.BD[1][q]) : P.HW[q]) + gap || nearLane(p) < gap;
  };
  /* domy i trybuny z mapy: ciężarówka staje tylko tam, gdzie naprawdę jest pusty plac */
  const mid = pt((pit.face.s0 + pit.face.s1) / 2, 60),
    houses = [...D.b.map((b) => ringOf(b[3])), ...D.st.map((b) => ringOf(b[1]))].filter((r) =>
      r.some(([x, z]) => Math.hypot(x - mid.x, z - mid.z) < 330),
    ),
    empty = (s, d, w, l) => {
      const box = [];
      for (const a of [-0.5, 0, 0.5]) for (const b of [-0.5, -0.17, 0.17, 0.5]) box.push(pt(s + a * w, d + b * l));
      const c = pt(s, d);
      if (box.some((p) => onRoad(p, 6))) return false;
      return !houses.some(
        (r) =>
          box.some((p) => inside(r, p.x, p.z)) ||
          r.some(([x, z]) => {
            const a = (x - c.x) * c.tx + (z - c.z) * c.tz,
              b = (z - c.z) * c.tx - (x - c.x) * c.tz;
            return Math.abs(a) < w / 2 + 0.5 && Math.abs(b) < l / 2 + 0.5;
          }),
      );
    };
  const { stalls } = pit,
    parts = 3;
  for (let k = 0; k < stalls.length; k++) {
    /* garaż zajmuje pół drogi do sąsiadów, bo odstępy stanowisk nie są równe */
    const from = k ? (stalls[k - 1] + stalls[k]) / 2 : pit.face.s0,
      to = k < stalls.length - 1 ? (stalls[k] + stalls[k + 1]) / 2 : pit.face.s1,
      gw = to - from,
      t = TEAMS[k];
    for (let h = 0; h < parts; h++) {
      const s = from + ((h + 0.5) * gw) / parts,
        f = pt(s, front + 0.15),
        a = ang(f),
        W = gw / parts - 0.25,
        on = (d, up) => ({ ...pt(s, d), y: f.y + up }),
        box = (g, d, up, L, H, w, c, top) => {
          const p = on(d, up);
          g.box(p.x, p.y, p.z, L, H, w, a, c, top);
        };
      box(solid, front + 5.8, -0.8, gw / parts, 5.4, 11.4, '#d8d7d2', '#b9bab8');
      box(lit, front + 0.15, 0, W - 0.7, 3.3, 0.3, night ? '#8f8163' : rain ? '#d9ccae' : '#6d6a62');
      box(solid, front + 0.15, 3.4, W, 1.1, 0.7, t.c1);
      box(solid, front + 7.3, 4.6, gw / parts, 3.4, 8.4, h % 2 ? '#2c2e33' : '#33363c', '#e2e1db');
      box(lit, front + 3, 5, W, 2.3, 0.2, night ? '#ffd993' : '#8fb0c4');
      box(solid, front + 7.8 + (k % 3), 8, 2.4, 1.1, 1.8, '#9da1a5');
      if (h === 1) {
        box(solid, front + 5, 8, 4.8, 0.12, 1.4, t.c1);
        /* stanowisko dowodzenia na murku, jeśli jest na nie miejsce */
        /* przy węższym pasie między torem a aleją przysuwa się do murku, żeby daszek nie wisiał nad aleją */
        const m = Math.min(13.2, laneLat(s) - 3.6),
          w = pt(s, m),
          desk = (g, d, up, L, H, wd, c) => {
            const p = pt(s, d);
            g.box(p.x, w.y + up, p.z, L, H, wd, a, c);
          };
        if (m > P.HW[0] + 3) {
          desk(solid, m, 0, 5.4, 1.2, 1.4, '#2a2c31');
          desk(solid, m, 2.7, 6, 0.18, 2.6, t.c1);
          desk(lit, m - 0.3, 1.3, 4.2, 0.7, 0.1, '#7fb8dc');
          for (const o of [-2.6, 2.6]) {
            const c = pt(s + o, m + 0.9);
            solid.tube([c.x, w.y, c.z], [c.x, w.y + 2.7, c.z], 0.07, '#b9bcc0', 4);
          }
        }
        /* oznaczenie stanowiska: linie ustawienia auta i poprzeczka przed nosem */
        const q = (l, e) => {
          const u = lane.stalls[k] + l,
            o = (PIT.stall + e) * lane.garages,
            x = along(lane, lane.x, u) - along(lane, lane.tz, u) * o,
            z = along(lane, lane.z, u) + along(lane, lane.tx, u) * o;
          return [x, surf(x, z) + 0.09, z];
        };
        solid.quad(q(-3.2, -1.7), q(3.2, -1.7), q(3.2, -1.45), q(-3.2, -1.45), t.c1);
        solid.quad(q(-3.2, 1.45), q(3.2, 1.45), q(3.2, 1.7), q(-3.2, 1.7), t.c1);
        solid.quad(q(2.9, -1.7), q(3.2, -1.7), q(3.2, 1.7), q(2.9, 1.7), '#f4f1ea');
      }
      for (const d of [51, 68]) {
        if (!empty(s, d, 3.4, 18)) continue;
        const c = pt(s, d),
          cab = pt(s, d + 8.6);
        solid.box(c.x, c.y, c.z, 2.7, 3.9, 14, a, h === 1 ? t.c1 : t.c2, h === 1 ? t.c1 : '#e7e5df');
        solid.box(cab.x, c.y, cab.z, 2.5, 3, 2.4, a, t.c1);
      }
    }
  }
  /* mur między torem a aleją: tam, gdzie aleja jest dość daleko od jezdni */
  const wallLat = (s) => Math.min(11.6, laneLat(s) - gap),
    edge = P.HW[0] + (gap < 4.4 ? 1.2 : 1.6);
  for (let s = Math.ceil(pit.in); s < pit.out; s += 6) {
    if (Math.min(wallLat(s), wallLat(s + 6)) < edge) continue;
    /* obie ściany muru: od strony toru i od strony alei */
    if (
      [0, 2, 4, 6].some(
        (o) => nearLane(pt(s + o, wallLat(s + o))) < 2.6 || nearLane(pt(s + o, wallLat(s + o) + 0.5)) < 2.4,
      )
    )
      continue;
    const at = (q, o, h) => {
      const p = pt(q, wallLat(q) + o);
      return [p.x, p.y + h, p.z];
    };
    solid.quad(at(s, 0, -0.3), at(s + 6, 0, -0.3), at(s + 6, 0, 1.15), at(s, 0, 1.15), '#e8e6e0');
    solid.quad(at(s + 6, 0.5, -0.3), at(s, 0.5, -0.3), at(s, 0.5, 1.15), at(s + 6, 0.5, 1.15), '#e8e6e0');
    solid.quad(
      at(s, 0, 1.15),
      at(s + 6, 0, 1.15),
      at(s + 6, 0.5, 1.15),
      at(s, 0.5, 1.15),
      mod(Math.round(s / 6), 7) < 1 ? '#c5402d' : '#cfd1d2',
    );
  }
}

/* ---------- stary tor betonowy ---------- */
/* Przekrój drogi: punkty co 6 m z wysokością ziemi, pochylenie narastające od wewnętrznej i podniesienie nad jezdnią.
   Oba końce schodzą do ziemi, a każdy fragment poza samym przejazdem ma pod sobą nasyp albo ścianę, więc nic nie wisi. */
export function ovalShape(o, { near, ground, BD }) {
  const p = [];
  for (let i = 0; i < o.p.length; i += 2) p.push([o.p[i] / 10, o.p[i + 1] / 10]);
  const n = p.length,
    L = [0];
  for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  let turn = 0;
  const dir = p.map((_, i) => {
    const a = p[Math.max(0, i - 1)],
      b = p[Math.min(n - 1, i + 1)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  });
  for (let i = 1; i < n; i++) turn += dir[i - 1][0] * dir[i][1] - dir[i - 1][1] * dir[i][0];
  /* zewnętrzna strona łuku: przy skręcie w prawo leży po lewej */
  const out = turn > 0 ? -1 : 1,
    away = p.map(([x, z]) => near(x, z, 130)),
    cross = o.up ? away.reduce((best, [d], i) => (d < away[best][0] ? i : best), 0) : -1;
  const ends = (i) => smooth(4, 46, Math.min(L[i], L[n - 1] - L[i]));
  return p.map(([x, z], i) => {
    const [tx, tz] = dir[i],
      /* hill: droga wjeżdża na prawdziwy nasyp, więc dochodzi do poziomu wiaduktu tylko tyle, ile brakuje ziemi */
      lift =
        cross < 0
          ? 0
          : o.hill
            ? Math.max(0, ground(...p[cross]) + o.up - ground(x, z)) * smooth(135, 45, Math.abs(L[i] - L[cross]))
            : o.up * smooth(165, 32, Math.abs(L[i] - L[cross])),
      bank = o.h * ends(i),
      nx = -tz * out,
      nz = tx * out,
      base = cross >= 0 && lift > 0.05 && !o.hill ? lerp(ground(x, z), ground(...p[cross]), lift / o.up) : ground(x, z),
      row = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const w = (t - 0.5) * o.w,
          q = [x + nx * w, z + nz * w];
        return [q[0], base + 0.14 + lift + bank * t * t, q[1]];
      }),
      /* nad jezdnią, poboczem i bandą nie wolno postawić ściany */
      open =
        cross >= 0 &&
        lift > o.up * 0.6 &&
        row.some(([a, , b]) => {
          const [d, k] = near(a, b, 130);
          return k >= 0 && d < Math.max(BD[0][k], BD[1][k]) + 4;
        });
    return { x, z, nx, nz, row, lift, bank, open };
  });
}

export function drawOval(rows, { solid, grass, ground }) {
  /* płyty betonu różnią się wzdłuż drogi, a pasy w poprzek ledwo widać */
  const C = ['#8f8c84', '#8b8880', '#918e86', '#898780', '#8d8a82'];
  for (let i = 0; i < rows.length - 1; i++) {
    const a = rows[i],
      b = rows[i + 1],
      m = a.row.length - 1;
    for (let j = 0; j < m; j++)
      solid.quad(a.row[j], b.row[j], b.row[j + 1], a.row[j + 1], C[((i >> 1) * 2 + (j >> 2)) % 5]);
    const low = (p, h) => [p[0], ground(p[0], p[2]) - h, p[2]],
      down = (p, h) => [p[0], p[1] - h, p[2]];
    const over = a.open || b.open;
    for (const [j, s] of [
      [0, -1],
      [m, 1],
    ]) {
      const p = a.row[j],
        q = b.row[j];
      if (over) {
        /* płyta wiaduktu: boki, spód i niska balustrada */
        solid.quad(down(p, 1), down(q, 1), q, p, '#8a877f');
        solid.quad(p, q, down(q, -0.7), down(p, -0.7), '#b5b2a8');
      } else if (s > 0) {
        /* zewnętrzna ściana z betonowymi żebrami */
        const h = Math.max(p[1] - ground(p[0], p[2]), q[1] - ground(q[0], q[2]));
        if (h > 0.2) solid.quad(low(p, 1), low(q, 1), q, p, i % 2 ? '#7a776f' : '#827f77');
      } else {
        /* od środka łuku trawiasty nasyp o łagodnym spadku */
        const foot = (r, e) => {
          const h = Math.max(0.3, e[1] - ground(e[0], e[2])),
            x = e[0] - r.nx * h * 1.6,
            z = e[2] - r.nz * h * 1.6;
          return [x, ground(x, z) - 0.4, z];
        };
        grass(p, q, foot(b, q), foot(a, p));
      }
    }
    if (over) solid.quad(down(a.row[0], 1), down(a.row[m], 1), down(b.row[m], 1), down(b.row[0], 1), '#6f6d66');
    /* przyczółki wiaduktu */
    if (a.open !== b.open) {
      const e = a.open ? b : a;
      solid.quad(low(e.row[0], 1), low(e.row[m], 1), e.row[m], e.row[0], '#96938a');
    }
  }
}

/* ---------- kładki dla widzów ---------- */
export function footbridges(list, { P, solid, signs, surf }) {
  const C = '#c9cdd2';
  list.forEach(([s, reach], n) => {
    const i = P.idx(s)[0],
      l = Math.max(P.BD[0][i] + 4.5, reach),
      r = Math.max(P.BD[1][i] + 4.5, reach),
      H = 5.9,
      m = P.at(s, (r - l) / 2),
      an = Math.atan2(-m.tz, m.tx),
      y = P.at(s).y + H,
      tint = n % 2 ? '#1d3f66' : '#e5402a';
    solid.box(m.x, y, m.z, 2.6, 0.45, l + r, an, C, '#8d9095');
    for (const e of [-1.3, 1.3]) {
      const a = P.at(s + e, -l),
        b = P.at(s + e, r),
        t = [
          [a.x, y + 0.4, a.z],
          [b.x, y + 0.4, b.z],
          [b.x, y + 1.75, b.z],
          [a.x, y + 1.75, a.z],
        ],
        u = Math.max(1, Math.round((l + r) / 32)) / 2;
      signs.quad(...(e < 0 ? t : [t[1], t[0], t[3], t[2]]), '#fff', [0, 0, u, 0, u, 1, 0, 1]);
      /* od środka widać gładki tył reklamy, a nie napis w lustrze */
      const back = [P.at(s + e * 0.95, -l), P.at(s + e * 0.95, r)],
        lift = (p, h) => [p.x, y + h, p.z];
      solid.quad(lift(back[0], 0.4), lift(back[1], 0.4), lift(back[1], 1.75), lift(back[0], 1.75), '#6d7178');
    }
    for (const [side, d] of [
      [-1, l],
      [1, r],
    ]) {
      const p = P.at(s, side * (d - 0.6));
      solid.box(p.x, surf(p.x, p.z) - 0.5, p.z, 2.2, y - surf(p.x, p.z) + 0.6, 0.7, an, '#8d9095');
      /* schody wzdłuż bandy */
      for (let k = 0; k < 11; k++) {
        const q = P.at(s + 1.8 + k * 0.85, side * (d - 0.2)),
          g = surf(q.x, q.z);
        solid.box(
          q.x,
          g - 0.3,
          q.z,
          0.87,
          ((y - g) * (11 - k)) / 11 + 0.3,
          1.9,
          an,
          k % 2 ? '#a7abb0' : '#b6babf',
          tint,
        );
      }
    }
  });
}

/* ---------- zjazdy dróg pod tor ---------- */
export const DIP = 4.6;
export function underpass(list, { solid, dark, ground }) {
  for (const [x, z, kx, kz, w, len] of list) {
    const h = w / 2,
      at = (a, b, y) => [x + kx * a - kz * b, y, z + kz * a + kx * b],
      top = (a, b) => {
        const p = at(a, b, 0);
        return ground(p[0], p[2]);
      },
      road = (a) => top(a, 0) - DIP * (1 - smooth(0, len, a) * 0.5 - (0.5 * a) / len),
      n = 10;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * len,
        b = ((k + 1) / n) * len;
      solid.quad(at(a, -h, road(a)), at(b, -h, road(b)), at(b, h, road(b)), at(a, h, road(a)), '#5f6166');
      for (const e of [-h, h]) {
        solid.quad(
          at(a, e, road(a) - 0.2),
          at(b, e, road(b) - 0.2),
          at(b, e, top(b, e) + 0.5),
          at(a, e, top(a, e) + 0.5),
          '#aaa79e',
        );
        const o = e + Math.sign(e) * 0.4;
        solid.quad(
          at(a, e, top(a, e) + 0.5),
          at(b, e, top(b, e) + 0.5),
          at(b, o, top(b, e) + 0.5),
          at(a, o, top(a, e) + 0.5),
          '#c9c6bc',
        );
        solid.quad(
          at(a, o, top(a, e) - 0.6),
          at(b, o, top(b, e) - 0.6),
          at(b, o, top(b, e) + 0.5),
          at(a, o, top(a, e) + 0.5),
          '#b5b2a8',
        );
      }
    }
    const y0 = road(0),
      y1 = y0 + 3.7,
      y2 = top(0, 0) + 0.9;
    dark.quad(at(0.05, -h, y0), at(0.05, h, y0), at(0.05, h, y1), at(0.05, -h, y1), '#08090a');
    solid.quad(at(0, -h - 0.4, y1), at(0, h + 0.4, y1), at(0, h + 0.4, y2), at(0, -h - 0.4, y2), '#b5b2a8');
    solid.quad(at(0, -h - 0.4, y2), at(0, h + 0.4, y2), at(-0.5, h + 0.4, y2), at(-0.5, -h - 0.4, y2), '#c9c6bc');
    solid.quad(at(-0.5, -h - 0.4, y1), at(-0.5, h + 0.4, y1), at(-0.5, h + 0.4, y2), at(-0.5, -h - 0.4, y2), '#aaa79e');
  }
}
