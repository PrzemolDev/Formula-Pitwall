/**
 * Zwykłe ulice miasta obok toru z generatora: asfalt z chodnikami, linie i strzałki, przejścia, latarnie, przystanki,
 * światła, płoty, tory kolejowe i zaparkowane auta.
 * Dane liczy generator/rdzen/ulice.ts. Tylko obraz: nic stąd nie wpływa na wyścig.
 */
import * as THREE from 'three';
import type { BuildTools } from './build.ts';
import type { TrackPack } from './pack.ts';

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

export function streets(c: BuildTools, pack: TrackPack): void {
  const { jezdnie, przejscia, auta, latarnie, miejsca, rzeczy, linie, strzalki, tory } = pack.swiat.ulice;
  const ground = new c.Geo();
  const paint = new c.Geo();
  // dalej od toru teren ma rzadszą siatkę, więc ulica leży na nim z większym zapasem
  const y = (x: number, z: number): number => c.surf(x, z) + (c.near(x, z, 70, true)[1] < 0 ? 0.22 : 0.05);
  const at = (x: number, z: number, up: number): P3 => [x, y(x, z) + up, z];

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
  for (const [dm, kind, line, [ahead, back, bikes, setts]] of jezdnie) {
    const half = dm / 20;
    const p = points(line);
    const dir = p.map((_, i): [number, number] => {
      const [a, b] = [p[Math.max(0, i - 1)]!, p[Math.min(p.length - 1, i + 1)]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    });
    const q = (i: number, w: number, up: number): P3 => at(p[i]![0] - dir[i]![1] * w, p[i]![1] + dir[i]![0] * w, up);
    const strip = (to: typeof ground, i: number, a: number, b: number, up: number, color: string): void =>
      to.quad(q(i, a, up), q(i, b, up), q(i + 1, b, up), q(i + 1, a, up), color);
    for (let i = 0; i + 1 < p.length; i++) {
      if (kind !== 3) {
        for (const e of [-1, 1]) {
          strip(ground, i, e * (half + 0.18), e * (half + 2.3), 0, i % 2 ? '#aaa69c' : '#a5a197');
          strip(ground, i, e * half, e * (half + 0.18), 0.012, '#c3c0b8');
        }
      }
      strip(ground, i, -half, half, 0.02, setts ? (i % 2 ? '#a39c90' : '#9d968a') : ASPHALT[kind]!);
      // czerwone pasy dla rowerów przy krawężniku, oddzielone białą linią
      const [left, right] = [bikes & 1 ? 1.5 : 0, bikes & 2 ? 1.5 : 0];
      if (left) strip(ground, i, -half, -half + 1.4, 0.026, '#9a5a50');
      if (right) strip(ground, i, half - 1.4, half, 0.026, '#9a5a50');
      if (left) strip(paint, i, -half + 1.4, -half + 1.52, 0.035, PAINT);
      if (right) strip(paint, i, half - 1.52, half - 1.4, 0.035, PAINT);
      if (kind === 0 || kind === 3 || setts) continue;
      // między pasami linia przerywana: 5 m kreski, 5 m przerwy; między kierunkami przy trzech i więcej pasach podwójna ciągła
      const lanes = ahead + back;
      const wide = (half * 2 - left - right) / lanes;
      for (let k = 1; k < lanes; k++) {
        const v = -half + left + k * wide;
        if (k === back && lanes > 2) {
          strip(paint, i, v - 0.18, v - 0.06, 0.035, PAINT);
          strip(paint, i, v + 0.06, v + 0.18, 0.035, PAINT);
        } else if (i % 4 < 2) strip(paint, i, v - 0.07, v + 0.07, 0.035, PAINT);
      }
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
