"""Wspólne części narzędzi do budowania torów: konfiguracja, układ współrzędnych, zapis i odczyt źródeł."""

import hashlib
import json
import math
from pathlib import Path

import numpy as np
import shapely
from PIL import Image

KATALOG = Path(__file__).resolve().parents[2]
# długość stopnia szerokości geograficznej w metrach, ta sama co w src/sim/track.ts
STOPIEN = 111195.0


def stopnie_wgs84(lat):
    """Prawdziwa długość stopnia (na wschód i na północ) na elipsoidzie WGS84. Kula myli się o 0,2-0,4%."""
    f = math.radians(lat)
    return (
        111412.84 * math.cos(f) - 93.5 * math.cos(3 * f) + 0.118 * math.cos(5 * f),
        111132.92 - 559.82 * math.cos(2 * f) + 1.175 * math.cos(4 * f),
    )


class Tor:
    """Folder tory/<id> albo dowolny inny folder z plikiem tor.json."""

    def __init__(self, nazwa):
        folder = Path(nazwa)
        self.folder = folder if (folder / "tor.json").exists() else KATALOG / "tory" / nazwa
        plik = self.folder / "tor.json"
        if not plik.exists():
            raise SystemExit(f"Nie ma opisu toru: {plik}")
        self.opis = json.loads(plik.read_text("utf8"))
        self.id = self.opis["id"]
        self.zrodla = self.folder / "zrodla"
        poprawki = self.folder / "poprawki.json"
        self.poprawki = json.loads(poprawki.read_text("utf8")) if poprawki.exists() else {}

    def spis(self):
        plik = self.zrodla / "spis.json"
        return json.loads(plik.read_text("utf8")) if plik.exists() else {}


class Uklad:
    """Metry od środka toru: x na wschód, z na południe. Środek i skala są te same co w grze."""

    def __init__(self, opis):
        u = opis["uklad"]
        self.lon, self.lat = u["srodek"]
        self.skala = u.get("skala", 1.0)
        kula = (STOPIEN * math.cos(math.radians(self.lat)), STOPIEN)
        # nowe tory mają "elipsoida": true i leżą w prawdziwych metrach; starsze zostają przy kuli, tak jak ich nitka
        self.kx, self.ky = (k * self.skala for k in (stopnie_wgs84(self.lat) if u.get("elipsoida") else kula))

    def na_metry(self, punkty):
        a = np.asarray(punkty, float)
        return np.c_[(a[..., 0] - self.lon) * self.kx, -(a[..., 1] - self.lat) * self.ky]

    def na_stopnie(self, x, z):
        return self.lon + np.asarray(x, float) / self.kx, self.lat - np.asarray(z, float) / self.ky

    def ksztalt(self, geometria):
        return shapely.transform(geometria, self.na_metry)

    def ramka(self, x0, z0, x1, z1):
        """Prostokąt w metrach jako [zachód, południe, wschód, północ] w stopniach."""
        (w, e), (n, s) = self.na_stopnie([x0, x1], [z0, z1])
        return [float(w), float(s), float(e), float(n)]


def suma(dane):
    return hashlib.sha256(dane).hexdigest()


def zapisz_cechy(plik, cechy):
    """GeoJSON z jednym obiektem w wierszu: da się go czytać, przeszukać i porównać z poprzednią wersją."""
    wiersze = (json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cechy)
    Path(plik).write_text('{"type":"FeatureCollection","features":[\n' + ",\n".join(wiersze) + "\n]}\n", "utf8")


def czytaj_cechy(plik):
    plik = Path(plik)
    return json.loads(plik.read_text("utf8"))["features"] if plik.exists() else []


def zapisz_siatke(plik, cm):
    """Siatka wysokości jako szary obraz 16-bitowy. Zwraca opis potrzebny do odczytu: zero i krok w centymetrach."""
    zero = int(cm.min())
    krok = max(1, math.ceil((int(cm.max()) - zero) / 65535))
    Image.fromarray(np.round((cm - zero) / krok).astype(np.uint16)).save(plik, optimize=True)
    return {"zero_cm": zero, "wartosc_cm": krok}


def czytaj_siatke(plik, opis):
    """Wysokości w metrach."""
    return (np.asarray(Image.open(plik)).astype(float) * opis["wartosc_cm"] + opis["zero_cm"]) / 100


def zapisz_json(plik, dane):
    Path(plik).write_text(json.dumps(dane, ensure_ascii=False, indent=2) + "\n", "utf8")


def wielokaty(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [q for h in getattr(g, "geoms", []) for q in wielokaty(h)]


def linie(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type in ("LineString", "LinearRing"):
        return [g]
    return [q for h in getattr(g, "geoms", []) for q in linie(h)]
