"""
Rysuje zbudowany tor z góry, żeby obejrzeć go bez uruchamiania gry.

    npm run tor -- podglad <tor> [plik.png] [od_s] [do_s]

Bez metrów pokazuje cały tor, a z nimi przybliża wybrany odcinek.
"""

import base64
import io
import json
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import linia as nitka
from wspolne import KATALOG, Tor


def czytaj(tor):
    plik = KATALOG / tor.opis.get("wynik", f"src/render/scene/city/{tor.id}.data.js")
    return json.loads(re.search(r"= (\{.*\});\s*$", plik.read_text("utf8"), re.S)[1])


def pierscien(r):
    return np.cumsum(np.array(r).reshape(-1, 2), 0) / 10


def main():
    tor = Tor(sys.argv[1])
    d = czytaj(tor)
    l = nitka.Linia(nitka.z_gry(tor.id) if d.get("own") else nitka.z_opisu(tor.opis))
    wynik = sys.argv[2] if len(sys.argv) > 2 else f"{tor.id}-podglad.png"
    X = l.X
    if len(sys.argv) > 4:
        s = np.arange(l.n) * l.ds
        X = X[(s >= float(sys.argv[3])) & (s <= float(sys.argv[4]))]
    zapas = 260 if len(sys.argv) <= 4 else 90
    x0, z0 = X.min(0) - zapas
    x1, z1 = X.max(0) + zapas
    m = max(x1 - x0, z1 - z0) / 1600
    W, H = round((x1 - x0) / m), round((z1 - z0) / m)
    im = Image.new("RGB", (W, H))
    for k, r in (("go", d["ob"]), ("gi", d["ib"])):
        t = Image.open(io.BytesIO(base64.b64decode(d[k].split(",")[1]))).convert("RGB")
        w = t.resize((round((r[2] - r[0]) / m), round((r[3] - r[1]) / m)), Image.BICUBIC)
        im.paste(w, (round((r[0] - x0) / m), round((r[1] - z0) / m)))
    im = im.point(lambda v: min(255, int(v * 1.25)))
    rys = ImageDraw.Draw(im)
    pismo = ImageFont.load_default(15)
    P = lambda a: [((x - x0) / m, (z - z0) / m) for x, z in a]
    T = np.frombuffer(base64.b64decode(d["tr"]), "<i2").reshape(-1, 2)
    for x, z in P(T):
        rys.ellipse([x - 2 / m, z - 2 / m, x + 2 / m, z + 2 / m], fill=(38, 84, 34))
    for b in d["b"]:
        rys.polygon(P(pierscien(b[3])), fill=(120, 116, 110), outline=(40, 40, 40))
    for q in (-1, 1):
        w = np.array(l.banda[0 if q < 0 else 1])
        g = P(l.X + l.N * (q * w)[:, None])
        stoi = l.dane["standing"][0 if q < 0 else 1]
        for i in range(l.n):
            if stoi[i]:
                rys.line([g[i], g[(i + 1) % l.n]], fill=(255, 255, 255), width=2)
    for r in d.get("oval", []):
        rys.line(P(np.array(r["p"]).reshape(-1, 2) / 10), fill=(214, 208, 190), width=max(2, round(r["w"] / m)))
    rys.line(P(np.vstack([l.X, l.X[:1]])), fill=(45, 45, 50), width=max(3, round(2 * l.half / m)))
    if l.dane.get("pit"):
        s, w = l.dane["pit"]["s"], l.dane["pit"]["lateral"]
        i = np.round(np.array(s) / l.ds).astype(int) % l.n
        rys.line(P(l.X[i] + l.N[i] * np.array(w)[:, None]), fill=(230, 200, 60), width=2)
    for s, pol in d.get("walk", []):
        i = round(s / l.ds) % l.n
        rys.line(P([l.X[i] - l.N[i] * pol, l.X[i] + l.N[i] * pol]), fill=(220, 60, 200), width=4)
    for x, z, kx, kz, w, dl in d.get("dip", []):
        rys.line(P([[x, z], [x + kx * dl, z + kz * dl]]), fill=(240, 90, 40), width=max(3, round(w / m)))
    for h, r, dach, nazwa in d["st"]:
        g = P(pierscien(r))
        rys.polygon(g, fill=(225, 120, 40) if dach else (240, 170, 60), outline=(60, 30, 0))
        rys.text(np.mean(g, 0) + [8, -8], nazwa, fill=(255, 255, 255), font=pismo, stroke_width=2, stroke_fill=(0, 0, 0))
    for k in range(0, int(l.L), 250):
        i = round(k / l.ds)
        rys.text(P([l.X[i]])[0], str(k), fill=(120, 230, 255), font=pismo, stroke_width=2, stroke_fill=(0, 0, 0))
    im.save(wynik)
    print(wynik, im.size)


main()
