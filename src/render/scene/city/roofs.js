/* Dachy przy torze: murek na brzegu płaskiego dachu, dachówka na małych domach, wentylacja i nadbudówki na większych.
   Wszystko trafia do tej samej bryły co budynki, więc nie przybywa wywołań rysowania. */
import * as T from 'three';
import { lerp, rng } from './core.js';

/** Wysokość murka (m). */
export const RIM = 0.85;
const TILES = ['#a8593c', '#b56a48', '#9a5038', '#b87a55'].map((c) => new T.Color(c));
const UNITS = ['#b9bcbd', '#8f9496', '#d0cdc4', '#77706a'].map((c) => new T.Color(c));

export const area = (r) => {
  let s = 0;
  for (let k = 0; k < r.length; k++) {
    const a = r[k],
      b = r[(k + 1) % r.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
};

/* płaski wielokąt; kind: rodzaj dachu dla shadera, uv: miejsce na połaci w metrach */
function face(n, corners, up, tone, kind, uv) {
  const v = n.p.length / 3;
  corners.forEach((c, i) => {
    n.p.push(...c);
    n.n.push(...up);
    n.c.push(tone.r, tone.g, tone.b);
    n.r.push(...(uv ? uv[i] : [0, 0]), 0, 0);
    n.q.push(0, 0, kind, 0);
  });
  for (let i = 2; i < corners.length; i++) n.i.push(v, v + i, v + i - 1);
}

/** Czy to mały dom o wypukłym obrysie, który może mieć spadzisty dach. */
export function hipped(ring, h, seed) {
  if (ring.length > 6 || h > 26 || h < 4 || (seed * 7.7) % 1 > 0.62) return false;
  const A = area(ring);
  if (A > 520 || A < 30) return false;
  return ring.every((a, k) => {
    const b = ring[(k + 1) % ring.length],
      c = ring[(k + 2) % ring.length];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= 0;
  });
}

export function hipRoof(n, ring, top, seed) {
  const m = ring.length,
    cx = ring.reduce((a, q) => a + q[0], 0) / m,
    cz = ring.reduce((a, q) => a + q[1], 0) / m,
    rise = Math.min(4.2, Math.sqrt(area(ring)) * 0.2),
    tone = TILES[((seed * 31) | 0) % TILES.length],
    /* okap wystaje pół metra za ścianę */
    eave = ([x, z]) => {
      const l = Math.hypot(x - cx, z - cz) || 1;
      return [x + ((x - cx) / l) * 0.5, top - 0.1, z + ((z - cz) / l) * 0.5];
    };
  ring.forEach((q, k) => {
    const a = eave(q),
      b = eave(ring[(k + 1) % m]),
      L = Math.hypot(b[0] - a[0], b[2] - a[2]),
      nx = (b[2] - a[2]) / L,
      nz = -(b[0] - a[0]) / L,
      reach = Math.max(0.5, (a[0] - cx) * nx + (a[2] - cz) * nz),
      l = Math.hypot(reach, rise),
      along = ((cx - a[0]) * (b[0] - a[0]) + (cz - a[2]) * (b[2] - a[2])) / L;
    face(n, [a, b, [cx, top + rise, cz]], [(nx * rise) / l, reach / l, (nz * rise) / l], tone, 1, [
      [0, 0],
      [L, 0],
      [along, l],
    ]);
  });
}

/**
 * Dach o zmierzonej kalenicy: wysokość spada równo po obu jej stronach, więc pasuje do każdego obrysu, także z oficyną.
 * ridge: punkt na kalenicy (x, z), jej kierunek (x, z) i spadek w metrach na metr. Zwraca obrys ścian z wysokością
 * każdego rogu i rysowanie połaci.
 */
export function ridgeRoof(ring, top, ground, [x0, z0, dx, dz, slope]) {
  const off = ([x, z]) => (x - x0) * -dz + (z - z0) * dx,
    // nawet przy błędnym pomiarze ściana ma co najmniej dwa metry
    y = (d) => Math.max(ground + 2, top - Math.abs(d) * slope),
    walls = [];
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length],
      [da, db] = [off(a), off(b)],
      put = (x, z, d) => walls.push(Object.assign([x, z], { y: y(d), d }));
    put(...a, da);
    if (da * db < 0 && Math.abs(da) > 0.05 && Math.abs(db) > 0.05) {
      const t = da / (da - db);
      put(lerp(a[0], b[0], t), lerp(a[1], b[1], t), 0);
    }
  });
  const slopes = (n, tone) => {
    for (const side of [-1, 1]) {
      const half = walls.filter((q) => q.d * side > -0.06);
      if (half.length < 3) continue;
      const l = Math.hypot(1, slope),
        up = [(-dz * side * slope) / l, 1 / l, (dx * side * slope) / l],
        v = n.p.length / 3;
      for (const q of half) {
        n.p.push(q[0], q.y + 0.04, q[1]);
        n.n.push(...up);
        n.c.push(tone.r, tone.g, tone.b);
        n.r.push((q[0] - x0) * dx + (q[1] - z0) * dz, Math.abs(q.d) * l, 0, 0);
        n.q.push(0, 0, 1, 0);
      }
      const flat = half.map((q) => new T.Vector2(q[0], q[1]));
      for (const t of T.ShapeUtils.triangulateShape(flat, [])) n.i.push(v + t[0], v + t[2], v + t[1]);
    }
  };
  return { walls, slopes };
}

