"""
Pobiera dane źródłowe toru do tory/<id>/zrodla i zapisuje, skąd i kiedy pochodzą.

    python tools/tory/pobierz.py <tor> [nitka] [osm] [mapa] [wysokosci] [satelita]

Wycinki są małe i leżą w repozytorium, więc do zbudowania toru sieć nie jest potrzebna. Ten program uruchamia się tylko
wtedy, gdy trzeba dodać tor albo odświeżyć jego dane.
"""

import datetime
import io
import json
import math
import re
import struct
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
import shapely
from shapely.geometry import shape

from wspolne import Tor, Uklad, suma, zapisz_cechy, zapisz_json, zapisz_siatke

SESJA = requests.Session()
SESJA.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=32, max_retries=4))

# ---------- mapa obiektów: Overture Maps (OpenStreetMap), ODbL ----------
OVERTURE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
WARSTWY = {
    "budynki": ("buildings", "building", ["names", "subtype", "class", "height", "min_height", "num_floors", "level"]),
    "teren": ("base", "land", ["names", "subtype", "class"]),
    "uzytkowanie": ("base", "land_use", ["names", "subtype", "class", "surface"]),
    "woda": ("base", "water", ["names", "subtype", "class", "level"]),
    "urzadzenia": ("base", "infrastructure", ["names", "subtype", "class", "height", "level"]),
    "drogi": ("transportation", "segment", ["names", "subtype", "class", "subclass", "level_rules", "road_flags", "width_rules"]),
}


def kawalek(klucz, od, do):
    for proba in range(5):
        r = SESJA.get(OVERTURE + klucz, headers={"Range": f"bytes={od}-{do}"}, timeout=120)
        if r.status_code == 206:
            return r.content
        time.sleep(1 + proba)
    raise RuntimeError(f"{klucz}: {r.status_code}")


class Zdalny(io.RawIOBase):
    """Plik parquet czytany z serwera po kawałku, bez pobierania całości."""

    def __init__(self, klucz, rozmiar):
        self.klucz, self.rozmiar, self.miejsce = klucz, rozmiar, 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.miejsce

    def seek(self, o, skad=0):
        self.miejsce = o + (0, self.miejsce, self.rozmiar)[skad]
        return self.miejsce

    def read(self, n=-1):
        n = self.rozmiar - self.miejsce if n < 0 else n
        if n == 0:
            return b""
        dane = kawalek(self.klucz, self.miejsce, min(self.rozmiar, self.miejsce + n) - 1)
        self.miejsce += len(dane)
        return dane


