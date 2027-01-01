/**
 * Zwykłe ulice miasta obok toru z generatora: asfalt z chodnikami, linie i strzałki, przejścia, latarnie, przystanki,
 * światła, płoty, tory kolejowe i zaparkowane auta.
 * Dane liczy generator/rdzen/ulice.ts. Tylko obraz: nic stąd nie wpływa na wyścig.
 */
import * as THREE from 'three';
import type { BuildTools } from './build.ts';
import { ROUNDABOUT, type SurfaceKind } from './ground.ts';
import type { TrackPack } from './pack.ts';
import { area, bounds, common, Cover, gridded, inRing, triangles, type Shape2, type V2 } from './surfaces.ts';

type P3 = readonly [number, number, number];
const ASPHALT = ['#77777a', '#737377', '#737377', '#858584'];
const PAINT = '#e4e2da';
/** Białe elementy auta przyjmują lakier z tej listy. */
const CARS = [
  '#e8eaec',
  '#c3c7cb',
  '#8b9096',
  '#565b61',
  '#22252a',
  '#17181b',
  '#8e2a2c',
  '#27457a',
  '#40576a',
  '#cfc8b8',
];

type Shape = InstanceType<BuildTools['Geo']>;
const tri = (to: Shape, a: P3, b: P3, c: P3, color: string): void => to.quad(a, b, c, c, color);

const GRASS = new Set([0, 1, 6]);
/** Barwa chodnika według zmierzonej nawierzchni: asfalt, jasny asfalt, bruk, czerwona kostka. */
const PAVED: Readonly<Record<number, string>> = { 2: '#9b9a98', 3: '#a5a39e', 4: '#aaa69c', 5: '#a9877b' };
const KERB = '#c3c0b8';
/** Chodnik jest wyżej niż jezdnia o tyle metrów. */
const STEP = 0.09;

