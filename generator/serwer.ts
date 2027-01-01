/**
 * Mały serwer edytora: czyta i zapisuje projekty w folderze tory-wlasne oraz, tylko na kliknięcie autora, pobiera mapę
 * i wysokości z publicznych usług. Działa razem z Vite, wyłącznie na tym komputerze.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import * as dysk from './dysk.ts';
import { DOBRE_ID, wczytajProjekt, zapiszProjekt } from './rdzen/format.ts';
import { wczytajMape, type Mapa } from './rdzen/mapa.ts';
import { zapiszSiatke, zTiff } from './rdzen/teren.ts';
import { doPL1992, type LonLat } from './rdzen/uklad.ts';
import { zapytanieOverpass, zOverpass } from './rdzen/wczytaj.ts';

type Ramka = readonly [w: number, s: number, e: number, n: number];
class Blad extends Error {
  readonly kod: number;
  constructor(kod: number, tekst: string) {
    super(tekst);
    this.kod = kod;
  }
}

/** Usługi publiczne proszą, żeby program się przedstawił. Podaje tylko swoją nazwę, bez danych autora toru. */
const PRZEDSTAW = { 'User-Agent': 'formula-pitwall-generator/1' };
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const NMT = 'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WCS/DigitalTerrainModelFormatTIFF';
const NAJWIEKSZY_PLIK = 64e6;

const dzis = (): string => new Date().toISOString().slice(0, 10);

async function pobierz(url: string, init: RequestInit, sekundy: number): Promise<Response> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(sekundy * 1000) });
    if (!r.ok) throw new Blad(502, `Serwer ${new URL(url).host} odpowiedział kodem ${r.status}.`);
    return r;
  } catch (e) {
    if (e instanceof Blad) throw e;
    throw new Blad(502, `Nie udało się połączyć z ${new URL(url).host}. Sprawdź internet albo wczytaj mapę z pliku.`);
  }
}

async function mapaZOverpass(ramka: Ramka): Promise<Mapa> {
  let ostatni: unknown;
  for (const url of OVERPASS)
    try {
      const r = await pobierz(
        url,
        { method: 'POST', headers: PRZEDSTAW, body: new URLSearchParams({ data: zapytanieOverpass(ramka) }) },
        110,
      );
      const d = (await r.json()) as { osm3s?: { timestamp_osm_base?: string }; remark?: string };
      if (d.remark && /error/i.test(d.remark))
        throw new Blad(502, 'Overpass nie zdążył przygotować mapy. Zmniejsz obszar.');
      return zOverpass(d, { stan: d.osm3s?.timestamp_osm_base?.slice(0, 10) ?? '', pobrano: dzis() });
    } catch (e) {
      ostatni = e;
    }
  throw ostatni;
}

/** Wysokości z Geoportalu dla obszaru w Polsce. Poza nią zwraca null, a tor dostaje płaski, tymczasowy profil. */
async function teren(ramka: Ramka): Promise<string | null> {
  const [w, s, e, n] = ramka;
  if (w < 14 || e > 24.3 || s < 48.9 || n > 55) return null;
  const rogi = (
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
    ] as LonLat[]
  ).map((p) => doPL1992(p));
  const [x0, x1] = [Math.min(...rogi.map((p) => p[0])), Math.max(...rogi.map((p) => p[0]))].map(Math.round) as [
    number,
    number,
  ];
  const [y0, y1] = [Math.min(...rogi.map((p) => p[1])), Math.max(...rogi.map((p) => p[1]))].map(Math.round) as [
    number,
    number,
  ];
  // siatka co 5 m wystarcza na profil ulicy, a plik zostaje mały
  const q = new URLSearchParams([
    ['SERVICE', 'WCS'],
    ['VERSION', '2.0.1'],
    ['REQUEST', 'GetCoverage'],
    ['COVERAGEID', 'DTM_PL-KRON86-NH_TIFF'],
    ['FORMAT', 'image/tiff'],
    ['SUBSET', `x(${x0},${x1})`],
    ['SUBSET', `y(${y0},${y1})`],
    ['SCALEFACTOR', '0.2'],
  ]);
  const r = await pobierz(`${NMT}?${q}`, { headers: PRZEDSTAW }, 60);
  const siatka = zTiff(
    await r.arrayBuffer(),
    {
      ...{ rodzaj: 'NMT', zrodlo: 'GUGiK, numeryczny model terenu (siatka 1 m)', stan: '', pobrano: dzis() },
      licencja: 'dane bez opłat i bez licencji, art. 40a i 40c Prawa geodezyjnego i kartograficznego',
    },
    [x0, y0, x1, y1],
  );
  return JSON.stringify(await zapiszSiatke(siatka));
}

