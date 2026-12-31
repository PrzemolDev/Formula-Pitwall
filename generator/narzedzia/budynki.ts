/**
 * Modele znanych budynków przy trasie w Rybniku: dworzec, teatr, sąd, ZUS i trzy kościoły. Obrysy pochodzą z OSM,
 * wysokości z modelu powierzchni GUGiK, a układ okien, słupów i schodów ustalono, oglądając zdjęcia w internecie. Same
 * zdjęcia nie trafiły ani do modeli, ani do repozytorium. Detale są uproszczone.
 *
 *   node --experimental-strip-types generator/narzedzia/budynki.ts tory-wlasne/rybnik/modele
 *
 * Układ: metry od punktu odniesienia, x na wschód i y na północ siatki PL-1992; wysokość 0 to teren w tym punkcie.
 */
import { czterospad, dwuspad, krag, luk, okienkoZLukiem, okna, SZYBA, wzdluz, zapiszModel } from './bryly.ts';
import { type P2, type P3, type Plat, Siatka } from './glb.ts';

/** Dworzec: dwa czterokondygnacyjne ryzality, niższy środek, parter z łukami i parterowa hala od wschodu. */
function dworzec(): Siatka {
  const s = new Siatka();
  const { prost } = wzdluz([-26.3, -33.9], [36.7, 11.2]);
  const [TYNK, PARTER, GZYMS] = ['#d8d3c4', '#8f8b84', '#ece8dc'];
  const DACH = '#4c4f54';
  // parter z rzędem okien zamkniętych łukiem, wyżej kondygnacje z lizenami
  const elewacja =
    (h: number, pietra: readonly (readonly [number, number])[], pole: number) =>
    (p: Plat, L: number): void => {
      p(0, L, -3, 5, 0.06, PARTER);
      p(0, L, 5, 5.35, 0.22, GZYMS);
      p(0, L, h - 0.5, h, 0.35, GZYMS);
      const n = Math.max(1, Math.round(L / pole));
      const w = L / n;
      if (L < 3) return;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) * w;
        okienkoZLukiem(p, u, 1.95, 0.3, 2.9, 0.1, '#b6b1a6');
        okienkoZLukiem(p, u, 1.6, 0.3, 2.9, 0.14, i % 3 === 1 ? '#5a2f2a' : SZYBA);
        for (const [y, g] of pietra) {
          p(u - 0.68, u + 0.68, y - 0.15, y + g + 0.15, 0.06, GZYMS);
          p(u - 0.5, u + 0.5, y, y + g, 0.1, SZYBA);
          p(u - 0.04, u + 0.04, y, y + g, 0.12, GZYMS);
          p(u - 0.5, u + 0.5, y + g * 0.62, y + g * 0.62 + 0.08, 0.12, GZYMS);
        }
        p(i * w - 0.2, i * w + 0.2, 5.35, h - 0.5, 0.12, '#e2ddcf');
      }
      p(L - 0.2, L, 5.35, h - 0.5, 0.12, '#e2ddcf');
    };
  for (const [a, b] of [
    [0, 12.3],
    [43.2, 55.5],
  ] as const) {
    s.budynek(
      prost(a, b, 0, 15.2),
      [-3, 16.2],
      TYNK,
      null,
      elewacja(
        16.2,
        [
          [6.2, 2.1],
          [9.6, 2.1],
          [13, 1.7],
        ],
        3.1,
      ),
    );
    czterospad(s, prost(a - 0.5, b + 0.5, -0.5, 15.7), 16.2, 1.8, DACH);
  }
  const srodek = elewacja(
    12.8,
    [
      [6.2, 2.4],
      [10.2, 1.5],
    ],
    3.1,
  );
  s.budynek(prost(12.3, 43.2, 0.4, 14.7), [-3, 12.8], TYNK, null, (p, L, nr) => {
    if (L < 20) return;
    srodek(p, L);
    // od placu: niebieski pas z nazwą i zegar, bez napisów
    if (nr === 2) {
      p(L / 2 - 5.6, L / 2 + 5.6, 9, 9.75, 0.2, '#2456a6');
      p(L / 2 - 2.2, L / 2 + 2.2, 5.6, 6.4, 0.24, '#1b1c1e');
      p(L / 2 - 1.8, L / 2 + 1.8, 5.75, 6.25, 0.27, '#c8322b');
    }
  });
  czterospad(s, prost(11.8, 43.7, -0.1, 15.2), 12.8, 2.2, DACH);
  // wejście wysunięte w stronę placu
  s.budynek(prost(23.4, 32.6, 14.7, 17.3), [-3, 5], PARTER, '#6b6d70', (p, L) => {
    p(0, L, 4.4, 5.1, 0.25, GZYMS);
    if (L > 5) for (const u of [0.18, 0.5, 0.82]) p(L * u - 1.1, L * u + 1.1, 0.2, 3.5, 0.08, SZYBA);
  });
  // parterowa hala z dużymi łukami i niebieskim pasem nad dachem od strony peronów
  s.budynek(prost(55.5, 77.5, 0, 15.2), [-3, 4.6], TYNK, '#63666a', (p, L) => {
    p(0, L, -3, 1.6, 0.05, PARTER);
    p(0, L, 4.1, 4.8, 0.3, GZYMS);
    const n = Math.round(L / 3.6);
    for (let i = 0; i < n; i++) okienkoZLukiem(p, ((i + 0.5) * L) / n, 1.9, 0.7, 2.6, 0.1, SZYBA);
  });
  s.budynek(prost(57.5, 70, -0.1, 0.15), [5, 6.3], '#2f6fc0', '#2f6fc0');
  // zadaszenie peronu pierwszego
  s.budynek(prost(10, 40, -8.6, -2.6), [4.1, 4.5], '#cfcabd', '#7a7d80');
  for (let u = 12; u < 40; u += 5.2) s.budynek(prost(u, u + 0.25, -5.8, -5.5), [-3, 4.1], '#5d6266', null);
  return s;
}

