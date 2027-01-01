/**
 * Druga partia znanych miejsc w Rybniku: Rynek z fontanną i północną pierzeją, dawna Komunalna Kasa Oszczędności,
 * szpital i jego wieża ciśnień. Zasady są te same co w `zabytki.ts`: obrysy z OSM, wysokości z modelu powierzchni
 * GUGiK, wygląd odtworzony własnymi bryłami po obejrzeniu zdjęć, bez napisów i znaków firmowych.
 *
 *   node --experimental-strip-types generator/narzedzia/srodmiescie.ts tory-wlasne/rybnik/modele
 */
import {
  czterospad,
  fronton,
  komin,
  krag,
  kopula,
  listwa,
  luk,
  mansarda,
  okienkoZLukiem,
  okno,
  osie,
  SZYBA,
  walec,
  wzdluz,
  zapiszModel,
} from './bryly.ts';
import { type P2, type P3, type Plat, Siatka } from './glb.ts';

const DOL = -3;
const na = (r: readonly P2[], y: number): P3[] => r.map(([e, n]) => [e, y, -n]);

/** Witryna sklepu: cokół, szyba z podziałem, szyld bez napisu i drzwi na końcu. */
function witryna(p: Plat, a: number, b: number, h: number, szyld: string, rama = '#4b4038'): void {
  p(a, b, 0, h, 0.04, rama);
  p(a + 0.15, b - 0.15, 0.45, h - 0.15, 0.07, '#2b3840');
  for (let u = a + 1.5; u < b - 0.6; u += 1.5) p(u - 0.04, u + 0.04, 0.45, h - 0.15, 0.09, rama);
  p(b - 1.25, b - 0.25, 0, h - 0.3, 0.1, '#3a4b55');
  p(a, b, h + 0.05, h + 0.6, 0.18, szyld);
}

