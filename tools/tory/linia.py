"""Nitka toru, bandy i pas, w którym nie wolno nic postawić."""

import json
import subprocess

import numpy as np
import shapely
from scipy.spatial import cKDTree

from wspolne import KATALOG


def z_gry(id):
    """Tor, który już jest w grze: dokładnie te same punkty, po których jeżdżą auta."""
    wynik = subprocess.run(
        ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "tools/tory/linia.ts", id],
        cwd=KATALOG,
        capture_output=True,
        text=True,
        check=False,
    )
    if wynik.returncode:
        raise SystemExit(f"Nie udało się odczytać toru {id} z gry:\n{wynik.stderr[-2000:]}")
    return json.loads(wynik.stdout)


def z_opisu(opis):
    """Tor w budowie: punkty z tor.json, wygładzone i podzielone na równe odcinki."""
    from scipy.interpolate import CubicSpline

    l = opis["linia"]
    P = np.array(l["punkty"], float)
    P = np.vstack([P, P[:1]])
    t = np.r_[0, np.cumsum(np.sqrt(np.hypot(*np.diff(P, axis=0).T)))]
    q = CubicSpline(t, P, bc_type="periodic")(np.linspace(0, t[-1], 40 * len(P)))
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    n = round(s[-1] / 2.5)
    u = np.arange(n) * s[-1] / n
    X = np.c_[np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1])]
    T = np.roll(X, -1, 0) - np.roll(X, 1, 0)
    T /= np.hypot(*T.T)[:, None]
    banda = [[l["polszerokosc"] + 8.0] * n] * 2
    return {
        **{"id": opis["id"], "n": n, "ds": s[-1] / n, "length": s[-1], "half": l["polszerokosc"]},
        **{"x": X[:, 0].tolist(), "z": X[:, 1].tolist(), "tx": T[:, 0].tolist(), "tz": T[:, 1].tolist()},
        **{"band": banda, "standing": [[1] * n] * 2, "reach": [[46.0] * n] * 2, "corners": [], "pit": None},
    }


class Linia:
    def __init__(self, dane):
        self.dane = dane
        self.n, self.ds, self.L, self.half = dane["n"], dane["ds"], dane["length"], dane["half"]
        self.X = np.c_[dane["x"], dane["z"]]
        self.T = np.c_[dane["tx"], dane["tz"]]
        # kierunek w prawo od jazdy: tak samo liczy położenie w bok cała gra
        self.N = np.c_[-self.T[:, 1], self.T[:, 0]]
        self.drzewo = cKDTree(self.X)
        self.petla = shapely.LineString(np.vstack([self.X, self.X[:1]]))
        self.banda = np.array(dane["band"], float)
        self.potrzeba = self.banda.copy()
        pit = dane.get("pit")
        self.garaze = None
        if pit:
            s, w = np.array(pit["s"]), np.array(pit["lateral"])
            strona = 1 if np.median(w) > 0 else 0
            i = np.round(s / self.ds).astype(int) % self.n
            np.maximum.at(self.potrzeba[strona], i, np.abs(w) + 7.5)
            # dziury po zaokrągleniu próbek alei
            for k in range(1, 3):
                self.potrzeba[strona] = np.maximum(self.potrzeba[strona], np.minimum(np.roll(self.potrzeba[strona], k), np.roll(self.potrzeba[strona], -k)))
            stan = pit["stalls"]
            self.garaze = (stan[0] - 14, stan[-1] + 14, strona, float(np.abs(w[len(w) // 2])) + 9.6)

    def punkt(self, p):
        """Metry od startu, położenie w bok i odległość od osi najbliższego miejsca toru."""
        d, i = self.drzewo.query(np.asarray(p, float))
        lat = ((np.asarray(p) - self.X[i]) * self.N[i]).sum(-1)
        return i, lat, d

    def s(self, i):
        return round(float(i * self.ds), 1)

    def pas(self, zapas, garaze=0.0):
        """Obszar jezdni, poboczy i alei razem z zapasem za bandą."""
        kawalki = []
        bok = []
        for q in (0, 1):
            w = self.potrzeba[q] + zapas
            if garaze and self.garaze and self.garaze[2] == q:
                s = np.arange(self.n) * self.ds
                s = np.where(s > self.L / 2, s - self.L, s)
                w = np.where((s > self.garaze[0]) & (s < self.garaze[1]), np.maximum(w, self.garaze[3] + garaze), w)
            bok.append(self.X + self.N * ((-1 if q == 0 else 1) * w)[:, None])
        for i in range(self.n):
            j = (i + 1) % self.n
            for b in bok:
                kawalki.append(shapely.MultiPoint([self.X[i], b[i], b[j], self.X[j]]).convex_hull)
        return shapely.union_all(kawalki).buffer(0.05)
