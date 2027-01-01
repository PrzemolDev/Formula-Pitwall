/**
 * Klocki do modeli miejskich gmachów: budynek na obrysie z mapy z elewacją podzieloną na pola, pochyły dach wzdłuż
 * okapu, kolumny, portyki, kopuły i wieże. Korzystają z nich modele znanych miejsc w Poznaniu.
 */
import { okienkoZLukiem, okna, SZYBA, wzdluz } from './bryly.ts';
import { lewoskretny, type P2, type P3, type Plat, type Siatka } from './glb.ts';

export interface Elewacja {
  /** Wysokość okapu oraz okna kolejnych pięter: dół i wysokość (m). */
  readonly h: number;
  readonly pietra: ReadonlyArray<readonly [number, number]>;
  /** Szerokość jednego pola i okna (m). */
  readonly pole: number;
  readonly okno?: number;
  readonly tynk: string;
  readonly detal: string;
  readonly szyba?: string;
  readonly parter?: 'bonie' | 'arkady' | 'witryny';
  readonly wysParteru?: number;
  /** Pilastry między polami: od-do w górę. */
  readonly pilastry?: readonly [number, number];
  /** Piętro z naczółkami nad oknami i piętra z oknami zamkniętymi łukiem. */
  readonly naczolki?: number;
  readonly luki?: readonly number[];
  readonly attyka?: number;
}
export interface Dach {
  readonly kolor: string;
  /** Jak głęboko i jak wysoko wchodzi połać. Bez niej dach jest płaski. */
  readonly polac?: readonly [number, number];
}
/** Azymut ściany: stopnie od północy zgodnie z zegarem, w stronę, w którą ściana patrzy. */
export const azymut = (a: P2, b: P2): number => ((Math.atan2(b[1] - a[1], -(b[0] - a[0])) * 180) / Math.PI + 360) % 360;
const roznica = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

/** Najdłuższa ściana zwrócona w danym kierunku razem z układem: u wzdłuż niej, v w głąb budynku. */
export function sciana(r: readonly P2[], az: number): ReturnType<typeof wzdluz> & { L: number } {
  const k = lewoskretny(r);
  let [a, b, L]: [P2, P2, number] = [k[0]!, k[1]!, 0];
  k.forEach((p, i) => {
    const q = k[(i + 1) % k.length]!;
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d > L && roznica(azymut(p, q), az) < 14) [a, b, L] = [p, q, d];
  });
  return { ...wzdluz(a, b), L };
}

/** Obrys cofnięty do środka o podaną odległość. */
export function cofniety(obrys: readonly P2[], d: number): P2[] {
  const r = lewoskretny(obrys);
  return r.map((p, i) => {
    const [a, b] = [r[(i + r.length - 1) % r.length]!, r[(i + 1) % r.length]!];
    const n = (s: P2, t: P2): P2 => {
      const l = Math.hypot(t[0] - s[0], t[1] - s[1]) || 1;
      return [-(t[1] - s[1]) / l, (t[0] - s[0]) / l];
    };
    const [n1, n2] = [n(a, p), n(p, b)];
    const k = Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + ((n1[0] + n2[0]) * d) / k, p[1] + ((n1[1] + n2[1]) * d) / k];
  });
}

