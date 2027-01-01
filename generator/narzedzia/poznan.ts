/**
 * Modele znanych miejsc przy trasie w Poznaniu. Obrysy pochodzą z mapy (OSM), wysokości i położenie wież z modelu
 * powierzchni GUGiK, a barwy dachów ze zdjęcia lotniczego. Podział elewacji, kolumny i detale są uproszczone i odtworzone
 * ogólnie, bez napisów i znaków firm. Żadne zdjęcie nie trafiło do modeli ani do repozytorium.
 *
 *   node --experimental-strip-types generator/narzedzia/poznan.ts tory-wlasne/poznan-centrum [lista.json] [fronty.json]
 *
 * Lista zawiera gotowe wpisy `modele` do projektu toru, a `fronty` barwy ścian domów, przed którymi stoją fronty kamienic.
 *
 * Układ: metry od punktu odniesienia, x na wschód i y na północ siatki PL-1992; wysokość 0 to teren w tym punkcie.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { doPL1992, zPL1992, type LonLat } from '../rdzen/uklad.ts';
import { czterospad, dwuspad, krag, okienkoZLukiem, osie, SZYBA, wzdluz } from './bryly.ts';
import { azymut, cofniety, elewacja, foremny, gmach, kolumna, polac, portyk, sciana, szklany } from './fasady.ts';
import { toczony, trzon, tympanon, type Dach, type Elewacja } from './fasady.ts';
import { kamienica, type Front } from './kamienica.ts';
import { type Okolica, stadion } from './stadion.ts';
import { lewoskretny, type P2, type P3, type Plat, Siatka } from './glb.ts';

const cel = process.argv[2]!;
interface DomMapy {
  readonly id: string;
  readonly obrys: readonly LonLat[];
}
const mapa = JSON.parse(readFileSync(`${cel}/zrodla/mapa.json`, 'utf8')) as { budynki: DomMapy[] };
const modele: unknown[] = [];

/** Wyrzuca rogi, które wystają mniej niż podana tolerancja. */
function prosciej(r: readonly P2[], tol: number): P2[] {
  const k = [...lewoskretny(r)];
  for (;;) {
    let [gdzie, ile] = [-1, tol];
    k.forEach((p, i) => {
      const [a, b] = [k[(i + k.length - 1) % k.length]!, k[(i + 1) % k.length]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const d = Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / l;
      if (d < ile) [gdzie, ile] = [i, d];
    });
    if (gdzie < 0 || k.length <= 4) return k;
    k.splice(gdzie, 1);
  }
}
interface Miejsce {
  readonly s: Siatka;
  readonly r: P2[];
  /** Punkt odniesienia modelu w PL-1992. */
  readonly e: number;
  readonly n: number;
}
/** Zakłada model na budynku z mapy. Punkt odniesienia leży w środku prostokąta, w którym mieści się obrys. */
function miejsce(id: string, tol = 1): Miejsce & { id: string } {
  const b = mapa.budynki.find((v) => v.id === id || v.id.startsWith(`${id}-`));
  if (!b) throw new Error(`Na mapie nie ma budynku ${id}.`);
  const q = b.obrys.map((p) => doPL1992(p));
  const [X, Y] = [q.map((p) => p[0]), q.map((p) => p[1])];
  const e = Math.round((Math.min(...X) + Math.max(...X)) / 2);
  const n = Math.round((Math.min(...Y) + Math.max(...Y)) / 2);
  const r = prosciej(
    q.map((p): P2 => [p[0] - e, p[1] - n]),
    tol,
  );
  return { s: new Siatka(), r, e, n, id: b.id };
}
function zapisz(
  plik: string,
  nazwa: string,
  s: Siatka,
  e: number,
  n: number,
  zamiast: readonly string[],
  uniesienie = 0,
): void {
  const b = s.glb(nazwa);
  writeFileSync(`${cel}/modele/${plik}.glb`, b);
  const [p, q] = [zPL1992(e, n), zPL1992(e, n + 100)];
  // siatka PL-1992 jest lekko skręcona względem północy, więc model obraca się o ten kąt
  const obrot = (Math.atan2((q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180), q[1] - p[1]) * 180) / Math.PI;
  const gdzie = [Number(p[0].toFixed(7)), Number(p[1].toFixed(7))];
  modele.push({
    ...{ plik: `${plik}.glb`, nazwa, gdzie, obrot: Number(obrot.toFixed(2)), skala: 1, uniesienie },
    ...(zamiast.length ? { zamiast } : {}),
  });
  console.log(plik, s.p.length / 9, 'trójkątów', Math.round(b.length / 1024), 'kB');
}
/** Zwykły gmach na całym obrysie, z dodatkami. */
function dom(
  plik: string,
  nazwa: string,
  id: string,
  e: Elewacja,
  d: Dach,
  wiecej?: (m: Miejsce) => void,
  inaczej?: (p: Plat, L: number, az: number) => boolean,
  tol = 1,
): void {
  const m = miejsce(id, tol);
  gmach(m.s, m.r, e, d, inaczej);
  wiecej?.(m);
  zapisz(plik, nazwa, m.s, m.e, m.n, [m.id]);
}
const [PIASEK, KREM, BIEL] = ['#cbbd9f', '#e6dcc0', '#eeeae0'];
const [DACHOWKA, MIEDZ, LUPEK, BLACHA] = ['#a3553a', '#7fa995', '#4b4f55', '#8a8f92'];

/**
 * Ratusz: biała bryła z attyką, trzy piętra loggii od wschodu, a nad nimi poczet królów, zegar i koziołki. Wieża jest
 * ceglana do pierwszej galerii, wyżej tynkowana, a od drugiej galerii miedziana. Wysokości są z modelu powierzchni.
 */
function ratusz(): void {
  const m = miejsce('w30611684', 1.2);
  const { s } = m;
  const f = wzdluz([13, -15], [19.3, 4]);
  const [TYNK, DETAL, CIEN, CEGLA] = ['#e9e5da', '#c9c3b2', '#3d3a38', '#a4523c'];
  const [PATYNA, NIEBO, ROZ, ZLOTO] = ['#5f9c86', '#9fb6c6', '#c98d7c', '#d9ad3f'];
  const bok: Elewacja = {
    ...{ h: 19.4, pole: 3.7, okno: 1.35, tynk: TYNK, detal: DETAL, parter: 'bonie', wysParteru: 5.2 },
    pietra: [
      [7.2, 2.6],
      [12.8, 2.4],
    ],
    pilastry: [5.6, 18.8],
  };
  s.budynek(f.prost(0, 20, 3.4, 35.5), [-3, 19.4], TYNK, '#6d6f6c', (p, L) => elewacja(p, L, bok));
  // attyka: pas wici, gzyms i grzebień z palmet
  const grzebien = (p: Plat, L: number): void => {
    p(0, L, 19.3, 19.7, 0.35, DETAL);
    for (let u = 0.3; u < L - 0.5; u += 0.7) p(u, u + 0.42, 20.2, 21.5, 0.05, '#bcb9ae');
    p(0, L, 21.9, 22.3, 0.3, DETAL);
    const n = Math.max(1, Math.round(L / 1.55));
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) * L) / n;
      p(u - 0.62, u + 0.62, 22.3, 22.9, 0, TYNK);
      p(u - 0.36, u + 0.36, 22.9, 23.5, 0, TYNK);
      p(u - 0.46, u + 0.46, 23.5, 24.1, 0, TYNK);
    }
  };
  s.budynek(f.prost(-0.1, 20.1, 3.3, 35.6), [19.4, 22.3], TYNK, null, grzebien);
  polac(s, f.prost(0.6, 19.4, 4, 34.9), 20.4, [8, 1.2], '#6a5f58');

  // loggia: dwa piętra po pięć łuków i trzecie z dziesięcioma, wszystko na kolumnach przed ciemnym wnętrzem
  const SZER = 20 / 5;
  for (const [y0, y1] of [
    [0, 5.4],
    [5.4, 10.9],
    [10.9, 15.9],
  ] as const) {
    const ile = y0 > 9 ? 10 : 5;
    const w = 20 / ile;
    s.budynek(f.prost(0.3, 19.7, 3.3, 3.5), [y0, y1], CIEN, null);
    s.budynek(f.prost(0, 20, 0, 3.5), [y1 - 0.75, y1], y0 > 9 ? ROZ : TYNK, '#8d8a80', (p, L) => {
      p(0, L, y1 - 0.25, y1, 0.3, TYNK);
      if (y0 < 9 || L < 15) return;
      for (let u = 0.35; u < L - 0.4; u += 1) p(u, u + 0.45, y1 - 0.62, y1 - 0.32, 0.04, NIEBO);
    });
    for (let i = 0; i <= ile; i++) {
      const u = Math.min(19.7, Math.max(0.3, i * w));
      kolumna(s, f.p(u, 0.35), y0 > 9 ? 0.2 : 0.34, y0, y1 - 0.75 - w * 0.34, y0 > 9 ? '#8fb0a3' : '#ded9cc');
      if (y0 > 4 && i < ile)
        s.budynek(f.prost(i * w + 0.2, (i + 1) * w - 0.2, 0.2, 0.45), [y0, y0 + 0.95], TYNK, TYNK, (p, L) => {
          for (let k = 0.15; k < L - 0.2; k += 0.34) p(k, k + 0.16, y0 + 0.12, y0 + 0.8, 0.03, '#a9a598');
        });
    }
    // pełne naroża nad łukami
    for (let i = 0; i < ile; i++)
      for (let k = 0; k < 6; k++) {
        const c = Math.abs((k + 0.5) / 3 - 1);
        const wys = Math.sqrt(1 - c * c) * w * 0.34;
        s.budynek(
          f.prost((i + k / 6) * w, (i + (k + 1) / 6) * w, 0.05, 0.65),
          [y1 - 0.77 - w * 0.34 + wys, y1 - 0.7],
          y0 > 9 ? '#c4d0cd' : TYNK,
          null,
        );
      }
  }
  // pełne filary na końcach loggii i cokół pod kolumnami
  for (const [u0, u1] of [
    [-0.05, 0.75],
    [19.25, 20.05],
  ] as const)
    s.budynek(f.prost(u0, u1, 0.05, 3.5), [-3, 15.2], TYNK, null);
  s.budynek(f.prost(0, 20, 0, 3.5), [-3, 0.35], '#c9c3b2', '#a9a599');
  // złota krata balkonu i cofnięta ściana z królami w niebieskich wnękach
  s.budynek(f.prost(0.1, 19.9, 0.1, 0.25), [15.9, 17.1], '#cfc6a4', '#3f3d38', (p, L) => {
    for (let k = 0.2; k < L - 0.2; k += 0.5) p(k, k + 0.24, 16, 16.95, 0.03, '#a98d45');
  });
  s.budynek(f.prost(0, 20, 3.1, 3.5), [15.9, 22.3], TYNK, null, (p, L) => {
    if (L < 15) return;
    p(0, L, 16.2, 19.3, 0.03, ROZ);
    for (let i = 0; i < 12; i++) {
      if (i === 5 || i === 6) continue;
      const u = 1.9 + ((i + 0.5) * (L - 3.8)) / 12;
      p(u - 0.53, u + 0.53, 16.3, 18.5, 0.06, NIEBO);
      krag(p, u, 18.45, 0.53, 0.06, NIEBO);
      p(u - 0.3, u + 0.3, 16.5, 17.9, 0.1, i % 3 === 1 ? '#8f9aa6' : '#b9553f');
      krag(p, u, 18.15, 0.2, 0.12, '#dcb99a');
      p(u - 0.18, u + 0.18, 18.35, 18.5, 0.13, ZLOTO);
      p(u + 0.6, u + 0.74, 16.3, 19, 0.1, '#86a99c');
    }
    grzebien(p, L);
  });
  // trzy baszty: dwie okrągłe na rogach i środkowa, kwadratowa, z zegarem i koziołkami
  for (const u of [1.5, 18.5]) {
    const o = f.p(u, 4.2);
    trzon(s, foremny(...o, 1.75, 10, 0), [15.9, 28.4], TYNK, DETAL, [[25.6, 1.5, 0.45]]);
    for (const y of [19.4, 22.2, 24.9]) s.budynek(foremny(...o, 1.9, 10, 0), [y, y + 0.25], DETAL, DETAL);
    toczony(
      s,
      o,
      [
        [2.05, 28.4],
        [2, 28.9],
        [1.75, 29.8],
        [1.15, 30.6],
        [0.45, 31.1],
        [0.2, 31.9],
        [0, 32.2],
      ],
      12,
      PATYNA,
    );
  }
  s.budynek(f.prost(8.5, 11.5, 2.5, 5.5), [15.9, 28.6], TYNK, null, (p, L, nr) => {
    p(0, L, 25.5, 25.75, 0.12, DETAL);
    okienkoZLukiem(p, L / 2, 1.1, 26, 27.5, 0.05, CIEN);
    if (nr !== 0) return;
    p(0.25, L - 0.25, 19.7, 22.5, 0.2, '#1f2326');
    for (const [r, k] of [
      [1.2, ZLOTO],
      [1.08, '#1f2326'],
      [0.72, ZLOTO],
      [0.64, '#1f2326'],
      [0.36, ZLOTO],
    ] as const)
      krag(p, L / 2, 21.1, r, 0.22 + (1.2 - r) * 0.02, k);
    p(L / 2 - 0.05, L / 2 + 0.05, 21.1, 22, 0.26, ZLOTO);
    p(L / 2, L / 2 + 0.75, 21.05, 21.15, 0.26, ZLOTO);
    // herb króla pod zegarem
    p(L / 2 - 0.7, L / 2 + 0.7, 17.2, 19, 0.18, ZLOTO);
    p(L / 2 - 0.45, L / 2 + 0.45, 19, 19.45, 0.2, ZLOTO);
    // otwarte drzwiczki i koziołki na zielonej półce
    p(L / 2 - 0.55, L / 2 + 0.55, 23.1, 24.5, 0.05, CIEN);
    for (const k of [-0.95, 0.55]) p(L / 2 + k, L / 2 + k + 0.4, 23.1, 24.5, 0.3, '#4a342a');
    p(L / 2 - 0.75, L / 2 + 0.75, 22.85, 23.1, 0.7, '#3f8f6a');
    for (const k of [-0.34, 0.34]) {
      p(L / 2 + k - 0.2, L / 2 + k + 0.2, 23.35, 23.7, 0.5, '#f4f2ec');
      p(L / 2 + k * 0.5 - 0.08, L / 2 + k * 0.5 + 0.08, 23.65, 24.15, 0.5, '#f4f2ec');
      for (const q of [-0.16, 0.12]) p(L / 2 + k + q, L / 2 + k + q + 0.06, 23.1, 23.4, 0.5, '#f4f2ec');
    }
  });
  const srodek = f.p(10, 4);
  toczony(
    s,
    srodek,
    [
      [2.5, 28.6],
      [2.2, 29.2],
      [1.2, 30.2],
      [0.95, 30.6],
    ],
    4,
    PATYNA,
    45 - 18.3,
  );
  for (const q of foremny(...srodek, 0.75, 4, 45 - 18.3)) kolumna(s, q, 0.13, 30.6, 32, PATYNA);
  toczony(
    s,
    srodek,
    [
      [1.15, 32],
      [0.95, 32.6],
      [0.3, 33.1],
      [0.28, 33.6],
      [0, 34],
    ],
    4,
    PATYNA,
    45 - 18.3,
  );

  // wieża: ceglany kwadrat, tynkowane piętro z zegarem, miedziana latarnia z łukami, kolumienki i iglica
  const w: P2 = [-1.2, 4.9];
  const o = -19.6;
  s.budynek(foremny(...w, 7.1, 4, 45 + o), [0, 32.6], CEGLA, '#8f8b82', (p, L) => {
    for (let i = 0; i < 5; i++) {
      const u = ((i + 0.5) * L) / 5;
      okienkoZLukiem(p, u, 1.15, 23.5, 30.2, 0.03, '#86402f');
      p(u - 0.16, u + 0.16, 24, 29, 0.06, CEGLA);
    }
    p(0, L, 31.6, 32.1, 0.15, '#8f4532');
    p(0, L, 32.1, 32.6, 0.4, '#a7a296');
  });
  const galeria = (r: number, y: number, n: number, obrot: number, kamien: boolean): void => {
    s.budynek(foremny(...w, r, n, obrot), [y, y + 1.05], kamien ? '#a7a296' : '#2d3230', null, (p, L) => {
      if (!kamien) return;
      for (let k = 0.2; k < L - 0.2; k += 0.5) p(k, k + 0.22, y + 0.2, y + 0.85, 0.03, '#5c5850');
    });
    s.taras(foremny(...w, r, n, obrot), y + 0.15, '#8a8478');
  };
  galeria(7.1, 32.6, 4, 45 + o, true);
  s.budynek(foremny(...w, 5.5, 8, 22.5 + o), [32.6, 41.6], TYNK, null, (p, L, nr) => {
    p(0, L, 40.2, 40.5, 0.2, DETAL);
    p(0, L, 41.1, 41.6, 0.4, DETAL);
    if (nr % 2) return void okienkoZLukiem(p, L / 2, 0.8, 34, 35.4, 0.03, '#77736a');
    p(L / 2 - 1.55, L / 2 + 1.55, 36.3, 39.4, 0.06, '#2f5a4b');
    for (const [r, k] of [
      [1.4, ZLOTO],
      [1.28, '#2f5a4b'],
      [0.8, ZLOTO],
      [0.72, '#2f5a4b'],
    ] as const)
      krag(p, L / 2, 37.85, r, 0.09 + (1.4 - r) * 0.02, k);
    p(L / 2 - 0.05, L / 2 + 0.05, 37.85, 38.9, 0.13, ZLOTO);
    p(L / 2 - 0.75, L / 2, 37.8, 37.9, 0.13, ZLOTO);
  });
  galeria(5.7, 41.6, 8, 22.5 + o, false);
  s.budynek(foremny(...w, 4.3, 8, 22.5 + o), [41.6, 50.4], PATYNA, null, (p, L, nr) => {
    p(0, L, 45.8, 46.1, 0.2, '#4d8571');
    p(0, L, 49.7, 50.4, 0.5, '#4d8571');
    if (nr % 2) krag(p, L / 2, 47.7, 0.8, 0.08, ZLOTO);
    else okienkoZLukiem(p, L / 2, 1.9, 42, 46.6, 0.04, '#26302c');
  });
  toczony(
    s,
    w,
    [
      [5, 50.4],
      [4.4, 51],
      [2.9, 51.7],
      [2.7, 52.3],
    ],
    8,
    PATYNA,
    22.5 + o,
  );
  for (const q of foremny(...w, 2.1, 8, 22.5 + o)) kolumna(s, q, 0.24, 52.3, 58.8, PATYNA);
  s.budynek(foremny(...w, 0.9, 8, o), [52.3, 58.8], '#3f6f5f', null);
  toczony(
    s,
    w,
    [
      [2.75, 58.8],
      [2.6, 59.4],
      [1.7, 60.3],
      [0.85, 61.3],
      [0.95, 62.4],
      [0.55, 63.4],
      [0.6, 65.6],
      [0.25, 66.6],
      [0.1, 69],
    ],
    8,
    PATYNA,
    22.5 + o,
  );
  // orzeł na szczycie
  const ptak = sciana(foremny(...w, 1, 4, o), 108);
  s.budynek(ptak.prost(-0.6, 2, 0.6, 0.8), [69.6, 70.5], '#4a4f50', '#4a4f50');
  s.budynek(ptak.prost(0.45, 0.95, 0.5, 0.9), [69, 71.2], '#4a4f50', '#4a4f50');

  // schody i ganek przed loggią
  for (let k = 0; k < 4; k++)
    s.budynek(
      f.prost(SZER * 2 - 0.5 - k * 0.35, SZER * 3 + 0.5 + k * 0.35, -1.6 - k * 0.35, 0),
      [-3, 0.6 - k * 0.15],
      '#b9b3a5',
      '#c4beb0',
    );
  zapisz('ratusz', 'Ratusz', s, m.e, m.n, [m.id]);
}

