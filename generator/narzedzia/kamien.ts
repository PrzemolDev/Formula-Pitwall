/**
 * Znane miejsca w Rybniku-Kamieniu: szkoła nr 28 z boiskiem i przystankiem, kościół św. Brata Alberta i zegar na
 * rondzie. Bryły i wymiary szkoły pochodzą z makiety właściciela projektu (obrysy z GUGiK, wygląd po obejrzeniu zdjęć).
 *
 *   node --experimental-strip-types generator/narzedzia/kamien.ts tory-wlasne/kamien/modele
 */
import { zapiszModel } from './bryly.ts';
import { type P2, type P3, type Plat, Siatka } from './glb.ts';
import { napis } from './napis.ts';

const cel = process.argv[2] ?? 'tory-wlasne/kamien/modele';

/** Prostopadłościan: środek, wymiary i barwa, w osiach modelu (x na wschód, y w górę, z na południe). */
type Klocek = (x: number, y: number, z: number, w: number, h: number, d: number, k: string, obrot?: number) => void;
const klocki =
  (s: Siatka): Klocek =>
  (x, y, z, w, h, d, k, obrot = 0) => {
    const [c, n] = [Math.cos(obrot), Math.sin(obrot)];
    const rog = (a: number, b: number, v: number): P3 => [x + a * c + b * n, v, z - a * n + b * c];
    const r = [
      [-w / 2, d / 2],
      [w / 2, d / 2],
      [w / 2, -d / 2],
      [-w / 2, -d / 2],
    ] as const;
    const pietro = (v: number): P3[] => r.map(([a, b]) => rog(a, b, v));
    s.bryla(pietro(y - h / 2), pietro(y + h / 2), k);
  };

