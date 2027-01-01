/**
 * Fronty kamienic: ściana z oknami w ramach, gzymsami i ozdobnym szczytem, stawiana tuż przed domem z mapy. Bryła i dach
 * zostają z mapy oraz z modelu powierzchni, a stąd pochodzi to, co widać z ulicy.
 */
import { okienkoZLukiem, okno, osie, type wzdluz } from './bryly.ts';
import type { P2, P3, Plat, Siatka } from './glb.ts';

type Uklad = ReturnType<typeof wzdluz>;
/** Zarysy szczytów: połowa szerokości i wysokość jako ułamki, od okapu do wierzchołka. */
const ZARYSY = {
  trojkatny: [
    [1, 0],
    [0, 1],
  ],
  falisty: [
    [1, 0],
    [0.97, 0.1],
    [0.8, 0.2],
    [0.64, 0.34],
    [0.56, 0.5],
    [0.55, 0.72],
    [0.63, 0.72],
    [0, 1],
  ],
  okragly: [
    [1, 0],
    [0.97, 0.12],
    [0.8, 0.2],
    [0.64, 0.36],
    [0.58, 0.55],
    [0.57, 0.68],
    [0.42, 0.72],
    [0.4, 0.82],
    [0.27, 0.95],
    [0, 1],
  ],
  // niski pas z oknami na całą szerokość, a nad jego środkiem mały szczyt z naczółkiem
  attyka: [
    [1, 0],
    [1, 0.48],
    [0.52, 0.48],
    [0.48, 0.6],
    [0.28, 0.66],
    [0.27, 0.86],
    [0.34, 0.86],
    [0, 1],
  ],
  // wąska ściana strychu na całą szerokość, zamknięta trójkątnym naczółkiem
  naczolek: [
    [1, 0],
    [1, 0.55],
    [0, 1],
  ],
  prosty: [
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  schodkowy: [
    [1, 0],
    [1, 0.2],
    [0.76, 0.2],
    [0.76, 0.42],
    [0.52, 0.42],
    [0.52, 0.64],
    [0.28, 0.64],
    [0.28, 0.9],
    [0, 1],
  ],
} as const satisfies Record<string, readonly P2[]>;
export interface Front {
  readonly tynk: string;
  readonly detal: string;
  /** Barwa parteru, gdy jest inna niż piętra. */
  readonly parter?: string;
  /** Wysokość gzymsu nad chodnikiem i liczba osi okien. */
  readonly okap: number;
  readonly osie: number;
  /** Dół i wysokość okien kolejnych pięter; bez nich dwa piętra i strych w zwykłym podziale. */
  readonly pietra?: ReadonlyArray<readonly [number, number]>;
  readonly pilastry?: boolean;
  /** Arkady albo zwykłe łukowe wejścia w parterze. */
  readonly arkady?: boolean;
  readonly szczyt?: keyof typeof ZARYSY;
  readonly wysSzczytu?: number;
  /** Ile okien mieści się w szczycie. */
  readonly oknaSzczytu?: number;
  /** Barwa malowanych pasów między piętrami. */
  readonly pasy?: string;
}

/** Ozdobny szczyt: płaska tarcza o podanym zarysie z jasną nakrywą na krawędzi. */
export function szczyt(
  s: Siatka,
  f: Uklad,
  [u, pol, v]: readonly [number, number, number],
  [y, h]: readonly [number, number],
  rodzaj: keyof typeof ZARYSY,
  tynk: string,
  detal: string,
): void {
  const q = (a: number, k: number, z: number): P3 => {
    const [e, n] = f.p(a, k);
    return [e, z, -n];
  };
  const r = ZARYSY[rodzaj].map(([b, t]) => [b * pol, y + t * h] as const);
  for (let i = 0; i + 1 < r.length; i++) {
    const [[b0, y0], [b1, y1]] = [r[i]!, r[i + 1]!];
    if (y1 > y0) {
      s.sciana([q(u - b0, v, y0), q(u + b0, v, y0), q(u + b1, v, y1), q(u - b1, v, y1)], tynk);
      s.sciana([q(u + b0, v + 0.5, y0), q(u - b0, v + 0.5, y0), q(u - b1, v + 0.5, y1), q(u + b1, v + 0.5, y1)], tynk);
    }
    // nakrywa: wierzch i lico, po obu stronach osi
    const d = Math.hypot(b1 - b0, y1 - y0) || 1;
    const [nb, ny] = [(y1 - y0) / d, (b0 - b1) / d];
    const g = 0.24;
    for (const m of [-1, 1]) {
      const p = (b: number, z: number, k: number): P3 => q(u + m * b, k, z);
      const [a0, a1, c0, c1]: readonly (readonly [number, number])[] = [
        [b0 + nb * 0.08, y0 + ny * 0.08],
        [b1 + nb * 0.08, y1 + ny * 0.08],
        [b0 - nb * g, y0 - ny * g],
        [b1 - nb * g, y1 - ny * g],
      ] as const;
      const lico = [p(...c0!, v - 0.14), p(...a0!, v - 0.14), p(...a1!, v - 0.14), p(...c1!, v - 0.14)];
      const wierzch = [p(...a0!, v - 0.14), p(...a0!, v + 0.6), p(...a1!, v + 0.6), p(...a1!, v - 0.14)];
      for (const t of [lico, wierzch]) s.sciana(m > 0 ? t : [...t].reverse(), detal);
    }
  }
}

/** Front kamienicy między u0 i u1 na ścianie opisanej układem `f`. Wysokości liczą się od poziomu `y`. */
export function kamienica(s: Siatka, f: Uklad, [u0, u1]: P2, y: number, k: Front): void {
  const L = u1 - u0;
  const par = Math.min(4.2, k.okap * 0.31);
  const pole = (k.okap - par) / 2;
  const pietra = k.pietra ?? [
    [par + pole * 0.26, pole * 0.52],
    [par + pole * 1.22, pole * 0.46],
  ];
  const w = L / k.osie;
  const o = Math.min(1.25, w * 0.5);
  s.budynek(f.prost(u0, u1, -0.35, 0.3), [y - 3, y + k.okap], k.tynk, k.detal, (p0, _, nr) => {
    if (nr) return;
    const p: Plat = (a, b, c, d, przed, barwa) => p0(a, b, y + c, y + d, przed, barwa);
    if (k.parter) p(0, L, -3, par, 0.02, k.parter);
    if (k.pasy) p(0, L, pietra[0]![0] + pietra[0]![1] + 0.35, pietra[1]![0] - 0.3, 0.02, k.pasy);
    p(0, L, -3, 0.6, 0.07, '#8d877b');
    p(0, L, par, par + 0.28, 0.2, k.detal);
    p(0, L, k.okap - 0.35, k.okap, 0.42, k.detal);
    p(0, L, k.okap - 0.75, k.okap - 0.5, 0.18, k.detal);
    const wejscia = k.arkady ? Math.max(2, Math.round(L / 2.9)) : Math.max(2, Math.round(L / 2.5));
    osie(0, L, wejscia, (u, i) => {
      const b = k.arkady ? (L / wejscia) * 0.68 : i ? 1.3 : 1.5;
      const gora = Math.min(par - 0.5 - b / 2, 2.6);
      okienkoZLukiem(p, u, b + 0.4, 0, gora + 0.1, 0.06, k.detal);
      okienkoZLukiem(p, u, b, k.arkady || !i ? 0 : 0.9, gora, 0.1, k.arkady ? '#35302b' : i ? '#39444b' : '#4a3424');
    });
    for (const [d, g] of pietra)
      osie(0, L, k.osie, (u) => {
        okno(p, u, o, d, d + g, k.detal);
        p(u - o / 2 - 0.3, u + o / 2 + 0.3, d + g + 0.3, d + g + 0.45, 0.2, k.detal);
      });
    if (k.pilastry)
      for (let i = 0; i <= k.osie; i++) {
        const u = Math.min(L - 0.24, Math.max(0.24, i * w));
        p(u - 0.24, u + 0.24, par + 0.28, k.okap - 0.75, 0.13, k.detal);
        p(u - 0.34, u + 0.34, k.okap - 1.25, k.okap - 0.75, 0.2, k.detal);
      }
  });
  if (!k.szczyt) return;
  const h = k.wysSzczytu ?? 4;
  const u = (u0 + u1) / 2;
  szczyt(s, f, [u, L / 2 - 0.1, -0.35], [y + k.okap, h], k.szczyt, k.tynk, k.detal);
  const ile = k.oknaSzczytu ?? 1;
  if (!ile) return;
  const szeroki = k.szczyt === 'attyka' || k.szczyt === 'naczolek' || k.szczyt === 'prosty';
  const pas = szeroki ? L * 0.8 : Math.min(L * 0.44, ile * 1.9);
  const g = szeroki ? Math.min(1.5, h * (k.szczyt === 'prosty' ? 0.5 : 0.28)) : Math.min(1.5, h * 0.34);
  s.budynek(
    f.prost(u - pas / 2, u + pas / 2, -0.35, -0.34),
    [y + k.okap, y + k.okap + 0.01],
    k.detal,
    null,
    (p, l, nr) => {
      if (!nr)
        osie(0, l, ile, (a) =>
          okno(p, a, Math.min(0.95, o), y + k.okap + h * 0.12, y + k.okap + h * 0.12 + g, k.detal),
        );
    },
  );
}
