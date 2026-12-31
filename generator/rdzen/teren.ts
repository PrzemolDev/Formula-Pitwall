/** Wysokości w regularnej siatce: gruntu (NMT) albo gruntu razem z dachami i drzewami (NMPT). */
import type { Mapa, BudynekMapy } from './mapa.ts';
import { clamp, lerp, pole, wWielokacie, type Pkt } from './pomoc.ts';
import { doPL1992, type LonLat } from './uklad.ts';

/** Zapis siatki: różnice kolejnych wysokości w decymetrach, spakowane i zapisane jako tekst. Wiersz 0 leży na północy. */
export interface PlikSiatki {
  readonly format: 'formula-pitwall/siatka';
  readonly wersja: 1;
  readonly rodzaj: 'NMT' | 'NMPT';
  readonly zrodlo: string;
  readonly stan: string;
  readonly pobrano: string;
  readonly licencja: string;
  /** Układ PL-1992: wschód i północ środka pierwszego punktu oraz odstęp punktów (m). */
  readonly e0: number;
  readonly n0: number;
  readonly krok: number;
  readonly w: number;
  readonly h: number;
  readonly dane: string;
}
/** W tym miejscu nie ma pomiaru. */
const BRAK = -32768;

export interface Siatka extends Omit<PlikSiatki, 'dane'> {
  /** Decymetry nad poziomem morza. */
  readonly z: Int16Array;
}

const przez = async (b: Uint8Array, s: { readable: ReadableStream; writable: WritableStream }): Promise<Uint8Array> =>
  new Uint8Array(
    await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as ReadableWritablePair)).arrayBuffer(),
  );
export const naTekst = (u: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
  return btoa(s);
};
export const zTekstu = (t: string): Uint8Array => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export async function wczytajSiatke(p: PlikSiatki): Promise<Siatka> {
  if (p.format !== 'formula-pitwall/siatka' || p.wersja !== 1) throw new Error('To nie jest siatka wysokości.');
  const b = await przez(zTekstu(p.dane), new DecompressionStream('gzip'));
  const v = new DataView(b.buffer);
  const z = new Int16Array(p.w * p.h);
  for (let i = 0, s = 0; i < z.length; i++) {
    s = ((s + v.getInt16(i * 2, true)) << 16) >> 16;
    z[i] = s;
  }
  const { dane: _dane, ...opis } = p;
  return { ...opis, z };
}
export async function zapiszSiatke(s: Siatka): Promise<PlikSiatki> {
  const b = new Uint8Array(s.z.length * 2);
  const v = new DataView(b.buffer);
  for (let i = 0; i < s.z.length; i++) v.setInt16(i * 2, s.z[i]! - (i ? s.z[i - 1]! : 0), true);
  const { z: _z, ...opis } = s;
  return { ...opis, dane: naTekst(await przez(b, new CompressionStream('gzip'))) };
}

/** Wysokość (m) w miejscu siatki albo null poza nią i tam, gdzie brakuje pomiaru. */
export function odczyt(s: Siatka, e: number, n: number): number | null {
  const [fx, fy] = [(e - s.e0) / s.krok, (s.n0 - n) / s.krok];
  if (fx < 0 || fy < 0 || fx > s.w - 1 || fy > s.h - 1) return null;
  const [i, j] = [Math.min(s.w - 2, Math.floor(fx)), Math.min(s.h - 2, Math.floor(fy))];
  const q = (a: number, b: number): number => s.z[b * s.w + a]!;
  const r = [q(i, j), q(i + 1, j), q(i, j + 1), q(i + 1, j + 1)];
  if (r.includes(BRAK)) return null;
  return lerp(lerp(r[0]!, r[1]!, fx - i), lerp(r[2]!, r[3]!, fx - i), fy - j) / 10;
}

/** Siatka z pliku ASCII Grid (.asc) z Geoportalu, w układzie PL-1992. */
export function zAsc(
  tekst: string,
  opis: Pick<PlikSiatki, 'rodzaj' | 'zrodlo' | 'stan' | 'pobrano' | 'licencja'>,
): Siatka {
  const pole_ = (k: string): number => Number(new RegExp(`${k}\\s+(-?[\\d.]+)`, 'i').exec(tekst)?.[1] ?? NaN);
  const [w, h, krok, brak] = [pole_('ncols'), pole_('nrows'), pole_('cellsize'), pole_('nodata_value')];
  const rog = Number.isFinite(pole_('xllcorner'));
  const [x, y] = rog
    ? [pole_('xllcorner') + krok / 2, pole_('yllcorner') + krok / 2]
    : [pole_('xllcenter'), pole_('yllcenter')];
  if (![w, h, krok, x, y].every(Number.isFinite)) throw new Error('Plik .asc nie ma pełnego nagłówka.');
  const wiersze = tekst.split(/\r?\n/).filter((l) => /^\s*-?\d/.test(l));
  const v = wiersze.join(' ').trim().split(/\s+/).map(Number);
  if (v.length < w * h) throw new Error('Plik .asc jest niepełny.');
  const z = Int16Array.from({ length: w * h }, (_, i) =>
    v[i] === brak || v[i]! < -100 ? BRAK : Math.round(v[i]! * 10),
  );
  return { format: 'formula-pitwall/siatka', wersja: 1, ...opis, e0: x, n0: y + (h - 1) * krok, krok, w, h, z };
}

