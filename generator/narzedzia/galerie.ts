/**
 * Własne modele dwóch galerii handlowych przy trasie w Rybniku: Focus Park i Rybnik Plaza. Rzuty brył pochodzą
 * z ortofotomapy GUGiK, wysokości z modelu powierzchni GUGiK, a materiały i podział ścian ustalono, oglądając zdjęcia
 * budynków w internecie. Same zdjęcia nie trafiły ani do modeli, ani do repozytorium. Okna i detale są uproszczone, a
 * szyldy są jednobarwne, bez nazw i znaków firm.
 *
 *   node --experimental-strip-types generator/narzedzia/galerie.ts tory-wlasne/rybnik/modele
 *
 * Układ: metry od punktu odniesienia, x na wschód i y na północ siatki PL-1992; wysokość 0 to teren przy budynku.
 */
import { JASNA_SZYBA, krag, los, luk, murek, okna, SZYBA, wypukly, zapiszModel } from './bryly.ts';
import { lewoskretny, type P2, type P3, type Plat, Siatka } from './glb.ts';

/** Auta na parkingu na dachu: rzędy co 15,5 m, część miejsc pusta. */
function auta(s: Siatka, obrys: readonly P2[], y: number, kat: number, zajete: number, ziarno: number): void {
  const R = los(ziarno);
  const [c, d] = [Math.cos(kat), Math.sin(kat)];
  const w = (x: number, z: number): boolean => {
    let t = false;
    obrys.forEach(([a, b], i) => {
      const [e, f] = obrys[(i + obrys.length - 1) % obrys.length]!;
      if (b > z !== f > z && x < ((e - a) * (z - b)) / (f - b) + a) t = !t;
    });
    return t;
  };
  const LAKIER = ['#e6e8ea', '#b7bcc1', '#7f858b', '#26292e', '#17181b', '#9c2a2c', '#2b4a7c', '#d5d0c4'];
  for (let u = -70; u < 70; u += 15.5)
    for (const bok of [0, 5.2])
      for (let v = -70; v < 70; v += 2.6) {
        const naMiejscu = (a: number, b: number): P2 => [
          (u + bok + a) * c - (v + b) * d,
          (u + bok + a) * d + (v + b) * c,
        ];
        const rogi: P2[] = [naMiejscu(-2.6, -1.3), naMiejscu(2.6, -1.3), naMiejscu(2.6, 1.3), naMiejscu(-2.6, 1.3)];
        if (!rogi.every(([a, b]) => w(a, b))) continue;
        s.taras(
          [naMiejscu(-2.5, -1.34), naMiejscu(2.5, -1.34), naMiejscu(2.5, -1.24), naMiejscu(-2.5, -1.24)],
          y + 0.03,
          '#e9e7e0',
        );
        if (R() > zajete) continue;
        const lak = LAKIER[Math.floor(R() * LAKIER.length)]!;
        const prost = (a: number, b: number): P2[] => [
          naMiejscu(-a, -b),
          naMiejscu(a, -b),
          naMiejscu(a, b),
          naMiejscu(-a, b),
        ];
        s.budynek(prost(2.1, 0.88), [y + 0.3, y + 0.92], lak, lak);
        s.budynek(prost(1.15, 0.78), [y + 0.92, y + 1.42], '#1b2128', lak);
      }
}
// ---------- Focus Park ----------
const FOCUS: Record<string, readonly P2[]> = {
  cokol: [
    [2.6, 57.1],
    [16, 55.8],
    [28, 53.8],
    [39.8, 34.6],
    [55.4, 25.7],
    [54.1, -32.5],
    [29.6, -60.8],
    [-32.2, -46.6],
    [-27.9, -27.3],
    [-23.1, -27],
    [-21.8, -20.9],
    [-46.2, -20.1],
    [-37.1, 24.1],
    [-31.4, 21.7],
    [-4.1, 16.9],
  ],
  pietro: [
    [5.5, 55.4],
    [16, 55.8],
    [16, 47.9],
    [26.9, 46.9],
    [28, 37.8],
    [39.8, 34.6],
    [39.8, -44.2],
    [34.5, -44.2],
    [30.9, -55.4],
    [-27.9, -45],
    [-24.2, -27.3],
    [-21, -27],
    [-19.9, -18],
    [-41.4, -16.4],
    [-34.3, 20.6],
    [-3.3, 16.9],
  ],
  wsch: [
    [40.1, 24.1],
    [55.4, 28.9],
    [54.6, -28.1],
    [40.6, -28.1],
  ],
  techE: [
    [40.9, 21.7],
    [49.7, 21.7],
    [48.9, -2.4],
    [40.9, -2.4],
  ],
  skrzydlo: [
    [55.8, 39.9],
    [62.1, 39.9],
    [60.5, -28.6],
    [54.6, -28.1],
  ],
  slod_a: [
    [-41.1, 58.7],
    [-31.8, 57.9],
    [-33.4, 24.9],
    [-44.3, 25.7],
  ],
  slod_b: [
    [-31.4, 63.5],
    [-14.9, 62.4],
    [-17.8, 24.4],
    [-33, 24.9],
    [-32.1, 51.4],
  ],
  slod_c: [
    [-14.9, 62.7],
    [-4.1, 61.1],
    [-7, 45.8],
    [-16.3, 46.9],
  ],
  slod_d: [
    [-16.3, 46.9],
    [-7, 45.8],
    [-9.2, 23.8],
    [-17.8, 24.4],
  ],
  pasaz: [
    [-0.9, 65.9],
    [4.2, 64.6],
    [-4.4, 22.2],
    [-9.2, 23.8],
  ],
  blok1: [
    [-37.1, 24.1],
    [-31.4, 23.3],
    [-33.4, 10.9],
    [-39.1, 11.6],
  ],
  blok2: [
    [19.5, -39.1],
    [32.5, -41.8],
    [30.9, -55.4],
    [18.1, -52.2],
  ],
  blok3: [
    [40.6, -2.9],
    [49.7, -4],
    [49.2, -15.3],
    [53.8, -16.1],
    [53.4, -27],
    [40.6, -25.7],
  ],
  polnoc: [
    [16.5, 55.9],
    [34.5, 54.3],
    [26.9, 46.9],
    [16, 47.9],
  ],
};
const ROTUNDA = luk(-70 + 697 * 0.1607, 90 - 318 * 0.1607, 14.9, 0, 360, 40).slice(0, -1);
const KLINKIER = '#8f5a4c';
function focus(): Siatka {
  const s = new Siatka();
  const f = FOCUS;
  const TERAKOTA = '#b4614a';
  const ZALUZJA = '#3b3d40';
  const PANEL = '#a9adb0';
  const SREBRO = '#c3c8cc';
  // pas nad witrynami, ciemne szkło parteru i ceglane słupy podcienia
  const parter = (p: Plat, L: number, slup: string): void => {
    p(0, L, 0.3, 4.3, 0.04, SZYBA);
    for (let u = 0; u < L - 0.8; u += 5.6) p(u, u + 1, -4, 4.3, 0.22, slup);
    p(0, L, 4.3, 4.7, 0.3, '#8d9195');
  };
  // elewacja z terakotowych płyt: poziome fugi, wąskie jasne wnęki i srebrny pas u góry
  const terakota = (p: Plat, L: number): void => {
    for (let y = 5.6; y < 15; y += 0.9) p(0, L, y, y + 0.07, 0.03, '#96503d');
    for (let u = 4.6; u < L - 2; u += 9.2) {
      p(u, u + 1.5, 4.7, 14.8, 0.06, '#c9c6c0');
      p(u + 0.35, u + 1.15, 5.4, 14.2, 0.09, '#55626b');
    }
    p(0, L, 14.8, 16.8, 0.2, SREBRO);
    parter(p, L, TERAKOTA);
  };
  // łagodnie wygięta srebrna elewacja od południowego wschodu: płyty, dwa pasy okien i szkło w parterze
  const srebrna = (p: Plat, L: number, nr: number): void => {
    for (let y = 4.7; y < 16.6; y += 1.3) p(0, L, y, y + 0.08, 0.05, '#8f959a');
    for (let u = 0; u < L; u += 2.4) p(u, u + 0.06, 4.7, 16.8, 0.05, '#9ea4a9');
    if (nr < 2 || nr > 9) p(0, L, 11.2, 14.2, 0.09, '#5b7280');
    if (nr > 1) p(0, L, 5.6, 8.6, 0.09, SZYBA);
    p(0, L, 16.2, 16.9, 0.25, '#dadde0');
    parter(p, L, '#9ba1a6');
  };
  const PLYTA = 12;
  const luk1 = wypukly([54.1, -32.5], [29.6, -60.8], -1.6, PLYTA);
  const cokol = lewoskretny(f['cokol']!.flatMap((q) => (q[0] === 54.1 ? luk1 : q[0] === 29.6 ? [] : [q])));
  const CEGLY = [KLINKIER, '#98604f', '#845044', '#a06b5a'];
  s.budynek(cokol, [-4, 16.8], TERAKOTA, '#a9a498', (p, L, nr) => {
    const [a, b] = [cokol[nr]!, cokol[(nr + 1) % cokol.length]!];
    const [x, y] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const plyta = luk1.findIndex((q) => q === b);
    if (plyta >= 0 && luk1.includes(a)) {
      p(0, L, -4, 16.8, 0.02, SREBRO);
      return srebrna(p, L, plyta);
    }
    // od strony skrzydła, na północy i południu nowa elewacja, na zachodzie klinkier podzielony jak rząd kamienic
    if (y > 30 || x > 40 || y < -40) return terakota(p, L);
    const n = Math.max(1, Math.round(L / 9));
    const w = L / n;
    for (let i = 0; i < n; i++) {
      const [c, d] = [i * w, (i + 1) * w];
      p(c, d, -4, 16.8, 0.02, CEGLY[(i * 3 + nr) % 4]!);
      p(c, c + 0.5, -4, 17, 0.35, '#74463b');
      p(c, d, 4.6, 5, 0.2, '#cfc6b4');
      p(c, d, 16.1, 16.8, 0.3, '#cfc6b4');
      if (w < 4) continue;
      p(c + 0.9, d - 0.5, 0.5, 4, 0.06, SZYBA);
      const pol = (d - c - 1.4) / 3;
      for (let k = 0; k < 3; k++)
        for (const v of [6, 9.6, 13])
          p(c + 0.95 + k * pol, c + 0.5 + (k + 1) * pol, v, v + 2.4, 0.08, k === 1 ? JASNA_SZYBA : SZYBA);
    }
  });
  // cofnięte piętra parkingu za grafitowymi żaluzjami, u góry ząbkowanymi
  s.budynek(f['pietro']!, [16.6, 23.6], ZALUZJA, '#b5b1a7', (p, L) => {
    for (let u = 0; u < L; u += 0.9) p(u, u + 0.12, 16.8, 23.6, 0.1, '#54575b');
    const zab = Math.max(1, Math.round(L / 6));
    for (let i = 0; i < zab; i++)
      for (let k = 0; k < 4; k++) {
        const [c, d] = [((i + k / 4) * L) / zab, ((i + (k + 1) / 4) * L) / zab];
        const h = 24.4 + k * 0.75;
        p(c, d, 23.4, h, 0.14, ZALUZJA);
        p(d, c, 23.6, h, 0.1, '#4a4d51');
        p(c, d, h - 0.14, h, 0.18, '#6b6f73');
      }
  });
  auta(s, f['pietro']!, 23.62, -0.12, 0.3, 11);
  // rotunda z pochylnią: dół z szarych paneli, góra z grafitowej blachy
  s.budynek(ROTUNDA, [-4, 27.3], ZALUZJA, '#6e7371', (p, L, i) => {
    p(0, L, -4, 16.6, 0.12, PANEL);
    for (let y = 0.6; y < 16.4; y += 1.55) p(0, L, y, y + 0.08, 0.15, '#7d8286');
    if (i % 2) p(0, 0.08, 0, 16.6, 0.16, '#868b8f');
    p(0, L, 16.5, 16.9, 0.3, '#d0d3d6');
    for (const u of [0.2, 0.9, 1.6]) p(u, u + 0.16, 16.9, 27.3, 0.08, '#4d5054');
    p(0, L, 26.9, 27.5, 0.16, '#55585c');
  });
  // wjazd na parking i jednobarwne szyldy najemców, jak na zdjęciach: dwa słupki tablic, bez nazw
  const [rx, ry, r] = [-70 + 697 * 0.1607, 90 - 318 * 0.1607, 14.9];
  const tablica = (kat: number, szer: number, y0: number, y1: number, kolor: string): void => {
    const [c, d] = [((kat - szer) * Math.PI) / 180, ((kat + szer) * Math.PI) / 180];
    const q = (k: number): P2 => [rx + (r + 0.45) * Math.cos(k), ry + (r + 0.45) * Math.sin(k)];
    s.sciana(
      [
        [q(c)[0], y0, -q(c)[1]],
        [q(d)[0], y0, -q(d)[1]],
        [q(d)[0], y1, -q(d)[1]],
        [q(c)[0], y1, -q(c)[1]],
      ],
      kolor,
    );
  };
  tablica(78, 13, 0, 3.6, '#17191c');
  const SZYLDY = [
    '#1d2430',
    '#e8e9ea',
    '#23407a',
    '#b3262b',
    '#1f1f22',
    '#dadcdd',
    '#2c6a4a',
    '#c8ccd0',
    '#2a2d33',
    '#a8323a',
  ];
  SZYLDY.forEach((k, i) =>
    tablica(i % 2 ? 70 : 85, 6.2, 4.6 + Math.floor(i / 2) * 2.2, 6.3 + Math.floor(i / 2) * 2.2, k),
  );
  tablica(78, 5, 21.6, 25.2, '#2f86b8');
  // komin dawnego browaru: ceglany, zwężany, z jasnymi obręczami i masywną podstawą
  const kolo = (R: number, y: number): P3[] =>
    luk(30.6, 57.6, R, 0, 360, 16)
      .slice(0, -1)
      .map(([x, z]) => [x, y, -z] as const);
  s.bryla(kolo(2.5, -4), kolo(2.5, 6.4), '#b5714f');
  s.bryla(kolo(2.7, 6.4), kolo(2.7, 7), '#c98c66');
  for (let i = 0; i < 7; i++) {
    const [c, d] = [7 + i * 2.05, 7 + (i + 1) * 2.05];
    s.bryla(kolo(1.98 - i * 0.045, c), kolo(1.94 - i * 0.045, d - 0.16), '#a2452f');
    s.bryla(kolo(2.04 - i * 0.045, d - 0.16), kolo(2.04 - i * 0.045, d), '#cfa58c');
  }
  s.bryla(kolo(1.9, 21.35), kolo(1.9, 21.9), '#8b3c2a', '#2b2422');
  // niskie skrzydło od ulicy Chrobrego
  s.budynek(f['skrzydlo']!, [-4, 7.6], KLINKIER, '#7a736c', (p, L) => {
    okna(p, L, 6, 0.74, 0.4, 3.4);
    okna(p, L, 3, 0.45, 4.7, 6.5, SZYBA, '#cfc6b4');
    p(0, L, 3.7, 4.2, 0.35, '#cfc6b4');
  });
  // dawna słodownia browaru: stara cegła, małe okna w równych rzędach
  for (const [k, h] of [
    ['slod_a', 12],
    ['slod_b', 16.2],
    ['slod_c', 19.4],
    ['slod_d', 12],
  ] as const)
    s.budynek(f[k]!, [-4, h], '#8a4a3a', '#74777a', (p, L) => {
      for (let y = 1.2; y + 2 < h - 0.6; y += 3.6) okna(p, L, 3.1, 0.38, y, y + 1.9, SZYBA, '#a86a55');
      for (let u = 0; u < L; u += 6.2) p(u, u + 0.6, -4, h, 0.18, '#7b4133');
      p(0, L, h - 0.6, h + 0.3, 0.25, '#6d3a2e');
    });
  // szklany pasaż między słodownią a nową częścią
  s.budynek(f['pasaz']!, [-4, 13.4], '#80969f', '#8ea3ab', (p, L) => {
    for (let u = 0; u < L; u += 1.6) p(u, u + 0.1, 0, 13.4, 0.08, '#d8e0e4');
    for (let y = 1.6; y < 13; y += 1.6) p(0, L, y, y + 0.1, 0.09, '#d8e0e4');
  });
  for (const [k, h, kolor] of [
    ['blok1', 26.6, '#494c50'],
    ['blok2', 26.8, '#3f4245'],
    ['blok3', 23.9, '#494c50'],
    ['techE', 21.6, '#7d8589'],
    ['polnoc', 25.6, '#3f4245'],
  ] as const)
    s.budynek(f[k]!, [15, h], kolor, '#97958e', (p, L) => {
      p(0, L, h - 0.3, h + 0.1, 0.15, '#6b6f73');
      if (kolor !== '#7d8589') for (let u = 0; u < L; u += 0.9) p(u, u + 0.12, 16.8, h, 0.1, '#5a5d61');
    });
  // szklany daszek na słupach nad wejściem obok słodowni
  s.budynek(
    [
      [-3.4, 71],
      [9.5, 69],
      [7.6, 58.6],
      [-5.2, 60.4],
    ],
    [6.6, 6.95],
    '#c9ced2',
    '#9fb4be',
  );
  for (const [x, y] of [
    [-2.6, 70.2],
    [8.6, 68.5],
  ] as const)
    s.budynek(luk(x, y, 0.16, 0, 360, 8).slice(0, -1), [-4, 6.6], '#b9bec2', null);
  // stalowa krata z tablicami najemców od strony ulicy Chrobrego
  s.budynek(
    [
      [55.4, 41],
      [62.6, 41],
      [62.6, 40.2],
      [55.4, 40.2],
    ],
    [-4, 12.6],
    '#4c5054',
    '#4c5054',
    (p, L) => {
      if (L < 2) return;
      for (let u = 0; u < L; u += 0.6) p(u, u + 0.08, 0, 12.6, 0.06, '#7a7f84');
      const R = los(5);
      for (let y = 2; y < 10; y += 1.5)
        for (let u = 0.5; u < L - 2; u += 2.3)
          if (R() < 0.75) p(u, u + 1.9, y, y + 1.1, 0.12, SZYLDY[Math.floor(R() * SZYLDY.length)]!);
      p(0, L, 10.6, 12.6, 0.12, '#26282b');
    },
  );
  return s;
}

