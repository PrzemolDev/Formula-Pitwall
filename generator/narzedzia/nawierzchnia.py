"""Rodzaj nawierzchni co 1 m z ortofotomapy i modelu powierzchni GUGiK: asfalt, bruk, kostka, ziemia i trawa.

Wynik to numer rodzaju w każdym oczku i po jednej uśrednionej barwie na rodzaj, a nie zdjęcie. Auta, korony drzew i domy
są pomijane, a miejsca w cieniu przejmują rodzaj najbliższego miejsca w słońcu.

  python generator/narzedzia/nawierzchnia.py mapa.json nmpt.npy zdjecie.png E0 N1 pomiary.json [nmt.npy]

Dane wejściowe jak w pomiary.py. Z nmt.npy (sam grunt) program rozpoznaje las: zdjęcie pokazuje tam korony albo gołe
gałęzie, a nie ziemię, więc bruk i asfalt wychodziłyby z niczego. Wynik dopisuje się do pliku pomiarów. Potrzebne: numpy, scipy, pillow, pyproj.
"""
import base64
import gzip
import json
import sys

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy import ndimage

mapa, nmpt, zdjecie, E0, N1, wynik = sys.argv[1:7]
E0, N1 = float(E0), float(N1)
H = np.load(nmpt)
S, W = H.shape
Z = np.asarray(Image.open(zdjecie).convert("RGB")).astype(np.float32)[:S, :W]
na = Transformer.from_crs(4326, 2180, always_xy=True).transform
domy = Image.new("L", (W, S))
for b in json.load(open(mapa))["budynki"]:
    ImageDraw.Draw(domy).polygon([(e - E0, N1 - n) for e, n in (na(*q) for q in b["obrys"])], fill=1)
domy = ndimage.binary_dilation(np.asarray(domy) > 0, iterations=1)

# ziemia: najniższe miejsca w okolicy; auta i korony wystają ponad nią
h = np.nan_to_num(H, nan=float(np.nanmedian(H)))
ziemia = ndimage.gaussian_filter(ndimage.minimum_filter(h[::2, ::2], 13), 4)
ziemia = np.kron(ziemia, np.ones((2, 2), np.float32))[:S, :W]
nad = h - ziemia
kolor = np.stack([ndimage.median_filter(Z[..., k], 3) for k in range(3)], -1)
r, g, b = kolor[..., 0], kolor[..., 1], kolor[..., 2]
jasno = kolor.mean(-1)
zielen = (2 * g - r - b) / (jasno + 1)
cieplo = (r - b) / (jasno + 1)
RODZAJE = ["trawa", "trawa sucha", "asfalt", "asfalt jasny", "bruk", "kostka czerwona", "ziemia"]
k = np.full((S, W), 4, np.uint8)
k[jasno < 150] = 3
k[jasno < 118] = 2
k[(cieplo > 0.16) & (jasno > 100)] = 6
k[(r - g > 0.13 * jasno) & (cieplo > 0.2)] = 5
k[zielen > 0.035] = 1
k[zielen > 0.085] = 0
# w cieniu jasność nic nie mówi, więc odróżnia się tylko zieleń od asfaltu; pod koroną drzewa zwykle rośnie trawa
cien = jasno < 72
k[cien] = np.where(zielen[cien] > 0.05, 0, 2)
korona = (nad >= 1.1) & (zielen > 0.05)
k[korona] = 0
pewne = ~domy & ((nad < 1.1) | korona)
gdzie = ndimage.distance_transform_edt(~pewne, return_distances=False, return_indices=True)
k = k[gdzie[0], gdzie[1]]
# w oczku zostaje rodzaj, którego jest najwięcej w kwadracie 5 na 5 m
glosy = np.stack([ndimage.uniform_filter((k == i).astype(np.float32), 5 if i != 5 else 3) for i in range(len(RODZAJE))])
k = glosy.argmax(0).astype(np.uint8)
if len(sys.argv) > 7:
    korony = ndimage.uniform_filter((h - np.load(sys.argv[7]) > 4).astype(np.float32), 41) > 0.3
    blisko_domu = ndimage.binary_dilation(domy[::2, ::2], iterations=10)
    blisko_domu = np.kron(blisko_domu, np.ones((2, 2), bool))[:S, :W]
    las = korony & ~blisko_domu
    k[las & (k >= 2)] = 1
paleta = []
for i in range(len(RODZAJE)):
    m = pewne & ~cien & (nad < 1.1) & (k == i)
    paleta.append("%02x%02x%02x" % tuple(int(v) for v in np.median(Z[m], axis=0)) if m.sum() > 50 else "8c8a84")
pary = k.ravel()
pary = np.append(pary, 0) if pary.size % 2 else pary
dane = base64.b64encode(gzip.compress((pary[::2] << 4 | pary[1::2]).tobytes(), 9, mtime=0)).decode()
p = json.load(open(wynik))
p["nawierzchnia"] = {"e0": E0, "n0": N1, "krok": 1, "w": W, "h": S, "rodzaje": RODZAJE, "paleta": paleta, "dane": dane}
json.dump(p, open(wynik, "w"), separators=(",", ":"), ensure_ascii=False)
print({n: f"{(k == i).mean():.0%} #{c}" for i, (n, c) in enumerate(zip(RODZAJE, paleta))}, len(dane) // 1000, "kB")