/**
 * Dach z listy połaci (x, z, wysokość nad ziemią w decymetrach: pierwszy róg, potem przyrosty). Ściany stoją pod każdą
 * krawędzią, która nie łączy dwóch połaci. Kolejne kawałki jednej prostej ściany mają wspólną długość, żeby okna
 * rozłożyły się na całej. Zwraca ściany [a, b, miejsce na ścianie, jej długość, najniższy okap] i rysowanie połaci.
 */
export function measuredRoof(planes, ground) {
  const faces = planes.map((r) => {
    const out = [];
    let [x, z, y] = [0, 0, 0];
    for (let i = 0; i < r.length; i += 3) {
      x += r[i];
      z += r[i + 1];
      y += r[i + 2];
      out.push(Object.assign([x / 10, z / 10], { y: ground + y / 10 }));
    }
    return area(out) < 0 ? out.reverse() : out;
  });
  const edges = faces.flatMap((f, k) => f.map((a, i) => ({ k, a, b: f[(i + 1) % f.length] }))),
    same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.35 && Math.abs(p.y - q.y) < 0.5,
    open = edges.filter((e) => !edges.some((o) => o.k !== e.k && same(o.a, e.b) && same(o.b, e.a))),
    long = ({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]),
    joins = (e, o) => {
      const [l, m] = [long(e), long(o)];
      if (Math.hypot(e.b[0] - o.a[0], e.b[1] - o.a[1]) > 0.3 || l < 0.05 || m < 0.05) return false;
      const dot = (e.b[0] - e.a[0]) * (o.b[0] - o.a[0]) + (e.b[1] - e.a[1]) * (o.b[1] - o.a[1]);
      return dot > 0.99 * l * m;
    },
    left = new Set(open.filter((e) => long(e) > 0.05)),
    walls = [];
  for (const e of left) {
    const chain = [e];
    left.delete(e);
    for (let o; (o = [...left].find((q) => joins(chain.at(-1), q))); chain.push(o)) left.delete(o);
    for (let o; (o = [...left].find((q) => joins(q, chain[0]))); chain.unshift(o)) left.delete(o);
    const L = chain.reduce((s, q) => s + long(q), 0),
      eave = Math.min(...chain.flatMap((q) => [q.a.y, q.b.y]));
    let u = 0;
    for (const q of chain) {
      walls.push([q.a, q.b, u, L, eave]);
      u += long(q);
    }
  }
  const slopes = (n, tone, h, seed) => {
    for (const f of faces) {
      let [nx, ny, nz] = [0, 0, 0];
      f.forEach((a, i) => {
        const b = f[(i + 1) % f.length];
        nx += (a.y - b.y) * (a[1] + b[1]);
        ny += (a[1] - b[1]) * (a[0] + b[0]);
        nz += (a[0] - b[0]) * (a.y + b.y);
      });
      const l = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1) || 1;
      [nx, ny, nz] = [nx / l, ny / l, nz / l];
      const flat = ny > 0.985,
        /* wzdłuż okapu i w dół połaci: tak leżą rzędy dachówek */
        g = Math.hypot(nx, nz) || 1,
        [ex, ez] = [-nz / g, nx / g],
        high = Math.max(...f.map((q) => q.y)),
        v = n.p.length / 3;
      for (const q of f) {
        n.p.push(q[0], q.y, q[1]);
        n.n.push(nx, ny, nz);
        n.c.push(tone.r, tone.g, tone.b);
        if (flat) n.r.push(0, h, h, seed);
        else n.r.push(q[0] * ex + q[1] * ez, (high - q.y) / Math.max(g, 0.1), 0, 0);
        n.q.push(0, 0, flat ? 0 : 1, 0);
      }
      const tri = T.ShapeUtils.triangulateShape(
        f.map((q) => new T.Vector2(q[0], q[1])),
        [],
      );
      for (const t of tri) n.i.push(v + t[0], v + t[2], v + t[1]);
    }
  };
  return { walls, slopes };
}

