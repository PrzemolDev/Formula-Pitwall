# Nowy tor krok po kroku

Jedna droga od danych o prawdziwym miejscu do toru w grze. Pasuje do toru w mieście, w parku i w górach. Wzorem jest `tory/monza`, a do nauki służy `tory/przyklad`: mały, zmyślony tor ze wzniesieniem, wiaduktem, drogą pod jezdnią i zamkniętą pętlą. Przykładu nie ma w menu.

Najważniejsza zasada: **otoczenie dopasowuje się do toru jazdy, a nie odwrotnie**. Budowanie nie zmienia nitki, szerokości, band, alei ani niczego, od czego zależy wyścig.

## Trzy rodzaje plików

| Co                     | Gdzie                                                                      | Kto zmienia                      |
| ---------------------- | -------------------------------------------------------------------------- | -------------------------------- |
| dane źródłowe          | `tory/<tor>/zrodla`                                                        | tylko `npm run tor -- pobierz`   |
| opis i poprawki autora | `tory/<tor>/tor.json`, `tory/<tor>/poprawki.json`                          | człowiek, każda zmiana z powodem |
| zbudowane pliki        | `src/render/scene/city/<tor>.data.js`, `heights/<tor>.ts`, raport i profil | tylko `npm run tor -- buduj`     |

Ponowne budowanie nigdy nie kasuje poprawek, bo leżą osobno. Ten sam zestaw plików daje zawsze te same bajty.

## Polecenia

```
npm run tor -- pobierz <tor>              dane do tory/<tor>/zrodla; jedyny krok, który potrzebuje sieci
npm run tor -- nitka <tor>                nitka dla symulacji (src/sim/<tor>Line.ts) z punktów GPS w zrodla; --sprawdz tylko porównuje
npm run aleje -- <tor>                    aleja serwisowa z tory/<tor>/aleja.json; --sprawdz tylko porównuje
npm run tor -- buduj <tor>                plik dla gry, raport.json i profil.svg
npm run tor -- buduj <tor> --sprawdz      czy budowanie daje to samo, co leży w repozytorium
npm run tor -- sprawdz [tor]              kontrola bez przeglądarki i bez Pythona
npm run tor -- podglad <tor> plik.png     widok z góry; na końcu można podać odcinek w metrach
npm run tor -- widok <tor> <folder> "prima:690,0,150,50,0"     zdjęcie w prawdziwej grze, po npm run build:plik
```

Pobieranie, budowanie i podgląd potrzebują Pythona 3 z pakietami z `tools/tory/wymagania.txt`. Wersje są przypięte, bo od nich zależą bajty wyniku. Inny program niż `python3` wskazuje zmienna `PYTHON`.

## 1. Opis toru: `tor.json`

```json
{
  "id": "nowy",
  "nazwa": "Pełna nazwa toru",
  "sezon": 2026,
  "konfiguracja": "układ Grand Prix używany od … r.",
  "rodzaj": "park",
  "ziarno": 7,
  "linia": { "z_gry": true, "gps": "src/sim/nowyGps.ts" },
  "uklad": {
    "srodek": [9.2866, 45.6234],
    "skala": 1.0018,
    "dlaczego_skala": "…",
    "obszar": [-2370, -2340, 2710, 2740]
  },
  "zrodla": {
    "mapa": { "wydanie": "2026-12-16.0" },
    "wysokosci": { "krok": 10 },
    "satelita": { "scena": "32/T/NR/2026/7/S2A_32TNR_20260731_1_L2A" }
  },
  "wysokosci": { "okno_m": 260, "kwantyl": 22, "wygladzenie_m": 75, "drzewa_m": 50 },
  "budynki": { "zapas_m": 2.2, "zasieg_m": 900, "wysokosc_m": 7, "najwiecej": 1600 },
  "trybuny": { "zapas_m": 4, "najmniej_m2": 90, "najdalej_m": 32, "dach": [] },
  "drzewa": { "ile": 10000, "zasieg_m": 430, "zapas_m": 6 },
  "tory_betonowe": []
}
```

