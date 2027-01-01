/** Zamiana danych z zewnątrz na mapę projektu: Overpass (OpenStreetMap), GeoJSON i ślad GPX. */
import type { Pewnosc } from './format.ts';
import {
  budynekZOpisu,
  drogaZOpisu,
  klasaObszaru,
  PUSTA_MAPA,
  type BudynekMapy,
  type DrogaMapy,
  type Mapa,
  type ObszarMapy,
  type Opis,
  type PrzeszkodaMapy,
  type RodzajUrzadzenia,
  type UrzadzenieMapy,
  type Warstwa,
} from './mapa.ts';
import { e7, type LonLat } from './uklad.ts';

interface Element {
  readonly type: string;
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  readonly tags?: Opis;
  readonly geometry?: ReadonlyArray<{ readonly lat: number; readonly lon: number } | null>;
  readonly members?: ReadonlyArray<{ readonly role: string; readonly geometry?: Element['geometry'] }>;
}
const PRZESZKODY: Readonly<Record<string, string>> = {
  ...{ bollard: 'słupek', gate: 'brama', lift_gate: 'szlaban', block: 'blokada', planter: 'donica' },
  ...{ fountain: 'fontanna', monument: 'pomnik', memorial: 'pomnik', statue: 'pomnik', artwork: 'rzeźba' },
};
export const przeszkoda = (t: Opis): string | null =>
  [t['barrier'], t['amenity'], t['historic'], t['tourism']].map((v) => (v ? PRZESZKODY[v] : undefined)).find(Boolean) ??
  null;

const URZADZENIA: Readonly<Record<string, RodzajUrzadzenia>> = {
  ...{ street_lamp: 'latarnia', crossing: 'przejscie', bus_stop: 'przystanek', traffic_signals: 'sygnalizacja' },
  ...{ bench: 'lawka', waste_basket: 'kosz', bollard: 'slupek', fire_hydrant: 'hydrant', give_way: 'ustap' },
  ...{ stop: 'stop', catenary_mast: 'trakcja', fence: 'ogrodzenie', hedge: 'zywoplot', wall: 'mur' },
  ...{ retaining_wall: 'mur', guard_rail: 'ogrodzenie' },
};
const LINIOWE: ReadonlySet<RodzajUrzadzenia> = new Set(['ogrodzenie', 'zywoplot', 'mur']);
/** Latarnia, przystanek, płot i podobne rzeczy z nazwy klasy OpenStreetMap. Płoty muszą być liniami, reszta punktami. */
export function urzadzenie(klasa: string | undefined, linia: readonly LonLat[]): UrzadzenieMapy | null {
  const rodzaj = klasa ? URZADZENIA[klasa] : undefined;
  return rodzaj && LINIOWE.has(rodzaj) === linia.length > 1 ? { rodzaj, linia } : null;
}

/** Zapytanie do Overpass o wszystko, czego potrzebuje generator, w prostokącie: zachód, południe, wschód, północ. */
export const zapytanieOverpass = ([w, s, e, n]: readonly [number, number, number, number]): string => {
  const b = `(${s},${w},${n},${e})`;
  return `[out:json][timeout:90];(way["highway"]${b};way["railway"~"^(rail|tram)$"]${b};way["building"]${b};relation["building"]${b};way["natural"~"water|wood|scrub"]${b};way["landuse"]${b};way["leisure"~"park|garden|pitch|playground"]${b};way["amenity"="parking"]${b};way["place"="square"]${b};node["natural"="tree"]${b};node["barrier"]${b};node["historic"]${b};node["amenity"~"fountain|bench|waste_basket"]${b};node["highway"~"street_lamp|crossing|bus_stop|traffic_signals|give_way|stop"]${b};node["power"="catenary_mast"]${b};node["emergency"="fire_hydrant"]${b};way["barrier"]${b};);out tags geom;`;
};

const para = (g: Element['geometry']): LonLat[] =>
  (g ?? []).flatMap((p) => (p ? [[e7(p.lon), e7(p.lat)] as const] : []));

