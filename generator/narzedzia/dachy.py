"""Połacie dachów z modelu powierzchni GUGiK, dla miast bez gotowych modeli 3D budynków.

Dom, którego dachu nie opisuje jedna wysokość ani jedna kalenica, dostaje kilka płaszczyzn. Obrys jest cięty prostymi,
na których płaszczyzny się przecinają, i przedłużeniami ścian, a każdy kawałek bierze płaszczyznę najbliższą pomiarowi.

  python generator/narzedzia/dachy.py mapa.json pomiary.json nmpt.npy E0 N1 wynik.json

nmpt.npy: wysokości co 1 m, wiersz 0 na północy; E0 i N1 to lewy górny róg w układzie PL-1992.
Potrzebne: numpy, shapely, pyproj.
"""
import json
import sys
from multiprocessing import Pool

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

mapa, pomiary, nmpt, E0, N1, wynik = sys.argv[1:]
E0, N1 = float(E0), float(N1)
H = np.load(nmpt, mmap_mode="r")
na = Transformer.from_crs(4326, 2180, always_xy=True).transform
DOMY = json.load(open(pomiary))["domy"]


def plaszczyzny(x, y, h, los):
    """Kolejne płaszczyzny, na których leży najwięcej punktów dachu: [a, b, c] z h = a x + b y + c."""
    wolne = np.ones(len(h), bool)
    out = []
    prog = max(10, 0.035 * len(h))
    while len(out) < 8 and wolne.sum() > prog:
        i = np.nonzero(wolne)[0]
        # trójki z bliskiego sąsiedztwa, bo połać jest jednym kawałkiem
        p = los.choice(i, 260)
        d = np.hypot(x[p][:, None] - x[i][None], y[p][:, None] - y[i][None])
        blisko = np.argsort(d + los.random(d.shape) * 7, axis=1)[:, 1:3]
        q, r = i[blisko[:, 0]], i[blisko[:, 1]]
        A = np.stack([np.stack([x[k], y[k], np.ones(len(k))], 1) for k in (p, q, r)], 1)
        dobre = np.abs(np.linalg.det(A)) > 3
        if not dobre.any():
            break
        w = np.linalg.solve(A[dobre], np.stack([h[p], h[q], h[r]], 1)[dobre][..., None])[..., 0]
        w = w[np.hypot(w[:, 0], w[:, 1]) < 2.2]
        if not len(w):
            break
        blad = np.abs(w[:, :1] * x[i] + w[:, 1:2] * y[i] + w[:, 2:] - h[i])
        ile = (np.maximum(0, 1 - (blad / 0.45) ** 2)).sum(1)
        k = w[ile.argmax()]
        for _ in range(3):
            t = i[np.abs(k[0] * x[i] + k[1] * y[i] + k[2] - h[i]) < 0.45]
            if len(t) < 6:
                break
            k = np.linalg.lstsq(np.stack([x[t], y[t], np.ones(len(t))], 1), h[t], rcond=None)[0]
        t = i[np.abs(k[0] * x[i] + k[1] * y[i] + k[2] - h[i]) < 0.6]
        if len(t) < prog:
            break
        if np.hypot(k[0], k[1]) < 0.09:
            k = np.array([0, 0, np.median(h[t])])
        out.append(k)
        wolne[t] = False
    return out


def prosta(a, b, c, R):
    """Odcinek prostej a x + b y + c = 0 przez całe okno domu."""
    n = np.hypot(a, b)
    p = np.array([-a * c, -b * c]) / n**2
    d = np.array([-b, a]) / n * R
    return LineString([p - d, p + d])