function szkola(): Siatka {
  const s = new Siatka();
  const b = klocki(s);
  const [brick, plaster, dark, blue, frame, glass] = ['#ab392e', '#ece1cf', '#32383d', '#235281', '#eee9db', '#334a5a'];
  const windowSP = (x: number, y: number, z: number, w: number, h: number, back = false, trim = frame): void => {
    const side = back ? 1 : -1;
    b(x, y, z, w + 0.19, h + 0.18, 0.115, trim);
    b(x, y, z + side * 0.082, w, h, 0.074, glass);
    b(x, y, z + side * 0.133, 0.055, h, 0.048, trim);
    b(x, y + h * 0.19, z + side * 0.133, w, 0.056, 0.046, trim);
    b(x, y - h * 0.5 - 0.119, z + side * 0.085, w + 0.29, 0.096, 0.31, trim);
  };
  // cokół sięga pod ziemię, bo teren przy szkole opada
  b(13.6, -1.5, 7.4, 29.4, 3.2, 15, '#8c8a84');
  b(-19.3, -1.5, 5.5, 38.9, 3.2, 23.5, '#8c8a84');
  b(-19.33, 4.52, 0.47, 38.67, 9.76, 13.28, brick);
  b(-23, 4.54, 12.9, 30.74, 9.73, 19.77, '#e5d6b7');
  b(13.59, 7.44, 7.32, 27.18, 15.76, 14.74, plaster);
  b(28.14, 7.44, 9.21, 2.27, 15.76, 10.96, plaster);
  for (let [x, z, w, d, h] of [
    [13.59, 7.32, 27.6, 15, 15.32],
    [28.17, 9.21, 2.55, 11.38, 15.32],
    [-19.33, 0.47, 39, 13.55, 9.4],
    [-23, 13.31, 31.12, 19.37, 9.4],
  ]) {
    b(x, h, z, w, 0.21, d, '#44484e');
    b(x, h + 0.12, z - d / 2, w, 0.17, 0.13, '#64686a');
    b(x, h + 0.12, z + d / 2, w, 0.17, 0.13, '#64686a');
  }
  for (let j of [3, 10, 19, 23]) {
    b(j, 15.84, 4 + (j % 3) * 3, 0.98, 1.02, 1.6, '#cac9be');
    b(j, 16.4, 4 + (j % 3) * 3, 1.19, 0.14, 1.76, '#76777a');
  }
  for (let j of [-35, -28, -18, -12, -6]) {
    b(j, 9.88, -1, 1.2, 0.83, 0.68, '#b6b8b8');
    b(j, 10.38, -1, 1.32, 0.19, 0.84, dark);
  }
  b(13.59, 1.08, -0.14, 27.18, 2.26, 0.21, '#994e39');
  b(13.6, 1, 14.74, 27.1, 2.1, 0.2, '#9a523a');
  b(13.62, 7.73, -0.145, 5.6, 14.37, 0.19, '#c79d8d');
  for (let y of [4.57, 8.52, 12.48]) {
    for (let x of [3.05, 5.42, 7.79, 11.28, 13.65, 16.02, 19.4, 21.77, 24.14]) {
      windowSP(x, y, -0.286, 1.21, 2.09);
      windowSP(x, y, 14.8, 1.21, 2.09, true);
    }
    for (let x of [5.42, 13.65, 21.77]) for (let dy of [-1.22, 1.22]) b(x, y + dy, -0.34, 6.6, 0.105, 0.17, '#934032');
    for (let z of [5.4, 7.66, 9.92, 12.18]) {
      b(29.36, y, z, 0.16, 2.29, 1.38, frame);
      b(29.46, y, z, 0.07, 2.1, 1.21, glass);
      b(29.5, y, z, 0.05, 2.1, 0.06, frame);
    }
  }
  b(13.65, 1.39, -0.38, 3.45, 2.83, 0.24, dark);
  for (let x of [12.87, 14.43]) b(x, 1.73, -0.54, 1.41, 1.77, 0.095, glass);
  b(13.65, 3.02, -1.39, 4.88, 0.21, 3.18, '#763729');
  for (let i = 0; i < 4; i++) b(13.65, 0.08 + i * 0.13, -2.14 + i * 0.36, 4.31, 0.154, 0.37, '#999994');
  for (let j = 0; j < 4; j++) b(13.65, 0.013, -7.2 + j * 1.52, 4.48, 0.08, 1.51, '#b39c89');
  for (let x of [-36, -33, -29, -26, -23, -19, -16, -13, -10, -6, -3]) {
    windowSP(x, 6.36, -6.216, 1.58, 1.87, false, blue);
    windowSP(x, 1.5, -6.24, 1.59, 1.31);
  }
  b(-19.34, 2.66, -6.264, 38.7, 0.193, 0.144, '#90392f');
  for (let x of [-38.43, -26.91, -8.6, -0.36]) b(x, 4.66, -6.44, 0.115, 9.25, 0.126, '#868785');
  for (let j = 0; j < 13; j++) windowSP(-36.78 + j * 2.28, 5.03, 22.9, 2, 4.31, true, '#697077');
  b(-23, 1.24, 22.82, 30.74, 2.49, 0.18, '#a05148');

  return s;
}
function boisko(): Siatka {
  const s = new Siatka();
  const b0 = klocki(s);
  const frame = '#eee9db';
  const b: Klocek = (x, y, z, ...r) => b0(x + 65, y, z - 11.25, ...r);
  b(-65, 0.02, 11.25, 47.5, 0.19, 35.6, '#568366');
  b(-65, 0.13, 11.25, 42, 0.06, 22.8, '#9f6254');
  const line = (x: number, z: number, w: number, d: number): void => {
    b(x, 0.181, z, w, 0.024, d, '#e8e5ce');
  };
  for (let s of [-1, 1]) {
    line(-65 + s * 20.55, 11.25, 0.11, 22.3);
    line(-65, 11.25 + s * 11.1, 41.1, 0.11);
    line(-65 + s * 14.64, 11.25, 0.11, 11.2);
    for (let k of [-1, 1]) line(-65 + s * 17.6, 11.25 + k * 5.61, 5.91, 0.11);
    for (let k of [-1, 1]) b(-65 + s * 20.62, 1.32, 11.25 + k * 2.28, 0.119, 2.46, 0.119, frame);
    b(-65 + s * 20.62, 2.56, 11.25, 0.119, 0.136, 4.68, frame);
  }
  line(-65, 11.25, 0.12, 22.2);
  for (let i = 0; i < 44; i++) {
    let a = (i * Math.PI) / 22;
    b(-65 + Math.cos(a) * 3.9, 0.18, 11.25 + Math.sin(a) * 3.9, 0.12, 0.026, 0.59, frame, -a);
  }
  for (let z of [-6.5, 29]) for (let x = -88; x <= -42; x += 4) b(x, 2.78, z, 0.125, 5.66, 0.125, '#374f40');
  for (let x of [-88, -42]) for (let z = -6; z < 30; z += 4) b(x, 2.78, z, 0.125, 5.66, 0.125, '#374f40');

  for (const x of [-88, -42]) for (const y of [0.4, 2.8, 5.5]) b(x, y, 11.25, 0.07, 0.07, 35.5, '#374f40');
  for (const z of [-6.5, 29]) for (const y of [0.4, 2.8, 5.5]) b(-65, y, z, 46, 0.07, 0.07, '#374f40');
  return s;
}
function przystanek(): Siatka {
  const s = new Siatka();
  const b0 = klocki(s);
  const dark = '#32383d';
  const b: Klocek = (x, y, z, ...r) => b0(x + 28.3, y, z + 11.12, ...r);
  let stop = -28.3;
  b(stop, 2.68, -11.12, 5.76, 0.18, 1.93, '#5794bc');
  b(stop, 1.37, -10.25, 5.68, 2.55, 0.09, '#629ab9');
  for (let x of [stop - 2.78, stop + 2.78]) b(x, 1.36, -11.15, 0.095, 2.67, 1.89, '#6199bb');
  b(stop, 0.62, -10.64, 4.02, 0.16, 0.51, '#664737');
  for (let x of [-30, -26.7]) b(x, 0.33, -10.64, 0.12, 0.64, 0.41, dark);

  b0(0, 2.68, -0.985, 5.55, 0.38, 0.03, '#f4f3ec');
  napis(s, 'RYBNIK KAMIEŃ SZKOŁA', [2.55, 2.55, -1.02], [-1, 0], 0.3, '#16416b');
  return s;
}