def warstwa(wydanie, temat, rodzaj, pola, ramka):
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    spis = SESJA.get(f"{OVERTURE}?list-type=2&prefix=release/{wydanie}/theme={temat}/type={rodzaj}/", timeout=60).text
    pliki = [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>", spis)]
    w, s, e, n = ramka

    def grupy(plik):
        klucz, rozmiar = plik
        dl = struct.unpack("<I", kawalek(klucz, rozmiar - 8, rozmiar - 1)[:4])[0]
        meta = pq.read_metadata(io.BytesIO(b"PAR1" + kawalek(klucz, rozmiar - 8 - dl, rozmiar - 1)))
        nazwy = [meta.schema.column(i).path for i in range(meta.num_columns)]
        nr = [nazwy.index("bbox." + q) for q in ("xmin", "ymin", "xmax", "ymax")]
        trafione = []
        for g in range(meta.num_row_groups):
            a = [meta.row_group(g).column(i).statistics for i in nr]
            if a[0].min <= e and a[2].max >= w and a[1].min <= n and a[3].max >= s:
                trafione.append(g)
        return klucz, rozmiar, trafione

    with ThreadPoolExecutor(16) as pula:
        trafione = [t for t in pula.map(grupy, pliki) if t[2]]

    def czytaj(t):
        klucz, rozmiar, nr = t
        plik = pq.ParquetFile(pa.PythonFile(Zdalny(klucz, rozmiar), "r"), pre_buffer=True)
        wynik = []
        for g in nr:
            tab = plik.read_row_group(g, columns=["id", "geometry", "bbox", *pola])
            b = tab["bbox"].combine_chunks()
            x0, y0, x1, y1 = [pc.struct_field(b, q) for q in ("xmin", "ymin", "xmax", "ymax")]
            maska = pc.and_(
                pc.and_(pc.less_equal(x0, e), pc.greater_equal(x1, w)),
                pc.and_(pc.less_equal(y0, n), pc.greater_equal(y1, s)),
            )
            wynik += tab.filter(maska).drop(["bbox"]).to_pylist()
        return wynik

    with ThreadPoolExecutor(8) as pula:
        wiersze = [r for lista in pula.map(czytaj, trafione) for r in lista]
    pudlo = shapely.box(w, s, e, n)
    cechy = []
    for r in sorted(wiersze, key=lambda r: r["id"]):
        g = shapely.make_valid(shapely.from_wkb(r.pop("geometry")))
        # wielkie obszary przycinamy do wycinka, żeby plik nie niósł całego miasta
        if g.length > 0.05:
            g = g.intersection(pudlo)
        if g.is_empty:
            continue
        g = shapely.set_precision(g, 1e-7)
        nazwa = (r.pop("names", None) or {}).get("primary")
        opis = {k: v for k, v in {**r, "name": nazwa}.items() if v not in (None, [], "")}
        cechy.append({"type": "Feature", "properties": opis, "geometry": json.loads(shapely.to_geojson(g))})
    return cechy


def przy_torze(tor, cechy, metry):
    """W wielkim mieście wycinek ma dziesiątki tysięcy domów, a z toru widać tylko najbliższe."""
    uklad = Uklad(tor.opis)
    nitka = json.loads((tor.zrodla / "nitka.geojson").read_text("utf8"))
    nitka = uklad.ksztalt(shapely.from_geojson(json.dumps(nitka["features"][0]["geometry"])))
    return [c for c in cechy if uklad.ksztalt(shapely.from_geojson(json.dumps(c["geometry"]))).distance(nitka) <= metry]


def mapa(tor, ramka, spis):
    wydanie = tor.opis["zrodla"]["mapa"]["wydanie"]
    for nazwa, (temat, rodzaj, pola) in WARSTWY.items():
        cechy = warstwa(wydanie, temat, rodzaj, pola, ramka)
        if nazwa == "budynki" and "budynki_m" in tor.opis["zrodla"]["mapa"]:
            cechy = przy_torze(tor, cechy, tor.opis["zrodla"]["mapa"]["budynki_m"])
        plik = tor.zrodla / f"{nazwa}.geojson"
        zapisz_cechy(plik, cechy)
        spis[plik.name] = {
            "zrodlo": f"Overture Maps {wydanie}, theme={temat}/type={rodzaj}",
            "licencja": "ODbL-1.0, © OpenStreetMap contributors, Overture Maps Foundation",
            "obiekty": len(cechy),
        }
        print(f"{plik.name}: {len(cechy)} obiektów, {plik.stat().st_size / 1e3:.0f} KB", flush=True)


def okolica(tor, ramka, spis):
    """Lotnisko, które widać z toru, choć leży już poza jego mapą: pasy, płyty, stanowiska i większe budynki."""
    wydanie = tor.opis["zrodla"]["mapa"]["wydanie"]
    ramka = tor.opis["zrodla"]["okolica"]["ramka"]
    pobrane = {n: warstwa(wydanie, *WARSTWY[n], ramka) for n in ("urzadzenia", "budynki")}
    klasy = ("international_airport", "runway", "taxiway", "apron", "airport_gate")
    cechy = [c for c in pobrane["urzadzenia"] if c["properties"].get("class") in klasy]
    teren = shapely.union_all([shape(c["geometry"]).buffer(0) for c in cechy if c["properties"]["class"] == klasy[0]])
    prog = tor.opis["zrodla"]["okolica"].get("najmniej_m2", 400)
    uklad = Uklad(tor.opis)
    for c in pobrane["budynki"]:
        g = shape(c["geometry"])
        if g.intersects(teren) and uklad.ksztalt(g).area > prog:
            cechy.append(c)
    plik = tor.zrodla / "okolica.geojson"
    zapisz_cechy(plik, cechy)
    spis[plik.name] = {
        "zrodlo": f"Overture Maps {wydanie}, theme=base/type=infrastructure i theme=buildings/type=building, tylko lotnisko",
        "licencja": "ODbL-1.0, © OpenStreetMap contributors, Overture Maps Foundation",
        "obiekty": len(cechy),
    }
    print(f"{plik.name}: {len(cechy)} obiektów, {plik.stat().st_size / 1e3:.0f} KB", flush=True)


# ---------- wysokości ----------
def kafle(ramka, z=14):
    """AWS Terrain Tiles (Terrarium): wysokość w metrach w kaflach Web Mercator."""
    from PIL import Image

    n = 2**z
    kx = lambda lon: (lon + 180) / 360 * n
    ky = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    w, s, e, nn = ramka
    x0, x1, y0, y1 = int(kx(w)), int(kx(e)), int(ky(nn)), int(ky(s))
    h = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    zrodla = set()
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            r = SESJA.get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", timeout=60)
            r.raise_for_status()
            p = np.asarray(Image.open(io.BytesIO(r.content)).convert("RGB")).astype(float)
            h[(y - y0) * 256 : (y - y0 + 1) * 256, (x - x0) * 256 : (x - x0 + 1) * 256] = (
                p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768
            )
            zrodla.add(r.headers.get("x-amz-meta-x-imagery-sources", "?"))

    def w_punktach(lon, lat):
        from scipy.ndimage import map_coordinates

        u = ((lon + 180) / 360 * n - x0) * 256 - 0.5
        v = ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n - y0) * 256 - 0.5
        return map_coordinates(h, [v, u], order=1, mode="nearest")

    return w_punktach, sorted({c.strip() for z in zrodla for c in z.split(",")})


