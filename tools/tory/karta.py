"""Karta toru do dokumentacji: cała nitka na mapie z wolnych danych, wysokość na dystansie, nazwy zakrętów i liczby.

    node --experimental-strip-types tools/tory/karta.ts <tor> > /tmp/karta.json
    npm run tor -- podglad <tor> /tmp/podglad.png
    python tools/tory/karta.py /tmp/karta.json /tmp/podglad.png docs/grafika/tory/<tor>/karta.jpg

Potrzebuje matplotlib, którego nie ma w wymaganiach narzędzi toru, bo budowanie toru z niego nie korzysta.
"""

import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image

dane, podglad, wynik = sys.argv[1:4]
d = json.load(open(dane, encoding="utf-8"))
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11, "text.color": "#1c2126", "axes.edgecolor": "#8a9299"})
fig = plt.figure(figsize=(19.2, 10.8), dpi=100, facecolor="#f7f7f5")

im = Image.open(podglad).convert("RGB")
w = min(0.5, im.width / im.height * 1080 / 1920)
h = w * 1920 / 1080 * im.height / im.width
mapa = fig.add_axes((0, (1 - h) / 2, w, h))
mapa.imshow(im)
mapa.axis("off")

x0, szer = w + 0.045, 1 - w - 0.065
fig.text(x0, 0.93, d["nazwa"], fontsize=27, weight="bold")
fig.text(x0, 0.895, "Nitka, aleja, bandy i trybuny z gry na wolnych danych mapowych. Liczby na mapie to metry od linii startu.", color="#59636b")

os = fig.add_axes((x0, 0.47, szer, 0.33), facecolor="#f7f7f5")
os.fill_between(d["s"], min(d["y"]) - 5, d["y"], color="#c9d6df")
os.plot(d["s"], d["y"], color="#1f4e6b", lw=2)
os.set_xlim(0, d["s"][-1])
os.set_ylim(min(d["y"]) - 5, max(d["y"]) + 5)
for bok in ("top", "right"):
    os.spines[bok].set_visible(False)
os.grid(axis="y", color="#dfe2e4")
os.set_axisbelow(True)
os.set_ylabel("wysokość nad najniższym punktem (m)")
os.set_xlabel("dystans od linii startu (m)")
ile = len(d["y"])
napis = -1e9
for z in d["zakrety"]:
    s = z["s"]
    # sąsiednie zakręty bywają co kilkadziesiąt metrów, więc napisy się rozsuwają
    napis = max(s, napis + d["s"][-1] * 0.024)
    y = d["y"][min(ile - 1, round(s / d["s"][-1] * (ile - 1)))]
    os.plot([s], [y], "o", color="#c8402d", ms=5)
    os.annotate(z["nazwa"], (napis, max(d["y"]) * 1.02 + 5.5), rotation=38, ha="left", va="bottom", fontsize=10, annotation_clip=False)
for i, (nazwa, wartosc) in enumerate(d["liczby"]):
    kol, wiersz = i % 2, i // 2
    x = x0 + kol * szer / 2
    y = 0.355 - wiersz * 0.057
    fig.text(x, y, nazwa, color="#59636b", fontsize=11)
    fig.text(x, y - 0.024, wartosc, fontsize=14, weight="bold")
fig.text(x0, 0.03, d["zrodla"].replace(". Wys", ".\nWys"), fontsize=8.5, color="#59636b")
fig.savefig(wynik, dpi=100, pil_kwargs={"quality": 88})
