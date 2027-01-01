/**
 * Modele zabytków i znanych miejsc przy trasie w Rybniku. Obrysy pochodzą z OSM, wysokości i kształt dachów z modelu
 * powierzchni GUGiK, a układ okien, barwy i detale ustalono, oglądając zdjęcia w internecie i zdjęcia lotnicze. Same
 * zdjęcia nie trafiły ani do modeli, ani do repozytorium. Detale są uproszczone, a modele nie mają napisów ani znaków
 * firmowych.
 *
 *   node --experimental-strip-types generator/narzedzia/zabytki.ts tory-wlasne/rybnik/modele
 *
 * Układ: metry od punktu odniesienia, x na wschód i y na północ siatki PL-1992; wysokość 0 to teren w tym punkcie.
 */
import {
  czterospad,
  dwuspad,
  fronton,
  komin,
  kopula,
  krag,
  listwa,
  mansarda,
  okienkoZLukiem,
  okno,
  osie,
  schodkowy,
  SZYBA,
  walec,
  wzdluz,
  zapiszModel,
} from './bryly.ts';
import { type P2, type P3, type Plat, Siatka } from './glb.ts';

const DOL = -3;

/** Ratusz na Rynku: żółte skrzydło z wieżą od wschodu i trzy skrzydła wokół podwórza. */
function ratusz(): Siatka {
  const s = new Siatka();
  const w = wzdluz([24.1, -12.3], [25.6, 7.4]);
  const [TYNK, BIEL, DACH, MIEDZ] = ['#ecd28b', '#f3ecd9', '#a8432f', '#5f9a86'];
  const D = 19.76;
  s.budynek(w.prost(0, D, 0, 13.4), [DOL, 9.6], TYNK, null, (p, L, nr) => {
    listwa(p, L, 9.1, 0.5, 0.25, BIEL);
    if (nr !== 0) return;
    listwa(p, L, DOL, 3.6, 0.06, '#d9bd78');
    listwa(p, L, 4.5, 0.28, 0.12, BIEL);
    for (const u of [0.35, L - 0.35]) p(u - 0.35, u + 0.35, 0.6, 9.1, 0.1, BIEL);
    for (const u of [1.9, 4.9, 14.6, 17.7]) {
      okno(p, u, 1.25, 1.3, 3.3, BIEL);
      okno(p, u, 1.25, 5.7, 7.8, BIEL);
      p(u - 0.95, u + 0.95, 8, 8.2, 0.2, BIEL);
      // skrzynki z kwiatami pod oknami piętra
      p(u - 0.7, u + 0.7, 5.3, 5.6, 0.35, '#b8483f');
    }
  });
  dwuspad(s, w.prost(-0.3, D + 0.3, -0.5, 13.9), 9.5, 7.2, DACH, TYNK);
  for (const [u, v] of [
    [3, 2.6],
    [16, 2.6],
  ] as const)
    s.budynek(w.prost(u - 0.5, u + 0.5, v - 0.2, v + 1), [11.5, 12.7], '#6d2f26', SZYBA);
  // wieża wysunięta z fasady: okna jedno nad drugim, biała tablica z zegarem z każdej strony
  const wieza = w.prost(7.1, 12.7, -0.45, 5.15);
  s.budynek(wieza, [DOL, 20.6], TYNK, '#77797b', (p, L, nr) => {
    listwa(p, L, 20, 0.35, 0.25, BIEL);
    listwa(p, L, 20.35, 0.4, 0.55, '#8b8d8f');
    for (const u of [0.3, L - 0.3]) p(u - 0.3, u + 0.3, 0.6, 20, 0.05, '#f0dca0');
    p(L / 2 - 1.35, L / 2 + 1.35, 16.4, 19.2, 0.08, '#f4f2ec');
    krag(p, L / 2, 17.8, 1.05, 0.11, '#3c3f42');
    krag(p, L / 2, 17.8, 0.86, 0.13, '#e9e6da');
    p(L / 2 - 0.05, L / 2 + 0.05, 17.8, 18.5, 0.16, '#26282a');
    p(L / 2, L / 2 + 0.45, 17.75, 17.85, 0.16, '#26282a');
    if (nr !== 0) return;
    for (const y of [5.7, 9.6, 13.2]) okno(p, L / 2, 0.95, y, y + 1.5, BIEL);
    okno(p, L / 2, 1.7, 0.1, 2.7, BIEL, '#5b3a26', true, '#4a2d1e');
    // dwie flagi przy wejściu
    for (const [u, a, b] of [
      [0.7, '#f4f4f2', '#c8282e'],
      [L - 0.7, '#4f86c6', '#f4f4f2'],
    ] as const) {
      p(u - 0.45, u + 0.45, 5, 5.5, 0.5, a);
      p(u - 0.45, u + 0.45, 4.5, 5, 0.5, b);
    }
  });
  // daszek z dachówki nad wejściem
  s.bryla(
    w.prost(8.3, 11.5, -2, -0.45).map(([e, n]): P3 => [e, 3.4, -n]),
    w.prost(8.3, 11.5, -0.65, -0.45).map(([e, n]): P3 => [e, 4.3, -n]),
    DACH,
  );
  for (const u of [8.5, 11.3]) s.budynek(w.prost(u - 0.08, u + 0.08, -1.9, -1.74), [DOL, 3.4], '#4a3a30', null);
  // galeria z balustradą, latarnia na ośmiu słupach, hełm i iglica
  const c = w.p(9.9, 2.35);
  s.budynek(w.prost(6.9, 12.9, -0.65, 5.35), [20.75, 21.6], '#3a4440', null, (p, L) => {
    for (let u = 0.2; u < L; u += 0.42) p(u, u + 0.06, 20.75, 21.6, 0.02, '#9fb4ac');
  });
  walec(s, c, [2.1, 2], [20.6, 21.4], 8, MIEDZ, 22.5);
  for (let i = 0; i < 8; i++) {
    const a = ((i * 45 + 22.5) * Math.PI) / 180;
    walec(s, [c[0] + 1.6 * Math.cos(a), c[1] + 1.6 * Math.sin(a)], [0.17, 0.17], [21.4, 24.4], 6, '#3f6659');
  }
  walec(s, c, [2.15, 2.15], [24.3, 24.7], 8, '#4b7c6c', 22.5);
  kopula(s, c, 1.95, 24.7, 2, 8, MIEDZ, 22.5);
  walec(s, c, [0.32, 0.04], [26.6, 29.6], 6, '#3f6659');
  walec(s, c, [0.28, 0.28], [27.7, 28.1], 6, '#c9a548');
  // skrzydła od strony podwórza
  const skrzydlo = (r: readonly [number, number, number, number], y: number, h: number): void => {
    s.budynek(w.prost(...r), [DOL, y], '#dfc98f', null, (p, L) => {
      osie(0.6, L - 0.6, Math.max(1, Math.round(L / 3)), (u) => {
        if (L < 5) return;
        okno(p, u, 1.1, 1.2, 2.9, BIEL);
        okno(p, u, 1.1, 5.2, 7, BIEL);
      });
      listwa(p, L, y - 0.35, 0.35, 0.15, BIEL);
    });
    const [u0, u1, v0, v1] = r;
    const pola: P2[] =
      u1 - u0 > v1 - v0 ? w.prost(u0, u1, v0, v1) : [w.p(u1, v0), w.p(u1, v1), w.p(u0, v1), w.p(u0, v0)];
    dwuspad(s, pola, y, h, DACH, '#dfc98f');
  };
  skrzydlo([13.6, 20.6, 13.4, 33], 10.4, 3.2);
  skrzydlo([1.3, 9, 13.4, 33], 10.4, 3.2);
  s.budynek(w.prost(1.3, 20.6, 29.5, 36.6), [DOL, 10.4], '#dfc98f', null, (p, L) => {
    osie(0.6, L - 0.6, Math.round(L / 3), (u) => {
      okno(p, u, 1.1, 1.2, 2.9, BIEL);
      okno(p, u, 1.1, 5.2, 7, BIEL);
    });
    listwa(p, L, 10.05, 0.35, 0.15, BIEL);
  });
  czterospad(s, w.prost(0.9, 21, 29.1, 37), 10.4, 3.4, DACH);
  for (const [u, v] of [
    [17, 18],
    [17, 24],
    [5, 21],
    [5, 27],
    [12, 33],
  ] as const)
    komin(s, w, u, v, 12.5, 15.2, '#8c4a38');
  return s;
}