export function zOverpass(dane: unknown, warstwa: Partial<Warstwa> = {}): Mapa {
  const elementy = (dane as { elements?: readonly Element[] } | null)?.elements;
  if (!elementy) throw new Error('To nie jest odpowiedź Overpass: brakuje listy „elements”.');
  const [drogi, budynki, obszary, drzewa, przeszkody]: [
    DrogaMapy[],
    BudynekMapy[],
    ObszarMapy[],
    LonLat[],
    PrzeszkodaMapy[],
  ] = [[], [], [], [], []];
  const urzadzenia: UrzadzenieMapy[] = [];
  const rzecz = (t: Opis, linia: readonly LonLat[]): void => {
    const u = [t['highway'], t['barrier'], t['amenity'], t['power'], t['emergency']]
      .map((k) => urzadzenie(k, linia))
      .find(Boolean);
    if (u) urzadzenia.push(u);
  };
  for (const e of elementy) {
    const t = e.tags ?? {};
    if (e.type === 'node') {
      const gdzie: LonLat = [e7(e.lon!), e7(e.lat!)];
      if (t['natural'] === 'tree') drzewa.push(gdzie);
      rzecz(t, [gdzie]);
      const p = przeszkoda(t);
      if (p) przeszkody.push({ rodzaj: p, gdzie, ...(t['name'] ? { nazwa: t['name'] } : {}) });
      continue;
    }
    if (e.type === 'relation') {
      const otwory = (e.members ?? []).filter((m) => m.role === 'inner').map((m) => para(m.geometry));
      for (const m of e.members ?? []) {
        const b = m.role === 'outer' ? budynekZOpisu(`r${e.id}`, para(m.geometry), t, otwory) : null;
        if (b) budynki.push(b);
      }
      continue;
    }
    const linia = para(e.geometry);
    const d = drogaZOpisu(`w${e.id}`, linia, t);
    if (d) drogi.push(d);
    else rzecz(t, linia);
    const b = budynekZOpisu(`w${e.id}`, linia, t);
    if (b) budynki.push(b);
    const klasa = b ? null : klasaObszaru(t);
    if (klasa && linia.length > 3) obszary.push({ klasa, obrys: linia, ...(t['name'] ? { nazwa: t['name'] } : {}) });
  }
  return { ...PUSTA_MAPA, warstwy: [{ ...OSM, ...warstwa }], drogi, budynki, obszary, drzewa, przeszkody, urzadzenia };
}
export const OSM: Warstwa = {
  nazwa: 'ulice, budynki, zieleń i woda',
  zrodlo: 'OpenStreetMap',
  ...{ stan: '', pobrano: '', licencja: 'ODbL 1.0, © autorzy OpenStreetMap' },
  dokladnosc: 'zwykle 1-3 m; szerokości jezdni i wysokości domów tylko tam, gdzie ktoś je wpisał',
  pewnosc: 'potwierdzone' as Pewnosc,
};