def dom(b):
    z = DOMY.get(b["id"])
    if not z:
        return None
    o = np.array([na(*q) for q in b["obrys"]])
    # przybliżony środek, żeby rachunki szły na małych liczbach
    S = np.round(o.mean(0))
    g = Polygon(o - S, [np.array([na(*q) for q in r]) - S for r in b.get("otwory", [])]).buffer(0)
    if g.geom_type != "Polygon" or g.area < 45 or g.area > 9000:
        return None
    x0, y0, x1, y1 = np.round(g.bounds).astype(int)
    X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
    w = shapely.contains_xy(g.buffer(-0.8), X.ravel(), Y.ravel())
    x, y = X.ravel()[w], Y.ravel()[w]
    kol, wie = np.floor(x + S[0] - E0).astype(int), np.floor(N1 - y - S[1]).astype(int)
    ok = (kol >= 0) & (wie >= 0) & (kol < H.shape[1]) & (wie < H.shape[0])
    x, y = x[ok], y[ok]
    h = np.array(H[wie[ok], kol[ok]], float)
    ok = np.isfinite(h)
    if ok.sum() < 30:
        return None
    # drzewa nad dachem, kominy i podwórza odpadają
    ok &= np.abs(h - np.median(h)) < 9
    x, y, h = x[ok], y[ok], h[ok]
    if len(h) < 30:
        return None
    # dotychczasowy dach: płaski albo z jedną kalenicą
    if "spad" in z:
        k = np.array(na(*z["kalenica"])) - S
        a = np.radians(z["obrot"])
        d = np.abs((x - k[0]) * np.cos(a) - (y - k[1]) * np.sin(a))
        stary = -d * z["spad"]
    else:
        stary = np.zeros(len(h))
    e = h - stary
    bylo = np.minimum(np.abs(e - np.median(e)), 3).mean()
    if bylo < 0.45:
        return None
    los = np.random.default_rng(len(h) * 31 + int(b["id"][1:6], 36) % 9973)
    P = plaszczyzny(x, y, h, los)
    if not P:
        return None
    R = np.hypot(x1 - x0, y1 - y0) + 5
    ciecia = [g.boundary]
    for i, p in enumerate(P):
        for q in P[:i]:
            d = p - q
            if np.hypot(d[0], d[1]) > 0.05:
                ciecia.append(prosta(*d, R))
    # przedłużenia ścian od wklęsłych rogów: tam zwykle kończy się skrzydło domu
    for r in [g.exterior, *g.interiors]:
        v = np.array(r.simplify(0.6).coords)[:-1]
        if len(v) < 4:
            continue
        znak = 1 if shapely.is_ccw(r) else -1
        for k in range(len(v)):
            a, c, e = v[k - 1], v[k], v[(k + 1) % len(v)]
            il = (c[0] - a[0]) * (e[1] - c[1]) - (c[1] - a[1]) * (e[0] - c[0])
            if il * znak * (1 if r is g.exterior else 1) < -0.6:
                for p, q in ((a, c), (e, c)):
                    u = (q - p) / (np.hypot(*(q - p)) + 1e-9)
                    ciecia.append(LineString([q, q + u * R]))
    pola = [c for c in polygonize(shapely.node(shapely.union_all([c.intersection(g.buffer(0.01)) for c in ciecia]))) if c.area > 0.02]
    pola = [c for c in pola if g.buffer(0.05).contains(c.representative_point())]
    if not pola or len(pola) > 260:
        return None
    M = np.stack([np.minimum(np.abs(p[0] * x + p[1] * y + p[2] - h), 3) for p in P])
    ktora, slabe = [], []
    for c in pola:
        t = shapely.contains_xy(c, x, y)
        if t.sum() < 3:
            s = c.representative_point()
            t = np.argsort((x - s.x) ** 2 + (y - s.y) ** 2)[:4]
        ktora.append(int(M[:, t].mean(1).argmin()))
    # małe kawałki biorą połać największego sąsiada
    for _ in range(3):
        grupy = {k: unary_union([c for c, q in zip(pola, ktora) if q == k]) for k in set(ktora)}
        for k, G in grupy.items():
            for cz in getattr(G, "geoms", [G]):
                if cz.area > max(5, 0.012 * g.area):
                    continue
                sas = {}
                for c, q in zip(pola, ktora):
                    if q != k:
                        dl = c.intersection(cz).length
                        if dl > 0.05:
                            sas[q] = sas.get(q, 0) + dl
                if sas:
                    nowa = max(sas, key=sas.get)
                    for i, c in enumerate(pola):
                        if cz.contains(c.representative_point()):
                            ktora[i] = nowa
    out, jest = [], 0
    for k in set(ktora):
        G = unary_union([c for c, q in zip(pola, ktora) if q == k])
        for cz in getattr(G, "geoms", [G]):
            cz = cz.simplify(0.12)
            if cz.geom_type != "Polygon" or cz.area < 0.5:
                continue
            kawalki = [cz]
            if cz.interiors:
                # połać z otworem rozcięta przez środek otworów, bo format zna tylko zwykłe wielokąty
                kawalki = [cz]
                for r in cz.interiors:
                    s = r.centroid
                    nowe = []
                    for q in kawalki:
                        t = shapely.ops.split(q, LineString([(s.x, y0 - 9), (s.x, y1 + 9)]))
                        nowe += [e for e in t.geoms if e.geom_type == "Polygon"]
                    kawalki = nowe
                if any(q.interiors for q in kawalki):
                    return None
            for q in kawalki:
                out.append((q, P[k]))
    for q, p in out:
        t = shapely.contains_xy(q, x, y)
        jest += np.minimum(np.abs(p[0] * x[t] + p[1] * y[t] + p[2] - h[t]), 3).sum() + 0
    pokryte = sum(shapely.contains_xy(q, x, y).sum() for q, _ in out)
    jest = (jest + 3 * max(0, len(h) - pokryte)) / len(h)
    if jest > 0.62 * bylo and bylo - jest < 0.9:
        return None
    dno = np.percentile(h, 1) - 1.5
    W = []
    for q, p in out:
        v = np.array(q.exterior.coords)[:-1]
        if not shapely.is_ccw(q.exterior):
            v = v[::-1]
        W.append([[v[i][0] + S[0], v[i][1] + S[1], max(dno, p[0] * v[i][0] + p[1] * v[i][1] + p[2])] for i in range(len(v))])
    return b["id"], W, bylo, jest


if __name__ == "__main__":
    B = json.load(open(mapa))["budynki"]
    with Pool() as pula:
        wyn = [w for w in pula.imap(dom, B, 16) if w]
    e0, n0, z0 = E0, N1 - H.shape[0], 50
    domy = {
        i: [[int(round((c - o) * 10)) for q in r for c, o in zip(q, (e0, n0, z0))] for r in W] for i, W, _, _ in wyn
    }
    warstwa = {
        "nazwa": "kształt dachów",
        "zrodlo": "GUGiK: numeryczny model pokrycia terenu",
        "stan": "płaszczyzny dopasowane do modelu 2024 co 1 m",
        "pobrano": "2027-01-01",
        "licencja": "dane bez opłat i bez licencji, art. 40a i 40c Prawa geodezyjnego i kartograficznego",
        "dokladnosc": "około 0,5 m; małe lukarny i kominy są pominięte",
    }
    json.dump(
        {"format": "formula-pitwall/dachy", "wersja": 1, "warstwa": warstwa, "e0": e0, "n0": n0, "z0": z0, "domy": domy},
        open(wynik, "w"),
        ensure_ascii=False,
        separators=(",", ":"),
    )
    s = np.array([w[2:] for w in wyn])
    print(len(B), "domów,", len(wyn), "z połaciami,", sum(len(w[1]) for w in wyn), "połaci; błąd", s.mean(0).round(2))