/** Teatr: biała płyta z pasem okien wysunięta nad schody, cienkie słupy, z tyłu wachlarz widowni, u góry wieża sceny. */
function teatr(): Siatka {
  const s = new Siatka();
  const [BIEL, TYNK, CIEMNY] = ['#e4e2dc', '#8d8b86', '#55565a'];
  const [nw, sw]: [P2, P2] = [
    [-25.3, 18.4],
    [-27.4, -20],
  ];
  // ściany zewnętrzne: obrys z mapy, a od zachodu parter cofnięty o 6 m pod płytą
  s.budynek(
    [
      [-19.4, 17.9],
      [-16.4, 17.4],
      [-5.2, 14.6],
      [18.6, 20.4],
      [23.4, 0.3],
      [27.8, 1.3],
      [26.5, -23.8],
      [19, -22.4],
      [-21.4, -20.3],
    ],
    [-5, 10.4],
    TYNK,
    '#5b5e62',
    (p, L, nr) => {
      p(0, L, 9, 10.9, 0.15, BIEL);
      if (L > 12 && nr > 0) okna(p, L, 3.4, 0.56, 5.6, 7.6);
    },
  );
  s.budynek([nw, [-16, 17.4], [-16, -20.5], sw], [5.2, 10.9], BIEL, '#5b5e62', (p, L) => {
    if (L < 12) {
      // boczna ściana z rzędem ukośnych osłon
      for (let u = 0.6; u < L - 0.6; u += 1.1) p(u, u + 0.42, 7, 9.2, 0.35, CIEMNY);
      return;
    }
    if (L > 38.6) return;
    p(0.6, L - 0.6, 7, 9.2, 0.04, SZYBA);
    // na zdjęciach środek pasa ma gęste białe żebra, a końce duże szyby
    for (let u = 0.6; u < L - 0.5; u += u > 11 && u < 29 ? 0.95 : 1.75) p(u, u + 0.14, 7, 9.2, 0.1, '#f1f0ec');
  });
  s.taras(
    [
      [-25.3, 18.4],
      [-27.4, -20],
      [-16, -20.5],
      [-16, 17.4],
    ],
    5.19,
    '#c9c7c0',
  );
  // podcień: szkło foyer, gruby słup w narożniku i szereg cienkich słupów
  s.budynek(
    [
      [-19.8, 16.8],
      [-19.3, 16.8],
      [-20.9, -19.4],
      [-21.4, -19.4],
    ],
    [-0.4, 5.2],
    '#3a464e',
    null,
    (p, L) => {
      for (let u = 0; u < L; u += 2.4) p(u, u + 0.14, -0.4, 5.2, 0.05, '#b9bcbd');
    },
  );
  const w = wzdluz(nw, sw);
  s.budynek(w.prost(1, 1.7, 0.6, 3), [-5, 5.2], CIEMNY, null);
  for (let u = 14; u < 38; u += 2.3) s.budynek(w.prost(u, u + 0.22, 0.7, 0.92), [-5, 5.2], '#efeeea', null);
  // podest i szerokie schody od placu
  s.budynek(w.prost(-1, 39, 0, 7), [-6, -0.35], '#7f7a70', '#b9b5aa');
  for (let i = 0; i < 16; i++)
    s.budynek(w.prost(1.5, 22, -8.2 + i * 0.52, 0), [-6, -4.3 + i * 0.25], '#a8a498', '#c1bdb1');
  for (const u of [0.6, 22]) s.budynek(w.prost(u, u + 0.9, -8.6, 0), [-6, -0.9], '#8b867b', '#a19d92');
  // wieża sceny: dwie przesunięte bryły, na niższej duży ciemny ekran
  s.budynek(
    [
      [-17.6, 12.4],
      [-9.4, 13.4],
      [-9.4, -9.4],
      [-18.4, -9],
    ],
    [10, 23.6],
    '#97948e',
    '#6c6f73',
    (p, L) => p(0, L, 23.2, 23.8, 0.1, '#bdbab3'),
  );
  s.budynek(
    [
      [-9.6, 11.4],
      [-3.6, 10.8],
      [-4.6, -11.4],
      [-10, -11],
    ],
    [10, 22.6],
    '#8c8983',
    '#6c6f73',
  );
  s.budynek(
    [
      [-19.2, -0.6],
      [-18, -0.6],
      [-18.2, -8.8],
      [-19.4, -8.8],
    ],
    [16.4, 21.4],
    '#191b1e',
    '#2a2c30',
    (p, L) => {
      if (L > 5) p(0.3, L - 0.3, 16.7, 21.1, 0.04, '#26303c');
    },
  );
  for (const [x, y] of [
    [-15.6, 9],
    [-13, -5],
    [-6.6, 6],
  ] as const)
    s.budynek(
      [
        [x, y],
        [x + 0.18, y],
        [x + 0.18, y + 0.18],
        [x, y + 0.18],
      ],
      [23, 28.4],
      '#a7abae',
      null,
    );
  return s;
}