export function streets(c: BuildTools, pack: TrackPack, surface: SurfaceKind): void {
  const {
    jezdnie,
    przejscia,
    auta,
    latarnie,
    miejsca,
    rzeczy,
    linie,
    strzalki,
    tory,
    tramwaje = [],
  } = pack.swiat.ulice;
  const { wezly, narozniki, ronda } = pack.swiat.ulice;
  const ground = new c.Geo();
  const paint = new c.Geo();
  // dalej od toru teren ma rzadszą siatkę, więc ulica leży na nim z większym zapasem
  const y = (x: number, z: number): number => c.surf(x, z) + (c.near(x, z, 70, true)[1] < 0 ? 0.22 : 0.05);
  const at = (x: number, z: number, up: number): P3 => [x, y(x, z) + up, z];
  const fan = (to: Shape, r: Shape2, up: number, color: string): void => {
    for (let i = 1; i + 1 < r.length; i += 2) {
      const [p, q, s, t] = [r[0]!, r[i]!, r[i + 1]!, r[i + 2] ?? r[i + 1]!];
      to.quad(at(p[0], p[1], up), at(q[0], q[1], up), at(s[0], s[1], up), at(t[0], t[1], up), color);
    }
  };

  const points = (line: readonly number[]): Array<[number, number]> => {
    const p: Array<[number, number]> = [];
    let [x, z] = [0, 0];
    for (let i = 0; i < line.length; i += 2) {
      x += line[i]!;
      z += line[i + 1]!;
      p.push([x / 10, z / 10]);
    }
    return p;
  };
  const along = (p: ReadonlyArray<V2>, closed = false): V2[] =>
    p.map((_, i) => {
      const n = p.length;
      const [a, b] = closed
        ? [p[(i + n - 1) % n]!, p[(i + 1) % n]!]
        : [p[Math.max(0, i - 1)]!, p[Math.min(n - 1, i + 1)]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    });

  // kolejność ważności: jezdnia toru i aleja, rondo, potem ulice od największych
  const cover = new Cover();
  const { P, lane } = c;
  const side = (i: number, w: number): V2 => [P.X[i]! - P.TZ[i]! * w, P.Z[i]! + P.TX[i]! * w];
  for (let i = 0; i < P.N; i++) {
    const k = (i + 1) % P.N;
    if (P.deck[i] || P.deck[k]) continue;
    const [l, r] = [P.BD[0], P.BD[1]].map((b) => [b[i]! + 0.25, b[k]! + 0.25] as const) as [V2, V2];
    cover.add([side(i, -l[0]), side(i, r[0]), side(k, r[1]), side(k, -l[1])], 0);
  }
  if (lane)
    for (let u = 0; u + 2 < lane.n; u += 2) {
      const e = (i: number, w: number): V2 => [lane.x[i]! - lane.tz[i]! * w, lane.z[i]! + lane.tx[i]! * w];
      const w = c.laneW + 0.5;
      cover.add([e(u, -w), e(u, w), e(u + 2, w), e(u + 2, -w)], 0);
    }
  const rounds = ronda.map((r) => ({
    ...{ edge: points(r.jezdnia), island: points(r.wyspa) },
    ...{ ring: r.pierscien && ([r.pierscien[0], points(r.pierscien[1])] as const) },
    inside: r.wnetrze.map(([k, l]) => [k, points(l)] as const),
    splits: r.wysepki.map(([k, l]) => [k, points(l)] as const),
    lines: r.linie.map(([k, l]) => [k, points(l)] as const),
  }));
  for (const r of rounds)
    for (const t of triangles(r.edge)) {
      for (const q of cover.cut(t, 1).flatMap((e) => gridded(e, 3))) fan(ground, q, 0.02, ASPHALT[1]!);
    }
  for (const r of rounds) for (const t of triangles(r.edge)) cover.add(t, 1);

  const streets = [...jezdnie]
    .map(([dm, kind, line, look]) => {
      const p = points(line);
      return { half: dm / 20, kind, p, dir: along(p), look };
    })
    .sort((a, b) => (a.kind === 3 ? 1 : 0) - (b.kind === 3 ? 1 : 0) || b.half - a.half);
  type Street = (typeof streets)[number];
  const q2 = (o: Street, i: number, w: number): V2 => [o.p[i]![0] - o.dir[i]![1] * w, o.p[i]![1] + o.dir[i]![0] * w];
  const strip = (o: Street, i: number, a: number, b: number): Shape2 => [
    q2(o, i, a),
    q2(o, i, b),
    q2(o, i + 1, b),
    q2(o, i + 1, a),
  ];
  streets.forEach((o, k) => {
    for (let i = 0; i + 1 < o.p.length; i++) cover.add(strip(o, i, -o.half, o.half), k + 2);
  });
  const corners = narozniki.map(points);
  corners.forEach((r, k) => {
    for (let i = 1; i + 1 < r.length; i++) cover.add([r[0]!, r[i]!, r[i + 1]!], streets.length + 2 + k);
  });
  // na skrzyżowaniach nie ma linii między pasami
  const plain = new Cover();
  for (let i = 0; i < wezly.length; i += 3) {
    const [x, z, r] = [wezly[i]! / 10, wezly[i + 1]! / 10, wezly[i + 2]! / 10];
    plain.add(
      Array.from({ length: 10 }, (_, k) => [x + r * Math.cos(k * 0.6283), z + r * Math.sin(k * 0.6283)] as const),
      0,
    );
  }

  /** Krawężnik i chodnik po jednej stronie krawędzi AB jezdni; n pokazuje stronę chodnika. */
  const pavement = (a: V2, b: V2, na: V2, nb: V2, wide: number): void => {
    const off = (p: V2, n: V2, w: number): V2 => [p[0] + n[0] * w, p[1] + n[1] * w];
    const mid = off([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], na, wide / 2);
    const seen = [
      mid,
      off(a, na, wide * 0.3),
      off(b, nb, wide * 0.3),
      off(a, na, wide * 0.8),
      off(b, nb, wide * 0.8),
    ].map((p) => surface(...p));
    const green = seen.filter((v) => v !== null && GRASS.has(v)).length > 2;
    for (const r of cover.cut([a, b, off(b, nb, 0.16), off(a, na, 0.16)])) {
      fan(ground, r, STEP, KERB);
      // pionowe ścianki krawężnika
      for (let i = 0; i < r.length; i++) {
        const [p, q] = [r[i]!, r[(i + 1) % r.length]!];
        ground.quad(at(p[0], p[1], -0.1), at(q[0], q[1], -0.1), at(q[0], q[1], STEP), at(p[0], p[1], STEP), '#aeaba3');
      }
    }
    if (green) return;
    const kinds = seen.filter((v): v is number => v !== null && !GRASS.has(v)).sort((u, v) => u - v);
    const color = PAVED[kinds[kinds.length >> 1] ?? 4]!;
    for (const r of cover.cut([off(a, na, 0.16), off(b, nb, 0.16), off(b, nb, wide), off(a, na, wide)]))
      fan(ground, r, STEP, color);
  };

  streets.forEach((o, k) => {
    const { half, kind, p, dir, look } = o;
    const [ahead, back, bikes, setts] = look;
    for (let i = 0; i + 1 < p.length; i++) {
      for (const r of cover.cut(strip(o, i, -half, half), k + 2))
        fan(ground, r, 0.02, setts ? (i % 2 ? '#a39c90' : '#9d968a') : ASPHALT[kind]!);
      if (kind !== 3)
        for (const e of [-1, 1]) {
          const n = (j: number): V2 => [-dir[j]![1] * e, dir[j]![0] * e];
          pavement(q2(o, i, half * e), q2(o, i + 1, half * e), n(i), n(i + 1), 2.3);
        }
      const draw = (to: Shape, a: number, b: number, up: number, color: string): void => {
        for (const r of cover.cut(strip(o, i, a, b), k + 2).flatMap((e) => plain.cut(e))) fan(to, r, up, color);
      };
      // czerwone pasy dla rowerów przy krawężniku, oddzielone białą linią
      const [left, right] = [bikes & 1 ? 1.5 : 0, bikes & 2 ? 1.5 : 0];
      if (left) draw(ground, -half, -half + 1.4, 0.026, '#9a5a50');
      if (right) draw(ground, half - 1.4, half, 0.026, '#9a5a50');
      if (left) draw(paint, -half + 1.4, -half + 1.52, 0.035, PAINT);
      if (right) draw(paint, half - 1.52, half - 1.4, 0.035, PAINT);
      if (kind === 0 || kind === 3 || setts) continue;
      // między pasami linia przerywana: 5 m kreski, 5 m przerwy; między kierunkami przy trzech i więcej pasach podwójna ciągła
      const lanes = ahead + back;
      const wide = (half * 2 - left - right) / lanes;
      for (let j = 1; j < lanes; j++) {
        const v = -half + left + j * wide;
        if (j === back && lanes > 2) {
          draw(paint, v - 0.18, v - 0.06, 0.035, PAINT);
          draw(paint, v + 0.06, v + 0.18, 0.035, PAINT);
        } else if (i % 4 < 2) draw(paint, v - 0.07, v + 0.07, 0.035, PAINT);
      }
    }
  });
  corners.forEach((r, k) => {
    for (let i = 1; i + 1 < r.length; i++) {
      for (const e of cover.cut([r[0]!, r[i]!, r[i + 1]!], streets.length + 2 + k)) fan(ground, e, 0.02, ASPHALT[1]!);
      // łuk krawężnika: chodnik leży po stronie przeciwnej do rogu
      const [a, b] = [r[i]!, r[i + 1]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let n: V2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      if ((a[0] - r[0]![0]) * n[0] + (a[1] - r[0]![1]) * n[1] < 0) n = [-n[0], -n[1]];
      pavement(a, b, n, n, 2.1);
    }
  });
  for (const r of rounds) roundabout(r);

  function roundabout(r: (typeof rounds)[number]): void {
    const out = area(r.edge) > 0 ? 1 : -1;
    const ends = (l: ReadonlyArray<V2>, n: number): V2 => {
      const d = along(l, true)[n]!;
      return [d[1] * out, -d[0] * out];
    };
    r.edge.forEach((a, i) => {
      const k = (i + 1) % r.edge.length;
      const b = r.edge[k]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const parts = Math.max(1, Math.round(l / 4));
      const [na, nb] = [ends(r.edge, i), ends(r.edge, k)];
      const mix = (u: V2, v: V2, t: number): V2 => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
      for (let j = 0; j < parts; j++) {
        const [s, t] = [j / parts, (j + 1) / parts];
        pavement(mix(a, b, s), mix(a, b, t), mix(na, nb, s), mix(na, nb, t), 2.3);
      }
    });
    /** Płyta ponad jezdnią z krawężnikiem dookoła, bez miejsc zajętych przez tor. */
    const slab = (ring: readonly V2[], color: string, up: number, rim: boolean, above: Cover | null): void => {
      for (const t of triangles(ring).flatMap((e) => gridded(e, 3)))
        for (const e of cover.cut(t, 1)) for (const q of above ? above.cut(e) : [e]) fan(ground, q, up, color);
      if (!rim) return;
      const sign = area(ring) > 0 ? 1 : -1;
      const d = along(ring, true);
      const inner = ring.map((p, i): V2 => [p[0] - d[i]![1] * sign * 0.22, p[1] + d[i]![0] * sign * 0.22]);
      ring.forEach((a, i) => {
        const k = (i + 1) % ring.length;
        for (const e of cover.cut([a, ring[k]!, inner[k]!, inner[i]!], 1)) {
          fan(ground, e, up + 0.02, KERB);
          for (let j = 0; j < e.length; j++) {
            const [p, q] = [e[j]!, e[(j + 1) % e.length]!];
            ground.quad(
              at(p[0], p[1], 0),
              at(q[0], q[1], 0),
              at(q[0], q[1], up + 0.02),
              at(p[0], p[1], up + 0.02),
              KERB,
            );
          }
        }
      });
    };
    const covering = (rings: ReadonlyArray<readonly V2[]>): Cover => {
      const o = new Cover();
      for (const q of rings) for (const t of triangles(q)) o.add(t, 0);
      return o;
    };
    if (r.ring) slab(r.ring[1], ROUNDABOUT[r.ring[0]] ?? '#a8a49b', 0.06, true, covering([r.island]));
    slab(r.island, ROUNDABOUT['trawa']!, 0.16, true, covering(r.inside.map(([, l]) => l)));
    r.inside.forEach(([kind, l], i) => {
      slab(l, ROUNDABOUT[kind]!, 0.16, false, covering(r.inside.slice(i + 1).map(([, q]) => q)));
      plants(kind, l, covering(r.inside.slice(i + 1).map(([, q]) => q)));
    });
    for (const [kind, l] of r.splits) {
      if (kind !== 'linie') slab(l, ROUNDABOUT[kind]!, 0.13, true, null);
      else hatch(l);
    }
    const centre: V2 = [
      r.island.reduce((s, p) => s + p[0], 0) / r.island.length,
      r.island.reduce((s, p) => s + p[1], 0) / r.island.length,
    ];
    for (const [kind, l] of r.lines) marking(kind, l, centre);
  }
  function white(shape: Shape2): void {
    for (const e of cover.cut(shape, 1)) fan(paint, e, 0.035, PAINT);
  }
  /** Pole wyłączone z ruchu: obwódka i ukośne pasy. */
  function hatch(l: readonly V2[]): void {
    const [x0, x1, z0, z1] = bounds(l);
    const t = triangles(l);
    for (let v = x0 + z0; v < x1 + z1; v += 1.25) {
      const band: Shape2 = [
        [v - z0, z0],
        [v + 0.6 - z0, z0],
        [v + 0.6 - z1, z1],
        [v - z1, z1],
      ];
      for (const e of t) {
        const q = common(e, band);
        if (q) white(q);
      }
    }
    l.forEach((a, i) => line(a, l[(i + 1) % l.length]!, 0.14));
  }
  function line(a: V2, b: V2, wide: number): void {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, nz] = [(-(b[1] - a[1]) / d) * (wide / 2), ((b[0] - a[0]) / d) * (wide / 2)];
    white([
      [a[0] - nx, a[1] - nz],
      [a[0] + nx, a[1] + nz],
      [b[0] + nx, b[1] + nz],
      [b[0] - nx, b[1] - nz],
    ]);
  }
  function marking(kind: string, l: readonly V2[], centre: V2): void {
    let left = 0;
    for (let i = 0; i + 1 < l.length; i++) {
      const [a, b] = [l[i]!, l[i + 1]!];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [ux, uz] = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
      const p = (u: number, v: number): V2 => [a[0] + ux * u + uz * v, a[1] + uz * u - ux * v];
      if (kind === 'ciagla') {
        line(a, b, 0.14);
        continue;
      }
      const every = kind === 'ustap' ? 0.78 : 2;
      // ostrza trójkątów celują w auto, które ma ustąpić, czyli na zewnątrz ronda
      const [o1, o2] = [p(d / 2, 1), p(d / 2, -1)];
      const far = (q: V2): number => Math.hypot(q[0] - centre[0], q[1] - centre[1]);
      const e = far(o1) > far(o2) ? 1 : -1;
      let u = left;
      for (; u + every * 0.7 < d; u += every)
        if (kind === 'ustap') white([p(u, 0), p(u + 0.52, 0), p(u + 0.26, 0.72 * e)]);
        else line(p(u, 0), p(u + 1, 0), 0.24);
      left = Math.max(0, u - d);
    }
  }
  function plants(kind: string, l: readonly V2[], above: Cover): void {
    const step =
      kind === 'krzewy'
        ? 0.9
        : kind === 'zwirKepy'
          ? 1.15
          : kind === 'kwiaty'
            ? 0.5
            : kind === 'zywoplot'
              ? 0.45
              : kind === 'zarosla'
                ? 2.1
                : 0;
    if (!step) return;
    const [x0, x1, z0, z1] = bounds(l);
    let n = 0;
    for (let x = x0; x < x1; x += step)
      for (let z = z0; z < z1; z += step) {
        n = (n * 16807 + 7919) % 2147483647;
        const [j, k] = [(n % 1000) / 1000, ((n >> 10) % 1000) / 1000];
        const p: V2 = [x + (j - 0.5) * step * 0.6, z + (k - 0.5) * step * 0.6];
        if (!inRing(p, l) || above.has(p) || cover.cut(square(p, 0.4), 1).length !== 1) continue;
        const [r, h, tones] =
          kind === 'zarosla'
            ? [1.2, 0.9 + 1.3 * k * k, ['#3f5a2c', '#4a6733', '#567238', '#39502a']]
            : kind === 'krzewy'
              ? [0.55, 0.65, ['#4f6f35', '#5d7d3c', '#45622f']]
              : kind === 'zywoplot'
                ? [0.42, 0.85, ['#3f5a2c', '#486733']]
                : kind === 'kwiaty'
                  ? [0.26, 0.35, ['#c9a13a', '#b8893a', '#6f8340', '#a5523f']]
                  : [0.3, 0.38, ['#566b3a', '#627845']];
        bush(
          p,
          (r as number) * (0.8 + j * 0.4),
          (h as number) * (0.8 + k * 0.4),
          (tones as string[])[n % (tones as string[]).length]!,
        );
      }
  }
  function square([x, z]: V2, r: number): Shape2 {
    return [
      [x - r, z - r],
      [x + r, z - r],
      [x + r, z + r],
      [x - r, z + r],
    ];
  }
  function bush([x, z]: V2, r: number, h: number, color: string): void {
    const base = y(x, z) + 0.1;
    const ringAt = (k: number, w: number, up: number): P3 => [
      x + Math.cos(k * 1.2566 + w) * r * (up ? 0.8 : 1),
      base + up * h,
      z + Math.sin(k * 1.2566 + w) * r * (up ? 0.8 : 1),
    ];
    for (let k = 0; k < 5; k++) {
      ground.quad(ringAt(k, x, 0), ringAt(k + 1, x, 0), ringAt(k + 1, x, 0.6), ringAt(k, x, 0.6), color);
      tri(ground, ringAt(k, x, 0.6), ringAt(k + 1, x, 0.6), [x, base + h, z], color);
    }
  }
  const frame = (x: number, z: number, a: number): ((u: number, v: number, up: number) => P3) => {
    const [ux, uz] = [Math.cos(a), Math.sin(a)];
    return (u, v, up) => at(x + ux * u - uz * v, z + uz * u + ux * v, up);
  };
  for (const [x, z, a, dm] of przejscia) {
    const q = frame(x / 10, z / 10, a / 100);
    const half = dm / 20;
    for (let v = -half + 0.35; v < half - 0.3; v += 1)
      paint.quad(q(-2, v, 0.05), q(-2, v + 0.5, 0.05), q(2, v + 0.5, 0.05), q(2, v, 0.05), '#f1efe8');
  }
  for (let i = 0; i < miejsca.length; i += 3) {
    const q = frame(miejsca[i]! / 10, miejsca[i + 1]! / 10, miejsca[i + 2]! / 100);
    paint.quad(q(-2.5, -0.05, 0.02), q(-2.5, 0.05, 0.02), q(2.5, 0.05, 0.02), q(2.5, -0.05, 0.02), PAINT);
  }
  for (let i = 0; i < strzalki.length; i += 4) {
    const q = frame(strzalki[i]! / 10, strzalki[i + 1]! / 10, strzalki[i + 2]! / 100);
    const way = strzalki[i + 3]!;
    const up = 0.05;
    paint.quad(q(-2, -0.09, up), q(-2, 0.09, up), q(0.6, 0.09, up), q(0.6, -0.09, up), PAINT);
    if (way & 2) tri(paint, q(0.6, -0.32, up), q(0.6, 0.32, up), q(2, 0, up), PAINT);
    for (const [bit, e] of [
      [1, -1],
      [4, 1],
    ] as const) {
      if (!(way & bit)) continue;
      paint.quad(q(-0.2, 0, up), q(0.05, 0, up), q(0.65, e * 0.6, up), q(0.4, e * 0.6, up), PAINT);
      tri(paint, q(0.05, e * 0.6, up), q(1, e * 0.6, up), q(0.55, e * 1.25, up), PAINT);
    }
  }
  // tory kolejowe: tłuczeń, podkłady i dwie szyny
  const rails = new c.Geo();
  for (const line of tory) {
    const p = points(line);
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i]!, p[i + 1]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.1) continue;
      const q = frame(a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0]));
      ground.quad(q(0, -1.9, 0.03), q(0, 1.9, 0.03), q(l, 1.9, 0.03), q(l, -1.9, 0.03), i % 2 ? '#7d736a' : '#776e66');
      for (let u = 0.3; u < l; u += 0.9)
        ground.quad(q(u, -1.25, 0.09), q(u, 1.25, 0.09), q(u + 0.26, 1.25, 0.09), q(u + 0.26, -1.25, 0.09), '#9b958b');
      for (const e of [-0.75, 0.75]) rails.tube(q(0, e, 0.18), q(l, e, 0.18), 0.06, '#8d8078', 4);
    }
  }
  // szyny tramwajowe leżą równo z jezdnią, w pasie jaśniejszej nawierzchni
  for (const line of tramwaje) {
    const p = points(line);
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i]!, p[i + 1]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 0.1) continue;
      const q = frame(a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0]));
      const along = (v: number, w: number, up: number, color: string): void =>
        ground.quad(q(0, v - w, up), q(0, v + w, up), q(l, v + w, up), q(l, v - w, up), color);
      along(0, 1.15, 0.045, '#8b877f');
      for (const e of [-0.75, 0.75]) {
        along(e, 0.11, 0.06, '#4b4845');
        along(e, 0.045, 0.07, '#a5a19b');
      }
    }
  }
  // asfalt i chodniki mają ziarno jak podłoże, a linie leżą nad nimi bez migotania
  const grain =
    'reveal();vec3 f=texture2D(uN,vW.xz*.42).rgb,h=texture2D(uN,vW.xz*.05).rgb;diffuseColor.rgb*=(.72+.36*f.r)*(.86+.24*h.g)*mix(1.,.62,uNight);gRough=.95;';
  const flat = (k: number): THREE.MeshStandardMaterialParameters => ({
    ...{ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true },
    ...{ polygonOffsetFactor: -k, polygonOffsetUnits: -k * 4 },
  });
  if (ground.p.length)
    c.add(ground.build(), c.inject(new THREE.MeshStandardMaterial(flat(1)), grain, { reveal: true }), { cull: false });
  if (paint.p.length) c.add(paint.build(), c.vm(flat(2)), { cull: false });

  // latarnie
  const lamp = new c.Geo();
  for (let i = 0; i < latarnie.length; i += 3) {
    const [x, z, a] = [latarnie[i]! / 10, latarnie[i + 1]! / 10, latarnie[i + 2]! / 100];
    const g = c.surf(x, z);
    const [ex, ez] = [x - Math.cos(a) * 1.6, z - Math.sin(a) * 1.6];
    lamp.tube([x, g, z], [x, g + 7.6, z], 0.08, '#7d8388', 4, 0.05);
    lamp.tube([x, g + 7.6, z], [ex, g + 7.9, ez], 0.05, '#7d8388', 4);
    lamp.box(ex, g + 7.8, ez, 0.7, 0.12, 0.26, -a, c.night ? '#ffe2a8' : '#d5d8da');
  }
  things(c, rzeczy, lamp);
  for (const [kind, line] of linie) barrier(c, kind, points(line), lamp);
  if (lamp.p.length) c.add(lamp.build(), c.vm({ side: THREE.DoubleSide }), { cast: true, cull: false });
  if (rails.p.length) c.add(rails.build(), c.vm({ roughness: 0.4 }), { cull: false });
  parked(c, auta, y);
}

