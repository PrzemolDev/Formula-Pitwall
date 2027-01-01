/**
 * Mapa projektu z danych Overture Maps (OpenStreetMap w wygodniejszej postaci), pobranych wcześniej do folderu:
 * drogi, budynki, teren, uzytkowanie, woda i urzadzenia w plikach JSON. Dzięki temu projekt da się założyć także tam,
 * gdzie serwery OpenStreetMap są niedostępne.
 *
 *   npm run generator:cli -- overture <folder> <id projektu> <zachód,południe,wschód,północ> [opisy.json]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { budynekZOpisu, drogaZOpisu, klasaObszaru, PUSTA_MAPA, type Mapa, type Opis } from '../rdzen/mapa.ts';
import { e7, type LonLat } from '../rdzen/uklad.ts';
import { OSM, przeszkoda, urzadzenie } from '../rdzen/wczytaj.ts';

interface Cecha {
  readonly properties: Record<string, unknown> & {
    readonly id: string;
    readonly class?: string;
    readonly subtype?: string;
    readonly name?: string;
    readonly sources?: ReadonlyArray<{
      readonly record_id?: string | null;
      readonly between?: readonly number[] | null;
    }> | null;
    readonly width_rules?: ReadonlyArray<{ readonly value?: number }> | null;
    readonly road_flags?: ReadonlyArray<{
      readonly values?: readonly string[];
      readonly between?: readonly number[] | null;
    }> | null;
    readonly level_rules?: ReadonlyArray<{
      readonly value?: number;
      readonly between?: readonly number[] | null;
    }> | null;
    readonly access_restrictions?: ReadonlyArray<{
      readonly access_type?: string;
      readonly when?: { readonly heading?: string | null; readonly mode?: unknown } | null;
    }> | null;
  };
  readonly geometry: { readonly type: string; readonly coordinates: unknown };
}
type Ramka = readonly [number, number, number, number];

/** Dzieli linię na kawałki o różnym poziomie: [początek, koniec, poziom], w ułamkach długości. */
function podziel(
  l: readonly LonLat[],
  zakresy: ReadonlyArray<readonly [number, number, number]>,
  zwykly: number,
): Array<[LonLat[], number]> {
  if (!zakresy.length) return [[[...l], zwykly]];
  const S = [0];
  const skala = Math.cos((l[0]![1] * Math.PI) / 180);
  for (let i = 1; i < l.length; i++)
    S.push(S[i - 1]! + Math.hypot((l[i]![0] - l[i - 1]![0]) * skala, l[i]![1] - l[i - 1]![1]));
  const poziom = (i: number): number => {
    const t = (S[i]! + S[i + 1]!) / 2 / S.at(-1)!;
    return zakresy.find(([a, b]) => t >= a && t <= b)?.[2] ?? zwykly;
  };
  const out: Array<[LonLat[], number]> = [];
  for (let i = 0; i < l.length - 1; i++) {
    const w = out.at(-1);
    if (w && w[1] === poziom(i)) w[0].push(l[i + 1]!);
    else out.push([[l[i]!, l[i + 1]!], poziom(i)]);
  }
  return out;
}

