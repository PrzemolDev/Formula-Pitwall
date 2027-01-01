/**
 * Sklepy, stacje paliw i remiza przy trasie w Rybniku. Obrysy i wysokości bierze z `zrodla/mapa.json`, a barwy ścian
 * i układ frontu są ustalone po obejrzeniu zdjęć lotniczych. Modele nie mają nazw ani znaków firmowych.
 *
 *   node --experimental-strip-types generator/narzedzia/sklepy.ts tory-wlasne/rybnik/modele
 */
import { dane } from '../dysk.ts';
import { doPL1992, type LonLat } from '../rdzen/uklad.ts';
import { dwuspad, listwa, okno, osie, SZYBA, wzdluz, zapiszModel } from './bryly.ts';
import { lewoskretny, type P2, type Plat, Siatka } from './glb.ts';

const DOL = -3;
interface Obrys {
  readonly o: P2;
  readonly r: P2[];
}
const domy = new Map((await dane('rybnik')).mapa.budynki.map((b) => [b.id, b]));
/** Obrys budynku w metrach od jego środka, przeciwnie do wskazówek zegara. */
function obrys(id: string): Obrys {
  const p = (domy.get(id)!.obrys as readonly LonLat[]).map((q) => doPL1992(q));
  const o: P2 = [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
  return { o, r: lewoskretny(p.map((q): P2 => [q[0] - o[0], q[1] - o[1]])) };
}
/** Kierunek zewnętrzny ściany: 0 to północ, 90 wschód. */
const strona = (a: P2, b: P2): number => (Math.atan2(b[1] - a[1], -(b[0] - a[0])) * 180) / Math.PI;
const blisko = (a: number, b: number, o: number): boolean => Math.abs(((a - b + 540) % 360) - 180) < o;

interface Sklep {
  readonly h: number;
  /** Strona świata, na którą wychodzą witryny i wejście. */
  readonly front: number;
  readonly sciana: string;
  readonly pas: string;
  readonly dach: string;
  /** Panele na dachu: środek, liczba rzędów i kolumn. */
  readonly panele?: readonly [number, number, number, number];
  /** Spadzisty dach z dachówki zamiast płaskiego: wysokość kalenicy nad okapem. */
  readonly spad?: number;
}
function sklep({ r }: Obrys, d: Sklep): Siatka {
  const s = new Siatka();
  const okap = d.spad ? d.h - d.spad : d.h;
  s.budynek(r, [DOL, okap], d.sciana, d.dach, (p, L, nr) => {
    const k = strona(r[nr]!, r[(nr + 1) % r.length]!);
    listwa(p, L, DOL, 3.5, 0.05, '#6c6e70');
    listwa(p, L, okap - 1.1, 0.95, 0.12, d.pas);
    listwa(p, L, okap - 0.15, 0.3, 0.2, '#e8e8e5');
    // podziały płyt elewacyjnych
    for (let u = 3; u < L - 1; u += 3) p(u - 0.03, u + 0.03, 0.5, okap - 1.1, 0.03, '#9d9f9e');
    if (L < 8 || !blisko(k, d.front, 50)) {
      if (L > 9) for (let u = 2.5; u < L - 2; u += 6) p(u, u + 2.2, okap - 2.1, okap - 1.35, 0.06, SZYBA);
      return;
    }
    const [a, b] = [L * 0.08, L * 0.92];
    p(a, b, 0, 3.1, 0.07, '#33444e');
    for (let u = a; u <= b + 0.01; u += (b - a) / Math.round((b - a) / 1.7))
      p(u - 0.05, u + 0.05, 0, 3.1, 0.1, '#d9dbdb');
    p(a, b, 2.35, 2.43, 0.1, '#d9dbdb');
    // wejście pod daszkiem
    const m = a + (b - a) * 0.2;
    p(m - 1.5, m + 1.5, 0, 2.6, 0.13, '#5f7b88');
    p(m - 0.03, m + 0.03, 0, 2.6, 0.16, '#e5e7e7');
  });
  const dlugi = r
    .map((a, i) => [a, r[(i + 1) % r.length]!] as const)
    .sort(([a, b], [c, e]) => Math.hypot(e[0] - c[0], e[1] - c[1]) - Math.hypot(b[0] - a[0], b[1] - a[1]))[0]!;
  const w = wzdluz(...dlugi);
  const L = Math.hypot(dlugi[1][0] - dlugi[0][0], dlugi[1][1] - dlugi[0][1]);
  const [ux, uy] = [(dlugi[1][0] - dlugi[0][0]) / L, (dlugi[1][1] - dlugi[0][1]) / L];
  const D = Math.max(...r.map((q) => -(q[0] - dlugi[0][0]) * uy + (q[1] - dlugi[0][1]) * ux));
  if (d.spad) dwuspad(s, w.prost(-0.5, L + 0.5, -0.6, D + 0.3), okap, d.spad, d.dach, d.sciana);
  else
    for (const [u, v] of [
      [0.3, 0.3],
      [0.34, 0.45],
      [0.66, 0.35],
    ] as const)
      s.budynek(w.prost(L * u, L * u + 2.4, D * v, D * v + 1.3), [okap, okap + 1.1], '#c9cccc', '#8f9394');
  if (d.panele) {
    const [u0, v0, rzedy, kol] = d.panele;
    for (let i = 0; i < rzedy; i++)
      for (let j = 0; j < kol; j++) {
        const q = w.prost(L * u0 + j * 5.2, L * u0 + j * 5.2 + 4.9, D * v0 + i * 2.1, D * v0 + i * 2.1 + 1.1);
        s.budynek(q, [okap, okap + 0.32], '#2a3140', '#232b3d');
      }
  }
  return s;
}

interface Wiata {
  readonly h: number;
  readonly pas: string;
  readonly akcent: string;
  readonly slupy: readonly [number, number];
  readonly panele?: boolean;
}
/** Zadaszenie stacji paliw: płaska wiata na słupach z kolorowym otokiem, wysepki i dystrybutory. */
function wiata({ r }: Obrys, d: Wiata): Siatka {
  const s = new Siatka();
  const boki = r.map((a, i) => [a, r[(i + 1) % r.length]!] as const);
  // najdłuższy kierunek, także gdy jeden bok jest w obrysie podzielony na kawałki
  const kat = boki.reduce<readonly [number, P2]>(
    (m, [a, b]) => {
      const t = wzdluz(a, b);
      const e = r.map((q) => (q[0] - a[0]) * (t.p(1, 0)[0] - a[0]) + (q[1] - a[1]) * (t.p(1, 0)[1] - a[1]));
      const dl = Math.max(...e) - Math.min(...e);
      return dl > m[0] + 0.3 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 1.5
        ? [dl, [t.p(1, 0)[0] - a[0], t.p(1, 0)[1] - a[1]]]
        : m;
    },
    [0, [1, 0]],
  )[1];
  const wz = (q: P2): readonly [number, number] => [q[0] * kat[0] + q[1] * kat[1], -q[0] * kat[1] + q[1] * kat[0]];
  const [U, V] = [r.map((q) => wz(q)[0]), r.map((q) => wz(q)[1])];
  const [u0, u1, v0, v1] = [Math.min(...U), Math.max(...U), Math.min(...V), Math.max(...V)];
  const w = wzdluz([0, 0], kat);
  const plyta = w.prost(u0, u1, v0, v1);
  s.budynek(plyta, [d.h - 1, d.h], d.pas, '#dfe2e2', (p, L) => {
    listwa(p, L, d.h - 1, 0.22, 0.04, d.akcent);
    listwa(p, L, d.h - 0.12, 0.14, 0.08, '#f2f2f0');
  });
  // spód wiaty z oprawami lamp
  const spod = [...plyta].reverse();
  s.sciana(
    spod.map(([e, n]) => [e, d.h - 1, -n] as const),
    '#d5d7d6',
  );
  const [ile, rzedy] = d.slupy;
  for (let i = 0; i < ile; i++)
    for (let j = 0; j < rzedy; j++) {
      const [u, v] = [u0 + ((u1 - u0) * (i + 0.5)) / ile, v0 + ((v1 - v0) * (j + 0.5)) / rzedy];
      s.budynek(w.prost(u - 0.2, u + 0.2, v - 0.2, v + 0.2), [DOL, d.h - 1], '#c3c7c8', null);
      s.budynek(w.prost(u - 2.4, u + 2.4, v - 0.6, v + 0.6), [DOL, 0.16], '#b9b8b2', '#c9c8c1');
      for (const k of [-1.5, 1.5]) {
        s.budynek(w.prost(u + k - 0.5, u + k + 0.5, v - 0.3, v + 0.3), [0.1, 1.95], '#e7e8e6', d.pas, (p, L) => {
          p(0.08, L - 0.08, 1.15, 1.65, 0.03, L > 0.8 ? '#2b333a' : '#c6c8c7');
          p(0, L, 1.72, 1.95, 0.03, d.akcent);
        });
      }
    }
  if (d.panele)
    for (let i = 0; i < 8; i++)
      for (const v of [0.14, 0.56]) {
        const u = u0 + 0.8 + ((u1 - u0 - 1.6) * i) / 8;
        s.budynek(
          w.prost(u, u + (u1 - u0 - 1.6) / 8 - 0.15, v0 + (v1 - v0) * v, v0 + (v1 - v0) * (v + 0.3)),
          [d.h, d.h + 0.18],
          '#2a3140',
          '#232b3d',
        );
      }
  return s;
}

/** Remiza: hala z bramami od ulicy pod czerwonym dachem, niższe skrzydło i wieża do suszenia węży. */
function remiza(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-30.4, 28.8], [-15.7, -34.2]);
  const [TYNK, CZERWONY, JASNY] = ['#dcd6c8', '#a33a32', '#efece4'];
  s.budynek(w.prost(0, 64.7, 0, 14.2), [DOL, 7], TYNK, null, (p, L, nr) => {
    listwa(p, L, DOL, 3.5, 0.05, '#8b8781');
    listwa(p, L, 6.5, 0.5, 0.2, JASNY);
    if (nr !== 0) {
      osie(1, L - 1, Math.max(1, Math.round(L / 3.4)), (u) => {
        okno(p, u, 1.4, 1, 2.5, JASNY);
        okno(p, u, 1.4, 4.2, 5.8, JASNY);
      });
      return;
    }
    // bramy garażowe, nad nimi okna świetlicy
    osie(6, 44, 8, (u) => {
      p(u - 2, u + 2, 0, 4.1, 0.05, JASNY);
      p(u - 1.8, u + 1.8, 0, 3.9, 0.08, CZERWONY);
      for (const y of [1, 1.95, 2.9]) p(u - 1.8, u + 1.8, y, y + 0.06, 0.1, '#7f2a25');
      for (const k of [-1.1, 0, 1.1]) p(u + k - 0.4, u + k + 0.4, 2.05, 2.75, 0.1, SZYBA);
      okno(p, u, 2.2, 4.7, 6, JASNY);
    });
    osie(46, L - 1, 5, (u) => {
      okno(p, u, 1.5, 1, 2.6, JASNY);
      okno(p, u, 1.5, 4.5, 6, JASNY);
    });
  });
  dwuspad(s, w.prost(-0.4, 65.1, -0.7, 14.9), 7, 3.9, '#8f4038', TYNK);
  for (const v of [3, 9.2])
    for (let i = 0; i < 14; i++) {
      const y = 7.1 + (v < 7 ? 1.95 : 2.2);
      s.budynek(w.prost(5 + i * 2.5, 7.3 + i * 2.5, v, v + 1.5), [y, y + 0.15], '#2a3140', '#232b3d');
    }
  const okna = (h: number) => (p: Plat, L: number) => {
    listwa(p, L, h - 0.3, 0.4, 0.15, JASNY);
    if (L > 3)
      osie(0.6, L - 0.6, Math.round(L / 3.2), (u) => {
        for (let y = 1; y + 2 < h; y += 3.1) okno(p, u, 1.4, y, y + 1.5, JASNY);
      });
  };
  s.budynek(w.prost(4, 40, 14.2, 21), [DOL, 5.4], '#d3cdbf', '#56585b', okna(5.4));
  s.budynek(w.prost(-2, 9, 20, 34), [DOL, 7.8], '#d3cdbf', '#56585b', okna(7.8));
  const wieza = w.prost(-4, 1, 23.5, 28.5);
  s.budynek(wieza, [DOL, 15.5], JASNY, '#56585b', (p, L) => {
    listwa(p, L, 15, 0.6, 0.15, CZERWONY);
    p(L / 2 - 0.5, L / 2 + 0.5, 2, 14.3, 0.05, SZYBA);
    for (let y = 3; y < 14; y += 1.5) p(L / 2 - 0.5, L / 2 + 0.5, y, y + 0.1, 0.08, JASNY);
  });
  return s;
}

