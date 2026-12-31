/** Wspólne klocki do budowania modeli prawdziwych budynków: łuki, rzędy okien, okrągłe otwory, dachy i zapis pliku. */
import { writeFileSync } from 'node:fs';
import { zPL1992 } from '../rdzen/uklad.ts';
import { type P2, type P3, type Plat, Siatka } from './glb.ts';

export const luk = (x: number, y: number, r: number, od: number, po: number, n: number): P2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = ((od + ((po - od) * i) / n) * Math.PI) / 180;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
export const los = (ziarno: number): (() => number) => {
  let s = ziarno;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
export const SZYBA = '#33424d';
export const JASNA_SZYBA = '#7f9fb0';

/** Równy rząd okien: szerokość pola, udział szyby i wysokość od-do. */
export function okna(
  p: Plat,
  L: number,
  pole: number,
  szyba: number,
  y0: number,
  y1: number,
  kolor = SZYBA,
  rama = '',
): void {
  const n = Math.max(1, Math.round(L / pole));
  const w = L / n;
  if (w < 1.2) return;
  for (let i = 0; i < n; i++) {
    const [a, b] = [(i + 0.5 - szyba / 2) * w, (i + 0.5 + szyba / 2) * w];
    if (rama) p(a - 0.18, b + 0.18, y0 - 0.2, y1 + 0.18, 0.05, rama);
    p(a, b, y0, y1, 0.09, kolor);
  }
}
export const murek = (s: Siatka, r: readonly P2[], y: number, h: number, kolor: string): void => {
  s.budynek(r, [y - 0.05, y + h], kolor, null);
  // wewnętrzna strona murka: ta sama ściana oglądana od środka
  s.budynek(r, [y, y + h], kolor, null, (p, L) => p(L, 0, y, y + h, -0.25, kolor));
};
/** Łuk nad cięciwą od a do b, wypukły w prawo (patrząc od a do b) o podaną strzałkę (m). */
export function wypukly(a: P2, b: P2, strzalka: number, n: number): P2[] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const L = Math.hypot(dx, dy);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const w = strzalka * 4 * t * (1 - t);
    return [a[0] + dx * t + (dy / L) * w, a[1] + dy * t - (dx / L) * w] as const;
  });
}
/** Okrągły otwór albo tarcza: ośmiokąt złożony z trzech prostokątów. */
export function krag(p: Plat, u: number, y: number, r: number, przed: number, kolor: string): void {
  const k = r * 0.42;
  p(u - r, u + r, y - k, y + k, przed, kolor);
  p(u - r * 0.74, u + r * 0.74, y - r * 0.74, y + r * 0.74, przed + 0.002, kolor);
  p(u - k, u + k, y - r, y + r, przed + 0.004, kolor);
}
/** Okno zamknięte łukiem: prostokąt i trzy coraz węższe pasy nad nim. */
export function okienkoZLukiem(
  p: Plat,
  u: number,
  w: number,
  y0: number,
  y1: number,
  przed: number,
  kolor: string,
): void {
  p(u - w / 2, u + w / 2, y0, y1, przed, kolor);
  for (let i = 0; i < 4; i++) {
    const [c, d] = [i / 4, (i + 1) / 4];
    const s = Math.sqrt(1 - ((c + d) / 2) ** 2);
    p(u - (w / 2) * s, u + (w / 2) * s, y1 + (c * w) / 2, y1 + (d * w) / 2, przed, kolor);
  }
}
/** Układ wzdłuż budynku: u od punktu a w stronę b, v w lewo od tego kierunku. */
export function wzdluz(
  a: P2,
  b: P2,
): { p: (u: number, v: number) => P2; prost: (u0: number, u1: number, v0: number, v1: number) => P2[] } {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [x, y] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const p = (u: number, v: number): P2 => [a[0] + x * u - y * v, a[1] + y * u + x * v];
  return { p, prost: (u0, u1, v0, v1) => [p(u0, v0), p(u1, v0), p(u1, v1), p(u0, v1)] };
}
/** Dach czterospadowy na prostokącie podanym przeciwnie do wskazówek; kalenica idzie wzdłuż pierwszego boku. */
export function czterospad(s: Siatka, [a, b, c, d]: readonly P2[], y: number, h: number, kolor: string): void {
  const m = (p: P2, q: P2, t = 0.5): P2 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const w = (p: P2, v: number): P3 => [p[0], v, -p[1]];
  const [e, f] = [m(a!, d!), m(b!, c!)];
  const [dl, sz] = [Math.hypot(f[0] - e[0], f[1] - e[1]), Math.hypot(d![0] - a![0], d![1] - a![1])];
  const t = Math.min(0.5, sz / 2 / dl);
  const [k, l] = [w(m(e, f, t), y + h), w(m(e, f, 1 - t), y + h)];
  const [A, B, C, D] = [w(a!, y), w(b!, y), w(c!, y), w(d!, y)];
  s.sciana([A, B, l, k], kolor);
  s.sciana([B, C, l], kolor);
  s.sciana([C, D, k, l], kolor);
  s.sciana([D, A, k], kolor);
}
/** Dach dwuspadowy na prostokącie podanym przeciwnie do wskazówek, ze ścianami szczytowymi na krótkich końcach. */
export function dwuspad(
  s: Siatka,
  [a, b, c, d]: readonly P2[],
  y: number,
  h: number,
  kolor: string,
  szczyt: string,
): void {
  const w = (p: P2, v: number): P3 => [p[0], v, -p[1]];
  const k = w([(a![0] + d![0]) / 2, (a![1] + d![1]) / 2], y + h);
  const l = w([(b![0] + c![0]) / 2, (b![1] + c![1]) / 2], y + h);
  s.sciana([w(a!, y), w(b!, y), l, k], kolor);
  s.sciana([w(c!, y), w(d!, y), k, l], kolor);
  s.sciana([w(d!, y), w(a!, y), k], szczyt);
  s.sciana([w(b!, y), w(c!, y), l], szczyt);
}
/** Zapisuje model i wypisuje wpis do projektu. Punkt odniesienia jest w metrach siatki PL-1992. */
export function zapiszModel(cel: string, plik: string, nazwa: string, model: Siatka, e: number, n: number): void {
  const b = model.glb(nazwa);
  writeFileSync(`${cel}/${plik}.glb`, b);
  const [p, q] = [zPL1992(e, n), zPL1992(e, n + 100)];
  // siatka PL-1992 jest lekko skręcona względem północy, więc model obraca się o ten kąt
  const obrot = (Math.atan2((q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180), q[1] - p[1]) * 180) / Math.PI;
  const opis = `${model.p.length / 9} trójkątów, ${Math.round(b.length / 1024)} kB`;
  console.log(plik, `${opis}, gdzie [${p.map((v) => v.toFixed(7)).join(', ')}], obrot ${obrot.toFixed(2)}`);
}
