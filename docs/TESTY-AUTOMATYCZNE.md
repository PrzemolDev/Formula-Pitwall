# Testy automatyczne

Jedno narzędzie, `tools/dev/auto.ts`, uruchamia wyścigi bez obrazu, prawdziwą grę w przeglądarce i wszystkie istniejące testy. Każde uruchomienie zostawia raport. Istniejące testy i próby działają jak dawniej, narzędzie tylko je wybiera, uruchamia naraz i zbiera wyniki.

## Co kiedy uruchomić

| Polecenie                           | Kiedy                 | Co robi                                                                            |
| ----------------------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `npm run doctor`                    | na nowym komputerze   | co da się tu sprawdzić, próbna klatka, rodzaj renderera                            |
| `npm run test-quick`                | po małej poprawce     | typy, testy najbliższe zmienionym plikom, dwa krótkie wyścigi                      |
| `npm run test-standard`             | po skończonej funkcji | to samo szerzej, wszystkie scenariusze, powtarzalność, zgodność obrazu z symulacją |
| `npm run test-full`                 | przed oddaniem wersji | komplet Vitest, scenariusze, 100 wyścigów, menu, zdjęcia, karta graficzna          |
| `npm run test-full -- --wszystko`   | raz na wydanie        | jeszcze 43 próby w przeglądarce i cztery próby sieci                               |
| `npm run test-soak -- --minuty 60`  | w nocy                | wyścigi aż do limitu czasu                                                         |
| `npm run audit -- --sha … --baza …` | końcowa weryfikacja   | wskazany commit, cały zakres naraz, porównanie obrazu z odniesieniem, jeden raport |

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

Serie prób samego kierowcy liczą się bez obrazu, a przerwaną dokończy to samo polecenie. Z `--gra <folder>` liczą te same próby na innej wersji źródeł, więc wyniki da się porównać parami.

```
npm run serie-walki -- pojedynki --zapis <plik>        # dwóch ludzi, 5 okrążeń: obrona stała, wczesna, późna albo żadna
npm run serie-walki -- hamowanie --zapis <plik>        # dwa auta z przodu nagle hamują, różne wolne strony
npm run serie-walki -- grupy --zapis <plik>            # cztery auta od startu, z zamianą miejsc i charakterów
npm run poczatek -- --tor monza                        # start i pierwsza szykana: gdzie grupa traci do lidera
npm run luki -- --okr 10 --osiagi equal,varied --zapis <plik>  # pełne wyścigi: odstępy, zwycięstwa, mijanki
npm run luki -- --korzen <folder> --nazwa przed --zapis <plik> # te same wyścigi w innej kopii gry, do par
npm run kolejka-sc -- --tor monza                      # kolejka za Safety Carem z dogrzewaniem i bez
```

`karta` mierzy płynność w czterech scenach: suchy dzień i nocna ulewa, z 5 i próbnie z 22 autami. Najpierw raz tak, jak widzi ją gracz, czyli z limitem odświeżania ekranu, a potem trzy razy na zmianę bez limitu, żeby poznać zapas mocy karty. `test-full` robi tylko pomiar z limitem. Raport podaje medianę, rozrzut, najwolniejszy 1% klatek i to, czy laptop był na zasilaczu. O płynności dla gracza mówi pomiar z limitem: bez limitu karta pracuje z pełną kolejką i pojedyncze klatki mogą trwać dłużej. Progów jeszcze nie ma: najpierw trzeba poznać naturalny rozrzut na laptopie. `npm run auto -- karta --track spa` mierzy wybrany tor ze startem dziesięciu aut, w suchy dzień i w nocnej ulewie. `npm run auto -- karta --stawki --ile 1` porównuje 5 i 10 aut w tych samych czterech chwilach: na starcie, w nocnej ulewie, przy wspólnym zjeździe i na restarcie po Safety Car. Zjazd i restart są wymuszone. W paczce testowej robi to punkt 5 w `Testuj-Gre.cmd`.

Porównanie dużych serii, na przykład pięciu i dziesięciu aut albo dwóch wersji gry, robi `npm run seria`. Każdy wyścig zapisuje osobno, więc przerwaną serię dokończy to samo polecenie:

```bash
npm run seria -- --tor monza,monaco --okr 5,10 --auta 5,10 --pogoda dry,rain --ziarna 0-19 --zapis wyniki.jsonl
npm run seria -- --pogoda dynamic --niebo natural,cycle --okr 12 --zapis pogoda.jsonl  # zmienna pogoda
npm run seria -- --raport wyniki.jsonl,inne.jsonl      # wspólna tabela z gotowych zapisów
```

