/**
 * Dane źródłowe projektu: ulice, budynki, zieleń, woda i drzewa z jednej chwili, zapisane w pliku. Generator czyta tylko
 * ten plik, więc działa bez sieci i zawsze widzi to samo. Skąd wzięła się każda warstwa, mówi pole `warstwy`.
 */
import type { Pewnosc } from './format.ts';
import type { RondoMapy } from './ronda.ts';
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
  | 'glowna'
  | 'zbiorcza'
  | 'lokalna'
  | 'osiedlowa'
  | 'wewnetrzna'
  | 'deptak'
  | 'chodnik'
  | 'schody'
  | 'kolej'
  | 'tramwaj';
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
  /** Pasy w stronę przeciwną do linii, gdy mapa podaje je osobno. */
  readonly pasyWstecz?: number;
  /** Pas dla rowerów na jezdni, po której stronie linii. */
  readonly rowery?: 'lewa' | 'prawa' | 'obie';
  /** Strzałki na pasach przed skrzyżowaniem, od lewej, w zapisie OpenStreetMap: „left|through;right”. */
  readonly strzalki?: string;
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
  /** Zmierzone z góry: barwa dachu i kalenica z kierunkiem (stopnie od północy) i spadkiem (m na m). */
  readonly barwaDachu?: string;
  readonly kalenica?: { readonly gdzie: LonLat; readonly obrot: number; readonly spad: number };
  /** Zmierzone połacie dachu: rogi jako wschód, północ (PL-1992) i wysokość nad poziomem morza (m), po kolei. */
  readonly polacie?: ReadonlyArray<readonly number[]>;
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
/** Drobne rzeczy przy ulicach. Stoją w miejscu z mapy; wygląd jest umowny. */
export type RodzajUrzadzenia =
  | 'latarnia'
  | 'przejscie'
  | 'przystanek'
  | 'sygnalizacja'
  | 'lawka'
  | 'kosz'
  | 'slupek'
  | 'hydrant'
  | 'ustap'
  | 'stop'
  | 'trakcja'
  | 'ogrodzenie'
  | 'zywoplot'
  | 'mur';