/** Rzeczy z mapy stojące przy ulicy. Kierunek pokazuje jezdnię. */
function things(c: BuildTools, things: Readonly<Record<string, readonly number[]>>, to: Shape): void {
  const steel = '#7d8388';
  for (const [kind, list] of Object.entries(things))
    for (let i = 0; i < list.length; i += 3) {
      const [x, z, a] = [list[i]! / 10, list[i + 1]! / 10, list[i + 2]! / 100];
      const g = c.surf(x, z);
      const [ux, uz] = [Math.cos(a), Math.sin(a)];
      const at = (u: number, v: number, up: number): P3 => [x + ux * u - uz * v, g + up, z + uz * u + ux * v];
      const pole = (h: number, r = 0.05, color = steel): void => to.tube(at(0, 0, 0), at(0, 0, h), r, color, 5);
      const block = (u: number, v: number, up: number, w: number, h: number, d: number, color: string): void => {
        const [px, py, pz] = at(u, v, up);
        to.box(px, py, pz, w, h, d, -a, color);
      };
      if (kind === 'latarnia') {
        pole(7.6, 0.08);
        to.tube(at(0, 0, 7.6), at(1.6, 0, 7.9), 0.05, steel, 4);
        block(1.7, 0, 7.8, 0.7, 0.12, 0.26, c.night ? '#ffe2a8' : '#d5d8da');
      } else if (kind === 'przystanek') {
        // wiata otwarta w stronę jezdni i słupek ze znakiem
        for (const v of [-1.9, 1.9])
          for (const u of [-0.7, 0.6]) to.tube(at(u, v, 0), at(u, v, 2.4), 0.04, '#3f464b', 4);
        block(0, 0, 2.4, 1.7, 0.1, 4.2, '#4a5257');
        block(-0.7, 0, 0.3, 0.05, 1.9, 3.7, '#9db4bd');
        block(-0.35, 0, 0.42, 0.4, 0.07, 2.8, '#8a6a48');
        to.tube(at(1.2, 2.9, 0), at(1.2, 2.9, 2.8), 0.04, steel, 5);
        block(1.2, 2.9, 2.2, 0.05, 0.6, 0.5, '#2f62a8');
      } else if (kind === 'sygnalizacja') {
        pole(3.3, 0.06, '#5d6468');
        block(0, 0, 2.4, 0.26, 0.9, 0.3, '#1c1f22');
        for (const [k, color] of ['#4fb36a', '#6b5a26', '#7a2a26'].entries())
          for (const v of [-0.17, 0.17]) block(0, v, 2.47 + k * 0.28, 0.17, 0.17, 0.02, color);
      } else if (kind === 'lawka') {
        block(0, 0, 0.42, 0.42, 0.07, 1.7, '#8a6a48');
        block(-0.22, 0, 0.62, 0.05, 0.32, 1.7, '#8a6a48');
        for (const v of [-0.65, 0.65]) block(0, v, 0, 0.4, 0.42, 0.06, '#4a5054');
      } else if (kind === 'kosz') block(0, 0, 0, 0.38, 0.85, 0.38, '#566058');
      else if (kind === 'slupek') to.tube(at(0, 0, 0), at(0, 0, 0.9), 0.07, '#3d4246', 6);
      else if (kind === 'hydrant') to.tube(at(0, 0, 0), at(0, 0, 0.8), 0.1, '#b0332b', 6);
      else if (kind === 'ustap' || kind === 'stop') {
        pole(2.6, 0.03);
        const s = 0.42;
        for (const [r, w, color] of [
          [s, 0.03, '#b8322b'],
          [s * 0.66, 0.05, kind === 'stop' ? '#b8322b' : '#eec93f'],
        ] as const) {
          const n = kind === 'stop' ? 8 : 3;
          const p = Array.from({ length: n }, (_, k) => {
            const t = (k / n) * Math.PI * 2 + (kind === 'stop' ? Math.PI / 8 : -Math.PI / 2);
            return [Math.cos(t) * r, 2.45 + Math.sin(t) * r] as const;
          });
          for (const e of [-w, w])
            for (let k = 1; k + 1 < n; k++)
              tri(
                to,
                at(0 + e, p[0]![0], p[0]![1]),
                at(e, p[k]![0], p[k]![1]),
                at(e, p[k + 1]![0], p[k + 1]![1]),
                color,
              );
        }
      } else if (kind === 'trakcja') {
        for (const v of [-0.22, 0.22]) to.tube(at(0, v, 0), at(0, v * 0.5, 8), 0.05, '#7b8784', 4);
        for (let h = 0.6; h < 7.6; h += 1.2) to.tube(at(0, -0.2, h), at(0, 0.18, h + 1), 0.025, '#7b8784', 3);
        for (const e of [-1, 1]) to.tube(at(0, 0, 6.6), at(e * 2.8, 0, 7), 0.035, '#7b8784', 4);
      }
    }
}
/** Płot z siatki i słupków, mur albo żywopłot wzdłuż linii. */
function barrier(c: BuildTools, kind: string, p: ReadonlyArray<readonly [number, number]>, to: Shape): void {
  const [height, thick, color] =
    kind === 'mur' ? [1.7, 0.12, '#a5978a'] : kind === 'zywoplot' ? [1.3, 0.38, '#4c6a35'] : [1.4, 0.02, '#76807a'];
  for (let i = 0; i + 1 < p.length; i++) {
    const [a, b] = [p[i]!, p[i + 1]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 0.1) continue;
    const [nx, nz] = [(-(b[1] - a[1]) / l) * thick, ((b[0] - a[0]) / l) * thick];
    const [ga, gb] = [c.surf(...a), c.surf(...b)];
    if (kind === 'ogrodzenie') {
      // z daleka siatka zlewa się w szary pas, więc rysuje ją kilka drutów między słupkami
      to.tube([a[0], ga, a[1]], [a[0], ga + height, a[1]], 0.04, '#5d6660', 4);
      for (const h of [0.15, 0.55, 0.95, 1.35]) to.tube([a[0], ga + h, a[1]], [b[0], gb + h, b[1]], 0.018, color, 3);
      continue;
    }
    const q = (t: readonly [number, number], g: number, e: number, h: number): P3 => [
      t[0] + nx * e,
      g + h,
      t[1] + nz * e,
    ];
    for (const e of [-1, 1])
      to.quad(q(a, ga, e, -0.3), q(b, gb, e, -0.3), q(b, gb, e, height), q(a, ga, e, height), color);
    to.quad(
      q(a, ga, -1, height),
      q(b, gb, -1, height),
      q(b, gb, 1, height),
      q(a, ga, 1, height),
      kind === 'mur' ? '#c1b8ab' : '#5d7d41',
    );
  }
}

