/**
 * Zwykłe ulice obok toru: jezdnie z chodnikami i pasami, przejścia, latarnie, przystanki, światła, płoty i tory kolejowe
 * w miejscach z mapy. Zaparkowane auta, a latarnie tam, gdzie mapa ich nie zna, generator rozstawia sam, zawsze tak samo.
 * To obraz, nie wpływa na wyścig.
 */
import { klatka, Kratki, mod, naOdcinek, odleglosc, przeciecie, wWielokacie, type Pkt } from './pomoc.ts';
import { podMostem, type Rozpieta } from './mosty.ts';
import type { DrogaMapy } from './mapa.ts';
import type { GotowyTor, Podklad } from './tor.ts';

/** Dalej od toru ulice rysuje samo podłoże (m). */
const PAS = 170;
/** Zwykła szerokość jezdni (m), gdy nie ma jej na mapie. */
const JEZDNIA: Readonly<Record<string, number>> = {
  ...{ glowna: 9, zbiorcza: 7.5, lokalna: 7, osiedlowa: 5.8, wewnetrzna: 4 },
};
/** Rondo w metrach gry, zapisane jak inne linie. */
export interface RondoUlic {
  readonly nazwa: string;
  readonly jezdnia: readonly number[];
  readonly wyspa: readonly number[];
  readonly pierscien: readonly [string, readonly number[]] | null;
  readonly wnetrze: ReadonlyArray<readonly [string, readonly number[]]>;
  readonly wysepki: ReadonlyArray<readonly [string, readonly number[]]>;
  readonly linie: ReadonlyArray<readonly [string, readonly number[]]>;
}
export interface Ulice {
  /** Szerokość (dm), rodzaj: 0 osiedlowa, 1 z pasami w obie strony, 2 jednokierunkowa z pasami, 3 wewnętrzna; linia. */
  readonly jezdnie: ReadonlyArray<
    readonly [
      szerokosc: number,
      rodzaj: number,
      linia: readonly number[],
      wyglad: readonly [number, number, number, number],
    ]
  >;
  /** Rzeczy z mapy po trzy liczby: x, z (dm) i kierunek do ulicy (setne radiana). */
  readonly rzeczy: Readonly<Record<string, readonly number[]>>;
  /** Płoty, mury i żywopłoty. */
  readonly linie: ReadonlyArray<readonly [rodzaj: string, linia: readonly number[]]>;
  /** Strzałki na pasach: x, z (dm), kierunek jazdy i suma: 1 w lewo, 2 prosto, 4 w prawo. */
  readonly strzalki: readonly number[];
  readonly tory: ReadonlyArray<readonly number[]>;
  /** Szyny tramwajowe w jezdni; brak pola, gdy w mieście nie ma tramwajów. */
  readonly tramwaje?: ReadonlyArray<readonly number[]>;
  /** x, z (dm), kierunek ulicy (setne radiana) i jej szerokość (dm). */
  readonly przejscia: ReadonlyArray<readonly [number, number, number, number]>;
  /** Po trzy liczby na auto: x, z (dm) i kierunek (setne radiana). */
  readonly auta: readonly number[];
  readonly latarnie: readonly number[];
  /** Skrzyżowania: x, z i promień (dm), w którym nie ma linii na jezdni. */
  readonly wezly: readonly number[];
  /** Zaokrąglone narożniki jezdni: najpierw róg, potem łuk. */
  readonly narozniki: ReadonlyArray<readonly number[]>;
  readonly ronda: readonly RondoUlic[];
  /** Linie miejsc na parkingach: x, z (dm) i kierunek (setne radiana), 5 m długości. */
  readonly miejsca: readonly number[];
}