// ---------- Rybnik Plaza ----------
const PLAZA: Record<string, readonly P2[]> = {
  soczewka: [
    [-77.2, 45.9],
    [-73.4, 50.9],
    [-66.9, 51.5],
    [-61.2, 47.2],
    [-61.6, 40.6],
    [-65.4, 35.4],
    [-70.6, 37.8],
  ],
  parkZ: [
    [-68.7, 22.8],
    [-20.9, 28.4],
    [-10.6, -18.4],
    [-57.5, -28.8],
  ],
  techS: [
    [-57.5, -28.8],
    [-12.5, -20.3],
    [-10.2, -32.5],
    [-53.7, -44.7],
  ],
  techW: [
    [-50.9, 43.4],
    [-23.7, 50],
    [-20.6, 27.9],
    [-47.7, 21.5],
  ],
  techN: [
    [-31.2, 63.1],
    [4.4, 70.6],
    [10, 66.9],
    [10.9, 63.1],
    [-1.6, 60.3],
    [2.1, 38.8],
    [-18.1, 35],
    [-23.7, 50],
    [-29.7, 50],
  ],
  kino: [
    [-1.6, 60.3],
    [46.6, 71.6],
    [50.3, 56.6],
    [66.3, 60.3],
    [73.2, 19.1],
    [36.3, 11.2],
    [31, 44.4],
    [2.1, 38.8],
  ],
  techM: [
    [-20.6, 34.6],
    [31, 44.4],
    [32.5, 27.1],
    [-19.6, 17.8],
  ],
  parkW: [
    [-19.6, 17.8],
    [32.5, 27.1],
    [36.6, -5.3],
    [2.5, -17.9],
    [-10.6, -19.4],
  ],
  wejscie: [
    [1.6, -19.4],
    [36.6, -5.3],
    [44.9, -43.8],
    [11.9, -64.4],
  ],
  swietlik: [
    [8.7, 6.9],
    [16.6, 9.1],
    [25.9, -25.9],
    [15.6, -29.7],
  ],

  lukN: [
    [47.5, 68.8],
    [56.9, 63.1],
    [65.3, 60.1],
    [50.3, 56.6],
  ],
  klima: [
    [36.3, 6.9],
    [64.4, 14.4],
    [66.6, 1.2],
    [37.2, -5.3],
  ],
  rampa: [
    [64.4, 15.3],
    [73.2, 18.5],
    [76, 3.1],
    [66.6, 0.3],
  ],
};
const WALEC: P2 = [-100 + (1128 - 933.3) * 0.1875, 95 - 310 * 0.1875];
function plaza(): Siatka {
  const s = new Siatka();
  const f = PLAZA;
  const BETON = '#d3d1ca';
  // parking: betonowe balustrady, między nimi ciemne wnętrze, a na kratach pnącza
  const parking = (r: readonly P2[], h: number): void =>
    s.budynek(r, [-5, h], '#34373a', '#aba79d', (p, L, nr) => {
      for (let y = h - 0.1; y > -3; y -= 3.4) p(0, L, y - 0.3, y + 1.05, 0.15, BETON);
      for (let u = 0; u < L; u += 7.6) p(u, u + 0.5, -5, h, 0.2, '#bdbbb4');
      const R = los(77 + nr);
      for (let u = 2; u < L - 4; u += 7.6) {
        p(u, u + 4.6, 0, h * (0.5 + 0.35 * R()), 0.32, R() < 0.5 ? '#4f6a38' : '#5d7541');
        for (let k = 0; k < 5; k++) p(u + k * 1.15, u + k * 1.15 + 0.07, 0, h + 0.8, 0.4, '#8b9094');
      }
    });
  parking(f['parkZ']!, 14);
  murek(s, f['parkZ']!, 14, 1.05, BETON);
  auta(s, f['parkZ']!, 14.02, 0.17, 0.34, 5);
  s.budynek(f['parkW']!, [-5, 10.8], BETON, '#aba79d');
  auta(s, f['parkW']!, 10.82, 0.17, 0.3, 9);
  // stalowa iglica i kratownice nad skrajem dachu parkingu, a pod nimi dwa okrągłe wyloty
  const [pz1, pz2] = [f['parkZ']![0]!, f['parkZ']![3]!];
  const wzdl = (k: number, w: number): P2 => {
    const L = Math.hypot(pz2[0] - pz1[0], pz2[1] - pz1[1]);
    const [x, y] = [(pz2[0] - pz1[0]) / L, (pz2[1] - pz1[1]) / L];
    return [pz1[0] + x * k + y * w, pz1[1] + y * k - x * w];
  };
  const slupek = (k: number, w: number, r: number, y0: number, y1: number, kolor: string): void =>
    s.budynek([wzdl(k - r, w - r), wzdl(k + r, w - r), wzdl(k + r, w + r), wzdl(k - r, w + r)], [y0, y1], kolor, kolor);
  for (let k = 5; k < 50; k += 8) {
    for (const w of [0.4, 5]) for (const o of [0, 5]) slupek(k + o, w, 0.12, 14, 17.2, '#6d7276');
    for (let i = 0; i < 9; i++)
      s.budynek(
        [wzdl(k + i * 0.62, 0), wzdl(k + i * 0.62 + 0.16, 0), wzdl(k + i * 0.62 + 0.16, 5.4), wzdl(k + i * 0.62, 5.4)],
        [17.1, 17.35],
        '#5f6468',
        '#7c8185',
      );
  }
  slupek(9, -1.4, 0.42, -4, 9, '#5f6468');
  slupek(9, -1.4, 0.26, 9, 17, '#5f6468');
  slupek(9, -1.4, 0.12, 17, 23, '#5f6468');
  // betonowy walec z pochylnią: rzędy okrągłych otworów schodzą wzdłuż pochylni
  const n = 48;
  const kolo = luk(...WALEC, 14.4, 0, 360, n).slice(0, -1);
  s.budynek(kolo, [-4, 21.2], '#d6d4cd', '#c4c5c3', (p, L, i) => {
    for (let rzad = 0; rzad < 5; rzad++) {
      const y = 2 + rzad * 3.3 + (i / n) * 1.8;
      if (i % 2 === 0) krag(p, L / 2, y, 0.5, 0.03, '#23282c');
      else for (const o of [-0.35, 1.3]) krag(p, L / 2, y + o, 0.14, 0.03, '#3a4045');
    }
    if (i % 4 === 0) p(0, 0.06, -4, 21.2, 0.02, '#b3b1aa');
    for (const y of [5.2, 10.4, 15.6]) p(0, L, y, y + 0.06, 0.02, '#b3b1aa');
    p(0, L, 20.5, 21.6, 0.12, '#c9c7c0');
  });
  // szklany ścięty walec na jego dachu
  s.budynek(f['soczewka']!, [21.1, 26.4], '#8a9ea8', '#9db0b8', (p, L) => {
    for (let y = 22; y < 26; y += 1.2) p(0, L, y, y + 0.1, 0.05, '#e3e8ea');
    p(0, 0.1, 21, 26.4, 0.06, '#e3e8ea');
  });
  // sale kina: srebrne panele z kratą podziałów
  const panele = (r: readonly P2[], h: number, kolor: string, dach: string): void =>
    s.budynek(r, [-5, h], kolor, dach, (p, L) => {
      for (let y = 0; y < h; y += 2) p(0, L, y, y + 0.09, 0.04, '#8c949a');
      for (let u = 0; u < L; u += 2.6) p(u, u + 0.09, 0, h, 0.05, '#8c949a');
      p(0, L, h - 0.5, h + 0.15, 0.18, '#dfe3e6');
    });
  panele(f['kino']!, 24.2, '#bcc3c8', '#c3c6ca');
  // zaokrąglona część przed kinem: jasny beton, żaluzje, pas okien i podcień wjazdu
  const lukW = wypukly([73.2, 19.1], [67.2, 60.5], 7.6, 16);
  s.budynek([...lukW, [66.3, 60.3]], [-5, 15.7], '#cfcdc6', '#a3a5a5', (p, L, nr) => {
    if (nr >= 16) return;
    p(0, 0.05, 0, 15.7, 0.03, '#a9a7a0');
    p(0, L, 15.2, 15.9, 0.12, '#dedcd6');
    if (nr < 3 || nr > 12) return p(0, L, 7.4, 7.5, 0.03, '#a9a7a0');
    for (let y = 11.6; y < 15; y += 0.42) p(0, L, y, y + 0.24, 0.1, '#8b9094');
    p(0, L, 6, 11.4, 0.08, '#5f7f92');
    for (const y of [6, 7.8, 9.6, 11.3]) p(0, L, y, y + 0.1, 0.13, '#d9dcde');
    p(0, 0.09, 6, 11.4, 0.13, '#d9dcde');
    p(0, L, 4.6, 6, 0.1, '#e4e3de');
    p(0, L, -5, 4.6, 0.04, '#4b4f52');
  });
  panele(f['lukN']!, 12.4, '#aab3ba', '#a9adb0');
  // kolorowe kostki na narożniku kina
  [
    ['#d9762b', 7.4],
    ['#3f86b5', 6.6],
    ['#7da447', 5.6],
    ['#e0b13a', 6.9],
  ].forEach(([k, y], i) => {
    const [a, b] = [57 + i * 2.4, 63.6 - i * 0.8];
    s.budynek(
      [
        [a, b],
        [a + 2, b - 0.7],
        [a + 2.6, b + 1.2],
        [a + 0.6, b + 1.9],
      ],
      [y as number, (y as number) + 2.6],
      k as string,
      k as string,
    );
  });
  // część środkowa w blasze koloru miedzi, z urządzeniami na dachu
  const MIEDZ = '#a98a6c';
  for (const [k, h, kolor] of [
    ['techW', 17.6, MIEDZ],
    ['techN', 17, '#c8c9c6'],
    ['techM', 20.2, MIEDZ],
    ['techS', 11, '#d6cfbf'],
    ['klima', 11.6, '#b9bdbf'],
    ['rampa', 4, '#a9a7a0'],
  ] as const) {
    s.budynek(f[k]!, [-5, h], kolor, '#a7a9a8', (p, L) => {
      p(0, L, h - 0.4, h + 0.6, 0.1, '#d9d9d5');
      if (kolor === MIEDZ) for (let u = 0; u < L; u += 1.4) p(u, u + 0.06, 0, h, 0.05, '#8a7058');
      else if (h > 9) okna(p, L, 7, 0.6, 5.4, 7.6);
    });
    const r = f[k]!;
    const [x, y] = [r.reduce((a, q) => a + q[0], 0) / r.length, r.reduce((a, q) => a + q[1], 0) / r.length];
    const R = los(k.length * 31 + h * 10);
    if (h > 9)
      for (let i = 0; i < 9; i++) {
        const [a, b, l] = [x + (R() - 0.5) * 18, y + (R() - 0.5) * 9, 1 + R() * 2.4];
        s.budynek(
          [
            [a - l, b - 1],
            [a + l, b - 1],
            [a + l, b + 1],
            [a - l, b + 1],
          ],
          [h, h + 1 + R() * 1.6],
          '#c2c6c8',
          '#d4d7d8',
        );
      }
  }
  // najniższa część z wejściem: zielony dach, szkło i dwie kamienne ściany
  s.budynek(f['wejscie']!, [-5, 10.8], '#c4b9a5', '#69704f', (p, L) => {
    if (L < 20) return;
    okna(p, L, 6, 0.8, 0.4, 4);
    p(0, L, 4.6, 9.9, 0.05, '#b9ab95');
    for (let u = 0; u < L; u += 1.7) p(u, u + 0.05, 0, 10.4, 0.07, '#978a76');
  });
  s.budynek(f['swietlik']!, [10.8, 13.2], '#80969f', '#93a7af', (p, L) => {
    for (let u = 0; u < L; u += 1.5) p(u, u + 0.09, 10.8, 13.2, 0.05, '#dfe6e9');
  });
  // wejście od Raciborskiej: szarozielona i brunatna ściana z kamienia, a między nimi bęben w miedzianej siatce
  const plyty = (p: Plat, L: number, h: number, fuga: string): void => {
    for (let y = 0.9; y < h; y += 0.95) p(0, L, y, y + 0.05, 0.02, fuga);
    for (let u = 0; u < L; u += 1.9) p(u, u + 0.05, 0, h, 0.02, fuga);
  };
  s.budynek(
    [
      [10.9, -65.5],
      [45.9, -44.1],
      [45.4, -43.3],
      [10.4, -64.7],
    ],
    [-5, 14],
    '#6f7a70',
    '#8c9690',
    (p, L) => {
      if (L < 5) return;
      plyty(p, L, 14, '#5d675e');
      p(0, L, 13.7, 14.1, 0.08, '#a3aca6');
      for (const y of [1.4, 5.4]) p(0, L, y, y + 0.35, 0.04, '#8a4a3a');
      // przeszklone gabloty, każda w jasnej ramie
      for (const u of [2.6, 6.6]) {
        p(u - 0.2, u + 2.2, 5.9, 10.9, 0.5, '#d7dadb');
        p(u, u + 2, 6.1, 10.7, 0.54, '#93aab3');
      }
    },
  );
  s.budynek(
    [
      [31.3, -56.9],
      [45, -58.9],
      [45.6, -44.2],
      [31, -53],
    ],
    [-5, 14.6],
    '#6e4038',
    '#7d8388',
    (p, L) => {
      plyty(p, L, 14.6, '#5a332d');
      p(0, L, 14.2, 14.8, 0.08, '#8d6257');
      if (L < 13 || L > 14.2) return;
      // wysoka tablica najemców: kolorowe pola bez nazw
      p(4.2, 11, 2.4, 14, 0.4, '#d9dcde');
      const POLA = [
        '#c8252c',
        '#1c2f5e',
        '#f0f0ee',
        '#d43f86',
        '#20242a',
        '#e9e5da',
        '#8a9aa6',
        '#b22026',
        '#131519',
        '#ece9e2',
        '#c4272d',
        '#1b1d21',
        '#f2f2f0',
        '#2a2d33',
      ];
      POLA.forEach((k, i) =>
        p(
          4.4 + (i % 2) * 3.3,
          7.5 + (i % 2) * 3.3,
          2.6 + Math.floor(i / 2) * 1.6,
          4 + Math.floor(i / 2) * 1.6,
          0.44,
          k,
        ),
      );
    },
  );
  const beben = luk(27.2, -54, 8.7, 234, 332, 18);
  s.budynek([...beben, [31, -52.8], [21.4, -58.6]], [4.6, 12.6], '#8a5a3f', '#6d6a64', (p, L, i) => {
    if (i >= 18) return;
    for (let y = 5; y < 12.4; y += 0.55) p(0, L, y, y + 0.16, 0.04, '#6f4631');
    for (let u = 0.1; u < L; u += 0.42) p(u, u + 0.07, 4.6, 12.6, 0.06, '#a8714f');
    p(0, L, 4.2, 4.75, 0.2, '#d9dcdd');
  });
  for (let i = 1; i < 18; i += 3) {
    const [x, y] = beben[i]!;
    const [dx, dy] = [(x - 27.2) / 8.7, (y + 54) / 8.7];
    s.budynek(
      [
        [x, y],
        [x + dx * 1.3, y + dy * 1.3],
        [x + dx * 1.3 - dy * 0.14, y + dy * 1.3 + dx * 0.14],
        [x - dy * 0.14, y + dx * 0.14],
      ],
      [13.2, 13.4],
      '#c9ccce',
      '#c9ccce',
    );
  }
  s.budynek(
    [...luk(27.2, -54, 7.2, 238, 326, 10), [31, -52.9], [21.6, -58.5]],
    [-5, 4.6],
    '#34454f',
    null,
    (p, L, i) => {
      if (i >= 10) return;
      p(0, 0.1, 0, 4.6, 0.05, '#c9ced1');
      p(0, L, 2.6, 2.72, 0.05, '#c9ced1');
    },
  );
  return s;
}

const cel = process.argv[2]!;
zapiszModel(cel, 'focus-park', 'Focus Park', focus(), 467340, 247560);
zapiszModel(cel, 'rybnik-plaza', 'Rybnik Plaza', plaza(), 466940, 247765);