/** Domki budnicze: wąskie kamieniczki z podcieniem na kolumnach, każda w innych barwach. */
function domkiBudnicze(): void {
  const m = miejsce('w343867707', 1.2);
  const { s } = m;
  const BARWY = [
    ['#c9683f', '#f0dcae'],
    ['#4f7d6a', '#e9dfbf'],
    ['#d8b25a', '#7d3f33'],
    ['#8f4a5c', '#ecd9b8'],
    ['#5f7fa0', '#f0e6c8'],
    ['#d9a08a', '#6d4038'],
    ['#b9443a', '#efdcae'],
    ['#e3d3a2', '#4f6a55'],
  ] as const;
  const rzad = (
    a: P2,
    b: P2,
    gleboko: number,
    ile: number,
    okapy: readonly number[],
    podcien: boolean,
    od: number,
  ): void => {
    const f = wzdluz(a, b);
    const w = Math.hypot(b[0] - a[0], b[1] - a[1]) / ile;
    for (let i = 0; i < ile; i++) {
      const [tynk, wzor] = BARWY[(i + od) % BARWY.length]!;
      const h = okapy[i % okapy.length]!;
      const [u0, u1] = [i * w, (i + 1) * w];
      const cofka = podcien ? 2.1 : 0;
      s.budynek(f.prost(u0, u1, cofka, gleboko), [-3, 3.5], podcien ? '#cdbfa6' : tynk, null, (p, L, nr) => {
        if (nr !== 0) return;
        p(0.35, L * 0.4, 0, 2.6, 0.05, '#4a3326');
        p(L * 0.5, L - 0.4, 0.8, 2.6, 0.05, SZYBA);
      });
      s.budynek(f.prost(u0, u1, 0, gleboko), [3.5, h], tynk, null, (p, L, nr) => {
        if (nr !== 0 && nr !== 2) return;
        p(0, L, h - 0.35, h, 0.3, wzor);
        p(0, L, 3.5, 3.85, 0.15, wzor);
        const pola = 3;
        for (let k = 0; k < pola; k++) {
          const u = ((k + 0.5) * L) / pola;
          for (const [y, g] of [
            [4.5, 1.7],
            [7.3, 1.5],
          ] as const) {
            if (y + g > h - 0.5) continue;
            p(u - 0.72, u + 0.72, y - 0.2, y + g + 0.2, 0.05, wzor);
            p(u - 0.5, u + 0.5, y, y + g, 0.08, SZYBA);
            p(u - 0.04, u + 0.04, y, y + g, 0.1, BIEL);
            p(u - 0.5, u + 0.5, y + g * 0.6, y + g * 0.6 + 0.07, 0.1, BIEL);
          }
        }
        // malowany fryz między piętrami
        for (let k = 0; k < 9; k++) {
          const u = ((k + 0.5) * L) / 9;
          p(u - 0.16, u + 0.16, 6.45, 6.95, 0.04, k % 2 ? wzor : '#f3ead2');
        }
        for (const u of [0.1, L - 0.1]) p(u - 0.1, u + 0.1, 3.9, h - 0.4, 0.06, wzor);
      });
      if (podcien) {
        // dwa łuki na trzech kolumnach
        for (let k = 0; k <= 2; k++)
          kolumna(s, f.p(u0 + Math.min(w - 0.25, Math.max(0.25, (k * w) / 2)), 0.3), 0.2, 0, 2.45, '#c9b998');
        for (let k = 0; k < 12; k++) {
          const c = Math.abs((((k % 6) + 0.5) / 6) * 2 - 1);
          s.budynek(
            f.prost(u0 + (k * w) / 12, u0 + ((k + 1) * w) / 12, 0.02, 0.5),
            [2.45 + Math.sqrt(1 - c * c) * 0.85, 3.55],
            tynk,
            null,
          );
        }
        s.taras(f.prost(u0, u1, 0, 2.2), 3.5, '#8d8271');
      }
      // dach kalenicą wzdłuż ulicy, lukarna i komin
      dwuspad(s, f.prost(u0, u1, -0.4, gleboko + 0.3), h, gleboko * 0.55, i % 3 === 1 ? '#8f4630' : DACHOWKA, tynk);
      const q = (u: number): P2[] => f.prost(u - 0.6, u + 0.6, 0.6, 2.4);
      s.budynek(q((u0 + u1) / 2), [h, h + 1.9], tynk, '#8f4630', (p, L, nr) => {
        if (nr === 0) p(0.25, L - 0.25, h + 0.75, h + 1.65, 0.05, SZYBA);
      });
      s.budynek(
        f.prost(u1 - 0.9, u1 - 0.35, gleboko * 0.55, gleboko * 0.55 + 0.6),
        [h + 1, h + gleboko * 0.55 + 1],
        '#9a5a45',
        '#3c3733',
      );
    }
  };
  // rząd od strony Ratusza i wschodniej pierzei, przodem do toru
  rzad([1.2, -26], [7, 24.8], 7.4, 9, [9.6, 10.4, 9.2, 10.8, 9.8], true, 0);
  zapisz('domki-budnicze', 'Domki budnicze', s, m.e, m.n, [m.id]);
  for (const [id, plik, a, b, g, od, okap] of [
    ['w343867705', 'domek-polnocny', [-4.3, 7.6], [-5.4, -0.5], 7.6, 3, [8.4]],
    ['w343867706', 'domek-srodkowy', [-2.6, 5.2], [-3.9, -3.2], 6.8, 6, [8]],
    ['w262840855', 'domek-poludniowy', [-5.3, -5.6], [4, -7.1], 12.8, 1, [9.6]],
  ] as const) {
    const q = miejsce(id, 1.2);
    const stara = s.p.length;
    void stara;
    const t = new Siatka();
    const kopia = { s: t };
    budka(kopia.s, a, b, g, od, okap[0]);
    zapisz(plik, 'Domki budnicze', t, q.e, q.n, [q.id]);
  }
  /** Pojedynczy dom na tyłach rzędu. */
  function budka(t: Siatka, a: P2, b: P2, g: number, od: number, h: number): void {
    const f = wzdluz(a, b);
    const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [tynk, wzor] = BARWY[od % BARWY.length]!;
    gmach(
      t,
      f.prost(0, L0, 0, g),
      {
        ...{ h, pole: 2.6, okno: 1, tynk, detal: wzor, wysParteru: 3.4 },
        pietra: [[4.4, 1.7]],
      },
      { kolor: DACHOWKA },
    );
    dwuspad(t, f.prost(-0.2, L0 + 0.2, -0.4, g + 0.4), h, 3.2, DACHOWKA, tynk);
  }
}

function waga(): void {
  const m = miejsce('w343867709', 1);
  const e: Elewacja = {
    ...{ h: 12.6, pole: 3.4, okno: 1.3, tynk: '#ece7da', detal: '#cdc5b3', parter: 'arkady', wysParteru: 4.6 },
    pietra: [[6.2, 3.4]],
    luki: [0],
  };
  const f = wzdluz([-15, -4], [-10.9, 8.4]);
  m.s.budynek(f.prost(13, 13.05, 0, 0.05), [0, 0.1], e.tynk, null);
  // korpus z wysokim dachem i ozdobnymi szczytami od zachodu i wschodu
  const g = wzdluz([-14.9, -3.9], [2.6, -8.4]);
  gmach(m.s, g.prost(0, 18, 0, 13.4), e, { kolor: DACHOWKA });
  dwuspad(m.s, g.prost(0.4, 17.6, -0.4, 13.8), 12.6, 10.6, '#b5502f', e.tynk);
  for (const u of [0, 17.3])
    for (let k = 0; k < 6; k++) {
      const w = 7 - k * 1.15;
      m.s.budynek(
        g.prost(u, u + 0.7, 6.7 - w, 6.7 + w),
        [12.6 + k * 1.85, 14.45 + k * 1.85],
        e.tynk,
        e.detal,
        (p, L) => {
          if (L < 1) return;
          p(0, L, 14.2 + k * 1.85, 14.45 + k * 1.85, 0.12, e.detal);
          for (let i = 0; i < 6 - k; i++)
            okienkoZLukiem(p, ((i + 0.5) * L) / (6 - k), 0.8, 13 + k * 1.85, 13.6 + k * 1.85, 0.05, e.detal);
        },
      );
    }
  // niższe skrzydło wschodnie
  gmach(m.s, g.prost(18, 26, 0.5, 14.5), { ...e, h: 10.6, pietra: [[5.6, 2.4]] }, { kolor: DACHOWKA, polac: [3.4, 3] });
  zapisz('waga-miejska', 'Waga Miejska', m.s, m.e, m.n, [m.id]);
}

