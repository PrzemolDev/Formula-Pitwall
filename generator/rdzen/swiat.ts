/**
 * Otoczenie toru w zapisie sceny 3D: teren, domy w pasie przy torze, drzewa, podłoże i obiekty. Sama geometria, bez
 * zdjęć lotniczych: podłoże rysuje się w przeglądarce z tych samych linii mapy, z których powstał tor.
 */
import { clamp, mod, naOdcinek, odleglosc, pole, wWielokacie, Kratki, type Pkt } from './pomoc.ts';
import type { ObiektBoksow, StylDomu, SygnalModelu, Wariant } from './format.ts';
import { domyslnaWysokosc, type Trawniki } from './mapa.ts';
import { mosty, naZiemi, rozpiete, type Most } from './mosty.ts';
import { naTekst, odczyt } from './teren.ts';
import type { GotowyTor, Podklad } from './tor.ts';
import { ulice, type Ulice } from './ulice.ts';
import { doPL1992, zPL1992, type LonLat } from './uklad.ts';
import { naTorze } from './weekend.ts';

/** Decymetry: pierwszy punkt, potem przyrosty. Tak samo zapisane są tory gry. */
export type Obrys = readonly number[];
export interface PodlozeSwiata {
  readonly obszary: ReadonlyArray<readonly [klasa: string, Obrys]>;
  readonly drogi: ReadonlyArray<readonly [klasa: string, szerokosc: number, Obrys]>;
  readonly plac: Obrys | null;
  /** Posadzki: barwa, obrys i wzór [rodzaj, x, z, kierunek (rad), odstęp, szerokość linii, rozmiar, barwa]. */
  readonly posadzki?: ReadonlyArray<
    readonly [
      string,
      Obrys,
      (readonly ['kregi' | 'kratka' | 'promienie', number, number, number, number, number, number, string])?,
    ]
  >;
  /** Zmierzone trawniki: siatka PL-1992 i jej położenie na torze (róg oraz krok w obu kierunkach, m). */
  readonly nawierzchnia?: PodlozeSwiata['trawa'];
  readonly trawa?: {
    readonly w: number;
    readonly h: number;
    readonly dane: string;
    readonly rog: Pkt;
    readonly wschod: Pkt;
    readonly poludnie: Pkt;
  };
}
export interface ObiektSwiata extends Pick<ObiektBoksow, 'rodzaj' | 'nazwa' | 'dlugosc' | 'szerokosc' | 'wysokosc'> {
  readonly x: number;
  readonly z: number;
  /** Kierunek dłuższego boku (rad), liczony od osi x w stronę osi z. */
  readonly kat: number;
}
export interface ModelSwiata {
  readonly plik: string;
  readonly nazwa: string;
  readonly x: number;
  readonly z: number;
  readonly obrot: number;
  readonly skala: number;
  readonly uniesienie: number;
  readonly sygnaly?: readonly SygnalModelu[];
  readonly tlo?: true;
}
/** Dom z dopracowaną fasadą: numer na liście domów i numery ścian od strony toru. */
export type Fasada = readonly [dom: number, sciany: readonly number[]];

export interface Swiat {
  readonly id: string;
  readonly n: number;
  readonly ds: number;
  readonly L: number;
  readonly own: 1;
  readonly hw: readonly [number];
  readonly lim: readonly [string, string];
  readonly wl: readonly [string, string];
  readonly cls: ReadonlyArray<readonly string[]>;
  readonly band: readonly number[];
  readonly cor: ReadonlyArray<readonly [string, number, number, string]>;
  readonly cross: null;
  readonly deck: ReadonlyArray<readonly [number, number]>;
  readonly base: number;
  readonly ob: readonly [number, number, number, number];
  readonly ib: readonly [number, number, number, number];
  readonly TN: number;
  readonly h: string;
  readonly wlev: number;
  readonly wp: readonly never[];
  readonly b: ReadonlyArray<
    readonly [
      wysokosc: number,
      od: number,
      dach: string,
      obrys: Obrys,
      otwory?: readonly Obrys[],
      /**
       * Zmierzona kalenica: punkt, kierunek i spadek; 0: dach zmierzony i płaski. Lista list: wszystkie połacie, każda
       * z rogami x, z i wysokością nad ziemią w decymetrach (pierwszy róg, potem przyrosty).
       */
      kalenica?: readonly number[] | ReadonlyArray<readonly number[]> | 0 | null,
      /** Ściana: rodzaj domu (numer dla shadera) i barwa. */
      sciana?: readonly [number, string],
    ]
  >;
  readonly st: ReadonlyArray<readonly [number, Obrys, number, string, (readonly [number, number])?]>;
  readonly ov: readonly never[];
  readonly br: readonly never[];
  readonly mast: readonly never[];
  readonly bo: readonly never[];
  readonly tr: string;
  /** Zmierzone wysokości drzew (m), w tej samej kolejności co `tr`. */
  readonly trh?: string;
  readonly podloze: PodlozeSwiata;
  readonly ulice: Ulice;
  /** Mosty obok toru; brak pola, gdy żadnego nie ma. */
  readonly mosty?: readonly Most[];
  readonly obiekty: readonly ObiektSwiata[];
  readonly modele: readonly ModelSwiata[];
  /** Miejsca bez własnego modelu, do których też prowadzi zwiedzanie. */
  readonly miejsca?: ReadonlyArray<{ nazwa: string; x: number; z: number; wysoko: number }>;
  readonly fasady: readonly Fasada[];
}

