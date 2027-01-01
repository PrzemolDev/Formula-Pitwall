/**
 * Własny model bazyliki św. Antoniego w Rybniku. Obrys pochodzi z mapy, wysokości z modelu powierzchni GUGiK (wieże około
 * 89 m, korpus około 31 m), a barwy dachów ze zdjęcia lotniczego. Podział okien, przypory i szczyty są uproszczone.
 *
 *   node --experimental-strip-types generator/narzedzia/bazylika.ts tory-wlasne/rybnik/modele/bazylika.glb
 *
 * Układ: x wzdłuż nawy od wież do prezbiterium, z w bok, y w górę, środek w środku obrysu.
 */
import { writeFileSync } from 'node:fs';
import { Siatka } from './glb.ts';

type P3 = readonly [number, number, number];
const CEGLA = '#8c4b3d';
const CIEMNA = '#75402f';
const KAMIEN = '#cdbb9c';
const DACH = '#a5583f';
const MIEDZ = '#8dbda9';
const SZYBA = '#2f3a44';
const s = new Siatka();

const prost = (x0: number, x1: number, z0: number, z1: number, y: number): P3[] => [
  [x0, y, z1],
  [x1, y, z1],
  [x1, y, z0],
  [x0, y, z0],
];
const mur = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, kolor = CEGLA): void =>
  s.bryla(prost(x0, x1, z0, z1, y0), prost(x0, x1, z0, z1, y1), kolor);
/** Wielokąt foremny (rogi przeciwnie do wskazówek, patrząc z góry). */
const kolo = (x: number, z: number, r: number, y: number, n = 8, obrot = Math.PI / 8): P3[] =>
  Array.from({ length: n }, (_, i) => {
    const a = obrot + (i / n) * Math.PI * 2;
    return [x + r * Math.cos(a), y, z - r * Math.sin(a)] as const;
  });
const stozek = (
  x: number,
  z: number,
  r: number,
  y0: number,
  y1: number,
  kolor: string,
  n = 8,
  obrot = Math.PI / 8,
): void => {
  const dol = kolo(x, z, r, y0, n, obrot);
  dol.forEach((a, i) => s.trojkat(a, dol[(i + 1) % n]!, [x, y1, z], kolor));
};
/** Dach dwuspadowy z kalenicą wzdłuż x albo z i ścianami szczytowymi. */
function dach(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  wzdluz: 'x' | 'z',
  szczyt = CEGLA,
): void {
  if (wzdluz === 'x') {
    const z = (z0 + z1) / 2;
    s.sciana(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z],
        [x0, y1, z],
      ],
      DACH,
    );
    s.sciana(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z],
        [x1, y1, z],
      ],
      DACH,
    );
    s.sciana(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z],
      ],
      szczyt,
    );
    s.sciana(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z],
      ],
      szczyt,
    );
  } else {
    const x = (x0 + x1) / 2;
    s.sciana(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x, y1, z0],
        [x, y1, z1],
      ],
      DACH,
    );
    s.sciana(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x, y1, z1],
        [x, y1, z0],
      ],
      DACH,
    );
    s.sciana(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x, y1, z1],
      ],
      szczyt,
    );
    s.sciana(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x, y1, z0],
      ],
      szczyt,
    );
  }
}
/** Układ płaskiej ściany: środek, kierunek w prawo i na zewnątrz. */
interface Lico {
  readonly x: number;
  readonly z: number;
  readonly na: 'zachod' | 'wschod' | 'polnoc' | 'poludnie';
}
const punkt = ({ x, z, na }: Lico, w: number, y: number, przed: number): P3 =>
  na === 'zachod'
    ? [x - przed, y, z + w]
    : na === 'wschod'
      ? [x + przed, y, z - w]
      : na === 'poludnie'
        ? [x + w, y, z + przed]
        : [x - w, y, z - przed];