/** Sąd: bordowy klinkier w dole, kremowy tynk wyżej, grafitowe dachy, a od ulicy brama z łukiem i dwa szklane wykusze. */
function sad(): Siatka {
  const s = new Siatka();
  const [KLINKIER, TYNK, DACH, STAL] = ['#7a322c', '#e3ddcb', '#3f4246', '#8e9bab'];
  const RAMA = '#8c2c2a';
  const mur =
    (h: number) =>
    (p: Plat, L: number): void => {
      p(0, L, -5, 6.4, 0.05, KLINKIER);
      p(0, L, 6.4, 6.7, 0.12, '#c9c1ad');
      p(0, L, h - 0.4, h, 0.3, '#cfc8b6');
      if (L < 4) return;
      const n = Math.max(1, Math.round(L / 3.4));
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) * L) / n;
        okienkoZLukiem(p, u, 1.3, 0.8, 1.9, 0.09, SZYBA);
        p(u - 0.75, u + 0.75, 3.7, 5.4, 0.08, RAMA);
        p(u - 0.6, u + 0.6, 3.85, 5.25, 0.1, SZYBA);
        // co trzecie pole ma wysokie wąskie okna przez dwa piętra
        if (i % 3 === 1) {
          for (const o of [-0.85, 0.15]) p(u + o, u + o + 0.7, 7.6, 12.4, 0.1, SZYBA);
          continue;
        }
        for (const y of [7.6, 10.9]) {
          if (y + 1.5 > h) continue;
          p(u - 0.75, u + 0.75, y, y + 1.7, 0.08, RAMA);
          p(u - 0.6, u + 0.6, y + 0.15, y + 1.55, 0.1, SZYBA);
        }
      }
    };
  // skrzydło przy ulicy, narożnik i niższe skrzydło od parkingu
  const ulica = wzdluz([-11, 7.4], [43.4, -1.9]);
  s.budynek(ulica.prost(0, 55.2, 0, 19.4), [-5, 14.2], TYNK, null, mur(14.2));
  czterospad(s, ulica.prost(-0.5, 55.7, -0.5, 19.9), 14.2, 5, DACH);
  const ukos = wzdluz([-38.5, -5], [-9.8, -21.9]);
  s.budynek(
    [
      [-37.7, 5.8],
      [-38.5, -5],
      [-28.9, -8.4],
      [-9.8, -21.9],
      [2.8, -24],
      [5.8, -7.4],
      [-9, -4.2],
      [-11, 7.4],
      [-7.6, 26.2],
      [-15.3, 27.7],
      [-27.6, 8.5],
    ],
    [-5, 13.4],
    TYNK,
    DACH,
    mur(13.4),
  );
  czterospad(s, ukos.prost(3, 31, 1, 17), 13.4, 5.2, DACH);
  czterospad(s, wzdluz([-27.4, 8.2], [-15.3, 27.6]).prost(0, 22, -13, 0), 13.4, 5.4, DACH);
  // brama od ulicy: stalowa rama z łukiem u góry i szklane wykusze po bokach
  const f = (u0: number, u1: number, v0: number, v1: number): P2[] => ulica.prost(u0, u1, 19.4 + v0, 19.4 + v1);
  s.budynek(f(17, 33, -4, 1.4), [-5, 17.6], KLINKIER, DACH, (p, L) => {
    if (L < 10) return;
    p(1.2, L - 1.2, -5, 5.2, 0.04, '#23262a');
    for (const u of [0, 4.1, 11, L - 0.9]) p(u, u + 0.9, -5, 17.6, 0.35, STAL);
    for (const y of [5.2, 16.6]) p(0, L, y, y + 0.9, 0.4, STAL);
    for (const y of [7.4, 10.6, 13.6])
      for (const u of [2.5, 6.6, 9.3, 13.4]) p(u - 0.6, u + 0.6, y, y + 1.9, 0.12, SZYBA);
  });
  for (let i = 0; i < 5; i++) {
    const [c, d] = [i / 5, (i + 1) / 5];
    const m = 5.4 * Math.sqrt(1 - ((c + d) / 2) ** 2);
    s.budynek(f(25 - m, 25 + m, -3, 1.7), [17.6 + c * 2.6, 17.6 + d * 2.6], '#5c7486', STAL);
  }
  for (const u of [14.4, 35.6]) {
    const [x, y] = ulica.p(u, 19.6);
    s.budynek(luk(x, y, 2.6, 0, 360, 8).slice(0, -1), [-5, 14.6], '#5a7480', '#6d2a26', (p, L) => {
      for (let v = 0.4; v < 14.6; v += 1.6) p(0, L, v, v + 0.12, 0.04, RAMA);
      p(0, 0.12, -5, 14.6, 0.05, RAMA);
    });
  }
  return s;
}