/** Fontanna ze świętym Janem Nepomucenem: czterolistna misa, postument z czterema czaszami i kamienna figura. */
function fontanna(): Siatka {
  const s = new Siatka();
  const [PIASK, CIEMNY, WODA, FIGURA] = ['#cbbd9d', '#a59676', '#6f9a9c', '#8d8272'];
  const lisc = (r: number, d: number): P2[] =>
    [0, 90, 180, 270].flatMap((k) => {
      const a = (k * Math.PI) / 180;
      return luk(d * Math.cos(a), d * Math.sin(a), r, k - 62, k + 62, 8);
    });
  const zew = lisc(2.5, 1.9);
  const wew = lisc(2.15, 1.85);
  s.budynek(lisc(2.7, 1.95), [DOL, 0.14], CIEMNY, CIEMNY);
  s.budynek(zew, [0.1, 0.72], PIASK, null);
  // wierzch murka i jego wewnętrzna ściana
  zew.forEach((a, i) => {
    const j = (i + 1) % zew.length;
    const [b, c, d] = [zew[j]!, wew[j]!, wew[i]!];
    s.sciana(
      [a, b, c, d].map(([e, n]): P3 => [e, 0.74, -n]),
      '#ddd0b2',
    );
    s.sciana([...na([c, d], 0.3).reverse(), ...na([c, d], 0.74)].reverse(), PIASK);
  });
  s.taras(wew, 0.5, WODA);
  walec(s, [0, 0], [1.25, 1.05], [0.3, 1.25], 8, CIEMNY, 22.5);
  for (const k of [0, 90, 180, 270]) {
    const a = (k * Math.PI) / 180;
    const o: P2 = [1.35 * Math.cos(a), 1.35 * Math.sin(a)];
    walec(s, o, [0.3, 1], [1.05, 1.45], 12, PIASK, 0, null);
    walec(s, o, [1, 1], [1.45, 1.58], 12, PIASK, 0, '#86aaa8');
  }
  for (const k of [45, 135, 225, 315]) {
    const a = (k * Math.PI) / 180;
    for (const r of [2.2, 2.9]) walec(s, [r * Math.cos(a), r * Math.sin(a)], [0.1, 0.03], [0.5, 1.7], 5, '#dfeaec');
  }
  const kw = (r: number): P2[] => [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ];
  s.budynek(kw(0.95), [1.2, 1.75], CIEMNY, CIEMNY);
  s.bryla(na(kw(0.72), 1.75), na(kw(0.58), 3.9), PIASK);
  s.budynek(kw(0.62), [2.2, 3.5], PIASK, null, (p, L) => p(L / 2 - 0.3, L / 2 + 0.3, 2.35, 3.35, 0.06, '#dccfae'));
  s.bryla(na(kw(0.6), 3.9), na(kw(0.95), 4.15), CIEMNY);
  s.bryla(na(kw(0.95), 4.15), na(kw(0.5), 4.5), CIEMNY);
  // figura: suta, komża, głowa w birecie, krzyż w ramionach
  walec(s, [0, 0], [0.48, 0.3], [4.45, 5.5], 8, FIGURA);
  walec(s, [0, 0], [0.42, 0.34], [5.15, 5.9], 8, '#9c917f');
  walec(s, [0, 0], [0.34, 0.16], [5.9, 6.15], 8, FIGURA);
  walec(s, [0, 0], [0.15, 0.16], [6.12, 6.42], 8, '#a3988a');
  walec(s, [0, 0], [0.19, 0.14], [6.42, 6.56], 4, '#5f574b');
  s.budynek(
    [
      [-0.5, -0.38],
      [0.3, -0.5],
      [0.34, -0.36],
      [-0.46, -0.24],
    ],
    [5.35, 5.6],
    FIGURA,
    FIGURA,
  );
  s.bryla(
    [
      [-0.3, 5.3, 0.48],
      [-0.2, 5.3, 0.5],
      [-0.2, 5.3, 0.42],
      [-0.3, 5.3, 0.4],
    ],
    [
      [0.2, 6.1, 0.48],
      [0.3, 6.1, 0.5],
      [0.3, 6.1, 0.42],
      [0.2, 6.1, 0.4],
    ],
    '#5f574b',
  );
  return s;
}

