/** Ekran startowy: lista projektów i nowy tor z mapy, z pliku albo z odręcznego śladu. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DOBRE_ID, nowyProjekt, zapiszProjekt, type PunktTrasy, type RodzajToru } from '../rdzen/format.ts';
import type { Mapa } from '../rdzen/mapa.ts';
import { e7, type LonLat } from '../rdzen/uklad.ts';
import { polacz, sladGpx, zGeoJson, zGpx, zOverpass } from '../rdzen/wczytaj.ts';
import { api, otworz, pilnuj, zapisz, zmien } from './stan.ts';

interface Wpis {
  readonly id: string;
  readonly nazwa: string;
  readonly miejsce: string;
  readonly warianty: readonly string[];
}
const naId = (t: string): string =>
  t
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const KAFEL = 256;
const naKafle = ([lon, lat]: LonLat, z: number): [number, number] => {
  const n = KAFEL * 2 ** z;
  const f = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan(f)) / Math.PI) / 2) * n];
};
const zKafli = ([x, y]: readonly [number, number], z: number): LonLat => {
  const n = KAFEL * 2 ** z;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
};

/** Mała mapa świata do wskazania obszaru. Pobiera obrazki OpenStreetMap tylko dla oglądanego miejsca. */
function Obszar(p: { srodek: LonLat; zmiana: (s: LonLat) => void; bok: number }): ReactNode {
  const [z, setZ] = useState(13);
  const el = useRef<HTMLDivElement>(null);
  const [wym, setWym] = useState<[number, number]>([600, 380]);
  useEffect(() => {
    const r = new ResizeObserver(([e]) => setWym([e!.contentRect.width, e!.contentRect.height]));
    r.observe(el.current!);
    return () => r.disconnect();
  }, []);
  const [cx, cy] = naKafle(p.srodek, z);
  const [w, h] = wym;
  const kafle: Array<[number, number]> = [];
  for (let x = Math.floor((cx - w / 2) / KAFEL); x * KAFEL < cx + w / 2; x++)
    for (let y = Math.floor((cy - h / 2) / KAFEL); y * KAFEL < cy + h / 2; y++)
      if (y >= 0 && y < 2 ** z) kafle.push([x, y]);
  const naPiksel = (40075016.7 * Math.cos((p.srodek[1] * Math.PI) / 180)) / (KAFEL * 2 ** z);
  const ramka = (p.bok * 1000) / naPiksel;
  const chwyt = useRef<[number, number, number, number] | null>(null);
  return (
    <div
      ref={el}
      className="obszar"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        chwyt.current = [e.clientX, e.clientY, cx, cy];
      }}
      onPointerMove={(e) => {
        const c = chwyt.current;
        if (c) p.zmiana(zKafli([c[2] - e.clientX + c[0], c[3] - e.clientY + c[1]], z));
      }}
      onPointerUp={() => (chwyt.current = null)}
    >
      {kafle.map(([x, y]) => {
        const n = 2 ** z;
        return (
          <img
            key={`${z}/${x}/${y}`}
            src={`https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`}
            alt=""
            draggable={false}
            style={{ left: x * KAFEL - cx + w / 2, top: y * KAFEL - cy + h / 2 }}
          />
        );
      })}
      <span className="ramka" style={{ width: ramka, height: ramka }} />
      <div className="przyblizenie">
        <button type="button" aria-label="Przybliż" onClick={() => setZ(Math.min(18, z + 1))}>
          +
        </button>
        <button type="button" aria-label="Oddal" onClick={() => setZ(Math.max(4, z - 1))}>
          −
        </button>
      </div>
      <small>© autorzy OpenStreetMap</small>
    </div>
  );
}