/**
 * Kościół św. Brata Alberta z domem parafialnym. Obrys odczytany z ortofotomapy, wysokości kalenic i okapów z modelu
 * pokrycia terenu GUGiK, wygląd ścian po obejrzeniu zdjęć. Początek: E 471415, N 252412, grunt 270,3 m.
 */
function kosciol(): Siatka {
  const s = new Siatka();
  const b = klocki(s);
  const [tynk, rama, szyba, blacha, srebro] = ['#a5a198', '#8d4331', '#33424d', '#a24a3f', '#c3cbd0'];
  /** Ściany od gruntu do dachu; każdy róg ma własną wysokość okapu. Rogi idą przeciwnie do wskazówek zegara. */
  const mury = (
    rogi: ReadonlyArray<readonly [number, number, number]>,
    lico: (plat: Plat, L: number, nr: number) => void,
  ): void => {
    rogi.forEach((p, i) => {
      const q = rogi[(i + 1) % rogi.length]!;
      s.sciana(
        [
          [p[0], -2, -p[1]],
          [q[0], -2, -q[1]],
          [q[0], q[2], -q[1]],
          [p[0], p[2], -p[1]],
        ],
        tynk,
      );
    });
    s.budynek(
      rogi.map(([e, n]): P2 => [e, n]),
      [-2, -1.9],
      tynk,
      null,
      lico,
    );
  };
  /** Połać dachu z okapem: widać ją z góry, a od spodu ciemny pas przy ścianie. */
  const polac = (...r: P3[]): void => {
    s.sciana(
      r.map(([e, n, h]): P3 => [e, h + 0.12, -n]),
      blacha,
    );
    s.sciana(
      [...r].reverse().map(([e, n, h]): P3 => [e, h - 0.1, -n]),
      '#5e2f29',
    );
    r.forEach(([e, n, h], i) => {
      const [f, m, g] = r[(i + 1) % r.length]!;
      s.sciana(
        [
          [e, h - 0.1, -n],
          [f, g - 0.1, -m],
          [f, g + 0.12, -m],
          [e, h + 0.12, -n],
        ],
        '#6d332b',
      );
    });
  };
  const ostrolukowe = (p: Plat, u: number, y0: number, h: number, w: number): void => {
    for (const [d, przed, k] of [
      [0.16, 0.05, rama],
      [0, 0.08, szyba],
    ] as const) {
      const [pol, wys] = [w / 2 + d, h + d];
      p(u - pol, u + pol, y0 - d, y0 + wys - 0.8 * w, przed, k);
      // ostrołuk z pięciu coraz węższych pasów
      for (let i = 0; i < 5; i++) {
        const sz = pol * Math.sqrt(1 - ((i + 0.6) / 5) ** 2);
        p(
          u - sz,
          u + sz,
          y0 + wys - 0.8 * w + (i * 0.8 * w) / 5,
          y0 + wys - 0.8 * w + ((i + 1) * 0.8 * w) / 5,
          przed,
          k,
        );
      }
    }
    p(u - 0.04, u + 0.04, y0, y0 + h, 0.1, '#5a3a30');
  };
  const okienko = (p: Plat, u: number, y: number, w: number, h: number): void => {
    p(u - w / 2 - 0.12, u + w / 2 + 0.12, y - 0.12, y + h + 0.12, 0.04, rama);
    p(u - w / 2, u + w / 2, y, y + h, 0.07, '#ece8dd');
    const n = Math.max(1, Math.round(w / 0.7));
    for (let i = 0; i < n; i++)
      p(u - w / 2 + 0.06 + (i * w) / n, u - w / 2 + ((i + 1) * w) / n - 0.06, y + 0.07, y + h - 0.07, 0.09, szyba);
  };

  // kościół: kalenica biegnie od wieży na zachód, okapy opadają do rogu północnego i południowo-wschodniego
  mury(
    [
      [-7.9, -10.7, 10.3],
      [12.6, -10.7, 8.4],
      [13, 4.6, 11.7],
      [9.3, 8.4, 13.6],
      [8.2, 13, 11.9],
      [-3.6, 21, 8.8],
      [-13, 6, 9.9],
      [-10.2, -1, 13],
    ],
    (p, L, nr) => {
      if (nr === 0) {
        ostrolukowe(p, 1.3, 1, 5.2, 1.1);
        for (const u of [9.6, 12, 14.4, 16.8]) ostrolukowe(p, u, 1.6, 5.4, 1.25);
      }
      if (nr === 4) for (const u of [3, 5.6, 8.2, 10.8]) ostrolukowe(p, Math.min(u, L - 1), 1.6, 5.2, 1.2);
      if (nr === 5) for (const u of [4, 7, 10, 13]) ostrolukowe(p, u, 1.6, 4.8, 1.2);
    },
  );
  const wsch: P3 = [9.6, 8.4, 13.65];
  const zach: P3 = [-10.4, -0.9, 13.15];
  polac(wsch, [8.6, 13.4, 12], [-3.6, 21.6, 8.75], [-13.4, 6, 10], zach);
  polac(wsch, zach, [-8.2, -11.1, 10.4], [13, -11.1, 8.3], [13.4, 4.8, 11.8]);
  // niska przybudówka wzdłuż ściany wschodniej
  s.budynek(
    [
      [12.8, -10],
      [14, -10],
      [16.6, 7.6],
      [13, 8],
    ],
    [-2, 4.9],
    tynk,
    '#8f4137',
  );

  // dom parafialny: trzy kondygnacje, najwyższy róg od południowego zachodu
  mury(
    [
      [-25, -7.5, 12.95],
      [-25, -9.8, 12.6],
      [-7.6, -9.8, 11.1],
      [-10.2, -1, 13],
      [-11.9, 8.4, 10.6],
      [-16.2, 13, 10.4],
      [-25.9, 8.6, 9.9],
    ],
    (p, _L, nr) => {
      if (nr === 1) {
        for (const y of [4.7, 7.9]) {
          okienko(p, 7.4, y, 2.9, 1.6);
          okienko(p, 11, y, 1.3, 1.6);
          okienko(p, 14.6, y - 0.3, 2.9, 2);
        }
        for (const u of [11.4, 13.4, 15.4]) ostrolukowe(p, u, 1, 2, 1.2);
        p(5.9, 7.5, 0.9, 3.3, 0.06, '#3a2a24');
        p(8.4, 9.4, 0.9, 3.3, 0.06, '#3a2a24');
        okienko(p, 4.2, -0.3, 1.4, 0.7);
      }
      if (nr === 6)
        for (const y of [1.2, 4.6, 7.8])
          for (const [u, w] of [
            [2.4, 1.1],
            [5, 1],
            [9.5, 1],
            [11.4, 1],
            [15.6, 1.4],
          ] as const)
            if (y + 1.6 < 9.6 + u * 0.13) okienko(p, u, y, w, 1.5);
      if (nr === 4 || nr === 5)
        for (const y of [1.2, 4.6, 7.4])
          for (const u of [1.6, 4.2, 6.8]) if (nr === 5 || u < 5) okienko(p, u, y, 1.1, 1.5);
    },
  );
  polac([-25.3, -7.5, 13], [-10.1, -0.9, 13.35], [-11.6, 8.5, 10.7], [-16.2, 13.5, 10.45], [-26.4, 8.8, 9.9]);
  polac([-25.3, -7.5, 13], [-25.3, -10.3, 12.5], [-7.2, -10.3, 11], [-10.1, -0.9, 13.35]);
  b(-16.4, 12.95, 1.7, 2.3, 0.7, 4.2, '#8d9aa3', -0.35);
  b(-23.1, 13, 0.9, 1.9, 1.1, 1.9, '#3b3b3d');
  for (const [x, z] of [
    [-17, -4.4],
    [-16.2, -2.4],
    [-14, 3.4],
  ] as const)
    b(x, 12.6, z, 0.6, 2, 0.6, '#77706a');

  // wejście: schody, podest i daszek
  for (let i = 0; i < 6; i++)
    b(-15, 0.07 + i * 0.15, 13.4 - i * 0.32, 6.4 - i * 0.1, 0.15, 7.4 - i * 0.64 - 2.6, '#8b8782');
  b(-17.6, 3.75, 11.3, 6.4, 0.28, 3.1, '#d9d8d2');
  for (const x of [-20.4, -14.8]) b(x, 1.8, 12.6, 0.16, 3.7, 0.16, '#5c5f60');

  // kryte wejście od strony placu
  s.budynek(
    [
      [17, 8],
      [22, 8],
      [17.7, 17],
      [15.7, 14],
    ],
    [-1, 3.4],
    tynk,
    '#a9b1b4',
    (p, L, nr) => {
      if (nr === 1) ostrolukowe(p, L / 2, 0.2, 2.8, 1.8);
    },
  );

  // wieża: srebrny trzon, dwa skrzyżowane łuki i krzyż do 25,9 m nad ziemią
  const w: P2 = [11.3, 10.4];
  s.budynek(
    [
      [w[0] - 2.3, w[1] - 1],
      [w[0] + 0.6, w[1] - 2.5],
      [w[0] + 2.4, w[1] + 0.9],
      [w[0] - 0.5, w[1] + 2.5],
    ],
    [-1, 14.6],
    srebro,
    '#aab4ba',
    (p, L) => {
      p(L / 2 - 0.5, L / 2 + 0.5, 9, 13.4, 0.04, '#56636c');
      for (const y of [3, 6, 8.6]) p(0, L, y, y + 0.1, 0.05, '#9aa5ab');
    },
  );
  for (const kat of [0.52, 0.52 + Math.PI / 2]) {
    const [c, n] = [Math.cos(kat), Math.sin(kat)];
    for (let i = 0; i < 12; i++) {
      const pkt = (k: number, r: number, o: number): P3 => {
        const t = (k * Math.PI) / 12;
        const u = r * Math.cos(t);
        return [w[0] + u * c - o * n, 14.4 + 1.9 * r * Math.sin(t), -(w[1] + u * n + o * c)];
      };
      for (const [r, zwrot] of [
        [2.3, 1],
        [1.75, -1],
      ] as const) {
        const q = [pkt(i, r, -0.5), pkt(i, r, 0.5), pkt(i + 1, r, 0.5), pkt(i + 1, r, -0.5)];
        s.sciana(zwrot > 0 ? q : [...q].reverse(), srebro);
      }
      for (const o of [-0.5, 0.5]) {
        const q = [pkt(i, 1.75, o), pkt(i, 2.3, o), pkt(i + 1, 2.3, o), pkt(i + 1, 1.75, o)];
        s.sciana(o < 0 ? q : [...q].reverse(), '#98a3aa');
      }
    }
  }
  b(w[0], 22.2, -w[1], 0.22, 7.4, 0.22, '#dfe4e6');
  b(w[0], 24.2, -w[1], 2.5, 0.2, 0.2, '#dfe4e6', 0.52);
  return s;
}

