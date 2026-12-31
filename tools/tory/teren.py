"""Wysokości: profil jezdni i teren dookoła. Dane z satelitów widzą korony drzew i dachy, więc trzeba je oczyścić."""

import numpy as np
from scipy import ndimage as nd
from scipy.ndimage import gaussian_filter1d, percentile_filter
from scipy.spatial import cKDTree

from wspolne import czytaj_siatke


def siatka(tor, nazwa):
    plik = tor.zrodla / f"wysokosci-{nazwa}.png"
    return czytaj_siatke(plik, tor.spis()[plik.name]) if plik.exists() else None


class Teren:
    def __init__(self, tor, X, ds):
        w = tor.opis["wysokosci"]
        self.x0, self.z0, *_ = tor.opis["uklad"]["obszar"]
        self.krok = tor.opis["zrodla"]["wysokosci"].get("krok", 10)
        glowny, kontrolny = siatka(tor, "teren"), siatka(tor, "powierzchnia")
        # odchylenie w bok od wyniku o tyle metrów w obu źródłach naraz znaczy, że profil w tym miejscu jest niepewny
        self.surowe = {"teren": self._w(glowny, X)}
        if kontrolny is not None:
            self.surowe["powierzchnia"] = self._w(kontrolny, X)

        okno, gladko = max(1, round(w["okno_m"] / ds)), w["wygladzenie_m"] / ds
        # laserowy pomiar gruntu nie widzi drzew ani dachów, więc drugi model jest wtedy tylko kontrolą
        self.brane = [self.surowe["teren"]] if w.get("grunt") else list(self.surowe.values())
        dol = np.minimum.reduce([gaussian_filter1d(y, 6 / ds, mode="wrap") for y in self.brane])
        # korony i wiadukty tylko podnoszą odczyt, więc ziemia leży na dolnej obwiedni obu modeli
        dol = percentile_filter(dol, w["kwantyl"], size=okno, mode="wrap")
        y = gaussian_filter1d(dol, gladko, mode="wrap")
        for o in w.get("ostre", []):
            # prawdziwe załamanie drogi, na przykład dolina przed podjazdem: mniej wygładzania tylko na tym odcinku
            waga = self._recznie(np.zeros(len(y)), [{**o, "o": 1}], ds)
            y = y + waga * (gaussian_filter1d(dol, o["wygladzenie_m"] / ds, mode="wrap") - y)
        y = self._recznie(y, w.get("poprawki", []), ds)
        self.jezdnia = y
        self.podstawa = float(y.min())

        # teren: otwarcie morfologiczne ścina drzewa i domy, a potem całość schodzi do poziomu jezdni
        q = max(1, round(w["drzewa_m"] / self.krok))
        kolo = np.hypot(*np.mgrid[-q : q + 1, -q : q + 1]) <= q
        h = nd.gaussian_filter(nd.grey_opening(nd.median_filter(glowny, 3), footprint=kolo), q * 0.6)
        roznica = y - self._w(h, X)
        nz, nx = h.shape
        gx, gz = np.meshgrid(self.x0 + np.arange(nx) * self.krok, self.z0 + np.arange(nz) * self.krok)
        d, i = cKDTree(X).query(np.c_[gx.ravel(), gz.ravel()], k=24)
        waga = 1 / (d + 30) ** 2
        pole = (roznica[i] * waga).sum(1) / waga.sum(1)
        self.h = h + (pole * np.exp(-((d[:, 0] / w.get("zasieg_m", 700)) ** 2))).reshape(h.shape)

    @staticmethod
    def _recznie(y, poprawki, ds):
        """Poprawka autora: o tyle metrów wyżej lub niżej na odcinku, z łagodnym początkiem i końcem."""
        s = np.arange(len(y)) * ds
        dl = len(y) * ds
        for p in poprawki:
            if p.get("rowno"):
                # odcinek, na którym pomiar widzi drzewa: droga łączy oba końce jednym łagodnym łukiem
                a, b = round(p["od"] / ds), round(p["do"] / ds)
                n, u = b - a, np.linspace(0, 1, b - a + 1)
                ka, kb = (y[a] - y[a - 8]) / 8 * n, (y[b + 8] - y[b]) / 8 * n
                y = y.copy()
                y[a : b + 1] = (
                    (2 * u**3 - 3 * u**2 + 1) * y[a] + (u**3 - 2 * u**2 + u) * ka + (3 * u**2 - 2 * u**3) * y[b] + (u**3 - u**2) * kb
                )
                continue
            srodek = (p["od"] + p["do"]) / 2
            polowa = (p["do"] - p["od"]) / 2
            t = np.abs((s - srodek + dl / 2) % dl - dl / 2)
            y = y + p["o"] * np.clip((polowa + p.get("przejscie", 80) - t) / p.get("przejscie", 80), 0, 1) ** 2 * (
                3 - 2 * np.clip((polowa + p.get("przejscie", 80) - t) / p.get("przejscie", 80), 0, 1)
            )
        return y

    def _w(self, h, P):
        P = np.asarray(P, float)
        return nd.map_coordinates(
            h, [(P[..., 1] - self.z0) / self.krok, (P[..., 0] - self.x0) / self.krok], order=1, mode="nearest"
        )

    def w(self, x, z):
        return self._w(self.h, np.stack([np.asarray(x, float), np.asarray(z, float)], -1)) - self.podstawa

    def ocena(self, ds):
        """Gdzie profil jest niepewny i czy nie ma w nim skoków."""
        y = self.jezdnia
        nach = (np.roll(y, -1) - y) / ds
        zmiana = (np.roll(nach, -1) - nach) / ds
        rozrzut = np.max([gaussian_filter1d(v, 40 / ds, mode="wrap") for v in self.brane], 0) - y
        niepewne, od = [], None
        for i, zle in enumerate([*(rozrzut > 4), False]):
            if zle and od is None:
                od = i
            if not zle and od is not None:
                if (i - od) * ds > 60:
                    niepewne.append({"od": round(od * ds), "do": round(i * ds), "o_m": round(float(rozrzut[od:i].max()), 1)})
                od = None
        return {
            "roznica_wysokosci_m": round(float(np.ptp(y)), 2),
            "najwieksze_nachylenie_proc": round(float(np.abs(nach).max() * 100), 2),
            "najwieksza_zmiana_nachylenia_na_metr": round(float(np.abs(zmiana).max()), 6),
            "na_mecie": {
                "skok_wysokosci_m": round(float(abs(y[0] - y[-1] - nach[-2] * ds)), 4),
                "skok_nachylenia": round(float(abs(nach[0] - nach[-1])), 6),
            },
            "niepewne_odcinki": niepewne,
        }