/** Północna pierzeja Rynku: cztery kamienice od białej z naczółkiem po narożną z czerwoną dachówką. */
function pierzeja(): Siatka {
  const s = new Siatka();
  const [O, N] = [467258, 247746];
  const od = (e: number, n: number, x: number, y: number): P2 => [e + x - O, n + y - N];
  // biała kamienica z pilastrami i trójkątnym naczółkiem
  {
    const [e, n] = [467245.7, 247749.1];
    const w = wzdluz(od(e, n, -12.5, -10.7), od(e, n, 3.7, -12.8));
    const [TYNK, BIEL, TLO] = ['#e3e2da', '#f6f5f0', '#d4d6cf'];
    const obrys = (
      [
        [-10.4, 9.4],
        [6.5, 7.7],
        [5.8, 2.8],
        [3.7, -12.8],
        [-12.5, -10.7],
      ] as const
    ).map(([x, y]) => od(e, n, x, y));
    s.budynek(obrys, [DOL, 11.5], TYNK, '#4b4d50', (p, L) => {
      if (L < 7) return;
      const front = L < 16.6;
      listwa(p, L, 10.8, 0.7, 0.4, BIEL);
      listwa(p, L, 4.1, 0.35, 0.22, BIEL);
      const ile = front ? 7 : Math.round(L / 2.9);
      osie(0.5, L - 0.5, ile, (u, i) => {
        for (const [a, b] of [
          [5, 7.1],
          [8.2, 9.9],
        ] as const) {
          okno(p, u, 1.1, a, b, BIEL, '#efeee9');
          if (a < 6) p(u - 0.85, u + 0.85, b + 0.35, b + 0.55, 0.25, BIEL);
        }
        if (front && i % 2 === 0) witryna(p, u - 1, u + 1, 3.1, ['#5a6a61', '#7a3a33'][(i / 2) % 2]!);
        else if (front) okno(p, u, 1.1, 0, 2.9, BIEL, '#6a5646', true, '#4a3a2c');
        else okno(p, u, 1.1, 1.2, 3.1, BIEL);
      });
      if (front) for (let i = 0; i <= 7; i++) p(i * 2.18 + 0.32, i * 2.18 + 0.72, 4.45, 10.8, 0.16, TLO);
    });
    fronton(s, w, [3.4, 12.9], 0, [11.5, 2.2], 0.1, TYNK, BIEL);
    s.budynek(w.prost(3.4, 12.9, 0, 0.6), [11.4, 11.5], TYNK, '#4b4d50');
  }
  // żółta: parter handlowy, piętro, czerwona mansarda z podwójną lukarną
  {
    const [e, n] = [467256.3, 247756.1];
    const w = wzdluz(od(e, n, -6.9, -19.7), od(e, n, 0.6, -20.6));
    const [TYNK, BIEL] = ['#dfb765', '#f2e7cc'];
    s.budynek(w.prost(0, 7.5, 0, 15), [DOL, 7.9], TYNK, null, (p, L, nr) => {
      if (nr !== 0) return;
      listwa(p, L, 7.5, 0.4, 0.35, BIEL);
      listwa(p, L, 3.9, 0.25, 0.2, BIEL);
      witryna(p, 0.4, 3.6, 3, '#c0392f');
      witryna(p, 4, 7.1, 3, '#2e7d4a');
      osie(0.3, L - 0.3, 4, (u) => okno(p, u, 0.95, 4.9, 6.7, BIEL));
    });
    const r = w.prost(-0.05, 7.55, -0.3, 15);
    s.bryla(na(r, 7.9), na(w.prost(0.2, 7.3, 2.2, 13), 12), '#8b3a31', '#7c3830');
    s.budynek(w.prost(2, 5.5, 0.5, 4), [8.6, 11.1], TYNK, '#7c3830', (p, L, nr) => {
      if (nr !== 0) return;
      okno(p, 0.95, 0.95, 9, 10.5, BIEL);
      okno(p, 2.55, 0.95, 9, 10.5, BIEL);
      listwa(p, L, 10.85, 0.3, 0.2, BIEL);
    });
    komin(s, w, 0.6, 7, 11, 14, '#8c4a38');
    s.budynek(w.prost(0.4, 7, 15, 37), [DOL, 10.6], '#cdb78c', '#5b5d60');
  }
  // biała z wielkim półokrągłym oknem w ciemnej mansardzie
  {
    const [e, n] = [467261.7, 247742.7];
    const w = wzdluz(od(e, n, -4.8, -7.2), od(e, n, 2.9, -8.1));
    const [TYNK, BIEL, LUP] = ['#eceae3', '#faf9f5', '#45484e'];
    s.budynek(w.prost(0, 7.75, 0, 15.4), [DOL, 7.9], TYNK, null, (p, L, nr) => {
      if (nr !== 0) return;
      listwa(p, L, 7.45, 0.45, 0.35, BIEL);
      witryna(p, 0.4, 7.35, 3.1, '#26282b', '#26282b');
      osie(0.4, L - 0.4, 4, (u) => okno(p, u, 1, 4.7, 6.7, BIEL));
    });
    mansarda(s, w, [0, 7.75, -0.1, 15.4], 7.9, 5, 1.6, LUP, '#3b3d42');
    // szczyt z oknem: łuk nad całą szerokością fasady
    const szczyt = luk(3.87, 9.2, 3.1, 0, 180, 14).map(([u, y]): readonly [number, number] => [u, y]);
    const q = (u: number, y: number, v: number): P3 => {
      const [x, z] = w.p(u, v);
      return [x, y, -z];
    };
    s.sciana([q(0.77, 7.9, -0.12), q(6.97, 7.9, -0.12), ...szczyt.map(([u, y]) => q(u, y, -0.12))], TYNK);
    for (let i = 0; i + 1 < szczyt.length; i++) {
      const [a, b] = [szczyt[i]!, szczyt[i + 1]!];
      s.sciana([q(a[0], a[1], -0.3), q(a[0], a[1], 2.4), q(b[0], b[1], 2.4), q(b[0], b[1], -0.3)].reverse(), BIEL);
    }
    s.budynek(w.prost(0.77, 6.97, -0.14, -0.13), [8, 8.01], TYNK, null, (p, L, nr) => {
      if (nr !== 0) return;
      okienkoZLukiem(p, L / 2, 4.9, 8.6, 9.2, 0.05, BIEL);
      okienkoZLukiem(p, L / 2, 4.5, 8.6, 9.2, 0.08, SZYBA);
      for (const u of [-1.2, 0, 1.2]) p(L / 2 + u - 0.07, L / 2 + u + 0.07, 8.6, u ? 10.9 : 11.4, 0.11, BIEL);
      p(L / 2 - 2.2, L / 2 + 2.2, 9.6, 9.72, 0.11, BIEL);
    });
  }
  // narożna: beżowa, pod czerwoną dachówką z trójkątnymi lukarnami
  {
    const [e, n] = [467275.4, 247744.6];
    const w = wzdluz(od(e, n, -10.8, -10), od(e, n, 1.5, -11.9));
    const [TYNK, BIEL, DACHOWKA] = ['#dcc6a4', '#f1e8d6', '#a4553c'];
    const r = [w.p(0, 0), w.p(12.3, 0), od(e, n, 6.8, 5.8), od(e, n, -8.5, 5.5)];
    s.budynek(r, [DOL, 8], TYNK, null, (p, L, nr) => {
      if (nr > 1) return;
      listwa(p, L, 7.5, 0.5, 0.35, BIEL);
      listwa(p, L, 3.9, 0.25, 0.2, BIEL);
      const ile = nr ? 6 : 5;
      osie(0.5, L - 0.5, ile, (u) => okno(p, u, 1.05, 4.9, 6.8, BIEL));
      for (let i = 0; i < 3; i++)
        witryna(p, 0.5 + ((L - 1) * i) / 3, 0.1 + ((L - 1) * (i + 1)) / 3, 3, ['#b5402f', '#dfa53a', '#3f5d86'][i]!);
    });
    czterospad(s, [w.p(-0.3, -0.5), w.p(12.9, -0.5), od(e, n, 7.3, 6), od(e, n, -8.8, 5.8)], 8, 4.9, DACHOWKA);
    const lukarna = (a: P2, b: P2): void => {
      const k = wzdluz(a, b);
      const q = (u: number, v: number, y: number): P3 => {
        const [x, z] = k.p(u, v);
        return [x, y, -z];
      };
      s.trojkat(q(0, 1, 8.9), q(2.6, 1, 8.9), q(1.3, 1, 10.4), '#4a3a30');
      s.trojkat(q(0, 1, 8.9), q(1.3, 1, 10.45), q(1.3, 4, 10.45), DACHOWKA);
      s.trojkat(q(1.3, 1, 10.45), q(2.6, 1, 8.9), q(1.3, 4, 10.45), DACHOWKA);
    };
    lukarna(w.p(2, 0), w.p(4.6, 0));
    lukarna(w.p(7.4, 0), w.p(10, 0));
    const wsch = wzdluz(r[1]!, r[2]!);
    lukarna(wsch.p(3.5, 0), wsch.p(6.1, 0));
    lukarna(wsch.p(9.5, 0), wsch.p(12.1, 0));
    s.budynek(
      [od(e, n, -8.5, 5.5), od(e, n, 1.5, 6.4), od(e, n, 3.1, 14), od(e, n, -6.9, 16.5)],
      [DOL, 8.5],
      TYNK,
      '#55585b',
    );
    komin(s, w, 4, 7, 11, 14, '#8c4a38');
  }
  return s;
}