const dzis = (): string => new Date().toISOString().slice(0, 10);
/** Plik autora: GeoJSON, GPX albo zapisana odpowiedź Overpass. GPX staje się od razu trasą. */
async function zPlikow(pliki: readonly File[]): Promise<{ mapa: Mapa; slad: LonLat[] }> {
  let mapa: Mapa | null = null;
  let slad: LonLat[] = [];
  for (const f of pliki) {
    const t = await f.text();
    let m: Mapa;
    if (/\.gpx$/i.test(f.name) || t.trimStart().startsWith('<')) {
      m = zGpx(t, f.name, dzis());
      slad = sladGpx(t);
    } else {
      const d = JSON.parse(t) as { elements?: unknown };
      m = d.elements
        ? zOverpass(d, { pobrano: dzis(), zrodlo: `OpenStreetMap, plik ${f.name}` })
        : zGeoJson(d, f.name, dzis());
    }
    mapa = mapa ? polacz(mapa, m) : m;
  }
  if (!mapa) throw new Error('Wybierz plik.');
  return { mapa, slad };
}
const srodekMapy = (m: Mapa): LonLat => {
  const p = [...m.drogi.flatMap((d) => d.linia), ...m.budynki.flatMap((b) => b.obrys)];
  if (!p.length) throw new Error('W pliku nie ma żadnych ulic ani budynków.');
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of p) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
  return [e7((x0 + x1) / 2), e7((y0 + y1) / 2)];
};
/** Ślad z GPX jako punkty trasy: tylko tam, gdzie linia wyraźnie skręca. */
function punktySladu(slad: readonly LonLat[]): PunktTrasy[] {
  if (slad.length < 3) return [];
  const k = Math.cos((slad[0]![1] * Math.PI) / 180) * 111320;
  const m = (p: LonLat): [number, number] => [p[0] * k, p[1] * 111320];
  const zostaje = new Set([0, slad.length - 1]);
  const dziel = (a: number, b: number): void => {
    const [[ax, ay], [bx, by]] = [m(slad[a]!), m(slad[b]!)];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    let [d, i] = [3, -1];
    for (let j = a + 1; j < b; j++) {
      const [x, y] = m(slad[j]!);
      const e = l < 5 ? Math.hypot(x - ax, y - ay) : Math.abs(((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / l);
      if (e > d) [d, i] = [e, j];
    }
    if (i < 0) return;
    zostaje.add(i);
    dziel(a, i);
    dziel(i, b);
  };
  dziel(0, slad.length - 1);
  const p = [...zostaje].sort((a, b) => a - b).map((i) => slad[i]!);
  const [a, b] = [m(p[0]!), m(p.at(-1)!)];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 30) p.pop();
  return p.map((gdzie) => ({ gdzie, droga: 'lacznik' }));
}

function NowyTor(): ReactNode {
  const [nazwa, setNazwa] = useState('');
  const [rodzaj, setRodzaj] = useState<RodzajToru>('uliczny');
  const [skad, setSkad] = useState<'mapa' | 'plik'>('mapa');
  const [szukane, setSzukane] = useState('');
  const [wyniki, setWyniki] = useState<ReadonlyArray<{ nazwa: string; gdzie: LonLat }>>([]);
  const [srodek, setSrodek] = useState<LonLat>([19.4, 52.1]);
  const [miejsce, setMiejsce] = useState('');
  const [bok, setBok] = useState(3);
  const [pliki, setPliki] = useState<readonly File[]>([]);
  const id = naId(nazwa);
  const utworz = async (): Promise<void> => {
    if (!DOBRE_ID.test(id)) throw new Error('Wpisz nazwę toru.');
    zmien({ praca: skad === 'mapa' ? 'Pobieram ulice, budynki i wysokości. To może potrwać minutę…' : 'Czytam plik…' });
    let punkty: PunktTrasy[] = [];
    let punkt: LonLat = [e7(srodek[0]), e7(srodek[1])];
    let mapa: Mapa | null = null;
    if (skad === 'plik') {
      const d = await zPlikow(pliki);
      mapa = d.mapa;
      punkt = srodekMapy(mapa);
      punkty = punktySladu(d.slad);
    }
    const czysty = nowyProjekt(id, nazwa.trim(), miejsce, rodzaj, punkt);
    const a = czysty.warianty['A']!;
    const p = punkty.length
      ? { ...czysty, warianty: { A: { ...a, trasa: { ...a.trasa, punkty, zamknieta: punkty.length > 2 } } } }
      : czysty;
    await zapisz(`projekt/${id}`, zapiszProjekt(p), 'POST');
    if (mapa) await zapisz(`zrodla/${id}/mapa.json`, JSON.stringify(mapa));
    else {
      const [dx, dy] = [bok / 2 / (111.32 * Math.cos((punkt[1] * Math.PI) / 180)), bok / 2 / 111.2];
      await zapisz(
        `pobierz/${id}`,
        JSON.stringify({ ramka: [punkt[0] - dx, punkt[1] - dy, punkt[0] + dx, punkt[1] + dy] }),
        'POST',
      );
    }
    await otworz(id);
  };
  return (
    <form
      className="nowy"
      onSubmit={(e) => {
        e.preventDefault();
        pilnuj(utworz());
      }}
    >
      <h2>Nowy tor</h2>
      <div className="pola">
        <label className="pole szerokie">
          <span>Nazwa toru</span>
          <input value={nazwa} placeholder="na przykład GP Gliwic" onChange={(e) => setNazwa(e.target.value)} />
        </label>
        <label className="pole szerokie">
          <span>Rodzaj toru</span>
          <select value={rodzaj} onChange={(e) => setRodzaj(e.target.value as RodzajToru)}>
            <option value="uliczny">uliczny: po istniejących ulicach</option>
            <option value="mieszany">mieszany: ulice i własne odcinki</option>
            <option value="wlasny">własny: dorysowany w całości</option>
          </select>
        </label>
      </div>
      <div className="przelacznik" role="group" aria-label="Skąd wziąć mapę">
        <button type="button" aria-pressed={skad === 'mapa'} onClick={() => setSkad('mapa')}>
          Pobierz mapę miasta
        </button>
        <button type="button" aria-pressed={skad === 'plik'} onClick={() => setSkad('plik')}>
          Mam własny plik
        </button>
      </div>
      {skad === 'mapa' ? (
        <>
          <div className="szukaj">
            <input
              value={szukane}
              aria-label="Miasto albo adres"
              placeholder="Miasto albo adres"
              onChange={(e) => setSzukane(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                pilnuj(api<typeof wyniki>(`szukaj?q=${encodeURIComponent(szukane)}`).then(setWyniki));
              }}
            />
            <button
              type="button"
              onClick={() => pilnuj(api<typeof wyniki>(`szukaj?q=${encodeURIComponent(szukane)}`).then(setWyniki))}
            >
              Szukaj
            </button>
          </div>
          {wyniki.length > 0 && (
            <ul className="wyniki">
              {wyniki.map((w) => (
                <li key={w.nazwa}>
                  <button
                    type="button"
                    onClick={() => {
                      setSrodek(w.gdzie);
                      setMiejsce(w.nazwa.split(',').slice(0, 2).join(','));
                      setWyniki([]);
                    }}
                  >
                    {w.nazwa}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Obszar srodek={srodek} zmiana={setSrodek} bok={bok} />
          <label className="pole szerokie">
            <span>Bok obszaru: {bok} km</span>
            <input
              type="range"
              min={1.5}
              max={8}
              step={0.5}
              value={bok}
              onChange={(e) => setBok(Number(e.target.value))}
            />
          </label>
          <p className="opis">
            Przeciągnij mapę tak, żeby cały tor zmieścił się w czerwonej ramce. Ulice i budynki pochodzą z
            OpenStreetMap, a wysokości w Polsce z Geoportalu. Dane pobierają się raz i zostają w projekcie.
          </p>
        </>
      ) : (
        <>
          <label className="pole szerokie">
            <span>Plik GeoJSON, GPX albo zapis Overpass (JSON)</span>
            <input
              type="file"
              multiple
              accept=".json,.geojson,.gpx"
              onChange={(e) => setPliki([...(e.target.files ?? [])])}
            />
          </label>
          <p className="opis">
            Plik nie opuszcza tego komputera. Ślad GPX od razu staje się trasą. Bez danych o wysokości profil będzie
            płaski i oznaczony jako tymczasowy.
          </p>
        </>
      )}
      <button type="submit" className="mocny" disabled={!id || (skad === 'plik' && !pliki.length)}>
        Utwórz tor
      </button>
    </form>
  );
}

export function Start(): ReactNode {
  const [lista, setLista] = useState<readonly Wpis[]>([]);
  useEffect(() => pilnuj(api<Wpis[]>('projekty').then(setLista)), []);
  return (
    <div className="start">
      <h1>Edytor torów</h1>
      <div className="kolumny">
        <section>
          <h2>Otwórz projekt</h2>
          <ul className="projekty">
            {lista.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => pilnuj(otworz(p.id))}>
                  <b>{p.nazwa}</b>
                  <span>
                    {p.miejsce || p.id},{' '}
                    {p.warianty.length === 1 ? 'jeden wariant' : `warianty: ${p.warianty.join(', ')}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <NowyTor />
      </div>
    </div>
  );
}