/** Stary kościół Matki Boskiej Bolesnej: barokowy front z wieżą, nawa z pilastrami i półkolista apsyda. */
function koscielMB(): Siatka {
  const s = new Siatka();
  // od lewego do prawego rogu frontu (patrząc z zewnątrz): u wzdłuż frontu, v w głąb kościoła
  const w = wzdluz([-21.4, -16.9], [-7, -26.2]);
  const F = 17.14;
  const [TYNK, BIEL, ROZ, DACH, MIEDZ] = ['#b9b0a0', '#f1eee6', '#b4665a', '#b5553a', '#6fa08f'];
  const gzyms = (p: Plat, L: number, y: number): void => {
    listwa(p, L, y, 0.35, 0.22, BIEL);
    listwa(p, L, y + 0.35, 0.2, 0.42, ROZ);
  };
  s.budynek(w.prost(0, F, 0, 26), [DOL, 12], TYNK, null, (p, L, nr) => {
    gzyms(p, L, 11.4);
    listwa(p, L, DOL, 3.9, 0.12, '#8d8577');
    if (nr === 0) {
      // front: pary białych pilastrów przy wejściu, pojedyncze na rogach, okna w czerwonych ramach
      for (const u of [0.55, 2.2, L - 2.2, L - 0.55]) p(u - 0.4, u + 0.4, 0.9, 11.4, 0.16, '#cfc8b8');
      for (const u of [5.2, 6.3, L - 6.3, L - 5.2]) {
        p(u - 0.42, u + 0.42, 0.9, 10.8, 0.22, BIEL);
        p(u - 0.55, u + 0.55, 10.5, 11.4, 0.28, BIEL);
      }
      for (const u of [3.6, L - 3.6]) okno(p, u, 1.3, 3.4, 6, ROZ, '#5b5f63', true);
      okno(p, L / 2, 1.5, 6.2, 8.3, ROZ, '#5b5f63', true);
      p(L / 2 - 1.5, L / 2 + 1.5, 0, 4.2, 0.2, ROZ);
      p(L / 2 - 1.05, L / 2 + 1.05, 0, 3.6, 0.24, '#3a2a20');
      p(L / 2 - 1.8, L / 2 + 1.8, 4.2, 4.6, 0.4, BIEL);
      return;
    }
    if (nr === 2) return;
    osie(0.4, L - 0.4, 5, (u) => {
      okno(p, u, 1.6, 4.2, 8, ROZ, '#5b5f63', true);
    });
    for (let i = 0; i <= 5; i++) p((i * L) / 5 - 0.45, (i * L) / 5 + 0.45, 0.9, 11.4, 0.16, '#cfc8b8');
  });
  // środek frontu: trójkątny naczółek, nad nim attyka ze spływami do wieży
  fronton(s, w, [4.4, F - 4.4], 0, [11.9, 2.3], 0.35, TYNK, ROZ);
  for (const [b, y0, y1] of [
    [7.2, 12, 12.9],
    [6.2, 12.9, 13.9],
    [5.3, 13.9, 15],
    [4.5, 15, 16.4],
  ] as const) {
    s.budynek(w.prost(F / 2 - b, F / 2 + b, 0.1, 1.2), [y0, y1], '#e3ddd0', ROZ);
  }
  const h = w.prost(-0.4, F + 0.4, 0.8, 26);
  dwuspad(s, [h[1]!, h[2]!, h[3]!, h[0]!], 11.9, 8.8, DACH, DACH);
  // poszerzenie przy prezbiterium i apsyda
  s.budynek(w.prost(-1.4, F + 1.5, 26, 32.5), [DOL, 12], TYNK, null, (p, L, nr) => {
    gzyms(p, L, 11.4);
    if (nr !== 0) osie(0, L, L > 10 ? 3 : 1, (u) => okno(p, u, 1.5, 4.4, 8, ROZ, '#5b5f63', true));
  });
  const tyl = w.prost(-1.8, F + 1.9, 25.6, 33);
  czterospad(s, [tyl[0]!, tyl[1]!, tyl[2]!, tyl[3]!], 11.9, 5.5, DACH);
  const srodek = wzdluz(w.p(F / 2, 20), w.p(F / 2, 40));
  dwuspad(s, srodek.prost(0, 12.5, -8.9, 8.9), 11.9, 8.8, DACH, DACH);
  const A = w.p(F / 2, 32.5);
  walec(s, A, [7.1, 7.1], [DOL, 12], 20, TYNK);
  walec(s, A, [7.5, 7.5], [11.4, 11.95], 20, ROZ);
  walec(s, A, [7.6, 0], [11.9, 20], 20, DACH);
  // wieża: kwadrat z pilastrami, hełm, latarnia, hełm, krzyż
  const t = w.prost(F / 2 - 3.3, F / 2 + 3.3, 0.35, 6.95);
  s.budynek(t, [11, 24.2], TYNK, ROZ, (p, L) => {
    listwa(p, L, 16.2, 0.45, 0.28, ROZ);
    for (const u of [0.5, 1.5, L - 1.5, L - 0.5]) p(u - 0.34, u + 0.34, 16.7, 23.2, 0.18, BIEL);
    okno(p, L / 2, 1.35, 18, 20.9, ROZ, '#4a4d50', true, '#2c2f31');
    okno(p, L / 2, 1.2, 13.4, 14.9, ROZ, '#4a4d50', true);
    gzyms(p, L, 23.3);
  });
  const o = w.p(F / 2, 3.65);
  const kat = (Math.atan2(-9.3, 14.4) * 180) / Math.PI + 22.5;
  walec(s, o, [4.45, 3.9], [24.2, 25.2], 8, MIEDZ, kat);
  kopula(s, o, 3.9, 25.2, 2.6, 8, MIEDZ, kat, 0.72);
  walec(s, o, [1.75, 1.75], [27.4, 28.1], 8, MIEDZ, kat);
  walec(s, o, [1.35, 1.35], [28.1, 31.2], 8, '#4d5a56', kat);
  for (let i = 0; i < 8; i++) {
    const a = ((kat + i * 45) * Math.PI) / 180;
    walec(s, [o[0] + 1.42 * Math.cos(a), o[1] + 1.42 * Math.sin(a)], [0.16, 0.16], [28.1, 31.2], 5, '#82a99b');
  }
  walec(s, o, [1.9, 1.7], [31.2, 31.6], 8, MIEDZ, kat);
  kopula(s, o, 1.6, 31.6, 1.7, 8, MIEDZ, kat);
  walec(s, o, [0.22, 0.05], [33.2, 35.4], 6, '#47584f');
  const krzyz = wzdluz(o, [o[0] + 0.84, o[1] - 0.54]);
  s.budynek(krzyz.prost(-0.07, 0.07, -0.07, 0.07), [35.2, 37.6], '#c9a548', '#c9a548');
  s.budynek(krzyz.prost(-0.6, 0.6, -0.07, 0.07), [36.5, 36.66], '#c9a548', '#c9a548');
  // krzyż misyjny przed frontem
  const m = w.p(13.4, -2);
  const k2 = wzdluz(m, [m[0] + 0.84, m[1] - 0.54]);
  s.budynek(k2.prost(-0.5, 0.5, -0.5, 0.5), [DOL, 1], '#c9c4b8', '#c9c4b8');
  s.budynek(k2.prost(-0.1, 0.1, -0.1, 0.1), [1, 4.2], '#eceae2', '#eceae2');
  s.budynek(k2.prost(-0.8, 0.8, -0.1, 0.1), [3, 3.22], '#eceae2', '#eceae2');
  return s;
}