export function ulice(g: GotowyTor, p: Podklad, plac: readonly Pkt[] | null, mosty: readonly Rozpieta[] = []): Ulice {
  const { track: t } = g;
  const m = p.u.metry;
  const los = (() => {
    let s = 20261;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  })();
  const dm = (v: number): number => Math.round(v * 10);
  const kat = (x: number, z: number): number => Math.round(Math.atan2(z, x) * 100);

  // jezdnia toru i aleja z bandami: tam zwykłych ulic nie ma
  const tor = new Kratki<{ q: Pkt; r: number }>(24);
  for (let i = 0; i < t.n; i += 2) {
    const q: Pkt = [t.x[i]!, t.z[i]!];
    tor.dodaj(q, q, { q, r: Math.max(t.walls[0]![i]!, t.walls[1]![i]!) + 1.6 });
  }
  for (const q of g.aleja?.osie ?? []) tor.dodaj(q, q, { q, r: 7 });
  const naTorze = (q: Pkt, zapas = 0): boolean =>
    [...tor.blisko(q, 26)].some((o) => odleglosc(o.q, q) < o.r + zapas) || !!(plac && wWielokacie(q, plac));
  const daleko = (q: Pkt): boolean => tor.blisko(q, PAS).size === 0;

  const drogi = p.mapa.drogi
    .filter((d) => JEZDNIA[d.klasa] && !(d.poziom ?? 0))
    .map((d) => ({ d, l: d.linia.map(m), w: d.szerokosc ?? Math.max(JEZDNIA[d.klasa]!, (d.pasy ?? 0) * 3.1) }));
  // skrzyżowania: punkt wspólny co najmniej trzech ramion
  const ramiona = new Map<string, number>();
  for (const { d } of drogi)
    d.linia.forEach((q, i) => {
      const k = q.join();
      ramiona.set(k, (ramiona.get(k) ?? 0) + (i === 0 || i === d.linia.length - 1 ? 1 : 2));
    });
  const ronda = (p.mapa.ronda ?? [])
    .map((r) => ({ r, jezdnia: r.jezdnia.map(m) }))
    .filter((r) => !r.jezdnia.every(daleko));
  const wRondzie = (q: Pkt): boolean => ronda.some((r) => wWielokacie(q, r.jezdnia));
  const wezly = new Kratki<{ q: Pkt }>(30);
  for (const { d, l } of drogi)
    if (d.klasa !== 'wewnetrzna')
      d.linia.forEach((q, i) => {
        if (ramiona.get(q.join())! > 2) wezly.dodaj(l[i]!, l[i]!, { q: l[i]! });
      });
  const przyWezle = (q: Pkt, r: number): boolean => [...wezly.blisko(q, r)].some((o) => odleglosc(o.q, q) < r);

  // zapis linii w grze: pierwszy punkt, potem przyrosty, w decymetrach
  const zapis = (r: readonly Pkt[]): number[] => {
    let [x, z] = [0, 0];
    return r.flatMap((q) => {
      const [a, b] = [dm(q[0]), dm(q[1])];
      const o = [a - x, b - z];
      [x, z] = [a, b];
      return o;
    });
  };
  /** Kawałki linii z punktami co najwyżej co `krok` metrów, bez miejsc, w których ma jej nie być. */
  const kawalki = (l: readonly Pkt[], krok: number, bez: (q: Pkt) => boolean): Pkt[][] => {
    const out: Pkt[][] = [[]];
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1]!, l[i]!];
      const ile = Math.max(1, Math.round(odleglosc(a, b) / krok));
      for (let k = i === 1 ? 0 : 1; k <= ile; k++) {
        const q: Pkt = [a[0] + (b[0] - a[0]) * (k / ile), a[1] + (b[1] - a[1]) * (k / ile)];
        if (bez(q)) out.push([]);
        else out.at(-1)!.push(q);
      }
    }
    return out.filter((r) => r.length > 1);
  };

  // przejścia z mapy, a gdy ich nie ma, tam, gdzie chodnik przecina jezdnię
  const przejscia: Array<[number, number, number, number]> = [];
  const pasy: Pkt[] = [];
  const odcinki = new Kratki<{ a: Pkt; b: Pkt; w: number; glowne: boolean }>(30);
  for (const { d, l, w } of drogi)
    for (let i = 1; i < l.length; i++)
      odcinki.dodaj(l[i - 1]!, l[i]!, { a: l[i - 1]!, b: l[i]!, w, glowne: d.klasa !== 'wewnetrzna' });
  const najblizsza = (q: Pkt, r: number): { a: Pkt; b: Pkt; w: number; t: number; d: number } | null => {
    let naj = null as { a: Pkt; b: Pkt; w: number; t: number; d: number } | null;
    for (const o of odcinki.blisko(q, r)) {
      const [t, d] = naOdcinek(q, o.a, o.b);
      if (o.glowne && d < Math.min(r, naj?.d ?? Infinity)) naj = { a: o.a, b: o.b, w: o.w, t, d };
    }
    return naj;
  };
  const urzadzenia = (p.mapa.urzadzenia ?? []).map((q) => ({ ...q, l: q.linia.map(m) }));
  for (const { rodzaj, l } of urzadzenia) {
    if (rodzaj !== 'przejscie' || daleko(l[0]!)) continue;
    const o = najblizsza(l[0]!, 3);
    if (!o || naTorze(l[0]!, 2) || pasy.some((e) => odleglosc(e, l[0]!) < 5)) continue;
    pasy.push(l[0]!);
    przejscia.push([dm(l[0]![0]), dm(l[0]![1]), kat(o.b[0] - o.a[0], o.b[1] - o.a[1]), dm(o.w)]);
  }
  for (const c of pasy.length ? [] : p.mapa.drogi) {
    if (c.klasa !== 'chodnik') continue;
    const l = c.linia.map(m);
    for (let i = 1; i < l.length; i++) {
      if (daleko(l[i]!)) continue;
      for (const o of odcinki.blisko(l[i]!, odleglosc(l[i - 1]!, l[i]!))) {
        const x = o.glowne ? przeciecie(l[i - 1]!, l[i]!, o.a, o.b) : null;
        if (!x) continue;
        const q: Pkt = [
          l[i - 1]![0] + (l[i]![0] - l[i - 1]![0]) * x[0],
          l[i - 1]![1] + (l[i]![1] - l[i - 1]![1]) * x[0],
        ];
        if (naTorze(q, 2) || pasy.some((e) => odleglosc(e, q) < 9)) continue;
        pasy.push(q);
        przejscia.push([dm(q[0]), dm(q[1]), kat(o.b[0] - o.a[0], o.b[1] - o.a[1]), dm(o.w)]);
      }
    }
  }
  const przyPasach = (q: Pkt, r: number): boolean => pasy.some((e) => odleglosc(e, q) < r);

  const domy = klatka(g.domy.map((d) => d.obrys));
  const wDomu = (q: Pkt): boolean => [...domy.blisko(q, 1)].some((r) => wWielokacie(q, r));
  const rzeczy: Record<string, number[]> = {};
  const linie: Array<[string, number[]]> = [];
  const lampy = new Kratki<{ q: Pkt }>(30);
  for (const { rodzaj, l } of urzadzenia) {
    if (rodzaj === 'przejscie') continue;
    if (l.length > 1) {
      for (const r of kawalki(l, 6, (q) => daleko(q) || naTorze(q, 0.6) || podMostem(q, mosty)))
        linie.push([rodzaj, zapis(r)]);
      continue;
    }
    let q = l[0]!;
    if (rodzaj === 'latarnia') lampy.dodaj(q, q, { q });
    if (daleko(q) || podMostem(q, mosty)) continue;
    const o = najblizsza(q, 40);
    let [ex, ez] = [1, 0];
    if (o) {
      const na: Pkt = [o.a[0] + (o.b[0] - o.a[0]) * o.t, o.a[1] + (o.b[1] - o.a[1]) * o.t];
      const dl = odleglosc(o.a, o.b) || 1;
      // znaki i światła leżą na mapie w osi jezdni, a stoją przy jej prawej krawędzi
      if (o.d < 0.4) [ex, ez] = [(o.b[1] - o.a[1]) / dl, -(o.b[0] - o.a[0]) / dl];
      else [ex, ez] = [(na[0] - q[0]) / o.d, (na[1] - q[1]) / o.d];
      const brzeg = o.w / 2 + (rodzaj === 'przystanek' ? 2.6 : 0.7);
      if (o.d < brzeg && rodzaj !== 'slupek') q = [na[0] - ex * brzeg, na[1] - ez * brzeg];
    }
    if (naTorze(q, rodzaj === 'przystanek' ? 2.4 : 0.5) || wDomu(q)) continue;
    (rzeczy[rodzaj] ??= []).push(dm(q[0]), dm(q[1]), kat(ex, ez));
  }
  const szyny = (klasa: 'kolej' | 'tramwaj', zapas: number): number[][] =>
    p.mapa.drogi
      .filter((d) => d.klasa === klasa && !(d.poziom ?? 0))
      .flatMap((d) => kawalki(d.linia.map(m), 5, (q) => daleko(q) || naTorze(q, zapas)).map(zapis));
  const tory = szyny('kolej', 1.5);
  const tramwaje = szyny('tramwaj', 1.2);

  const strzalki: number[] = [];
  const jezdnie: Array<[number, number, number[], [number, number, number, number]]> = [];
  const [auta, latarnie, miejsca]: [number[], number[], number[]] = [[], [], []];
  for (const { d, l, w } of drogi) {
    const rodzaj = d.klasa === 'wewnetrzna' ? 3 : d.klasa === 'osiedlowa' ? 0 : !d.kierunek ? 1 : w > 5.6 ? 2 : 0;
    const razem = d.pasy ?? (d.kierunek ? 1 : 2);
    const wTyl = d.kierunek ? 0 : (d.pasyWstecz ?? Math.floor(razem / 2));
    const wPrzod = Math.max(d.kierunek ? 1 : 0, razem - wTyl);
    const rower = d.rowery ? { lewa: 1, prawa: 2, obie: 3 }[d.rowery] : 0;
    const bruk = /^(paving_stones|sett|bricks|cobblestone|unhewn_cobblestone)$/.test(d.nawierzchnia ?? '') ? 1 : 0;
    // strzałki na pasach w dwóch miejscach przed końcem ulicy
    const pasowe = d.strzalki?.split('|') ?? [];
    if (pasowe.length > 1 && pasowe.length === wPrzod && d.kierunek >= 0) {
      const [a, b] = [l.at(-2)!, l.at(-1)!];
      const dl = odleglosc(a, b);
      const [ux, uz] = [(b[0] - a[0]) / (dl || 1), (b[1] - a[1]) / (dl || 1)];
      const pas = w / (wPrzod + wTyl);
      for (const przed of [9, 24])
        if (dl > przed)
          pasowe.forEach((opis, i) => {
            const o = -w / 2 + (wTyl + i + 0.5) * pas;
            const q: Pkt = [b[0] - ux * przed - uz * o, b[1] - uz * przed + ux * o];
            const suma = (/left/.test(opis) ? 1 : 0) + (/through/.test(opis) ? 2 : 0) + (/right/.test(opis) ? 4 : 0);
            if (suma && !daleko(q) && !naTorze(q, 2) && !wRondzie(q))
              strzalki.push(dm(q[0]), dm(q[1]), kat(ux, uz), suma);
          });
    }
    // punkty co 2,5 m; to, co zajmuje tor, odcina dopiero rysowanie, dokładnie wzdłuż bandy
    let teraz: Pkt[] = [];
    const koniec = (): void => {
      if (teraz.length > 2) jezdnie.push([dm(w), rodzaj, zapis(teraz), [wPrzod, wTyl, rower, bruk]]);
      teraz = [];
    };
    let droga = 0;
    let auto = 6 + los() * 10;
    let lampa = 8;
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1]!, l[i]!];
      const dl = odleglosc(a, b);
      if (dl < 0.01) continue;
      const [ux, uz] = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
      const ile = Math.max(1, Math.round(dl / 2.5));
      for (let k = i === 1 ? 0 : 1; k <= ile; k++) {
        const q: Pkt = [a[0] + (b[0] - a[0]) * (k / ile), a[1] + (b[1] - a[1]) * (k / ile)];
        if (daleko(q) || wDomu(q)) koniec();
        else teraz.push(q);
      }
      for (; auto < droga + dl; auto += 5.9 + (los() < 0.42 ? 6 + los() * 22 : 0)) {
        if (rodzaj === 3 || d.klasa === 'glowna' || d.klasa === 'zbiorcza') continue;
        const [e, strona] = [auto - droga, d.kierunek === 0 && los() < 0.35 ? -1 : 1];
        const o = (w / 2 + (w < 6.4 ? 0.35 : -1)) * strona;
        const q: Pkt = [a[0] + ux * e - uz * o, a[1] + uz * e + ux * o];
        if (daleko(q) || naTorze(q, 2.5) || wRondzie(q) || przyWezle(q, 11) || przyPasach(q, 7) || wDomu(q)) continue;
        auta.push(dm(q[0]), dm(q[1]), kat(ux * strona, uz * strona));
      }
      for (; lampa < droga + dl; lampa += 31) {
        if (rodzaj === 3) continue;
        const e = lampa - droga;
        const o = w / 2 + 0.9;
        const q: Pkt = [a[0] + ux * e - uz * o, a[1] + uz * e + ux * o];
        if (daleko(q) || naTorze(q, 1.5) || wRondzie(q) || przyWezle(q, 6) || wDomu(q)) continue;
        if ([...lampy.blisko(q, 70)].some((s) => odleglosc(s.q, q) < 70)) continue;
        latarnie.push(dm(q[0]), dm(q[1]), kat(uz, -ux));
      }
      droga += dl;
    }
    koniec();
  }

  // parkingi: rzędy miejsc wzdłuż dłuższego boku
  for (const o of p.mapa.obszary) {
    if (o.klasa !== 'parking') continue;
    const r = o.obrys.map(m);
    if (r.every(daleko)) continue;
    let [naj, ux, uz] = [0, 1, 0];
    r.forEach((q, i) => {
      const b = r[mod(i + 1, r.length)]!;
      const dl = odleglosc(q, b);
      if (dl > naj) [naj, ux, uz] = [dl, (b[0] - q[0]) / dl, (b[1] - q[1]) / dl];
    });
    const uu = r.map((q) => q[0] * ux + q[1] * uz);
    const vv = r.map((q) => -q[0] * uz + q[1] * ux);
    const zajete = 0.45 + los() * 0.35;
    const [u0, u1, v0, v1] = [Math.min(...uu), Math.max(...uu), Math.min(...vv), Math.max(...vv)];
    for (let v = v0 + 2.9, rzad = 0; v < v1 - 2; v += rzad++ % 2 ? 5.1 : 11.2)
      for (let u = u0 + 1.6; u < u1 - 1; u += 2.55) {
        const w = (a: number, b: number): Pkt => [(u + a) * ux - (v + b) * uz, (u + a) * uz + (v + b) * ux];
        const q = w(0, 0);
        const rogi = [w(-1.2, -2.4), w(1.2, -2.4), w(1.2, 2.4), w(-1.2, 2.4)];
        if (!rogi.every((e) => wWielokacie(e, r) && !wDomu(e)) || naTorze(q, 3) || daleko(q)) continue;
        if ([...odcinki.blisko(q, 6)].some((e) => naOdcinek(q, e.a, e.b)[1] < 4.4)) continue;
        const k = kat(-uz, ux);
        const s = w(-1.27, 0);
        miejsca.push(dm(s[0]), dm(s[1]), k);
        if (los() < zajete) auta.push(dm(q[0]), dm(q[1]), los() < 0.7 ? k : k + 314);
      }
  }
  return {
    ...{ jezdnie, przejscia, auta, latarnie, miejsca, rzeczy, linie, strzalki, tory },
    ...(tramwaje.length ? { tramwaje } : {}),
    ...skrzyzowania(drogi, daleko, wRondzie, zapis),
    ronda: ronda.map(({ r, jezdnia }) => ({
      ...{ nazwa: r.nazwa, jezdnia: zapis(jezdnia), wyspa: zapis(r.wyspa.map(m)) },
      pierscien: r.pierscien ? ([r.pierscien.co, zapis(r.pierscien.obrys.map(m))] as const) : null,
      wnetrze: r.wnetrze.map((k) => [k.co, zapis(k.obrys.map(m))] as const),
      wysepki: r.wysepki.map((k) => [k.co, zapis(k.obrys.map(m))] as const),
      linie: r.linie.map((k) => [k.co, zapis(k.linia.map(m))] as const),
    })),
  };
}

