/**
 * Stadion Miejski przy Bułgarskiej w Poznaniu z najbliższą okolicą. Leży 4 km od toru, więc jest miejscem do zwiedzania.
 * Kształt dachu to wzór dopasowany do państwowego modelu powierzchni (średnia różnica poniżej 1 m), obrys i okolica
 * pochodzą z mapy, a trybuny i kratownice są odtworzone ogólnie. Bez napisów, herbów i znaków firm.
 *
 * Układ stadionu: u wzdłuż boiska na północny wschód, v w poprzek na południowy wschód, metry od środka.
 */
import { type P2, type P3, Siatka } from './glb.ts';

export interface Okolica {
  readonly e: number;
  readonly n: number;
  readonly promien: number;
  readonly krok: number;
  readonly domy: ReadonlyArray<readonly [number, P2[]]>;
  readonly drogi: ReadonlyArray<readonly [string, number, P2[]]>;
  readonly parkingi: readonly P2[][];
  readonly boiska: readonly P2[][];
  /** Podłoże wierszami od północy: liczba pól i klasa (g trawa, h utwardzone, l drzewa). */
  readonly siatka: readonly string[];
}
type Zapisz = (
  ...a: [plik: string, nazwa: string, s: Siatka, e: number, n: number, zamiast: string[], uniesienie: number]
) => void;

const KAT = (37.29 * Math.PI) / 180;
const [SI, CO] = [Math.sin(KAT), Math.cos(KAT)];
/** Punkt stadionu w osiach modelu: x na wschód, y w górę, z na południe. */
const pkt = (u: number, v: number, y: number): P3 => [u * SI + v * CO, y, -(u * CO - v * SI)];
const miedzy = (a: number, b: number, t: number): number => a + (b - a) * t;

const [BOK, POLUDNIE, ZGIECIE, POLNOC] = [104, 63, -60, 70];
/** Otwór nad boiskiem razem z kratownicami. */
const OTWOR = { u0: -74, u1: 56, v: 42 };
const BOISKO = { u: -9, v: -0.5, a: 52.5, b: 34 };
const [MEMBRANA, MEMBRANA2, STAL, BETON, CIEMNY] = ['#f2f1ea', '#e6e6e0', '#aeb6bb', '#a9a79f', '#39424a'];

/** Połowa szerokości dachu w danym miejscu. */
const brzeg = (u: number): number =>
  u >= ZGIECIE ? BOK : BOK * Math.sqrt(Math.max(0, 1 - ((u - ZGIECIE) / POLUDNIE) ** 2));
function dach(u: number, v: number): number {
  const r = u > ZGIECIE ? Math.abs(v) / BOK : Math.hypot(v / BOK, (u - ZGIECIE) / POLUDNIE);
  const [t, w] = [Math.max(0, 1 - r), u / 100];
  const s = Math.sqrt(t);
  return (
    21.56 +
    w * (-5.57 + w * (-16.47 - 13.84 * w)) +
    s * (69.83 + 22.87 * w) +
    t * (-38.13 + 6.44 * t) +
    t * w * (-25.93 - 8.43 * w)
  );
}
/** Niższy dach trybuny północnej, starszej od reszty. */
const dachPn = (u: number, v: number): number =>
  8.96 + 0.9003 * u - 0.008054 * u * u - 3.69e-4 * v * v - 16.52e-8 * v ** 4;
const koniecPn = (v: number): number => (Math.abs(v + 2) < 62 ? 100 : 100 - (Math.abs(v + 2) - 62) * 0.5);