/** Dawna Komunalna Kasa Oszczędności: modernistyczny gmach z zaokrąglonym, wyższym narożnikiem. */
function bank(): Siatka {
  const s = new Siatka();
  const [TYNK, KAMIEN, JASNY, DACH] = ['#b3aea3', '#97938a', '#c8c3b7', '#55585b'];
  const obrys: P2[] = [
    [-28.1, 4.6],
    [-25.1, 16.8],
    [0.1, 10.6],
    ...luk(2.6, 4.6, 6.2, 80, 5, 9),
    [9.3, 0],
    [10.6, -17.8],
    [-4.7, -18],
    [-5.6, -4.8],
    [-8, -1.2],
  ];
  const pietra = (p: Plat, L: number, rzedy: readonly number[], drobno: boolean): void => {
    if (L < 0.6) return;
    listwa(p, L, DOL, 7.2, 0.05, KAMIEN);
    listwa(p, L, 4.15, 0.22, 0.16, JASNY);
    for (const y of [1, 2, 3]) listwa(p, L, y, 0.05, 0.065, '#85817a');
    const ile = drobno ? 1 : Math.max(1, Math.round(L / 2.75));
    osie(drobno ? 0 : 0.3, drobno ? L : L - 0.3, ile, (u) => {
      const sz = drobno ? L * 0.74 : 1.55;
      p(u - sz / 2, u + sz / 2, 1.1, 3.1, 0.08, SZYBA);
      p(u - 0.04, u + 0.04, 1.1, 3.1, 0.1, '#dcdad2');
      for (const y of rzedy) {
        p(u - sz / 2 - 0.12, u + sz / 2 + 0.12, y - 0.12, y + 1.95, 0.04, JASNY);
        p(u - sz / 2, u + sz / 2, y, y + 1.85, 0.08, SZYBA);
        for (const k of drobno ? [0] : [-0.26, 0.26]) p(u + k - 0.04, u + k + 0.04, y, y + 1.85, 0.1, '#e6e4dc');
        p(u - sz / 2, u + sz / 2, y + 1.25, y + 1.31, 0.1, '#e6e4dc');
      }
    });
  };
  s.budynek(obrys, [DOL, 16.4], TYNK, DACH, (p, L) => {
    pietra(p, L, [5.1, 8.3, 11.5], L < 1.2 && L > 0.7);
    listwa(p, L, 15.6, 0.85, 0.3, JASNY);
  });
  // narożnik wyższy o piętro, cofnięty tylko od podwórza
  const naroznik: P2[] = [
    [-5.5, 11.9],
    [0.1, 10.6],
    ...luk(2.6, 4.6, 6.24, 80, 5, 9),
    [9.35, -0.2],
    [9.75, -5.5],
    [0.5, -2],
    [-7.8, 2.4],
  ];
  s.budynek(naroznik, [16.2, 20], TYNK, DACH, (p, L) => {
    if (L < 1) {
      p(L * 0.13, L * 0.87, 16.9, 18.5, 0.08, SZYBA);
      p(L / 2 - 0.03, L / 2 + 0.03, 16.9, 18.5, 0.1, '#e6e4dc');
    } else osie(0.3, L - 0.3, Math.max(1, Math.round(L / 2.75)), (u) => okno(p, u, 1.4, 16.9, 18.5, JASNY));
    listwa(p, L, 19.3, 0.75, 0.25, JASNY);
  });
  // gzyms, balkony i słupy przy wejściu na łuku
  const r = luk(2.6, 4.6, 6.95, 80, 5, 9);
  s.budynek([...r, [5, 4.6]], [4, 4.3], JASNY, JASNY);
  for (let i = 1; i < r.length - 1; i += 2) walec(s, r[i]!, [0.22, 0.22], [DOL, 4.1], 8, JASNY);
  s.budynek([...luk(2.6, 4.6, 6.5, 62, 24, 5), [5, 5.6]], [20, 20.9], TYNK, DACH);
  walec(s, [6, 8], [0.12, 0.05], [20.5, 26], 6, '#77797b');
  for (const [x, y] of [
    [-18, 11],
    [-10, 9],
    [2, -12],
  ] as const)
    s.budynek(wzdluz([x, y], [x + 1, y - 0.25]).prost(0, 1.4, 0, 0.8), [16.3, 17.6], '#8b8a86', '#4a4c4e');
  return s;
}