def dostawcy(skad):
    """Kafle AWS łączą różne pomiary, a każdy ma własne warunki. Nieznanego nie wolno po cichu dodać."""
    znane = {
        "eudem": "EU-DEM, Unia Europejska, Copernicus",
        "srtm": "SRTM, NASA i USGS, własność publiczna",
        "gmted": "GMTED2010, USGS, własność publiczna",
    }
    nieznane = {s.split("/")[0] for s in skad} - set(znane)
    if nieznane:
        raise SystemExit(f"Sprawdź licencję źródła wysokości: {', '.join(sorted(nieznane))}")
    return ", ".join(znane[k] for k in sorted({s.split("/")[0] for s in skad}))


def glo30(ramka):
    """Copernicus DEM GLO-30: model powierzchni razem z koronami i dachami. Służy do kontroli, nie do budowania."""
    import rasterio
    from rasterio.windows import from_bounds

    w, s, e, n = ramka
    szer, dl = int(math.floor(s)), int(math.floor(w))
    nazwa = f"Copernicus_DSM_COG_10_{'N' if szer >= 0 else 'S'}{abs(szer):02d}_00_{'E' if dl >= 0 else 'W'}{abs(dl):03d}_00_DEM"
    adres = f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{nazwa}/{nazwa}.tif"
    with rasterio.open(adres) as d:
        okno = from_bounds(w - 0.002, s - 0.002, e + 0.002, n + 0.002, d.transform).round_offsets().round_lengths()
        a = d.read(1, window=okno).astype(float)
        t = d.window_transform(okno)

    def w_punktach(lon, lat):
        from scipy.ndimage import map_coordinates

        u, v = ~t * (np.asarray(lon), np.asarray(lat))
        return map_coordinates(a, [v - 0.5, u - 0.5], order=1, mode="nearest")

    return w_punktach, [nazwa]