/** ZUS: długa żółta płyta na bordowych słupach, wysunięta nad wejście, a za nią ceglany blok. */
function zus(): Siatka {
  const s = new Siatka();
  const [ZOLTY, CEGLA] = ['#dcb765', '#a5644b'];
  const pas = (p: Plat, L: number, y0: number, y1: number): void => {
    if (L < 3) return;
    const n = Math.max(1, Math.round(L / 6));
    for (let i = 0; i < n; i++) {
      const [a, b] = [(i * L) / n, ((i + 1) * L) / n];
      p(a + 0.4, b - 0.4, y0, y1, 0.05, SZYBA);
      for (let u = a + 0.4; u < b - 0.4; u += 1.3) p(u, u + 0.12, y0, y1, 0.09, '#efece2');
      p(a - 0.3, a + 0.3, y0 - 0.5, y1 + 0.3, 0.09, CEGLA);
    }
  };
  s.budynek(
    [
      [28.5, 25.8],
      [24, -16.4],
      [23.7, -27],
      [-31.1, -21.7],
      [-30.1, -11.8],
      [-33.2, -11.6],
      [-31.3, 13.2],
      [-28.8, 13],
      [-25.4, 39.8],
      [30, 34.9],
    ],
    [4, 8.6],
    ZOLTY,
    '#8a8880',
    (p, L) => pas(p, L, 5.7, 7.5),
  );
  s.budynek(
    [
      [25.6, 23],
      [21.2, -16],
      [21, -24],
      [-28, -19],
      [-30, 10],
      [-25.6, 13],
      [-22.8, 36.6],
      [26.8, 32],
    ],
    [-4, 4],
    '#7c7568',
    null,
    (p, L) => okna(p, L, 5, 0.7, 0.4, 3.2),
  );
  const slupy: ReadonlyArray<readonly [P2, P2]> = [
    [
      [24.4, -16.4],
      [28.4, 24],
    ],
    [
      [-30, -21.2],
      [23, -26.2],
    ],
    [
      [-25, 39],
      [29.4, 34.2],
    ],
    [
      [-32.4, -10],
      [-31, 12],
    ],
  ];
  for (const [a, b] of slupy) {
    const w = wzdluz(a, b);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let u = 0.5; u < L; u += 6) s.budynek(w.prost(u, u + 0.8, -0.4, 0.4), [-4, 4], '#8a3b30', null);
  }
  s.budynek(
    [
      [-14, 24],
      [15, 21.4],
      [12.6, -13.4],
      [-16.6, -10.8],
    ],
    [8.6, 16.6],
    CEGLA,
    '#77756f',
    (p, L) => {
      p(L / 2 - 3.6, L / 2 + 3.6, 8.6, 16.6, 0.12, ZOLTY);
      for (const y of [10, 13.2])
        okna(
          (a, b, c, d, e, k) => p(a + L / 2 - 3, b + L / 2 - 3, c, d, e + 0.12, k),
          6,
          2,
          0.8,
          y,
          y + 1.6,
          SZYBA,
          '#efece2',
        );
      p(0, L, 16, 16.8, 0.1, '#8b5340');
    },
  );
  s.budynek(
    [
      [-4, 9],
      [4, 8.4],
      [3.4, 0.4],
      [-4.6, 1],
    ],
    [16.6, 19.4],
    CEGLA,
    '#77756f',
  );
  return s;
}