const [CEGLA, CEGLA2, KAMIEN] = ['#9c5340', '#84463a', '#eee6d4'];

/** Starostwo, dawny urząd powiatowy: neorenesansowa cegła, schodkowy szczyt, wieża z ostrym hełmem. */
function starostwo(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-18.6, 14.9], [-20, -16.5]);
  const [LUPEK, PAPA] = ['#4d4f55', '#9b4f47'];
  const lico =
    (h: number, pole: number, wysokie = false) =>
    (p: Plat, L: number): void => {
      listwa(p, L, DOL, 3.9, 0.12, '#b9ad97');
      listwa(p, L, 0.9, 0.2, 0.18, KAMIEN);
      listwa(p, L, 5.3, 0.3, 0.14, KAMIEN);
      listwa(p, L, h - 1.6, 0.2, 0.12, KAMIEN);
      listwa(p, L, h - 0.45, 0.45, 0.35, KAMIEN);
      if (L < 2.4) return;
      osie(0.5, L - 0.5, Math.max(1, Math.round((L - 1) / pole)), (u, i) => {
        okno(p, u, 1.25, 2.1, 3.7, KAMIEN, '#f4f1e8', true);
        const szer = wysokie && i % 2 === 1 ? 2.3 : 1.35;
        okno(p, u, szer, 6.6, wysokie ? 9.6 : 8.9, KAMIEN);
        if (szer > 2) for (const k of [-0.4, 0.4]) p(u + k - 0.04, u + k + 0.04, 6.6, 9.6, 0.11, '#f4f1e8');
        p(u - szer / 2 - 0.3, u + szer / 2 + 0.3, wysokie ? 9.95 : 9.25, wysokie ? 10.2 : 9.5, 0.2, KAMIEN);
        // ceglane romby pod gzymsem
        krag(p, u, h - 0.95, 0.26, 0.04, CEGLA2);
      });
    };
  const pinakiel = (u: number, v: number, y: number): void => {
    s.budynek(w.prost(u - 0.4, u + 0.4, v - 0.4, v + 0.4), [y, y + 1.7], KAMIEN, KAMIEN);
    walec(s, w.p(u, v), [0.45, 0], [y + 1.7, y + 3.3], 4, KAMIEN, 45);
  };
  // blok północny ze szczytem od strony ulicy
  s.budynek(w.prost(0, 13, 0, 16.8), [DOL, 13.2], CEGLA, null, lico(13.2, 2.6, true));
  mansarda(s, w, [-0.1, 13.1, -0.1, 16.9], 13.2, 5.6, 2.9, LUPEK, PAPA);
  // tralki attyki
  s.budynek(w.prost(0, 13, 0, 0.35), [13.2, 14.3], CEGLA, KAMIEN, (p, L) => {
    for (let u = 0.3; u < L; u += 0.5) p(u, u + 0.22, 13.35, 14, 0.06, KAMIEN);
  });
  schodkowy(
    s,
    w,
    6.5,
    -0.25,
    [
      [4.2, 13, 15.3],
      [3.1, 15.3, 17.1],
      [2, 17.1, 18.8],
      [1, 18.8, 20.2],
    ],
    CEGLA,
    KAMIEN,
    (p, L) => {
      for (const u of [L / 2 - 1.7, L / 2, L / 2 + 1.7]) okno(p, u, 0.85, 13.8, 15, KAMIEN, '', true);
      okno(p, L / 2, 1.1, 16.2, 17.5, KAMIEN, '#f4f1e8', true);
      listwa(p, L, 15.4, 0.16, 0.12, KAMIEN);
    },
  );
  walec(s, w.p(6.5, 0), [0.5, 0], [20.4, 22.8], 4, KAMIEN, 45);
  for (const u of [0.4, 2.3, 10.7, 12.6]) pinakiel(u, 0.2, u > 1 && u < 12 ? 15.5 : 13.6);
  pinakiel(0.4, 16.4, 13.2);
  // ta sama ozdoba od północy
  const n = wzdluz(w.p(0, 16.8), w.p(0, 0));
  schodkowy(
    s,
    n,
    8.4,
    -0.2,
    [
      [3, 13, 15],
      [2, 15, 16.8],
      [1, 16.8, 18.4],
    ],
    CEGLA,
    KAMIEN,
  );
  // środkowa część, niższa o metr i z lukarnami
  s.budynek(w.prost(13, 31.4, 1.3, 9.8), [DOL, 11.9], CEGLA, null, lico(11.9, 2.9));
  mansarda(s, w, [13, 31.4, 1.2, 9.9], 11.9, 2.5, 1.8, LUPEK, PAPA);
  for (const u of [15, 18, 21, 23.6]) {
    s.budynek(w.prost(u - 0.7, u + 0.7, 1.7, 3.4), [12, 13.7], CEGLA, LUPEK, (p, L, nr) => {
      if (nr === 0) okno(p, L / 2, 0.8, 12.5, 13.3, KAMIEN);
    });
  }
  // portal wejściowy z białym łukiem przy wieży
  s.budynek(w.prost(21.2, 25, 0.3, 1.4), [DOL, 5.2], CEGLA, KAMIEN, (p, L, nr) => {
    if (nr !== 0) return;
    okienkoZLukiem(p, L / 2, 2.8, 0, 2.9, 0.06, KAMIEN);
    okienkoZLukiem(p, L / 2, 2.1, 0, 2.9, 0.1, '#3c2519');
    listwa(p, L, 4.9, 0.3, 0.15, KAMIEN);
  });
  // wieża: trzy kondygnacje, arkadowy gzyms, cztery iglice i stromy hełm
  s.budynek(w.prost(25.2, 31.8, 0.2, 6.8), [DOL, 16.6], CEGLA, LUPEK, (p, L, nr) => {
    lico(11.9, 3)(p, L);
    listwa(p, L, 13, 0.25, 0.14, KAMIEN);
    osie(0.6, L - 0.6, 4, (u) => okno(p, u, 0.75, 13.6, 14.9, KAMIEN, '', true));
    listwa(p, L, 15.8, 0.35, 0.2, KAMIEN);
    listwa(p, L, 16.2, 0.45, 0.42, '#6a675f');
    if (nr === 0) {
      // balkon na kamiennych wspornikach
      p(L / 2 - 1.6, L / 2 + 1.6, 5.9, 6.3, 0.9, KAMIEN);
      p(L / 2 - 1.6, L / 2 + 1.6, 6.3, 7.2, 0.9, '#57504a');
    }
  });
  const c = w.p(28.5, 3.5);
  const kat = (Math.atan2(-31.4, -1.4) * 180) / Math.PI + 45;
  walec(s, c, [5.1, 3.6], [16.6, 19], 4, LUPEK, kat);
  walec(s, c, [3.6, 0.15], [19, 27.4], 4, LUPEK, kat);
  for (const [u, v] of [
    [25.5, 0.5],
    [31.5, 0.5],
    [25.5, 6.5],
    [31.5, 6.5],
  ] as const) {
    s.budynek(w.prost(u - 0.5, u + 0.5, v - 0.5, v + 0.5), [15.8, 17.9], KAMIEN, LUPEK);
    walec(s, w.p(u, v), [0.75, 0], [17.9, 21], 4, LUPEK, kat);
  }
  walec(s, c, [0.07, 0.07], [27.3, 31.2], 5, '#2c2d2f');
  s.budynek(wzdluz(c, [c[0] + 1, c[1] + 0.4]).prost(0, 1, -0.03, 0.03), [30, 30.55], '#2c2d2f', null);
  // skrzydło południowe i wschodnie, płaskie dachy z papy ze stromym obrzeżem
  s.budynek(w.prost(20.4, 31.2, 9.8, 33.5), [DOL, 11.9], CEGLA, null, lico(11.9, 2.9));
  mansarda(s, w, [20.3, 31.3, 6.8, 36], 11.9, 2.6, 1.8, LUPEK, PAPA);
  s.budynek(w.prost(7.6, 33.1, 33.2, 44.2), [DOL, 11.4], CEGLA, null, lico(11.4, 2.9));
  mansarda(s, w, [7.5, 33.2, 33.1, 44.3], 11.4, 3, 1.6, LUPEK, PAPA);
  const pd = wzdluz(w.p(31.2, 0), w.p(31.2, 44));
  s.budynek(pd.prost(24.4, 29.4, -0.8, 0.4), [DOL, 13], CEGLA, null, lico(13, 2.4));
  schodkowy(
    s,
    pd,
    26.9,
    -0.8,
    [
      [2.5, 13, 14.6],
      [1.6, 14.6, 16],
      [0.8, 16, 17.2],
    ],
    CEGLA,
    KAMIEN,
  );
  for (const [u, v, y] of [
    [13.4, 5, 17],
    [18, 7.6, 16.4],
    [26, 14, 16.4],
    [24, 21, 16.4],
    [12, 39, 16.2],
    [20, 39, 16.2],
    [3, 8, 20.6],
  ] as const)
    komin(s, w, u, v, 11.9, y, CEGLA2);
  return s;
}