const tresc = async (q: IncomingMessage): Promise<Buffer> => {
  const czesci: Buffer[] = [];
  let ile = 0;
  for await (const c of q) {
    ile += (c as Buffer).length;
    if (ile > NAJWIEKSZY_PLIK) throw new Blad(413, 'Plik jest za duży, granica to 64 MB.');
    czesci.push(c as Buffer);
  }
  return Buffer.concat(czesci);
};
/** Zapis przez plik tymczasowy: przerwane zapisywanie nie niszczy poprzedniej wersji. */
const wpisz = (plik: string, d: string | Uint8Array): void => {
  mkdirSync(join(plik, '..'), { recursive: true });
  writeFileSync(`${plik}.nowy`, d);
  renameSync(`${plik}.nowy`, plik);
};

const PLIK = /^[a-z0-9][a-z0-9._-]*$/i;
const ZRODLA: ReadonlySet<string> = new Set(['mapa.json', 'teren.json', 'pomiary.json', 'dachy.json', 'ronda.json']);
const TYP: Readonly<Record<string, string>> = {
  ...{ json: 'application/json', svg: 'image/svg+xml', md: 'text/markdown; charset=utf-8', png: 'image/png' },
  glb: 'model/gltf-binary',
};

async function obsluz(q: IncomingMessage, url: URL): Promise<{ typ: string; dane: string | Uint8Array }> {
  const json = (d: unknown): { typ: string; dane: string } => ({ typ: 'application/json', dane: JSON.stringify(d) });
  const [co, id = '', nazwa = '', ...reszta] = url.pathname.slice(5).split('/').map(decodeURIComponent);
  const metoda = q.method ?? 'GET';
  if (reszta.length) throw new Blad(404, 'Nie ma takiego adresu.');

  if (co === 'projekty' && metoda === 'GET')
    return json(
      dysk.projekty().map((k) => {
        const p = dysk.projekt(k);
        return { id: k, nazwa: p.nazwa, miejsce: p.miejsce, warianty: Object.keys(p.warianty) };
      }),
    );
  if (co === 'szukaj' && metoda === 'GET') {
    const szukane = url.searchParams.get('q')?.trim().slice(0, 100);
    if (!szukane) throw new Blad(400, 'Wpisz nazwę miejsca.');
    const r = await pobierz(
      `${NOMINATIM}?${new URLSearchParams({ q: szukane, format: 'jsonv2', limit: '6', 'accept-language': 'pl' })}`,
      { headers: PRZEDSTAW },
      15,
    );
    const lista = (await r.json()) as Array<{ display_name: string; lon: string; lat: string }>;
    return json(lista.map((m) => ({ nazwa: m.display_name, gdzie: [Number(m.lon), Number(m.lat)] })));
  }

  if (!DOBRE_ID.test(id)) throw new Blad(400, 'Zły identyfikator projektu.');
  const folder = dysk.folder(id);
  if (co === 'projekt' && !nazwa) {
    const plik = join(folder, 'projekt.json');
    if (metoda === 'GET') {
      if (!existsSync(plik)) throw new Blad(404, 'Nie ma takiego projektu.');
      return json(dysk.projekt(id));
    }
    if (metoda === 'PUT' || metoda === 'POST') {
      if (metoda === 'POST' && existsSync(plik)) throw new Blad(409, 'Projekt o tej nazwie już jest. Wybierz inną.');
      const p = wczytajProjekt(JSON.parse((await tresc(q)).toString('utf8')));
      if (p.id !== id) throw new Blad(400, 'Identyfikator w projekcie nie zgadza się z adresem.');
      wpisz(plik, zapiszProjekt(p));
      return json({ zapisano: true });
    }
  }
  if (co === 'pobierz' && metoda === 'POST') {
    const { ramka } = JSON.parse((await tresc(q)).toString('utf8')) as { ramka: Ramka };
    if (!Array.isArray(ramka) || ramka.length !== 4 || !ramka.every(Number.isFinite))
      throw new Blad(400, 'Zły obszar.');
    if (ramka[2] - ramka[0] > 0.13 || ramka[3] - ramka[1] > 0.09)
      throw new Blad(400, 'Obszar jest za duży. Przybliż mapę, wystarczy kilka kilometrów.');
    const mapa = await mapaZOverpass(ramka);
    if (!mapa.drogi.length) throw new Blad(422, 'W tym miejscu mapa nie ma żadnych ulic.');
    let uwaga: string | null = null;
    const wysokosci = await teren(ramka).catch((e: unknown) => {
      uwaga = e instanceof Error ? e.message : String(e);
      return null;
    });
    wpisz(join(folder, 'zrodla', 'mapa.json'), JSON.stringify(mapa));
    if (wysokosci) wpisz(join(folder, 'zrodla', 'teren.json'), wysokosci);
    return json({ drogi: mapa.drogi.length, budynki: mapa.budynki.length, teren: !!wysokosci, uwaga });
  }
  if (!PLIK.test(nazwa)) throw new Blad(400, 'Zła nazwa pliku.');
  const dozwolone =
    (co === 'zrodla' && ZRODLA.has(nazwa)) ||
    (co === 'modele' && nazwa.endsWith('.glb')) ||
    (co === 'wynik' && /\.(json|svg|png|md)$/.test(nazwa));
  if (!dozwolone) throw new Blad(404, 'Nie ma takiego adresu.');
  const plik = join(folder, co, nazwa);
  if (metoda === 'GET') {
    if (!existsSync(plik)) throw new Blad(404, 'Nie ma takiego pliku.');
    return { typ: TYP[nazwa.split('.').at(-1)!] ?? 'application/octet-stream', dane: readFileSync(plik) };
  }
  if (metoda !== 'PUT') throw new Blad(405, 'Tego adresu nie da się tak użyć.');
  const d = await tresc(q);
  if (co === 'zrodla' && nazwa === 'mapa.json') wczytajMape(JSON.parse(d.toString('utf8')));
  if (co === 'modele' && d.subarray(0, 4).toString('latin1') !== 'glTF') throw new Blad(400, 'To nie jest plik GLB.');
  wpisz(plik, d);
  return json({ zapisano: true });
}