const obrys = (p: readonly Pkt[]): number[] => {
  const out: number[] = [];
  let [x, z] = [0, 0];
  for (const q of p) {
    const [a, b] = [Math.round(q[0] * 10), Math.round(q[1] * 10)];
    if (out.length && a === x && b === z) continue;
    out.push(a - x, b - z);
    [x, z] = [a, b];
  }
  return out;
};
const pierscien = (p: readonly Pkt[]): number[] =>
  obrys(p.length > 1 && odleglosc(p[0]!, p.at(-1)!) < 0.05 ? p.slice(0, -1) : p);
/** Liczba z napisu, zawsze ta sama dla tego samego budynku. */
const zNapisu = (t: string): number => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const los = (ziarno: number): (() => number) => {
  let s = ziarno >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const DACHY = {
  spadzisty: ['9a5b46', '8c5242', '7c6358', '6d6764', 'a0674c'],
  plaski: ['8f8e8a', '9d9b95', '84858a', 'a5a29a'],
};
/** Ściany: numer rodzaju domu dla shadera i barwy tynku, płyt, blachy i cegły spotykane w polskich miastach. */
const SCIANY: Record<StylDomu, readonly [number, readonly string[]]> = {
  kamienica: [1, 'cabc9b bca889 cfc8b8 b6bcae c5b09f b4b1ab c2bcaf abb5b9 c6b28b b19283 d6d2c9 bbaf99'.split(' ')],
  blok: [2, 'd1cec5 ced0ce cfc4ad c8ced1 cdc0b5 d7d4cd'.split(' ')],
  dom: [3, 'd6d2c8 cbc2a6 c3c0b7 c5b498 bcc0b7 dbd7ce bfad96'.split(' ')],
  hala: [4, 'a8abaa 999da0 b0aca2 858a8d babab5 a2a49f'.split(' ')],
  cegla: [5, '8f5140 86493b 9b5b45 7d463a'.split(' ')],
};
const PROSTE =
  'garage garages industrial warehouse shed service roof carport shelter farm_auxiliary greenhouse parking';
const MALE = 'house detached semidetached_house outbuilding presbytery';
/** Jaki to dom: najpierw rodzaj z mapy, potem wielkość rzutu, wysokość i dach. */
export function stylDomu(
  rodzaj: string | undefined,
  pole: number,
  wys: number,
  skosny: boolean,
  los: number,
): StylDomu {
  if (rodzaj && PROSTE.split(' ').includes(rodzaj)) return 'hala';
  if (rodzaj === 'supermarket' || wys < 3.6 || (pole > 1300 && wys < 9)) return 'hala';
  if (rodzaj === 'hospital' || rodzaj === 'chapel') return 'cegla';
  if (rodzaj && MALE.split(' ').includes(rodzaj)) return 'dom';
  if (wys > 17 || (rodzaj === 'apartments' && !skosny && wys > 9.5) || (!skosny && wys > 12 && pole > 420))
    return 'blok';
  if (pole < 190 && wys < 9.5) return 'dom';
  return skosny && los > 0.86 ? 'cegla' : 'kamienica';
}
/** Obrót na mapie (stopnie od północy, zgodnie z zegarem) jako kierunek w metrach gry. */
const kierunek = (stopnie: number): number => ((stopnie - 90) * Math.PI) / 180;

export function budujSwiat(g: GotowyTor, w: Wariant, p: Podklad): Swiat {
  const { track: t } = g;
  const { n, ds, length: L } = t;
  const m = p.u.metry;
  const osie = g.aleja?.osie ?? [];
  /** Odległość od osi toru albo alei. */
  const odToru = (q: Pkt): number => {
    let d = Infinity;
    for (let i = 0; i < n; i += 4) d = Math.min(d, Math.hypot(t.x[i]! - q[0], t.z[i]! - q[1]));
    for (let i = 0; i < osie.length; i += 3) d = Math.min(d, odleglosc(osie[i]!, q));
    return d;
  };

  // mapa: kwadrat wokół toru, z zapasem na horyzont
  const [x0, x1, z0, z1] = [Math.min(...t.x), Math.max(...t.x), Math.min(...t.z), Math.max(...t.z)];
  const [cx, cz] = [Math.round((x0 + x1) / 2), Math.round((z0 + z1) / 2)];
  const pol = Math.ceil(Math.max(x1 - x0, z1 - z0) / 2);
  const kwadrat = (r: number): [number, number, number, number] => [cx - r, cz - r, cx + r, cz + r];
  const [ob, ib] = [kwadrat(pol + 520), kwadrat(pol + 170)];

  // teren: siatka co około 18 m, w decymetrach nad linią startu
  const TN = clamp(Math.round((ob[2] - ob[0]) / 18), 60, 220);
  const H = new Int16Array((TN + 1) ** 2);
  if (p.teren) {
    const s = p.teren;
    const [e0, e1, n0, n1] = [s.e0 + 1, s.e0 + (s.w - 1) * s.krok - 1, s.n0 - (s.h - 1) * s.krok + 1, s.n0 - 1];
    for (let b = 0; b <= TN; b++)
      for (let a = 0; a <= TN; a++) {
        const q: Pkt = [ob[0] + ((ob[2] - ob[0]) * a) / TN, ob[1] + ((ob[3] - ob[1]) * b) / TN];
        const [e, nn] = doPL1992(p.u.mapa(q));
        // za brzegiem danych teren biegnie dalej na tej samej wysokości
        const v = odczyt(s, clamp(e, e0, e1), clamp(nn, n0, n1));
        H[b * (TN + 1) + a] = v === null ? 0 : Math.round((v - g.poziom) * 10);
      }
  }

  // domy w pasie widocznym z toru; model GLB zastępuje swój budynek
  const zamienione = new Set(w.otoczenie.modele.flatMap((q) => q.zamiast ?? []));
  const zmiany = new Map(w.otoczenie.budynki.map((q) => [q.id, q]));
  const szczegoly = w.otoczenie.szczegoly.map((q) => ({ s: naTorze(t, m(q.gdzie))[0], pol: q.dlugosc / 2 }));
  const wSzczegolach = (s: number): boolean =>
    szczegoly.some((q) => Math.abs(mod(s - q.s + L / 2, L) - L / 2) <= q.pol + 12);
  const b: Swiat['b'][number][] = [];
  const fasady: Fasada[] = [];
  // od najbliższych: słabszy sprzęt rysuje tylko początek listy
  const kolejno = g.domy
    .filter((d) => !zamienione.has(d.id))
    .map((d) => ({ d, daleko: Math.min(...d.obrys.filter((_, i) => i % 3 === 0).map(odToru)) }))
    .sort((a, b) => a.daleko - b.daleko);
  for (const { d, daleko } of kolejno) {
    const zmiana = zmiany.get(d.id);
    const wys = zmiana?.wysokosc ?? d.b.wysokosc ?? domyslnaWysokosc(d.b.rodzaj, Math.abs(pole(d.obrys)));
    // wieża kościoła albo blok widać z daleka, więc wysokie domy zostają w szerszym pasie
    if (daleko > w.otoczenie.pas + (wys > 25 ? 220 : wys > 14 ? 60 : 0)) continue;
    const barwy = DACHY[d.b.dach === 'spadzisty' ? 'spadzisty' : 'plaski'];
    const zmierzona = d.b.barwaDachu && ozyw(d.b.barwaDachu);
    const dach = zmiana?.kolor?.replace('#', '') ?? zmierzona ?? barwy[Math.floor(zNapisu(d.id) * barwy.length)]!;
    const r = pierscien(d.obrys);
    if (r.length < 6) continue;
    const h = Math.round(wys * 10) / 10;
    const otwory = (d.b.otwory ?? []).map((o) => pierscien(o.map(m)));
    const kal = d.b.kalenica;
    const los = zNapisu(`${d.id} ściana`);
    const styl = zmiana?.styl ?? stylDomu(d.b.rodzaj, Math.abs(pole(d.obrys)), wys, d.b.dach === 'spadzisty', los);
    const [nr, tynki] = SCIANY[styl];
    const sciana = [
      nr,
      zmiana?.sciana?.replace('#', '') ?? tynki[Math.floor(((los * 7.3) % 1) * tynki.length)]!,
    ] as const;
    const polacie = zmiana?.wysokosc ? null : dachDomu(p, d.b.polacie, d.obrys, odToru);
    if (polacie) b.push([h, 0, dach, r, [], polacie, sciana]);
    else if (d.b.barwaDachu) {
      const [kx, kz] = kal ? m(kal.gdzie) : [0, 0];
      const a = kierunek(kal?.obrot ?? 0);
      const [ux, uz] = [Math.round(Math.cos(a) * 1e4) / 1e4, Math.round(Math.sin(a) * 1e4) / 1e4];
      b.push([h, 0, dach, r, otwory, kal && !otwory.length ? [r2(kx), r2(kz), ux, uz, kal.spad] : 0, sciana]);
    } else b.push([h, 0, dach, r, otwory, null, sciana]);
    if (szczegoly.length && daleko < 34) {
      const sciany: number[] = [];
      const o = d.obrys;
      for (let k = 0; k < o.length; k++) {
        const [a, c] = [o[k]!, o[(k + 1) % o.length]!];
        const dl = odleglosc(a, c);
        if (dl < 3) continue;
        const sr: Pkt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const [gdzie, d0] = naTorze(t, sr);
        const i = Math.round(gdzie / ds) % n;
        const rowno = Math.abs((c[0] - a[0]) * t.tx[i]! + (c[1] - a[1]) * t.tz[i]!) / dl;
        // ściana jest fasadą, gdy biegnie wzdłuż toru i żaden inny dom jej nie zasłania
        if (
          d0 < 24 &&
          rowno > 0.75 &&
          wSzczegolach(gdzie) &&
          !wWielokacie([(sr[0] * 3 + t.x[i]!) / 4, (sr[1] * 3 + t.z[i]!) / 4], o)
        )
          sciany.push(k);
      }
      if (sciany.length && wys > 5) fasady.push([b.length - 1, sciany]);
    }
  }

  // odległość ścian od osi toru, w ćwiartkach metra
  const lim = ([-1, 1] as const).map((side) =>
    naTekst(
      Uint8Array.from({ length: n }, (_, i) =>
        clamp(Math.floor(g.sciany.mierz([t.x[i]!, t.z[i]!], t.tx[i]!, t.tz[i]!, side, 1.4)[0] * 4), 0, 252),
      ),
    ),
  ) as unknown as [string, string];
  const daleko = naTekst(new Uint8Array(n).fill(252));
  const q4 = Math.ceil(n / 4);

  // drzewa z mapy i losowe, ale zawsze takie same, w lasach i parkach
  const wolne = (q: Pkt, r: number): boolean => odToru(q) > r;
  const zmierzone = p.mapa.wysokosciDrzew;
  const drzewa: Pkt[] = p.mapa.drzewa.map(m).filter((q) => zmierzone || wolne(q, 10));
  const drogi = p.mapa.drogi
    .filter((d) => d.klasa !== 'kolej' && d.klasa !== 'tramwaj' && d.klasa !== 'schody')
    .map((d) => ({ d, l: d.linia.map(m) }));
  const zajete = new Kratki<{ a: Pkt; b: Pkt; r: number }>(24);
  for (const { d, l } of drogi)
    for (let i = 1; i < l.length; i++) {
      const o = { a: l[i - 1]!, b: l[i]!, r: SZEROKOSC[d.klasa]! / 2 + 1.5 };
      zajete.dodaj(o.a, o.b, o);
    }
  const domy = new Kratki<readonly Pkt[]>(30);
  for (const d of g.domy) {
    const [xs, zs] = [d.obrys.map((q) => q[0]), d.obrys.map((q) => q[1])];
    domy.dodaj([Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)], d.obrys);
  }
  const plac = w.boksy ? w.boksy.plac.map(m) : null;
  const trawa = (q: Pkt): boolean =>
    ![...zajete.blisko(q, 8)].some((o) => naOdcinek(q, o.a, o.b)[1] < o.r) &&
    ![...domy.blisko(q, 1)].some((r) => wWielokacie(q, r)) &&
    !(plac && wWielokacie(q, plac));
  p.mapa.obszary.forEach((o, nr) => {
    if (zmierzone) return;
    const gesto = o.klasa === 'las' ? 9 : o.klasa === 'zielen' && !/cmentarz/i.test(o.nazwa ?? '') ? 21 : 0;
    if (!gesto) return;
    const r = o.obrys.map(m);
    const R = los(nr * 7919 + 13);
    const [a0, a1, c0, c1] = [
      Math.min(...r.map((q) => q[0])),
      Math.max(...r.map((q) => q[0])),
      Math.min(...r.map((q) => q[1])),
      Math.max(...r.map((q) => q[1])),
    ];
    for (let x = Math.max(a0, ob[0]); x < Math.min(a1, ob[2]); x += gesto)
      for (let z = Math.max(c0, ob[1]); z < Math.min(c1, ob[3]); z += gesto) {
        const q: Pkt = [x + R() * gesto, z + R() * gesto];
        if (R() < 0.18 || !wWielokacie(q, r) || !wolne(q, 13) || !trawa(q)) continue;
        drzewa.push(q);
      }
  });
  // zarośnięta wyspa ronda: z góry widać jedną gęstwinę, więc pomiar nie rozdziela w niej drzew
  const dosadzone = new Map<Pkt, number>();
  for (const [nr, r] of (p.mapa.ronda ?? []).entries())
    for (const k of r.wnetrze) {
      if (k.co !== 'zarosla') continue;
      const o = k.obrys.map(m);
      const R = los(nr * 104729 + 5);
      const [xs, zs] = [o.map((q) => q[0]), o.map((q) => q[1])];
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 5.5)
        for (let z = Math.min(...zs); z < Math.max(...zs); z += 5.5) {
          const q: Pkt = [x + R() * 4, z + R() * 4];
          const h = 5 + R() * 6;
          if (wWielokacie(q, o) && wolne(q, 9)) dosadzone.set(q, h);
        }
    }
  let wysokosci: Uint8Array | null = null;
  if (!zmierzone) drzewa.push(...dosadzone.keys());
  if (zmierzone) {
    // na trybunach i między budynkami boksów nie rosną drzewa
    const budowle = (w.boksy?.obiekty ?? []).map((o) => ({ o, q: m(o.gdzie), kat: kierunek(o.obrot) }));
    const naBudowli = ([x, z]: Pkt): boolean =>
      budowle.some(({ o, q, kat }) => {
        const [dx, dz] = [x - q[0], z - q[1]];
        const [l, b] = [dx * Math.cos(kat) + dz * Math.sin(kat), dz * Math.cos(kat) - dx * Math.sin(kat)];
        return Math.abs(l) < o.dlugosc / 2 + 4 && Math.abs(b) < o.szerokosc / 2 + 4;
      });
    // najpierw drzewa najbliżej toru: słabszy sprzęt rysuje tylko początek listy
    const kolejno = drzewa
      .map((q, i) => ({ q, h: zmierzone[i]!, d: odToru(q) }))
      .concat([...dosadzone].map(([q, h]) => ({ q, h, d: odToru(q) })))
      .filter((o) => o.d > 7 && o.d < 420 && !(plac && wWielokacie(o.q, plac)) && !naBudowli(o.q))
      .sort((a, b) => a.d - b.d);
    drzewa.splice(0, Infinity, ...kolejno.map((o) => o.q));
    wysokosci = Uint8Array.from(kolejno, (o) => o.h);
  }
  const tr = new Int16Array(drzewa.length * 2);
  drzewa.forEach(([x, z], i) => tr.set([Math.round(x), Math.round(z)], i * 2));

  // mosty: tam teren zostaje pod jezdnią na swojej wysokości
  // mapa oznacza jako most także dojazd po nasypie, a tam jezdnia leży na ziemi
  const nadZiemia = (i: number): boolean => {
    const h = g.zTerenu && p.teren ? odczyt(p.teren, ...doPL1992(p.u.mapa([t.x[i]!, t.z[i]!]))) : null;
    return h === null || g.poziom + g.wysokosci[i]! / 100 - h > 1.2;
  };
  const most = Uint8Array.from(g.surowe, (v, i) =>
    g.trasa.odcinki.some((o) => (o.droga?.poziom ?? 0) > 0 && v >= o.od && v <= o.do) && nadZiemia(i) ? 1 : 0,
  );
  const deck: Array<readonly [number, number]> = [];
  for (let i = 0; i < n; i++)
    if (most[i] && !most[mod(i - 1, n)]) {
      let k = 0;
      while (k < n && most[(i + k) % n]) k++;
      if (k * ds > 12) deck.push([Math.round(i * ds * 10) / 10, Math.round(mod((i + k) * ds, L) * 10) / 10]);
    }

  const wOb = (r: readonly Pkt[]): boolean =>
    r.some((q) => q[0] > ob[0] && q[0] < ob[2] && q[1] > ob[1] && q[1] < ob[3]);
  const wiszace = rozpiete(
    p.mapa.drogi
      .filter((d) => (d.poziom ?? 0) > 0 && d.klasa !== 'schody')
      .map((d) => ({ klasa: d.klasa, szerokosc: d.szerokosc ?? SZEROKOSC[d.klasa] ?? 3.2, linia: d.linia.map(m) }))
      .filter((d) => wOb(d.linia)),
    (q) => {
      const h = g.zTerenu && p.teren ? odczyt(p.teren, ...doPL1992(p.u.mapa(q))) : null;
      return h === null ? null : h - g.poziom;
    },
  );
  const obokToru = mosty(
    wiszace,
    Array.from({ length: n }, (_, i) => ({
      q: [t.x[i]!, t.z[i]!] as Pkt,
      r: Math.max(t.walls[0]![i]!, t.walls[1]![i]!) + 1.7,
      h: g.wysokosci[i]! / 100,
    })),
    230,
  );
  const podloze: PodlozeSwiata = {
    obszary: p.mapa.obszary
      .map((o) => [o.klasa, o.obrys.map(m)] as const)
      .filter(([, r]) => wOb(r))
      .map(([k, r]) => [k, pierscien(r)]),
    drogi: p.mapa.drogi
      .filter((d) => d.klasa !== 'tramwaj')
      .flatMap((d) => {
        const linia = d.linia.map(m);
        // tylko drogi oznaczone na mapie jako most mogą wisieć nad ziemią
        const czesci = (d.poziom ?? 0) > 0 && wiszace.length ? naZiemi(linia, wiszace) : [linia];
        return czesci.map((l) => [d.klasa, d.szerokosc ?? SZEROKOSC[d.klasa]!, l] as const);
      })
      .filter(([, , r]) => wOb(r))
      .map(([k, s, r]) => [k, s, obrys(r)]),
    plac: plac && pierscien(plac),
    ...(w.otoczenie.posadzki?.length
      ? {
          posadzki: w.otoczenie.posadzki.map(({ kolor, obrys: o, wzor: q }) => {
            const ring = pierscien(o.map(m));
            if (!q) return [kolor, ring] as const;
            const [x, z] = m(q.srodek);
            const kat = Math.round(kierunek(q.obrot) * 1e4) / 1e4;
            return [kolor, ring, [q.rodzaj, r2(x), r2(z), kat, q.co, q.szerokosc, q.rozmiar, q.kolor]] as const;
          }),
        }
      : {}),
    ...(p.mapa.trawa ? { trawa: trawniki(p.mapa.trawa, m) } : {}),
    ...(p.mapa.nawierzchnia ? { nawierzchnia: trawniki(p.mapa.nawierzchnia, m) } : {}),
  };

  // trybuny przy torze: prostokąt za bandą, widzowie patrzą na jezdnię
  const st: Swiat['st'][number][] = [];
  for (const q of w.otoczenie.trybuny) {
    const side = q.strona === 'prawa' ? 1 : -1;
    const [s] = naTorze(t, m(q.gdzie));
    const gleboko = q.rzedy * 1.05;
    const banda = (v: number): number => t.walls[side > 0 ? 1 : 0][Math.round(mod(v, L) / ds) % n]! + 1.1 + 1.6;
    const pkt = (v: number, d: number): Pkt => {
      const i = Math.round(mod(v, L) / ds) % n;
      return [t.x[i]! - t.tz[i]! * d * side, t.z[i]! + t.tx[i]! * d * side];
    };
    // tylko tyle długości, ile naprawdę mieści się przed domami
    let wolno: number[] = [];
    let naj: number[] = [];
    for (let v = s - q.dlugosc / 2; v <= s + q.dlugosc / 2; v += ds) {
      const i = Math.round(mod(v, L) / ds) % n;
      const miejsce = g.sciany.mierz([t.x[i]!, t.z[i]!], t.tx[i]!, t.tz[i]!, side, 1.4)[0];
      if (!most[i] && miejsce > banda(v) + gleboko + 0.5) wolno.push(v);
      else wolno = [];
      if (wolno.length > naj.length) naj = [...wolno];
    }
    if (naj.length * ds < 14) continue;
    const [a, z] = [naj[0]!, naj.at(-1)!];
    const front = Math.max(...naj.map(banda));
    st.push([
      Math.round((3 + q.rzedy * 0.62) * 10) / 10,
      obrys([pkt(a, front), pkt(z, front), pkt(z, front + gleboko), pkt(a, front + gleboko)]),
      q.rzedy > 9 ? 1 : 0,
      nazwaId(q.nazwa),
    ]);
  }
  const obiekty: ObiektSwiata[] = [];
  for (const o of [...(w.boksy?.obiekty ?? []), ...w.otoczenie.moduly]) {
    const [x, z] = m(o.gdzie);
    const kat = kierunek(o.obrot);
    if (o.rodzaj !== 'trybuna') {
      obiekty.push({
        rodzaj: o.rodzaj,
        nazwa: o.nazwa,
        dlugosc: o.dlugosc,
        szerokosc: o.szerokosc,
        wysokosc: o.wysokosc,
        x: r2(x),
        z: r2(z),
        kat: Math.round(kat * 1e4) / 1e4,
      });
      continue;
    }
    const [ux, uz] = [Math.cos(kat), Math.sin(kat)];
    const r = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([a, c]): Pkt => [
      x + (ux * a * o.dlugosc) / 2 - (uz * c * o.szerokosc) / 2,
      z + (uz * a * o.dlugosc) / 2 + (ux * c * o.szerokosc) / 2,
    ]);
    // trybuna przy boksach patrzy na garaże
    const srodekBoksow = m(w.boksy!.srodek);
    const strona = (srodekBoksow[0] - x) * -uz + (srodekBoksow[1] - z) * ux > 0 ? 1 : -1;
    st.push([o.wysokosc, obrys(r), 1, nazwaId(o.nazwa), [r2(-uz * strona), r2(ux * strona)]]);
  }

  return {
    ...{ id: g.id, n, ds, L, own: 1, hw: [t.halfWidth], lim, wl: [daleko, daleko] },
    ...{ cls: [0, 1].map(() => [0, 1, 2, 3].map(() => '0'.repeat(q4))), band: [14, 21, 29, 38] },
    cor: g.weekend.zakrety.map((z, i) => [String(i + 1), Math.round(z.s), z.strona === 'R' ? 1 : -1, z.nazwa]),
    ...{
      cross: null,
      deck,
      base: g.poziom,
      ob,
      ib,
      TN,
      h: naTekst(new Uint8Array(H.buffer)),
      wlev: Math.round(Math.min(...H) - 60) / 10,
    },
    ...{
      wp: [],
      b,
      st,
      ov: [],
      br: [],
      mast: [],
      bo: [],
      tr: naTekst(new Uint8Array(tr.buffer)),
      ...(wysokosci ? { trh: naTekst(wysokosci) } : {}),
      podloze,
      ulice: ulice(g, p, plac, wiszace),
      ...(obokToru.length ? { mosty: obokToru } : {}),
      obiekty,
      fasady,
    },
    modele: w.otoczenie.modele.map((q) => {
      const [x, z] = m(q.gdzie);
      return {
        plik: q.plik,
        nazwa: q.nazwa,
        x: r2(x),
        z: r2(z),
        obrot: q.obrot,
        skala: q.skala,
        uniesienie: q.uniesienie,
        ...(q.sygnaly?.length ? { sygnaly: q.sygnaly } : {}),
        ...(q.widok === false ? { tlo: true as const } : {}),
      };
    }),
    ...(w.otoczenie.widoki?.length
      ? {
          miejsca: w.otoczenie.widoki.map((q) => {
            const [x, z] = m(q.gdzie);
            return { nazwa: q.nazwa, x: r2(x), z: r2(z), wysoko: q.wysokosc };
          }),
        }
      : {}),
  };
}
/** Mgiełka na zdjęciu lotniczym spłaszcza barwy: czerwona dachówka wychodzi z pomiaru różowoszara. */
function ozyw(hex: string): string {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const szary = (c[0]! + c[1]! + c[2]!) / 3;
  const czerwony = c[0]! > c[2]! + 8;
  const o = c.map((v) => clamp(Math.round(szary + (v - szary) * (czerwony ? 2.1 : 1.3)), 0, 255));
  // ta sama mgiełka jest niebieskawa, a prawdziwa dachówka i blacha w tym odcieniu są ceglaste
  if (czerwony) o[2] = Math.min(o[2]!, Math.round(o[1]! * 0.84));
  return o.map((v) => v.toString(16).padStart(2, '0')).join('');
}
/**
 * Połacie dachu w metrach gry, nad średnim poziomem ziemi pod domem. Obrys z modelu 3D różni się od mapy do metra, więc
 * dom, który podszedłby bliżej toru niż na mapie, zostaje przy zwykłym dachu.
 */