/** Latarnia z czterotarczowym zegarem na środku ronda. Kształt jest przybliżony: z góry widać słup i cztery ramiona. */
function zegar(): Siatka {
  const s = new Siatka();
  const b = klocki(s);
  const ciemny = '#2b3133';
  b(0, 0.1, 0, 1.5, 0.7, 1.5, '#9b9a94');
  b(0, 0.6, 0, 0.55, 0.5, 0.55, ciemny);
  b(0, 2.6, 0, 0.2, 4, 0.2, ciemny);
  b(0, 4.15, 0, 1.02, 1.02, 1.02, ciemny);
  for (const k of [0, 1, 2, 3]) {
    const a = (k * Math.PI) / 2;
    const [nx, nz] = [Math.sin(a), Math.cos(a)];
    const q = (u: number, v: number, o: number): P3 => [nx * o + nz * u, 4.15 + v, nz * o - nx * u];
    s.sciana(
      Array.from({ length: 20 }, (_, i) =>
        q(0.43 * Math.cos((i * Math.PI) / 10), 0.43 * Math.sin((i * Math.PI) / 10), 0.52),
      ),
      '#f3f0e2',
    );
    const wskaz = (kat: number, l: number, w: number): void => {
      const [c, n] = [Math.sin(kat), Math.cos(kat)];
      const p = (x: number, y: number): P3 => q(c * y + n * x, n * y - c * x, 0.53);
      s.sciana([p(-w, -0.06), p(w, -0.06), p(w, l), p(-w, l)], '#15191b');
    };
    wskaz((-Math.PI * 2) / 6, 0.22, 0.025);
    wskaz((Math.PI * 2) / 6, 0.34, 0.018);
    // ramię z kloszem
    b(nx * 0.55, 5.5, nz * 0.55, nz ? 0.08 : 1.1, 0.08, nz ? 1.1 : 0.08, ciemny);
    b(nx * 1.1, 5.62, nz * 1.1, 0.34, 0.34, 0.34, '#f1efe4');
  }
  b(0, 5.2, 0, 0.14, 1.1, 0.14, ciemny);
  return s;
}

