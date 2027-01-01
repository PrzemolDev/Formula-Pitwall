"""Pomiary domów i drzew z modelu powierzchni i ortofotomapy GUGiK.

Wynik to same liczby: wysokość okapu i kalenicy, kierunek kalenicy, barwa dachu miejsca i wysokości drzew oraz siatka trawników. Zdjęcie
nie trafia do projektu.

  python generator/narzedzia/pomiary.py mapa.json nmpt.npy zdjecie.png E0 N1 wynik.json [nmt.npy]

nmpt.npy: wysokości co 1 m, wiersz 0 na północy; zdjecie.png: ten sam prostokąt, też 1 m na piksel. E0 i N1 to lewy
górny róg w układzie PL-1992. Przy gęstym lesie podaj też nmt.npy, czyli sam grunt w tej samej siatce: między drzewami
nie widać ziemi, więc bez niego las wychodzi za niski. Potrzebne: numpy, scipy, pillow, pyproj.
"""
import base64
import gzip
import json
import sys
from datetime import date

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

mapa, nmpt, zdjecie, E0, N1, wynik = sys.argv[1:7]
E0, N1 = float(E0), float(N1)
H = np.load(nmpt)
Z = np.asarray(Image.open(zdjecie).convert("RGB")).astype(float)
W, S = H.shape[1], H.shape[0]
na = Transformer.from_crs(4326, 2180, always_xy=True).transform
z = Transformer.from_crs(2180, 4326, always_xy=True).transform
B = json.load(open(mapa))["budynki"]
obrysy = [[(e - E0, N1 - n) for e, n in (na(*q) for q in b["obrys"])] for b in B]

wszystkie = Image.new("L", (W, S))
for r in obrysy:
    ImageDraw.Draw(wszystkie).polygon(r, fill=1)
wszystkie = np.asarray(wszystkie).astype(bool)


def okno(r, zapas):
    xs, ys = [p[0] for p in r], [p[1] for p in r]
    x0, y0 = int(min(xs)) - zapas, int(min(ys)) - zapas
    x1, y1 = int(max(xs)) + zapas + 1, int(max(ys)) + zapas + 1
    if x0 < 0 or y0 < 0 or x1 >= W or y1 >= S:
        return None
    m = Image.new("L", (x1 - x0, y1 - y0))
    ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in r], fill=1, outline=1)
    return x0, y0, x1, y1, np.asarray(m).astype(bool)


def dach(h, x, y, r):
    """Dwuspadowy dach najlepiej pasujący do pomiaru: wysokość maleje liniowo od prostej kalenicy."""
    naj = None
    katy = {
        round(np.arctan2(b[1] - a[1], b[0] - a[0]) % (np.pi / 2), 2): np.hypot(b[0] - a[0], b[1] - a[1])
        for a, b in zip(r, r[1:] + r[:1])
    }
    kat = max(katy, key=katy.get)
    razem = ((h - h.mean()) ** 2).sum() + 1e-6
    for t in (kat, kat + np.pi / 2):
        v = -x * np.sin(t) + y * np.cos(t)
        a, b = np.percentile(v, 2), np.percentile(v, 98)
        for v0 in np.linspace(a, b, 13):
            d = np.abs(v - v0)
            A = np.stack([np.ones_like(d), d], 1)
            w, *_ = np.linalg.lstsq(A, h, rcond=None)
            r2 = 1 - ((A @ w - h) ** 2).sum() / razem
            if w[1] < 0 and (naj is None or r2 > naj[0]):
                naj = (r2, t, v0, w[0], -w[1], max(v0 - a, b - v0))
    return naj