- **`sezon` i `konfiguracja`** mówią, który układ odtwarzamy. Tor zmienia się z roku na rok, więc bez tego nie wiadomo, z czym porównywać.
- **`linia`**: `z_gry: true` znaczy, że nitka jest już w `src/sim/track.ts` i stamtąd pochodzi. Tor w budowie może mieć `z_gry: false`, `polszerokosc` i własne `punkty`.
- **`uklad`**: x na wschód, z na południe, metry od środka. Środek i skala muszą być takie same jak przy wczytywaniu nitki do gry. Gra rozciąga rzut GPS do oficjalnej długości, więc otoczenie rozciąga się tak samo. `obszar` ma być kwadratem.
- **`elipsoida: true`** w `uklad` liczy metry na elipsoidzie WGS84. Używaj jej w nowych torach: na kuli tor w Belgii był o 0,3% za wąski w kierunku wschód-zachód, a tor w Brazylii o 0,4% za długi w kierunku północ-południe. Monza zostaje na kuli, bo jej otoczenie jest dopasowane do starszej nitki.
- **`zrodla.nitka`** i **`linia.plik`**: kształt toru z f1-circuits (MIT) z przypiętego commita. `nitka` robi z niego plik dla symulacji.
- **`nachylenie_max_proc`**: dozwolone nachylenie, gdy prawdziwa droga jest bardziej stroma niż 12%, jak Raidillon.
- **`tory_betonowe`**: stare tory i wiadukty. `nad_torem_m` większe od zera robi jeden wiadukt nad jezdnią, a zero kładzie drogę na ziemi. Każdy koniec schodzi do ziemi.

- **`tory_betonowe` z `"nasyp": true`**: wiadukt, do którego droga dojeżdża po prawdziwym nasypie z danych wysokości. Płyta podnosi się nad ziemię tylko tyle, ile brakuje.
- **`zrodla.osm`**: numery dróg z OpenStreetMap, gdy tor jest tam narysowany. `planeta.py` wyjmuje je z oficjalnej kopii planety, bez pobierania całego pliku.
- **`zrodla.reczne`**: pliki, które powstały z pomiaru autora, a nie z pobrania. Muszą mieć w `spis.json` źródło, licencję, datę i sumę.
- **`wysokosci.grunt`**: dokładniejszy model gruntu zamiast siatki 30 m.
- **`okolica`**: ruch i lotnisko za ogrodzeniem. `zrodla.okolica` podaje ramkę do pobrania, `ruch` nazwy ulic z samochodami, a `kolowanie` drogi samolotów spod terminalu na pas i z powrotem.

Dwa polecenia dla torów z dokładną mapą: `npm run tor -- bandy <tor>` zapisuje barierki z mapy do `src/render/scene/rails/<tor>.ts`, a `npm run tor -- makieta <tor>` składa samodzielną stronę HTML z nitką, wysokościami i wymiarami.

### Skala i długości

Nie wyrównuj liczb na siłę. Każdy tor ma kilka długości i każda z nich jest poprawna:

| Tor        | dane, m | w symulacji, m | oficjalnie (menu), m | dlaczego się różnią                                                                                                |
| ---------- | ------- | -------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Monza      | 5782,6  | 5793,0         | 5793                 | wygładzony ślad GPS jest rozciągnięty o 0,18% do długości oficjalnej, a otoczenie razem z nim                      |
| Monako     | 3329,8  | 3298,7         | 3337                 | nitka zostaje na miejscu, bo tuż obok stoją domy; wygładzenie ścina ciasne zakręty, więc droga jest trochę krótsza |
| Spielberg  | 4306,1  | 4298,9         | 4326                 | jak w Monako                                                                                                       |
| Spa        | 6993,9  | 6989,8         | 7004                 | prawdziwe metry bez dociągania: punkty GPS leżą rzadziej niż pomiar, a wygładzenie ścina szykany                   |
| Interlagos | 4293,0  | 4289,7         | 4309                 | prawdziwe metry bez dociągania, tak jak w Spa                                                                      |
| Poznań     | 4080,2  | 4078,3         | 4083                 | pomiar środka między białymi liniami na zdjęciu lotniczym, bez dociągania                                          |

Metry z mapy (zakręty, sektory, DRS) przelicza `buildTrack`. W otoczeniu nie przeliczaj ich drugi raz.

## 2. Dane i licencje