interface Ksztalt {
  readonly type: string;
  readonly coordinates: unknown;
}
/** GeoJSON z ulicami albo samą linią. Opisy mogą być takie jak w OpenStreetMap; linia bez opisu staje się zwykłą ulicą. */
export function zGeoJson(dane: unknown, plik: string, dzis: string): Mapa {
  const g = dane as {
    type?: string;
    features?: ReadonlyArray<{ geometry?: Ksztalt; properties?: Record<string, unknown> | null }>;
  } & Partial<Ksztalt>;
  const cechy =
    g.type === 'FeatureCollection'
      ? (g.features ?? [])
      : g.type === 'Feature'
        ? [g as { geometry?: Ksztalt }]
        : g.coordinates
          ? [{ geometry: g as Ksztalt }]
          : null;
  if (!cechy) throw new Error('To nie jest plik GeoJSON.');
  const [drogi, budynki, obszary, drzewa]: [DrogaMapy[], BudynekMapy[], ObszarMapy[], LonLat[]] = [[], [], [], []];
  const punkty = (v: unknown): LonLat[] => (v as number[][]).map(([a, b]) => [e7(a!), e7(b!)]);
  cechy.forEach((c, i) => {
    const { geometry } = c;
    if (!geometry) return;
    const wlasne = ('properties' in c ? (c.properties as Record<string, unknown> | null) : null) ?? {};
    const t: Record<string, string> = Object.fromEntries(
      Object.entries(wlasne)
        .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
        .map(([k, v]) => [k, String(v)]),
    );
    const linie =
      geometry.type === 'LineString'
        ? [geometry.coordinates]
        : geometry.type === 'MultiLineString'
          ? (geometry.coordinates as unknown[])
          : [];
    linie.forEach((l, k) => {
      const d = drogaZOpisu(
        `g${i}${k ? `-${k}` : ''}`,
        punkty(l),
        t['highway'] || t['railway'] ? t : { ...t, highway: 'residential' },
      );
      if (d) drogi.push(d);
    });
    const pola =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? (geometry.coordinates as unknown[])
          : [];
    pola.forEach((p, k) => {
      const [obrys, ...otwory] = (p as unknown[]).map(punkty);
      const b = budynekZOpisu(`g${i}${k ? `-${k}` : ''}`, obrys!, t, otwory);
      if (b) return void budynki.push(b);
      const klasa = klasaObszaru(t);
      if (klasa) obszary.push({ klasa, obrys: obrys!, ...(t['name'] ? { nazwa: t['name'] } : {}) });
    });
    if (geometry.type === 'Point' && t['natural'] === 'tree') drzewa.push(punkty([geometry.coordinates])[0]!);
  });
  return { ...PUSTA_MAPA, warstwy: [wlasnyPlik(plik, dzis)], drogi, budynki, obszary, drzewa };
}
const wlasnyPlik = (plik: string, dzis: string): Warstwa => ({
  ...{ nazwa: 'plik wczytany przez autora', zrodlo: plik, stan: 'nieznany', pobrano: dzis },
  ...{ licencja: 'do ustalenia przez autora', dokladnosc: 'nieznana', pewnosc: 'oszacowane' },
});

/** Punkty śladu albo trasy z pliku GPX, w kolejności jazdy. Wystarczy prosty odczyt znaczników, bez parsera XML. */
export function sladGpx(tekst: string): LonLat[] {
  const punkty = (znacznik: string): LonLat[] =>
    [...tekst.matchAll(new RegExp(`<${znacznik}\\b([^>]*)>`, 'g'))].flatMap(([, atrybuty]) => {
      const [lat, lon] = ['lat', 'lon'].map((k) =>
        Number(new RegExp(`\\b${k}\\s*=\\s*["']([^"']+)["']`).exec(atrybuty!)?.[1] ?? NaN),
      );
      return Number.isFinite(lat) && Number.isFinite(lon) ? [[e7(lon!), e7(lat!)] as const] : [];
    });
  const slad = punkty('trkpt');
  const out = slad.length ? slad : punkty('rtept');
  if (out.length < 2) throw new Error('W pliku GPX nie ma śladu ani trasy.');
  return out;
}
export const zGpx = (tekst: string, plik: string, dzis: string): Mapa => ({
  ...PUSTA_MAPA,
  warstwy: [wlasnyPlik(plik, dzis)],
  drogi: [{ id: 'gpx', nazwa: 'ślad GPX', klasa: 'osiedlowa', kierunek: 0, linia: sladGpx(tekst) }],
});

/** Dokłada do mapy drugą, na przykład własny plik do danych z OpenStreetMap. */
export const polacz = (a: Mapa, b: Mapa): Mapa => ({
  ...a,
  warstwy: [...a.warstwy, ...b.warstwy],
  drogi: [...a.drogi, ...b.drogi.map((d) => ({ ...d, id: `${d.id}+` }))],
  budynki: [...a.budynki, ...b.budynki],
  obszary: [...a.obszary, ...b.obszary],
  drzewa: [...a.drzewa, ...b.drzewa],
  przeszkody: [...a.przeszkody, ...b.przeszkody],
});