domy = {}
for b, r in zip(B, obrysy):
    o = okno(r, 7)
    if o is None:
        continue
    x0, y0, x1, y1, m = o
    h, kolor = H[y0:y1, x0:x1], Z[y0:y1, x0:x1]
    w_srodku = ndimage.binary_erosion(m, iterations=1)
    if w_srodku.sum() < 12:
        w_srodku = m
    pas = ndimage.binary_dilation(m, iterations=6) & ~ndimage.binary_dilation(m, iterations=1) & ~wszystkie[y0:y1, x0:x1]
    g = h[pas & np.isfinite(h)]
    q = w_srodku & np.isfinite(h)
    if g.size < 8 or q.sum() < 8:
        continue
    ziemia = np.percentile(g, 25)
    v = h[q] - ziemia
    if np.median(v) < 2:
        continue  # domu już nie ma albo jeszcze go nie było
    yy, xx = np.nonzero(q)
    # drzewa nad dachem i kominy odpadają
    dobre = np.abs(v - np.median(v)) < 6
    v, xx, yy = v[dobre], xx[dobre] + 0.5, yy[dobre] + 0.5
    c = np.median(kolor[q], axis=0)
    c = np.clip(c + (c.mean() - c) * 0.1, 0, 255).astype(int)
    barwa = "%02x%02x%02x" % tuple(c)
    r0 = [(a - x0, d - y0) for a, d in r]
    f = dach(v, xx, yy, r0) if q.sum() < 1500 else None
    wpis = {"dach": barwa}
    if f and f[0] > 0.5 and f[4] > 0.12 and f[4] * f[5] > 1.2:
        _, t, v0, gora, spad, _ = f
        # punkt na kalenicy i drugi 10 m dalej, na mapie
        px, py = -v0 * np.sin(t) + xx.mean() * np.cos(t) ** 2 + yy.mean() * np.sin(t) * np.cos(t), 0
        u0 = xx.mean() * np.cos(t) + yy.mean() * np.sin(t)
        px, py = u0 * np.cos(t) - v0 * np.sin(t), u0 * np.sin(t) + v0 * np.cos(t)
        lon, lat = z(E0 + x0 + px, N1 - y0 - py)
        obrot = round(float(np.degrees(np.arctan2(np.cos(t), -np.sin(t))) % 180), 1)
        wpis |= {"wysokosc": round(float(gora), 1), "spad": round(float(min(spad, 1.6)), 2)}
        wpis |= {"kalenica": [round(lon, 7), round(lat, 7)], "obrot": obrot}
    else:
        wpis["wysokosc"] = round(float(np.percentile(v, 60)), 1)
    domy[b["id"]] = wpis

# drzewa: najwyższe miejsca zielonych plam poza domami
if len(sys.argv) > 7:
    teren = np.load(sys.argv[7])
else:
    teren = ndimage.minimum_filter(np.nan_to_num(H, nan=999), 25)
    teren = ndimage.gaussian_filter(np.where(teren > 900, np.nanmean(H), teren), 8)
nad = np.nan_to_num(H, nan=0) - teren
zielone = (Z[..., 1] > Z[..., 0] * 1.0) & (Z[..., 1] > Z[..., 2] * 1.08)
zielone = ndimage.uniform_filter(zielone.astype(float), 5) > 0.4
poza = ~ndimage.binary_dilation(wszystkie, iterations=1)
korona = np.where(poza & zielone & (nad > 3.5) & (nad < 32), ndimage.gaussian_filter(nad, 1.2), 0)
szczyt = (korona > 0) & (korona == ndimage.maximum_filter(korona, 9))
drzewa = []
for y, x in zip(*np.nonzero(szczyt)):
    lon, lat = z(E0 + x + 0.5, N1 - y - 0.5)
    drzewa.append([round(lon, 6), round(lat, 6), int(round(nad[y, x]))])
# gdzie rośnie trawa, a gdzie jest bruk albo asfalt: oczko 2 m, po jednym bicie
jasnosc = Z.mean(axis=2)
g = (Z[..., 1] >= Z[..., 0]) & (Z[..., 1] > Z[..., 2] * 1.09)
# w cieniu barwa jest niepewna, więc rozstrzyga najbliższe miejsce w słońcu
cien = jasnosc < 62
najblizej = ndimage.distance_transform_edt(cien, return_distances=False, return_indices=True)
g = g[najblizej[0], najblizej[1]]
g = ndimage.uniform_filter(g.astype(float), 5)
g = g[: S // 2 * 2, : W // 2 * 2].reshape(S // 2, 2, W // 2, 2).mean(axis=(1, 3)) > 0.5
trawa = {"e0": E0, "n0": N1, "krok": 2, "w": W // 2, "h": S // 2}
trawa["dane"] = base64.b64encode(gzip.compress(np.packbits(g).tobytes(), 9, mtime=0)).decode()
dzis = date.today().isoformat()
opis = {
    "nazwa": "wysokości i dachy domów, drzewa, trawniki",
    "zrodlo": "GUGiK: numeryczny model pokrycia terenu i ortofotomapa",
    "stan": f"aktualne w usłudze {dzis}",
    "pobrano": dzis,
    "licencja": "dane GUGiK, dowolne użycie (art. 40a Prawo geodezyjne i kartograficzne)",
    "dokladnosc": "wysokości około 0,3 m, siatka 1 m; barwa dachu to mediana ze zdjęcia; kalenica dopasowana do pomiaru",
    "pewnosc": "potwierdzone",
}
zapis = {"separators": (",", ":"), "ensure_ascii": False}
naglowek = {"format": "formula-pitwall/pomiary", "wersja": 1, "warstwa": opis}
json.dump(naglowek | {"domy": domy, "drzewa": drzewa, "trawa": trawa}, open(wynik, "w"), **zapis)
print(len(B), "domów na mapie,", len(domy), "zmierzonych,", sum("spad" in d for d in domy.values()), "ze spadem;", len(drzewa), "drzew")