| Warstwa                               | Źródło                       | Dokładność                                                           |
| ------------------------------------- | ---------------------------- | -------------------------------------------------------------------- |
| budynki, trybuny, drogi, woda, zieleń | Overture Maps, OpenStreetMap | obrys zwykle dobry do kilku metrów, wysokość często nieznana         |
| teren                                 | AWS Terrain Tiles            | siatka około 30 m; nie widać garbów ani tarek                        |
| kontrola wysokości                    | Copernicus DEM GLO-30        | powierzchnia razem z drzewami i dachami, więc nie służy do budowania |
| kolory, żwir i asfalt poboczy         | Sentinel-2                   | piksel 10 m: duże pułapki tak, wąskie pasy nie                       |

Przed dodaniem źródła sprawdź osobno, czy wolno je **przerabiać** i czy wolno je **przekazywać dalej**. Potem wpisz je do `docs/LICENCJE.md`. Kontrola nie przepuści pliku bez źródła, licencji, daty i sumy. Map FIA, zdjęć z internetu i materiałów z innych gier nie dodajemy: mapę wolno obejrzeć i odczytać z niej metry, ale nie wolno jej przerysować ani wysłać.

Gra nie łączy się z żadną mapą. Wszystko, co ciężkie, liczy się wcześniej, a zbudowany plik wczytuje się dopiero po wybraniu toru.

### Gotowy model albo skan

Legalny model 3D lub skan laserowy też pasuje do tej drogi:

1. Zapisz licencję i autora, zanim obejrzysz plik w grze. Licencja „tylko do użytku własnego” odpada, bo repozytorium jest publiczne.
2. Ustaw model w układzie toru: metry, x na wschód, z na południe, zero w środku toru. Sprawdź go na co najmniej czterech zakrętach, a nie tylko na prostej startowej.
3. Ze skanu weź najpierw wysokość jezdni: jedna liczba na próbkę toru, punkty gruntu bez drzew i wiaduktów. Zapisz siatkę jako `zrodla/wysokosci-teren.png` razem z wpisem w `spis.json`.
4. Budynki z modelu uprość do trzech poziomów: z bliska do około 20 tysięcy trójkątów, ze zwykłej kamery do 2 tysięcy, z daleka sam obrys z danych. Tekstury połącz w jedną.
5. Z nitką w grze porównaj odchyłki i zapisz je w raporcie. Różnice nitki, szerokości albo band są zmianą fizyki, więc decyduje o nich właściciel, w osobnym zadaniu.

## 3. Wysokości

Satelita widzi korony drzew, dachy i wiadukty, a ziemi pod nimi nie. Program bierze więc dolną obwiednię (`kwantyl` w oknie `okno_m`), wygładza ją na `wygladzenie_m`, a teren wokół ścina z drzew węższych niż `drzewa_m`. Skrzyżowania na dwóch poziomach nie da się odczytać z siatki: górną drogę opisuje się jako wiadukt.

Obejrzyj `profil.svg`. Cienkie linie to surowe odczyty, gruba to jezdnia w grze, a żółte pasy to odcinki, na których oba źródła odbiegają o ponad 4 m, zwykle przez las. Nie dodawaj wzniesień, żeby było ciekawiej. Poprawkę wpisz tylko wtedy, gdy wiesz, skąd się bierze:

```json
"poprawki": [{ "od": 560, "do": 640, "o": 0.8, "przejscie": 60, "powod": "garb znany z …" }]
```

Dwa dalsze narzędzia, też z powodem przy każdym wpisie:

- `"rowno": true` w poprawce łączy oba końce odcinka jednym łagodnym łukiem. Służy tam, gdzie oba modele widzą korony drzew przy samej jezdni, jak na prostej Kemmel w Spa.
- `"ostre"` obok `poprawki` wygładza wybrany odcinek mniej niż resztę toru, gdy załamanie drogi jest prawdziwe, jak dolina przed Raidillon.
- `"budynki_m"` w `zrodla.mapa` zostawia w pobranym wycinku tylko budynki nie dalej niż tyle metrów od nitki. Przydaje się w wielkim mieście, bo plik ponad 5 MB nie przejdzie kontroli.
- `"schodek_m"` w części `budynki` dzieli długie domy na zboczu na części, żeby na każdą przypadało najwyżej tyle metrów spadku. Bez tego dom ma jeden poziom dachu, a z niższego końca wysoką ścianę.