function box(n, x, y, z, w, tall, d, a, tone) {
  const c = Math.cos(a),
    s = Math.sin(a),
    base = [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([e, f]) => [x + e * c + f * s, z - e * s + f * c]);
  base.forEach((p, k) => {
    const r = base[(k + 1) % 4],
      L = Math.hypot(r[0] - p[0], r[1] - p[1]);
    const wall = [
      [p[0], y, p[1]],
      [r[0], y, r[1]],
      [r[0], y + tall, r[1]],
      [p[0], y + tall, p[1]],
    ];
    face(n, wall, [(r[1] - p[1]) / L, 0, -(r[0] - p[0]) / L], tone, 2);
  });
  const lid = base.map(([e, f]) => [e, y + tall, f]);
  face(n, lid, [0, 1, 0], tone, 2);
}

const within = (ring, x, z) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  }
  return odd;
};

/** Wierzch murka i urządzenia na płaskim dachu. */
export function flatRoof(n, ring, top, seed, wall) {
  const r = rng((seed * 1e6) | 0),
    edge = wall.clone().lerp(UNITS[2], 0.5),
    y = top + RIM;
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length],
      L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 0.3) return;
    const nx = ((b[1] - a[1]) / L) * 0.4,
      nz = (-(b[0] - a[0]) / L) * 0.4;
    const strip = [
      [a[0], y, a[1]],
      [b[0], y, b[1]],
      [b[0] - nx, y, b[1] - nz],
      [a[0] - nx, y, a[1] - nz],
    ];
    face(n, strip, [0, 1, 0], edge, 2);
  });
  const A = area(ring);
  if (A < 90) return;
  const xs = ring.map((q) => q[0]),
    zs = ring.map((q) => q[1]),
    [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)],
    turn = Math.atan2(-(ring[1][1] - ring[0][1]), ring[1][0] - ring[0][0]);
  let left = Math.min(9, 1 + ((A / 130) | 0));
  for (let tries = 0; left > 0 && tries < 60; tries++) {
    const [x, z] = [lerp(x0, x1, r()), lerp(z0, z1, r())],
      big = left === 1,
      [w, d] = big ? [1.9, 1.5] : [0.5 + r() * 0.9, 0.4 + r() * 0.6],
      room = w + 1;
    if (![-room, room].every((e) => [-room, room].every((g) => within(ring, x + e, z + g)))) continue;
    box(n, x, top, z, w, big ? 2.5 : 0.6 + r() * 0.8, d, turn, UNITS[(r() * UNITS.length) | 0]);
    left--;
  }
}