/** Krzyż z dwóch listew na ścianie. */
const krzyz = (p: Plat, u: number, y0: number, y1: number, ramie: number, przed: number, kolor: string): void => {
  p(u - 0.22, u + 0.22, y0, y1, przed, kolor);
  const y = y0 + (y1 - y0) * 0.68;
  p(u - ramie, u + ramie, y - 0.2, y + 0.2, przed, kolor);
};
/** Wieżyczka albo hełm: kolejne ośmioboki od dołu, każdy z promieniem i wysokością, na końcu szpic z krzyżem. */
function helm(
  s: Siatka,
  x: number,
  y: number,
  pierscienie: readonly (readonly [r: number, h: number])[],
  kolor: string,
  szczyt: number,
): void {
  const kolo = (r: number, h: number): P3[] =>
    luk(x, y, r, 22.5, 382.5, 8)
      .slice(0, -1)
      .map(([a, b]) => [a, h, -b] as const);
  pierscienie.slice(1).forEach(([r, h], i) => s.bryla(kolo(pierscienie[i]![0], pierscienie[i]![1]), kolo(r, h), kolor));
  s.budynek(
    [
      [x - 0.09, y - 0.09],
      [x + 0.09, y - 0.09],
      [x + 0.09, y + 0.09],
      [x - 0.09, y + 0.09],
    ],
    [pierscienie.at(-1)![1], szczyt],
    '#3a3b3c',
    '#3a3b3c',
  );
  s.budynek(
    [
      [x - 0.7, y - 0.07],
      [x + 0.7, y - 0.07],
      [x + 0.7, y + 0.07],
      [x - 0.7, y + 0.07],
    ],
    [szczyt - 1, szczyt - 0.8],
    '#3a3b3c',
    '#3a3b3c',
  );
}