/** Skrzyżowania zwykłych ulic: gdzie przerwać linie i jak zaokrąglić narożniki. */
function skrzyzowania(
  drogi: ReadonlyArray<{ readonly d: DrogaMapy; readonly l: readonly Pkt[]; readonly w: number }>,
  daleko: (q: Pkt) => boolean,
  wRondzie: (q: Pkt) => boolean,
  zapis: (r: readonly Pkt[]) => number[],
): Pick<Ulice, 'wezly' | 'narozniki'> {
  interface Ramie {
    readonly u: Pkt;
    readonly h: number;
    readonly mala: boolean;
  }
  const punkty = new Map<string, { q: Pkt; ramiona: Ramie[] }>();
  for (const { d, l, w } of drogi)
    l.forEach((q, i) => {
      const k = d.linia[i]!.join();
      let o = punkty.get(k);
      if (!o) punkty.set(k, (o = { q, ramiona: [] }));
      for (const s of [l[i - 1], l[i + 1]]) {
        if (!s) continue;
        const dl = odleglosc(q, s);
        if (dl > 0.05)
          o.ramiona.push({
            ...{ u: [(s[0] - q[0]) / dl, (s[1] - q[1]) / dl] as const, h: w / 2, mala: d.klasa === 'wewnetrzna' },
          });
      }
    });
  const wezly: number[] = [];
  const narozniki: number[][] = [];
  for (const { q, ramiona } of punkty.values()) {
    if (ramiona.length < 3 || daleko(q)) continue;
    const glowne = ramiona.filter((r) => !r.mala);
    if (glowne.length > 2)
      wezly.push(...[q[0], q[1], Math.max(...glowne.map((r) => r.h)) + 2.5].map((v) => Math.round(v * 10)));
    if (wRondzie(q)) continue;
    const kat = (r: Ramie): number => Math.atan2(r.u[1], r.u[0]);
    ramiona.sort((a, b) => kat(a) - kat(b));
    ramiona.forEach((a, i) => {
      const b = ramiona[(i + 1) % ramiona.length]!;
      const t = mod(kat(b) - kat(a), 2 * Math.PI);
      if (t < 0.6 || t > 2.6) return;
      const od = (b.h + a.h * Math.cos(t)) / Math.sin(t);
      const rog: Pkt = [q[0] - a.u[1] * a.h + a.u[0] * od, q[1] + a.u[0] * a.h + a.u[1] * od];
      const R = Math.min(a.mala || b.mala ? 2.5 : 5.5, 11 * Math.tan(t / 2));
      const styk = R / Math.tan(t / 2);
      const [sx, sz] = [a.u[0] + b.u[0], a.u[1] + b.u[1]];
      const dl = Math.hypot(sx, sz);
      const c: Pkt = [rog[0] + ((sx / dl) * R) / Math.sin(t / 2), rog[1] + ((sz / dl) * R) / Math.sin(t / 2)];
      const [p0, p1] = [a, b].map((r): Pkt => [rog[0] + r.u[0] * styk - c[0], rog[1] + r.u[1] * styk - c[1]]) as [
        Pkt,
        Pkt,
      ];
      const luk = Array.from({ length: 7 }, (_, k): Pkt => {
        const v: Pkt = [p0[0] + ((p1[0] - p0[0]) * k) / 6, p0[1] + ((p1[1] - p0[1]) * k) / 6];
        const d = Math.hypot(...v) || 1;
        return [c[0] + (v[0] / d) * R, c[1] + (v[1] / d) * R];
      });
      narozniki.push(zapis([rog, ...luk]));
    });
  }
  return { wezly, narozniki };
}