/** Ściana dwustronna: dach widać z góry i od strony boiska. Inna barwa spodu leży kawałek niżej, żeby nie migotała. */
function obie(s: Siatka, p: readonly P3[], kolor: string, spod = kolor): void {
  const nizej = p.map((q): P3 => [q[0], q[1] - 0.3, q[2]]);
  // wierzch to ta strona, która patrzy w górę albo na zewnątrz stadionu
  const [a, b, c] = [p[0]!, p[1]!, p[2]!];
  const n: P3 = [
    (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
    (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
  ];
  const przod = n[1] * 60 + n[0] * a[0] + n[2] * a[2] >= 0;
  const r = [...p].reverse();
  s.sciana(przod ? p : r, kolor);
  const od = s.n.length;
  s.sciana(spod === kolor ? (przod ? r : p) : przod ? nizej.reverse() : nizej, spod);
  // membrana przepuszcza światło, więc jej spód jest jasny jak wierzch
  if (spod !== kolor) for (let i = od; i < s.n.length; i++) s.n[i] = -s.n[i]!;
}
/** Belka kratownicy: czworokątny pręt między dwoma punktami. */
function belka(s: Siatka, a: P3, b: P3, g = 0.5, kolor = STAL): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const l = Math.hypot(...d) || 1;
  const poziom = Math.hypot(d[0], d[2]);
  const w: P3 = poziom < 0.01 ? [1, 0, 0] : [d[2] / poziom, 0, -d[0] / poziom];
  const g2: P3 = [(w[1] * d[2] - w[2] * d[1]) / l, (w[2] * d[0] - w[0] * d[2]) / l, (w[0] * d[1] - w[1] * d[0]) / l];
  const rog = (q: P3, i: number, j: number): P3 => [
    q[0] + (w[0] * i + g2[0] * j) * (g / 2),
    q[1] + (w[1] * i + g2[1] * j) * (g / 2),
    q[2] + (w[2] * i + g2[2] * j) * (g / 2),
  ];
  const R = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  R.forEach(([i, j], k) => {
    const [m, n] = R[(k + 1) % 4]!;
    obie(s, [rog(a, i, j), rog(a, m, n), rog(b, m, n), rog(b, i, j)], kolor);
  });
}
/** Prostopadłościan w osiach stadionu. */
function skrzynia(s: Siatka, [u0, u1]: P2, [v0, v1]: P2, [y0, y1]: P2, kolor: string, wieko = kolor): void {
  const r = [
    [u0, v0],
    [u0, v1],
    [u1, v1],
    [u1, v0],
  ] as const;
  s.bryla(
    r.map(([u, v]) => pkt(u, v, y0)),
    r.map(([u, v]) => pkt(u, v, y1)),
    kolor,
    wieko,
  );
}

/** Żebra dachu: od brzegu do otworu. Boki są proste, na południowych rogach rozchodzą się wachlarzem. */
function zebra(): Array<readonly [P2, P2]> {
  const out: Array<readonly [P2, P2]> = [];
  const bok = (v: number): void => {
    for (let i = 0; i <= 24; i++) {
      const u = miedzy(POLNOC, OTWOR.u0, i / 24);
      out.push([
        [u, v * brzeg(u)],
        [u, v * OTWOR.v],
      ]);
    }
  };
  const rog = (v: number): void => {
    for (let i = 1; i < 14; i++) {
      const a = (i / 14) * (Math.PI / 2);
      let d = 0;
      while (OTWOR.v + d * Math.cos(a) < brzeg(OTWOR.u0 - d * Math.sin(a)) && d < 90) d += 0.1;
      out.push([
        [OTWOR.u0 - d * Math.sin(a), v * (OTWOR.v + d * Math.cos(a))],
        [OTWOR.u0, v * OTWOR.v],
      ]);
    }
  };
  bok(-1);
  rog(-1);
  for (let i = 0; i <= 14; i++) {
    const v = miedzy(-OTWOR.v, OTWOR.v, i / 14);
    out.push([
      [ZGIECIE - POLUDNIE * Math.sqrt(1 - (v / BOK) ** 2), v],
      [OTWOR.u0, v],
    ]);
  }
  const ile = out.length;
  rog(1);
  const druga = out.splice(ile).reverse();
  out.push(...druga);
  const przed = out.length;
  bok(1);
  out.push(...out.splice(przed).reverse());
  return out;
}

function zadaszenie(s: Siatka): void {
  const Z = zebra();
  const [W, D] = [4, 12];
  const wzdety = (k: number): number => 4 * (k / W) * (1 - k / W);
  for (let i = 0; i + 1 < Z.length; i++) {
    const [[a0, a1], [b0, b1]] = [Z[i]!, Z[i + 1]!];
    const punkt = (k: number, j: number): P3 => {
      const [q, t] = [k / W, (j / D) ** 1.6];
      const z: P2 = [miedzy(a0[0], b0[0], q), miedzy(a0[1], b0[1], q)];
      const w: P2 = [miedzy(a1[0], b1[0], q), miedzy(a1[1], b1[1], q)];
      const [u, v] = [miedzy(z[0], w[0], t), miedzy(z[1], w[1], t)];
      return pkt(u, v, dach(u, v) + 0.9 * wzdety(k) * (1 - 0.5 * t));
    };
    for (let k = 0; k < W; k++) {
      const kolor = k === 0 || k === W - 1 ? MEMBRANA2 : MEMBRANA;
      for (let j = 0; j < D; j++)
        obie(s, [punkt(k, j), punkt(k + 1, j), punkt(k + 1, j + 1), punkt(k, j + 1)], kolor, '#cfd2d0');
      // membrana schodzi z dachu na elewację i kończy się łukami nad promenadą
      const dol = (m: number): P3 => {
        const q = m / W;
        const [u, v] = [miedzy(a0[0], b0[0], q), miedzy(a0[1], b0[1], q)];
        const r = 1 + (0.6 + 0.7 * wzdety(m)) / 104;
        return pkt(u * (u < ZGIECIE ? r : 1), v * r, 9.5 + 2.6 * wzdety(m));
      };
      const pol = (m: number): P3 => {
        const [x, y] = [punkt(m, 0), dol(m)];
        const r = 1 + (0.5 + 0.35 * wzdety(m)) / 104;
        return [((x[0] + y[0]) / 2) * r, miedzy(y[1], x[1], 0.5), ((x[2] + y[2]) / 2) * r];
      };
      obie(s, [dol(k), dol(k + 1), pol(k + 1), pol(k)], kolor, '#c4c8c8');
      obie(s, [pol(k), pol(k + 1), punkt(k + 1, 0), punkt(k, 0)], kolor, '#c4c8c8');
    }
    // słup przy każdym żebrze, za membraną
    const [u, v] = [a0[0] * 0.96, a0[1] * 0.965];
    belka(s, pkt(u, v, 0), pkt(u, v, 15), 0.8, '#8f979b');
  }
  // pas dachu między otworem a trybuną północną
  const N = 20;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < 2; j++) {
      const q = (a: number, b: number): P3 => {
        const [v, u] = [miedzy(-OTWOR.v, OTWOR.v, a / N), miedzy(OTWOR.u1, POLNOC, b / 2)];
        return pkt(u, v, dach(u, v));
      };
      obie(s, [q(i, j), q(i, j + 1), q(i + 1, j + 1), q(i + 1, j)], i % 2 ? MEMBRANA : MEMBRANA2, '#cfd2d0');
    }
  // uskok nad dachem trybuny północnej: kratownica, za którą widać osłonę
  const M = 26;
  for (let i = 0; i < M; i++) {
    const [v0, v1] = [miedzy(-BOK, BOK, i / M), miedzy(-BOK, BOK, (i + 1) / M)];
    const [g0, g1] = [dach(POLNOC, v0), dach(POLNOC, v1)];
    const spod = (v: number): number => (Math.abs(v) < 90 ? dachPn(POLNOC, v) : 8);
    const [d0, d1] = [Math.min(spod(v0), g0), Math.min(spod(v1), g1)];
    obie(s, [pkt(POLNOC, v0, d0), pkt(POLNOC, v0, g0), pkt(POLNOC, v1, g1), pkt(POLNOC, v1, d1)], '#d3d7d7');
    belka(s, pkt(POLNOC + 0.6, v0, i % 2 ? d0 : g0), pkt(POLNOC + 0.6, v1, i % 2 ? g1 : d1), 0.6);
    belka(s, pkt(POLNOC + 0.6, v0, g0), pkt(POLNOC + 0.6, v1, g1), 0.9);
  }
}