## 4. Poprawki autora: `poprawki.json`

```json
{
  "usun": [{ "id": "4287de40-…", "powod": "po odsunięciu stałaby na starym owalu" }],
  "zmien": [{ "id": "…", "height": 9, "name": "Trybuna Główna", "powod": "mapa ma złą wysokość" }],
  "dodaj": [
    { "id": "wieza", "rodzaj": "tower", "wysokosc": 16, "punkty": [[0, 0]], "powod": "nowa, nie ma jej na mapie" }
  ],
  "pobocza": [{ "od": 300, "do": 430, "strona": -1, "rodzaj": "zwir", "blizej": 14, "dalej": 29, "powod": "…" }],
  "kladki": [
    {
      "punkty": [
        [0, 0],
        [30, 0]
      ],
      "powod": "…"
    }
  ]
}
```

`id` obiektu jest w `zrodla/budynki.geojson`. `rodzaj` pobocza to `trawa`, `zwir` albo `asfalt`, `strona` to -1 w lewo i 1 w prawo.

## 5. Podłączenie do gry

Tor, który dopiero powstaje, nie potrzebuje tych kroków: `buduj`, `podglad` i `sprawdz` działają od razu. Gotowy tor dopisz w tych miejscach:

1. `src/sim/track.ts`: nitka, długość, zakręty, sektory, DRS. We wpisie `TRACKS` dwie liczby do planu postojów: `stop` (ile sekund kosztuje przejazd przez aleję z wymianą, zmierzone przez `npm run dystans -- plany --tor <tor>` jako różnica czasu z postojem i bez) i `traffic` (ile przeciętnie zabiera ruch po wyjeździe). `medium`, czyli część pełnego Grand Prix na jednym komplecie pośrednich, wpisz tylko wtedy, gdy masz dane z prawdziwego wyścigu. Bez niej działa wspólny profil. Sprawdź zasięgi przez `npm run dystans -- zasieg --tor <tor>`.
2. `src/render/scene/path.ts`: ustawienia w `SETTINGS`. Tor stały z szerokimi poboczami ma `open: true`, a tor uliczny `city: true`. Wysokości trafiają do `MEASURED`.
3. `src/render/scene/city/world.js`: wpis w `TRACKS` z importem na żądanie i plik wyglądu (`city/<tor>.js`): barwy tarek, udział drzew iglastych, światło.
4. Aleja serwisowa: `docs/BOKSY.md`.
5. Menu: opis, flaga i zdjęcie w `src/ui/menu/words.ts`.
6. `npm run build:plik`, `npm run bariery`, znowu `npm run build:plik`, `npm run kamery -- <tor>` i znaki według `docs/OTOCZENIE-TORU.md`. Służby zabierające rozbite auta działają same; punkty dojazdu można dopisać w polu `rescue` planu toru. Tor uliczny dopisz też w `tools/tory/sciany.mjs`.

### Wygląd: wspólne materiały i plik `city/<tor>.js`

Nowy tor nie potrzebuje własnych tekstur ani shaderów. Asfalt, trawa, żwir, drzewa, fasady, dachy, woda i światło są wspólne, a plik wyglądu podaje tylko to, co ten tor wyróżnia:

| Co                            | Gdzie leży                                                                 | Co ustawia tor                           |
| ----------------------------- | -------------------------------------------------------------------------- | ---------------------------------------- |
| asfalt, beton, trawa, żwir    | `scene/surface.ts` (kafle), `tarmac`, `turf` i `pebbles` w `city/world.js` | `asph`, a resztę barw daje pora i pogoda |
| drzewa                        | `scene/foliage.ts`                                                         | `con` (udział iglastych), `crown`        |
| domy: okna, balkony, dachy    | `city/facade.js`, `city/roofs.js`                                          | nic, rodzaj wynika z obrysu i wysokości  |
| woda                          | `WATER` w `city/world.js`                                                  | `water`                                  |
| słońce, niebo, cień           | `THEMES` w `city/world.js`, `balance()` w `src/render/venue.ts`            | `theme`                                  |
| mokra jezdnia, lampy w wodzie | `scene/mood.ts`                                                            | nic, kałuże daje symulacja               |