/** Wieża ciśnień szpitala: kamienny cokół, ceglany trzon z lizenami, szerszy zbiornik i miedziany stożek. */
function wiezaCisnien(): Siatka {
  const s = new Siatka();
  const o: P2 = [0, 0];
  const [CEGLA, CIEMNA, KAMIEN, MIEDZ] = ['#93503d', '#7b4233', '#b5aa94', '#7fb3a6'];
  const n = 24;
  walec(s, o, [5.1, 4.9], [DOL, 1], n, '#8f8674');
  walec(s, o, [4.5, 4.1], [1, 6], n, KAMIEN);
  walec(s, o, [4.35, 4.35], [6, 6.5], n, '#cabfa8');
  walec(s, o, [3.6, 3.35], [6.5, 19], n, CEGLA);
  const obwod = (r: number, ile: number, f: (p: Plat, i: number) => void, poczatek = 0): void => {
    for (let i = 0; i < ile; i++) {
      const a = poczatek + (i / ile) * 2 * Math.PI;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const k = wzdluz([r * c + d, r * d - c], [r * c - d, r * d + c]);
      // pole o szerokości 2 m styczne do walca, środek w u = 1
      const plat: Plat = (u0, u1, y0, y1, przed, kolor) => {
        const q = (u: number, y: number): P3 => {
          const [x, z] = k.p(u, -przed);
          return [x, y, -z];
        };
        s.sciana([q(u0, y0), q(u1, y0), q(u1, y1), q(u0, y1)], kolor);
      };
      f(plat, i);
    }
  };
  // pionowe lizeny trzonu i wąskie okna między nimi
  obwod(3.5, 8, (p) => p(0.7, 1.3, 6.5, 18.6, 0.16, CIEMNA));
  obwod(
    3.5,
    8,
    (p, i) => {
      for (const y of i % 2 ? [9, 14.4] : [11.6, 16.6]) {
        okienkoZLukiem(p, 1, 0.9, y - 0.1, y + 1.2, 0.1, KAMIEN);
        okienkoZLukiem(p, 1, 0.62, y, y + 1.2, 0.14, '#2c3338');
      }
    },
    Math.PI / 8,
  );
  // zbiornik na wspornikach
  walec(s, o, [3.4, 4.25], [18.6, 20.2], n, CIEMNA);
  walec(s, o, [4.35, 4.35], [20.2, 20.7], n, KAMIEN);
  walec(s, o, [4.1, 4.1], [20.7, 24.9], n, CEGLA);
  walec(s, o, [4.15, 4.45], [24.9, 25.7], n, CIEMNA);
  obwod(4.1, 16, (p) => {
    okienkoZLukiem(p, 1, 0.85, 21.5, 23.2, 0.06, CIEMNA);
    okienkoZLukiem(p, 1, 0.5, 21.7, 23.1, 0.1, '#2c3338');
  });
  walec(s, o, [4.75, 4.75], [25.7, 25.95], n, '#cabfa8');
  kopula(s, o, 4.6, 25.95, 1.9, n, MIEDZ);
  walec(s, o, [0.35, 0.3], [27.7, 28.6], 8, '#5c8c80');
  walec(s, o, [0.5, 0.02], [28.6, 29.3], 8, MIEDZ);
  return s;
}