/** Cztery wielkie kratownice wokół otworu, od południa z dodatkowym rusztem nad ruchomą częścią dachu. */
function kratownice(s: Siatka): void {
  const wys = (u: number, v: number): number => dach(Math.min(u, 50), Math.min(Math.abs(v) + 2, 90)) + 0.6;
  const pas = (punkt: (t: number, w: number) => P2, ile: number, g: number): void => {
    for (let i = 0; i < ile; i++) {
      const [a, b] = [i / ile, (i + 1) / ile];
      const q = (t: number, w: number, nizej: number): P3 => {
        const [u, v] = punkt(t, w);
        return pkt(u, v, wys(u, v) - nizej);
      };
      for (const w of [0, 1]) {
        belka(s, q(a, w, 0), q(b, w, 0), g);
        belka(s, q(a, w, 7), q(b, w, 7), g);
        belka(s, q(i % 2 ? a : b, w, 0), q(i % 2 ? b : a, w, 7), g * 0.6);
        belka(s, q(a, w, 0), q(a, w, 7), g * 0.5);
      }
      belka(s, q(a, 0, 0), q(b, 1, 0), g * 0.55);
      belka(s, q(a, 1, 0), q(b, 0, 0), g * 0.55);
      belka(s, q(a, 0, 0), q(a, 1, 0), g * 0.55);
    }
  };
  const { u0, u1, v } = OTWOR;
  for (const k of [-1, 1]) pas((t, w) => [miedzy(u0 + 19, u1, t), k * miedzy(v, v - 9, w)], 14, 0.9);
  pas((t, w) => [miedzy(u0 + 19, u0 + 10, w), miedzy(-v, v, t)], 10, 0.9);
  pas((t, w) => [miedzy(u0 + 10, u0, w), miedzy(-v, v, t)], 10, 0.7);
}