export interface UrzadzenieMapy {
  readonly rodzaj: RodzajUrzadzenia;
  /** Jeden punkt albo linia ogrodzenia, żywopłotu i muru. */
  readonly linia: readonly LonLat[];
}
/** Rodzaj nawierzchni w oczkach siatki PL-1992, od północnego zachodu, po cztery bity na oczko (gzip, base64). */
export interface Nawierzchnia extends Trawniki {
  readonly rodzaje: readonly string[];
  readonly paleta: readonly string[];
}
/** Zmierzone trawniki: siatka w układzie PL-1992, od północnego zachodu, po jednym bicie na oczko (gzip, base64). */
export interface Trawniki {
  readonly e0: number;
  readonly n0: number;
  readonly krok: number;
  readonly w: number;
  readonly h: number;
  readonly dane: string;
}
export interface Mapa {
  readonly format: 'formula-pitwall/mapa';
  readonly wersja: 1;
  readonly warstwy: readonly Warstwa[];
  readonly drogi: readonly DrogaMapy[];
  readonly budynki: readonly BudynekMapy[];
  readonly obszary: readonly ObszarMapy[];
  readonly drzewa: readonly LonLat[];
  /** Wysokości drzew (m), gdy ich miejsca pochodzą z pomiaru: wtedy generator nie dosadza własnych. */
  readonly wysokosciDrzew?: readonly number[];
  readonly trawa?: Trawniki;
  readonly nawierzchnia?: Nawierzchnia;
  readonly przeszkody: readonly PrzeszkodaMapy[];
  readonly urzadzenia?: readonly UrzadzenieMapy[];
  readonly ronda?: readonly RondoMapy[];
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

/** Pomiary domów i drzew z modelu powierzchni i zdjęcia lotniczego (generator/narzedzia/pomiary.py). */
export interface Pomiary {
  readonly format: 'formula-pitwall/pomiary';
  readonly wersja: 1;
  readonly warstwa: Warstwa;
  readonly domy: Readonly<
    Record<
      string,
      {
        readonly wysokosc: number;
        readonly dach: string;
        readonly spad?: number;
        readonly kalenica?: LonLat;
        readonly obrot?: number;
      }
    >
  >;
  readonly drzewa: ReadonlyArray<readonly [lon: number, lat: number, wysokosc: number]>;
  readonly trawa?: Trawniki;
  readonly nawierzchnia?: Nawierzchnia;
}
/**
 * Budynki narysowane przez ludzi w OpenStreetMap. Pozostałe rozpoznał program na zdjęciach i myli dom z namiotem albo
 * straganem, dlatego bez nazwy, rodzaju i zmierzonej wysokości nie trafiają do miasta.
 */
const ZNANY = /^[wr]\d/;
/** Mapa z domami i drzewami poprawionymi pomiarem. Pomiar jest ważniejszy niż wysokość wpisana na mapie. */
export function zPomiarami(mapa: Mapa, dane: unknown): Mapa {
  const p = dane as Pomiary | null;
  if (p?.format !== 'formula-pitwall/pomiary' || p.wersja !== 1) throw new Error('To nie są pomiary do mapy.');
  return {
    ...mapa,
    warstwy: [...mapa.warstwy, p.warstwa],
    budynki: mapa.budynki
      .filter((b) => p.domy[b.id] || b.nazwa || b.rodzaj || ZNANY.test(b.id))
      .map((b) => {
        const q = p.domy[b.id];
        if (!q) return b;
        const kalenica =
          q.kalenica && q.spad ? { kalenica: { gdzie: q.kalenica, obrot: q.obrot ?? 0, spad: q.spad } } : {};
        return {
          ...{ ...b, wysokosc: q.wysokosc, pewnosc: 'potwierdzone' as const, barwaDachu: q.dach },
          ...{ dach: q.spad ? ('spadzisty' as const) : ('plaski' as const), ...kalenica },
        };
      }),
    ...(p.trawa ? { trawa: p.trawa } : {}),
    ...(p.nawierzchnia ? { nawierzchnia: p.nawierzchnia } : {}),
    ...(p.drzewa.length
      ? {
          drzewa: p.drzewa.map(([a, b]) => [a, b] as const),
          wysokosciDrzew: p.drzewa.map(([, , h]) => h),
        }
      : {}),
  };
}

/** Kształt dachów z państwowych modeli 3D budynków (LoD2): rogi połaci w decymetrach od punktu (e0, n0, z0). */
export interface Dachy {
  readonly format: 'formula-pitwall/dachy';
  readonly wersja: 1;
  readonly warstwa: Warstwa;
  readonly e0: number;
  readonly n0: number;
  readonly z0: number;
  readonly domy: Readonly<Record<string, ReadonlyArray<readonly number[]>>>;
}
/** Dodaje domom prawdziwe połacie. Bez pliku z dachami mapa zostaje bez zmian. */
export function zDachami(mapa: Mapa, dane: unknown): Mapa {
  if (!dane) return mapa;
  const p = dane as Dachy;
  if (p.format !== 'formula-pitwall/dachy' || p.wersja !== 1) throw new Error('To nie są dachy do mapy.');
  const od = [p.e0, p.n0, p.z0];
  return {
    ...mapa,
    warstwy: [...mapa.warstwy, p.warstwa],
    budynki: mapa.budynki.map((b) => {
      const q = p.domy[b.id];
      return q ? { ...b, dach: 'spadzisty' as const, polacie: q.map((r) => r.map((v, i) => od[i % 3]! + v / 10)) } : b;
    }),
  };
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
  const szyny = t['railway'] === 'rail' ? 'kolej' : t['railway'] === 'tram' ? 'tramwaj' : null;
  const klasa = t['highway'] ? klasaDrogi(t['highway']) : szyny;
  if (!klasa || linia.length < 2) return null;
  const rondo = t['junction'] === 'roundabout' || t['junction'] === 'circular';
  const [pasy, szerokosc] = [liczba(t['lanes']), liczba(t['width'])];
  const poziom = Number(
    t['layer'] ?? (t['bridge'] && t['bridge'] !== 'no' ? 1 : t['tunnel'] && t['tunnel'] !== 'no' ? -1 : 0),
  );
  const rower = (s: string): boolean =>
    /^(lane|track)$/.test(t[`cycleway:${s}`] ?? t['cycleway:both'] ?? t['cycleway'] ?? '');
  const rowery = rower('left') ? (rower('right') ? 'obie' : 'lewa') : rower('right') ? 'prawa' : null;
  const strzalki = t['turn:lanes'] ?? t['turn:lanes:forward'];
  const pasyWstecz = liczba(t['lanes:backward']);
  return {
    ...{ id, klasa, linia: linia.map(([a, b]) => [e7(a), e7(b)] as const) },
    ...(t['name'] ? { nazwa: t['name'] } : {}),
    kierunek: t['oneway'] === '-1' ? -1 : t['oneway'] === 'yes' || rondo ? 1 : 0,
    ...(rondo ? { rondo } : {}),
    ...(poziom ? { poziom } : {}),
    ...(pasy ? { pasy } : {}),
    ...(szerokosc ? { szerokosc } : {}),
    ...(t['surface'] ? { nawierzchnia: t['surface'] } : {}),
    ...(pasyWstecz ? { pasyWstecz } : {}),
    ...(rowery ? { rowery } : {}),
    ...(strzalki ? { strzalki } : {}),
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