/** Rysuje elewację na jednej ścianie. */
export function elewacja(p: Plat, L: number, e: Elewacja): void {
  const par = e.wysParteru ?? 0;
  const szyba = e.szyba ?? SZYBA;
  p(0, L, -3, 0.7, 0.1, e.detal);
  p(0, L, e.h - 0.55, e.h, 0.45, e.detal);
  p(0, L, e.h - 0.95, e.h - 0.7, 0.2, e.detal);
  if (par) p(0, L, par, par + 0.3, 0.22, e.detal);
  if (e.attyka) p(0, L, e.h, e.h + e.attyka, 0.05, e.detal);
  if (L < 1.8) return;
  const n = Math.max(1, Math.round(L / e.pole));
  const w = L / n;
  const o = Math.min(e.okno ?? w * 0.42, w * 0.8);
  if (e.parter === 'bonie') for (let y = 1.1; y < par - 0.2; y += 0.62) p(0, L, y, y + 0.07, 0.03, e.detal);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) * w;
    if (e.parter === 'arkady') okienkoZLukiem(p, u, w * 0.66, 0, par - 0.5 - w * 0.33, 0.06, '#3a3733');
    else if (e.parter === 'witryny') p(u - w * 0.38, u + w * 0.38, 0.4, par - 0.7, 0.06, szyba);
    else if (par) okienkoZLukiem(p, u, o, 1.1, par - 1.1 - o / 2, 0.06, szyba);
    e.pietra.forEach(([y, g], k) => {
      if (e.luki?.includes(k)) {
        okienkoZLukiem(p, u, o + 0.5, y - 0.15, y + g - o / 2, 0.05, e.detal);
        okienkoZLukiem(p, u, o, y, y + g - o / 2, 0.09, szyba);
      } else {
        p(u - o / 2 - 0.2, u + o / 2 + 0.2, y - 0.2, y + g + 0.2, 0.05, e.detal);
        p(u - o / 2, u + o / 2, y, y + g, 0.09, szyba);
      }
      p(u - 0.04, u + 0.04, y, y + g, 0.12, e.detal);
      p(u - o / 2, u + o / 2, y + g * 0.66, y + g * 0.66 + 0.07, 0.12, e.detal);
      if (e.naczolki === k)
        for (let j = 0; j < 3; j++) {
          const s = (o / 2 + 0.45) * (1 - j * 0.33);
          p(u - s, u + s, y + g + 0.35 + j * 0.2, y + g + 0.55 + j * 0.2, 0.22 - j * 0.03, e.detal);
        }
    });
    if (e.pilastry) p(i * w - 0.28, i * w + 0.28, e.pilastry[0], e.pilastry[1], 0.16, e.detal);
  }
  if (e.pilastry) p(L - 0.28, L, e.pilastry[0], e.pilastry[1], 0.16, e.detal);
}

/** Gmach na obrysie: ściany, elewacja na każdej z nich i dach. `inaczej` przejmuje ściany, dla których zwróci prawdę. */
export function gmach(
  s: Siatka,
  obrys: readonly P2[],
  e: Elewacja,
  d: Dach,
  inaczej?: (p: Plat, L: number, az: number) => boolean,
  dol = -3,
): void {
  const r = lewoskretny(obrys);
  s.budynek(r, [dol, e.h], e.tynk, d.polac || e.attyka ? null : d.kolor, (p, L, i) => {
    if (!inaczej?.(p, L, azymut(r[i]!, r[(i + 1) % r.length]!))) elewacja(p, L, e);
  });
  if (e.attyka) s.taras(r, e.h, d.kolor);
  if (d.polac) polac(s, r, e.h, d.polac, d.kolor);
}
/** Pochyłe połacie od okapu do środka i płaski wierzch. */
export function polac(s: Siatka, r: readonly P2[], y: number, [w, h]: readonly [number, number], kolor: string): void {
  const okap = cofniety(r, -0.45);
  const g = cofniety(r, w);
  const q = ([a, b]: P2, v: number): P3 => [a, v, -b];
  okap.forEach((a, i) => {
    const j = (i + 1) % okap.length;
    s.sciana([q(a, y), q(okap[j]!, y), q(g[j]!, y + h), q(g[i]!, y + h)], kolor);
  });
  s.taras(g, y + h, kolor);
}