/** Trybuny wokół boiska. Każda ma swój przekrój: odległość od linii i wysokość początku i końca poziomu. */
function trybuny(s: Siatka): void {
  type Poziom = readonly [d0: number, y0: number, d1: number, y1: number];
  const BOCZNA: readonly Poziom[] = [
    [8, 1.4, 29, 12.5],
    [27, 16.5, 54, 33],
    [54, 33, 54, 33],
  ];
  const KOCIOL: readonly Poziom[] = [
    [8, 1.4, 23, 9.5],
    [21, 13, 34, 22],
    [32, 25, 48, 36],
  ];
  const PN: readonly Poziom[] = [
    [8, 1.4, 20, 7.5],
    [19, 11, 34, 20],
    [34, 20, 34, 20],
  ];
  const { u, v, a, b } = BOISKO;
  /** Stanowiska wokół boiska: punkt linii, kierunek na zewnątrz i udział każdego z przekrojów. */
  const S: Array<readonly [P2, P2, readonly [number, number, number]]> = [];
  const prosta = (p: P2, q: P2, n: P2, w: readonly [number, number, number], ile: number): void => {
    for (let i = 0; i <= ile; i++) S.push([[miedzy(p[0], q[0], i / ile), miedzy(p[1], q[1], i / ile)], n, w]);
  };
  const luk = (p: P2, od: number, z: readonly number[], na: readonly number[]): void => {
    for (let i = 1; i < 8; i++) {
      const [k, t] = [od + ((i / 8) * Math.PI) / 2, i / 8];
      const w = [0, 1, 2].map((j) => miedzy(z[j]!, na[j]!, t)) as [number, number, number];
      S.push([p, [Math.cos(k), Math.sin(k)], w]);
    }
  };
  // kolejno: północ, wschód, południe, zachód
  prosta([u + a, v - b], [u + a, v + b], [1, 0], [0, 0, 1], 6);
  luk([u + a, v + b], 0, [0, 0, 1], [1, 0, 0]);
  prosta([u + a, v + b], [u - a, v + b], [0, 1], [1, 0, 0], 9);
  luk([u - a, v + b], Math.PI / 2, [1, 0, 0], [0, 1, 0]);
  prosta([u - a, v + b], [u - a, v - b], [-1, 0], [0, 1, 0], 6);
  luk([u - a, v - b], Math.PI, [0, 1, 0], [1, 0, 0]);
  prosta([u - a, v - b], [u + a, v - b], [0, -1], [1, 0, 0], 9);
  luk([u + a, v - b], 1.5 * Math.PI, [1, 0, 0], [0, 0, 1]);
  const poziom = (w: readonly [number, number, number], k: number): number[] =>
    [0, 1, 2, 3].map((j) => w[0] * BOCZNA[k]![j]! + w[1] * KOCIOL[k]![j]! + w[2] * PN[k]![j]!);
  const q = (i: number, d: number, y: number): P3 => {
    const [p, n] = S[i % S.length]!;
    return pkt(p[0] + n[0] * d, p[1] + n[1] * d, y);
  };
  for (let i = 0; i < S.length; i++) {
    const [wa, wb] = [S[i]![2], S[(i + 1) % S.length]![2]];
    const murek = (da: number, db: number, y0: readonly P2[], kolor: string): void =>
      obie(s, [q(i, da, y0[0]![0]), q(i + 1, db, y0[1]![0]), q(i + 1, db, y0[1]![1]), q(i, da, y0[0]![1])], kolor);
    murek(
      8,
      8,
      [
        [0, 1.4],
        [0, 1.4],
      ],
      '#e9ebec',
    );
    for (let k = 0; k < 3; k++) {
      const [x, y] = [poziom(wa, k), poziom(wb, k)];
      const pas = (t: number, t1: number, g: number, g1: number, nad: number, kolor: string): void => {
        const r = (w: readonly number[], t_: number): P2 => [miedzy(w[0]!, w[2]!, t_), miedzy(w[1]!, w[3]!, t_) + nad];
        const m = (a_: P3, b_: P3, f: number): P3 => [
          miedzy(a_[0], b_[0], f),
          miedzy(a_[1], b_[1], f),
          miedzy(a_[2], b_[2], f),
        ];
        const [p0, p1, r0, r1] = [q(i, ...r(x, t)), q(i + 1, ...r(y, t)), q(i, ...r(x, t1)), q(i + 1, ...r(y, t1))];
        obie(s, [m(p0, p1, g), m(p0, p1, g1), m(r0, r1, g1), m(r0, r1, g)], kolor, '#70757a');
      };
      for (let j = 0; j < 4; j++)
        pas(j / 4, (j + 1) / 4, 0, 1, 0, ['#1f4f9e', '#23569f', '#1b4891', '#2a5dad'][(i + j) % 4]!);
      pas(0, 1, 0, 0.07, 0.12, '#c9ced2');
      // balustrada i zaplecze nad dolnym poziomem
      if (k)
        murek(
          x[0]!,
          y[0]!,
          [
            [x[1]! - 3, x[1]! + 0.9],
            [y[1]! - 3, y[1]! + 0.9],
          ],
          k === 1 ? '#dfe3e6' : '#c8cdd2',
        );
    }
  }
}