/**
 * Siatka z pliku TIFF z liczbami zmiennoprzecinkowymi, takiego, jaki oddaje usługa wysokości Geoportalu.
 * Obsługuje tylko dane bez kompresji, bo innych ta usługa nie wysyła.
 */
export function zTiff(
  b: ArrayBuffer,
  opis: Pick<PlikSiatki, 'rodzaj' | 'zrodlo' | 'stan' | 'pobrano' | 'licencja'>,
  brzeg: readonly [e0: number, n0: number, e1: number, n1: number],
): Siatka {
  const v = new DataView(b);
  const le = v.getUint16(0) === 0x4949;
  const pola = new Map<number, number[]>();
  const p0 = v.getUint32(4, le);
  const SZER: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };
  for (let i = 0; i < v.getUint16(p0, le); i++) {
    const p = p0 + 2 + i * 12;
    const [t, ile] = [v.getUint16(p + 2, le), v.getUint32(p + 4, le)];
    const o = (SZER[t] ?? 1) * ile > 4 ? v.getUint32(p + 8, le) : p + 8;
    if (t === 3 || t === 4)
      pola.set(
        v.getUint16(p, le),
        Array.from({ length: ile }, (_, k) => (t === 3 ? v.getUint16(o + k * 2, le) : v.getUint32(o + k * 4, le))),
      );
  }
  const g = (k: number, d = NaN): number => pola.get(k)?.[0] ?? d;
  const [w, h] = [g(256), g(257)];
  if (g(258) !== 32 || g(339) !== 3 || g(259, 1) !== 1) throw new Error('Plik TIFF nie zawiera wysokości jako liczb.');
  const z = new Int16Array(w * h).fill(BRAK);
  const wpisz = (x: number, y: number, o: number): void => {
    const m = v.getFloat32(o, le);
    if (x < w && y < h && m > -100 && m < 3000) z[y * w + x] = Math.round(m * 10);
  };
  if (pola.has(322)) {
    const [tw, th] = [g(322), g(323)];
    const kol = Math.ceil(w / tw);
    pola.get(324)!.forEach((o, k) => {
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) wpisz((k % kol) * tw + x, Math.floor(k / kol) * th + y, o + (y * tw + x) * 4);
    });
  } else {
    const r = g(278, h);
    pola.get(273)!.forEach((o, k) => {
      for (let y = 0; y < Math.min(r, h - k * r); y++)
        for (let x = 0; x < w; x++) wpisz(x, k * r + y, o + (y * w + x) * 4);
    });
  }
  const krok = (brzeg[2] - brzeg[0]) / w;
  return {
    format: 'formula-pitwall/siatka',
    wersja: 1,
    ...opis,
    e0: brzeg[0] + krok / 2,
    n0: brzeg[3] - krok / 2,
    krok,
    w,
    h,
    z,
  };
}

/**
 * Wysokości domów z modelu pokrycia terenu: dach to górna część pomiarów wewnątrz obrysu, a grunt to dolna część tych
 * dookoła niego. Z rozrzutu pomiarów na dachu wynika, czy jest płaski.
 */
export function zmierzDomy(mapa: Mapa, nmpt: Siatka, nmt: Siatka): Mapa {
  const budynki = mapa.budynki.map((b): BudynekMapy => {
    const w = b.obrys.map((p: LonLat): Pkt => doPL1992(p));
    const [xs, ys] = [w.map((p) => p[0]), w.map((p) => p[1])];
    const krok = Math.max(nmpt.krok, 1);
    const dach: number[] = [];
    const grunt: number[] = [];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if ((x1 - x0) * (y1 - y0) > 250000) return b;
    for (let e = Math.ceil(x0); e <= x1; e += krok)
      for (let n = Math.ceil(y0); n <= y1; n += krok) {
        if (!wWielokacie([e, n], w)) continue;
        const [g, d] = [odczyt(nmt, e, n), odczyt(nmpt, e, n)];
        if (g !== null && d !== null) {
          grunt.push(g);
          dach.push(d);
        }
      }
    if (dach.length < 4) return b;
    const ile = (a: number[], q: number): number =>
      a.sort((s, t) => s - t)[clamp(Math.floor(a.length * q), 0, a.length - 1)]!;
    const h = ile(dach, 0.92) - ile(grunt, 0.5);
    if (h < 2 || h > 150) return b;
    const rozrzut = ile(dach, 0.9) - ile(dach, 0.45);
    const duzy = Math.abs(pole(w)) > 900;
    const { dach: znany } = b;
    return {
      ...b,
      wysokosc: Math.round(h * 10) / 10,
      pewnosc: 'potwierdzone',
      dach: znany ?? (rozrzut > 1.1 && !duzy ? 'spadzisty' : 'plaski'),
    };
  });
  return { ...mapa, budynki };
}