/** Okno ostrołukowe: kamienne obramowanie, a w nim ciemna szyba ze słupkami. */
function okno(l: Lico, w: number, y0: number, szer: number, wys: number, slupki = 1): void {
  const luk = (r: number, przed: number, dol: number): P3[] => {
    const prosta = y0 + wys - szer * 0.95;
    const out: P3[] = [punkt(l, w - r, dol, przed), punkt(l, w + r, dol, przed)];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      out.push(punkt(l, w + r * (1 - t * t), prosta + r * 1.9 * (1 - (1 - t) * (1 - t)) * 0.95, przed));
    }
    for (let i = 3; i >= 0; i--) {
      const t = i / 4;
      out.push(punkt(l, w - r * (1 - t * t), prosta + r * 1.9 * (1 - (1 - t) * (1 - t)) * 0.95, przed));
    }
    return out;
  };
  s.sciana(luk(szer / 2 + 0.22, 0.06, y0 - 0.25), KAMIEN);
  s.sciana(luk(szer / 2, 0.1, y0), SZYBA);
  for (let i = 1; i <= slupki; i++) {
    const u = w - szer / 2 + (szer * i) / (slupki + 1);
    s.sciana(
      [
        punkt(l, u - 0.09, y0, 0.14),
        punkt(l, u + 0.09, y0, 0.14),
        punkt(l, u + 0.09, y0 + wys * 0.8, 0.14),
        punkt(l, u - 0.09, y0 + wys * 0.8, 0.14),
      ],
      KAMIEN,
    );
  }
}
const pasek = (l: Lico, szer: number, y: number, wys: number, kolor = KAMIEN): void =>
  s.sciana(
    [
      punkt(l, -szer / 2, y, 0.08),
      punkt(l, szer / 2, y, 0.08),
      punkt(l, szer / 2, y + wys, 0.08),
      punkt(l, -szer / 2, y + wys, 0.08),
    ],
    kolor,
  );
/** Przypora ze skośnym daszkiem i sterczyną. */
function przypora(x: number, z: number, dx: number, dz: number, y: number, sterczyna = 0): void {
  mur(x - dx / 2, x + dx / 2, z - dz / 2, z + dz / 2, -1.5, y * 0.62, CIEMNA);
  mur(x - dx * 0.36, x + dx * 0.36, z - dz * 0.36, z + dz * 0.36, y * 0.62, y, CIEMNA);
  stozek(x, z, Math.max(dx, dz) * 0.55, y, y + 1.2 + sterczyna, sterczyna ? KAMIEN : DACH, 4, Math.PI / 4);
}

// ---- wieże od strony placu ----
for (const strona of [-1, 1]) {
  const z = strona * 8.2;
  const [x0, x1, z0, z1] = [-27, -18.6, z - 4.2, z + 4.2];
  mur(x0, x1, z0, z1, -1.5, 50);
  const lica: Lico[] = [
    { x: x0, z, na: 'zachod' },
    { x: (x0 + x1) / 2, z: strona > 0 ? z1 : z0, na: strona > 0 ? 'poludnie' : 'polnoc' },
    { x: x1, z, na: 'wschod' },
    { x: (x0 + x1) / 2, z: strona > 0 ? z0 : z1, na: strona > 0 ? 'polnoc' : 'poludnie' },
  ];
  lica.forEach((l, i) => {
    for (const y of [14.5, 25.5, 36.5]) if (i < 2 || y > 30) pasek(l, 8.4, y, 0.4);
    pasek(l, 8.6, 49.3, 0.9);
    if (i < 2) {
      okno(l, 0, 5, 1.7, 7);
      okno(l, -1.5, 17, 1.2, 6.5, 0);
      okno(l, 1.5, 17, 1.2, 6.5, 0);
      okno(l, 0, 28, 1.6, 6.5);
    }
    // dzwonnica z wysokimi oknami
    okno(l, -1.6, 38.5, 1.7, 9.5);
    okno(l, 1.6, 38.5, 1.7, 9.5);
    // trójkątny szczyt u podstawy hełmu
    const [a, b, c] = [punkt(l, -3, 50, 0.02), punkt(l, 3, 50, 0.02), punkt(l, 0, 58, 0.02)];
    s.trojkat(a, b, c, CEGLA);
    const g = punkt(l, 0, 58, -4.2);
    s.trojkat(b, g, c, MIEDZ);
    s.trojkat(g, a, c, MIEDZ);
    s.sciana([punkt(l, -0.9, 51.2, 0.06), punkt(l, 0.9, 51.2, 0.06), punkt(l, 0, 55.6, 0.06)], KAMIEN);
  });
  for (const dx of [x0, x1])
    for (const dz of [z0, z1]) {
      mur(dx - 0.7, dx + 0.7, dz - 0.7, dz + 0.7, -1.5, 47, CIEMNA);
      mur(dx - 0.55, dx + 0.55, dz - 0.55, dz + 0.55, 47, 53);
      stozek(dx, dz, 0.95, 53, 60, MIEDZ);
    }
  const cx = (x0 + x1) / 2;
  s.bryla(kolo(cx, z, 4.35, 50), kolo(cx, z, 3.3, 60), MIEDZ, null);
  stozek(cx, z, 3.3, 60, 86, MIEDZ);
  mur(cx - 0.09, cx + 0.09, z - 0.09, z + 0.09, 85.4, 89, '#c8a24a');
  mur(cx - 0.09, cx + 0.09, z - 0.8, z + 0.8, 87.4, 87.6, '#c8a24a');
}