function rynek(): void {
  ratusz();
  domkiBudnicze();
  waga();
  dom(
    'odwach',
    'Odwach',
    'w262848267',
    {
      ...{ h: 5.6, pole: 3.2, okno: 1.3, tynk: KREM, detal: BIEL },
      pietra: [[1.4, 2.5]],
    },
    { kolor: DACHOWKA, polac: [3.2, 1.8] },
    ({ s, r }) => {
      const f = sciana(r, 102);
      const m = f.L / 2;
      portyk(s, f, [m - 6.5, m + 6.5], 8, 2.6, [0.3, 4.9], 0.34, 0, BIEL, BLACHA);
      s.budynek(f.prost(m - 5, m + 5, -2.3, 0.6), [5.7, 7.6], KREM, BIEL, (p, L) => {
        if (L > 5) for (const k of [-3, 0, 3]) krag(p, L / 2 + k, 6.6, 0.6, 0.15, '#bfae86');
      });
    },
  );
  dom(
    'palac-dzialynskich',
    'Pałac Działyńskich',
    'w366976799',
    {
      ...{ h: 14.6, pole: 3.1, okno: 1.25, tynk: '#e6dcb8', detal: '#f0ead8', parter: 'bonie', wysParteru: 4.4 },
      pietra: [
        [5.8, 3.1],
        [10.4, 2.3],
      ],
      pilastry: [4.9, 13.9],
      naczolki: 0,
    },
    { kolor: DACHOWKA, polac: [4, 3] },
    ({ s, r }) => {
      const f = sciana(r, 100);
      // attyka z płaskorzeźbą i pelikanem na szczycie
      s.budynek(f.prost(0.6, f.L - 0.6, -0.15, 0.8), [14.6, 17.6], '#f0ead8', '#d9d2bd', (p, L) => {
        if (L < 5) return;
        p(0.6, L - 0.6, 15, 17, 0.06, '#c9b98d');
        for (let u = 1.2; u < L - 1; u += 0.95) p(u, u + 0.5, 15.2, 16.8, 0.12, '#f4eedd');
      });
      tympanon(s, f, [f.L / 2 - 4, f.L / 2 + 4], [-0.15, 0.8], 17.6, 2, '#f0ead8', '#d9d2bd');
      toczony(
        s,
        f.p(f.L / 2, 0.3),
        [
          [0.5, 19.4],
          [0.75, 20.2],
          [0.3, 21],
          [0.25, 21.6],
          [0, 21.9],
        ],
        8,
        '#f4eedd',
      );
    },
  );
  for (const [plik, nazwa, id] of [
    ['muzeum-wojskowe', 'Wielkopolskie Muzeum Wojskowe', 'w35273660'],
    ['galeria-arsenal', 'Galeria Miejska Arsenał', 'w35273661'],
  ] as const)
    dom(
      plik,
      nazwa,
      id,
      { h: 8.8, pole: 3.3, tynk: '#cfcbc0', detal: '#a9a59a', pietra: [] },
      { kolor: '#8b9492' },
      ({ s, r }) => {
        if (plik !== 'galeria-arsenal') return;
        // północna część ma trzy szklane dachy z białymi szczytami od strony Odwachu i Ratusza
        const f = sciana(r, 281);
        for (let k = 0; k < 3; k++) {
          const [u, v] = [0.3 + k * 8, 13];
          const q = (a: number, c: number, y: number): P3 => {
            const [e, n] = f.p(a, c);
            return [e, y, -n];
          };
          for (const c of [-0.3, v]) {
            const t = [q(u, c, 8.8), q(u + 8, c, 8.8), q(u + 4, c, 12.6)];
            s.sciana(c < 0 ? t : [...t].reverse(), BIEL);
          }
          for (const [a, b] of [
            [u, u + 4],
            [u + 8, u + 4],
          ] as const) {
            const t = [q(a, -0.3, 8.8), q(b, -0.3, 12.6), q(b, v, 12.6), q(a, v, 8.8)];
            s.sciana(a < b ? [...t].reverse() : t, '#93a9b1');
          }
        }
      },
      (p, L) => {
        p(0, L, 0, 3.4, 0.03, '#2f3a42');
        p(0, L, 3.4, 3.9, 0.3, '#e0dcd0');
        p(0, L, 8.3, 8.8, 0.3, '#e0dcd0');
        if (L > 2) for (let u = 0.2; u < L - 0.2; u += 1.1) p(u, u + 0.55, 4.3, 7.9, 0.12, '#8d8a82');
        if (L > 2) for (let u = 0; u < L; u += 3.3) p(u, u + 0.3, 0, 3.4, 0.2, '#e0dcd0');
        return true;
      },
    );
  dom(
    'palac-mielzynskich',
    'Pałac Mielżyńskich',
    'w129410803',
    {
      ...{ h: 15.6, pole: 3.2, okno: 1.25, tynk: '#e1c9a0', detal: '#f2ead6', parter: 'bonie', wysParteru: 4.6 },
      pietra: [
        [6, 3],
        [11.1, 2.4],
      ],
      pilastry: [5, 14.9],
      naczolki: 0,
    },
    { kolor: DACHOWKA, polac: [4.5, 4.6] },
    ({ s, r }) => {
      const f = sciana(r, 190);
      tympanon(s, f, [f.L / 2 - 4, f.L / 2 + 4], [-0.3, 3], 15.6, 2.6, '#f2ead6', DACHOWKA);
    },
  );
  dom(
    'palac-gorkow',
    'Pałac Górków',
    'cf9e68a6-c76a',
    {
      ...{ h: 15, pole: 3.6, okno: 1.3, tynk: '#d9c7a4', detal: '#b39a72', wysParteru: 4.4 },
      pietra: [
        [5.8, 2.6],
        [10.6, 2.4],
      ],
    },
    { kolor: '#9a4f38', polac: [4.5, 5] },
    ({ s, r }) => {
      // renesansowy portal
      const f = sciana(r, 284);
      s.budynek(f.prost(4, 8, -0.5, 0.2), [-3, 5.4], '#c9b083', '#b39a72', (p, L) => {
        if (L > 3) okienkoZLukiem(p, L / 2, 2.2, 0, 2.6, 0.06, '#3b2c22');
      });
    },
  );
}

/** Fronty kamienic przy Starym Rynku: kolory, szczyty i liczba okien ze zdjęć, wysokości gzymsów z modelu powierzchni. */
interface Kamienica extends Front {
  readonly id: string;
  /** Który odcinek ściany, gdy jeden obrys z mapy to kilka kamienic (ułamki długości). */
  readonly cz?: P2;
}
const fronty: Array<{ id: string; sciana: string }> = [];
function pierzeja(plik: string, nazwa: string, az: number, domy: readonly Kamienica[], [x, y]: P2): void {
  const s = new Siatka();
  const [e0, n0] = doPL1992([16.9335, 52.4083]);
  const [e, n] = [Math.round(e0 + x), Math.round(n0 + y)];
  for (const d of domy) {
    const b = mapa.budynki.find((v) => v.id === d.id);
    if (!b) throw new Error(`Na mapie nie ma kamienicy ${d.id}.`);
    const r = b.obrys.map((p): P2 => {
      const q = doPL1992(p);
      return [q[0] - e, q[1] - n];
    });
    // front to ściana najdalej wysunięta w stronę placu, a nie najdłuższa
    const k = prosciej(r, 0.7);
    const t = (az * Math.PI) / 180;
    const sciany = k
      .map((p, i) => [p, k[(i + 1) % k.length]!] as const)
      .filter(
        ([p, q]) => Math.abs(((azymut(p, q) - az + 540) % 360) - 180) < 16 && Math.hypot(q[0] - p[0], q[1] - p[1]) > 3,
      )
      .map(([p, q]) => ({ p, q, w: (p[0] + q[0]) * Math.sin(t) + (p[1] + q[1]) * Math.cos(t) }))
      .sort((u, v) => v.w - u.w);
    if (!sciany[0]) throw new Error(`Dom ${d.id} nie ma ściany od strony placu.`);
    const { p: a0, q: b0 } = sciany[0];
    const f = { ...wzdluz(a0, b0), L: Math.hypot(b0[0] - a0[0], b0[1] - a0[1]) };
    fronty.push({ id: d.id, sciana: d.tynk });
    const [a, c] = d.cz ?? [0, 1];
    kamienica(s, f, [f.L * a, f.L * c], 0, d);
  }
  zapisz(plik, nazwa, s, e, n, []);
}
function pierzeje(): void {
  const W = (n: string): string => `w${n}`;
  const [BIALY, KREMOWY] = ['#eee9dc', '#e9ddbd'];
  const DACH = {
    okap: 15.6,
    pietra: [
      [4.7, 2],
      [8.4, 2],
      [12.1, 1.5],
    ],
  } as const;
  pierzeja(
    'pierzeja-wschodnia',
    'Pierzeja wschodnia Starego Rynku',
    281,
    [
      {
        id: W('366976786'),
        tynk: '#8f2f2c',
        detal: KREMOWY,
        parter: KREMOWY,
        okap: 12.2,
        osie: 3,
        pilastry: true,
        szczyt: 'attyka',
        wysSzczytu: 5,
        oknaSzczytu: 3,
      },
      {
        id: W('366976813'),
        cz: [0, 0.41],
        tynk: '#8592a8',
        detal: BIALY,
        okap: 12.4,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 4,
        oknaSzczytu: 2,
      },
      {
        id: W('366976813'),
        cz: [0.41, 1],
        tynk: '#b99a63',
        detal: '#dccfb4',
        okap: 12.2,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 6.2,
      },
      {
        id: W('366976787'),
        ...DACH,
        okap: 14.2,
        pietra: [
          [4.6, 1.9],
          [8, 1.8],
          [11.2, 1.4],
        ],
        tynk: '#cfc3a2',
        detal: KREMOWY,
        osie: 3,
        pilastry: true,
      },
      {
        id: W('366976788'),
        tynk: '#c08a8c',
        detal: '#ead9cf',
        okap: 12,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 5,
        oknaSzczytu: 2,
      },
      {
        id: W('366976789'),
        tynk: '#d3cb93',
        detal: '#efe7c6',
        parter: '#4f6a52',
        okap: 12,
        osie: 3,
        szczyt: 'prosty',
        wysSzczytu: 2.6,
      },
      { id: W('366976790'), ...DACH, tynk: '#d9cba3', detal: '#efe6cc', parter: '#c9bea2', osie: 3 },
      { id: W('366976791'), tynk: '#d08e8e', detal: '#f1e4da', okap: 13, osie: 2, szczyt: 'naczolek', wysSzczytu: 5.6 },
      {
        id: W('107589141'),
        tynk: '#d6caa6',
        detal: '#efe7d2',
        okap: 12.2,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 5.6,
        oknaSzczytu: 2,
        arkady: true,
      },
    ],
    [80, 0],
  );
  pierzeja(
    'pierzeja-zachodnia',
    'Pierzeja zachodnia Starego Rynku',
    102,
    [
      { id: W('118031182'), ...DACH, tynk: '#b98e6c', detal: '#e2d3b6', pasy: '#a4532f', osie: 3 },
      {
        id: W('366976808'),
        cz: [0, 0.3],
        tynk: '#9aa08f',
        detal: '#e3dfce',
        okap: 12.6,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 4.4,
      },
      {
        id: W('366976808'),
        cz: [0.3, 0.62],
        tynk: '#d9b45a',
        detal: '#efe3c0',
        okap: 12.6,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 4.8,
        oknaSzczytu: 2,
      },
      {
        id: W('366976808'),
        cz: [0.62, 1],
        tynk: '#b98c6e',
        detal: '#7f8468',
        okap: 12.4,
        osie: 3,
        pilastry: true,
        szczyt: 'okragly',
        wysSzczytu: 6,
      },
    ],
    [-58, 45],
  );
  // Dla tych trzech rzędów wysokości są zmierzone, a kolory i szczyty częściowo dobrane: nie każdy dom widać na zdjęciach.
  pierzeja(
    'pierzeja-wschodnia-2',
    'Pierzeja wschodnia Starego Rynku',
    281,
    [
      {
        id: W('366976812'),
        cz: [0, 0.5],
        tynk: '#c99a92',
        detal: '#ecdcd2',
        okap: 12.6,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 5.2,
      },
      {
        id: W('366976812'),
        cz: [0.5, 1],
        tynk: '#d9cda8',
        detal: '#efe8d6',
        okap: 12.6,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 5.2,
      },
      {
        id: W('366976792'),
        tynk: '#a9b39a',
        detal: '#eee9dc',
        okap: 12.8,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 4.6,
        oknaSzczytu: 2,
      },
      { id: W('366976793'), tynk: '#d8b873', detal: '#e9ddbd', okap: 12.8, osie: 2, szczyt: 'okragly', wysSzczytu: 5 },
      {
        id: W('366976794'),
        tynk: '#b7746a',
        detal: '#e9ddbd',
        okap: 12.8,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 4.8,
      },
      {
        id: W('366976795'),
        tynk: '#cfc6ab',
        detal: '#eee9dc',
        okap: 13,
        osie: 3,
        szczyt: 'attyka',
        wysSzczytu: 4,
        oknaSzczytu: 3,
      },
      {
        id: W('366976803'),
        tynk: '#8fa0a6',
        detal: '#eee9dc',
        okap: 12.8,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 5.4,
        oknaSzczytu: 2,
      },
    ],
    [65, -60],
  );
  pierzeja(
    'pierzeja-poludniowa',
    'Pierzeja południowa Starego Rynku',
    10,
    [
      {
        id: W('129373867'),
        tynk: '#d9c79a',
        detal: '#eee9dc',
        okap: 12.8,
        osie: 3,
        szczyt: 'naczolek',
        wysSzczytu: 5,
        oknaSzczytu: 2,
      },
      {
        id: W('129373828'),
        tynk: '#a9786a',
        detal: '#e9ddbd',
        okap: 12.6,
        osie: 2,
        szczyt: 'falisty',
        wysSzczytu: 4.6,
      },
      {
        id: W('129373837'),
        tynk: '#93a58c',
        detal: '#eee9dc',
        okap: 12.8,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 4.4,
      },
      { id: W('129373807'), tynk: '#d3b06a', detal: '#e9ddbd', okap: 13.4, osie: 2, szczyt: 'falisty', wysSzczytu: 5 },
      {
        id: W('366981502'),
        tynk: '#c7bca6',
        detal: '#eee9dc',
        okap: 15.6,
        osie: 2,
        pietra: [
          [4.7, 2],
          [8.4, 2],
          [12.1, 1.5],
        ],
      },
      {
        id: W('366981499'),
        tynk: '#b98a76',
        detal: '#e9ddbd',
        okap: 14.6,
        osie: 3,
        szczyt: 'naczolek',
        wysSzczytu: 5,
        pilastry: true,
      },
      {
        id: W('129373841'),
        tynk: '#d8cfb4',
        detal: '#eee9dc',
        okap: 17.2,
        osie: 3,
        pietra: [
          [4.9, 2.2],
          [8.9, 2.1],
          [12.9, 1.8],
        ],
        pilastry: true,
      },
      {
        id: W('129373842'),
        cz: [0, 0.5],
        tynk: '#9fb0ae',
        detal: '#eee9dc',
        okap: 13.2,
        osie: 2,
        szczyt: 'falisty',
        wysSzczytu: 4.4,
      },
      {
        id: W('129373842'),
        cz: [0.5, 1],
        tynk: '#c9b18a',
        detal: '#eee9dc',
        okap: 13.2,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 4.4,
      },
      {
        id: W('129373860'),
        tynk: '#c77f6a',
        detal: '#e9ddbd',
        okap: 13.4,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 5,
        oknaSzczytu: 2,
      },
      {
        id: W('129373818'),
        tynk: '#c29a4f',
        detal: '#5f7a5c',
        okap: 13,
        osie: 3,
        szczyt: 'okragly',
        wysSzczytu: 5.2,
        oknaSzczytu: 2,
        pilastry: true,
      },
      {
        id: W('129373835'),
        tynk: '#8c6a5e',
        detal: '#6d5148',
        okap: 12.6,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 4.6,
      },
      {
        id: W('129373844'),
        tynk: '#e3cf86',
        detal: '#f0ece2',
        okap: 12.4,
        osie: 4,
        szczyt: 'falisty',
        wysSzczytu: 5.4,
        oknaSzczytu: 2,
      },
      {
        id: W('129373852'),
        tynk: '#cbbf9f',
        detal: '#eee9dc',
        okap: 13.2,
        osie: 4,
        szczyt: 'attyka',
        wysSzczytu: 4.6,
        oknaSzczytu: 3,
      },
    ],
    [-8, -72],
  );
  pierzeja(
    'pierzeja-polnocna',
    'Pierzeja północna Starego Rynku',
    189,
    [
      {
        id: W('366976797'),
        cz: [0, 0.5],
        tynk: '#cdb58c',
        detal: '#e9ddbd',
        okap: 13.4,
        osie: 2,
        szczyt: 'okragly',
        wysSzczytu: 5,
      },
      {
        id: W('366976797'),
        cz: [0.5, 1],
        tynk: '#93a3a0',
        detal: '#e9ddbd',
        okap: 13.4,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 5,
      },
      {
        id: W('129410808'),
        tynk: '#a8b5bd',
        detal: '#eee9dc',
        okap: 12.8,
        osie: 2,
        szczyt: 'naczolek',
        wysSzczytu: 4.4,
        oknaSzczytu: 2,
      },
      {
        id: W('366976807'),
        tynk: '#d9cfae',
        detal: '#eee9dc',
        okap: 15.2,
        osie: 6,
        pietra: [
          [4.7, 2],
          [8.3, 2],
          [11.9, 1.5],
        ],
      },
      { id: W('366976798'), tynk: '#b9806c', detal: '#e9ddbd', okap: 12.8, osie: 2, szczyt: 'falisty', wysSzczytu: 5 },
      {
        id: W('129410834'),
        tynk: '#8f9a7c',
        detal: '#d9cfae',
        okap: 13.6,
        osie: 3,
        szczyt: 'falisty',
        wysSzczytu: 4.8,
      },
      {
        id: W('366976802'),
        tynk: '#c49384',
        detal: '#e9ddbd',
        okap: 16.6,
        osie: 3,
        pietra: [
          [4.8, 2.1],
          [8.7, 2.1],
          [12.6, 1.7],
        ],
      },
      {
        id: W('366976811'),
        tynk: '#b49a72',
        detal: '#e9ddbd',
        okap: 18.4,
        osie: 2,
        pietra: [
          [4.9, 2.4],
          [9.3, 2.4],
          [13.7, 2],
        ],
      },
      {
        id: W('366976804'),
        tynk: '#a38a68',
        detal: '#d8c8a4',
        okap: 17,
        osie: 4,
        pietra: [
          [4.9, 2.2],
          [8.8, 2.1],
          [12.7, 1.7],
        ],
        pilastry: true,
      },
      {
        id: W('366976800'),
        tynk: '#d6c9a0',
        detal: '#eee9dc',
        okap: 13.8,
        osie: 4,
        szczyt: 'attyka',
        wysSzczytu: 4.4,
        oknaSzczytu: 3,
      },
      {
        id: W('366976805'),
        tynk: '#b8a07a',
        detal: '#e9ddbd',
        okap: 14.6,
        osie: 4,
        szczyt: 'naczolek',
        wysSzczytu: 4.6,
        oknaSzczytu: 2,
      },
    ],
    [20, 64],
  );
}