function murawa(s: Siatka): void {
  const { u, v, a, b } = BOISKO;
  const plama = (u0: number, u1: number, v0: number, v1: number, y: number, kolor: string): void =>
    s.sciana([pkt(u0, v0, y), pkt(u0, v1, y), pkt(u1, v1, y), pkt(u1, v0, y)], kolor);
  plama(u - a - 8, u + a + 8, v - b - 8, v + b + 8, 0.15, '#4e6f3c');
  for (let i = 0; i < 14; i++)
    plama(u - a + i * 7.5, u - a + (i + 1) * 7.5, v - b, v + b, 0.25, i % 2 ? '#3f8a3a' : '#4a9a43');
  const linia = (u0: number, u1: number, v0: number, v1: number): void =>
    plama(u + u0 - 0.1, u + u1 + 0.1, v + v0 - 0.1, v + v1 + 0.1, 0.35, '#f4f6f4');
  const ramka = (u0: number, u1: number, v0: number, v1: number): void => {
    linia(u0, u0, v0, v1);
    linia(u1, u1, v0, v1);
    linia(u0, u1, v0, v0);
    linia(u0, u1, v1, v1);
  };
  ramka(-a, a, -b, b);
  linia(0, 0, -b, b);
  for (const k of [-1, 1]) {
    ramka(Math.min(k * a, k * (a - 16.5)), Math.max(k * a, k * (a - 16.5)), -20.15, 20.15);
    ramka(Math.min(k * a, k * (a - 5.5)), Math.max(k * a, k * (a - 5.5)), -9.15, 9.15);
    const [g, z] = [u + k * a, 3.66];
    for (const w of [-z, z]) belka(s, pkt(g, v + w, 0.2), pkt(g, v + w, 2.7), 0.16, '#ffffff');
    belka(s, pkt(g, v - z, 2.7), pkt(g, v + z, 2.7), 0.16, '#ffffff');
  }
  for (let i = 0; i < 32; i++) {
    const r = (k: number, d: number): P3 =>
      pkt(u + Math.cos((k / 16) * Math.PI) * d, v + Math.sin((k / 16) * Math.PI) * d, 0.35);
    s.sciana([r(i, 9.05), r(i, 9.3), r(i + 1, 9.3), r(i + 1, 9.05)].reverse(), '#f4f6f4');
    s.sciana([r(i, 9.05), r(i, 9.3), r(i + 1, 9.3), r(i + 1, 9.05)], '#f4f6f4');
  }
}