/** Dawny szpital Juliusz: długi gmach z wieżyczką, kaplica pod miedzianą kopułą i odnowione Edukatorium. */
function juliusz(): Siatka {
  const s = new Siatka();
  const SUROWA = '#77493d';
  const sciana =
    (h: number, pietra: readonly number[], pole: number, rama: string, cegla: string) =>
    (p: Plat, L: number): void => {
      listwa(p, L, DOL, 3.8, 0.1, '#8f8677');
      listwa(p, L, h - 0.9, 0.25, 0.14, cegla);
      listwa(p, L, h - 0.35, 0.4, 0.3, cegla);
      for (let u = 0.3; u < L - 0.3; u += 0.9) p(u, u + 0.4, h - 1.35, h - 0.9, 0.1, cegla);
      for (const y of pietra.slice(1)) listwa(p, L, y - 0.75, 0.22, 0.1, cegla);
      if (L < 3) return;
      osie(0.5, L - 0.5, Math.round((L - 1) / pole), (u) => {
        for (const y of pietra) okno(p, u, 1.25, y, y + 1.75, rama, '#f2f0ea', true);
      });
    };
  // główny gmach
  const w = wzdluz([-19.9, -2.4], [22.9, -14.9]);
  const [D, G] = [44.6, 18.6];
  s.budynek(w.prost(0, D, 0, G), [DOL, 12.4], SUROWA, null, sciana(12.4, [1.6, 5.3, 9], 3, '#b98d78', CEGLA2));
  dwuspad(s, w.prost(-0.2, D + 0.2, -0.4, G + 0.4), 12.3, 5.4, '#5d5b5c', SUROWA);
  for (const [v0, v1] of [
    [-1.2, 9],
    [9.6, G + 1.2],
  ] as const) {
    const r = w.prost(21, 29, v0, v1);
    s.budynek(r, [DOL, 13.2], SUROWA, null, sciana(13.2, [1.6, 5.3, 9], 2.3, '#b98d78', CEGLA2));
    dwuspad(s, [r[1]!, r[2]!, r[3]!, r[0]!], 13.1, 4.6, '#5d5b5c', SUROWA);
  }
  // wieżyczka na skrzyżowaniu dachów
  const o = w.p(25, 9.3);
  walec(s, o, [1.3, 1.3], [16.5, 20.4], 8, '#6d8f86', 22.5);
  walec(s, o, [1.7, 0], [20.4, 27.5], 8, '#7fb3a4', 22.5);
  for (const [u, v] of [
    [5, 4],
    [10, 4],
    [15, 5],
    [33, 4],
    [38, 4],
    [7, 14],
    [14, 14],
    [35, 14],
    [41, 14],
  ] as const)
    komin(s, w, u, v, 13, 18.6, SUROWA);
  // niższy łącznik od zachodu
  s.budynek(w.prost(-15.5, 0, 9.5, 20.5), [DOL, 9.4], SUROWA, '#5b5e62', sciana(9.4, [1.6, 5.3], 3, '#b98d78', CEGLA2));
  // kaplica: ramiona krzyża ze szczytami, ośmioboczny bęben i kopuła
  const k = wzdluz([35, -9.5], [44.6, -12.2]);
  const KAP = '#8d5043';
  const szczyt = (p: Plat, L: number): void => {
    listwa(p, L, DOL, 3.8, 0.12, '#c8bda6');
    if (L > 9) return;
    for (const u of [L / 2 - 1.05, L / 2 + 1.05]) okno(p, u, 1.3, 3, 6.3, '#d8c7a8', '#5d6063', true, '#3a4650');
    krag(p, L / 2, 8.9, 0.85, 0.06, '#d8c7a8');
    krag(p, L / 2, 8.9, 0.62, 0.09, '#3a4650');
  };
  for (const r of [k.prost(-8.6, 8.4, -4.1, 4.1), [k.p(4.1, -8), k.p(4.1, 8), k.p(-4.1, 8), k.p(-4.1, -8)]]) {
    s.budynek(r, [DOL, 9.4], KAP, null, szczyt);
    dwuspad(s, r, 9.4, 3.8, '#6b8e85', KAP);
  }
  s.budynek(k.prost(-6.8, 6.8, -6.8, 6.8), [DOL, 7.6], KAP, '#6b8e85', (p, L) => {
    osie(0, 2.6, 1, (u) => okno(p, u, 0.9, 2.6, 5, '#d8c7a8', '', true));
    osie(L - 2.6, L, 1, (u) => okno(p, u, 0.9, 2.6, 5, '#d8c7a8', '', true));
    listwa(p, L, 7.2, 0.4, 0.2, CEGLA2);
  });
  const d = k.p(0, 0);
  walec(s, d, [6, 6], [7.6, 15], 16, KAP, 11.25);
  for (let i = 0; i < 16; i++) {
    const a = ((i * 22.5 + 11.25 + 11.25) * Math.PI) / 180;
    const [x, y] = [Math.cos(a), Math.sin(a)];
    const f = wzdluz(
      [d[0] + x * 5.9 + y * -1.1, d[1] + y * 5.9 + x * 1.1],
      [d[0] + x * 5.9 - y * -1.1, d[1] + y * 5.9 - x * 1.1],
    );
    const g = f.prost(0, 2.2, -0.05, 0.05);
    s.budynek([g[3]!, g[2]!, g[1]!, g[0]!], [12, 12.01], KAP, null, (p, L) => {
      if (L > 2) okno(p, L / 2, 0.95, 12.2, 13.7, '#d8c7a8', '', true, '#3a4650');
    });
  }
  walec(s, d, [6.5, 6.5], [15, 15.5], 16, CEGLA2, 11.25);
  kopula(s, d, 6.1, 15.5, 5.8, 16, '#7fb09f', 11.25);
  walec(s, d, [0.9, 0.9], [20.9, 21.9], 8, '#7fb09f');
  walec(s, d, [1, 0], [21.9, 22.8], 8, '#7fb09f');
  s.budynek(k.prost(-0.06, 0.06, -0.06, 0.06), [22.6, 24.6], '#c9a548', '#c9a548');
  s.budynek(k.prost(-0.5, 0.5, -0.06, 0.06), [23.7, 23.85], '#c9a548', '#c9a548');
  // Edukatorium: czyszczona cegła, pomarańczowa dachówka, środkowy ryzalit ze szczytem i figurą w medalionie
  const e = wzdluz([-63.9, 11.5], [-35.1, 3.5]);
  const [CZYSTA, DACHOWKA] = ['#b45a3f', '#cf6a3b'];
  s.budynek(e.prost(0, 29.9, 0, 11.4), [DOL, 13.6], CZYSTA, null, sciana(13.6, [1.6, 5.6, 9.7], 2.9, '#c97f63', CEGLA));
  dwuspad(s, e.prost(-0.2, 30.1, -0.4, 11.8), 13.5, 5, DACHOWKA, CZYSTA);
  s.budynek(e.prost(11.6, 18.2, -0.9, 3), [DOL, 15.4], CZYSTA, '#8a4a38', (p, L, nr) => {
    if (nr !== 0) return;
    listwa(p, L, 14.6, 0.3, 0.15, CEGLA);
    p(L / 2 - 1.1, L / 2 + 1.1, 0, 3.1, 0.2, '#c97f63');
    okienkoZLukiem(p, L / 2, 1.5, 0, 2.3, 0.24, '#3c2519');
    for (const k of [-0.9, 0.9]) okno(p, L / 2 + k, 0.95, 5.6, 7.2, '#c97f63');
    krag(p, L / 2, 9.3, 1.15, 0.1, '#e6ddca');
    krag(p, L / 2, 9.3, 0.9, 0.13, '#b9ab93');
    for (const k of [-1.7, 0, 1.7]) okno(p, L / 2 + k, 1, 11.6, 13.3, '#c97f63');
  });
  schodkowy(
    s,
    e,
    14.9,
    -0.9,
    [
      [3.3, 15.4, 16.4],
      [2.4, 16.4, 17.6],
      [1.4, 17.6, 18.9],
      [0.7, 18.9, 19.8],
    ],
    CZYSTA,
    CEGLA,
    (p, L) => okno(p, L / 2, 0.95, 16, 17.2, '#c97f63', '#f2f0ea', true),
  );
  s.budynek(
    e.prost(10.5, 19.4, 11.4, 15),
    [DOL, 13.6],
    CZYSTA,
    DACHOWKA,
    sciana(13.6, [1.6, 5.6, 9.7], 2.9, '#c97f63', CEGLA),
  );
  for (const u of [3, 9, 21, 27]) s.budynek(e.prost(u - 0.6, u + 0.6, 1.2, 2.6), [14.6, 15.6], '#8a4a38', SZYBA);
  return s;
}