function wolnosci(): void {
  dom(
    'biblioteka-raczynskich',
    'Biblioteka Raczyńskich',
    'w169874406',
    {
      ...{ h: 15.2, pole: 3.25, okno: 1.45, tynk: '#e4dac2', detal: '#f1ebdb', parter: 'bonie', wysParteru: 5 },
      pietra: [
        [6.3, 3],
        [10.8, 1.9],
      ],
    },
    { kolor: MIEDZ, polac: [5, 1.9] },
    ({ s, r }) => {
      // dwanaście par kolumn wielkiego porządku od strony placu
      const f = sciana(r, 190);
      const n = 12;
      for (let i = 0; i < n; i++)
        for (const k of [-0.42, 0.42]) {
          const u = 1.3 + ((f.L - 2.6) * i) / (n - 1) + k;
          kolumna(s, f.p(u, -0.9), 0.33, 5.3, 13.9, '#f1ebdb');
        }
      s.budynek(f.prost(-0.1, f.L + 0.1, -1.5, 0.2), [-3, 5.3], '#dccfb2', '#f1ebdb', (p, L) => {
        if (L < 9) return;
        for (let y = 0.8; y < 4.8; y += 0.62) p(0, L, y, y + 0.07, 0.03, '#b8aa8a');
        for (let i = 0; i < 11; i++)
          okienkoZLukiem(
            p,
            1.3 + ((L - 2.6) * (i + 0.5)) / 11,
            1.6,
            i === 5 ? 0 : 1.1,
            3.3,
            0.06,
            i === 5 ? '#4a3326' : SZYBA,
          );
      });
      s.budynek(f.prost(-0.1, f.L + 0.1, -1.5, 0.2), [13.9, 15.5], '#f1ebdb', '#d9d2bd', (p, L) =>
        p(0, L, 15.1, 15.5, 0.35, '#e4dac2'),
      );
      s.budynek(f.prost(0, f.L, -1.2, -0.9), [15.5, 16.7], '#f1ebdb', '#f1ebdb', (p, L) => {
        for (let u = 0.3; u < L - 0.3; u += 0.6) p(u, u + 0.26, 15.7, 16.5, 0.03, '#b8aa8a');
      });
    },
  );
  dom(
    'biblioteka-nowe-skrzydlo',
    'Biblioteka Raczyńskich, nowe skrzydło',
    'w434850919',
    { h: 21.8, pole: 2.2, tynk: '#d5d0c4', detal: '#c2bcae', pietra: [] },
    { kolor: '#84898a' },
    undefined,
    (p, L) => {
      p(0, L, 0, 21, 0.03, '#39464f');
      for (let y = 4; y < 21; y += 4.2) p(0, L, y, y + 0.35, 0.08, '#bdb7a8');
      for (let u = 0; u < L - 0.2; u += L > 3 ? 1.15 : 5) p(u, u + 0.42, 0, 21.8, 0.28, '#d9d4c8');
      p(0, L, 21, 21.8, 0.3, '#d9d4c8');
      return true;
    },
  );
  const bazar: Elewacja = {
    ...{ h: 17.6, pole: 3.3, okno: 1.3, tynk: '#d8c8a6', detal: '#efe6d0', parter: 'witryny', wysParteru: 5 },
    pietra: [
      [6.3, 2.9],
      [10.6, 2.4],
      [14, 1.9],
    ],
    pilastry: [5.3, 16.8],
    naczolki: 0,
  };
  dom(
    'bazar-zachodni',
    'Hotel Bazar',
    'w363880985',
    { ...bazar, h: 19.4 },
    { kolor: LUPEK, polac: [3, 3.6] },
    ({ s, r }) => {
      // kopuła na narożniku od strony placu
      const f = sciana(r, 295);
      toczony(
        s,
        f.p(2.6, 2.6),
        [
          [3.2, 19.4],
          [3.2, 21],
          [2.7, 23],
          [1.5, 24.8],
          [0.3, 25.6],
          [0.05, 28],
        ],
        10,
        '#5d7c70',
      );
    },
  );
  dom('bazar-wschodni', 'Hotel Bazar', 'w363880964', bazar, { kolor: LUPEK, polac: [3, 2.8] });

  // Muzeum Narodowe: stary gmach od południa i nowe skrzydło od północy
  const mn = miejsce('w35276947', 1.2);
  const [stary, nowy]: [P2[], P2[]] = [
    [
      [-32.3, -67.3],
      [30.2, -71.8],
      [32.8, -31],
      [20, -30.5],
      [20.6, -25],
      [-29, -21.8],
    ],
    [
      [-22.6, -22],
      [20.5, -25],
      [23.8, 29.5],
      [29.9, 29],
      [32.4, 71.8],
      [19.2, 72.8],
      [18.5, 60.8],
      [-17, 63],
    ],
  ];
  gmach(
    mn.s,
    stary,
    {
      ...{ h: 17.4, pole: 5, okno: 2.3, tynk: PIASEK, detal: '#e0d5ba', parter: 'bonie', wysParteru: 6 },
      pietra: [[8, 5.4]],
      pilastry: [6.3, 16.6],
      naczolki: 0,
    },
    { kolor: '#8fa69a', polac: [7, 4.2] },
  );
  const front = sciana(stary, 274);
  const srodek = front.L / 2;
  mn.s.budynek(front.prost(srodek - 8.5, srodek + 8.5, -1.6, 2), [-3, 20.4], PIASEK, '#8fa69a', (p, L) => {
    if (L < 10) return;
    p(0, L, 17, 17.5, 0.4, '#e0d5ba');
    p(0, L, 19.9, 20.4, 0.4, '#e0d5ba');
    // mozaika w pasie pod gzymsem i trzy wysokie łuki
    for (let i = 0; i < 14; i++)
      p(0.9 + i * 1.1, 1.8 + i * 1.1, 17.8, 19.6, 0.06, ['#3f6079', '#b58a3a', '#7d4a3f'][i % 3]!);
    for (let i = 0; i < 3; i++) {
      okienkoZLukiem(p, ((i + 0.5) * L) / 3, 3.8, 0.4, 3.2, 0.05, '#4a3b2d');
      okienkoZLukiem(p, ((i + 0.5) * L) / 3, 3.2, 7.6, 13, 0.06, SZYBA);
    }
  });
  for (let i = 0; i < 4; i++) kolumna(mn.s, front.p(srodek - 7.9 + i * 5.27, -2), 0.5, 6.4, 16.9, '#e0d5ba');
  for (const u of [srodek - 7.6, srodek, srodek + 7.6])
    toczony(
      mn.s,
      front.p(u, -0.8),
      [
        [0.5, 20.4],
        [0.55, 21.6],
        [0.25, 22.4],
        [0.3, 22.9],
        [0, 23.3],
      ],
      8,
      '#d9cdb0',
    );
  for (let k = 0; k < 6; k++)
    mn.s.budynek(
      front.prost(srodek - 7 - k * 0.4, srodek + 7 + k * 0.4, -2.6 - k * 0.4, 0),
      [-3, 1.2 - k * 0.2],
      '#b5aa92',
      '#c3b89f',
    );
  gmach(
    mn.s,
    nowy,
    { h: 12.4, pole: 6, tynk: '#a8a39a', detal: '#8d8880', pietra: [] },
    { kolor: '#7f8482' },
    (p, L) => {
      p(0, L, 11.6, 12.4, 0.2, '#8d8880');
      for (let y = 1.6; y < 11.6; y += 1.6) p(0, L, y, y + 0.05, 0.02, '#87827a');
      if (L > 8) for (let u = 3; u < L - 4; u += 7.4) p(u, u + 1.5, 1, 11, 0.05, '#2f3b44');
      return true;
    },
  );
  zapisz('muzeum-narodowe', 'Muzeum Narodowe', mn.s, mn.e, mn.n, [mn.id]);

  dom(
    'arkadia',
    'Arkadia',
    'w353261367',
    {
      ...{ h: 14.4, pole: 4, okno: 1.9, tynk: '#e2d8c2', detal: '#f0eadb', parter: 'arkady', wysParteru: 5.4 },
      pietra: [[6.9, 4.4]],
      luki: [0],
      pilastry: [5.8, 13.6],
    },
    { kolor: BLACHA },
    ({ s, r }) => {
      const f = sciana(r, 97);
      const g = wzdluz([-21, 5], [-17.9, -14]);
      gmach(
        s,
        g.prost(0, 20, 0, 23),
        { h: 21.6, pole: 4, okno: 1.6, tynk: '#e2d8c2', detal: '#f0eadb', pietra: [[16.4, 3]], luki: [0] },
        { kolor: '#767b7e', polac: [5, 3.4] },
        undefined,
        10,
      );
      void f;
      const w = sciana(r, 6);
      portyk(s, w, [w.L / 2 - 9, w.L / 2 + 9], 6, 2.6, [5.6, 13], 0.5, 3.4, '#f0eadb', BLACHA);
    },
    undefined,
    1.4,
  );
  dom(
    'teatr-polski',
    'Teatr Polski',
    'w104781039',
    {
      ...{ h: 15.6, pole: 3.6, okno: 1.5, tynk: '#dccdaa', detal: '#f0e8d2', parter: 'bonie', wysParteru: 4.8 },
      pietra: [
        [6.3, 3.6],
        [11.8, 1.8],
      ],
      luki: [0],
      pilastry: [5.2, 14.8],
    },
    { kolor: LUPEK, polac: [3.4, 2.6] },
    ({ s, r }) => {
      s.budynek(wzdluz([-13, -7], [9, -10.2]).prost(0, 20, 0, 24), [12, 20.6], '#cdbd99', null, (p, L) =>
        p(0, L, 20, 20.6, 0.3, '#f0e8d2'),
      );
      czterospad(s, wzdluz([-13, -7], [9, -10.2]).prost(-0.5, 20.5, -0.5, 24.5), 20.6, 3.6, LUPEK);
      const f = sciana(r, 189);
      tympanon(s, f, [0.2, f.L - 0.2], [-0.4, 6], 15.6, 3.4, '#f0e8d2', LUPEK);
      for (let i = 0; i < 4; i++) kolumna(s, f.p(1.2 + ((f.L - 2.4) * i) / 3, -0.6), 0.4, 5.2, 14.8, '#f0e8d2');
    },
  );

  // Fontanna Wolności: dwa wygięte skrzydła z siatki, między nimi woda
  const fo = new Siatka();
  const [fe, fn] = doPL1992([16.9335 + -360 / 67931, 52.4083 + -30 / 111270]);
  toczony(
    fo,
    [0, 0],
    [
      [10.5, -1],
      [10.5, 0.45],
      [9.9, 0.45],
      [9.9, 0.25],
      [0, 0.25],
    ],
    32,
    (k) => (k < 2 ? '#8e8c86' : k === 2 ? '#6f6d68' : '#4f7f90'),
  );
  for (const z of [1, -1]) {
    const plat = (t: number, h: number): P3 => {
      const a = -0.95 + 1.9 * t;
      const r = 6.2 - h * 0.28;
      return [z * (r * Math.cos(a) - 1.6), 0.3 + h, -(z * r * Math.sin(a))];
    };
    const wys = (t: number): number => 3.2 + 6 * Math.sin(Math.PI * (0.18 + 0.64 * t)) * (0.55 + 0.45 * t);
    for (let i = 0; i < 18; i++)
      for (let j = 0; j < 7; j++) {
        const [a, b] = [i / 18, (i + 1) / 18];
        const q = [
          plat(a, (wys(a) * j) / 7),
          plat(b, (wys(b) * j) / 7),
          plat(b, (wys(b) * (j + 1)) / 7),
          plat(a, (wys(a) * (j + 1)) / 7),
        ];
        const barwa = (i + j) % 2 ? '#c8d3d4' : '#e6ecec';
        fo.sciana(q, barwa);
        fo.sciana([...q].reverse(), barwa);
      }
  }
  zapisz('fontanna-wolnosci', 'Fontanna Wolności', fo, fe, fn, []);
}

