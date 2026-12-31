# HUD wyścigu

Panele nad obrazem 3D: co gdzie leży, skąd bierze dane i czego nie wolno zepsuć. Wygląd to zatwierdzony wariant C.

## Dwa HUD-y

`src/ui/Hud.tsx` wybiera HUD po rozmiarze okna (`fitsFull` w `src/ui/hud/layout.ts`):

- **duży** (`src/ui/hud`) od 1100×600 w poziomie: komputer i laptop. Ma tryb uproszczony i zaawansowany.
- **mały** (`src/ui/HudMaly.tsx`, `hud-maly.css`): telefon i małe okno, z dużymi przyciskami pod palec. Nie ma trybu zaawansowanego.

Oba wydają te same polecenia i czytają tę samą migawkę (`Snapshot` z `src/app/game.ts`). Style dużego są w całości pod klasą `.vc`, a styl małego dołącza się tylko razem z nim, więc reguły się nie mieszają.

## Trening i kwalifikacje

Gdy trwa sesja (`s.session`), oba HUD-y zamiast kolejności, odstępów i poleceń wyścigu pokazują dwa wspólne panele z `src/ui/Session.tsx`: tabelę czasów z kreską awansu i panel własnego przejazdu z sektorami, oponami, wyjazdem, zjazdem i przyciskiem „Zdaj się na inżyniera”. Na wyjeździe wybiera się tempo następnej próby, w garażu podczas treningu program. Zdanie o ruchu wokół auta (`roadNote` w `src/app/session-view.ts`) wynika ze stanu sesji, więc znika razem z przyczyną. Style są w `session.css`.

## Skąd biorą się dane

`src/ui/hud/model.ts` zamienia migawkę na proste modele, po jednym na panel: `towerOf`, `carOf`, `commandsOf`, `pitTile`, `planOf`, `duelOf`, `bannerOf` i inne. Komponenty tylko je rysują. Każdy jest owinięty w `quiet` (`quiet.ts`): rysuje się od nowa dopiero po zmianie treści swojego modelu, a nie przy każdej z 10 migawek na sekundę. Mapa rysuje osobno tor i osobno auta.

- **Zmiana odstępu** (`src/app/trend.ts`) porównuje odstęp w tym samym miejscu toru dziś i okrążenie temu. Zmiana rywala, postój, obrót i neutralizacja kasują porównanie.
- **Zasięg opon** to ta sama prognoza co w panelu strategii (`src/app/tyres.ts`, `src/app/pit-view.ts`).
- **Prędkość i hamulec** pochodzą z wyścigu. **Bieg, obroty i gaz** symulacja nie liczy: są odtworzone z prędkości tym samym kodem co dźwięk silnika, a dymek w panelu to mówi.
- **Fala radia** pokazuje prawdziwą głośność nagrania. Przy wyciszeniu leży płasko, a tekst i historia działają dalej.
- **Potwierdzenie polecenia**: `answer` mówi „przyjęte” albo „odrzucone”, a `net.pending` „wysłano”, dopóki gospodarz nie potwierdzi.
- O rywalu widać tylko to, co z zewnątrz. Jego poleceń HUD nie zna i nie może pokazać.

## Układ

Skalę, wersję zwartą (`compact`, laptop) i szeroką (`wide`, 2560) liczy `layoutOf`. Za duża skala z ustawień zatrzymuje się na największej, przy której panele się mieszczą. Przyciski to skośne kafelki `.cb`: prostokąt przycisku nie jest skośny, skośne jest jego tło, więc przy dolnym prawym rogu jest o kilka pikseli mniej miejsca, niż pokazuje szerokość.

Boksy mają w pasku stałą szerokość (`--pit`). Potwierdzony zjazd to trzy kolumny: opona, napis, a na końcu „Zmień” nad „Odwołaj”. Dłuższy napis musi się zmieścić w swojej kolumnie, nie wolno ratować się ucięciem.

Powody blokady poleceń skraca `SHORT` w `model.ts` do najwyżej 11 znaków. Nowy powód w przepisach dopisz tam; pilnuje tego `tests/hud.test.ts`. Powód, którego nie ma na liście, zastępuje „niedostępne”, a cały stoi w podpowiedzi. Tak samo `keyCap` skraca nazwy klawiszy (Spacja, Enter, klawiatura numeryczna).

## Testy

- `npx vitest run tests/hud.test.ts tests/radio.test.ts tests/menu.test.ts`: modele, układ, trendy, klawisze i historia radia,
- `node tools/test-przegladarki.mjs hud`: cztery rozdzielczości, oba tryby, cała ścieżka boksów prawdziwymi kliknięciami. `tools/uklad-hud.mjs` mierzy, czy litery mieszczą się w skośnych kafelkach i czy nic na siebie nie nachodzi. Test sprawdza też, że miernik wykrywa dawny błąd kafelka boksów,
- `node tools/test-sieci.mjs hud`: gospodarz i gość z opóźnieniem 400 ms. Polecenie jest najpierw wysłane, potem przyjęte, a bez łącza odrzucone; odświeżenie strony zachowuje tryb i plan.

## Co przeszło skąd

| Dotychczasowa funkcja                                | Miejsce w dużym HUD-zie                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| pasek okrążeń, czas wyścigu, opóźnienie łącza        | nagłówek tabeli; czas w trybie zaawansowanym, słabe łącze zawsze                   |
| kolejność, odstępy, kary, opony, kliknięcie kierowcy | tabela; strzałka rozwija nazwisko, wiek opon i liczbę postojów                     |
| cała stawka albo skrót                               | mały ekran: lider, Ty i sąsiedzi, przycisk pokazuje resztę                         |
| odstęp do lidera albo poprzednika                    | przełącznik w nagłówku tabeli, zapamiętany                                         |
| Safety Car w tabeli i na mapie                       | wiersz nad pierwszym miejscem i znak na mapie                                      |
| prędkość, opony, uszkodzenia                         | panel bolidu; telemetria i czasy po rozwinięciu albo w trybie zaawansowanym        |
| minimapa, powiększenie, warstwy, czasy sektorów      | to samo w prawym górnym rogu; w widoku całego toru znika jak dotąd                 |
| kamera, przybliżenie, chowanie paneli, dźwięk        | rząd ikon pod mapą, dalej szybkie ustawienia i pauza                               |
| kamery i reżyser (etap 12)                           | rząd pod ikonami widoku, ten sam w powtórce                                        |
| tempo, Obrona, Boost, DRS                            | pasek poleceń; DRS w automacie jest stanem, a w trybie ręcznym przyciskiem         |
| BOX, lista opon, nowe skrzydło, prognoza postoju     | kafelek „Boksy” i panel „Strategia”, w którym wybiera się też późniejsze okrążenie |
| tablica postoju i podsumowanie                       | nad paskiem poleceń                                                                |
| światła, flagi, Safety Car, sędziowie, meta          | góra ekranu; po kilku sekundach zostaje krótki stan, dopóki obowiązuje             |
| napis radia                                          | panel pod mapą, z historią i powtórzeniem ostatniej wiadomości                     |
| wypadki, służby, DRS, pogoda                         | plansza u góry ekranu, opis w docs/KOMUNIKATY.md                                   |
| komunikaty walki                                     | nad paskiem poleceń, w miejscu opisu kierowcy                                      |
| podgląd rywala, „Wróć do mnie”                       | nad paskiem poleceń, polecenia dalej dotyczą własnego auta                         |
| F1, F2, F8, Esc, utrata połączenia, wyniki           | bez zmian                                                                          |