/** Okrąglak: cofnięty przeszklony parter, nad nim bęben z zielonkawym szkłem i gęstymi żebrami. */
function okraglak(): Siatka {
  const s = new Siatka();
  const o: P2 = [0.5, 0.1];
  const [SZKLO, ZEBRO] = ['#a9cdbd', '#e9ece6'];
  const n = 60;
  walec(s, o, [9.3, 9.3], [DOL, 3.3], n, '#4a4f50');
  for (let i = 0; i < n; i += 5) {
    const a = ((i / n) * 360 * Math.PI) / 180;
    walec(s, [o[0] + 10.3 * Math.cos(a), o[1] + 10.3 * Math.sin(a)], [0.22, 0.22], [DOL, 3.3], 8, '#d8d6cf');
  }
  const pas = (r: number, y0: number, y1: number, k: (i: number) => string): void => {
    for (let i = 0; i < n; i++) {
      const [a, b] = [i, i + 1].map((j) => (j / n) * 2 * Math.PI) as [number, number];
      const q = (t: number, y: number): P3 => [o[0] + r * Math.cos(t), y, -(o[1] + r * Math.sin(t))];
      s.sciana([q(a, y0), q(b, y0), q(b, y1), q(a, y1)], k(i));
    }
  };
  // spód nadwieszenia
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((j) => (j / n) * 2 * Math.PI) as [number, number];
    const q = (r: number, t: number): P3 => [o[0] + r * Math.cos(t), 3.3, -(o[1] + r * Math.sin(t))];
    s.sciana([q(9.2, b), q(11.05, b), q(11.05, a), q(9.2, a)], '#c9c7bf');
  }
  const ton = (i: number): string => (i % 7 === 3 ? '#9cc2b1' : i % 5 === 1 ? '#b6d6c8' : SZKLO);
  pas(11.05, 3.3, 4.7, ton);
  pas(11, 4.7, 7.5, (i) => (i % 4 === 2 ? '#c9c2a8' : '#3d4d52'));
  pas(11.05, 7.5, 9, (i) => ton(i + 2));
  for (const [y, h] of [
    [3.25, 0.14],
    [4.64, 0.12],
    [7.44, 0.12],
    [8.9, 0.22],
  ] as const)
    walec(s, o, [11.16, 11.16], [y, y + h], n, y > 8 ? '#7d7f7c' : ZEBRO);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0) / n) * 2 * Math.PI;
    const [c, d] = [Math.cos(a), Math.sin(a)];
    const r = wzdluz([o[0] + 11 * c, o[1] + 11 * d], [o[0] + 12 * c, o[1] + 12 * d]);
    s.budynek(r.prost(0, 0.16, -0.05, 0.05), [3.3, 8.95], ZEBRO, null);
  }
  walec(s, o, [10.9, 10.9], [9, 9.15], n, '#56595c');
  walec(s, o, [9.4, 9.2], [9.15, 9.32], n, '#8e8d80', 0, '#56595c');
  walec(s, o, [1.2, 1.2], [9.3, 10.3], 16, '#7a7d80');
  // niski łącznik z sąsiednim budynkiem
  s.budynek(
    [
      [-5, -15],
      [5, -16.5],
      [5.8, -9],
      [-3.6, -8.4],
    ],
    [DOL, 7.6],
    '#b9b6ad',
    '#56595c',
    (p, L) => {
      p(0.3, L - 0.3, 0.4, 2.8, 0.05, '#3d4d52');
      p(0.3, L - 0.3, 4.4, 6.4, 0.05, '#3d4d52');
    },
  );
  return s;
}

/** Parowozownia przy dworcu: wachlarz stanowisk z wrotami od strony torów, cegła, łukowe okna i niskie przybudówki. */
function parowozownia(): Siatka {
  const s = new Siatka();
  const [MUR, PAPA] = ['#8f4a38', '#4b4e53'];
  const wew: P2[] = [
    [-26.1, -6.9],
    [-19, -7.9],
    [-12.6, -9],
    [-5.2, -11.9],
    [1.9, -16],
    [8.4, -22.3],
  ];
  const zew: P2[] = [
    [-23.2, 10],
    [-14.6, 10.4],
    [-6.1, 10.5],
    [2.1, 7.8],
    [13.2, 3.9],
    [25.2, -7.5],
  ];
  const q = ([x, y]: P2, h: number): P3 => [x, h, -y];
  const m = (a: P2, b: P2): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const obrys = [...wew, ...[...zew].reverse()];
  s.budynek(obrys, [DOL, 7.2], MUR, null, (p, L, nr) => {
    listwa(p, L, DOL, 3.7, 0.1, '#7c7266');
    listwa(p, L, 6.7, 0.5, 0.25, '#a8644f');
    if (nr < 5) {
      // wrota stanowisk: dwa skrzydła i przeszklone nadświetle w łuku
      osie(0, L, 2, (u) => {
        okienkoZLukiem(p, u, 3, 0, 4.4, 0.05, '#c7b59a');
        okienkoZLukiem(p, u, 2.6, 0, 4.3, 0.09, '#3f5348');
        p(u - 1.3, u + 1.3, 4, 4.9, 0.11, SZYBA);
        for (const k of [-1.3, -0.45, 0, 0.45, 1.22]) p(u + k, u + k + 0.08, 0, 4.9, 0.13, '#2c3a33');
      });
      return;
    }
    osie(0.4, L - 0.4, Math.max(1, Math.round(L / 4)), (u) => okno(p, u, 2, 1.8, 4.1, '#c7b59a', '#d9d4c8', true));
  });
  for (let i = 0; i < 5; i++) {
    const [a, b, c, d] = [wew[i]!, wew[i + 1]!, zew[i + 1]!, zew[i]!];
    const [e, f] = [m(a, d), m(b, c)];
    s.sciana([q(a, 7.2), q(b, 7.2), q(f, 8.8), q(e, 8.8)], PAPA);
    s.sciana([q(c, 7.2), q(d, 7.2), q(e, 8.8), q(f, 8.8)], PAPA);
    const k = wzdluz(m(e, f), f);
    komin(s, k, 0, 0, 8, 10.6, MUR);
    // świetlik
    s.budynek(wzdluz(e, f).prost(1, 5.4, -3.6, -2.2), [8, 8.9], '#5b6064', '#8ea0a8');
  }
  s.sciana([q(zew[0]!, 7.2), q(wew[0]!, 7.2), q(m(wew[0]!, zew[0]!), 8.8)], MUR);
  s.sciana([q(wew[5]!, 7.2), q(zew[5]!, 7.2), q(m(wew[5]!, zew[5]!), 8.8)], MUR);
  s.budynek(
    [
      [-23.2, 10],
      [-6.1, 10.5],
      [-5.3, 17.6],
      [-21.1, 21.2],
    ],
    [DOL, 5.4],
    '#c6b79d',
    PAPA,
    (p, L) => osie(0.5, L - 0.5, Math.max(1, Math.round(L / 3.4)), (u) => okno(p, u, 1.2, 1.3, 3.2, '#8f4a38')),
  );
  return s;
}