function swietyMarcin(): void {
  // Okrąglak: walec z pionowych prefabrykatów, przeszklony parter i cofnięte ostatnie piętro
  const ok = miejsce('w246117826', 0.05);
  const O: P2 = [0.2, 0.4];
  const pasy = (r: number, y0: number, y1: number): void =>
    ok.s.budynek(foremny(...O, r, 44), [y0, y1], '#e7e4da', '#b9bbb6', (p, L) => {
      for (let y = y0 + 0.9; y + 2.2 < y1; y += 3.9) {
        p(0.3, L - 0.3, y, y + 2.4, 0.04, '#33444f');
        p(L / 2 - 0.05, L / 2 + 0.05, y, y + 2.4, 0.07, '#d8d5ca');
      }
      p(0, 0.16, y0, y1, 0.28, '#f2efe6');
    });
  ok.s.budynek(foremny(...O, 13.4, 44), [-3, 5.2], '#33444f', null, (p) => p(0, 0.2, -3, 5.2, 0.12, '#cfccc2'));
  ok.s.budynek(foremny(...O, 14.8, 44), [5, 5.8], '#f2efe6', '#f2efe6');
  pasy(14.2, 5.8, 37.4);
  ok.s.budynek(foremny(...O, 14.6, 44), [37.4, 38], '#f2efe6', '#b9bbb6');
  pasy(8.2, 38, 42);
  zapisz('okraglak', 'Okrąglak', ok.s, ok.e, ok.n, [ok.id]);
  dom(
    'kwadraciak',
    'Kwadraciak',
    'w107771654',
    { h: 22, pole: 2.9, tynk: '#dcd8cc', detal: '#b9b5a9', pietra: [] },
    { kolor: '#9b9d99' },
    undefined,
    (p, L) => {
      p(0, L, 0, 3.8, 0.04, '#33444f');
      for (let y = 4.6; y < 20; y += 3.6)
        for (let u = 0.35; u < L - 1; u += 1.45) p(u, u + 1, y, y + 2.2, 0.05, '#33444f');
      p(0, L, 21.3, 22, 0.25, '#f0ede2');
      return true;
    },
  );

  // pięć wieżowców Alfy na wspólnym niskim pasażu
  const wieza = (s: Siatka, [x, y]: P2): void => {
    const f = wzdluz([x + 6.4 + 3.95, y - 13 + 1.95], [x + 6.4 - 3.95, y + 13 + 1.95]);
    void f;
    const a = (17.5 * Math.PI) / 180;
    const q = (u: number, v: number): P2 => [
      x + u * Math.cos(a) + v * Math.sin(a),
      y - u * Math.sin(a) + v * Math.cos(a),
    ];
    s.budynek(
      [q(-6.6, -13.6), q(6.6, -13.6), q(6.6, 13.6), q(-6.6, 13.6)],
      [9.5, 42.4],
      '#d9d5c9',
      '#8b8e8c',
      (p, L) => {
        const dlugi = L > 20;
        for (let k = 0; k < 11; k++) {
          const w = 10.6 + k * 2.88;
          if (dlugi) {
            p(0.5, L - 0.5, w, w + 1.65, 0.05, '#40505b');
            for (let u = 0.5; u < L - 0.4; u += 1.65) p(u, u + 0.2, w, w + 1.65, 0.1, '#c9c5b9');
            for (let u = 2; u < L - 2; u += 6.6) p(u, u + 1.65, w - 1.05, w - 0.1, 0.07, '#b7856a');
          } else p(L * 0.42, L * 0.58, w, w + 1.6, 0.05, '#40505b');
        }
        p(0, L, 41.5, 42.8, 0.2, '#eceade');
      },
    );
    s.budynek([q(-3, -4), q(3, -4), q(3, 4), q(-3, 4)], [42.4, 45.4], '#b9b6ab', '#8b8e8c');
  };
  for (const [id, plik, wieze] of [
    ['w751066248', 'alfa-2', [[-2, 2.4]]],
    ['w751066249', 'alfa-1', [[1.3, 2.8]]],
    ['w751066250', 'alfa-3', [[-8.4, 3.9]]],
    ['w751066251', 'alfa-4', [[-4.8, 3.3]]],
  ] as const)
    dom(
      plik,
      'Domy Towarowe Alfa',
      id,
      { h: 9.8, pole: 4, tynk: '#cfcbbf', detal: '#e5e2d7', pietra: [] },
      { kolor: '#8b8e8c' },
      ({ s }) => wieze.forEach((w) => wieza(s, w)),
      (p, L) => {
        p(0, L, 0.3, 3.8, 0.04, '#33424d');
        p(0, L, 3.8, 4.6, 0.5, '#e5e2d7');
        p(0, L, 5.4, 8.6, 0.04, '#40505b');
        for (let u = 0; u < L; u += 2.1) p(u, u + 0.25, 4.6, 9.8, 0.15, '#e5e2d7');
        p(0, L, 9.1, 9.8, 0.25, '#e5e2d7');
        return true;
      },
    );

  // Zamek Cesarski: skrzydła wokół dziedzińca, gmach reprezentacyjny od wschodu, wieża zegarowa od zachodu
  const z = miejsce('0e24128d', 1);
  const f = wzdluz([-40, -6], [-1.5, -12.1]);
  const [KAMIEN, FUGA, JASNIEJSZY] = ['#a79c88', '#877d6b', '#bdb29c'];
  const mur: Elewacja = {
    ...{ h: 21, pole: 4.4, okno: 1.7, tynk: KAMIEN, detal: JASNIEJSZY, parter: 'bonie', wysParteru: 5.6 },
    pietra: [
      [7, 4],
      [13.4, 3.6],
    ],
    luki: [0, 1],
  };
  const skrzydlo = (u0: number, u1: number, v0: number, v1: number, h: number, w: number, d: number): void =>
    gmach(z.s, f.prost(u0, u1, v0, v1), { ...mur, h }, { kolor: LUPEK, polac: [d, w] });
  skrzydlo(1, 57, 0, 13.5, 21, 8.5, 6.2);
  skrzydlo(-14, 57, 38.5, 51.5, 24, 6.5, 6);
  skrzydlo(-14, 1, -12.5, 51.5, 21.5, 7.5, 6.6);
  skrzydlo(57, 92, -27, 33, 24.5, 6.5, 8);
  skrzydlo(57, 98, 33, 57, 24, 5, 8);
  // wysoki szczyt sali tronowej z trzema łukami od ulicy
  z.s.budynek(f.prost(63, 86, -28.2, -20), [-3, 27], KAMIEN, LUPEK, (p, L) => {
    if (L < 20) return;
    for (const y of [5.6, 17.5, 26.4]) p(0, L, y, y + 0.5, 0.3, JASNIEJSZY);
    for (let y = 0.9; y < 5.4; y += 0.66) p(0, L, y, y + 0.08, 0.03, FUGA);
    for (let i = 0; i < 3; i++) {
      okienkoZLukiem(p, ((i + 0.5) * L) / 3, 4.2, 0, 2.4, 0.06, '#2b2621');
      okienkoZLukiem(p, ((i + 0.5) * L) / 3, 4.4, 7.6, 12.6, 0.06, JASNIEJSZY);
      okienkoZLukiem(p, ((i + 0.5) * L) / 3, 3.5, 7.9, 12.6, 0.1, SZYBA);
    }
    for (let i = 0; i < 9; i++) okienkoZLukiem(p, ((i + 0.5) * L) / 9, 1.1, 19.2, 22.6, 0.06, SZYBA);
  });
  // szklany dach dziedzińca sali wielkiej
  z.s.budynek(f.prost(68, 82, 2, 22), [28, 31.4], '#9fb4bd', '#c3d3d8');
  const narozna = (u0: number, u1: number, v0: number, v1: number, h: number, zegar: boolean): void => {
    z.s.budynek(f.prost(u0, u1, v0, v1), [-3, h], KAMIEN, LUPEK, (p, L) => {
      for (let y = 1; y < h - 2; y += 2.1) p(0, L, y, y + 0.1, 0.03, FUGA);
      for (const u of [0, L - 1.3]) p(u, u + 1.3, -3, h, 0.35, JASNIEJSZY);
      for (let k = 0; k < 4; k++) {
        const y = 7 + (k * (h - 20)) / 3.4;
        for (const u of [0.36, 0.64]) okienkoZLukiem(p, L * u, 1.3, y, y + 2.4, 0.08, SZYBA);
      }
      const n = Math.round(L / 2.6);
      for (let i = 0; i < n; i++) okienkoZLukiem(p, ((i + 0.5) * L) / n, 1.4, h - 6.6, h - 3.6, 0.1, '#26292c');
      p(0, L, h - 7.4, h - 7, 0.45, JASNIEJSZY);
      p(0, L, h - 1.6, h, 0.55, JASNIEJSZY);
      if (zegar) {
        krag(p, L / 2, h - 10.6, 2, 0.1, '#e9e4d6');
        krag(p, L / 2, h - 10.6, 1.7, 0.13, '#23272b');
        p(L / 2 - 0.1, L / 2 + 0.1, h - 10.6, h - 9.2, 0.16, '#d7b65a');
        p(L / 2, L / 2 + 1, h - 10.7, h - 10.5, 0.16, '#d7b65a');
      }
      for (let u = 0.2; u < L - 0.6; u += 1.9) p(u, u + 1, h, h + 1.2, 0.5, JASNIEJSZY);
    });
  };
  narozna(-14.4, 1.6, -28, -12.2, 46, true);
  czterospad(z.s, f.prost(-13, 0.2, -26.6, -13.6), 46, 3.6, LUPEK);
  narozna(86.5, 97.5, 32, 43, 42, false);
  czterospad(z.s, f.prost(87, 97, 32.5, 42.5), 42, 7, LUPEK);
  trzon(z.s, foremny(...f.p(34.5, 1.5), 6.2, 8, 13), [-3, 31], KAMIEN, JASNIEJSZY, [
    [7, 4, 1.5],
    [14, 3.6, 1.5],
    [24, 3, 1.4],
  ]);
  toczony(
    z.s,
    f.p(34.5, 1.5),
    [
      [6.6, 31],
      [3.6, 35],
      [0.2, 38.5],
    ],
    8,
    LUPEK,
    13,
  );
  zapisz('zamek-cesarski', 'Zamek Cesarski', z.s, z.e, z.n, [z.id]);

  // Pomnik Poznańskiego Czerwca: dwa krzyże związane liną
  const c = miejsce('w1256331083', 0.05);
  const h = wzdluz([-4, 1], [4, -1]);
  const krzyz = (u: number, wys: number): void => {
    c.s.budynek(h.prost(u - 0.65, u + 0.65, -0.65, 0.65), [-2, wys], '#8d9397', '#a5abae');
    c.s.budynek(h.prost(u - 2.9, u + 2.9, -0.6, 0.6), [wys - 5.6, wys - 4.3], '#8d9397', '#a5abae');
    for (let k = 0; k < 4; k++)
      c.s.budynek(
        h.prost(u - 0.85, u + 0.85, -0.85, 0.85),
        [wys * 0.42 + k * 0.55, wys * 0.42 + 0.3 + k * 0.55],
        '#5d6266',
        '#5d6266',
      );
  };
  krzyz(1.2, 21);
  krzyz(6.6, 19.5);
  for (let k = 0; k < 4; k++)
    c.s.budynek(
      h.prost(1.2, 6.6, -0.9 + k * 0.05, -0.7 + k * 0.05),
      [8.4 + k * 0.55, 8.7 + k * 0.55],
      '#5d6266',
      '#5d6266',
    );
  c.s.budynek(h.prost(-7.5, -5, -1, 1), [-2, 4.6], '#9b958a', '#aaa59b');
  zapisz('czerwiec-56', 'Pomnik Poznańskiego Czerwca 1956', c.s, c.e, c.n, [c.id]);

  const gmachy: Elewacja = {
    ...{ h: 18.6, pole: 4.2, okno: 1.9, tynk: '#c9bda3', detal: '#dfd5bd', parter: 'bonie', wysParteru: 5.4 },
    pietra: [
      [6.9, 3.8],
      [12.8, 3],
    ],
    luki: [0],
  };
  dom(
    'collegium-minus',
    'Collegium Minus',
    'w129557623',
    gmachy,
    { kolor: '#a5553c', polac: [5.5, 6] },
    ({ s }) => {
      const g = wzdluz([-9, -35], [28, -42]);
      gmach(
        s,
        g.prost(8, 30, -4, 6),
        {
          ...gmachy,
          h: 24,
          pietra: [
            [7, 5.4],
            [15.4, 4.6],
          ],
        },
        { kolor: '#a5553c', polac: [4, 5.5] },
      );
      trzon(s, foremny(...g.p(19, 1), 3, 8, 20), [26, 33], '#dfd5bd', '#c9bda3', [[28, 2.4, 1.1]]);
      toczony(
        s,
        g.p(19, 1),
        [
          [3.5, 33],
          [2.6, 35],
          [0.8, 36.6],
          [0.1, 40],
        ],
        8,
        MIEDZ,
        20,
      );
    },
    undefined,
    1.6,
  );
  dom(
    'collegium-maius',
    'Collegium Maius',
    '281ab921',
    {
      ...gmachy,
      h: 21,
      tynk: '#d2c4a4',
      pilastry: [5.8, 20],
      pietra: [
        [6.9, 3.6],
        [12.2, 3],
        [16.8, 2.2],
      ],
      naczolki: 1,
    },
    { kolor: '#a8573c', polac: [4.5, 4.4] },
    ({ s }) => {
      const q: P2 = [-11, -26.5];
      trzon(s, foremny(...q, 9, 12, 10), [21, 27.4], '#dccfae', '#efe6d0', [[22.6, 2.6, 1.7]]);
      toczony(
        s,
        q,
        [
          [9.6, 27.4],
          [9.2, 29.6],
          [7.6, 32.4],
          [4.8, 34.6],
          [2, 35.6],
          [1.8, 38],
          [1.2, 38.9],
          [0.1, 41.5],
        ],
        16,
        MIEDZ,
      );
    },
    undefined,
    1.4,
  );

  // Teatr Wielki: portyk z sześcioma kolumnami, Pegaz, widownia z latarnią i wysoka skrzynia sceny
  const t = miejsce('w343867710', 1.3);
  const TW: Elewacja = {
    ...{ h: 14.6, pole: 4.3, okno: 1.9, tynk: '#ddd2b8', detal: '#eee6d2', wysParteru: 4.6, parter: 'bonie' },
    pietra: [[6.2, 5]],
    luki: [0],
  };
  gmach(t.s, t.r, TW, { kolor: '#87a08c', polac: [4, 2] });
  const g = sciana(t.r, 204);
  const pf = wzdluz([-27, -27], [-7, -35]);
  const sc = wzdluz([-15, 4.5], [9, -4.5]);
  gmach(
    t.s,
    sc.prost(0, 24, 0, 24),
    { h: 25.4, pole: 4.6, okno: 1.4, tynk: '#ddd2b8', detal: '#eee6d2', pietra: [[20.5, 2.6]] },
    { kolor: '#87a08c', polac: [11, 4.6] },
    undefined,
    8,
  );
  const wid: P2 = [-8, -8];
  trzon(t.s, foremny(...wid, 13, 16), [10, 18.6], '#ddd2b8', '#eee6d2', [[13.6, 2.4, 1.6]]);
  toczony(
    t.s,
    wid,
    [
      [13.5, 18.6],
      [9, 21.6],
      [3.2, 23.4],
      [3, 25.4],
      [2, 26.6],
      [0, 27.2],
    ],
    16,
    (k) => (k === 2 ? '#c8d8d6' : '#87a08c'),
  );
  t.s.budynek(pf.prost(0.5, 21, 0, 12), [-3, 17.4], '#ddd2b8', '#87a08c', (p, L) => {
    if (L < 15) return;
    for (let i = 0; i < 5; i++) okienkoZLukiem(p, ((i + 0.5) * L) / 5, 2, 3.2, 8.4, 0.06, i % 4 ? '#3b2f26' : SZYBA);
  });
  portyk(t.s, pf, [0.5, 21], 6, 4.4, [3, 15.4], 0.72, 4.6, '#eee6d2', '#87a08c');
  // szerokie schody z kamiennymi postumentami
  for (let k = 0; k < 10; k++)
    t.s.budynek(pf.prost(1.5, 20, -5 - k * 0.55, -4), [-3, 2.8 - k * 0.3], '#cfc6b2', '#d8d0bd');
  for (const u of [-0.6, 20.1]) t.s.budynek(pf.prost(u, u + 2, -10.6, -4), [-3, 3.2], '#c7bda6', '#d8d0bd');
  // Pegaz: tułów, szyja, głowa, nogi i skrzydła
  const peg = (u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): void =>
    t.s.budynek(pf.prost(u0, u1, v0, v1), [y0, y1], '#6f9484', '#6f9484');
  const [pu, py] = [10.75, 21.6];
  t.s.budynek(pf.prost(pu - 1.6, pu + 1.6, -4.6, -1.6), [20, py], '#eee6d2', '#eee6d2');
  peg(pu - 0.45, pu + 0.45, -4.4, -1.8, py + 1.5, py + 2.5);
  peg(pu - 0.3, pu + 0.3, -4.9, -4.1, py + 2.2, py + 3.9);
  peg(pu - 0.25, pu + 0.25, -5.6, -4.5, py + 3.4, py + 3.9);
  for (const [a, b] of [
    [-0.4, -4.3],
    [0.15, -4.3],
    [-0.4, -2.1],
    [0.15, -2.1],
  ] as const)
    peg(pu + a, pu + a + 0.25, b, b + 0.28, py, py + 1.6);
  for (const z1 of [-1, 1])
    for (let k = 0; k < 4; k++)
      peg(
        Math.min(pu + z1 * (0.4 + k * 0.6), pu + z1 * (1 + k * 0.6)),
        Math.max(pu + z1 * (0.4 + k * 0.6), pu + z1 * (1 + k * 0.6)),
        -3.7 + k * 0.2,
        -2.3 + k * 0.2,
        py + 2.4 + k * 0.5,
        py + 2.7 + k * 0.5,
      );
  void g;
  zapisz('teatr-wielki', 'Teatr Wielki', t.s, t.e, t.n, [t.id]);

  dom(
    'biblioteka-uniwersytecka',
    'Biblioteka Uniwersytecka',
    'w427983274',
    {
      ...gmachy,
      h: 17.4,
      tynk: '#d8cbaa',
      pietra: [
        [6.6, 3],
        [11.6, 3],
      ],
      naczolki: 0,
      pilastry: [5.8, 16.6],
    },
    { kolor: '#9d5039', polac: [4.5, 4.6] },
    undefined,
    undefined,
    1.4,
  );
}

