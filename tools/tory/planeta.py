"""
Wybrane obiekty OpenStreetMap prosto z oficjalnej kopii planety (planet.osm.pbf w Amazon Open Data), bez pobierania całości.

Plik ma ponad 90 GB, ale obiekty leżą w nim po kolei według rodzaju i numeru. Szukamy więc przez połowienie: kilkanaście
małych odczytów na obiekt zamiast całego pliku. Potrzebne są numery dróg; widać je na mapie openstreetmap.org.
"""

import struct
import threading
import time
import zlib
from concurrent.futures import ThreadPoolExecutor

import requests

ADRES = "https://osm-planet-eu-central-1.s3.eu-central-1.amazonaws.com/planet/pbf/20{r}/planet-{w}.osm.pbf"
WEZEL, DROGA = 0, 1
OKNO = 200_000


def liczba(b, i):
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 127) << s
        s += 7
        if c < 128:
            return r, i


def pola(b):
    """Pola wiadomości protobuf: (numer, wartość)."""
    i = 0
    while i < len(b):
        k, i = liczba(b, i)
        if k & 7 == 0:
            v, i = liczba(b, i)
        elif k & 7 == 2:
            n, i = liczba(b, i)
            v, i = b[i : i + n], i + n
        else:
            n = 8 if k & 7 == 1 else 4
            v, i = b[i : i + n], i + n
        yield k >> 3, v


def lista(b):
    i, o = 0, []
    while i < len(b):
        v, i = liczba(b, i)
        o.append(v)
    return o


def zygzak(v):
    return (v >> 1) ^ -(v & 1)


class Planeta:
    def __init__(self, wydanie):
        self.adres = ADRES.format(r=wydanie[:2], w=wydanie)
        self.sesja = requests.Session()
        self.sesja.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=32, max_retries=5))
        self.rozmiar = int(self.sesja.head(self.adres, timeout=60).headers["Content-Length"])
        self.klucze = {}

    def czytaj(self, od, ile):
        for proba in range(6):
            try:
                r = self.sesja.get(self.adres, headers={"Range": f"bytes={od}-{min(self.rozmiar, od + ile) - 1}"}, timeout=60)
                if r.status_code == 206:
                    return r.content
            except requests.RequestException:
                pass
            time.sleep(1 + proba)
        raise RuntimeError(f"Nie da się czytać {self.adres} od {od}")

    def _naglowek(self, od):
        """Pierwszy blok danych od podanego miejsca: gdzie się zaczyna, gdzie są dane i ile ich jest."""
        while True:
            b, j = self.czytaj(od, OKNO), 0
            while (j := b.find(b"\x0a\x07OSMData", j)) >= 0:
                if j >= 4 and (n := struct.unpack(">I", b[j - 4 : j])[0]) < 64:
                    return od + j - 4, od + j + n, dict(pola(b[j : j + n]))[3]
                j += 1
            od += OKNO - 64

    def blok(self, od):
        p, dane, ile = self._naglowek(od)
        f = dict(pola(self.czytaj(dane, ile)))
        surowe = zlib.decompress(f[3]) if 3 in f else f[1]
        o = {"od": p, "do": dane + ile, "napisy": [], "grupy": [], 17: 100, 19: 0, 20: 0}
        for k, v in pola(surowe):
            if k == 1:
                o["napisy"] = [x for _, x in pola(v)]
            elif k == 2:
                o["grupy"].append(v)
            elif k in (17, 19, 20):
                o[k] = v
        return o

    def klucz(self, od):
        """(początek, koniec, (rodzaj, pierwszy numer)) bloku leżącego nie wcześniej niż od."""
        if od not in self.klucze:
            b = self.blok(od)
            k, v = next(pola(b["grupy"][0]))
            if k == 2:
                pierwszy = (WEZEL, zygzak(liczba(dict(pola(v))[1], 0)[0]))
            else:
                pierwszy = (k - 2 if k > 2 else WEZEL, dict(pola(v))[1])
            self.klucze[od] = b["od"], b["do"], pierwszy
        return self.klucze[od]

    def drogi(self, b):
        t = [s.decode("utf8") for s in b["napisy"]]
        for g in b["grupy"]:
            for k, v in pola(g):
                if k != 3:
                    continue
                f, numer, wezly = dict(pola(v)), 0, []
                for d in lista(f[8]):
                    numer += zygzak(d)
                    wezly.append(numer)
                yield f[1], {"opis": {t[x]: t[y] for x, y in zip(lista(f.get(2, b"")), lista(f.get(3, b"")))}, "wezly": wezly}

    def wezly(self, b):
        for g in b["grupy"]:
            for k, v in pola(g):
                if k != 2:
                    continue
                f, numer, lat, lon = dict(pola(v)), 0, 0, 0
                for a, y, x in zip(lista(f[1]), lista(f[8]), lista(f[9])):
                    numer, lat, lon = numer + zygzak(a), lat + zygzak(y), lon + zygzak(x)
                    yield numer, (round(1e-9 * (b[20] + b[17] * lon), 7), round(1e-9 * (b[19] + b[17] * lat), 7))

    def znajdz(self, rodzaj, numery):
        """Wszystkie szukane obiekty naraz: wspólne połowienie, żeby nie czytać tych samych miejsc kilka razy."""
        wynik, ile, zamek, koniec = {}, [0], threading.Lock(), threading.Event()
        bledy = []

        def zadanie(*a):
            with zamek:
                ile[0] += 1
            pula.submit(krok, *a)

        def krok(od, do, szukane):
            try:
                if do - od < 2 * OKNO:
                    while szukane:
                        p, nastepny, k = self.klucz(od)
                        k2 = self.klucz(nastepny)[2]
                        tu = {i for i in szukane if k <= (rodzaj, i) < k2}
                        if tu:
                            b = self.blok(p)
                            wynik.update((i, v) for i, v in (self.wezly(b) if rodzaj == WEZEL else self.drogi(b)) if i in tu)
                        szukane = [i for i in szukane if (rodzaj, i) >= k2]
                        od = nastepny
                    return
                srodek = (od + do) // 2
                p, _, k = self.klucz(srodek)
                if p >= do:
                    zadanie(od, srodek, szukane)
                    return
                przed = [i for i in szukane if (rodzaj, i) < k]
                po = [i for i in szukane if (rodzaj, i) >= k]
                if przed:
                    zadanie(od, p, przed)
                if po:
                    zadanie(p, do, po)
            except Exception as e:  # noqa: BLE001
                bledy.append(e)
            finally:
                with zamek:
                    ile[0] -= 1
                    if not ile[0]:
                        koniec.set()

        with ThreadPoolExecutor(24) as pula:
            zadanie(self._naglowek(300)[0], self.rozmiar - 2_000_000, sorted(numery))
            koniec.wait()
        brak = set(numery) - set(wynik)
        if bledy or brak:
            raise SystemExit(f"OpenStreetMap: nie znaleziono {sorted(brak)[:9]} {bledy[:1]}")
        return wynik
