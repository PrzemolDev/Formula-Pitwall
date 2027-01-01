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
/** Okrągły otwór albo tarcza z poziomych pasów. */
export function krag(p: Plat, u: number, y: number, r: number, przed: number, kolor: string): void {
  // duże tarcze zegarów i rozety składają się z większej liczby pasów, więc brzeg nie jest schodkowy
  const pasy = r > 0.8 ? 14 : 5;
  for (let i = 0; i < pasy; i++) {
    const [a, b] = [-1 + (2 * i) / pasy, -1 + (2 * (i + 1)) / pasy];
    const w = r * Math.sqrt(1 - ((a + b) / 2) ** 2);
    p(u - w, u + w, y + a * r, y + b * r, przed, kolor);
  }
}
/** Okno zamknięte łukiem: prostokąt i coraz węższe pasy nad nim; im większe, tym gładszy łuk. */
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
  const pasy = w > 2.2 ? 9 : w > 1.4 ? 6 : 4;
  for (let i = 0; i < pasy; i++) {
    const [c, d] = [i / pasy, (i + 1) / pasy];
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
/** Graniastosłup, stożek ścięty albo ostrosłup o n bokach; `obrot` w stopniach. */
export function walec(
  s: Siatka,
  [x, y]: P2,
  [r0, r1]: readonly [number, number],
  [h0, h1]: readonly [number, number],
  n: number,
  kolor: string,
  obrot = 0,
  wieko: string | null = kolor,
): void {
  const k = (r: number, h: number): P3[] =>
    Array.from({ length: n }, (_, i) => {
      const a = ((i / n) * 360 + obrot) * (Math.PI / 180);
      return [x + r * Math.cos(a), h, -(y + r * Math.sin(a))];
    });
  s.bryla(k(r0, h0), k(Math.max(r1, 1e-4), h1), kolor, r1 > 0.01 ? wieko : null);
}
/** Kopuła z pierścieni: promień, wysokość podstawy, wysokość samej kopuły. */
export function kopula(
  s: Siatka,
  o: P2,
  r: number,
  y: number,
  h: number,
  n: number,
  kolor: string,
  obrot = 0,
  pelna = 1,
): void {
  const m = 6;
  const na = (i: number): readonly [number, number] => {
    const a = (i / m) * (Math.PI / 2) * pelna;
    return [r * Math.cos(a), y + (h * Math.sin(a)) / Math.sin((Math.PI / 2) * pelna)];
  };
  for (let i = 0; i < m; i++) {
    const [[a, p], [b, q]] = [na(i), na(i + 1)];
    walec(s, o, [a, b], [p, q], n, kolor, obrot);
  }
}
type Uklad = ReturnType<typeof wzdluz>;
/** Trójkątny fronton od u0 do u1 na ścianie v, wypukły na zewnątrz (w stronę malejącego v) o `gr`. */
export function fronton(
  s: Siatka,
  w: Uklad,
  [u0, u1]: readonly [number, number],
  v: number,
  [y, h]: readonly [number, number],
  gr: number,
  kolor: string,
  gzyms: string,
): void {
  const q = (u: number, k: number, z: number): P3 => {
    const [e, n] = w.p(u, k);
    return [e, z, -n];
  };
  const m = (u0 + u1) / 2;
  const f = v - gr;
  s.trojkat(q(u0, f, y), q(u1, f, y), q(m, f, y + h), kolor);
  // gzymsy: dwa skośne i jeden poziomy, wysunięte 20 cm
  const g = 0.35;
  const pas = (a: readonly [number, number], b: readonly [number, number]): void => {
    s.sciana(
      [q(a[0], f - 0.2, a[1] - g), q(b[0], f - 0.2, b[1] - g), q(b[0], f - 0.2, b[1]), q(a[0], f - 0.2, a[1])],
      gzyms,
    );
    s.sciana([q(a[0], f - 0.2, a[1]), q(b[0], f - 0.2, b[1]), q(b[0], v, b[1]), q(a[0], v, a[1])], gzyms);
    s.sciana(
      [q(a[0], f, a[1] - g), q(b[0], f, b[1] - g), q(b[0], f - 0.2, b[1] - g), q(a[0], f - 0.2, a[1] - g)],
      gzyms,
    );
  };
  pas([u0, y + 0.1], [m, y + h + 0.1]);
  pas([m, y + h + 0.1], [u1, y + 0.1]);
  s.budynek(w.prost(u0, u1, f - 0.2, v), [y - 0.2, y + 0.15], gzyms, gzyms);
}
/** Szczyt schodkowy: kolejne stopnie [połowa szerokości, od, do] z jasnymi nakrywami. */
export function schodkowy(
  s: Siatka,
  w: Uklad,
  u: number,
  v: number,
  stopnie: readonly (readonly [number, number, number])[],
  kolor: string,
  nakrywa: string,
  lico?: (plat: Plat, L: number) => void,
): void {
  for (const [b, y0, y1] of stopnie) {
    s.budynek(w.prost(u - b, u + b, v, v + 0.5), [y0, y1], kolor, null);
    s.budynek(w.prost(u - b - 0.12, u + b + 0.12, v - 0.1, v + 0.6), [y1 - 0.02, y1 + 0.22], nakrywa, nakrywa);
  }
  const b = stopnie[0]![0];
  s.budynek(w.prost(u - b, u + b, v, v + 0.01), [stopnie[0]![1], stopnie[0]![1] + 0.01], kolor, null, (p, L, nr) => {
    if (nr === 0) lico?.(p, L);
  });
}
/** Mur z blankowanym gzymsem: wystająca listwa dookoła budynku na wysokości y. */
export const listwa = (p: Plat, L: number, y: number, h: number, przed: number, kolor: string): void =>
  p(-przed, L + przed, y, y + h, przed, kolor);
/** Okno w ramie, z podziałem na skrzydła i parapetem; `lukiem` zamyka je półkolem. */
export function okno(
  p: Plat,
  u: number,
  w: number,
  y0: number,
  y1: number,
  rama: string,
  szpros = '#eeece4',
  lukiem = false,
  szyba = SZYBA,
): void {
  const r = 0.16;
  if (lukiem) {
    okienkoZLukiem(p, u, w + 2 * r, y0 - 0.1, y1, 0.05, rama);
    okienkoZLukiem(p, u, w, y0, y1, 0.08, szyba);
  } else {
    p(u - w / 2 - r, u + w / 2 + r, y0 - 0.1, y1 + r, 0.05, rama);
    p(u - w / 2, u + w / 2, y0, y1, 0.08, szyba);
  }
  if (szpros) {
    p(u - 0.04, u + 0.04, y0, lukiem ? y1 + w * 0.45 : y1, 0.1, szpros);
    const t = y0 + (y1 - y0) * (lukiem ? 0.96 : 0.66);
    p(u - w / 2, u + w / 2, t, t + 0.07, 0.1, szpros);
  }
  p(u - w / 2 - 0.25, u + w / 2 + 0.25, y0 - 0.22, y0 - 0.08, 0.16, rama);
}
/** Równe osie okien od `od` do `po`: wywołuje `f` dla każdego środka. */
export const osie = (od: number, po: number, ile: number, f: (u: number, i: number) => void): void => {
  for (let i = 0; i < ile; i++) f(od + ((po - od) * (i + 0.5)) / ile, i);
};
/** Dach mansardowy na prostokącie: strome boki o poziomie `cof` i płaski wierzch. */
export function mansarda(
  s: Siatka,
  w: Uklad,
  [u0, u1, v0, v1]: readonly [number, number, number, number],
  y: number,
  h: number,
  cof: number,
  bok: string,
  wierzch: string,
): void {
  const na = (r: P2[], z: number): P3[] => r.map(([e, n]) => [e, z, -n]);
  s.bryla(na(w.prost(u0, u1, v0, v1), y), na(w.prost(u0 + cof, u1 - cof, v0 + cof, v1 - cof), y + h), bok, wierzch);
}
export const komin = (s: Siatka, w: Uklad, u: number, v: number, y0: number, y1: number, kolor: string): void => {
  s.budynek(w.prost(u - 0.35, u + 0.35, v - 0.5, v + 0.5), [y0, y1], kolor, '#3a3836');
  s.budynek(w.prost(u - 0.45, u + 0.45, v - 0.6, v + 0.6), [y1 - 0.35, y1 - 0.15], kolor, kolor);
};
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