export function zOverture(
  folder: string,
  [w, s, e, n]: Ramka,
  opisy: string | undefined,
  stan: string,
  pobrano: string,
): Mapa {
  const plik = (nazwa: string): Cecha[] => {
    const p = join(folder, `${nazwa}.json`);
    return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Cecha[]) : [];
  };
  const tagi = opisy ? (JSON.parse(readFileSync(opisy, 'utf8')) as Record<string, { opis: Opis }>) : {};
  const linia = (c: unknown): LonLat[] => (c as number[][]).map(([a, b]) => [e7(a!), e7(b!)]);
  const widac = (l: readonly LonLat[]): boolean => l.some(([a, b]) => a >= w && a <= e && b >= s && b <= n);
  const numer = (c: Cecha): string | undefined =>
    c.properties.sources?.map((z) => /^w\d+/.exec(z.record_id ?? '')?.[0]).find(Boolean);
  const zrodla = (c: Cecha): string => numer(c) ?? c.properties.id.slice(0, 13);

  const drogi = plik('drogi').flatMap((c) => {
    if (c.geometry.type !== 'LineString') return [];
    const l = linia(c.geometry.coordinates);
    if (!widac(l)) return [];
    const {
      class: klasa = '',
      subtype,
      name,
      road_flags,
      level_rules,
      access_restrictions,
      width_rules,
    } = c.properties;
    const id = zrodla(c);
    const t = tagi[id.slice(1)]?.opis ?? {};
    // flaga z zakresem dotyczy tylko kawałka linii, a ten ma już swój poziom: reszta ulicy nie jest mostem
    const flagi = new Set((road_flags ?? []).filter((f) => !f.between).flatMap((f) => f.values ?? []));
    const zakaz = (access_restrictions ?? [])
      .filter((r) => r.access_type === 'denied' && r.when?.heading)
      .map((r) => r.when!.heading);
    const zwykly = level_rules?.find((r) => !r.between)?.value ?? 0;
    const poziomy = podziel(
      l,
      (level_rules ?? []).flatMap((r) => (r.between ? [[r.between[0]!, r.between[1]!, r.value ?? 0] as const] : [])),
      zwykly,
    );
    return poziomy.flatMap(([kawalek, poziom], k) => {
      const d = drogaZOpisu(`${id}${k ? `-${k}` : ''}`, kawalek, {
        ...t,
        ...(width_rules?.[0]?.value ? { width: String(width_rules[0].value) } : {}),
        ...(subtype === 'rail'
          ? { railway: klasa === 'tram' ? 'tram' : 'rail', highway: undefined }
          : { highway: t['highway'] ?? (klasa === 'unknown' ? 'service' : klasa) }),
        name: name ?? t['name'],
        // Overture nie mówi wprost, co jest rondem, ale w opisach zostaje nazwa i jeden kierunek
        junction:
          t['junction'] ?? (/^rondo /i.test(name ?? '') && zakaz.includes('backward') ? 'roundabout' : undefined),
        // w Overture jeden odcinek bywa zlepkiem kilku linii, więc kierunek bierzemy z niego, a nie z opisu pierwszej z nich
        oneway: zakaz.includes('backward') ? 'yes' : zakaz.includes('forward') ? '-1' : undefined,
        ...(poziom
          ? { layer: String(poziom) }
          : {
              layer: undefined,
              bridge: flagi.has('is_bridge') ? 'yes' : undefined,
              tunnel: flagi.has('is_tunnel') ? 'yes' : undefined,
            }),
      });
      return d ? [d] : [];
    });
  });
  const budynki = plik('budynki').flatMap((c) => {
    const { geometry: g, properties: p } = c;
    const pola = (g.type === 'Polygon' ? [g.coordinates] : (g.coordinates as unknown[])) as unknown[][];
    return pola.flatMap((r, k) => {
      const [obrys, ...otwory] = r.map(linia);
      if (!widac(obrys!)) return [];
      const opis: Opis = {
        building: (p.class as string | undefined) ?? 'yes',
        name: p.name,
        height: p['height'] ? String(p['height']) : undefined,
        'building:levels': p['num_floors'] ? String(p['num_floors']) : undefined,
        'roof:shape': p['roof_shape'] as string | undefined,
      };
      const b = budynekZOpisu(
        `${zrodla(c)}${k ? `-${k}` : ''}`,
        obrys!.slice(0, -1),
        opis,
        otwory.map((o) => o.slice(0, -1)),
      );
      return b ? [b] : [];
    });
  });
  const KLASY: Readonly<Record<string, Opis>> = {
    ...{
      forest: { landuse: 'forest' },
      wood: { natural: 'wood' },
      parking: { amenity: 'parking' },
      railway: { landuse: 'railway' },
    },
    ...{ pedestrian: { place: 'square' }, plaza: { place: 'square' }, grassland: { landuse: 'grass' } },
  };
  const obszary = [...plik('uzytkowanie'), ...plik('teren'), ...plik('woda'), ...plik('urzadzenia')].flatMap((c) => {
    const { geometry: g, properties: p } = c;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return [];
    const k = p.class ?? '';
    const woda = ['water', 'river', 'pond', 'basin'].includes(k);
    const klasa = klasaObszaru(woda ? { natural: 'water' } : (KLASY[k] ?? { landuse: k, leisure: k, natural: k }));
    if (!klasa) return [];
    const pola = (g.type === 'Polygon' ? [g.coordinates] : (g.coordinates as unknown[])) as unknown[][];
    return pola
      .map((r) => ({ klasa, obrys: linia(r[0]).slice(0, -1), ...(p.name ? { nazwa: p.name } : {}) }))
      .filter((o) => widac(o.obrys));
  });
  const punkty = (nazwa: string): Array<[Cecha, LonLat]> =>
    plik(nazwa)
      .flatMap((c) =>
        c.geometry.type === 'Point' ? [[c, linia([c.geometry.coordinates])[0]!] as [Cecha, LonLat]] : [],
      )
      .filter(([, p]) => widac([p]));
  const drzewa = punkty('teren')
    .filter(([c]) => c.properties.class === 'tree')
    .map(([, p]) => p);
  const przeszkody = punkty('urzadzenia').flatMap(([c, gdzie]) => {
    const k = c.properties.class ?? '';
    const rodzaj = przeszkoda({ barrier: k, amenity: k, historic: k, tourism: k });
    return rodzaj ? [{ rodzaj, gdzie, ...(c.properties.name ? { nazwa: c.properties.name } : {}) }] : [];
  });
  const urzadzenia = plik('urzadzenia').flatMap((c) => {
    const { type, coordinates } = c.geometry;
    if (type !== 'Point' && type !== 'LineString') return [];
    const l = linia(type === 'Point' ? [coordinates] : coordinates);
    const u = widac(l) ? urzadzenie(c.properties.class, l) : null;
    return u ? [u] : [];
  });
  return {
    ...PUSTA_MAPA,
    warstwy: [{ ...OSM, zrodlo: 'OpenStreetMap w wydaniu Overture Maps', stan, pobrano }],
    ...{ drogi, budynki, obszary, drzewa, przeszkody, urzadzenia },
  };
}