/** Kształt osobówki. Z daleka wystarcza samo nadwozie, bez kół i świateł. */
function saloon(c: BuildTools, full: boolean): THREE.BufferGeometry {
  const g = new c.Geo();
  const white = '#ffffff';
  const glass = '#161c22';
  // przekrój boczny: maska, szyba, dach, tylna szyba, bagażnik
  const side: ReadonlyArray<readonly [x: number, y: number]> = [
    ...([
      [2.12, 0.28],
      [2.12, 0.62],
      [1.95, 0.76],
      [0.95, 0.88],
      [0.25, 1.4],
      [-1.15, 1.42],
      [-1.8, 0.96],
      [-2.12, 0.9],
      [-2.12, 0.28],
    ] as const),
  ];
  const wide = (h: number): number => (h > 1.2 ? 0.62 : h > 0.8 ? 0.82 : 0.88);
  for (let i = 0; i + 1 < side.length; i++) {
    const [a, b] = [side[i]!, side[i + 1]!];
    const window = i === 3 || i === 5;
    g.quad(
      [a[0], a[1], -wide(a[1])],
      [a[0], a[1], wide(a[1])],
      [b[0], b[1], wide(b[1])],
      [b[0], b[1], -wide(b[1])],
      window ? glass : white,
    );
  }
  for (const e of [-1, 1]) {
    const w = (x: number, h: number, more = 0): P3 => [x, h, e * (wide(h) + more)];
    g.quad(w(2.12, 0.28), w(-2.12, 0.28), w(-2.12, 0.9), w(2.12, 0.62), white);
    g.quad(w(2.12, 0.62), w(-2.12, 0.9), w(-1.8, 0.96), w(0.95, 0.88), white);
    g.quad(w(0.95, 0.88), w(-1.8, 0.96), w(-1.15, 1.42), w(0.25, 1.4), glass);
    if (!full) continue;
    for (const x of [-1.3, 1.32]) g.tube([x, 0.31, e * 0.7], [x, 0.31, e * 0.9], 0.31, '#141518', 7);
    g.box(2.1, 0.55, e * 0.62, 0.08, 0.14, 0.34, 0, '#dfe6ea');
    g.box(-2.1, 0.68, e * 0.66, 0.08, 0.16, 0.26, 0, '#7c1518');
  }
  return g.build();
}