/** Kościół franciszkanów: szczyt z trzema krzyżami, ośmioboczna wieża z zegarami i zielony dach. */
function franciszkanie(): Siatka {
  const s = new Siatka();
  const [TYNK, DACH] = ['#d9cdbd', '#7fae9f'];
  // nawa biegnie z północy (wejście) na południe
  const n = wzdluz([-15.4, 16.4], [-10.2, -16.4]);
  const przod = (p: Plat, L: number, nr: number): void => {
    if (nr !== 3) {
      if (L > 20) for (let u = 3; u < L - 2; u += 4.6) okienkoZLukiem(p, u, 1.5, 5, 9, 0.08, SZYBA);
      return;
    }
    okienkoZLukiem(p, L / 2, 9.4, 4.8, 9.4, 0.06, '#c4b8a8');
    okienkoZLukiem(p, L / 2, 9, 4.8, 9.4, 0.08, '#e4dacb');
    krzyz(p, L / 2, 5.2, 13, 2.1, 0.16, '#6b3a2a');
    for (const o of [-3, 3]) krzyz(p, L / 2 + o, 5.2, 9.8, 1.1, 0.16, '#6b3a2a');
  };
  s.budynek(n.prost(0, 33.6, 0, 18.4), [-3, 11.6], TYNK, null, przod);
  dwuspad(s, n.prost(-0.3, 33.6, -0.6, 19), 11.6, 7.6, DACH, TYNK);
  // zadaszone wejście ze schodami
  s.budynek(n.prost(-4.6, 0, 1, 17.4), [3.7, 4.3], '#4a2f28', '#3f4a45');
  for (const v of [1.4, 5.4, 9, 12.6, 16.4]) s.budynek(n.prost(-4.2, -3.6, v, v + 0.6), [-3, 3.7], '#6b4336', null);
  s.budynek(n.prost(-0.3, 0, 3, 15.4), [0, 3.6], '#4b332b', null);
  for (let i = 0; i < 6; i++) s.budynek(n.prost(-7.6 + i * 0.5, 0, 0, 18), [-3, -0.9 + i * 0.16], '#8d5a49', '#a08a7e');
  // wieża po prawej stronie wejścia, z jasnymi pilastrami na narożach
  const [x, y] = [-14.3, 19];
  s.budynek(luk(x, y, 3.5, 22.5, 382.5, 8).slice(0, -1), [-3, 24.6], TYNK, null, (p, L) => {
    p(0, 0.45, -3, 22, 0.16, '#eee6da');
    p(L - 0.45, L, -3, 22, 0.16, '#eee6da');
    p(0, L, 15.6, 16.1, 0.22, '#c4b8a8');
    krag(p, L / 2, 17.4, 0.95, 0.14, '#8e2d28');
    krag(p, L / 2, 17.4, 0.72, 0.17, '#efe9df');
    okienkoZLukiem(p, L / 2, 1.5, 19, 21.6, 0.1, '#20262a');
    p(0, L, 24, 24.7, 0.35, '#c4b8a8');
  });
  helm(
    s,
    x,
    y,
    [
      [4.1, 24.6],
      [3.3, 26],
      [1.6, 26.4],
      [1.6, 28.8],
      [2, 28.9],
      [0.15, 31],
    ],
    '#35584f',
    33.6,
  );
  // boczna kaplica z łącznikiem do klasztoru
  s.budynek(
    [
      [6.8, 1.5],
      [9.8, 2],
      [11.3, -7.1],
      [6.6, -7.8],
    ],
    [-3, 9.6],
    TYNK,
    '#7a4a3c',
    (p, L) => okna(p, L, 3, 0.4, 3, 5),
  );
  return s;
}

/** Kościół akademicki: biała fasada z trójkątnym szczytem, ceglane ściany z przyporami i sygnaturka. */
function akademicki(): Siatka {
  const s = new Siatka();
  const [BIEL, CEGLA, DACH] = ['#e9e8e4', '#9a5140', '#a8472f'];
  const n = wzdluz([-6.1, -5], [4.2, -3.8]);
  s.budynek(n.prost(0, 9.6, 0, 9.8), [-3, 11.2], CEGLA, null, (p, L, nr) => {
    if (nr === 3) {
      // od zachodu biała fasada z drzwiami i figurą we wnęce
      p(0, L, -3, 11.2, 0.05, BIEL);
      okienkoZLukiem(p, L / 2, 1.5, 0, 2.2, 0.1, '#5a2f22');
      okienkoZLukiem(p, L / 2, 1, 4.8, 6.6, 0.1, '#a9a69e');
      p(0, L, 10.8, 11.3, 0.25, '#7a4436');
      return;
    }
    for (const u of [0, L / 2 - 0.4, L - 0.8]) p(u, u + 0.8, -3, 8.6, 0.6, BIEL);
    for (const u of [L * 0.27, L * 0.73]) okienkoZLukiem(p, u, 1, 3.6, 7, 0.1, BIEL);
  });
  const [a, b] = [n.p(9.6, 1), n.p(9.6, 8.8)];
  s.budynek([a, n.p(12.4, 3), n.p(12.4, 6.8), b], [-3, 10.4], CEGLA, DACH);
  dwuspad(s, n.prost(-0.3, 9.9, -0.4, 10.2), 11.2, 4.6, DACH, BIEL);
  const [x, y] = n.p(3.4, 4.9);
  helm(
    s,
    x,
    y,
    [
      [0.8, 14.8],
      [0.8, 16.6],
      [1.1, 16.8],
      [0.7, 17.6],
      [0.45, 17.8],
      [0.45, 18.8],
      [0.08, 20],
    ],
    '#4d4a48',
    21.4,
  );
  return s;
}