Czy służby zabierają każdy wrak i ile to trwa, sprawdza `npm run wraki`. Wypisuje wraki, które zostały na torze albo stały ponad minutę, oraz sprawne auta, które długo stoją:

```
npm run wraki -- --tor monza,spa --okr 3,10 --auta 5,10 --pogoda dry,rain --wypadek crash,none --ziarna 0-9
```

`node --experimental-strip-types tools/zjazd-w-deszczu.ts monza 12 1 3 cycle` jedzie ten sam wyścig dwa razy, ze zjazdem po przejściówki i bez niego, i rozbija różnicę na strefę boksów i tempo na torze.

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
  "expect": { "finished": { "eq": 5 }, "pits": { "min": 1 } },
  "sets": ["pogoda", "standard"]
}
```

- `field`: `gra` (piątka z gry i autopilot, który słucha inżyniera), `losowa`, `duza` (22 auta) albo `proba` z polem `trial` (gotowe próby z menu; podaj ich ziarno).
- `expect`: `finished`, `retired`, `pits`, `penaltySeconds`, `raceTime`, `longestStanding`, `topSpeedKmh` oraz `events.<rodzaj zdarzenia>`.
- Zmieniasz sens scenariusza: podnieś `version`.
- Dopóki gra nie zna ustawienia, scenariusz jest pomijany z nazwą brakującej funkcji.

Ujęcia są w `scenariusze/kamery.json`: krok symulacji, auto według miejsca, kierunek (`turn`), pochylenie od pionu (`tilt`), odległość i panele. Bez `dist` zostaje zwykła kamera gry. Krótkie sekwencje ruchu są w `scenariusze/sekwencje.json`: praca kół na tarce, przełączanie dokładności bolidu, iskry spod podłogi, cały tor i powrót. Próbę menu dla pory dnia i pogody umożliwiają przyciski z atrybutami `data-timeofday="night"` i `data-weather="rain"`, tak jak tory mają `data-track`.

## Porównywanie obrazu z wzorcem

Wzorce leżą tylko na komputerze, na którym je zatwierdzono: Git ich nie wysyła, bo są duże i widać na nich lokalne nazwy. Po świeżym pobraniu projektu porównanie jest więc pomijane, dopóki nie zatwierdzisz własnych. `wzorce-obrazu/programowy/` trzyma zatwierdzone zdjęcia czterech wariantów pogody na Monzy z pięciu ujęć. `npm run auto -- obraz` robi te same zdjęcia i zgłasza błąd, gdy zmieniło się więcej punktów, niż pozwala `tolerance` ujęcia w `kamery.json`, albo gdy zniknął panel. `test-full` i `pogoda` porównują zdjęcia, które i tak robią. Każde zdjęcie jest też sprawdzane bez wzorca: pusta klatka, brak paneli i tekstura, która się nie wczytała.

- Los, deszcz, mgła i kamera są w każdym przebiegu takie same, więc dwa przebiegi tej samej gry na tym samym komputerze dają 0% różnicy. Tolerancje są dlatego małe.
- Po błędzie otwórz `porownanie-*.png` w raporcie: wzorzec, obraz teraz i różnice na czerwono.
- Jeśli zmiana jest zamierzona, najpierw obejrzyj zdjęcia, a potem `npm run auto -- obraz --zapisz "powód zmiany"`. Powód, wersja gry i data zostają w `wzorce.json`. Nic innego nie zapisuje wzorców, a zdjęcie z błędem nie może nim zostać.
- Zmiana jazdy też zmienia obraz, bo auta stoją wtedy w innych miejscach. To nie jest usterka grafiki, tylko powód do nowych wzorców.
- Karta graficzna rysuje inaczej niż procesor, więc ma osobny folder `karta`. Na razie jest pusty.

## Obraz przed zmianą i po niej

`node --experimental-strip-types tools/obraz/ujecia.ts <gra.html> <plan.json> <folder>` robi zdjęcia tej samej chwili wyścigu z różną siłą dodatków graficznych. Plan, na przykład `tools/obraz/plan-etap-1.json`, podaje tor, pogodę, krok wyścigu i kamerę. Zamiast kroku można podać okrążenie i miejsce (`at`), a krok policzy się sam. Obok zdjęć powstaje `ujecia.json` z kamerą, krokiem, rozdzielczością i kosztem klatki. Ułożenie `poses` zmienia tylko obraz, na przykład stawia auto kołem na tarce, więc takie zdjęcie nie jest chwilą z wyścigu.

## Audyt: końcowa weryfikacja w osobnym wątku

```
npm run audit -- --sha <pełny SHA> --baza <pełny SHA zaakceptowanej wersji> --pr <link> --zmiany "co się miało zmienić"
```

Wątek, który programował, przekazuje: repozytorium, pełny SHA badanego commita, SHA ostatniej zaakceptowanej wersji, link do pull requesta i krótką listę zamierzonych zmian. Wątek testujący pobiera repozytorium raz i uruchamia to polecenie. `node_modules` doinstaluje się samo.

Co się dzieje po kolei:

1. Badany commit i wersja odniesienia trafiają do osobnych kopii w `.testy/audyt/kopie`. Narzędzie sprawdza SHA i czystość źródeł, a pliki w folderze projektu zostawia w spokoju. Nowszy `develop` nic w trakcie nie zmienia.
2. Każda potrzebna wersja gry buduje się raz. Obie sprawdza ten sam kod narzędzi i te same scenariusze. Jeśli w badanym commicie są inne niż w tym folderze, raport o tym mówi.
3. Na ekranie jest liczba wzorców obrazu: gotowych, brakujących i niezgodnych (inna przeglądarka albo nazwy z folderu `prywatne/`).
4. Zadania idą naraz jako osobne procesy z własnymi folderami. Awaria jednego nie zatrzymuje innych. Pomiar karty graficznej idzie sam na końcu. Liczbę zadań naraz ograniczają rdzenie (`--rownolegle`) i wolna pamięć bez jednego gigabajta (`--pamiec-gb`).
5. Raport `raporty/audyt-<sha>-…/audyt.md`, ten sam wynik w `audyt.json` i arkusz miniatur `arkusz.html` z obrazami `arkusz-*.png`.

Przerwany audyt dokończysz tym samym poleceniem. Czasy wszystkich przebiegów zostają w `przebiegi.json` i w raporcie. Gotowe zadanie jest użyte ponownie tylko wtedy, gdy zgadza się commit, narzędzia, scenariusze, Node, przeglądarka i renderer, a jego obrazy mają te same skróty. `--od-zera` liczy wszystko od nowa. `--zadania monza/noc-ulewa` powtarza jedno.

### Wzorce i porównanie z odniesieniem

- Gotowy wzorzec z `wzorce-obrazu/` ma pierwszeństwo. Różnica to `inne niż wzorzec` i wynik FAIL, jak dotąd.
- Bez wzorca to samo ujęcie powstaje także w wersji odniesienia: ta sama przeglądarka, renderer, rozmiar, kamera, pogoda, ziarno i krok, z nazwami demonstracyjnymi. To porównanie dwóch wersji (A/B). Daje `bez zmian względem odniesienia` albo `zmiana do oceny`, nigdy `zgodne ze wzorcem`.
- Bez wzorca i bez odniesienia zdjęcie ma stan `niepełne`, a cały wynik to NIEPEŁNY.
- Pusta klatka, brak tekstury i zniknięty panel są błędem zawsze, także po ocenie.
- Drobny element: gdy w którymś polu 24 × 24 punkty zmieniła się co najmniej czwarta część, jest alarm, nawet jeśli cały obraz mieści się w tolerancji.
- Łagodna zmiana barwy: gdy żaden punkt nie przekracza tolerancji, ale ponad 1% powierzchni przesunęło średni kolor o więcej niż 5 z 255, też jest alarm. Tak wychodzi na przykład inny odcień tarki.
- SSIM służy tylko do ustawienia kolejności oglądania. Niskie SSIM oznacza zmianę kształtu, a duży procent przy SSIM bliskim 1 zwykle zmianę światła albo barwy.

Ocenę wpisuje się po obejrzeniu arkusza. Skopiuj `ocena-do-wypelnienia.json` jako `ocena.json`, wpisz `"wynik": "dobrze"` albo `"usterka"` i opis, a potem powtórz polecenie. Klucz może być krótszy, na przykład `monza/noc-ulewa` albo `*`. Ocena nie tworzy wzorców: te nadal zatwierdza tylko `obraz --zapisz "powód"`.

`wzorce-obrazu/` i `prywatne/` nie są w repozytorium. Kto je ma, kładzie oba foldery w swoim klonie przed audytem. Bez nich audyt działa na nazwach demonstracyjnych i potrzebuje `--baza`.

Na drodze do ujęcia gra liczy ruch, ale nie rysuje klatek, których nikt nie ogląda. Obraz 3D na zdjęciu jest przez to taki sam co do punktu, a zdjęcia powstają ponad dwa razy szybciej. `npm run auto -- zdjecia … --kazda-klatka` rysuje wszystko i pozwala to sprawdzić po zmianie w `src/render`.

### Co robi GitHub Actions, a co audyt

| Zakres                                                                       | Actions         | Audyt                                            |
| ---------------------------------------------------------------------------- | --------------- | ------------------------------------------------ |
| Typy                                                                         | `Typy i format` | bierze wynik z Actions albo liczy sam            |
| Komplet Vitest w sześciu częściach                                           | `Testy 1–6 z 6` | każda część osobno: z Actions albo liczona tutaj |
| Format, prywatność, budowanie serwera, uruchomienie serwera                  | tak             | nie powtarza                                     |
| Jeden wyścig z obrazem i bez                                                 | `krotki-wyscig` | liczy sam, bo przeglądarka jest inna             |
| Wszystkie scenariusze z powtórką, 100 wyścigów, Monako z obrazem i bez, menu | nie             | tak                                              |
| Bandy narysowane i policzone                                                 | nie             | tak                                              |
| 60 zdjęć z trzech torów i sekwencje ruchu                                    | nie             | tak                                              |
| Karta graficzna                                                              | nie             | tylko na komputerze z kartą, inaczej NIEPEŁNY    |

Wynik Actions zastępuje zadanie tylko dla przebiegu `push` albo ręcznego z dokładnie tym samym SHA, gdy udało się właściwe zadanie i jego krok z poleceniem, a Node i system są te same. Zielony przebieg pull requesta nie wystarcza: sprawdza próbne scalenie, czyli inny commit niż ten na `develop`. Gdy przebieg jeszcze trwa, audyt robi w tym czasie resztę, a potem czeka najwyżej 5 minut i brakujące części liczy sam.

### Karta graficzna

Na laptopie `npm run audit -- --sha <ten sam SHA> --zadania karta`, około 80 sekund. Potem w chmurze to samo polecenie co wcześniej z dopiskiem `--laptop <raport.json>`, gdzie plik pochodzi z folderu `zadania/karta`. Raport z innego commita albo ze zmienionymi źródłami gry jest odrzucany. Podczas pomiaru nic innego nie może rysować na tym laptopie.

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
| `audit.ts`, `ci.ts`, `obrazy.ts`, `arkusz.ts`     | audyt: kopie commitów, zadania naraz, wznawianie, wyniki GitHub Actions, porównanie zdjęć, arkusz miniatur  |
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

## Paczka dla graczy

`npm run paczka -- <folder z node.exe i LICENSE>` buduje grę z bieżącego commita i składa `dist-paczka/Formula-Pitwall-….zip`. Zatrzymuje się, gdy są niezapisane zmiany, `node.exe` nie jest oficjalny albo w archiwum znalazłby się plik spoza listy, klucz, adres lub prywatne nagranie. Dopisek `--proba` pozwala złożyć próbną paczkę w trakcie pracy.

`npm run test:paczka -- <plik zip>` rozpakowuje ją do nowego folderu ze spacjami i polskimi znakami i sprawdza dokładnie te pliki:

| Próba       | Co sprawdza                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `zawartosc` | sumy plików, brak zapisów i sekretów, wersja w instrukcjach                                            |
| `okno`      | pytania w czarnym oknie, zajęty port, link dla znajomych                                               |
| `adres`     | co podaje serwer i czy po aktualizacji przeglądarka od razu ma nową grę                                |
| `solo`      | wyścigi na czterech torach bez restartu, nocna ulewa, rewanż, F8, ponowne uruchomienie, zero internetu |
| `strategia` | potwierdzenie i odwołanie zjazdu, dwa postoje, wyniki                                                  |

Każdą próbę można uruchomić osobno, także kilka naraz. Pozostałe testy działają na tej samej paczce po podaniu `PACZKA=<folder program>` dla `tools/test-sieci.mjs` i `GRA=<folder program>/gra.html` dla `tools/test-przegladarki.mjs`. Dwuklik `START.cmd` sprawdza się na Windows.