/** Zapisywać może tylko strona edytora otwarta z tego komputera, a nie inna karta przeglądarki. */
function swoj(q: IncomingMessage): boolean {
  const host = q.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false;
  if (q.method === 'GET') return q.headers['sec-fetch-site'] !== 'cross-site';
  return q.headers.origin === `http://${host}`;
}

/** Odpowiada na adresy /api/. Zwraca false, gdy adres należy do kogoś innego. */
export function api(q: IncomingMessage, r: ServerResponse): boolean {
  const url = new URL(q.url ?? '/', 'http://127.0.0.1');
  if (!url.pathname.startsWith('/api/')) return false;
  const odpowiedz = (kod: number, typ: string, d: string | Uint8Array): void => {
    r.writeHead(kod, { 'Content-Type': typ, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    r.end(d);
  };
  if (!swoj(q)) {
    odpowiedz(403, 'application/json', '{"blad":"Ten adres działa tylko dla edytora."}');
    return true;
  }
  obsluz(q, url).then(
    ({ typ, dane }) => odpowiedz(200, typ, dane),
    (e: unknown) => {
      const tekst = e instanceof Error ? e.message : String(e);
      odpowiedz(e instanceof Blad ? e.kod : 400, 'application/json', JSON.stringify({ blad: tekst }));
    },
  );
  return true;
}

export const serwerEdytora = (): Plugin => ({
  name: 'formula-pitwall-edytor',
  configureServer(serwer) {
    serwer.middlewares.use((q: IncomingMessage, r: ServerResponse, dalej: () => void) => {
      if (!api(q, r)) dalej();
    });
  },
});