function wzgorze(): void {
  // Zamek Królewski: strzelista wieża, ceglane mury i strome dachy
  dom(
    'zamek-krolewski',
    'Zamek Królewski',
    'w363747422',
    {
      h: 17,
      pole: 4.2,
      okno: 1.2,
      tynk: '#a8583f',
      detal: '#d8c6a3',
      pietra: [
        [6, 2.6],
        [11.4, 2.4],
      ],
      luki: [0, 1],
    },
    { kolor: '#9c4a33', polac: [4.2, 5.6] },
    ({ s }) => {
      const r = foremny(-14, -11.2, 10, 4, 0);
      s.budynek(r, [-3, 34.5], '#a05139', null, (p, L) => {
        for (const y of [8, 14, 20, 26])
          for (const u of [0.3, 0.7]) okienkoZLukiem(p, L * u, 1.1, y, y + 2, 0.05, '#2d3238');
        for (const y of [17.6, 30.6]) p(0, L, y, y + 0.5, 0.25, '#d8c6a3');
        const n = Math.round(L / 1.5);
        for (let i = 0; i < n; i++) okienkoZLukiem(p, ((i + 0.5) * L) / n, 0.8, 31.6, 33.4, 0.05, '#d8c6a3');
        for (let i = 0; i < n; i++) if (i % 2 === 0) p((i * L) / n, ((i + 1) * L) / n, 34.5, 35.9, 0, '#a05139');
      });
      const g = foremny(-14, -11.2, 8.8, 4, 0);
      czterospad(s, g, 34.5, 8, '#8f4630');
    },
    undefined,
    2.8,
  );
  dom(
    'muzeum-sztuk-uzytkowych',
    'Muzeum Sztuk Użytkowych',
    'w101514294',
    {
      h: 14.6,
      pole: 3.8,
      okno: 1.3,
      tynk: '#e4dcc6',
      detal: '#c9bd9f',
      pietra: [
        [5.6, 2.4],
        [10, 2.2],
      ],
      wysParteru: 4.2,
    },
    { kolor: '#a3553a', polac: [5, 4.2] },
  );
  dom(
    'franciszkanie',
    'Kościół franciszkanów',
    'w104781037',
    { h: 13, pole: 4.6, okno: 1.5, tynk: '#e9dfc4', detal: '#cfbf98', pietra: [[5, 5]], luki: [0] },
    { kolor: '#a3553a', polac: [5, 3.4] },
    ({ s }) => {
      const n = wzdluz([-9, -1], [21, -5.4]);
      gmach(
        s,
        n.prost(0, 31, 2, 18),
        { h: 18.6, pole: 5, okno: 1.6, tynk: '#e9dfc4', detal: '#cfbf98', pietra: [[12.6, 4]], luki: [0] },
        { kolor: '#a3553a', polac: [7.6, 7.4] },
        undefined,
        8,
      );
      for (const [x, y] of [
        [0.3, 18.1],
        [16, 15.5],
      ] as const) {
        trzon(s, foremny(x, y, 3.4, 4, 45 - 8), [0, 26.5], '#e9dfc4', '#cfbf98', [
          [9, 3, 1.1],
          [17, 3, 1.1],
          [22, 2.6, 1.2],
        ]);
        toczony(
          s,
          [x, y],
          [
            [3, 26.5],
            [2.6, 28.4],
            [1.2, 29.8],
            [1.2, 31.6],
            [0.5, 32.6],
            [0.05, 35],
          ],
          8,
          MIEDZ,
        );
      }
    },
    undefined,
    1.8,
  );
  dom(
    'fara',
    'Fara Poznańska',
    'w365954906',
    {
      h: 21,
      pole: 6.4,
      okno: 2.2,
      tynk: '#c99a82',
      detal: '#eadfc8',
      pietra: [
        [5, 5],
        [13.5, 4],
      ],
      luki: [0, 1],
      pilastry: [1, 20],
    },
    { kolor: '#a3553a', polac: [2.5, 1.2] },
    ({ s }) => {
      const n = wzdluz([-17, -23], [10.5, -28]);
      gmach(
        s,
        n.prost(6, 23, 0, 54),
        { h: 29, pole: 6.4, okno: 2, tynk: '#c99a82', detal: '#eadfc8', pietra: [[23.4, 3]], luki: [0] },
        { kolor: '#a3553a', polac: [8, 8.6] },
        undefined,
        12,
      );
      // szczyt fasady od ulicy Gołębiej
      const f = n;
      s.budynek(f.prost(3, 26, -1.2, 0.6), [0, 29], '#c99a82', '#eadfc8', (p, L) => {
        if (L < 10) return;
        for (const y of [13, 14, 28]) p(0, L, y, y + 0.6, 0.5, '#eadfc8');
        for (let i = 0; i < 6; i++) p(1 + (i * (L - 3)) / 5, 2 + (i * (L - 3)) / 5, 0.5, 28, 0.35, '#eadfc8');
        okienkoZLukiem(p, L / 2, 3, 0, 4.5, 0.06, '#3b2c22');
        okienkoZLukiem(p, L / 2, 2.8, 17, 22, 0.06, SZYBA);
      });
      tympanon(s, f, [7, 22], [-1.2, 0.6], 29, 7.5, '#c99a82', '#eadfc8');
    },
    undefined,
    2.5,
  );
  dom(
    'wszystkich-swietych',
    'Kościół Wszystkich Świętych',
    'w107957751',
    {
      h: 15.4,
      pole: 4.6,
      okno: 1.6,
      tynk: '#e3d8be',
      detal: '#c8b892',
      pietra: [[5.4, 6]],
      luki: [0],
      pilastry: [1, 14.6],
    },
    { kolor: '#a3553a', polac: [5, 5] },
    ({ s }) => {
      trzon(s, foremny(-10.4, 4.3, 5.6, 4, 45 - 18), [0, 27], '#e3d8be', '#c8b892', [
        [9, 3, 1.3],
        [20, 3.6, 1.5],
      ]);
      toczony(
        s,
        [-10.4, 4.3],
        [
          [4.8, 27],
          [4.4, 29],
          [2.2, 31],
          [2, 33.4],
          [0.8, 34.6],
          [0.05, 38],
        ],
        8,
        MIEDZ,
      );
    },
  );
  dom(
    'najswietszego-serca',
    'Kościół Najświętszego Serca Jezusa',
    'w862535168',
    {
      h: 15.6,
      pole: 4.8,
      okno: 1.6,
      tynk: '#d9b394',
      detal: '#efe2c8',
      pietra: [[5, 6.4]],
      luki: [0],
      pilastry: [1, 14.8],
    },
    { kolor: '#a3553a', polac: [6, 7] },
    ({ s }) => {
      trzon(s, foremny(-17.6, 10.8, 6.6, 4, 45 - 9), [0, 24.6], '#d9b394', '#efe2c8', [[17.6, 3.4, 1.4]]);
      czterospad(s, foremny(-17.6, 10.8, 7, 4, 45 - 9), 24.6, 5.6, '#a3553a');
    },
  );
  dom(
    'nowa-synagoga',
    'Nowa Synagoga',
    'w118031186',
    {
      h: 14.6,
      pole: 4.4,
      okno: 1.8,
      tynk: '#b9b1a0',
      detal: '#d3ccba',
      pietra: [
        [3.4, 3],
        [8.4, 4],
      ],
      luki: [1],
    },
    { kolor: '#7c7f80', polac: [3, 2] },
    ({ s }) => {
      const g = wzdluz([-9, -13.5], [22, -14.3]);
      gmach(
        s,
        g.prost(0, 31, 2, 25),
        { h: 21.6, pole: 5, okno: 2, tynk: '#b9b1a0', detal: '#d3ccba', pietra: [[16.6, 3]], luki: [0] },
        { kolor: '#6f7374', polac: [10, 6.4] },
        undefined,
        10,
      );
    },
    undefined,
    2,
  );
}