Przykład dla zmyślonego toru w lesie nad jeziorem:

```js
export const NOWY_META = {
  theme: 'day',
  open: true, // tor stały z szerokim poboczem; tor uliczny ma zamiast tego wall: 2.0
  off: 0, // o ile metrów rysowana linia mety różni się od początku okrążenia
  width: 12,
  kerb: ['#d63a2a', '#f2eee4'],
  kerb2: '#2f7d47', // pas za tarką
  con: 0.6, // 0 to same drzewa liściaste, 1 same iglaste
  crown: ['#4f6630', '#40562a', '#6d7a3c', '#5e6b36'], // barwy koron, bez tego wspólne
  asph: '#606064', // tylko gdy asfalt wyraźnie różni się od zwykłego
  water: '#2c5a63',
};
```

Nie dopisuj warunku na nazwę toru do wspólnego shadera. Gdy tor potrzebuje czegoś nowego, dodaj parametr z wartością domyślną, która nie zmienia pozostałych torów. Porównanie przed i po zrobi `tools/obraz/ujecia.ts`, a wzorem planu jest `tools/obraz/plan-grafika-2-0.json`. Siłę każdego dodatku da się zmieniać na żywo suwakami, gdy adres gry ma dopisek `?obraz`.

## 6. Kontrola

`npm run tor -- sprawdz` czyta te same funkcje, które rysują tor, i działa też w testach (`tests/budowa-torow.test.ts`). Zgłasza:

- brak źródła, licencji, daty, powodu poprawki albo ręczną zmianę zbudowanego pliku,
- przerwę w pętli, załamanie kierunku, za duże nachylenie i uskok, także na linii startu,
- budynek, trybunę lub drzewo przed bandą,
- **każdy koniec starego toru lub wiaduktu, który wisi w powietrzu albo leży na poboczu**, wiadukt niższy niż 4,5 m nad jezdnią i drogę położoną w poprzek toru,
- zjazd pod tor, który wchodzi na pobocze lub w budynek, i kładkę bez podpór.

Do opisu toru (`docs/tory/<tor>.md`) przydaje się karta z mapą, profilem i liczbami. Dodatkowo potrzebuje pakietu matplotlib:

```
node --experimental-strip-types tools/tory/karta.ts <tor> > karta.json
npm run tor -- podglad <tor> podglad.png
python3 tools/tory/karta.py karta.json podglad.png docs/grafika/tory/<tor>/karta.jpg
```

Potem obejrzyj tor: cały z góry (`podglad`) i z bliska w grze (`widok`), w dzień, w nocy i w ulewie. Na końcu uruchom:

```
npm run otoczenie -- <tor>
npm run miejsca -- <tor>
npm run bariery -- --sprawdz
npm run czysty-tor -- <tor>
npm run kamery                             po npm run build:plik; liczy ujęcia transmisji od nowa
```

oraz pomiar czytelności znaków z `docs/OTOCZENIE-TORU.md`.

## Stałe nazwy miejsc

Trybuny, posterunki, fotografowie, kamery, flagi i obsługa boksów mają nazwy, które nie zmieniają się przy ponownym budowaniu. Trybuna bierze nazwę z mapy (`trybuna-centrale`), powtórzone dostają numer w kolejności jazdy, a pozostałe obiekty nazywa plan z `places.ts`. Spis z położeniem i rzędami siedzeń wypisuje `npm run miejsca -- <tor> --plik miejsca.json`. Z tych nazw korzystają kibice, ekipy i kamery, więc po zmianie nazwy popraw też miejsca, które jej używają.

## Tory sprzed tej procedury

Dane Monako i Spielbergu powstały w osobnej prezentacji torów, przed powstaniem tych narzędzi. Gra i kontrole z punktu 6, poza `npm run tor -- sprawdz`, działają na nich tak samo, ale plików danych nie da się zbudować ponownie z czystej kopii repozytorium. Gdy trzeba będzie je zmienić, zacznij od `tory/monako` albo `tory/spielberg` według tej instrukcji.