function dachDomu(
  p: Podklad,
  polacie: ReadonlyArray<readonly number[]> | undefined,
  obrys: readonly Pkt[],
  odToru: (q: Pkt) => number,
): number[][] | null {
  if (!polacie || !p.teren) return null;
  const poziomy = obrys.map((q) => odczyt(p.teren!, ...doPL1992(p.u.mapa(q)))).filter((v) => v !== null);
  if (!poziomy.length) return null;
  const ziemia = poziomy.reduce((s, v) => s + v, 0) / poziomy.length;
  const granica = Math.min(...obrys.map(odToru));
  const out: number[][] = [];
  for (const r of polacie) {
    let [x, z, y] = [0, 0, 0];
    const w: number[] = [];
    for (let i = 0; i < r.length; i += 3) {
      const q = p.u.metry(zPL1992(r[i]!, r[i + 1]!));
      if (granica < 14 && odToru(q) < granica - 0.25) return null;
      const [a, c, h] = [Math.round(q[0] * 10), Math.round(q[1] * 10), Math.round((r[i + 2]! - ziemia) * 10)];
      w.push(a - x, c - z, h - y);
      [x, z, y] = [a, c, h];
    }
    out.push(w);
  }
  return out;
}

function trawniki(t: Trawniki, m: (q: LonLat) => Pkt): NonNullable<PodlozeSwiata['trawa']> {
  const { e0, n0, krok, w, h, dane } = t;
  const a = m(zPL1992(e0, n0));
  const bok = (e: number, n: number, ile: number): Pkt => {
    const b = m(zPL1992(e, n));
    return [Math.round(((b[0] - a[0]) / ile) * 1e5) / 1e5, Math.round(((b[1] - a[1]) / ile) * 1e5) / 1e5];
  };
  return {
    ...{ w, h, dane, rog: [r2(a[0]), r2(a[1])] },
    ...{ wschod: bok(e0 + w * krok, n0, w), poludnie: bok(e0, n0 - h * krok, h) },
  };
}
const r2 = (v: number): number => Math.round(v * 100) / 100;
const nazwaId = (t: string): string =>
  t
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^trybuna-|^-|-$/g, '');
/** Zwykła szerokość drogi (m), gdy nie ma jej w danych. */
export const SZEROKOSC: Readonly<Record<string, number>> = {
  ...{
    glowna: 10,
    zbiorcza: 8.5,
    lokalna: 7.5,
    osiedlowa: 6,
    wewnetrzna: 4,
    deptak: 6,
    chodnik: 2,
    schody: 2,
    kolej: 3,
  },
};

/** Obrysy domów najwyżej 60 m od toru, do rozstawienia znaków. */
export const scianyDomow = (s: Swiat, g: GotowyTor): number[][] => {
  const { track: t } = g;
  return s.b
    .map(([, , , r]) => {
      let [x, z] = [0, 0];
      return r.map((v, i) => (i % 2 ? (z += v) : (x += v)));
    })
    .filter((r) => {
      for (let i = 0; i < r.length; i += 2)
        for (let k = 0; k < t.n; k += 6)
          if (Math.hypot(t.x[k]! - r[i]! / 10, t.z[k]! - r[i + 1]! / 10) < 60) return true;
      return false;
    });
};
