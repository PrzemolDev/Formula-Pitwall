# Testy automatyczne

Jedno narzędzie, `tools/dev/auto.ts`, uruchamia wyścigi bez obrazu, prawdziwą grę w przeglądarce i wszystkie istniejące testy. Każde uruchomienie zostawia raport. Istniejące testy i próby działają jak dawniej, narzędzie tylko je wybiera, uruchamia naraz i zbiera wyniki.

## Co kiedy uruchomić

| Polecenie                          | Kiedy                 | Co robi                                                                            |
| ---------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `npm run doctor`                   | na nowym komputerze   | co da się tu sprawdzić, próbna klatka, rodzaj renderera                            |
| `npm run test-quick`               | po małej poprawce     | typy, testy najbliższe zmienionym plikom, dwa krótkie wyścigi                      |
| `npm run test-standard`            | po skończonej funkcji | to samo szerzej, wszystkie scenariusze, powtarzalność, zgodność obrazu z symulacją |
| `npm run test-full`                | przed oddaniem wersji | komplet Vitest, scenariusze, 100 wyścigów, menu, zdjęcia, karta graficzna          |
| `npm run test-full -- --wszystko`  | raz na wydanie        | jeszcze 43 próby w przeglądarce i cztery próby sieci                               |
| `npm run test-soak -- --minuty 60` | w nocy                | wyścigi aż do limitu czasu                                                         |

Pojedyncze rzeczy: `npm run auto -- pomoc` wypisuje polecenia, a `npm run auto -- lista` scenariusze i ujęcia.

```
npm run auto -- zmienione                              # co się zmieniło i jakie testy tego dotyczą
npm run auto -- wyscig --track monaco --laps 5 --seed 7 --tempo attack
npm run auto -- wyscig --okno --predkosc 4             # widoczna gra, prowadzi ją autopilot
npm run auto -- scenariusz safety-car vsc
npm run auto -- seria --ile 100 --od 0                 # ziarna są w raporcie
npm run auto -- ponow raporty/<folder>                 # tylko nieudane wyścigi, te same ziarna
npm run auto -- odtworz raporty/<folder>/<plik>.zapis.json --krok 5000
npm run auto -- zdjecia krotki-monako --camera opona,zakret
npm run auto -- obraz noc-ulewa --camera zakret        # zdjęcie porównane z zatwierdzonym wzorcem
npm run auto -- pogoda --track monaco                  # dzień i noc × sucho i ulewa, plansze 2 × 2
npm run auto -- przegladarka --zmienione               # próby dotyczące zmienionych plików
npm run auto -- przegladarka boksy postoj --watki 3
npm run auto -- siec krotki caly wypadek laczona ulewa scenariusz  # różne porty, więc idą naraz
```

`karta` mierzy płynność w czterech scenach: suchy dzień i nocna ulewa, z 4 i próbnie z 22 autami. Najpierw raz tak, jak widzi ją gracz, czyli z limitem odświeżania ekranu, a potem trzy razy na zmianę bez limitu, żeby poznać zapas mocy karty. `test-full` robi tylko pomiar z limitem. Raport podaje medianę, rozrzut, najwolniejszy 1% klatek i to, czy laptop był na zasilaczu. O płynności dla gracza mówi pomiar z limitem: bez limitu karta pracuje z pełną kolejką i pojedyncze klatki mogą trwać dłużej. Progów jeszcze nie ma: najpierw trzeba poznać naturalny rozrzut na laptopie.

## Wynik i kod wyjścia

`raporty/<znacznik>/raport.md` jest dla człowieka, `raport.json` dla programu, `przebieg.txt` powstaje na bieżąco i zostaje także po awarii.

| Wynik    | Kod | Znaczenie                                                              |
| -------- | --- | ---------------------------------------------------------------------- |
| PASS     | 0   | wszystko, co ten zestaw sprawdza, jest dobrze                          |
| FAIL     | 1   | gra zrobiła coś innego, niż powinna                                    |
| ERROR    | 2   | sama próba się nie udała: limit czasu, brak programu, zajęty port      |
| NIEPEŁNY | 3   | wymaganej próby nie dało się wykonać, na przykład bez karty graficznej |

W chmurze `test-full` kończy się wynikiem NIEPEŁNY, bo nie ma tam karty graficznej. To celowe. Przy każdym błędzie w raporcie jest pierwszy zły krok, wartość oczekiwana i rzeczywista oraz gotowa komenda.

## Jak pracować po zmianie

1. `npm run test-quick`.
2. Przy błędzie powtórz dokładnie ten przypadek komendą z raportu, popraw i powtórz go jeszcze raz.
3. Dopisz test regresji albo scenariusz. Nie luzuj progu tylko po to, żeby było zielono.
4. `npm run test-standard`, a przed wydaniem `test-full`.

Narzędzie pamięta odciski plików z ostatniego zielonego przebiegu w `.testy/`, dlatego wybór testów działa bez Gita. Wybór w `test-quick` jest skrótem: raport zawsze wymienia testy, których nie uruchomił.