// ---- środek fasady: portal, rozeta i szczyt między wieżami ----
{
  const l: Lico = { x: -27.3, z: 0, na: 'zachod' };
  mur(-27.3, -18, -4.1, 4.1, -1.5, 24);
  dach(-27.3, -18, -4.1, 4.1, 24, 32, 'x');
  s.sciana(
    [
      punkt(l, -2.6, -0.5, 0.5),
      punkt(l, 2.6, -0.5, 0.5),
      punkt(l, 2.6, 6, 0.5),
      punkt(l, 0, 10.5, 0.5),
      punkt(l, -2.6, 6, 0.5),
    ],
    KAMIEN,
  );
  s.sciana(
    [
      punkt(l, -1.8, -0.5, 0.55),
      punkt(l, 1.8, -0.5, 0.55),
      punkt(l, 1.8, 4.6, 0.55),
      punkt(l, 0, 7.6, 0.55),
      punkt(l, -1.8, 4.6, 0.55),
    ],
    '#4a3326',
  );
  const tarcza = (r: number, przed: number, kolor: string, n = 24): void =>
    s.sciana(
      Array.from({ length: n }, (_, i) =>
        punkt(l, r * Math.cos((i / n) * Math.PI * 2), 17 + r * Math.sin((i / n) * Math.PI * 2), przed),
      ),
      kolor,
    );
  tarcza(3.1, 0.06, KAMIEN);
  tarcza(2.7, 0.1, SZYBA);
  tarcza(0.7, 0.16, KAMIEN);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const [dw, dy] = [Math.cos(a), Math.sin(a)];
    s.sciana(
      [
        punkt(l, dy * 0.12, 17 - dw * 0.12, 0.15),
        punkt(l, dw * 2.7 + dy * 0.12, 17 + dy * 2.7 - dw * 0.12, 0.15),
        punkt(l, dw * 2.7 - dy * 0.12, 17 + dy * 2.7 + dw * 0.12, 0.15),
        punkt(l, -dy * 0.12, 17 + dw * 0.12, 0.15),
      ],
      KAMIEN,
    );
  }
  pasek(l, 8, 12.2, 0.4);
  pasek(l, 8, 23.4, 0.5);
  for (const w of [-1.4, 0, 1.4]) okno(l, w, 25, 0.8, w ? 2.6 : 4.2, 0);
}

// ---- nawa główna, nawy boczne ----
mur(-18.6, 28, -6.2, 6.2, -1.5, 19.5);
dach(-18.6, 28, -6.7, 6.7, 19.5, 31, 'x');
for (const strona of [-1, 1]) {
  const [z0, z1] = strona > 0 ? [6.2, 12.3] : [-12.3, -6.2];
  mur(-18.6, 5.8, z0, z1, -1.5, 9.5);
  const [a, b] = [strona * 12.7, strona * 6.2];
  const pol: P3[] = [
    [-18.6, 9.3, a],
    [5.8, 9.3, a],
    [5.8, 14, b],
    [-18.6, 14, b],
  ];
  s.sciana(strona > 0 ? pol : [...pol].reverse(), DACH);
  for (let k = 0; k < 4; k++) {
    const x = -15.4 + k * 5.7;
    const bok: Lico = { x, z: strona * 12.3, na: strona > 0 ? 'poludnie' : 'polnoc' };
    okno(bok, 0, 2.6, 2.2, 5.8, 2);
    okno({ ...bok, z: strona * 6.2 }, 0, 14.6, 1.9, 4.2);
    przypora(x + 2.85, strona * 13, 0.9, 1.5, 9.5);
    // lukarny w dachu nawy widać na zdjęciu lotniczym
    const ly = 23.2;
    const lz = strona * 3.9;
    mur(x - 0.7, x + 0.7, Math.min(lz, lz - strona * 2), Math.max(lz, lz - strona * 2), ly - 1, ly + 1.1);
    stozek(x, lz - strona * 0.9, 1.4, ly + 1.1, ly + 3, DACH, 4, Math.PI / 4);
  }
  // kaplica przy wieży
  s.bryla(kolo(-17, strona * 14.5, 4.2, -1.5), kolo(-17, strona * 14.5, 4.2, 8), CEGLA);
  stozek(-17, strona * 14.5, 4.6, 8, 15, DACH);
}