/** Zaparkowane auta: jeden kształt osobówki, lakier i wielkość zależą od miejsca na liście. */
function parked(c: BuildTools, list: readonly number[], y: (x: number, z: number) => number): void {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.42,
    metalness: 0.15,
  });
  const shapes = [saloon(c, false), saloon(c, true)] as const;
  // kafle miasta, osobno auta blisko toru i dalekie
  const groups = new Map<string, { close: boolean; cars: number[] }>();
  for (let i = 0; i < list.length / 3; i++) {
    const [x, z] = [list[i * 3]! / 10, list[i * 3 + 1]! / 10];
    const close = c.near(x, z, 60, true)[1] >= 0;
    const key = `${close},${Math.floor(x / 300)},${Math.floor(z / 300)}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { close, cars: [] }));
    group.cars.push(i);
  }
  const o = new THREE.Object3D();
  const color = new THREE.Color();
  for (const { close, cars } of groups.values()) {
    const mesh = new THREE.InstancedMesh(shapes[close ? 1 : 0], material, cars.length);
    cars.forEach((i, k) => {
      const [x, z, a] = [list[i * 3]! / 10, list[i * 3 + 1]! / 10, list[i * 3 + 2]! / 100];
      const dice = ((i * 7919) % 997) / 997;
      o.position.set(x, y(x, z), z);
      o.rotation.set(0, -a, 0);
      o.scale.set(0.9 + dice * 0.18, 0.96 + ((dice * 13) % 1) * 0.16, 0.98);
      o.updateMatrix();
      mesh.setMatrixAt(k, o.matrix);
      mesh.setColorAt(k, color.set(CARS[Math.floor(((dice * 101) % 1) * CARS.length)]!));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = c.detail > 0 && close;
    mesh.receiveShadow = true;
    mesh.name = 'zaparkowane auta';
    c.scene.add(mesh);
  }
}