/** Kościół Królowej Apostołów: prosta bryła z cegły i smukła, ścięta u góry wieża ze szklaną ścianą w kratę. */
function krolowej(): Siatka {
  const s = new Siatka();
  const [CEGLA, RAMA] = ['#b3a285', '#ddd6c4'];
  s.budynek(
    [
      [-22.9, -29.9],
      [4, -35.3],
      [11, -1.1],
      [5.2, 4.7],
      [-10.5, 11.5],
      [-15.3, 12.5],
      [-17, -12],
    ],
    [-3, 13.4],
    CEGLA,
    '#6d7073',
    (p, L) => {
      p(0, L, 12.7, 13.6, 0.35, '#8f8167');
      if (L < 12) return;
      p(L * 0.2, L * 0.86, 5.6, 10.8, 0.06, '#47596a');
      for (let u = L * 0.2; u < L * 0.86; u += 1.5) p(u, u + 0.16, 5.6, 10.8, 0.1, RAMA);
      for (const y of [5.6, 7.3, 9, 10.7]) p(L * 0.2, L * 0.86, y, y + 0.14, 0.1, RAMA);
    },
  );
  // wieża w rzucie trapezu, dach opada w stronę kościoła
  const w = wzdluz([8.6, 5.2], [13.6, 10]);
  const r = w.prost(0, 6.4, -6.2, 0);
  const wys = [35, 39, 39, 35];
  const dol = r.map(([x, y]) => [x, -3, -y] as const);
  const gora = r.map(([x, y], i) => [x, wys[i]!, -y] as const);
  s.bryla(dol, gora, CEGLA, '#6d7073');
  s.budynek(r, [-3, 35], CEGLA, null, (p, L, nr) => {
    if (nr !== 1) return;
    p(0.7, L - 0.7, 3.4, 38, 0.06, '#51646f');
    for (const u of [0.7, L / 3, (2 * L) / 3 - 0.2, L - 0.9]) p(u, u + 0.26, 3.4, 38, 0.14, RAMA);
    for (let y = 3.4; y < 38; y += 2.45) p(0.7, L - 0.7, y, y + 0.24, 0.14, RAMA);
    p(1.4, L - 1.4, -1, 2.8, 0.08, '#33302c');
  });
  const [x, y] = w.p(6, -3);
  s.budynek(
    [
      [x, y],
      [x + 0.16, y],
      [x + 0.16, y + 0.16],
      [x, y + 0.16],
    ],
    [38, 42],
    '#4a4a48',
    null,
  );
  return s;
}

const cel = process.argv[2]!;
zapiszModel(cel, 'dworzec', 'Dworzec kolejowy', dworzec(), 467625, 246985);
zapiszModel(cel, 'teatr', 'Teatr Ziemi Rybnickiej', teatr(), 467535, 247680);
zapiszModel(cel, 'sad', 'Sąd Okręgowy', sad(), 467445, 246965);
zapiszModel(cel, 'zus', 'ZUS', zus(), 467170, 247005);
zapiszModel(cel, 'franciszkanie', 'Kościół franciszkanów', franciszkanie(), 466845, 247505);
zapiszModel(cel, 'akademicki', 'Kościół akademicki', akademicki(), 467470, 248135);
zapiszModel(cel, 'krolowej-apostolow', 'Kościół Królowej Apostołów', krolowej(), 467575, 247170);