/** Zamienia punkt makiety (metry na wschód i na południe od punktu odniesienia) na układ modelu. */
function naDachu(m: Miejsce): (p: P2) => P2 {
  const [e0, n0] = doPL1992([16.9335, 52.4083]);
  return ([x, z]) => [x + e0 - m.e, n0 - z - m.n];
}
/** Galeria MM i Kupiec Poznański: bryły i wysokości z modelu powierzchni, podział ścian uproszczony, bez szyldów. */
function galerie(): void {
  const szklana =
    (tynk: string, pas: string, szklo: string, h: number) =>
    (p: Plat, L: number): boolean => {
      p(0, L, -3, 0.5, 0.1, '#55595c');
      p(0, L, 0.5, 4.6, 0.05, '#35434c');
      p(0, L, 4.6, 5.3, 0.35, pas);
      p(0, L, h - 0.7, h, 0.35, pas);
      if (L < 2) return true;
      const ile = Math.max(1, Math.round(L / 5.4));
      osie(0, L, ile, (u, i) => {
        const w = L / ile;
        p(u - w / 2, u - w / 2 + 0.3, 0.5, 4.6, 0.16, tynk);
        for (let y = 6.2; y < h - 3; y += 4) {
          const caly = i % 4 !== 2;
          p(u - w * (caly ? 0.44 : 0.26), u + w * (caly ? 0.44 : 0.26), y, y + 2.9, 0.07, szklo);
          for (const k of [-0.15, 0.15]) if (caly) p(u + w * k - 0.05, u + w * k + 0.05, y, y + 2.9, 0.12, pas);
        }
      });
      return true;
    };
  {
    const m = miejsce('w427983275', 1);
    const q = naDachu(m);
    const styl = szklana('#d8d5cc', '#b9bcbb', '#4d6a7a', 12);
    gmach(m.s, m.r, { h: 12, pole: 5, tynk: '#d8d5cc', detal: '#b9bcbb', pietra: [] }, { kolor: '#9da19f' }, styl);
    const wyzej = (r: readonly P2[], y: readonly [number, number], tynk: string): void =>
      m.s.budynek(r.map(q), y, tynk, '#8f9492', (p, L) => {
        p(0, L, y[1] - 0.6, y[1], 0.3, '#b9bcbb');
        for (let u = 1.5; u < L - 1; u += 3) p(u, u + 2.2, y[0] + 1.6, y[1] - 1.6, 0.07, '#4d6a7a');
      });
    wyzej(
      [
        [-409.4, 151],
        [-373.7, 166],
        [-377, 180.6],
        [-357.5, 188],
        [-371, 230],
        [-380, 233.7],
        [-402.5, 226],
        [-421, 221],
        [-412, 191],
        [-414.4, 161],
      ],
      [11.8, 19.4],
      '#d8d5cc',
    );
    wyzej(
      [
        [-401, 157],
        [-374.5, 166.5],
        [-378, 180],
        [-404, 171],
      ],
      [19.4, 23.2],
      '#c3c6c4',
    );
    // kopuła świetlika nad dziedzińcem
    toczony(
      m.s,
      q([-388, 203]),
      [
        [7, 19],
        [7, 20.6],
        [5, 22.2],
        [0, 23],
      ],
      20,
      (k) => (k ? '#9db8c2' : '#c3c6c4'),
    );
    zapisz('galeria-mm', 'Galeria MM', m.s, m.e, m.n, [m.id]);
  }
  {
    const m = miejsce('w35277661', 0.8);
    const q = naDachu(m);
    const styl = szklana('#dccfae', '#c4b48d', '#57778a', 24);
    gmach(m.s, m.r, { h: 24, pole: 5, tynk: '#dccfae', detal: '#c4b48d', pietra: [] }, { kolor: '#9a9d9a' }, styl);
    toczony(
      m.s,
      q([-76, 333]),
      [
        [7.4, 24],
        [7.4, 26.6],
        [0, 27.8],
      ],
      24,
      (k) => (k ? '#9db8c2' : '#c4b48d'),
    );
    zapisz('kupiec-poznanski', 'Kupiec Poznański', m.s, m.e, m.n, [m.id]);
  }
}

/**
 * Posnania: bryła i dach z modelu powierzchni (szklany bęben na rogu, łukowy świetlik nad pasażem, owalne okna w dachu,
 * wyższa część północna). Podział elewacji jest uproszczony, bez nazw i znaków sklepów.
 */