const cel = process.argv[2] ?? '.';
const tylko = process.argv[3];
const zapis = (plik: string, nazwa: string, id: string, model: (o: Obrys) => Siatka): void => {
  if (tylko && tylko !== plik) return;
  const b = obrys(id);
  zapiszModel(cel, plik, nazwa, model(b), ...b.o);
};
const SZARY = '#4f5153';
for (const [plik, nazwa, id, d] of [
  [
    'market-zolty',
    'Market przy rondzie Wileńskim',
    'w211674049',
    { h: 5.6, front: 70, sciana: '#dcd9cf', pas: '#e3b92e', dach: SZARY },
  ],
  [
    'market-niebieski',
    'Market przy Reymonta',
    'w105746571',
    { h: 7.7, front: 10, sciana: '#e2dfd6', pas: '#2f5fa3', dach: '#a5553d', spad: 3.6 },
  ],
  [
    'market-granatowy',
    'Market przy Cegielnianej',
    'w255447105',
    { h: 6.7, front: 195, sciana: '#d4d6d6', pas: '#27406f', dach: '#b9bdbe' },
  ],
  [
    'market-czerwony',
    'Market przy 3 Maja',
    'w36889681',
    { h: 6.5, front: 190, sciana: '#dfdcd2', pas: '#b3322c', dach: '#c3c6c6', panele: [0.1, 0.16, 12, 3] },
  ],
  [
    'restauracja',
    'Restauracja przy rondzie',
    'w219919870',
    { h: 4.5, front: 225, sciana: '#8f8470', pas: '#33503f', dach: '#5b5e61' },
  ],
  [
    'sklep-stacji-polnoc',
    'Sklep stacji paliw',
    'w508506236',
    { h: 4.6, front: 75, sciana: '#dadcdc', pas: '#b8312f', dach: SZARY },
  ],
  [
    'sklep-stacji-rondo',
    'Sklep stacji paliw',
    'w219919438',
    { h: 3.9, front: 225, sciana: '#d9dcd6', pas: '#2f7a46', dach: SZARY },
  ],
  [
    'sklep-stacji-poludnie',
    'Sklep stacji paliw',
    'w105746548',
    { h: 4, front: 260, sciana: '#dadcdc', pas: '#2c7f8c', dach: SZARY },
  ],
] as const)
  zapis(plik, nazwa, id, (o) => sklep(o, d));
for (const [plik, id, d] of [
  ['wiata-stacji-polnoc', 'w508506235', { h: 5.5, pas: '#eceeed', akcent: '#4b9a3e', slupy: [2, 1] }],
  ['wiata-stacji-rondo', 'w317691187', { h: 5.7, pas: '#3f8f55', akcent: '#e2cf3e', slupy: [3, 2] }],
  ['wiata-stacji-poludnie', 'w105746603', { h: 5.4, pas: '#e9ebea', akcent: '#2f8f9c', slupy: [3, 1], panele: true }],
] as const)
  zapis(plik, 'Wiata stacji paliw', id, (o) => wiata(o, d));
if (!tylko || tylko === 'remiza') zapiszModel(cel, 'remiza', 'Remiza straży pożarnej', remiza(), 466717, 247774.7);