/** Ceglany pawilon szpitala przy Gliwickiej: trzy kondygnacje, łukowe okna na piętrze, ceglane gzymsy. */
function szpital(): Siatka {
  const s = new Siatka();
  const [CEGLA, CIEMNA, JASNA] = ['#8a4c3c', '#6f3b30', '#a2604b'];
  const obrys: P2[] = [
    [-10.4, -18.6],
    [-8.4, -6.6],
    [-0.6, -7.9],
    [2, 7.6],
    [-5.5, 8.8],
    [-3.5, 21],
    [16.5, 17.7],
    [9.9, -22],
  ];
  s.budynek(obrys, [DOL, 15.2], CEGLA, '#5b5f64', (p, L) => {
    listwa(p, L, DOL, 3.7, 0.08, '#7d6f62');
    for (const y of [5, 9.4]) listwa(p, L, y, 0.3, 0.1, CIEMNA);
    listwa(p, L, 14, 0.25, 0.12, JASNA);
    // ząbkowany gzyms pod dachem
    for (let u = 0.1; u < L - 0.3; u += 0.7) p(u, u + 0.35, 14.25, 14.7, 0.2, CIEMNA);
    listwa(p, L, 14.7, 0.55, 0.4, CIEMNA);
    const ile = Math.max(1, Math.round(L / 2.85));
    osie(0.7, L - 0.7, ile, (u) => {
      okno(p, u, 1.15, 1.9, 4, JASNA, '#f0eee8');
      okno(p, u, 1.15, 6.1, 8.4, JASNA, '#f0eee8');
      okno(p, u, 1.15, 10.5, 12.4, JASNA, '#f0eee8', true);
    });
    for (const u of [0.35, L - 0.35]) p(u - 0.35, u + 0.35, 0.7, 14, 0.14, CIEMNA);
  });
  // ryzalit z wejściem od strony ulicy
  const w = wzdluz([9.9, -22], [16.5, 17.7]);
  s.budynek(w.prost(15.6, 24.6, -0.9, 0.2), [DOL, 16.4], CEGLA, '#5b5f64', (p, L, nr) => {
    listwa(p, L, 15.7, 0.7, 0.4, CIEMNA);
    for (const y of [5, 9.4]) listwa(p, L, y, 0.3, 0.1, CIEMNA);
    if (nr !== 0) return;
    osie(0.5, L - 0.5, 3, (u, i) => {
      if (i === 1) {
        okienkoZLukiem(p, u, 2, 0, 2.8, 0.06, JASNA);
        okienkoZLukiem(p, u, 1.5, 0, 2.8, 0.1, '#3a2b22');
      } else okno(p, u, 1.15, 1.9, 4, JASNA, '#f0eee8');
      okno(p, u, 1.15, 6.1, 8.4, JASNA, '#f0eee8');
      okno(p, u, 1.15, 10.5, 12.4, JASNA, '#f0eee8', true);
    });
    krag(p, L / 2, 14.7, 0.45, 0.1, JASNA);
  });
  for (const [u, v] of [
    [6, 6],
    [14, 5],
    [26, 6],
    [34, 5],
  ] as const)
    komin(s, w, u, v, 15, 17.6, CIEMNA);
  return s;
}

const cel = process.argv[2] ?? '.';
const tylko = process.argv[3];
for (const [plik, nazwa, model, e, n] of [
  ['fontanna-rynek', 'Fontanna ze świętym Janem Nepomucenem', fontanna, 467257.7, 247718],
  ['rynek-pierzeja', 'Północna pierzeja Rynku', pierzeja, 467258, 247746],
  ['dawna-kasa', 'Dawna Komunalna Kasa Oszczędności', bank, 467396.7, 247460.6],
  ['wieza-cisnien', 'Wieża ciśnień szpitala', wiezaCisnien, 467459, 248489],
  ['szpital', 'Szpital psychiatryczny, gmach administracji', szpital, 467580, 248670.5],
] as const)
  if (!tylko || tylko === plik) zapiszModel(cel, plik, nazwa, model(), e, n);
