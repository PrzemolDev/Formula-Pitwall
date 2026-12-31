"""
Buduje otoczenie toru z danych źródłowych, opisu i poprawek autora.

    npm run tor -- buduj <tor>

Wejście: tory/<id>/tor.json (opis), tory/<id>/zrodla (dane), tory/<id>/poprawki.json (ręczne zmiany z powodami).
Wyjście: plik dla gry, tory/<id>/raport.json i tory/<id>/profil.svg. Ten sam zestaw plików daje zawsze te same bajty.
Program nie zmienia toru jazdy, szerokości, band ani alei: czyta je z gry i ustawia wokół nich resztę.
"""

import base64
import io
import json
import math
import re
import sys
import unicodedata

import numpy as np
import shapely
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from shapely.geometry import LineString, Polygon, shape
from shapely.strtree import STRtree

import linia as nitka
from teren import Teren
from wspolne import KATALOG, Tor, Uklad, czytaj_cechy, linie, suma, wielokaty

PASY = [14, 21, 29, 38]  # odległości od osi, w których rozpoznajemy pobocze
SZEROKOSC = {
    **{"motorway": 15, "trunk": 13, "primary": 12, "secondary": 10, "tertiary": 8, "residential": 6.5},
    **{"unclassified": 6, "living_street": 5, "service": 4.6, "pedestrian": 4, "track": 3, "footway": 2, "path": 1.6, "cycleway": 2.4},
}
WYSOKOSC = {
    **{"house": 6.5, "residential": 7, "apartments": 16, "detached": 6.5, "garage": 3, "garages": 3, "shed": 3, "hut": 3},
    **{"roof": 5, "carport": 4, "industrial": 9, "warehouse": 10, "retail": 7, "commercial": 12, "office": 18, "hotel": 24},
    **{"service": 4, "kiosk": 3.5, "church": 14, "public": 13, "stadium": 24, "hangar": 11, "farm": 7, "farm_auxiliary": 6},
}
b64 = lambda a: base64.b64encode(a).decode()


def pierscien(punkty):
    c = np.round(np.asarray(punkty)[:-1] * 10).astype(int)
    return c[0].tolist() + np.diff(c, axis=0).ravel().tolist()


def orientuj(q):
    return shapely.geometry.polygon.orient(q, 1)


def bez_ogonkow(tekst):
    """Małe litery bez znaków diakrytycznych: z nich powstają stałe nazwy obiektów."""
    rozlozony = unicodedata.normalize("NFD", tekst.lower().replace("ł", "l"))
    return "".join(z for z in rozlozony if not unicodedata.combining(z))


def gladka(punkty, krok=6.0):
    """Łagodny łuk przez punkty wpisane ręcznie, podzielony na równe odcinki."""
    P = np.asarray(punkty, float)
    t = np.r_[0, np.cumsum(np.sqrt(np.hypot(*np.diff(P, axis=0).T)))]
    q = CubicSpline(t, P)(np.linspace(0, t[-1], 60 * len(P)))
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    u = np.linspace(0, s[-1], max(2, round(s[-1] / krok)) + 1)
    return np.c_[np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1])]