/** Klasztor Franciszkanów: dwa skrzydła pod czerwoną dachówką, dobudowane do kościoła. */
function klasztor(): Siatka {
  const s = new Siatka();
  const [TYNK, RAMA, DACH] = ['#e3d5c8', '#f3ece2', '#a8432f'];
  const lico = (p: Plat, L: number): void => {
    listwa(p, L, DOL, 3.7, 0.08, '#b9a697');
    listwa(p, L, 11.6, 0.5, 0.35, RAMA);
    listwa(p, L, 4.3, 0.2, 0.1, RAMA);
    osie(0.6, L - 0.6, Math.max(1, Math.round((L - 1.2) / 2.9)), (u) => {
      for (const y of [1.3, 5, 8.6]) okno(p, u, 1.15, y, y + 1.75, RAMA);
    });
  };
  const e = wzdluz([16.7, -9.7], [12.4, 17.3]);
  s.budynek(e.prost(0, 27.3, 0, 12), [DOL, 12.1], TYNK, null, lico);
  const re = e.prost(-0.5, 27.8, -0.5, 12.5);
  czterospad(s, re, 12, 5.4, DACH);
  const p = wzdluz([-3.9, -13], [16.7, -9.7]);
  s.budynek(p.prost(0, 8.9, 0, 9.2), [DOL, 12.1], TYNK, null, lico);
  dwuspad(s, p.prost(-0.3, 15, -0.5, 9.7), 12, 4, DACH, TYNK);
  for (const u of [5, 13.5, 22])
    for (const v of [1.2, 9.4])
      s.budynek(e.prost(u - 0.8, u + 0.8, v, v + 1.4), [13, 14.5], TYNK, DACH, (q, L) =>
        okno(q, L / 2, 0.7, 13.3, 14.1, RAMA, ''),
      );
  for (const u of [7, 18]) komin(s, e, u, 5.2, 15, 18.6, '#9a5140');
  return s;
}

/** Klasztor Boromeuszek: willa pod namiotowym dachem z pomarańczowej dachówki. */
function boromeuszki(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-10.9, -2.6], [1.1, -5.5]);
  const [TYNK, RAMA] = ['#e6dcc4', '#f6f2e8'];
  s.budynek(w.prost(0, 12.35, 0, 10.2), [DOL, 7.9], TYNK, null, (p, L) => {
    listwa(p, L, DOL, 3.7, 0.08, '#9d8f7c');
    listwa(p, L, 7.5, 0.4, 0.3, RAMA);
    osie(0.5, L - 0.5, 4, (u) => {
      okno(p, u, 1.1, 1.5, 3.2, RAMA);
      okno(p, u, 1.1, 5, 6.6, RAMA);
    });
  });
  czterospad(s, w.prost(-0.6, 12.95, -0.6, 10.8), 7.8, 5, '#c4603a');
  s.budynek(w.prost(12.35, 15.6, 1.4, 8.4), [DOL, 4], TYNK, '#8e4a3a', (p, L) => okno(p, L / 2, 1.6, 1.2, 3, RAMA));
  // panele na południowej połaci
  s.bryla(
    w.prost(2.6, 9.4, 0.5, 0.6).map(([e, n]): P3 => [e, 8.95, -n]),
    w.prost(4, 8.2, 2.9, 3).map(([e, n]): P3 => [e, 11.3, -n]),
    '#1e2a3c',
  );
  komin(s, w, 6, 6.4, 10.5, 13.8, '#9a5140');
  return s;
}

/** Klasztor Urszulanek: wysoki dom pod dwuspadowym dachem, przyklejony do szkoły. */
function urszulanki(): Siatka {
  const s = new Siatka();
  const w = wzdluz([9, -10.4], [10.4, 9.1]);
  const [TYNK, RAMA, DACH] = ['#ddd3c0', '#f2ede2', '#6b5f5c'];
  s.budynek(w.prost(0, 19.55, 0, 12), [DOL, 14.2], TYNK, null, (p, L) => {
    listwa(p, L, DOL, 3.8, 0.08, '#8f877a');
    listwa(p, L, 13.7, 0.5, 0.3, RAMA);
    osie(0.5, L - 0.5, Math.round(L / 2.8), (u) => {
      for (const y of [1.5, 4.9, 8.2, 11.3]) okno(p, u, 1.15, y, y + 1.65, RAMA);
    });
  });
  dwuspad(s, w.prost(-0.3, 19.7, -0.5, 12.5), 14.1, 4, DACH, TYNK);
  for (const [v0, v1] of [
    [-0.3, 6],
    [6, 12.3],
  ] as const) {
    const r = w.prost(8, 12, v0, v1);
    s.budynek(r, [13.5, 15.6], TYNK, null, (p, L) => {
      if (L < 5) osie(0.3, L - 0.3, 2, (u) => okno(p, u, 0.9, 14.1, 15.3, RAMA));
    });
    dwuspad(s, [r[1]!, r[2]!, r[3]!, r[0]!], 15.5, 2.2, DACH, TYNK);
  }
  for (const u of [3, 16]) komin(s, w, u, 7.2, 16, 19.4, '#8c5a48');
  return s;
}

/** Biblioteka: szary tynk z kamykami, rdzawe blachy nad pasami okien i białe pionowe żebra. */
function biblioteka(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-19.2, -27.7], [5.8, -31.1]);
  const [SZARY, BLACHA, PAPA] = ['#92918c', '#74392f', '#4c4f54'];
  const pasy =
    (h: number, pietra: readonly number[], pelna = false) =>
    (p: Plat, L: number): void => {
      listwa(p, L, h - 0.35, 0.35, 0.08, '#77756e');
      listwa(p, L, DOL, 3.3, 0.06, '#7a3f33');
      if (L < 5 || pelna) return;
      for (const y of pietra) {
        p(1.2, L - 1.2, y, y + 1.7, 0.05, '#3b4a52');
        p(1.2, L - 1.2, y + 1.7, y + 3, 0.1, BLACHA);
        for (let u = 1.4; u < L - 1.2; u += 0.34) p(u, u + 0.1, y + 1.7, y + 3, 0.14, '#5f2c24');
        for (let u = 1.2; u < L - 1; u += 1.75) p(u - 0.07, u + 0.07, y - 0.5, y + 3.2, 0.32, '#f0efea');
      }
    };
  // układ wzdłuż południowej ściany: u na wschód, v na północ
  s.budynek(w.prost(0, 25.2, 0, 10.5), [DOL, 3.2], SZARY, PAPA, pasy(3.2, [0.6]));
  s.budynek(w.prost(0.2, 7.2, 10, 43.5), [DOL, 6.4], SZARY, PAPA, pasy(6.4, [1.2]));
  s.budynek(w.prost(7, 43.2, 10, 36), [DOL, 10.2], SZARY, PAPA, pasy(10.2, [1.2, 5.6]));
  s.budynek(w.prost(20, 32, 18, 27), [10, 13.2], SZARY, PAPA);
  s.budynek(w.prost(17.8, 43, 36, 54), [DOL, 6.2], SZARY, PAPA, pasy(6.2, [1.4]));
  for (const u of [24, 31]) s.budynek(w.prost(u, u + 3.4, 36.3, 53.6), [6, 8.2], SZARY, PAPA);
  // pochylnia z balustradą i wejście od zachodu
  s.budynek(w.prost(-1.8, 0.2, 26, 40), [DOL, 0.7], '#a9a69d', '#b9b6ad', (p, L) => {
    for (const y of [1, 1.35, 1.7]) p(0, L, y, y + 0.07, 0, '#e6e6e2');
    for (let u = 0.1; u < L; u += 1.4) p(u, u + 0.07, 0.7, 1.77, 0.01, '#e6e6e2');
  });
  return s;
}