def wysokosci(tor, ramka, spis):
    """Siatka co krok metrów w układzie toru, w centymetrach."""
    uklad = Uklad(tor.opis)
    krok = tor.opis["zrodla"]["wysokosci"].get("krok", 10)
    x0, z0, x1, z1 = tor.opis["uklad"]["obszar"]
    xs, zs = np.arange(x0, x1 + krok, krok), np.arange(z0, z1 + krok, krok)
    lon, lat = uklad.na_stopnie(*np.meshgrid(xs, zs))
    for nazwa, zrodlo, licencja, rola in (
        ("teren", kafle, "AWS Terrain Tiles; dane: ", "budowanie"),
        ("powierzchnia", glo30, "Copernicus DEM GLO-30, © DLR e.V. 2010-2014 i © Airbus DS 2014-2018, licencja Copernicus", "tylko kontrola"),
    ):
        if f"wysokosci-{nazwa}.png" in tor.opis["zrodla"].get("reczne", []):
            continue  # plik autora z dokładniejszego źródła, opisany w spis.json
        w_punktach, skad = zrodlo(ramka)
        if zrodlo is kafle:
            licencja += dostawcy(skad)
        h = np.round(w_punktach(lon, lat) * 100).astype("<i4")
        plik = tor.zrodla / f"wysokosci-{nazwa}.png"
        zapis = zapisz_siatke(plik, h)
        spis[plik.name] = {"zrodlo": skad, "licencja": licencja, "rola": rola, "krok_m": krok, **zapis}
        print(f"{plik.name}: {h.shape}, od {h.min() / 100:.1f} do {h.max() / 100:.1f} m, {plik.stat().st_size / 1e3:.0f} KB", flush=True)


# ---------- zdjęcie satelitarne: Copernicus Sentinel-2 ----------
def satelita(tor, ramka, spis):
    import rasterio
    from rasterio.warp import Resampling, reproject, transform_bounds
    from rasterio.transform import from_bounds
    from PIL import Image

    scena = tor.opis["zrodla"]["satelita"]["scena"]
    adres = f"https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{scena}"
    x0, z0, x1, z1 = tor.opis["uklad"]["obszar"]
    szer, wys = round((x1 - x0) / 10), round((z1 - z0) / 10)

    def kanal(nazwa):
        with rasterio.open(f"/vsicurl/{adres}/{nazwa}.tif") as d:
            okno = (
                rasterio.windows.from_bounds(*transform_bounds("EPSG:4326", d.crs, *ramka), d.transform)
                .round_offsets()
                .round_lengths()
            )
            o = np.zeros((wys, szer), np.float32)
            reproject(
                d.read(1, window=okno).astype(np.float32),
                o,
                src_transform=d.window_transform(okno),
                src_crs=d.crs,
                dst_transform=from_bounds(*ramka, szer, wys),
                dst_crs="EPSG:4326",
                resampling=Resampling.bilinear,
            )
            return o

    a = np.stack([kanal(n) for n in ("B04", "B03", "B02", "B08")])
    # odbicie światła 0..1 zapisane pierwiastkiem na 8 bitach: ciemne lasy mają dość odcieni, a plik jest mały
    q = np.round(np.sqrt(np.clip(a / 10000, 0, 1)) * 255).astype(np.uint8)
    for nazwa, obraz in (("satelita-kolory", q[:3].transpose(1, 2, 0)), ("satelita-podczerwien", q[3])):
        plik = tor.zrodla / f"{nazwa}.png"
        Image.fromarray(obraz).save(plik, optimize=True)
        spis[plik.name] = {
            "zrodlo": f"Copernicus Sentinel-2 L2A, {scena}",
            "licencja": f"Zawiera zmodyfikowane dane Copernicus Sentinel {scena.split('/')[3]}",
        }
        print(f"{plik.name}: {szer}x{wys}, {plik.stat().st_size / 1e3:.0f} KB", flush=True)