## Co sprawdza każdy wyścig

Po każdym kroku: poprawne liczby, prędkość, opony i bateria w zakresie, nadwozia nie nachodzą na siebie, nikt nie stoi na torze dłużej niż 60 s. Postój w alei i wycofane auto są dozwolone. Na końcu: każdy ma metę albo wycofanie, miejsca są kolejne, zwycięzca ma komplet okrążeń, suma okrążeń daje czas. Granice są w `LIMITS` w `tools/dev/race.ts`.

## Scenariusze

Plik JSON w `scenariusze/`. Nazwy ustawień są takie jak w `RaceSetup`, więc nowe pole gry działa bez zmian w narzędziu.

```json
{
  "id": "noc-ulewa",
  "version": 1,
  "track": "monza",
  "laps": 10,
  "seed": 5,
  "setup": { "timeOfDay": "night", "weather": "rain" },
  "tyresAlways": "W",
  "expect": { "finished": { "eq": 4 }, "pits": { "min": 1 } },
  "sets": ["pogoda", "standard"]
}
```

- `field`: `gra` (czwórka z gry i autopilot, który słucha inżyniera), `losowa`, `duza` (22 auta) albo `proba` z polem `trial` (gotowe próby z menu; podaj ich ziarno).
- `expect`: `finished`, `retired`, `pits`, `penaltySeconds`, `raceTime`, `longestStanding`, `topSpeedKmh` oraz `events.<rodzaj zdarzenia>`.
- Zmieniasz sens scenariusza: podnieś `version`.
- Dopóki gra nie zna ustawienia, scenariusz jest pomijany z nazwą brakującej funkcji.

Ujęcia są w `scenariusze/kamery.json`: krok symulacji, auto według miejsca, kierunek (`turn`), pochylenie od pionu (`tilt`), odległość i panele. Bez `dist` zostaje zwykła kamera gry. Próbę menu dla pory dnia i pogody umożliwiają przyciski z atrybutami `data-timeofday="night"` i `data-weather="rain"`, tak jak tory mają `data-track`.

## Porównywanie obrazu z wzorcem

Wzorce leżą tylko na komputerze, na którym je zatwierdzono: Git ich nie wysyła, bo są duże i widać na nich lokalne nazwy. Po świeżym pobraniu projektu porównanie jest więc pomijane, dopóki nie zatwierdzisz własnych. `wzorce-obrazu/programowy/` trzyma zatwierdzone zdjęcia czterech wariantów pogody na Monzy z pięciu ujęć. `npm run auto -- obraz` robi te same zdjęcia i zgłasza błąd, gdy zmieniło się więcej punktów, niż pozwala `tolerance` ujęcia w `kamery.json`, albo gdy zniknął panel. `test-full` i `pogoda` porównują zdjęcia, które i tak robią. Każde zdjęcie jest też sprawdzane bez wzorca: pusta klatka, brak paneli i tekstura, która się nie wczytała.

- Los, deszcz, mgła i kamera są w każdym przebiegu takie same, więc dwa przebiegi tej samej gry na tym samym komputerze dają 0% różnicy. Tolerancje są dlatego małe.
- Po błędzie otwórz `porownanie-*.png` w raporcie: wzorzec, obraz teraz i różnice na czerwono.
- Jeśli zmiana jest zamierzona, najpierw obejrzyj zdjęcia, a potem `npm run auto -- obraz --zapisz "powód zmiany"`. Powód, wersja gry i data zostają w `wzorce.json`. Nic innego nie zapisuje wzorców, a zdjęcie z błędem nie może nim zostać.
- Zmiana jazdy też zmienia obraz, bo auta stoją wtedy w innych miejscach. To nie jest usterka grafiki, tylko powód do nowych wzorców.
- Karta graficzna rysuje inaczej niż procesor, więc ma osobny folder `karta`. Na razie jest pusty.

## Obraz przed zmianą i po niej

`node --experimental-strip-types tools/obraz/ujecia.ts <gra.html> <plan.json> <folder>` robi zdjęcia tej samej chwili wyścigu z różną siłą dodatków graficznych. Plan, na przykład `tools/obraz/plan-etap-1.json`, podaje tor, pogodę, krok wyścigu i kamerę. Zamiast kroku można podać okrążenie i miejsce (`at`), a krok policzy się sam. Obok zdjęć powstaje `ujecia.json` z kamerą, krokiem, rozdzielczością i kosztem klatki. Ułożenie `poses` zmienia tylko obraz, na przykład stawia auto kołem na tarce, więc takie zdjęcie nie jest chwilą z wyścigu.

## Zgłoszenie błędu z gry (F8)