/** Napis na remizie w osiach modelu remizy: front patrzy w stronę -z, więc czyta się go od +x do -x. */
function napisOsp(): Siatka {
  const s = new Siatka();
  const wiersz = (tekst: string, y: number, h: number): void => {
    const L = napis(new Siatka(), tekst, [0, 0, 0], [-1, 0], h, '#181923');
    napis(s, tekst, [4.99 + L / 2, y, -0.05], [-1, 0], h, '#181923');
  };
  wiersz('O S P', 5.35, 0.82);
  wiersz('RYBNIK', 4.78, 0.36);
  wiersz('KAMIEŃ', 4.2, 0.36);
  return s;
}

const zapisz = (plik: string, nazwa: string, m: Siatka, e: number, n: number): void =>
  zapiszModel(cel, plik, nazwa, m, e, n);
// makieta ma początek w E 470900, N 252000 i oś z na południe; szkoła jest w niej obrócona o atan2(22,56; 31,39)
const A = Math.atan2(22.56, 31.39);
const wMakiecie = (x: number, z: number): [number, number] => [
  470900 + 782.06 + x * Math.cos(A) + z * Math.sin(A),
  252000 + 572.46 + x * Math.sin(A) - z * Math.cos(A),
];
zapisz('szkola', 'Szkoła Podstawowa nr 28', szkola(), ...wMakiecie(0, 0));
zapisz('boisko', 'Boisko SP 28', boisko(), ...wMakiecie(-65, 11.25));
zapisz('przystanek', 'Przystanek Kamień Szkoła', przystanek(), ...wMakiecie(-28.3, -11.12));
zapisz('kosciol', 'Kościół św. Brata Alberta', kosciol(), 471415, 252412);
zapisz('remiza-napis', 'Napis na remizie', napisOsp(), 472021.605, 252796.875);
zapisz('zegar', 'Zegar na rondzie', zegar(), 472340.5, 253113.5);
