/**
 * Dane źródłowe projektu: ulice, budynki, zieleń, woda i drzewa z jednej chwili, zapisane w pliku. Generator czyta tylko
 * ten plik, więc działa bez sieci i zawsze widzi to samo. Skąd wzięła się każda warstwa, mówi pole `warstwy`.
 */
import type { Pewnosc } from './format.ts';
import { e7, type LonLat } from './uklad.ts';

export interface Warstwa {
  readonly nazwa: string;
  readonly zrodlo: string;
  /** Data danych i data pobrania, w zapisie RRRR-MM-DD. */
  readonly stan: string;
  readonly pobrano: string;
  readonly licencja: string;
  readonly dokladnosc: string;
  readonly pewnosc: Pewnosc;
}

export type KlasaDrogi =
  'glowna' | 'zbiorcza' | 'lokalna' | 'osiedlowa' | 'wewnetrzna' | 'deptak' | 'chodnik' | 'schody' | 'kolej';
export interface DrogaMapy {
  /** Numer linii w OpenStreetMap albo numer kolejny z pliku. */
  readonly id: string;
  readonly nazwa?: string;
  readonly klasa: KlasaDrogi;
  readonly linia: readonly LonLat[];
  /** 1: tylko zgodnie z linią, -1: tylko w drugą stronę, 0: w obie. */
  readonly kierunek: -1 | 0 | 1;
  readonly rondo?: boolean;
  /** Poziom: 0 na ziemi, 1 i więcej na wiadukcie, -1 w tunelu. */
  readonly poziom?: number;
  readonly pasy?: number;
  /** Szerokość jezdni z mapy (m). */
  readonly szerokosc?: number;
  readonly nawierzchnia?: string;
}
export interface BudynekMapy {
  readonly id: string;
  readonly obrys: readonly LonLat[];
  readonly otwory?: ReadonlyArray<readonly LonLat[]>;
  readonly nazwa?: string;
  /** Wysokość do kalenicy (m) i skąd pochodzi. */
  readonly wysokosc?: number;
  readonly pewnosc?: Pewnosc;
  readonly dach?: 'plaski' | 'spadzisty';
  readonly rodzaj?: string;
}
export type KlasaObszaru = 'zielen' | 'las' | 'plac' | 'parking' | 'woda' | 'kolej' | 'zabudowa';
export interface ObszarMapy {
  readonly klasa: KlasaObszaru;
  readonly obrys: readonly LonLat[];
  readonly nazwa?: string;
}
/** Punkty, które stoją na drodze: słupki, schody, fontanny, pomniki. */
export interface PrzeszkodaMapy {
  readonly rodzaj: string;
  readonly gdzie: LonLat;
  readonly nazwa?: string;
}
export interface Mapa {
  readonly format: 'formula-pitwall/mapa';
  readonly wersja: 1;
  readonly warstwy: readonly Warstwa[];
  readonly drogi: readonly DrogaMapy[];
  readonly budynki: readonly BudynekMapy[];
  readonly obszary: readonly ObszarMapy[];
  readonly drzewa: readonly LonLat[];
  readonly przeszkody: readonly PrzeszkodaMapy[];
}
export const PUSTA_MAPA: Mapa = {
  ...{ format: 'formula-pitwall/mapa', wersja: 1, warstwy: [], drogi: [], budynki: [], obszary: [] },
  ...{ drzewa: [], przeszkody: [] },
};

export function wczytajMape(dane: unknown): Mapa {
  const m = dane as Partial<Mapa> | null;
  if (m?.format !== 'formula-pitwall/mapa' || m.wersja !== 1) throw new Error('To nie jest mapa projektu.');
  return { ...PUSTA_MAPA, ...m } as Mapa;
}

/** Jezdnia dla samochodów, po której tor może iść bez zmian w mieście. */
export const JEZDNIE: ReadonlySet<KlasaDrogi> = new Set(['glowna', 'zbiorcza', 'lokalna', 'osiedlowa', 'wewnetrzna']);
/** Droga dla pieszych: tor może nią iść dopiero, gdy autor tak zdecyduje. */
export const PIESZE: ReadonlySet<KlasaDrogi> = new Set(['deptak', 'chodnik']);

const HIGHWAY: Readonly<Record<string, KlasaDrogi>> = {
  ...{ motorway: 'glowna', trunk: 'glowna', primary: 'glowna', secondary: 'zbiorcza', tertiary: 'lokalna' },
  ...{ residential: 'osiedlowa', unclassified: 'osiedlowa', living_street: 'osiedlowa', road: 'osiedlowa' },
  ...{ service: 'wewnetrzna', raceway: 'wewnetrzna', track: 'wewnetrzna' },
  ...{ pedestrian: 'deptak', footway: 'chodnik', path: 'chodnik', cycleway: 'chodnik', steps: 'schody' },
};
/** Klasa z oznaczenia OpenStreetMap; „_link” to łącznica tej samej drogi. */
export const klasaDrogi = (highway: string): KlasaDrogi | null => HIGHWAY[highway.replace(/_link$/, '')] ?? null;