# ---------- wybrane drogi OpenStreetMap: tor, tarki, bariery, wieże ----------
def osm(tor, ramka, spis):
    """Overture nie ma torów wyścigowych, a OpenStreetMap ma. Obiekty wskazują numery dróg w tor.json."""
    from planeta import DROGA, WEZEL, Planeta

    z = tor.opis["zrodla"]["osm"]
    planeta = Planeta(z["wydanie"])
    drogi = planeta.znajdz(DROGA, {*z["nitka"], *z["obiekty"]})
    wezly = planeta.znajdz(WEZEL, {n for d in drogi.values() for n in d["wezly"]})
    pominiete = ("addr:", "phone", "email", "website", "contact:", "source")

    def cecha(i):
        d = drogi[i]
        p = [wezly[n] for n in d["wezly"]]
        pole = d["wezly"][0] == d["wezly"][-1] and (d["opis"].get("area") == "yes" or not {"highway", "barrier"} & set(d["opis"]))
        opis = {k: v for k, v in sorted(d["opis"].items()) if not k.startswith(pominiete)}
        return {
            "type": "Feature",
            "properties": {"id": i, **opis},
            "geometry": {"type": "Polygon", "coordinates": [p]} if pole else {"type": "LineString", "coordinates": p},
        }

    petla = [n for i in z["nitka"] for n in drogi[i]["wezly"][:-1]]
    for a, b in zip(z["nitka"], [*z["nitka"][1:], z["nitka"][0]]):
        if drogi[a]["wezly"][-1] != drogi[b]["wezly"][0]:
            raise SystemExit(f"Droga {b} nie zaczyna się tam, gdzie kończy się {a}")
    opis = {"name": tor.opis["nazwa"], "drogi": z["nitka"], "zakrety": [[drogi[i]["opis"].get("name", ""), len(drogi[i]["wezly"]) - 1] for i in z["nitka"]]}
    linia = {"type": "Feature", "properties": opis, "geometry": {"type": "LineString", "coordinates": [wezly[n] for n in petla]}}
    for nazwa, cechy in ((tor.opis["linia"]["plik"], [linia]), ("osm.geojson", [cecha(i) for i in z["obiekty"]])):
        zapisz_cechy(tor.zrodla / nazwa, cechy)
        spis[nazwa] = {
            "zrodlo": f"OpenStreetMap, planet-{z['wydanie']}.osm.pbf, wybrane drogi według numerów w tor.json",
            "licencja": "ODbL-1.0, © OpenStreetMap contributors",
            "obiekty": len(cechy),
        }
        print(f"{nazwa}: {len(cechy)} obiektów", flush=True)


# ---------- nitka: f1-circuits ----------
def nitka(tor, ramka, spis):
    z = tor.opis["zrodla"]["nitka"]
    r = SESJA.get(f"https://raw.githubusercontent.com/bacinger/f1-circuits/{z['wydanie']}/circuits/{z['plik']}", timeout=60)
    r.raise_for_status()
    plik = tor.zrodla / tor.opis["linia"]["plik"]
    plik.write_bytes(r.content)
    spis[plik.name] = {
        "zrodlo": f"github.com/bacinger/f1-circuits, {z['plik']}, commit {z['wydanie']}",
        "licencja": "MIT, © 2019-2025 Tomislav Bacinger",
    }
    print(f"{plik.name}: {len(r.content) / 1e3:.0f} KB", flush=True)


def main():
    nazwa, *co = sys.argv[1:]
    tor = Tor(nazwa)
    tor.zrodla.mkdir(exist_ok=True)
    x0, z0, x1, z1 = tor.opis["uklad"]["obszar"]
    ramka = Uklad(tor.opis).ramka(x0, z0, x1, z1)
    spis = tor.spis()
    for krok in co or [*(k for k in ("nitka", "osm") if k in tor.opis["zrodla"]), "mapa", *(["okolica"] if "okolica" in tor.opis["zrodla"] else []), "wysokosci", "satelita"]:
        nowe = {}
        {"nitka": nitka, "osm": osm, "mapa": mapa, "okolica": okolica, "wysokosci": wysokosci, "satelita": satelita}[krok](tor, ramka, nowe)
        for plik, wpis in nowe.items():
            wpis["pobrano"] = datetime.date.today().isoformat()
            wpis["sha256"] = suma((tor.zrodla / plik).read_bytes())
            spis[plik] = wpis
    zapisz_json(tor.zrodla / "spis.json", dict(sorted(spis.items())))


main()