/** Wielokąt foremny: środek, promień, liczba rogów i obrót (stopnie). */
export const foremny = (x: number, y: number, r: number, n: number, obrot = 0): P2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (obrot * Math.PI) / 180;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
/** Bryła obrotowa z kolejnych pierścieni [promień, wysokość]: kopuły, hełmy, kule i iglice. */
export function toczony(
  s: Siatka,
  [x, y]: P2,
  profil: ReadonlyArray<readonly [number, number]>,
  n: number,
  kolor: string | ((pas: number) => string),
  obrot = 0,
): void {
  for (let k = 0; k + 1 < profil.length; k++) {
    const [[r0, h0], [r1, h1]] = [profil[k]!, profil[k + 1]!];
    const [a, b] = [foremny(x, y, Math.max(r0, 0.001), n, obrot), foremny(x, y, Math.max(r1, 0.001), n, obrot)];
    const barwa = typeof kolor === 'string' ? kolor : kolor(k);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const q = (p: P2, v: number): P3 => [p[0], v, -p[1]];
      if (r1 > 0.01) s.trojkat(q(a[i]!, h0), q(b[j]!, h1), q(b[i]!, h1), barwa);
      if (r0 > 0.01) s.trojkat(q(a[i]!, h0), q(a[j]!, h0), q(b[j]!, h1), barwa);
    }
  }
}
/** Kolumna z bazą i głowicą. */
export function kolumna(s: Siatka, [x, y]: P2, r: number, y0: number, y1: number, kolor: string): void {
  s.budynek(foremny(x, y, r * 1.55, 4, 45), [y0, y0 + r * 0.9], kolor, kolor);
  toczony(
    s,
    [x, y],
    [
      [r, y0 + r * 0.9],
      [r, y0 + (y1 - y0) * 0.4],
      [r * 0.84, y1 - r * 1.3],
      [r * 1.35, y1 - r * 0.5],
    ],
    8,
    kolor,
  );
  s.budynek(foremny(x, y, r * 1.75, 4, 45), [y1 - r * 0.5, y1], kolor, null);
}
type Uklad = ReturnType<typeof wzdluz>;
/** Trójkątny szczyt przed ścianą: od u0 do u1, wysunięty do v (ujemne v jest przed ścianą). */
export function tympanon(
  s: Siatka,
  f: Uklad,
  [u0, u1]: readonly [number, number],
  [v0, v1]: readonly [number, number],
  y: number,
  h: number,
  kolor: string,
  dach: string,
): void {
  const q = (u: number, v: number, w: number): P3 => {
    const [a, b] = f.p(u, v);
    return [a, w, -b];
  };
  const m = (u0 + u1) / 2;
  s.sciana([q(u0, v0, y), q(u1, v0, y), q(m, v0, y + h)], kolor);
  s.sciana([q(u1, v1, y), q(u0, v1, y), q(m, v1, y + h)], kolor);
  s.sciana([q(u1, v0, y), q(u1, v1, y), q(m, v1, y + h), q(m, v0, y + h)], dach);
  s.sciana([q(u0, v1, y), q(u0, v0, y), q(m, v0, y + h), q(m, v1, y + h)], dach);
}
/** Portyk: rząd kolumn, belkowanie i szczyt. */
export function portyk(
  s: Siatka,
  f: Uklad,
  [u0, u1]: readonly [number, number],
  ile: number,
  glebokosc: number,
  [y0, y1]: readonly [number, number],
  r: number,
  szczyt: number,
  kolor: string,
  dach: string,
): void {
  for (let i = 0; i < ile; i++)
    kolumna(s, f.p(u0 + r * 1.3 + ((u1 - u0 - r * 2.6) * i) / (ile - 1), -glebokosc + r * 1.4), r, y0, y1, kolor);
  s.budynek(f.prost(u0, u1, -glebokosc, 0.5), [-3, y0], kolor, kolor);
  s.budynek(f.prost(u0 - 0.2, u1 + 0.2, -glebokosc, 0.5), [y1, y1 + r * 2.4], kolor, kolor, (p, L) =>
    p(0, L, y1 + r * 1.9, y1 + r * 2.4, 0.25, kolor),
  );
  if (szczyt) tympanon(s, f, [u0 - 0.5, u1 + 0.5], [-glebokosc - 0.3, 3], y1 + r * 2.4, szczyt, kolor, dach);
}
/** Wieża o rzucie foremnym: trzon z oknami w pasach i gzymsem. */
export function trzon(
  s: Siatka,
  obrys: readonly P2[],
  [y0, y1]: readonly [number, number],
  kolor: string,
  detal: string,
  okien: ReadonlyArray<readonly [number, number, number]> = [],
): void {
  s.budynek(obrys, [y0, y1], kolor, kolor, (p, L) => {
    p(0, L, y1 - 0.5, y1, 0.35, detal);
    for (const [y, g, w] of okien) {
      okienkoZLukiem(p, L / 2, w + 0.5, y - 0.2, y + g, 0.05, detal);
      okienkoZLukiem(p, L / 2, w, y, y + g, 0.09, SZYBA);
    }
  });
}
/** Szklany wieżowiec: ciemna szyba, jasne pasy stropów i słupki. */
export function szklany(
  s: Siatka,
  obrys: readonly P2[],
  [y0, y1]: readonly [number, number],
  szklo: string,
  pas: string,
  pietro = 3.6,
  slupki = 3,
): void {
  s.budynek(obrys, [y0, y1], szklo, '#6d7276', (p, L) => {
    for (let y = y0 + pietro; y < y1; y += pietro) p(0, L, y - 0.5, y, 0.06, pas);
    if (slupki && L > 4) okna(p, L, slupki, 0.06, y0, y1, pas);
    p(0, L, y1 - 0.8, y1 + 0.6, 0.15, pas);
  });
}
