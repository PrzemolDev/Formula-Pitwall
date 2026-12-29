// @ts-nocheck
/**
 * Narzędzia do budowania siatek i tekstur.
 *
 * Kod przeniesiony z zaakceptowanego prototypu wizualnego (etap 0) z drobnymi zmianami. To wyłącznie
 * dekoracja: nie wpływa na wynik wyścigu. Typy nie są tu sprawdzane, reszta gry używa tego modułu
 * przez otypowane funkcje z pliku view.ts.
 */
import * as T from 'three';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mod = (a, n) => ((a % n) + n) % n;
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* bezszwowa tekstura szumu: R drobny, G średni, B duży */
function noiseTexture(size = 256) {
  const r = rng(7),
    data = new Uint8Array(size * size * 4);
  const layer = (cells) => {
    const g = new Float32Array(cells * cells).map(() => r());
    return (x, y) => {
      const fx = (x / size) * cells,
        fy = (y / size) * cells,
        ix = Math.floor(fx),
        iy = Math.floor(fy);
      const u = smooth(0, 1, fx - ix),
        v = smooth(0, 1, fy - iy),
        at = (a, b) => g[(b % cells) * cells + (a % cells)];
      return lerp(lerp(at(ix, iy), at(ix + 1, iy), u), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u), v);
    };
  };
  const L = [128, 64, 32, 16, 8, 4].map(layer);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4,
        v = L.map((f) => f(x, y));
      data[i] = 255 * (r() * 0.45 + v[0] * 0.35 + v[1] * 0.2);
      data[i + 1] = 255 * (v[1] * 0.2 + v[2] * 0.35 + v[3] * 0.45);
      data[i + 2] = 255 * (v[2] * 0.12 + v[3] * 0.28 + v[4] * 0.6);
      data[i + 3] = 255;
    }
  const t = new T.DataTexture(data, size, size);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
function canvasTex(w, h, draw, opt = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = opt.linear ? T.NoColorSpace : T.SRGBColorSpace;
  if (opt.repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/* zbieracz geometrii z kolorami wierzchołków */
class Geo {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = [];
    this.i = [];
  }
  col(c) {
    return c.isColor ? c : new T.Color(c);
  }
  quad(a, b, c, d, color, uv = null) {
    const k = this.p.length / 3,
      e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]],
      l = Math.hypot(...n) || 1;
    const co = this.col(color);
    uv = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    [a, b, c, d].forEach((q, j) => {
      this.p.push(...q);
      this.n.push(n[0] / l, n[1] / l, n[2] / l);
      this.c.push(co.r, co.g, co.b);
      this.u.push(uv[j * 2], uv[j * 2 + 1]);
    });
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  /* pudełko: środek podstawy, obrót wokół osi Y (kąt), rozmiary: długość, wysokość, szerokość */
  box(x, y, z, L, H, W, ang, color, top = color) {
    const c = Math.cos(ang),
      s = Math.sin(ang),
      P = (a, h, b) => [x + a * c + b * s, y + h, z - a * s + b * c],
      l = L / 2,
      w = W / 2;
    const A = P(-l, 0, -w),
      B = P(l, 0, -w),
      C = P(l, 0, w),
      D = P(-l, 0, w),
      E = P(-l, H, -w),
      F = P(l, H, -w),
      G = P(l, H, w),
      I = P(-l, H, w);
    this.quad(I, G, F, E, top || color);
    this.quad(D, C, G, I, color);
    this.quad(B, A, E, F, color);
    this.quad(C, B, F, G, color);
    this.quad(A, D, I, E, color);
  }
  tube(a, b, r, color, seg = 6, r2 = r) {
    const A = new T.Vector3(...a),
      B = new T.Vector3(...b),
      d = B.clone().sub(A).normalize(),
      u = Math.abs(d.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
    const e = u.clone().cross(d).normalize(),
      f = d.clone().cross(e),
      k = this.p.length / 3,
      co = this.col(color);
    for (let i = 0; i <= seg; i++) {
      const g = (i / seg) * 6.28318,
        n = e.clone().multiplyScalar(Math.cos(g)).addScaledVector(f, Math.sin(g));
      [
        [A, r],
        [B, r2],
      ].forEach(([q, rr]) => {
        this.p.push(q.x + n.x * rr, q.y + n.y * rr, q.z + n.z * rr);
        this.n.push(n.x, n.y, n.z);
        this.c.push(co.r, co.g, co.b);
        this.u.push(0, 0);
      });
    }
    for (let i = 0; i < seg; i++) {
      const q = k + i * 2;
      this.i.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }
  add(geo, color, m) {
    /* dołącza gotową geometrię three */
    const g = geo.index ? geo : geo,
      k = this.p.length / 3,
      P = g.attributes.position,
      N = g.attributes.normal,
      C = g.attributes.color,
      U = g.attributes.uv,
      co = color != null ? this.col(color) : null;
    const v = new T.Vector3(),
      nm = m ? new T.Matrix3().getNormalMatrix(m) : null;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      if (m) v.applyMatrix4(m);
      this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i);
      if (nm) v.applyMatrix3(nm).normalize();
      this.n.push(v.x, v.y, v.z);
      if (co) this.c.push(co.r, co.g, co.b);
      else if (C) this.c.push(C.getX(i), C.getY(i), C.getZ(i));
      else this.c.push(1, 1, 1);
      this.u.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(k + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.i.push(k + i);
  }
  /* siatka z tablicy przekrojów (gładkie normalne) */
  loft(rings, color, closeRing = true) {
    const k = this.p.length / 3,
      m = rings[0].length,
      co = this.col(color),
      g = new T.BufferGeometry(),
      pos = [],
      idx = [];
    rings.forEach((r) => r.forEach((q) => pos.push(...q)));
    for (let a = 0; a < rings.length - 1; a++)
      for (let b = 0; b < (closeRing ? m : m - 1); b++) {
        const q = a * m + b,
          w = a * m + ((b + 1) % m);
        idx.push(q, w, q + m, w, w + m, q + m);
      }
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const N = g.attributes.normal;
    for (let i = 0; i < N.count; i++) {
      this.p.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      this.n.push(N.getX(i), N.getY(i), N.getZ(i));
      this.c.push(co.r, co.g, co.b);
      this.u.push(0, 0);
    }
    idx.forEach((i) => this.i.push(k + i));
  }
  build() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}
export { clamp, lerp, smooth, mod, rng, noiseTexture, canvasTex, Geo };