// ---- nawa poprzeczna ----
mur(5.6, 18.2, -17.6, 17.6, -1.5, 19.5);
dach(5.4, 18.4, -17.6, 17.6, 19.5, 31, 'z');
for (const strona of [-1, 1]) {
  const l: Lico = { x: 11.9, z: strona * 17.6, na: strona > 0 ? 'poludnie' : 'polnoc' };
  okno(l, 0, 8.5, 4.2, 10.5, 3);
  okno(l, -4, 8.5, 1.5, 7, 0);
  okno(l, 4, 8.5, 1.5, 7, 0);
  pasek(l, 12.2, 19.6, 0.5);
  for (const w of [-2.2, 0, 2.2]) okno(l, w, 21.2, 0.9, w ? 3.2 : 5.4, 0);
  mur(9, 14.7, Math.min(strona * 17.6, strona * 20.4), Math.max(strona * 17.6, strona * 20.4), -1.5, 5.5);
  dach(8.8, 14.9, Math.min(strona * 17.4, strona * 20.6), Math.max(strona * 17.4, strona * 20.6), 5.5, 9.4, 'z');
  okno({ ...l, z: strona * 20.6 }, 0, 0, 2.2, 4.6, 0);
  przypora(5.9, strona * 18, 1.4, 1.4, 21, 3.5);
  przypora(17.9, strona * 18, 1.4, 1.4, 21, 3.5);
  // zakrystia i kaplica przy prezbiterium
  mur(18.2, 28.4, strona > 0 ? 6 : -13, strona > 0 ? 13 : -6, -1.5, 8);
  const pol: P3[] = [
    [18.2, 7.9, strona * 13.4],
    [28.6, 7.9, strona * 13.4],
    [28.6, 12.5, strona * 6.2],
    [18.2, 12.5, strona * 6.2],
  ];
  s.sciana(strona > 0 ? pol : [...pol].reverse(), DACH);
  s.bryla(kolo(27, strona * 15.5, 4.6, -1.5), kolo(27, strona * 15.5, 4.6, 8.5), CEGLA);
  stozek(27, strona * 15.5, 5, 8.5, 15.5, DACH);
  const k: Lico = { x: 23, z: strona * 6.2, na: strona > 0 ? 'poludnie' : 'polnoc' };
  okno(k, -2, 13.2, 1.9, 5);
  okno(k, 2, 13.2, 1.9, 5);
}
// wieżyczka na skrzyżowaniu dachów
s.bryla(kolo(11.9, 0, 1.4, 29), kolo(11.9, 0, 1.4, 35), MIEDZ, null);
stozek(11.9, 0, 1.8, 35, 45, MIEDZ);

// ---- zamknięcie prezbiterium ----
const apsyda = (y: number, r: number): P3[] => [
  [27.6, y, r],
  [31.4 + (r - 6.2), y, r * 0.86],
  [35 + (r - 6.2), y, r * 0.36],
  [35 + (r - 6.2), y, -r * 0.36],
  [31.4 + (r - 6.2), y, -r * 0.86],
  [27.6, y, -r],
];
const [dol, gora, okap] = [apsyda(-1.5, 6.2), apsyda(19.5, 6.2), apsyda(19.5, 6.7)];
s.bryla(dol, gora, CEGLA);
okap.forEach((a, i) => i < 5 && s.trojkat(a, okap[i + 1]!, [28, 31, 0], DACH));
okno({ x: 35, z: 0, na: 'wschod' }, 0, 7, 1.9, 10.5);
for (const [x, z] of [
  [31.6, 5.6],
  [35.2, 2.5],
  [35.2, -2.5],
  [31.6, -5.6],
] as const)
  przypora(x + 0.4, z * 1.08, 1.1, 1.1, 18, 1.5);

const cel = process.argv[2] ?? 'bazylika.glb';
writeFileSync(cel, s.glb('Bazylika św. Antoniego'));
console.log(`${cel}: ${(s.p.length / 9).toFixed(0)} trójkątów`);