class Budowa:
    def __init__(self, tor):
        self.tor, self.o, self.p = tor, tor.opis, tor.poprawki
        self.uklad = Uklad(self.o)
        self.wgry = self.o["linia"].get("z_gry", True)
        self.l = nitka.Linia(nitka.z_gry(tor.id) if self.wgry else nitka.z_opisu(self.o))
        self.los = np.random.default_rng(self.o.get("ziarno", 7))
        self.zmiany = []
        self.x0, self.z0, self.x1, self.z1 = self.o["uklad"]["obszar"]
        self.obszar = shapely.box(self.x0, self.z0, self.x1, self.z1)
        self.teren = Teren(tor, self.l.X, self.l.ds)
        self.pas = self.l.pas(0)
        self.warstwy = {}
        self._zdjecie()

    # ---------- dane ----------
    def warstwa(self, nazwa):
        if nazwa not in self.warstwy:
            cechy = czytaj_cechy(self.tor.zrodla / f"{nazwa}.geojson")
            self.warstwy[nazwa] = [(c["properties"], self.uklad.ksztalt(shape(c["geometry"]))) for c in cechy]
        return self.warstwy[nazwa]

    def _zdjecie(self):
        plik = self.tor.zrodla / "satelita-kolory.png"
        if plik.exists():
            q = np.asarray(Image.open(plik)).astype(float).transpose(2, 0, 1)
            n = np.asarray(Image.open(self.tor.zrodla / "satelita-podczerwien.png")).astype(float)
            self.kolory, self.nir = (q / 255) ** 2, (n / 255) ** 2
        else:
            # bez zdjęcia cały obszar jest równą łąką
            self.kolory = np.ones((3, 64, 64)) * np.array([0.05, 0.075, 0.04])[:, None, None]
            self.nir = np.ones((64, 64)) * 0.3

    def zdjecie(self, a, x, z):
        h, w = a.shape
        u = (np.asarray(x) - self.x0) / (self.x1 - self.x0) * w - 0.5
        v = (np.asarray(z) - self.z0) / (self.z1 - self.z0) * h - 0.5
        return nd.map_coordinates(a, [v, u], order=1, mode="nearest")

    def zielen(self, x, z):
        r, n = self.zdjecie(self.kolory[0], x, z), self.zdjecie(self.nir, x, z)
        return (n - r) / (n + r + 1e-4)

    @staticmethod
    def barwa(rgb):
        """Odbicie światła na zwykłą barwę ekranu, z lekko podbitym nasyceniem."""
        q = 1 - np.exp(-np.clip(rgb, 0, 1) * 3.3)
        q = np.where(q < 0.0031308, 12.92 * q, 1.055 * np.maximum(q, 1e-6) ** (1 / 2.4) - 0.055)
        g = q.mean(0, keepdims=True)
        return np.clip(g + (q - g) * 1.18, 0, 1)

    def zanotuj(self, co, nazwa, i, **reszta):
        self.zmiany.append({"co": co, "obiekt": nazwa, "s": self.l.s(i), **reszta})

    # ---------- trybuny i budynki ----------
    def budynki(self):
        l, p = self.l, self.p
        usun = {u["id"]: u for u in p.get("usun", [])}
        zmien = {u["id"]: u for u in p.get("zmien", [])}
        wolne = l.pas(self.o["budynki"]["zapas_m"], garaze=12.5)
        trybuny, domy = [], []
        for lista, co in (("usun", "usunięty przez autora"), ("zmien", "zmieniony przez autora"), ("dodaj", "dodany przez autora")):
            for u in p.get(lista, []):
                self.zmiany.append({"co": co, "obiekt": u["id"], "s": u.get("s", 0), "powod": u["powod"]})
        for r, g in self.warstwa("budynki") + [
            ({"id": d["id"], "class": d.get("rodzaj", ""), "height": d["wysokosc"], "name": d.get("nazwa")}, Polygon(d["punkty"]))
            for d in p.get("dodaj", [])
        ]:
            if r["id"] in usun or (r.get("level") or 0) < 0:
                continue
            r = {**r, **zmien.get(r["id"], {})}
            nazwa = r.get("name") or ""
            i, lat, d = l.punkt(np.array(g.centroid.coords[0]))
            if d > self.o["budynki"]["zasieg_m"] or g.area < 12:
                continue
            trybuna = r.get("class") == "grandstand" or "ribuna" in nazwa or "ribune" in nazwa
            if trybuna and g.distance(l.petla) < 130 and g.area > self.o["trybuny"]["najmniej_m2"]:
                trybuny.append((r, g))
                continue
            if trybuna and g.distance(l.petla) < 130:
                continue
            h = r.get("height") or (r.get("num_floors") or 0) * 3.3 or WYSOKOSC.get(r.get("class"))
            if not h:
                h = 4 if g.area < 60 else self.o["budynki"]["wysokosc_m"] * (0.8 if g.area < 250 else 1 if g.area < 1500 else 1.15)
            czesci = wielokaty(shapely.make_valid(g))
            if self.o["budynki"].get("schodek_m"):
                czesci = [c for q in czesci for c in self._schodki(q, self.o["budynki"]["schodek_m"])]
            for q in czesci:
                if q.intersects(wolne):
                    reszta = q.difference(wolne)
                    self.zanotuj("przycięty budynek", nazwa or r["id"], i, m2=round(q.intersection(wolne).area))
                    czesci_q = [e for e in wielokaty(reszta) if e.area > 40]
                else:
                    czesci_q = [q]
                for e in czesci_q:
                    e = e.simplify(0.7 if e.area < 3000 else 1.1)
                    if e.geom_type == "Polygon" and e.area > 12:
                        blisko = e.distance(l.petla)
                        domy.append({"q": orientuj(e), "h": h, "od": r.get("min_height") or 0, "d": blisko, "waga": (h + 4) * e.area**0.5 / (blisko + 70)})
        domy.sort(key=lambda b: (-b["waga"], b["q"].centroid.x))
        self.domy = domy[: self.o["budynki"]["najwiecej"]]
        self.trybuny = self._trybuny(trybuny)

    def _schodki(self, q, spadek):
        """Długi budynek na zboczu schodzi z nim stopniami. W całości miałby z jednego końca ścianę wysoką na kilka pięter."""
        rogi = np.array(q.minimum_rotated_rectangle.exterior.coords)[:4]
        a, b = rogi[1] - rogi[0], rogi[2] - rogi[1]
        wzdluz, wszerz = (a, b) if np.hypot(*a) > np.hypot(*b) else (b, a)
        dl = float(np.hypot(*wzdluz))
        c = np.array(shapely.segmentize(q.exterior, 6).coords)
        ile = min(int(np.ceil(np.ptp(self.teren.w(c[:, 0], c[:, 1])) / spadek)), int(dl // 8))
        if ile < 2 or dl < 24:
            return [q]
        poczatek = rogi[0] if (a, b)[0] is wzdluz else rogi[1]
        wszerz = wszerz * 1.1
        wynik = []
        for k in range(ile):
            p0, p1 = poczatek + wzdluz * (k / ile), poczatek + wzdluz * ((k + 1) / ile)
            pas = Polygon([p0 - wszerz, p1 - wszerz, p1 + wszerz, p0 + wszerz])
            wynik += [e for e in wielokaty(q.intersection(pas)) if e.area > 12]
        return wynik

    def _trybuny(self, lista):
        l, u = self.l, self.o["trybuny"]
        wynik, zajete = [], []
        nazwy = {}
        for r, g in sorted(lista, key=lambda t: -t[1].area):
            q = max(wielokaty(shapely.make_valid(g)), key=lambda e: e.area).simplify(1.2)
            nazwa = r.get("name") or "bez nazwy"
            i, lat, _ = l.punkt(np.array(q.centroid.coords[0]))
            strona = 1 if lat > 0 else -1
            razem = np.zeros(2)
            # trybuna z mapy stoi przy prawdziwej, węższej drodze, więc w grze odsuwa się za bandę jako całość
            for _ in range(40):
                c = np.array(shapely.segmentize(q.exterior, 6).coords)
                j, bok, d = l.punkt(c)
                brak = (l.potrzeba[(bok > 0).astype(int), j] + u["zapas_m"] - d).max()
                if brak <= 0.02:
                    break
                krok = l.N[i] * strona * min(brak, 4)
                q, razem = shapely.transform(q, lambda a: a + krok), razem + krok
            ile = float(np.hypot(*razem))
            if ile > u["najdalej_m"] or any(q.intersection(z).area > 0.15 * q.area for z in zajete):
                self.zanotuj("pominięta trybuna", nazwa, i, m=round(ile, 1), powod="nie ma na nią miejsca za bandą")
                continue
            for z in zajete:
                if q.intersects(z):
                    q = max(wielokaty(q.difference(z.buffer(0.6))), key=lambda e: e.area)
            zajete.append(q)
            if ile > 0.3:
                self.zanotuj("odsunięta trybuna", nazwa, i, m=round(ile, 1))
            d = l.drzewo.query(np.array(q.exterior.coords))[0]
            glebokosc = float(np.ptp(d))
            dach = nazwa in u.get("dach", [])
            h = r.get("height") or 0
            h = h if 6.5 < h < 30 else min(22, 3 + glebokosc * 0.5)
            klucz = re.sub("^(tribuna|tribune|trybuna)", "", bez_ogonkow(nazwa))
            klucz = re.sub("[^a-z0-9]+", "-", klucz).strip("-")
            wynik.append({"q": orientuj(q), "h": h, "dach": dach, "nazwa": klucz, "s": l.s(i)})
        # powtórzone nazwy dostają numer w kolejności jazdy, więc nie zmieniają się przy następnym budowaniu
        wynik.sort(key=lambda t: t["s"])
        ile = {}
        for t in wynik:
            t["nazwa"] = t["nazwa"] or f"{round(t['s'])}m"
            ile[t["nazwa"]] = ile.get(t["nazwa"], 0) + 1
        nr = {}
        for t in wynik:
            if ile[t["nazwa"]] > 1:
                nr[t["nazwa"]] = nr.get(t["nazwa"], 0) + 1
                t["nazwa"] = f"{t['nazwa']}-{nr[t['nazwa']]}"
        return wynik

    # ---------- drogi, woda ----------
    def drogi(self):
        self.ulice, self.podjazdy, self.kladki = [], [], []
        l = self.l
        for r, g in self.warstwa("drogi"):
            if r.get("subtype") != "road" or r.get("class") not in SZEROKOSC:
                continue
            w = SZEROKOSC[r["class"]] * (0.7 if r.get("subclass") in ("driveway", "alley", "parking_aisle") else 1)
            pod, nad = [], []
            for k in r.get("level_rules") or []:
                (pod if (k.get("value") or 0) < 0 else nad if (k.get("value") or 0) > 0 else []).append(k.get("between") or [0, 1])
            if g.geom_type != "LineString":
                self.ulice.append((g, w, r["class"]))
                continue
            kawalek = lambda a, b: shapely.ops.substring(g, a, b, normalized=True)
            od = 0.0
            for a, b in sorted(pod):
                if a > od:
                    self.ulice.append((kawalek(od, a), w, r["class"]))
                od = b
            if od < 1:
                self.ulice.append((kawalek(od, 1), w, r["class"]))
            for a, b in nad:
                t = kawalek(a, b)
                if t.intersects(l.petla) and r["class"] in ("footway", "path", "steps") and t.length < 60:
                    srodek = t.intersection(l.petla).centroid
                    # chodnik poprowadzony po wiadukcie starego toru to nie osobna kładka
                    if any(LineString(gladka(o["punkty"])).distance(srodek) < 20 for o in self.o.get("tory_betonowe", [])):
                        continue
                    i, *_ = l.punkt(np.array(srodek.coords[0]))
                    self.kladki.append({"g": t, "i": int(i)})
            if w >= 4:
                for a, b in pod:
                    t = kawalek(a, b)
                    for poczatek in (True, False):
                        if (a if poczatek else 1 - b) * g.length < 25:
                            continue
                        c = np.array(t.coords[0] if poczatek else t.coords[-1])
                        kier = np.array(t.coords[0]) - np.array(t.coords[1]) if poczatek else np.array(t.coords[-1]) - np.array(t.coords[-2])
                        self._wjazd(c, kier / np.hypot(*kier), w)
        self.podjazdy.sort(key=lambda q: (q["x"], q["z"]))
        for k in self.p.get("kladki", []):
            self.kladki.append({"g": LineString(k["punkty"]), "i": int(l.punkt(np.mean(k["punkty"], 0))[0])})
        self.kladki.sort(key=lambda k: k["i"])

        woda = []
        for r, g in self.warstwa("woda"):
            if (r.get("level") or 0) < 0 or r.get("subtype") in ("spring",) or r.get("class") in ("wastewater", "swimming_pool"):
                continue
            if g.geom_type in ("LineString", "MultiLineString"):
                szer = {"river": 6, "canal": 4, "stream": 1.3}.get(r.get("class"))
                if not szer:
                    continue
                g = g.buffer(szer)
            woda.append(shapely.make_valid(g).intersection(self.obszar))
        woda = shapely.union_all(woda) if woda else Polygon()
        self.woda = [q for q in wielokaty(woda) if q.area > 900]

    def _wjazd(self, c, kier, w):
        """Wjazd do tunelu pod torem: zjazd ma być widoczny, ale nie może wejść w bandę ani w budynek."""
        l = self.l
        i, _, d = l.punkt(c)
        dl = 42.0
        zjazd = LineString([c, c + kier * dl]).buffer(w / 2 + 1.2, cap_style="flat")
        zajete = [b["q"] for b in self.domy] + [t["q"] for t in self.trybuny]
        if d > 160 or zjazd.intersects(self.pas.buffer(2)) or any(zjazd.intersects(q) for q in zajete):
            if d <= 160:
                self.zanotuj("pominięty wjazd do tunelu", "droga pod torem", i, powod="za mało miejsca na zjazd")
            return
        self.podjazdy.append({"x": c[0], "z": c[1], "kx": kier[0], "kz": kier[1], "w": w + 1, "dl": dl, "i": int(i)})

    def inne_tory(self):
        """Tor kartingowy i łączniki z mapy: leżą na ziemi jako asfalt, nie rosną na nich drzewa i nie należą do okrążenia."""
        return [q for r, g in self.warstwa("osm") if r.get("highway") == "raceway" and r.get("area") == "yes" for q in wielokaty(shapely.make_valid(g))]

    # ---------- drzewa ----------
    def drzewa(self):
        l, u = self.l, self.o["drzewa"]
        lasy = [q for r, g in self.warstwa("teren") if r.get("subtype") == "forest" for q in wielokaty(shapely.make_valid(g))]
        las = STRtree(lasy) if lasy else None
        self.lasy = lasy
        twarde = (
            [b["q"] for b in self.domy]
            + [t["q"] for t in self.trybuny]
            + [g.buffer(w / 2) for g, w, _ in self.ulice if w > 2.5]
            + [LineString(gladka(o["punkty"])).buffer(o["szerokosc"] / 2 + 1.5) for o in self.o.get("tory_betonowe", [])]
            + [LineString([(z["x"], z["z"]), (z["x"] + z["kx"] * z["dl"], z["z"] + z["kz"] * z["dl"])]).buffer(z["w"] / 2 + 5) for z in self.podjazdy]
            + self.woda
            + self.inne_tory()
        )
        twarde, pas = STRtree(twarde), shapely.prepared.prep(self.pas.buffer(u["zapas_m"]))
        zasieg, ile = u["zasieg_m"], u["ile"]
        lo, hi = l.X.min(0) - zasieg, l.X.max(0) + zasieg
        P = self.los.uniform(lo, hi, (u.get("proby", 260000), 2))
        d, _ = l.drzewo.query(P)
        P = P[(d < zasieg) & (self.los.random(len(d)) < np.clip(1.2 - d / zasieg, 0.12, 1))]
        ziel, g = self.zielen(P[:, 0], P[:, 1]), self.zdjecie(self.kolory[1], P[:, 0], P[:, 1])
        w_lesie = np.zeros(len(P), bool)
        if las is not None:
            w_lesie[las.query(shapely.points(P), predicate="intersects")[0]] = True
        szansa = np.where(w_lesie, 0.95 * (ziel > 0.25), np.clip((ziel - 0.45) * 4, 0, 1) * np.clip((0.09 - g) / 0.035, 0, 1) * 0.5)
        P = P[self.los.random(len(P)) < szansa]
        znane = [g.coords[0] for r, g in self.warstwa("teren") if r.get("class") == "tree" and g.geom_type == "Point"]
        for r, g in self.warstwa("teren"):
            if r.get("class") == "tree_row":
                for t in linie(g):
                    znane += [t.interpolate(q).coords[0] for q in np.arange(0, t.length, 9)]
        znane = np.array(znane) if znane else np.zeros((0, 2))
        if len(znane):
            znane = znane[l.drzewo.query(znane)[0] < zasieg]
            znane = znane[self.los.permutation(len(znane))[: ile // 3]]

        def wolne(P, zapas):
            zle = np.zeros(len(P), bool)
            pk = shapely.points(P)
            zle[twarde.query(pk, predicate="dwithin", distance=zapas)[0]] = True
            return P[~zle & ~np.array([pas.contains(q) for q in pk], bool)]

        znane = wolne(znane, 0.8) if len(znane) else znane
        P = wolne(P[: 3 * ile], 2.2)
        self.sad = np.vstack([znane, P[: max(0, ile - len(znane))]])

    # ---------- pobocza ----------
    def _bez_plam(self, c):
        """Pobocze zmienia się dużymi kawałkami: pojedyncze jasne piksele i cienie drzew znikają."""
        okno, n = round(24 / self.l.ds), self.l.n
        c = np.array([np.bincount(np.take(c, range(i - okno, i + okno + 1), mode="wrap"), minlength=3).argmax() for i in range(n)])
        start = next((i for i in range(n) if c[i] != c[i - 1]), None)
        if start is None:
            return c
        c = np.roll(c, -start)
        od = 0
        for i in range(1, n + 1):
            if i == n or c[i] != c[od]:
                if (i - od) * self.l.ds < 45:
                    c[od:i] = c[od - 1]
                od = i
        return np.roll(c, start)

    def pobocza(self):
        l = self.l
        self.klasy = np.zeros((2, len(PASY), l.n), int)
        T1, T0 = np.roll(l.T, -1, 0), np.roll(l.T, 1, 0)
        luk = gaussian_filter1d((T0[:, 0] * T1[:, 1] - T0[:, 1] * T1[:, 0]) / (2 * l.ds), 12 / l.ds, mode="wrap")
        pit, aleja, w_alei = l.dane.get("pit"), 0, None
        if pit:
            aleja = 1 if np.median(pit["lateral"]) > 0 else -1
            s = np.arange(l.n) * l.ds
            s = np.where(s > l.L / 2, s - l.L, s)
            w_alei = (s > min(pit["s"])) & (s < max(pit["s"]))
        for q, strona in enumerate((-1, 1)):
            for b, w in enumerate(PASY):
                P = l.X + l.N * strona * w
                r, g, bl = [self.zdjecie(k, P[:, 0], P[:, 1]) for k in self.kolory]
                ziel, jasno = self.zielen(P[:, 0], P[:, 1]), (r + g + bl) / 3
                # 0 trawa, 1 żwir, 2 asfalt
                c = np.where(ziel > 0.27, 0, np.where((jasno > 0.145) & (r / (bl + 1e-4) > 1.2), 1, 2))
                # asfalt od środka łuku to zwykle parking albo droga za bandą, a nie pobocze
                c = np.where((c == 2) & (luk * strona > 0.003), 0, c)
                # droga techniczna tuż za bandą nie może wyglądać jak asfalt przed nią
                if strona != aleja:
                    c = np.where((c == 2) & (w > l.banda[q] - 0.5), 0, c)
                # koło boksów kamyki widać tylko na placach, więc żwiru tam nie ma
                if aleja and strona == aleja:
                    c = np.where((c == 1) & w_alei, 2, c)
                self.klasy[q, b] = self._bez_plam(c)
        for k in self.p.get("pobocza", []):
            i = np.arange(round(k["od"] / l.ds), round(k["do"] / l.ds)) % l.n
            for b, w in enumerate(PASY):
                if k.get("blizej", 0) <= w <= k.get("dalej", 99):
                    self.klasy[0 if k["strona"] < 0 else 1, b, i] = {"trawa": 0, "zwir": 1, "asfalt": 2}[k["rodzaj"]]
        # najbliższa przeszkoda z boku, dla podglądu i kontroli
        self.odstep = np.full((2, l.n), 99.0)
        rzeczy = STRtree([b["q"] for b in self.domy if b["d"] < 80] + [t["q"] for t in self.trybuny] or [Polygon()])
        woda = STRtree(self.woda or [Polygon()])
        self.do_wody = np.full((2, l.n), 99.0)
        kroki = np.arange(4, 60, 1.5)
        for q, strona in enumerate((-1, 1)):
            pk = shapely.points((l.X[:, None] + l.N[:, None] * (strona * kroki[None, :, None])).reshape(-1, 2))
            for drzewo, cel in ((rzeczy, self.odstep), (woda, self.do_wody)):
                t = np.zeros(len(pk), bool)
                t[drzewo.query(pk, predicate="intersects")[0]] = True
                t = t.reshape(l.n, -1)
                cel[q] = np.where(t.any(1), kroki[t.argmax(1)], 99.0)

    # ---------- lotnisko i ruch na drodze ----------
    def okolica(self):
        """Droga z jadącymi samochodami i lotnisko w tle. Jezdnie jednokierunkowe mają w mapie kierunek jazdy."""
        opis = self.o.get("okolica")
        if not opis:
            return None
        dm = lambda P: np.round(np.asarray(P) * 10).astype(int).ravel().tolist()
        jezdnie = []
        ulice = [g for r, g in self.warstwa("drogi") if ((r.get("names") or {}).get("primary") or r.get("name")) in opis["ruch"] and g.geom_type == "LineString"]
        # kawałki jednej jezdni łączą się tam, gdzie koniec jednego jest początkiem następnego
        while ulice:
            c = list(ulice.pop(0).coords)
            while True:
                k = next((k for k, g in enumerate(ulice) if math.dist(g.coords[0], c[-1]) < 0.5), None)
                w = next((k for k, g in enumerate(ulice) if math.dist(g.coords[-1], c[0]) < 0.5), None) if k is None else None
                if k is not None:
                    c += list(ulice.pop(k).coords)[1:]
                elif w is not None:
                    c = list(ulice.pop(w).coords)[:-1] + c
                else:
                    break
            t = LineString(c).intersection(self.obszar)
            jezdnie += [e for e in linie(t) if e.length > 1000]
        jezdnie.sort(key=lambda e: (-round(e.length), e.coords[0]))
        lot = self.warstwa("okolica")
        rodzaj = lambda *k: [g for r, g in lot if r.get("class") in k]
        hale = [(r, q) for r, g in lot if r.get("class") not in ("international_airport", "runway", "taxiway", "apron", "airport_gate") for q in wielokaty(g)]
        return {
            "road": [dm(e.simplify(0.3).coords) for e in jezdnie],
            "strip": [dm(e.simplify(0.5).coords) for g in rodzaj("runway") for e in linie(g)],
            "taxi": [dm(e.simplify(0.5).coords) for g in rodzaj("taxiway") for e in linie(g)],
            "apron": [dm(q.simplify(1).exterior.coords[:-1]) for g in rodzaj("apron") for q in wielokaty(g)],
            # drogi kołowania po liniach z mapy, spisane w tor.json: z płyty na wschodni próg i z zachodniego końca na płytę
            "out": dm(opis["kolowanie"]["start"]),
            "home": dm(opis["kolowanie"]["powrot"]),
            "gates": dm([g.coords[0] for g in rodzaj("airport_gate")]),
            "halls": [[round(r.get("height") or (r.get("num_floors") or 0) * 4 or 11, 1), dm(orientuj(q.simplify(1)).exterior.coords[:-1])] for r, q in hale],
        }

    # ---------- obrazy podłoża ----------
    def podloze(self, ramka, px, dokladnie):
        x0, z0, x1, z1 = ramka
        m = (x1 - x0) / px
        g = np.arange(px // 4) * 4 + 2
        XX, ZZ = np.meshgrid(x0 + g * m, z0 + g * m)
        rgb = np.stack([self.zdjecie(k, XX, ZZ) for k in self.kolory])
        q = self.barwa(rgb)
        # zieleń z satelity jest prawie czarna, więc bierze jasność ze zdjęcia, a barwę z trawy
        w = np.clip((self.zielen(XX, ZZ) - 0.3) / 0.3, 0, 1) * 0.45
        trawa = np.array([0x6F, 0x7D, 0x3E])[:, None, None] / 255
        # przy jezdni jeden piksel zdjęcia miesza asfalt, piasek i trawę, a pobocze ma własny opis: trawa jest tam trawą
        d = self.l.drzewo.query(np.c_[XX.ravel(), ZZ.ravel()])[0].reshape(XX.shape)
        w = np.maximum(w, 0.7 * np.clip((44 - d) / 18, 0, 1))
        jasno = q.mean(0)
        jasno = np.where(d < 44, np.minimum(jasno, 0.27), jasno)
        q = q * (1 - w) + w * trawa * (0.45 + 1.15 * jasno / 0.38)
        ss = 2 if dokladnie else 1
        im = Image.fromarray((np.clip(q, 0, 1).transpose(1, 2, 0) * 255).astype(np.uint8)).resize((px * ss, px * ss), Image.BICUBIC)
        rys = ImageDraw.Draw(im)
        R = lambda c: [((a - x0) / m * ss, (b - z0) / m * ss) for a, b in c]

        def plama(g, kolor):
            for e in wielokaty(g):
                rys.polygon(R(e.exterior.coords), fill=kolor)

        def wstega(g, w, kolor):
            for e in linie(g):
                if len(e.coords) > 1:
                    rys.line(R(e.coords), fill=kolor, width=max(1, round(w / m * ss)), joint="curve")

        for r, g in self.warstwa("urzadzenia"):
            if r.get("class") == "parking":
                plama(g, (130, 130, 132))
        for r, g in self.warstwa("uzytkowanie"):
            if r.get("class") in ("pitch", "track"):
                plama(g, (82, 122, 62) if r.get("surface") != "clay" else (170, 96, 66))
        for g, w, c in self.ulice:
            if w > 2.5:
                wstega(g, w, (124, 124, 127) if c != "track" else (142, 128, 100))
            elif dokladnie:
                wstega(g, w, (158, 146, 120))
        for q in self.inne_tory():
            plama(q, (92, 92, 96))
        for o in self.o.get("tory_betonowe", []):
            wstega(LineString(gladka(o["punkty"])), o["szerokosc"], (150, 146, 136))
        for b in self.domy:
            # przy torze pobocze rozciąga ten obraz w bok, więc ciemny obrys domu wyszedłby na trawę
            if b["d"] > 48:
                plama(b["q"], (92, 88, 84))
        for r, g in self.warstwa("woda"):
            if r.get("class") in ("swimming_pool", "reflecting_pool"):
                plama(g, (70, 170, 196))
        for q in self.woda:
            plama(q, (44, 90, 99))
        return im.resize((px, px), Image.LANCZOS) if ss > 1 else im

    def maska(self, px=1024):
        """Czerwony: woda, zielony: światła nocą, niebieski: korony drzew."""
        m = (self.x1 - self.x0) / px
        R = lambda c: [((a - self.x0) / m, (b - self.z0) / m) for a, b in c]

        def pola(lista, wartosc):
            im = Image.new("L", (px, px), 0)
            for q in lista:
                ImageDraw.Draw(im).polygon(R(q.exterior.coords), fill=wartosc)
            return im

        woda = pola(self.woda, 255).filter(ImageFilter.GaussianBlur(0.6))
        sw = Image.new("L", (px, px), 0)
        for g, w, c in self.ulice:
            if w > 4 and c != "track":
                for e in linie(g):
                    ImageDraw.Draw(sw).line(R(e.coords), fill=235 if w > 9 else 150 if w > 6 else 60, width=max(1, round((w + 3) / m)))
        sw = Image.blend(sw.filter(ImageFilter.GaussianBlur(1)), sw.filter(ImageFilter.GaussianBlur(6)), 0.55)
        g = np.arange(256) * 4 + 2
        XX, ZZ = np.meshgrid(self.x0 + g * m, self.z0 + g * m)
        las = np.clip((self.zielen(XX, ZZ) - 0.5) * 5, 0, 1) * np.clip((0.085 - self.zdjecie(self.kolory[1], XX, ZZ)) / 0.03, 0, 1)
        las = np.asarray(Image.fromarray((las * 204).astype(np.uint8)).resize((px, px), Image.BICUBIC))
        las = np.maximum(las, np.asarray(pola(self.lasy, 230)))
        return Image.merge("RGB", (woda, sw, Image.fromarray(las).filter(ImageFilter.GaussianBlur(1))))

    # ---------- plik dla gry ----------
    def dane(self):
        l, t = self.l, self.teren
        TN = 170
        gx, gz = np.meshgrid(np.linspace(self.x0, self.x1, TN + 1), np.linspace(self.z0, self.z1, TN + 1))
        H = t.w(gx, gz)
        poziom = [float(np.percentile(t.w(*np.array(q.exterior.coords).T), 15)) - 0.8 for q in self.woda]
        lo, hi = l.X.min(0) - 360, l.X.max(0) + 360
        bok, sr = max(hi - lo), (lo + hi) / 2
        ib = [*(sr - bok / 2), *(sr + bok / 2)]
        ob = [self.x0, self.z0, self.x1, self.z1]

        def obraz(im, jakosc):
            f = io.BytesIO()
            im.save(f, "WEBP", quality=jakosc, method=6)
            return "data:image/webp;base64," + b64(f.getvalue())

        def kolor(q):
            c = q.centroid
            v = self.barwa(np.array([[self.zdjecie(k, [c.x], [c.y])[0]] for k in self.kolory]))[:, 0]
            # jeden piksel zdjęcia obejmuje dach, cień i plac, więc jego odcień jest niepewny: zostaje jasność i ślad barwy
            jasny = v.mean() > 0.6
            v = np.clip(v.mean() + (v - v.mean()) * (0 if jasny else 0.15) + np.array([0.02, 0.005, -0.02]) * (not jasny), 0, 1)
            return "".join(f"{int(e * 15.9):x}" for e in v)

        cm = lambda a: np.round(np.asarray(a) * 100).astype(int)
        skok = lambda a: [int(a[0]), b64(np.diff(a).astype("<i2").tobytes())]
        cwiartki = lambda a: b64((np.minimum(a, 60) * 4).astype(np.uint8).tobytes())
        d = {"id": l.dane["id"], "n": l.n, "ds": l.ds, "L": l.L}
        # tor z gry bierze stąd tylko otoczenie: nitkę i wysokości czyta z tego samego miejsca co auta
        if self.wgry:
            d["own"] = 1
        else:
            d |= {"x": skok(cm(l.X[:, 0])), "z": skok(cm(l.X[:, 1])), "y": skok(cm(t.jezdnia - t.podstawa))}
        d |= {
            "hw": [round(l.half, 2)],
            "lim": [cwiartki(a) for a in self.odstep],
            "wl": [cwiartki(a) for a in self.do_wody],
            "cls": [["".join(map(str, a[::4])) for a in s] for s in self.klasy],
            "band": PASY,
            "cor": [[str(k + 1), round(c["s"]), 1, c["name"]] for k, c in enumerate(l.dane["corners"])],
            "cross": None,
            "base": round(t.podstawa, 1),
            "ob": [round(float(v), 1) for v in ob],
            "ib": [round(float(v), 1) for v in ib],
            "TN": TN,
            "h": b64(np.clip(np.round(H * 10), -32000, 32000).astype("<i2").tobytes()),
            "wlev": round(float(np.median(poziom)), 1) if poziom else None,
            "wp": [[round(v, 1), pierscien(q.simplify(2).exterior.coords)] for q, v in zip(self.woda, poziom)][:60],
            "b": [
                [round(b["h"], 1), round(b["od"], 1), kolor(b["q"]), pierscien(b["q"].exterior.coords)]
                + ([it] if (it := [pierscien(i.coords) for i in b["q"].interiors if Polygon(i).area > 120][:2]) else [])
                for b in self.domy
            ],
            "st": [
                [round(e["h"], 1), pierscien(shapely.segmentize(e["q"], 22).exterior.coords), int(e["dach"]), e["nazwa"]]
                for e in self.trybuny
            ],
            "ov": [],
            "br": [],
            "mast": [],
            "bo": [],
            "tr": b64(np.round(self.sad).astype("<i2").tobytes()),
            "oval": [
                {
                    **{"w": o["szerokosc"], "h": o["pochylenie_m"], "up": o["nad_torem_m"]},
                    **({"hill": 1} if o.get("nasyp") else {}),
                    "p": np.round(gladka(o["punkty"]) * 10).astype(int).ravel().tolist(),
                }
                for o in self.o.get("tory_betonowe", [])
            ],
            "walk": [[l.s(k["i"]), round(k["g"].length / 2, 1)] for k in self.kladki],
            "dip": [[round(float(z[k]), 2) for k in ("x", "z", "kx", "kz", "w", "dl")] for z in self.podjazdy],
        }
        if okolica := self.okolica():
            d["around"] = okolica
        d["gi"] = obraz(self.podloze(ib, 2048, True), 80)
        d["go"] = obraz(self.podloze(ob, 1024, True), 78)
        d["ma"] = obraz(self.maska(), 86)
        return d

    def buduj(self):
        self.budynki()
        self.drogi()
        self.pobocza()
        self.drzewa()
        return self


def profil_svg(b):
    """Wykres wysokości: surowe odczyty z satelitów i poprawiony profil jezdni."""
    t, l = b.teren, b.l
    W, H, lewo, dol = 1200, 420, 56, 60
    s = np.arange(l.n) * l.ds
    ys = np.concatenate([*t.surowe.values(), t.jezdnia])
    lo, hi = np.floor(ys.min() / 5) * 5, np.ceil(ys.max() / 5) * 5
    X = lambda v: lewo + v / l.L * (W - lewo - 16)
    Y = lambda v: 34 + (hi - v) / (hi - lo) * (H - 34 - dol)
    lamana = lambda y, kolor, gr: (
        f'<polyline fill="none" stroke="{kolor}" stroke-width="{gr}" points="'
        + " ".join(f"{X(a):.1f},{Y(v):.1f}" for a, v in zip(s[::4], y[::4]))
        + '"/>'
    )
    e = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Arial,sans-serif" font-size="12">', f'<rect width="{W}" height="{H}" fill="#fff"/>']
    for n in b.teren.ocena(l.ds)["niepewne_odcinki"]:
        e.append(f'<rect x="{X(n["od"]):.1f}" y="34" width="{X(n["do"]) - X(n["od"]):.1f}" height="{H - 34 - dol}" fill="#f6e7c8"/>')
    for v in np.arange(lo, hi + 1, 5):
        e.append(f'<line x1="{lewo}" x2="{W - 16}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" stroke="#ddd"/><text x="{lewo - 8}" y="{Y(v) + 4:.1f}" text-anchor="end" fill="#555">{v:.0f} m</text>')
    for c in l.dane["corners"]:
        e.append(f'<line x1="{X(c["s"]):.1f}" x2="{X(c["s"]):.1f}" y1="34" y2="{H - dol}" stroke="#bbb" stroke-dasharray="3 3"/><text x="{X(c["s"]):.1f}" y="{H - dol + 18}" text-anchor="middle" fill="#333">{c["name"].replace("Variante", "V.")}</text>')
    barwy = {"teren": "#6f9fc8", "powierzchnia": "#e0a05a"}
    opisy = {"teren": "surowy EU-DEM", "powierzchnia": "surowy Copernicus GLO-30 (z drzewami i dachami)"}
    e += [lamana(y, barwy[k], 1.2) for k, y in t.surowe.items()] + [lamana(t.jezdnia, "#17181b", 3)]
    x = lewo
    for k, kolor in [*((opisy[k], barwy[k]) for k in t.surowe), ("jezdnia w grze", "#17181b"), ("odcinek niepewny", "#e8cf94")]:
        e.append(f'<rect x="{x}" y="12" width="14" height="8" fill="{kolor}"/><text x="{x + 20}" y="20" fill="#333">{k}</text>')
        x += 40 + 6.6 * len(k)
    e.append(f'<text x="{W / 2}" y="{H - 10}" text-anchor="middle" fill="#555">Droga od linii startu, od 0 do {l.L:.0f} m. Wysokości nad poziomem morza.</text></svg>')
    return "\n".join(e) + "\n"


def main():
    """Z dopiskiem --sprawdz niczego nie zapisuje, tylko porównuje wynik z plikami w repozytorium."""
    tor = Tor(sys.argv[1])
    b = Budowa(tor).buduj()
    d = b.dane()
    nazwa = d["id"].upper().replace("-", "_")
    cel = KATALOG / tor.opis.get("wynik", f"src/render/scene/city/{tor.id}.data.js")
    pliki = {
        cel: f"/* {tor.opis['nazwa']}: otoczenie toru. Plik robi `npm run tor -- buduj {tor.id}` z danych w tory/{tor.id}, nie zmieniaj go ręcznie.\n"
        f"   {'Źródła i licencje: docs/LICENCJE.md. Budynki, drogi i zieleń: © OpenStreetMap contributors, Overture Maps Foundation, ODbL.' if 'mapa' in tor.opis['zrodla'] else 'Miejsce jest zmyślone.'} */\n"
        f"export const {nazwa} = " + json.dumps(d, ensure_ascii=False, separators=(",", ":")) + ";\n"
    }
    if b.wgry:
        y = np.round((b.teren.jezdnia - b.teren.podstawa) * 100).astype(int).tolist()
        pliki[KATALOG / f"src/render/scene/heights/{tor.id}.ts"] = (
            f"/** {tor.opis['nazwa']}: wysokość jezdni w centymetrach w każdej próbce toru, liczona od najniższego miejsca. Tylko dla obrazu.\n"
            f" *  Plik robi `npm run tor -- buduj {tor.id}`, nie zmieniaj go ręcznie. */\n"
            f"// prettier-ignore\nexport const {nazwa}_HEIGHTS: readonly number[] = {json.dumps(y, separators=(',', ':'))};\n"
        )
    pliki[tor.folder / "profil.svg"] = profil_svg(b)
    bajty = pliki[cel].encode()
    raport = {
        "tor": tor.opis["nazwa"],
        "nitka": {"dlugosc_m": round(b.l.L, 2), "probki": b.l.n, "krok_m": round(b.l.ds, 4), **l_zgodnosc(b)},
        "wysokosci": b.teren.ocena(b.l.ds),
        "obiekty": {
            **{"budynki": len(b.domy), "trybuny": len(b.trybuny), "drzewa": len(b.sad), "zjazdy_pod_tor": len(b.podjazdy)},
            **{"kladki": len(b.kladki), "woda": len(b.woda)},
        },
        "trybuny": [{"id": f"trybuna-{t['nazwa']}", "s": t["s"], "wysokosc_m": round(t["h"], 1), "dach": bool(t["dach"])} for t in b.trybuny],
        "zmiany_wobec_mapy": sorted(b.zmiany, key=lambda q: (q["co"], q["s"], q["obiekt"])),
        "plik": {"nazwa": cel.relative_to(KATALOG).as_posix(), "bajty": len(bajty), "sha256": suma(bajty)},
    }
    pliki[tor.folder / "raport.json"] = json.dumps(raport, ensure_ascii=False, indent=2) + "\n"
    if "--sprawdz" in sys.argv:
        inne = [p.relative_to(KATALOG).as_posix() for p, tekst in pliki.items() if not p.exists() or p.read_bytes() != tekst.encode()]
        print("Budowanie daje inne pliki niż w repozytorium: " + ", ".join(inne) if inne else "Budowanie daje te same pliki co do bajtu.")
        sys.exit(1 if inne else 0)
    for p, tekst in pliki.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(tekst.encode())
    print(json.dumps({k: raport[k] for k in ("nitka", "wysokosci", "obiekty")}, ensure_ascii=False, indent=1))
    print(f"zmiany wobec mapy: {len(b.zmiany)}, plik: {len(bajty) / 1e6:.2f} MB")


def l_zgodnosc(b):
    """Odchyłka punktów źródła od nitki w grze, w metrach."""
    zrodlo = b.o["linia"].get("gps")
    if not zrodlo:
        return {}
    tekst = (KATALOG / zrodlo).read_text("utf8")
    p = [(float(a), float(c)) for a, c in re.findall(r"^\s*\[(-?\d+\.\d+), (-?\d+\.\d+)\],", tekst, re.M)]
    P = b.uklad.na_metry(p)
    d = np.array([b.l.petla.distance(shapely.Point(q)) for q in P])
    k = int(d.argmax())
    return {
        "punkty_zrodla": len(P),
        "odchylka_srednia_m": round(float(d.mean()), 2),
        "odchylka_najwieksza_m": round(float(d.max()), 2),
        "gdzie_s": b.l.s(b.l.punkt(P[k])[0]),
    }


import shapely.ops  # noqa: E402

main()