/** Ściany pod membraną, promenada na wysokości 6,7 m ze schodami i trybuna północna z przeszkloną elewacją. */
function podstawa(s: Siatka): void {
  const Z = zebra().map(([z]) => z);
  const obok = ([u, v]: P2, d: number): P2 => {
    const k = u < ZGIECIE ? [(u - ZGIECIE) / POLUDNIE ** 2, v / BOK ** 2] : [0, Math.sign(v)];
    const l = Math.hypot(k[0]!, k[1]!) || 1;
    return [u + (k[0]! / l) * d, v + (k[1]! / l) * d];
  };
  const szeroko = (u: number): number => miedzy(4, 11, Math.max(0, Math.min(1, (u + 100) / 40)));
  for (let i = 0; i + 1 < Z.length; i++) {
    const [a, b] = [Z[i]!, Z[i + 1]!];
    const mur = (d: P2, y: P2, kolor: string): void => {
      const [p, q] = [obok(a, d[0]), obok(b, d[1])];
      obie(s, [pkt(...p, y[0]), pkt(...q, y[0]), pkt(...q, y[1]), pkt(...p, y[1])], kolor);
    };
    mur([-5, -5], [0, 15], i % 3 ? CIEMNY : '#566069');
    mur([-4.8, -4.8], [10.6, 11.2], '#cfd3d4');
    const [da, db] = [szeroko(a[0]), szeroko(b[0])];
    mur([da, db], [-1, 6.7], BETON);
    mur([da + 0.1, db + 0.1], [1.2, 5], i % 2 ? '#4a5055' : '#8d8b84');
    mur([da, db], [6.7, 7.8], '#c9cfd2');
    const r = [obok(a, -5), obok(b, -5), obok(b, db), obok(a, da)].map((p) => pkt(...p, 6.7));
    obie(s, r, '#bdb8ab');
  }
  // schody z promenady: od zachodu i od wschodu
  for (const k of [-1, 1])
    for (let i = 0; i < 16; i++) {
      const [v0, v1] = [k * (114 + i * 1.8), k * (114 + (i + 1) * 1.8)];
      skrzynia(
        s,
        [-76, -56],
        [Math.min(v0, v1), Math.max(v0, v1)],
        [-1, 6.7 * (1 - i / 16)],
        i % 2 ? '#b9b5aa' : '#cbc7bc',
      );
    }
  // kryte przejście z parkingu na promenadę trybuny północnej
  skrzynia(s, [71, 79], [-166, -102], [5.6, 6.6], '#b9b5aa');
  for (let i = 0; i < 8; i++) skrzynia(s, [74.4, 75.6], [-164 + i * 8, -163 + i * 8], [-1, 5.6], BETON);
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 6; j++) {
      const q = (m: number, k: number): P3 => {
        const kat = (k / 6) * Math.PI;
        return pkt(75 - Math.cos(kat) * 3.6, -166 + m * 4, 6.6 + Math.sin(kat) * 3.6);
      };
      obie(s, [q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)], (i + j) % 2 ? '#c9d4d9' : '#dbe3e6');
    }
  // trybuna północna
  const P = Array.from({ length: 20 }, (_, i) => miedzy(-92, 88, i / 19));
  const W = 4;
  for (let i = 0; i + 1 < P.length; i++) {
    const q = (k: number, j: number): P3 => {
      const v = miedzy(P[i]!, P[i + 1]!, k / W);
      const luk = 4 * (k / W) * (1 - k / W);
      const u = miedzy(miedzy(koniecPn(P[i]!), koniecPn(P[i + 1]!), k / W) + 2.2 * luk, 62, j / 8);
      return pkt(u, v, dachPn(u, v) + 1.3 * luk);
    };
    for (let k = 0; k < W; k++)
      for (let j = 0; j < 8; j++)
        obie(
          s,
          [q(k, j), q(k, j + 1), q(k + 1, j + 1), q(k + 1, j)],
          k === 0 || k === W - 1 ? '#dddeda' : MEMBRANA,
          '#c9cccb',
        );
    belka(s, q(0, 0), pkt(koniecPn(P[i]!) - 1, P[i]!, 0), 0.7, '#d4d8d9');
    const sciana = (d: number, y: P2, kolor: string): void => {
      const [a, b] = [koniecPn(P[i]!) - d, koniecPn(P[i + 1]!) - d];
      obie(s, [pkt(a, P[i]!, y[0]), pkt(a, P[i]!, y[1]), pkt(b, P[i + 1]!, y[1]), pkt(b, P[i + 1]!, y[0])], kolor);
    };
    const g = Math.min(dachPn(koniecPn(P[i]!) - 5, P[i]!), dachPn(koniecPn(P[i + 1]!) - 5, P[i + 1]!)) - 1;
    sciana(5, [0, g], '#6f8794');
    for (let y = 0; y < g; y += 4.2) sciana(4.7, [y, Math.min(g, y + 0.9)], '#dfe1de');
  }
  for (const [v, k] of [
    [-92, koniecPn(-92)],
    [88, koniecPn(88)],
  ] as const)
    obie(s, [pkt(62, v, 0), pkt(k - 5, v, 0), pkt(k - 5, v, dachPn(k - 5, v)), pkt(62, v, dachPn(62, v))], '#8b9aa2');
}

