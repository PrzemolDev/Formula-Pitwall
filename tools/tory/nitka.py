"""
Robi nitkę toru dla symulacji (src/sim/<id>Line.ts) z punktów GPS leżących w tory/<id>/zrodla.

    npm run tor -- nitka <tor>              zapisuje plik
    npm run tor -- nitka <tor> --sprawdz    tylko porównuje z tym, co leży w repozytorium

Metry są prawdziwe: elipsoida WGS84, bez rozciągania do długości oficjalnej. Pierwszy punkt źródła to linia startu, chyba
że opis toru podaje w linia.start_m, ile metrów za pierwszym punktem ona leży.
"""

import json
import sys

import numpy as np
from scipy.interpolate import CubicSpline

from wspolne import KATALOG, Tor, Uklad

KROK = 2.5


def nitka(tor):
    plik = tor.zrodla / tor.opis["linia"]["plik"]
    punkty = json.loads(plik.read_text("utf8"))["features"][0]["geometry"]["coordinates"]
    if punkty[0] == punkty[-1]:
        punkty = punkty[:-1]
    P = Uklad(tor.opis).na_metry([p[:2] for p in punkty])
    P = np.vstack([P, P[:1]])
    # dośrodkowy parametr krzywej: przechodzi przez każdy punkt i nie robi pętli przy gęstych punktach
    t = np.r_[0, np.cumsum(np.sqrt(np.hypot(*np.diff(P, axis=0).T)))]
    q = CubicSpline(t, P, bc_type="periodic")(np.linspace(0, t[-1], 200 * len(P)))
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    n = round(s[-1] / KROK)
    u = (np.arange(n) * s[-1] / n + tor.opis["linia"].get("start_m", 0)) % s[-1]
    return np.interp(u, s, q[:, 0]), np.interp(u, s, q[:, 1]), float(s[-1])


def modul(tor):
    x, z, dl = nitka(tor)
    nazwa = tor.id.upper()

    def tablica(co, a):
        liczby = [f"{v:.2f}".rstrip("0").rstrip(".").replace("-0", "0") if abs(v) < 0.005 else f"{v:.2f}".rstrip("0").rstrip(".") for v in a]
        wiersze = "\n".join("  " + ", ".join(liczby[i : i + 20]) + "," for i in range(0, len(liczby), 20))
        return f"// prettier-ignore\nexport const {nazwa}_{co}: readonly number[] = [\n{wiersze}\n];\n"

    ksztalt = tor.opis["linia"].get("autor", "f1-circuits (Tomislav Bacinger, MIT)")
    return (
        f"/**\n * Nitka toru {tor.opis['nazwa']}: środek jezdni co {dl / len(x):.3f} m, w metrach, x na wschód, z na południe.\n"
        f" * Kształt: {ksztalt}. Metry są prawdziwe, bez dociągania do długości oficjalnej.\n"
        f" * Plik robi `npm run tor -- nitka {tor.id}` z danych w tory/{tor.id}/zrodla, nie zmieniaj go ręcznie.\n */\n"
        f"/** Długość nitki przed wygładzeniem; w tych metrach opisany jest tor. */\nexport const {nazwa}_LENGTH = {dl:.1f};\n"
        + tablica("X", x)
        + tablica("Z", z)
    )


def main():
    tor = Tor(sys.argv[1])
    plik = KATALOG / "src/sim" / f"{tor.id}Line.ts"
    tekst = modul(tor)
    if "--sprawdz" in sys.argv:
        if not plik.exists() or plik.read_text("utf8") != tekst:
            raise SystemExit(f"{plik.name}: inny wynik niż w repozytorium")
        print(f"{plik.name}: zgodny")
        return
    plik.write_text(tekst, "utf8")
    print(f"{plik.name}: {len(tekst) / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