F8 w grze zapamiętuje obraz i stan z tej chwili, a potem pokazuje pole opisu. Ten sam przycisk jest w oknie F2 i w ustawieniach. Plik `BugReport-<data>.zip` trafia do folderu Pobrane i nic nie jest wysyłane. Przeglądarka nie pozwala grze otworzyć folderu na dysku, więc okno podpowiada Ctrl+J.

```
npm run auto -- zgloszenie BugReport-….zip            # odtwarza wyścig i porównuje ostatnie 20 sekund z tym, co było u gracza
npm run auto -- zgloszenie BugReport-….zip --obraz    # do tego zdjęcia 10, 5, 2 i 0 sekund przed zgłoszeniem
```

Raport podaje opis gracza, komunikaty błędów z gry i decyzje wszystkich kierowców z ostatnich 20 sekund (`decyzje.json`). Gdy przebieg się różni, wynikiem jest FAIL z pierwszą różną chwilą. Zgłoszenie z innej wersji modelu jazdy daje ERROR z nazwą wersji, której trzeba użyć.

Z pliku usuwane są nazwy graczy, foldery, adresy i kod pokoju (`src/app/bug-report.ts`). Napisy i obrazki, które gracz sam umieścił na bolidzie, widać na zdjęciu, a opis zostaje taki, jak go wpisano, bez folderów i adresów.

## Jak to działa

| Plik                                              | Co robi                                                                                                     |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `auto.ts`                                         | polecenia i zestawy                                                                                         |
| `scenario.ts`, `race.ts`, `pool.ts`               | scenariusze, wyścig bez obrazu z kontrolą, wyścigi w wątkach z limitem czasu                                |
| `browser.ts`, `picture.ts`, `visual.ts`, `png.ts` | Edge albo Chrome bez dodatkowych bibliotek, prowadzenie gry przez `window.pitwall`, zdjęcia, menu, zgodność |
| `suites.ts`                                       | typy, Vitest, próby w przeglądarce i sieci, wybór po zmianach                                               |
| `report.ts`, `env.ts`, `zip.ts`                   | raport, wersja kodu, komputer                                                                               |
| `paczka.ts`, `paczka-testy/`                      | folder na laptop z `Testuj-Gre.cmd`                                                                         |

Przeglądarka działa w oknie prywatnym na własnym profilu i jest sterowana kanałem procesu, bez otwartego portu. Profile leżą w stałych folderach `pitwall-profil-1`, `-2` w folderze tymczasowym, bo programy antywirusowe potrafią zablokować kasowanie plików profilu. Nie wracaj do nowego folderu przy każdym przebiegu. Ustawienia i zapisy gracza zostają nietknięte. Zrzut obejmuje tylko stronę gry.

Po Ctrl+C i po limicie czasu narzędzie zamyka wszystkie procesy, które samo uruchomiło. Cudzych nie rusza: gdy port próby sieci jest zajęty, próba kończy się wynikiem ERROR z numerem portu.

Autopilot gra bez obrazu, a okno gry dostaje jego polecenia. Dlatego `zgodnosc` porównuje dwa niezależne przebiegi: gra liczy wyścig na nierównych klatkach, a Node.js odtwarza jej zapis.

## Kilka wątków naraz

Każdy wątek pracuje na własnej kopii (`git worktree add ../gra-pogoda` albo osobny folder ze źródłami) z własnym `npm ci`. Wtedy budowanie, `.testy/` i `raporty/` się nie mieszają. Próby sieci mają stałe porty 6100 do 6403, więc na jednym komputerze uruchamiaj je tylko z jednej kopii naraz.

## Czego się spodziewać po czasach

Zmierzone 29.12.2026 na wersji 0.4.5. Chmura: 4 rdzenie, bez karty graficznej. Laptop: 10 rdzeni, osobna karta graficzna, zasilacz.

| Co              | Chmura                             | Laptop         |
| --------------- | ---------------------------------- | -------------- |
| `test-quick`    | 4 s, a po zmianie w symulacji 15 s | 3 s            |
| `test-standard` | 40 s                               | nie mierzono   |
| `test-full`     | 6 min                              | 2 min          |
| 100 wyścigów    | 35 s, 3 naraz                      | 23 s, 12 naraz |

Komplet Vitest zajmuje w chmurze 219 s, z czego dwa pliki wyznaczają koniec: `stewards.test.ts` (108 s) i `trasy.test.ts` (59 s). Podzielenie `stewards.test.ts` na dwa pliki skróci każdy pełny przebieg, bo Vitest rozdziela pracę plikami.

## Pakiet na laptop

`npm run paczka-testy -- <folder z node.exe i LICENSE> <folder wynikowy>` składa folder z grą, narzędziem i Node.js. Na laptopie klika się `Testuj-Gre.cmd`, a wynikiem jest jeden plik `raporty\OSTATNI-RAPORT.zip`. Paczka zawiera ostatni przebieg i ostatni pełny test ze zdjęciami. W pakiecie są stany końcowe policzone w chmurze, więc laptop sprawdza, czy ten sam wyścig daje tam to samo co do bitu.