/** Biurowiec K1: wieża z ciemnego szkła z jasnymi pionowymi żebrami i stalową ramą nad dachem. */
function k1(): Siatka {
  const s = new Siatka();
  const w = wzdluz([6.4, -10], [9.7, 20.6]);
  const [SZKLO, ZEBRO] = ['#33454f', '#c3cad0'];
  const fasada = (p: Plat, L: number): void => {
    p(0, L, DOL, 3.4, 0.03, '#25292c');
    if (L > 20) {
      for (let y = 3.4; y < 37.5; y += 3.45) {
        p(0, L, y, y + 0.55, 0.05, '#48606d');
        p(0, L, y + 1.6, y + 1.66, 0.06, '#5d7480');
      }
      for (let u = 0; u <= L + 0.01; u += L / 27) p(u - 0.07, u + 0.07, 3.4, 39.2, 0.28, ZEBRO);
      // kilka okien z zapalonym światłem i opuszczonymi roletami
      for (let i = 0; i < 46; i++) {
        const [a, b] = [(i * 11) % 27, (i * 7) % 10];
        p(
          ((a + 0.1) * L) / 27,
          ((a + 0.9) * L) / 27,
          4 + b * 3.45,
          6.6 + b * 3.45,
          0.07,
          i % 3 ? '#5b7482' : '#a8b7bd',
        );
      }
    } else {
      p(0, L, 3.4, 38.2, 0.04, '#8d979d');
      for (let u = 0.4; u < L; u += 0.8) p(u, u + 0.1, 3.4, 38.2, 0.09, '#aab3b8');
    }
  };
  s.budynek(w.prost(0, 30.8, 0, 15.9), [DOL, 37.6], SZKLO, '#6f7376', fasada);
  // szyb od południa, oddzielony ciemną szczeliną
  s.budynek(w.prost(-2.6, 0.2, 7, 15.6), [DOL, 38.6], '#98a1a6', '#6f7376', fasada);
  s.budynek(w.prost(-0.4, 0.1, 5.8, 7), [DOL, 37.6], '#1f2326', null);
  // rama nad dachem i urządzenia
  for (const [v0, v1] of [
    [-0.3, 0.1],
    [15.8, 16.2],
  ] as const) {
    s.budynek(w.prost(-0.3, 31.1, v0, v1), [39, 39.4], ZEBRO, ZEBRO);
    for (let u = 0; u < 31; u += 3.08) s.budynek(w.prost(u - 0.1, u + 0.1, v0, v1), [37.6, 39], ZEBRO, null);
  }
  for (const u of [-0.1, 30.9]) s.budynek(w.prost(u - 0.2, u + 0.2, 0, 16), [39, 39.4], ZEBRO, ZEBRO);
  s.budynek(w.prost(21.5, 30, 1.2, 10), [37.6, 41.6], '#c8cccd', '#9b9fa1');
  s.budynek(w.prost(3, 15, 2, 6.2), [37.6, 40.2], '#dfe2e2', '#eef0ef');
  for (let u = 4; u < 28; u += 1.9) s.budynek(w.prost(u, u + 1.1, 12, 13.1), [37.6, 38.8], '#e6e7e6', '#4a4d4f');
  // maszt z antenami
  const m = w.p(17, 7);
  walec(s, m, [0.16, 0.1], [37.6, 46.5], 6, '#8c9093');
  for (const y of [42, 44])
    for (let i = 0; i < 3; i++) {
      const a = (i * 120 * Math.PI) / 180;
      walec(s, [m[0] + 0.7 * Math.cos(a), m[1] + 0.7 * Math.sin(a)], [0.16, 0.16], [y, y + 1.6], 5, '#eceded');
    }
  return s;
}

/** Komenda policji: długi biały blok z pasami okien i parterowy pierścień od południa. */
function policja(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-37.1, 29.8], [28.4, 1.4]);
  const [BIEL, PAPA, PAS] = ['#dfe0dc', '#4f5256', '#3a4952'];
  const rzedy =
    (h: number) =>
    (p: Plat, L: number): void => {
      listwa(p, L, h - 0.4, 0.45, 0.12, '#f1f1ee');
      listwa(p, L, DOL, 3.5, 0.05, '#6d7276');
      const n = Math.max(1, Math.round(L / 3));
      for (let y = 0.9; y + 2 < h; y += 3.15)
        for (let i = 0; i < n; i++) {
          const [a, b] = [((i + 0.12) * L) / n, ((i + 0.88) * L) / n];
          p(a, b, y, y + 1.6, 0.05, PAS);
          p((a + b) / 2 - 0.05, (a + b) / 2 + 0.05, y, y + 1.6, 0.09, '#eef0ee');
        }
    };
  s.budynek(w.prost(0, 53, 0, 11.4), [DOL, 13.4], BIEL, PAPA, rzedy(13.4));
  s.budynek(w.prost(53, 71.4, -0.4, 11), [DOL, 13.2], '#d3d5d2', PAPA, rzedy(13.2));
  for (const [u, v] of [
    [6, 4],
    [18, 6],
    [30, 5],
    [43, 6],
    [60, 5],
  ] as const)
    s.budynek(w.prost(u, u + 1.4, v, v + 1), [13.3, 14.4], '#a7aaab', '#707376');
  // budynek z salą od zachodu
  s.budynek(
    [
      [-62, 21.5],
      [-51.3, 16.6],
      [-41.5, 39.7],
      [-52, 44.3],
    ],
    [DOL, 11],
    BIEL,
    PAPA,
    rzedy(11),
  );
  s.budynek(
    [
      [-51.3, 16.6],
      [-45.2, 14.2],
      [-37.1, 33.5],
      [-43.2, 36],
    ],
    [DOL, 6.6],
    BIEL,
    PAPA,
    rzedy(6.6),
  );
  // pierścień z dziedzińcem
  const o: P2 = [4.9, -8.2];
  const n = 48;
  const q = (r: number, i: number, y: number): P3 => {
    const a = (i / n) * 2 * Math.PI;
    return [o[0] + r * Math.cos(a), y, -(o[1] + r * Math.sin(a))];
  };
  const pierscien = (r: number, y0: number, y1: number, k: string, na: number): void => {
    for (let i = 0; i < n; i++) {
      const [a, b] = na > 0 ? [i, i + 1] : [i + 1, i];
      s.sciana([q(r, a!, y0), q(r, b!, y0), q(r, b!, y1), q(r, a!, y1)], k);
    }
  };
  for (const [r, na] of [
    [13.8, 1],
    [7.4, -1],
  ] as const) {
    pierscien(r, DOL, 6, BIEL, na);
    pierscien(r + na * 0.04, 1, 2.7, PAS, na);
    pierscien(r + na * 0.04, 3.9, 5.3, PAS, na);
  }
  for (let i = 0; i < n; i++) {
    s.sciana([q(7.4, i, 6), q(13.8, i, 6), q(13.8, i + 1, 6), q(7.4, i + 1, 6)], PAPA);
    const a = (i / n) * 2 * Math.PI;
    if (i % 2) continue;
    const r = wzdluz(
      [o[0] + 13.8 * Math.cos(a), o[1] + 13.8 * Math.sin(a)],
      [o[0] + 15 * Math.cos(a), o[1] + 15 * Math.sin(a)],
    );
    s.budynek(r.prost(-0.1, 0.14, -0.14, 0.14), [0.6, 5.6], '#f1f1ee', null);
  }
  return s;
}

