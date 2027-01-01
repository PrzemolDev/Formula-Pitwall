/**
 * Ronda: jezdnia, wyspa, pierścień, wysepki i linie. Zmierzone ronda leżą w pliku zrodla/ronda.json. Rondo bez pomiaru
 * generator układa sam z okręgu na mapie, więc w każdym mieście tor omija wyspę, a nie przez nią przejeżdża.
 */
import type { DrogaMapy, Mapa, Warstwa } from './mapa.ts';
import { odleglosc, srodek, type Pkt } from './pomoc.ts';
import { doPL1992, uklad, zPL1992, type LonLat } from './uklad.ts';

/** Z czego jest kawałek ronda. „linie” to pole wyłączone z ruchu, malowane w paski. */
export const NAWIERZCHNIE = [
  ...[
    'trawa',
    'krzewy',
    'zarosla',
    'zywoplot',
    'kwiaty',
    'zwir',
    'zwirKepy',
    'cegla',
    'kamien',
    'kostka',
    'asfaltCiemny',
    'linie',
  ],
] as const;
export type NawierzchniaRonda = string;
export interface KawalekRonda {
  readonly co: NawierzchniaRonda;
  readonly obrys: readonly LonLat[];
}
export interface RondoMapy {
  readonly nazwa: string;
  readonly srodek: LonLat;
  /** Zewnętrzna krawędź jezdni razem z wlotami ulic. */
  readonly jezdnia: readonly LonLat[];
  /** Wyspa z krawężnikiem: tor ją omija. */
  readonly wyspa: readonly LonLat[];
  /** Brukowany pierścień wokół wyspy, po którym da się przejechać. */
  readonly pierscien?: KawalekRonda;
  readonly wnetrze: readonly KawalekRonda[];
  readonly wysepki: readonly KawalekRonda[];
  /** Linie na jezdni: „ustap” (trójkąty ostrzem na zewnątrz), „przerywana” i „ciagla”. */
  readonly linie: ReadonlyArray<{ readonly co: string; readonly linia: readonly LonLat[] }>;
  /** Z pomiaru czy ułożone z okręgu na mapie. */
  readonly zPomiaru: boolean;
}

type Para = readonly [number, number];
interface PlikRond {
  readonly format: 'formula-pitwall/ronda';
  readonly wersja: 1;
  readonly warstwa: Warstwa;
  readonly ronda: ReadonlyArray<{
    readonly nazwa: string;
    readonly srodek: Para;
    readonly jezdnia: readonly Para[];
    readonly wyspa: readonly Para[];
    readonly pierscien?: { readonly co: string; readonly obrys: readonly Para[] };
    readonly wnetrze: ReadonlyArray<{ readonly co: string; readonly obrys: readonly Para[] }>;
    readonly wysepki: ReadonlyArray<{ readonly co: string; readonly obrys: readonly Para[] }>;
    readonly linie: ReadonlyArray<{ readonly co: string; readonly linia: readonly Para[] }>;
  }>;
}

/** Mapa z rondami: zmierzonymi, gdy projekt je ma, i ułożonymi z okręgów dla całej reszty. */
export function zRondami(mapa: Mapa, dane: unknown = null): Mapa {
  const p = dane as PlikRond | null;
  if (p && (p.format !== 'formula-pitwall/ronda' || p.wersja !== 1)) throw new Error('To nie są ronda do mapy.');
  const zmierzone = (p?.ronda ?? []).map((r): RondoMapy => {
    const w = (l: readonly Para[]): LonLat[] => l.map(([e, n]) => zPL1992(r.srodek[0] + e, r.srodek[1] + n));
    const kawalek = (k: { co: string; obrys: readonly Para[] }): KawalekRonda => ({ co: k.co, obrys: w(k.obrys) });
    return {
      ...{ nazwa: r.nazwa, srodek: zPL1992(...r.srodek), jezdnia: w(r.jezdnia), wyspa: w(r.wyspa), zPomiaru: true },
      ...(r.pierscien ? { pierscien: kawalek(r.pierscien) } : {}),
      ...{ wnetrze: r.wnetrze.map(kawalek), wysepki: r.wysepki.map(kawalek) },
      linie: r.linie.map((l) => ({ co: l.co, linia: w(l.linia) })),
    };
  });
  const blisko = (a: LonLat): boolean => zmierzone.some((r) => odleglosc(doPL1992(r.srodek), doPL1992(a)) < 30);
  return {
    ...mapa,
    ...(p ? { warstwy: [...mapa.warstwy, p.warstwa] } : {}),
    ronda: [...zmierzone, ...zOkregow(mapa.drogi).filter((r) => !blisko(r.srodek))],
  };
}

/** Okręgi rond z mapy. Jedno rondo bywa na mapie podzielone na kilka linii, więc łączą je wspólne punkty. */
function zOkregow(drogi: readonly DrogaMapy[]): RondoMapy[] {
  const grupy: Array<{ punkty: Map<string, LonLat>; szer: number; nazwa: string }> = [];
  for (const d of drogi) {
    if (!d.rondo || (d.poziom ?? 0) !== 0) continue;
    const klucze = d.linia.map((q) => q.join());
    const moje = grupy.filter((g) => klucze.some((k) => g.punkty.has(k)));
    const nowa = {
      punkty: new Map<string, LonLat>(),
      szer: d.szerokosc ?? Math.max(5.5, (d.pasy ?? 1) * 3.6),
      nazwa: '',
    };
    d.linia.forEach((q, i) => nowa.punkty.set(klucze[i]!, q));
    nowa.nazwa = d.nazwa ?? '';
    for (const g of moje) {
      g.punkty.forEach((q, k) => nowa.punkty.set(k, q));
      nowa.szer = Math.max(nowa.szer, g.szer);
      nowa.nazwa ||= g.nazwa;
      grupy.splice(grupy.indexOf(g), 1);
    }
    grupy.push(nowa);
  }
  return grupy.flatMap(({ punkty, szer, nazwa }): RondoMapy[] => {
    const wszystkie = [...punkty.values()];
    if (wszystkie.length < 6) return [];
    const u = uklad(wszystkie[0]!);
    const q = wszystkie.map((p): Pkt => u.metry(p));
    const c = srodek(q);
    const kat = (p: Pkt): number => Math.atan2(p[1] - c[1], p[0] - c[0]);
    q.sort((a, b) => kat(a) - kat(b));
    const r = q.map((p) => odleglosc(p, c));
    // niedomknięty łuk albo rondo mniejsze od jezdni nie ma wyspy, którą dałoby się ominąć
    const przerwa = Math.max(...q.map((p, i) => (kat(q[(i + 1) % q.length]!) - kat(p) + 2 * Math.PI) % (2 * Math.PI)));
    if (przerwa > 2 || Math.min(...r) < szer / 2 + 1.5) return [];
    const obrys = (o: number): LonLat[] =>
      q.map((p, i) =>
        u.mapa([c[0] + ((p[0] - c[0]) * (r[i]! + o)) / r[i]!, c[1] + ((p[1] - c[1]) * (r[i]! + o)) / r[i]!]),
      );
    const wyspa = obrys(-szer / 2);
    return [
      {
        ...{ nazwa: nazwa || 'rondo', srodek: u.mapa(c), jezdnia: obrys(szer / 2), wyspa, zPomiaru: false },
        ...{ wnetrze: [{ co: 'trawa', obrys: wyspa }], wysepki: [], linie: [] },
      },
    ];
  });
}