function posnania(): void {
  const m = miejsce('w390832753', 1.6);
  const { s } = m;
  const q = naDachu(m);
  const [JASNY, GRAFIT, SZKLO, STAL, BRAZ] = ['#e3dfd5', '#4c5154', '#3f6688', '#c3cacc', '#6b564a'];
  gmach(s, m.r, { h: 15.8, pole: 6, tynk: JASNY, detal: STAL, pietra: [] }, { kolor: '#a9aca9' }, (p, L, az) => {
    // tylko od strony basenów i kina jest taras z drugim pasem szkła; wzdłuż ulic stoją pełne ściany z jasnych płyt
    if (az > 75 && az < 325) {
      p(0, L, -3, 0.6, 0.12, GRAFIT);
      if (L < 9) {
        // wysunięte ciemne ryzality przy wejściach
        p(0, L, 0.6, 15.8, 0.06, '#4a3a33');
        for (let y = 2.4; y < 15; y += 1.8) p(0, L, y, y + 0.06, 0.09, '#3a2d28');
        return true;
      }
      for (let y = 1.8, k = 0; y < 13; y += 1.2, k++) p(0, L, y, y + 0.05, 0.05, k % 2 ? '#c8bea6' : '#d4cab2');
      for (let u = 1.6; u < L; u += 2.4) p(u, u + 0.05, 0.6, 13.2, 0.05, '#cbc1a9');
      for (let u = 4, k = 0; u < L - 6; u += 11, k++)
        if (k % 3 === 1)
          for (let j = 0; j < 3; j++) {
            p(u + j * 3, u + j * 3 + 2.5, 4.6, 9.6, 0.12, '#3f464b');
            p(u + j * 3 + 0.12, u + j * 3 + 2.38, 4.72, 9.48, 0.16, ['#8fb2c9', '#c9a9b4', '#a9c2b0'][j]!);
          }
      p(0, L, 13.2, 15.8, 0.25, '#7a6a55');
      return true;
    }
    // parter z witrynami, jasny kamienny pas tarasu, drugi pas szkła i brązowa blacha aż do dachu
    p(0, L, -3, 0.4, 0.12, GRAFIT);
    p(0, L, 0.4, 4.1, 0.05, '#33424c');
    p(0, L, 4.1, 6.9, 0.4, JASNY);
    p(0, L, 6.9, 9.6, 0.05, SZKLO);
    p(0, L, 9.6, 15.8, 0.3, BRAZ);
    p(0, L, 9.5, 9.75, 0.5, '#4a3a32');
    p(0, L, 15.5, 15.8, 0.45, '#4a3a32');
    if (L < 2) return true;
    const ile = Math.max(1, Math.round(L / 6));
    osie(0, L, ile, (u, i) => {
      const w = L / ile;
      const lewa = u - w / 2;
      p(lewa, lewa + 0.22, 0.4, 4.1, 0.14, GRAFIT);
      for (let k = 0; k < 3; k++) p(lewa + (k * w) / 3, lewa + (k * w) / 3 + 0.1, 6.9, 9.5, 0.12, STAL);
      for (let k = 0; k < 4; k++) p(lewa + (k * w) / 4, lewa + (k * w) / 4 + 0.08, 9.75, 15.5, 0.36, '#5b483e');
      // niektóre pola są jasne aż do góry, bez blachy
      if (i % 7 === 3) p(lewa, u + w / 2, 9.75, 15.5, 0.4, JASNY);
    });
    return true;
  });
  const bryla = (r: readonly P2[], y: readonly [number, number], sc: string, dach: string, zebra = 0): void =>
    s.budynek(r.map(q), y, sc, dach, (p, L) => {
      p(0, L, y[1] - 0.5, y[1], 0.18, STAL);
      if (zebra) for (let u = zebra / 2; u < L; u += zebra) p(u - 0.08, u + 0.08, y[0], y[1], 0.14, STAL);
    });
  // bęben na rogu przy rondzie: szkło w poziomych pasach
  const beben = (r: number): P2[] =>
    Array.from({ length: 36 }, (_, i): P2 => {
      const a = (i / 36) * 2 * Math.PI;
      const k = r / (Math.abs(Math.cos(a)) ** 2.6 + Math.abs(Math.sin(a)) ** 2.6) ** (1 / 2.6);
      const [x, z] = [Math.cos(a) * k * 1.13, Math.sin(a) * k * 0.97];
      return [1354 + x * 0.98 - z * 0.14, 1196 + z * 0.98 + x * -0.1];
    });
  s.budynek(beben(20.4).map(q), [-3, 21.2], '#2f5b8c', '#8f9492', (p, L, nr) => {
    // dwa górne rzędy szyb są mleczne, a pozostałe granatowe z lekkimi różnicami odcienia
    for (let k = 0; k < 9; k++) {
      const [a, b] = [1.2 + k * 2.15, 1.2 + (k + 1) * 2.15];
      const szyba =
        k > 6 ? ['#a8c1c0', '#b6cbc8'][(k + nr) % 2]! : ['#2c5788', '#34639a', '#284d78'][(k * 2 + nr) % 3]!;
      p(0, L, a, b, 0.03, szyba);
      p(0, L, a - 0.05, a + 0.05, 0.1, '#1f2a33');
    }
    for (const u of [0, L / 2]) p(u, u + 0.09, 0, 20.6, 0.1, '#1f2a33');
    p(0, L, 20.5, 21.3, 0.7, '#3f332d');
  });
  // szklany daszek na odciągach nad wejściem od strony ronda
  const luk1 = beben(23.8).slice(19, 30);
  const luk0 = beben(20.3).slice(19, 30);
  for (let i = 0; i + 1 < luk1.length; i++)
    s.budynek([luk1[i]!, luk1[i + 1]!, luk0[i + 1]!, luk0[i]!].map(q), [4.9, 5.3], '#c9d2c6', '#b9cbc6');
  // wyższa część północna i rząd brył wzdłuż ulicy
  bryla(
    [
      [1433, 1145],
      [1472, 1161.5],
      [1457, 1217.5],
      [1432, 1207],
      [1417.5, 1178],
    ],
    [-3, 22.6],
    BRAZ,
    '#9da19f',
    5,
  );
  for (const [x, z] of [
    [1450, 1168],
    [1441, 1186],
    [1453, 1196],
  ] as const)
    bryla(
      [
        [x - 6, z - 4],
        [x + 6, z - 1],
        [x + 5, z + 5],
        [x - 7, z + 2],
      ],
      [22.6, 25],
      '#a7abaa',
      '#8c9190',
    );
  bryla(
    [
      [1471.5, 1184],
      [1514, 1203],
      [1508, 1221.5],
      [1465.5, 1205],
    ],
    [14, 20.9],
    JASNY,
    '#9ba09e',
    6,
  );
  bryla(
    [
      [1516.5, 1203],
      [1560, 1221],
      [1553, 1241.5],
      [1510, 1223],
    ],
    [14, 20.9],
    JASNY,
    '#9ba09e',
    6,
  );
  bryla(
    [
      [1560, 1221.5],
      [1596, 1235],
      [1557, 1269],
      [1543.5, 1263],
    ],
    [14, 20.9],
    JASNY,
    '#9ba09e',
    6,
  );
  // wejście w zachodniej ścianie i mniejsze nadbudówki
  bryla(
    [
      [1368, 1350.5],
      [1392.5, 1349],
      [1395, 1370.5],
      [1375, 1374.5],
    ],
    [-3, 22.6],
    '#2f5b8c',
    '#8c9190',
    2.2,
  );
  bryla(
    [
      [1361.5, 1297.5],
      [1377, 1295.5],
      [1378, 1311],
      [1362.5, 1313],
    ],
    [14, 20.6],
    JASNY,
    '#9ba09e',
    4,
  );
  bryla(
    [
      [1428, 1343.5],
      [1462.5, 1329],
      [1478, 1328],
      [1482, 1347.5],
      [1455, 1361],
      [1433, 1362],
    ],
    [14, 22.2],
    '#b9bdbb',
    '#8f9492',
    5,
  );
  // świetlik pasażu: wysokie szklane sklepienie na łuku przez cały budynek
  const os: P2[] = [
    [1368.5, 1219],
    [1381, 1262],
    [1391.5, 1300],
    [1399, 1340],
    [1409, 1378],
    [1423, 1411],
    [1443, 1437],
    [1469, 1455],
    [1499, 1466.5],
    [1522, 1473],
    [1550, 1484],
  ];
  const luk = os.flatMap((a, i): P2[] => {
    const b = os[i + 1];
    return b ? [0, 1 / 3, 2 / 3].map((t): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) : [a];
  });
  sklepienie(luk, 9.2, 15.7, 6.8);
  sklepienie(
    [
      [1391, 1235],
      [1410, 1243],
      [1429, 1251],
    ],
    3.6,
    15.7,
    2.4,
  );
  sklepienie(
    [
      [1436, 1255],
      [1462, 1266],
      [1488, 1277],
    ],
    3.6,
    15.7,
    2.2,
  );
  sklepienie(
    [
      [1496, 1281],
      [1506, 1285],
      [1510.5, 1296],
      [1508, 1308],
      [1504, 1319],
    ],
    4,
    15.7,
    2.2,
  );
  sklepienie(
    [
      [1499, 1327],
      [1497, 1342],
      [1495, 1374],
    ],
    4,
    15.7,
    2.8,
  );
  sklepienie(
    [
      [1493, 1382],
      [1495, 1400],
      [1499, 1416],
      [1505, 1432],
    ],
    4,
    15.7,
    2.8,
  );
  for (const [x, z, a, b, k] of [
    [1402, 1191, 11.5, 6, -0.2],
    [1405.5, 1208, 13.5, 6, 0.08],
    [1405, 1227, 14, 7, 0.42],
  ] as const)
    s.budynek(
      Array.from({ length: 20 }, (_, i): P2 => {
        const t = (i / 20) * 2 * Math.PI;
        const [u, v] = [Math.cos(t) * a, Math.sin(t) * b];
        return q([x + u * Math.cos(k) - v * Math.sin(k), z + u * Math.sin(k) + v * Math.cos(k)]);
      }),
      [14, 18.6],
      STAL,
      '#7f9dab',
    );
  zapisz('posnania', 'Posnania', s, m.e, m.n, [m.id], 0);

  function sklepienie(linia: readonly P2[], pol: number, y: number, h: number): void {
    const n = linia.map((_, i): P2 => {
      const [a, b] = [linia[Math.max(0, i - 1)]!, linia[Math.min(linia.length - 1, i + 1)]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    });
    const luki = linia.map((p, i) =>
      Array.from({ length: 9 }, (_, j): P3 => {
        const t = Math.PI * (j / 8);
        const c = Math.cos(t) * pol;
        const [e, no] = q([p[0] + n[i]![0] * c, p[1] + n[i]![1] * c]);
        return [e, y + Math.sin(t) * h, -no];
      }),
    );
    for (let i = 0; i + 1 < luki.length; i++)
      for (let j = 0; j < 8; j++) {
        const [a, b] = [luki[i]!, luki[i + 1]!];
        s.sciana([a[j]!, a[j + 1]!, b[j + 1]!, b[j]!], (i + j) % 2 ? '#7593a1' : '#86a3b0');
      }
    for (const [k, na] of [
      [0, 1],
      [luki.length - 1, -1],
    ] as const) {
      const w = luki[k]!;
      s.sciana(na > 0 ? [...w].reverse() : w, SZKLO);
    }
  }
}

function rataje(): void {
  // Stary Browar: ceglane elewacje z pilastrami, jasne pasy i łukowe okna, szklane dachy
  const cegla: Elewacja = {
    ...{ h: 22.4, pole: 6, okno: 2.6, tynk: '#9c4f3a', detal: '#c9b596', parter: 'witryny', wysParteru: 5 },
    pietra: [
      [7, 4],
      [13.6, 3.4],
    ],
    luki: [0, 1],
    pilastry: [0, 21.5],
  };
  dom(
    'stary-browar-pasaz',
    'Stary Browar',
    'w181129696',
    cegla,
    { kolor: '#8b8f90' },
    (m) => {
      const { s } = m;
      const q = naDachu(m);
      const sz = '#a9c0c8';
      // zachodnia część jest o jedno piętro wyższa
      gmach(
        s,
        (
          [
            [-648, 560],
            [-588, 590],
            [-600, 611],
            [-610, 600],
            [-628, 631],
            [-664, 609],
          ] as P2[]
        ).map(q),
        { ...cegla, h: 26.8, pietra: [[22.9, 2.6]], parter: undefined, wysParteru: 0 },
        { kolor: '#7d8284' },
        undefined,
        16,
      );
      // długi świetlik w kształcie soczewki nad pasażem i dwa okrągłe
      const os: P2[] = [
        [-592, 613],
        [-574, 631],
        [-556, 646],
        [-537, 659],
        [-518, 669],
      ];
      const gora = [1.5, 7, 8.5, 6.5, 1.5];
      const brzeg = (k: number): P2[] => os.map(([x, z], i) => [x + 0.62 * k * gora[i]!, z - 0.78 * k * gora[i]!]);
      const [l, p] = [brzeg(1), brzeg(-1)];
      for (let i = 0; i + 1 < os.length; i++)
        for (const [a, b] of [
          [l, os],
          [os, p],
        ] as const) {
          const w = ([x, z]: P2, y: number): P3 => {
            const [e, n] = q([x, z]);
            return [e, y, -n];
          };
          const [ya, yb] = a === l ? [23.4, 27.2] : [27.2, 23.4];
          s.sciana([w(a[i]!, ya), w(b[i]!, yb), w(b[i + 1]!, yb), w(a[i + 1]!, ya)], i % 2 ? sz : '#98b2bc');
        }
      s.budynek([...l, ...[...p].reverse()].map(q), [22, 23.5], '#c9ced0', null);
      for (const [x, z, r, h] of [
        [-554, 641, 8, 27.6],
        [-570, 666, 10.5, 25.8],
      ] as const) {
        toczony(
          s,
          q([x, z]),
          [
            [r, 22],
            [r, h - 1.2],
            [r * 0.82, h - 0.5],
            [0, h],
          ],
          20,
          (k) => (k < 2 ? '#c9ced0' : sz),
        );
      }
    },
    undefined,
    1.8,
  );
  dom(
    'stary-browar-atrium',
    'Stary Browar',
    'w199048095',
    { ...cegla, h: 18.6, pilastry: [0, 17.8] },
    { kolor: '#8b8f90' },
    (m) => {
      const { s } = m;
      const q = naDachu(m);
      const sz = '#a9c0c8';
      // atrium: okrągły dach z dwoma skrzyżowanymi świetlikami i latarnią
      const o: P2 = [-413, 765];
      toczony(
        s,
        q(o),
        [
          [20, 18],
          [20, 21.2],
          [14, 23.2],
          [0, 24.4],
        ],
        28,
        (k) => (k < 2 ? '#a65a43' : '#8e9a9b'),
      );
      for (const kat of [62, 152]) {
        const [c, d] = [Math.cos((kat * Math.PI) / 180), Math.sin((kat * Math.PI) / 180)];
        const f = wzdluz(q([o[0] - c * 21, o[1] - d * 21]), q([o[0] + c * 21, o[1] + d * 21]));
        s.budynek(f.prost(0, 42, -4, 4), [19, 23.4], '#c9ced0', null);
        dwuspad(s, f.prost(0, 42, -4.2, 4.2), 23.4, 2.6, sz, '#c9ced0');
      }
      toczony(
        s,
        q(o),
        [
          [3.6, 24],
          [3.6, 27.4],
          [0, 29],
        ],
        12,
        (k) => (k ? sz : '#9c4f3a'),
      );
      // baszta od strony dawnego browaru: ceglany pierścień i niższy dach w środku
      const b: P2 = [-413, 705];
      toczony(
        s,
        q(b),
        [
          [16.5, 0],
          [16.5, 21.6],
          [14.6, 21.6],
          [14.6, 19.4],
        ],
        28,
        (k) => (k === 1 ? '#c9b596' : '#9c4f3a'),
      );
      toczony(
        s,
        q(b),
        [
          [9, 19.4],
          [9, 26.4],
          [0, 27.6],
        ],
        12,
        (k) => (k ? '#7d8284' : '#8e9a9b'),
      );
      gmach(
        s,
        (
          [
            [-452, 751],
            [-435, 762],
            [-446, 778],
            [-461, 768],
          ] as P2[]
        ).map(q),
        { ...cegla, h: 26.6, pietra: [[19.8, 3.6]], parter: undefined, wysParteru: 0 },
        { kolor: '#7d8284', polac: [4, 2] },
        undefined,
        14,
      );
    },
    undefined,
    1.8,
  );

  const szklo = (p: Plat, L: number): boolean => {
    p(0, L, 0, 17, 0.03, '#4f6874');
    for (let y = 4; y < 17.5; y += 4) p(0, L, y - 0.7, y, 0.08, '#b9c0c2');
    if (L > 4) for (let u = 0; u < L; u += 3) p(u, u + 0.14, 0, 17.6, 0.12, '#dfe3e3');
    return true;
  };
  dom(
    'andersia-tower',
    'Andersia Tower',
    'w436542448',
    { h: 17.6, pole: 3, tynk: '#9fa8aa', detal: '#b9c0c2', pietra: [] },
    { kolor: '#7c8284' },
    ({ s }) => {
      szklany(
        s,
        [
          [6.5, -22],
          [27.5, -9],
          [39.5, 11.5],
          [29, 18.5],
          [0.5, 38],
          [-8, 30.5],
          [-17, 14],
        ],
        [17.6, 82],
        '#5b7c8c',
        '#c3ced1',
      );
      s.budynek(
        [
          [12, 0],
          [24, 8],
          [16, 22],
          [4, 14],
        ],
        [82, 88],
        '#aab4b7',
        '#7c8284',
      );
    },
    szklo,
    1.4,
  );
  dom(
    'centrum-finansowe',
    'Poznańskie Centrum Finansowe',
    'w37268304',
    { h: 13, pole: 3, tynk: '#9fa8aa', detal: '#b9c0c2', pietra: [] },
    { kolor: '#7c8284' },
    ({ s }) => {
      const g = wzdluz([-9, 3], [12, -22]);
      void g;
      szklany(
        s,
        [
          [-5, 3],
          [20.5, -12.5],
          [36, 7.5],
          [34.5, 14],
          [9, 29],
          [1, 16],
        ],
        [13, 64],
        '#6b8794',
        '#d3dadb',
      );
      szklany(s, foremny(3, 21, 9.5, 20), [13, 76], '#55707c', '#d3dadb', 3.6, 1.4);
    },
    (p, L) => {
      p(0, L, 0, 12.4, 0.03, '#4f6874');
      for (let y = 4; y < 13; y += 4.2) p(0, L, y - 0.7, y, 0.08, '#c6cccd');
      return true;
    },
    1.4,
  );
  dom(
    'andersia-business-centre',
    'Andersia Business Centre',
    'w211419468',
    { h: 22.6, pole: 3, tynk: '#9fa8aa', detal: '#b9c0c2', pietra: [] },
    { kolor: '#7c8284' },
    undefined,
    (p, L) => {
      szklo(p, L);
      p(0, L, 17, 22, 0.03, '#4f6874');
      p(0, L, 21.6, 22.9, 0.12, '#dfe3e3');
      return true;
    },
    1.4,
  );
  const nov = miejsce('w106179573', 1.4);
  gmach(
    nov.s,
    nov.r,
    {
      h: 12.6,
      pole: 3.4,
      okno: 2,
      tynk: '#c9c4b6',
      detal: '#dedace',
      pietra: [
        [5.6, 1.8],
        [9.2, 1.8],
      ],
      parter: 'witryny',
      wysParteru: 4.4,
    },
    { kolor: '#85898a' },
  );
  const ram = wzdluz([-36.5, -20], [-31, -28.5]);
  const plyty = (p: Plat, L: number): void => {
    if (L > 8)
      for (let y = 13.6; y < 60; y += 3.1)
        for (let u = 0.6; u < L - 1.4; u += 3.4) {
          p(u, u + 2.1, y, y + 1.7, 0.05, '#3f4f5a');
          p(u + 1, u + 1.1, y, y + 1.7, 0.08, '#d9d6ca');
        }
    p(0, L, 60.6, 62, 0.2, '#eeebe0');
  };
  nov.s.budynek(
    [
      [-34, -47],
      [-20, -54],
      [-4, -29],
      [13, -36],
      [16, -41],
      [22, -36],
      [14, -24],
      [-6, -12],
      [-16, -12],
      [-20, -26],
      [-28, -21],
      [-34, -17],
      [-37, -22],
      [-27, -31],
    ],
    [12.6, 62],
    '#d8d4c7',
    '#8d9090',
    plyty,
  );
  void ram;
  zapisz('novotel', 'Wieżowiec hotelowy przy placu Andersa', nov.s, nov.e, nov.n, [nov.id]);

  // kościół św. Rocha: ceglany, ze stromym dachem i wieżyczką
  dom(
    'swiety-roch',
    'Kościół św. Rocha',
    'w228336962',
    { h: 6.2, pole: 4, okno: 1.1, tynk: '#9a4f3b', detal: '#7f3f2f', pietra: [[1.8, 2.6]], luki: [0] },
    { kolor: '#a3553a', polac: [2.6, 1.6] },
    ({ s }) => {
      const g = wzdluz([-15, 3], [12.5, -12.5]);
      gmach(
        s,
        g.prost(0, 30, 3, 14),
        { h: 13.4, pole: 4.4, okno: 1.2, tynk: '#9a4f3b', detal: '#7f3f2f', pietra: [[7.6, 3.6]], luki: [0] },
        { kolor: '#a3553a' },
      );
      dwuspad(s, g.prost(-0.3, 30.3, 2.6, 14.4), 13.4, 8.4, '#a3553a', '#9a4f3b');
      trzon(s, foremny(-16.5, 4, 3.5, 4, 45 - 30), [0, 24], '#9a4f3b', '#d8c6a3', [
        [10, 2.6, 1],
        [18, 3, 1.1],
      ]);
      toczony(
        s,
        [-16.5, 4],
        [
          [3.4, 24],
          [0.3, 29.5],
          [0.05, 31],
        ],
        4,
        MIEDZ,
        45 - 30,
      );
    },
    undefined,
    1.6,
  );

  // łuk nad środkowym przęsłem mostu św. Rocha, między jezdnią a torami tramwajowymi
  const k = new Siatka();
  const P = (x: number, y: number): P2 => {
    const [a, b] = doPL1992([16.9335 + x / 67931, 52.4083 + y / 111270]);
    return [a, b];
  };
  const [A, B] = [P(744, -674), P(810, -711)];
  const [me, mn2] = [Math.round((A[0] + B[0]) / 2), Math.round((A[1] + B[1]) / 2)];
  const l = wzdluz([A[0] - me, A[1] - mn2], [B[0] - me, B[1] - mn2]);
  const D = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const wys = (u: number): number => 8.2 * 4 * (u / D) * (1 - u / D);
  const q3 = (u: number, v: number, y: number): P3 => {
    const [a, b] = l.p(u, v);
    return [a, y, -b];
  };
  for (let i = 0; i < 24; i++) {
    const [u0, u1] = [(i * D) / 24, ((i + 1) * D) / 24];
    const przekroj = (u: number): P3[] => [
      q3(u, -0.5, wys(u)),
      q3(u, 0.5, wys(u)),
      q3(u, 0.5, wys(u) + 0.9),
      q3(u, -0.5, wys(u) + 0.9),
    ];
    const [a, b] = [przekroj(u0), przekroj(u1)];
    for (let j = 0; j < 4; j++) k.sciana([a[j]!, b[j]!, b[(j + 1) % 4]!, a[(j + 1) % 4]!], '#e8eaea');
    for (let j = 0; j < 4; j++) k.sciana([a[(j + 1) % 4]!, b[(j + 1) % 4]!, b[j]!, a[j]!], '#e8eaea');
    if (i % 2 && i > 1 && i < 23)
      k.budynek(l.prost(u0 - 0.07, u0 + 0.07, -0.07, 0.07), [-0.5, wys(u0)], '#c9cccc', null);
  }
  zapisz('most-rocha', 'Most św. Rocha', k, me, mn2, [], 9.6);
}

rynek();
pierzeje();
wolnosci();
swietyMarcin();
wzgorze();
rataje();
posnania();
galerie();
stadion(JSON.parse(readFileSync(`${cel}/zrodla/stadion.json`, 'utf8')) as Okolica, zapisz);
void cofniety;
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(modele));
if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify(fronty));