const liczba = (v: string | undefined): number | undefined => {
  const n = v === undefined ? NaN : Number.parseFloat(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
export type Opis = Readonly<Record<string, string | undefined>>;

/** Droga z opisu OpenStreetMap. */
export function drogaZOpisu(id: string, linia: readonly LonLat[], t: Opis): DrogaMapy | null {
  if (t['area'] === 'yes') return null;
  const klasa = t['highway'] ? klasaDrogi(t['highway']) : t['railway'] === 'rail' ? 'kolej' : null;
  if (!klasa || linia.length < 2) return null;
  const rondo = t['junction'] === 'roundabout' || t['junction'] === 'circular';
  const [pasy, szerokosc] = [liczba(t['lanes']), liczba(t['width'])];
  const poziom = Number(
    t['layer'] ?? (t['bridge'] && t['bridge'] !== 'no' ? 1 : t['tunnel'] && t['tunnel'] !== 'no' ? -1 : 0),
  );
  return {
    ...{ id, klasa, linia: linia.map(([a, b]) => [e7(a), e7(b)] as const) },
    ...(t['name'] ? { nazwa: t['name'] } : {}),
    kierunek: t['oneway'] === '-1' ? -1 : t['oneway'] === 'yes' || rondo ? 1 : 0,
    ...(rondo ? { rondo } : {}),
    ...(poziom ? { poziom } : {}),
    ...(pasy ? { pasy } : {}),
    ...(szerokosc ? { szerokosc } : {}),
    ...(t['surface'] ? { nawierzchnia: t['surface'] } : {}),
  };
}

const ZIELEN = new Set([
  'grass',
  'meadow',
  'park',
  'garden',
  'village_green',
  'recreation_ground',
  'cemetery',
  'scrub',
  'pitch',
  'flowerbed',
  'allotments',
  'farmland',
  'orchard',
  'playground',
]);
export function klasaObszaru(t: Opis): KlasaObszaru | null {
  const v = (k: string): string => t[k] ?? '';
  if (v('natural') === 'water' || v('waterway') === 'riverbank' || v('landuse') === 'basin') return 'woda';
  if (v('natural') === 'wood' || v('landuse') === 'forest') return 'las';
  if (v('amenity') === 'parking') return 'parking';
  if (v('landuse') === 'railway') return 'kolej';
  if (v('place') === 'square' || (v('highway') === 'pedestrian' && v('area') === 'yes')) return 'plac';
  if ([v('landuse'), v('leisure'), v('natural')].some((k) => ZIELEN.has(k))) return 'zielen';
  return null;
}

export function budynekZOpisu(
  id: string,
  obrys: readonly LonLat[],
  t: Opis,
  otwory: ReadonlyArray<readonly LonLat[]> = [],
): BudynekMapy | null {
  if (!t['building'] || t['building'] === 'no' || obrys.length < 3) return null;
  const h = liczba(t['height']);
  const p = liczba(t['building:levels']);
  const skosny = t['roof:shape'] && t['roof:shape'] !== 'flat';
  const cm = (r: readonly LonLat[]): LonLat[] => r.map(([a, b]) => [e7(a), e7(b)]);
  return {
    ...{ id, obrys: cm(obrys) },
    ...(otwory.length ? { otwory: otwory.map(cm) } : {}),
    ...(t['name'] ? { nazwa: t['name'] } : {}),
    ...(h
      ? { wysokosc: h, pewnosc: 'potwierdzone' as const }
      : p
        ? { wysokosc: Math.round((p * 3.3 + (skosny ? 3 : 1)) * 10) / 10, pewnosc: 'oszacowane' as const }
        : {}),
    ...(t['roof:shape'] ? { dach: skosny ? ('spadzisty' as const) : ('plaski' as const) } : {}),
    ...(t['building'] !== 'yes' ? { rodzaj: t['building']! } : {}),
  };
}

/** Wysokość budynku, której nie ma w danych: zgadywana z rodzaju i wielkości, zawsze oznaczana jako oszacowana. */
export function domyslnaWysokosc(rodzaj: string | undefined, powierzchnia: number): number {
  if (rodzaj === 'garage' || rodzaj === 'garages' || rodzaj === 'shed' || rodzaj === 'roof') return 3;
  if (rodzaj === 'apartments') return 16;
  if (rodzaj === 'church') return 18;
  if (rodzaj === 'house' || rodzaj === 'detached') return 8;
  return powierzchnia < 45 ? 3 : powierzchnia < 180 ? 8 : 11;
}