/** Ulice, parkingi, boiska, domy i drzewa do 340 m od stadionu. Brzeg przechodzi w barwę dalekiego terenu. */
function okolica(o: Okolica): Siatka {
  const s = new Siatka();
  const R = o.promien;
  const DAL = [0x62, 0x5b, 0x4f];
  const ku = (kolor: string, x: number, y: number): string => {
    const t = Math.max(0, Math.min(1, (Math.hypot(x, y) - R + 60) / 600));
    const c = [1, 3, 5].map((i) => Number.parseInt(kolor.slice(i, i + 2), 16));
    return `#${c
      .map((v, i) =>
        Math.round(miedzy(v, DAL[i]!, t))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  };
  // rozrzut bez losowania, żeby plik był zawsze taki sam
  const los = (a: number, b: number): number => {
    const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const wKole = (x: number, y: number): boolean => Math.hypot(x, y) < R;
  const drzewo = (x: number, y: number, h: number): void => {
    const [r, n] = [h * (0.32 + 0.08 * los(x, y)), 6];
    const kolor = ['#4b6b33', '#57783a', '#42602f', '#628243'][Math.floor(los(y, x) * 4)]!;
    const pas = (r0: number, y0: number, r1: number, y1: number, k: string): void => {
      for (let i = 0; i < n; i++) {
        const q = (j: number, rr: number, yy: number): P3 => {
          const kat = ((j + los(x, 3)) / n) * 2 * Math.PI;
          return [x + Math.cos(kat) * rr, yy, -(y + Math.sin(kat) * rr)];
        };
        s.sciana([q(i, r0, y0), q(i + 1, r0, y0), q(i + 1, r1, y1), q(i, r1, y1)], k);
      }
    };
    pas(r * 0.5, h * 0.18, r, h * 0.45, '#37502a');
    pas(r, h * 0.45, r * 0.75, h * 0.8, kolor);
    pas(r * 0.75, h * 0.8, 0.05, h, kolor);
  };
  // pierścień dookoła: łagodne przejście w daleki teren, który poza mapą toru ma jedną barwę
  for (let k = 0; k < 7; k++)
    for (let i = 0; i < 64; i++) {
      const q = (m: number, j: number): P3 => {
        const [d, kat] = [R - 14 + 90 * m, (j / 64) * 2 * Math.PI];
        return [Math.cos(kat) * d, -0.1 - 0.05 * m, -Math.sin(kat) * d];
      };
      s.sciana([q(k, i), q(k + 1, i), q(k + 1, i + 1), q(k, i + 1)], ku('#7d8258', R + 90 * k + 30, 0));
    }
  const K = o.krok;
  o.siatka.forEach((wiersz, i) => {
    let j = 0;
    const y = R - K * i;
    for (const [, ile, klasa] of wiersz.matchAll(/(\d+)([a-z])/g)) {
      for (let k = Number(ile); k > 0;) {
        // dłuższe pasy dzielą się co 7 pól, żeby odcień mógł się zmieniać
        const w = Math.min(k, 7 - (j % 7));
        const [x0, x1] = [-R + K * j, -R + K * (j + w)];
        const [x, yy] = [(x0 + x1) / 2, y - K / 2];
        if (wKole(x, yy)) {
          const t = Math.floor(los(j, i) * 3);
          const kolor = {
            g: ['#74834f', '#768551', '#728150'],
            h: ['#a39c91', '#a59e93', '#a19a8f'],
            l: ['#56693d', '#586b3e', '#54673b'],
          }[klasa as 'g' | 'h' | 'l'][t]!;
          s.sciana(
            [
              [x0, 0, -(y - K)],
              [x1, 0, -(y - K)],
              [x1, 0, -y],
              [x0, 0, -y],
            ],
            ku(kolor, x, yy),
          );
        }
        if (klasa === 'l')
          for (let m = 0; m < w; m++) {
            const [tx, ty] = [x0 + K * (m + los(m, i)), y - K * los(i, m + j)];
            if ((j + m + i) % 3 === 0 && Math.hypot(tx, ty) < R - 8) drzewo(tx, ty, 8 + 7 * los(tx, ty));
          }
        j += w;
        k -= w;
      }
    }
  });
  const wstega = (l: readonly P2[], sz: number, y: number, kolor: string): void => {
    const bok = l.map((_, i): P2 => {
      const [a, b] = [l[Math.max(0, i - 1)]!, l[Math.min(l.length - 1, i + 1)]!];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(-(b[1] - a[1]) / d) * (sz / 2), ((b[0] - a[0]) / d) * (sz / 2)];
    });
    for (let i = 0; i + 1 < l.length; i++) {
      const q = (j: number, z: number): P3 => [l[j]![0] + bok[j]![0] * z, y, -(l[j]![1] + bok[j]![1] * z)];
      s.sciana([q(i, -1), q(i + 1, -1), q(i + 1, 1), q(i, 1)], ku(kolor, ...l[i]!));
    }
  };
  for (const r of o.parkingi) s.taras(r, 0.15, '#8f8c86');
  for (const r of o.boiska) {
    s.taras(r, 0.2, '#5d8a45');
    wstega([...r, r[0]!], 0.3, 0.45, '#e8ebe6');
  }
  for (const [klasa, sz, l] of o.drogi) {
    const pieszo = ['footway', 'path', 'cycleway'].includes(klasa);
    if (klasa === 'tram') wstega(l, 2.6, 0.5, '#8b8378');
    else wstega(l, sz, pieszo ? 0.3 : 0.4, klasa === 'cycleway' ? '#a8695a' : pieszo ? '#b7b0a3' : '#5f6164');
    if (klasa === 'tertiary') wstega(l, 0.25, 0.6, '#e6e6e0');
  }
  o.domy.forEach(([h, r], i) => {
    const sciana = ['#d9d0bd', '#cfc4b2', '#e0dbd0', '#c9bda8', '#d6c9b8'][i % 5]!;
    const wys = Math.max(3, h);
    s.budynek(r, [-0.5, wys], sciana, ['#6d6a66', '#8b5a48', '#77746f', '#94614d'][(i * 7) % 4]!, (p, L) => {
      if (L < 3.5) return;
      const ile = Math.floor(L / 3.2);
      for (let y = 1; y + 1.5 < wys; y += 3)
        for (let k = 0; k < ile; k++) {
          const u = ((k + 0.5) * L) / ile;
          p(u - 0.6, u + 0.6, y, y + 1.4, 0.06, '#47535c');
        }
    });
  });
  // auta na parkingach: rzędy co 2,7 m wzdłuż dłuższego boku, część miejsc wolna
  o.parkingi.forEach((r, n) => {
    const [a, b] = r
      .map((p, i) => [p, r[(i + 1) % r.length]!] as const)
      .sort(([p, q], [t, w]) => Math.hypot(w[0] - t[0], w[1] - t[1]) - Math.hypot(q[0] - p[0], q[1] - p[1]))[0]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 20) return;
    const [ex, ey] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const wPolu = (x: number, y: number): boolean => {
      let w = false;
      r.forEach(([ax, ay], i) => {
        const [bx, by] = r[(i + 1) % r.length]!;
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) w = !w;
      });
      return w;
    };
    for (let u = 4; u < L - 3; u += 2.7)
      for (let w = -60; w <= 60; w += 8.5) {
        if (los(u + n, w) > 0.45) continue;
        const [x, y] = [a[0] + ex * u - ey * w, a[1] + ey * u + ex * w];
        if (!wPolu(x, y)) continue;
        const q = (i: number, j: number, h: number): P3 => [x + ex * i - ey * j, h, -(y + ey * i + ex * j)];
        const pudlo = (i: number, j: number, j1: number, h: P2, k: string): void =>
          s.bryla(
            [q(-i, j, h[0]), q(i, j, h[0]), q(i, j1, h[0]), q(-i, j1, h[0])],
            [q(-i, j, h[1]), q(i, j, h[1]), q(i, j1, h[1]), q(-i, j1, h[1])],
            k,
          );
        pudlo(
          0.9,
          -2.2,
          2.2,
          [0.4, 1.05],
          ['#d8dadb', '#2c3136', '#8b9196', '#7d2a2a', '#2f4a6d'][Math.floor(los(w, u) * 5)]!,
        );
        pudlo(0.75, -1.2, 1.3, [1.05, 1.6], '#2b3238');
      }
  });
  return s;
}

/** Zapisuje dwa modele: sam stadion, który jest na liście miejsc, i jego okolicę jako tło. */
export function stadion(o: Okolica, zapisz: Zapisz): void {
  const s = new Siatka();
  murawa(s);
  trybuny(s);
  podstawa(s);
  zadaszenie(s);
  kratownice(s);
  zapisz('stadion-bulgarska', 'Stadion Miejski przy Bułgarskiej', s, o.e, o.n, [], 1);
  zapisz('stadion-okolica', 'Okolica stadionu', okolica(o), o.e, o.n, [], 1);
}