/** Urząd Miasta: szary gmach z portykiem od zachodu, arkadami w parterze i mansardowym dachem. */
function urzadMiasta(): Siatka {
  const s = new Siatka();
  const w = wzdluz([-23.2, 24.5], [-19.1, -38.7]);
  const [TYNK, COKOL, JASNY, DACH] = ['#a5a4a3', '#77777c', '#ece9e1', '#43454a'];
  const D = 63.3;
  const lico = (p: Plat, L: number): void => {
    listwa(p, L, DOL, 7.1, 0.03, COKOL);
    for (let y = 0.9; y < 4; y += 0.62) listwa(p, L, y, 0.07, 0.04, '#68686d');
    listwa(p, L, 4.1, 0.35, 0.2, JASNY);
    listwa(p, L, 11.1, 0.55, 0.45, JASNY);
    if (L < 3) return;
    osie(0.5, L - 0.5, Math.round((L - 1) / 2.9), (u) => {
      okno(p, u, 1.15, 1.4, 3.3, JASNY, '#f4f3ef');
      for (const y of [5.2, 8.4]) {
        okno(p, u, 1.15, y, y + 1.9, JASNY, '#f4f3ef');
        p(u - 0.6, u + 0.6, y - 0.1, y + 0.25, 0.35, '#8a3f3a');
      }
    });
  };
  s.budynek(w.prost(0, D, 0, 13.6), [DOL, 11.5], TYNK, null, lico);
  const na = (r: P2[], y: number): P3[] => r.map(([e, n]) => [e, y, -n]);
  s.bryla(na(w.prost(-0.5, D + 0.5, -0.5, 14.1), 11.6), na(w.prost(5, D - 5, 6.3, 7.3), 16.8), DACH);
  // skrzydło północne i niższa część południowa
  const pn = wzdluz([18.3, 23.4], [-19, 27]);
  s.budynek(pn.prost(0, 26, 0, 11), [DOL, 11.5], TYNK, null, lico);
  dwuspad(s, pn.prost(-0.3, 30, -0.5, 11.5), 11.5, 5, DACH, TYNK);
  s.budynek(
    [
      [-6.5, -25.6],
      [14, -28],
      [16.4, -28.5],
      [13.9, -41],
      [-1.6, -37.8],
      [-6.8, -36.6],
    ],
    [DOL, 12.3],
    '#b4b2ae',
    '#55585c',
    (p, L) => {
      listwa(p, L, 11.9, 0.4, 0.15, JASNY);
      for (const y of [1.2, 4.9, 8.6]) if (L > 5) p(0.6, L - 0.6, y, y + 1.9, 0.05, '#3b4750');
    },
  );
  // portyk: pięć arkad, balustrada, sześć pilastrów z kapitelami, wysokie okna z witrażami, naczółek
  const [a, b] = [15.2, 27.6];
  s.budynek(w.prost(a, b, -2.2, 0.2), [DOL, 12.4], TYNK, null, (p, L, nr) => {
    listwa(p, L, DOL, 7, 0.06, COKOL);
    listwa(p, L, 4, 0.45, 0.25, JASNY);
    listwa(p, L, 11.7, 0.7, 0.35, JASNY);
    if (nr !== 0) return;
    osie(0.5, L - 0.5, 5, (u) => {
      okienkoZLukiem(p, u, 1.95, 0, 2.5, 0.08, '#8b8b90');
      okienkoZLukiem(p, u, 1.6, 0, 2.5, 0.11, '#26282c');
      p(u - 0.55, u + 0.55, 5.6, 10.6, 0.06, '#4d5560');
      for (let y = 5.6; y < 10.6; y += 0.62) p(u - 0.55, u + 0.55, y, y + 0.05, 0.08, '#8a8f95');
      p(u - 0.9, u + 0.9, 4.45, 5.3, 0.18, JASNY);
      for (let k = -0.8; k < 0.8; k += 0.3) p(u + k, u + k + 0.12, 4.6, 5.15, 0.2, '#b9b6ad');
    });
    for (let i = 0; i <= 5; i++) {
      const u = 0.5 + ((L - 1) * i) / 5;
      p(u - 0.36, u + 0.36, 4.45, 11.2, 0.28, JASNY);
      p(u - 0.5, u + 0.5, 10.8, 11.5, 0.36, '#faf8f2');
    }
    // flagi nad arkadami
    [
      ['#f4f4f2', '#c8282e'],
      ['#4f86c6', '#f4f4f2'],
      ['#22408f', '#22408f'],
      ['#f4f4f2', '#c8282e'],
    ].forEach(([g, d], i) => {
      const u = 0.5 + ((L - 1) * (i + 1)) / 5;
      p(u - 0.5, u + 0.5, 4.7, 5.15, 0.9, g!);
      p(u - 0.5, u + 0.5, 4.25, 4.7, 0.9, d!);
    });
  });
  fronton(s, w, [a - 0.3, b + 0.3], -2.2, [12.4, 2.7], 0.05, TYNK, JASNY);
  const r = w.prost(a - 0.3, b + 0.3, -2.3, 6.5);
  dwuspad(s, [r[1]!, r[2]!, r[3]!, r[0]!], 12.4, 2.7, DACH, TYNK);
  for (const u of [4, 11, 33, 40, 47, 54]) {
    for (const v of [1.4, 11])
      s.budynek(w.prost(u - 0.6, u + 0.6, v, v + 1.2), [12.6, 13.9], DACH, SZYBA, (p, L) => {
        okno(p, L / 2, 0.8, 12.9, 13.6, JASNY, '');
      });
  }
  for (const u of [8, 30, 44, 57]) komin(s, w, u, 7, 15.5, 18.2, '#8a5040');
  return s;
}

const cel = process.argv[2] ?? '.';
const tylko = process.argv[3];
for (const [plik, nazwa, model, e, n] of [
  ['ratusz', 'Ratusz na Rynku', ratusz, 467200.9, 247733.8],
  ['kosciol-mb-bolesnej', 'Kościół Matki Boskiej Bolesnej', koscielMB, 467263.1, 247916.2],
  ['starostwo', 'Starostwo Powiatowe', starostwo, 467454.7, 247060.3],
  ['juliusz', 'Juliusz: dawny szpital, kaplica i Edukatorium', juliusz, 467351.3, 247203.5],
  ['okraglak', 'Okrąglak', okraglak, 467591.3, 247814.2],
  ['parowozownia', 'Parowozownia', parowozownia, 467542.8, 246931.7],
  ['klasztor-franciszkanow', 'Klasztor Franciszkanów', klasztor, 466860.2, 247510.9],
  ['boromeuszki', 'Klasztor Boromeuszek', boromeuszki, 467698, 247179.3],
  ['urszulanki', 'Klasztor Urszulanek', urszulanki, 467374, 247106.9],
  ['biblioteka', 'Biblioteka', biblioteka, 467521.3, 247616],
  ['k1', 'Biurowiec K1', k1, 467344, 246839.6],
  ['policja', 'Komenda policji', policja, 467275, 246876.6],
  ['urzad-miasta', 'Urząd Miasta', urzadMiasta, 467274.8, 247473.4],
] as const)
  if (!tylko || tylko === plik) zapiszModel(cel, plik, nazwa, model(), e, n);
