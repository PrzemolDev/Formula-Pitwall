# Źródła i licencje

| Element                                                                      | Źródło                                                                                                                                                                 | Licencja                                                               |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Nitka Monzy                                                                  | github.com/bacinger/f1-circuits, plik it-1922.geojson                                                                                                                  | MIT                                                                    |
| Nitka Monako                                                                 | github.com/bacinger/f1-circuits, sprawdzona z mapą FIA                                                                                                                 | MIT                                                                    |
| Nitka Spielbergu                                                             | github.com/bacinger/f1-circuits, plik at-1969.geojson, sprawdzona z mapą FIA                                                                                           | MIT                                                                    |
| Budynki, ulice, woda i zieleń Monzy, Monako i Spielbergu                     | Overture Maps, © autorzy OpenStreetMap (OpenStreetMap contributors), Overture Maps Foundation                                                                          | ODbL 1.0                                                               |
| Wysokości terenu Monzy (budowanie)                                           | EU-DEM przez AWS Terrain Tiles, registry.opendata.aws/terrain-tiles. Produced using Copernicus data and information funded by the European Union, EU-DEM layers        | wolne użycie z podaniem źródła                                         |
| Wysokości Monzy (tylko kontrola, plik w `tory/monza/zrodla`)                 | Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved | licencja Copernicus DEM: wolno przerabiać i przekazywać z tym podpisem |
| Wysokości terenu w Monako i Spielbergu                                       | AWS Terrain Tiles, registry.opendata.aws/terrain-tiles                                                                                                                 | warunki dostawców opisane na tej stronie                               |
| Kolory podłoża Monzy, Monako i Spielbergu                                    | Copernicus Sentinel-2. Contains modified Copernicus Sentinel data 2025/2026                                                                                            | wolne użycie z podaniem źródła                                         |
| Model bolidu                                                                 | „2026 Redbull RB22 3D Model”, autor Tyler_Dave, Sketchfab, wersja przerobiona i bez logo                                                                               | CC BY 4.0, opis niżej                                                  |
| Krój Archivo                                                                 | github.com/Omnibus-Type/Archivo, przez pakiet Fontsource                                                                                                               | SIL OFL 1.1                                                            |
| Grafika 3D                                                                   | three.js 0.160                                                                                                                                                         | MIT                                                                    |
| Odczyt spakowanego modelu bolidu                                             | meshoptimizer (dekoder dołączony do three.js), Arseny Kapoulkine                                                                                                       | MIT                                                                    |
| Interfejs                                                                    | React 19                                                                                                                                                               | MIT                                                                    |
| Połączenie sieciowe serwera                                                  | ws 8.23                                                                                                                                                                | MIT                                                                    |
| Program uruchamiający serwer w paczce dla Windows (nie ma go w repozytorium) | Node.js 22.24.0, oficjalny plik z nodejs.org                                                                                                                           | MIT i licencje składników, pełna treść w `program\LICENCJA-NODE.txt`   |

## Nagrania dźwięku

Wszystkie nagrania pochodzą z Freesound i mają licencję CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), czyli wolno ich używać bez opłat i bez podawania autora. Autorów podaję mimo to. Oznaczenie CC0 zostało sprawdzone na stronie każdego nagrania 28 grudnia 2026. Pliki są w `src/audio/nagrania`.

| Plik w grze | Co słychać                                  | Nagranie i autor                                          | Strona                                                                                                         |
| ----------- | ------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| trybuny.mp3 | gwar pełnych trybun                         | RoaringCrowd.wav, benfree, oraz Crowd Cheer, FoolBoyMedia | https://freesound.org/people/benfree/sounds/130568/ i https://freesound.org/people/FoolBoyMedia/sounds/397434/ |
| wiwat.mp3   | wiwat na starcie, mecie i przy wyprzedzeniu | Crowd Cheer, FoolBoyMedia                                 | https://freesound.org/people/FoolBoyMedia/sounds/397434/                                                       |
| klucz-1.mp3 | klucz pneumatyczny odkręcający koło         | 1 Inch Impact Gun.wav, dudebrobrodude                     | https://freesound.org/people/dudebrobrodude/sounds/466716/                                                     |
| klucz-2.mp3 | krótkie serie klucza pneumatycznego         | Air Impact Wrench, sevenbsb                               | https://freesound.org/people/sevenbsb/sounds/349398/                                                           |
| laka.mp3    | ptaki i łąka przy torze                     | summer meadow near village in the morning, Garuda1982     | https://freesound.org/people/Garuda1982/sounds/692048/                                                         |

Nagrania są przycięte, wyrównane głośnością i zmniejszone. Silniki, opony, praca mechaników przy postoju, wiatr, światła startowe i sygnały nie są nagraniami, liczy je kod gry w `src/audio`. Nic nie pochodzi z transmisji Formuły 1 ani z innych gier.

## Głosy w radiu

575 kwestii inżyniera i kierowcy (`src/audio/glosy`) to **mowa wygenerowana komputerowo**, a nie nagrania ludzi. Zostały wygenerowane od 28 do 31 grudnia 2026 modelem Supertonic 3 przez program sherpa-onnx (https://github.com/k2-fsa/sherpa-onnx, Apache 2.0): inżynier to gotowy głos nr 7, kierowca to gotowy głos nr 5. Głosy nie udają żadnej prawdziwej osoby. Teksty są w `src/audio/glosy/kwestie.json`.

Model Supertonic 3 ma licencję BigScience Open RAIL-M. Autorzy modelu nie roszczą sobie praw do wygenerowanych nagrań, ale licencja zawiera ograniczenia użycia. Między innymi nie wolno przedstawiać takiej mowy jako nagrania człowieka, dlatego zachowaj tę informację, gdy przekazujesz grę dalej. Samego modelu w repozytorium nie ma.

Drużyny, malowania, reklamy i rywale są fikcyjni. Trybuny i drzewa powstają w kodzie gry.

## Model bolidu

[„2026 Redbull RB22 3D Model”](https://sketchfab.com/3d-models/2026-redbull-rb22-0a3d24a58e0549d591a5a48c22eec383), autor Tyler_Dave, licencja [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Zmiany w stosunku do oryginału: model uproszczony do trzech wersji, podzielony na części, przemalowany, bez logotypów, z oponami narysowanymi przez kod gry. Pliki są w `src/render/scene/bolid`, a ich tekstury przygotowuje `tools/bolid-tekstury.py`. Najdokładniejszą wersję pakuje program gltfpack 1.3 (MIT), którego nie ma ani w repozytorium, ani w grze.

- `src/render/scene/bolid/cien.png` to cień podłogi i kół policzony z tego samego modelu przez `tools/cien-kontaktowy.py`. Obowiązuje dla niego ta sama licencja i ten sam podpis.
- `src/render/safety-car/cien.png` powstał tak samo z modelu Safety Cara, który jest własny.
- Model został rozpoznany po nazwie pliku i liczbie trójkątów. Licencja jest podana na jego stronie.
- Licencja modelu nie obejmuje znaków towarowych. Red Bull i inne nazwy należą do ich właścicieli, a gra nie jest z nimi związana.
- Jeśli masz prawa do tego modelu i chcesz jego usunięcia, zgłoś to w zakładce Issues.

Obrazki, które gracz sam wgra na bolid, trafiają do pozostałych osób w pokoju. Za prawo do ich użycia odpowiada gracz.

## Dane miasta Monako

Budynki i ulice pochodzą z bazy na licencji ODbL 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). Przerobione dane leżą w `src/render/scene/city/monaco.data.js` i udostępniam je na tej samej licencji. Kto przekazuje grę dalej, musi zachować podpis i umożliwić dostęp do tego pliku. Podpis jest też w menu pod wyborem Monako.

Tak samo jest z danymi Spielbergu w `src/render/scene/city/spielberg.data.js`, Monzy w `src/render/scene/city/monza.data.js` i ścianami domów w `src/render/scene/city/houses.data.js`.

## Dane Monzy

Wycinki danych, z których powstaje otoczenie Monzy, leżą w `tory/monza/zrodla`. Plik `spis.json` podaje dla każdego z nich źródło, datę pobrania, licencję i sumę kontrolną. Każde źródło wolno przerabiać i przekazywać dalej:

- budynki, drogi, woda, zieleń i zagospodarowanie: Overture Maps 2026-12-16.0, © OpenStreetMap contributors, ODbL 1.0. Wycinki i przerobione dane udostępniam na tej samej licencji,
- wysokości do budowania: EU-DEM z AWS Terrain Tiles,
- wysokości do kontroli: Copernicus DEM GLO-30. Podmioty odpowiedzialne za program Copernicus nie ponoszą odpowiedzialności za żadne użycie tych danych,
- kolory: Sentinel-2, scena z 31 lipca 2026. Contains modified Copernicus Sentinel data 2026.

## Dane Spa-Francorchamps

Wycinki leżą w `tory/spa/zrodla`, a `spis.json` podaje dla każdego źródło, datę, licencję i sumę kontrolną:

- kształt toru: f1-circuits, © 2019 Tomislav Bacinger, licencja MIT, wersja z przypiętego commita. Z niego powstaje `src/sim/spaLine.ts`,
- budynki, trybuny, drogi, woda, zieleń i zagospodarowanie: Overture Maps 2026-12-16.0, © OpenStreetMap contributors, ODbL 1.0. Wycinki i przerobione dane (`src/render/scene/city/spa.data.js`) udostępniam na tej samej licencji,
- wysokości do budowania: EU-DEM z AWS Terrain Tiles, a do kontroli i jako dolna granica Copernicus DEM GLO-30, z tym samym zastrzeżeniem co przy Monzy,
- kolory: Sentinel-2, scena z 11 sierpnia 2025. Contains modified Copernicus Sentinel data 2025.

## Dane Interlagos

Wycinki leżą w `tory/interlagos/zrodla`, razem ze `spis.json`:

- kształt toru: f1-circuits, © 2019 Tomislav Bacinger, licencja MIT, ta sama wersja co przy Spa. Z niego powstaje `src/sim/interlagosLine.ts`,
- budynki do 420 m od toru, trybuny, drogi, woda, zieleń i zagospodarowanie: Overture Maps 2026-12-16.0, © OpenStreetMap contributors, ODbL 1.0. Wycinki i przerobione dane (`src/render/scene/city/interlagos.data.js`) udostępniam na tej samej licencji,
- wysokości do budowania: AWS Terrain Tiles (SRTM), a do kontroli i jako dolna granica Copernicus DEM GLO-30, z tym samym zastrzeżeniem co przy Monzy,
- kolory: Sentinel-2, scena z 13 sierpnia 2025. Contains modified Copernicus Sentinel data 2025.

## Dane Toru Poznań

Wycinki leżą w `tory/poznan/zrodla`, razem ze `spis.json`:

- oś jezdni, linia startu i wysokości jezdni: pomiar autora na ortofotomapie (nalot 17 września 2024, piksel 5 cm) i numerycznym modelu terenu (siatka 1 m) Głównego Urzędu Geodezji i Kartografii. Te dane są udostępniane bez opłat i bez licencji (art. 40a ust. 2 pkt 1 i art. 40c ust. 5 Prawa geodezyjnego i kartograficznego). Samego zdjęcia nie ma w repozytorium,
- drogi toru, aleja „Depot”, bariery, wieże, pułapki żwirowe i tor kartingowy: OpenStreetMap, plik planety z 21 grudnia 2026, © OpenStreetMap contributors, ODbL 1.0. Powstają z nich `src/sim/pit/data.ts` (część Poznania) i `src/render/scene/rails/poznan.ts`,
- budynki, drogi, woda, zieleń, lotnisko i ulica Bukowska: Overture Maps 2026-12-16.0, © OpenStreetMap contributors, ODbL 1.0. Wycinki i przerobione dane (`src/render/scene/city/poznan.data.js`) udostępniam na tej samej licencji,
- wysokości okolicy: AWS Terrain Tiles, a do kontroli Copernicus DEM GLO-30, z tym samym zastrzeżeniem co przy Monzy,
- kolory: Sentinel-2, scena z 26 czerwca 2026. Contains modified Copernicus Sentinel data 2026.

Samochody, samoloty i ich malowanie są własne i nie przedstawiają prawdziwych marek ani linii lotniczych. Strona operatora toru i lista torów FIA posłużyły tylko do sprawdzenia wymiarów.

## Dane Rybnika (makieta z generatora torów)

Wycinki leżą w `tory-wlasne/rybnik/zrodla`. Rybnik nie wchodzi do zwykłej paczki gry, otwiera go tylko generator:

- ulice, budynki, zieleń, tory kolejowe, latarnie, przystanki, ogrodzenia i inne drobne obiekty (`mapa.json`): Overture Maps i OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0. Wycinek i dane przerobione udostępniam na tej samej licencji,
- wysokości terenu (`teren.json`) oraz wysokości, dachy, drzewa, kolory i rodzaje nawierzchni (`pomiary.json`): pomiar autora na numerycznym modelu terenu, modelu pokrycia terenu i ortofotomapie Głównego Urzędu Geodezji i Kartografii. Te dane są udostępniane bez opłat i bez licencji (art. 40a ust. 2 pkt 1 i art. 40c ust. 5 Prawa geodezyjnego i kartograficznego). Samych zdjęć lotniczych nie ma w repozytorium,
- kształty dachów (`dachy.json`): modele 3D budynków LoD2 Głównego Urzędu Geodezji i Kartografii z projektu CAPAP, wysokości ze skaningu z 2011 roku. Wybrane są tylko domy, których obrys i wysokość zgadzają się z nowszym pomiarem. Te same zasady co wyżej: bez opłat i bez licencji,
- ronda (`ronda.json`): krawężniki, wyspy, wysepki i linie zmierzone ręcznie na tej samej ortofotomapie, z dokładnością około 0,5 m,
- rzeźby na rondach (`zuzlowcy.glb`, `luki-wodzislawskie.glb`): własne, uproszczone bryły na podobieństwo rzeźb stojących na stałe przy drodze publicznej (art. 33 pkt 1 Prawa autorskiego). Kształt łuków jest oszacowany z cienia na zdjęciu lotniczym,
- modele budynków (`tory-wlasne/rybnik/modele`): własne, zbudowane przez programy z `generator/narzedzia`. Zdjęcia z internetu posłużyły tylko do obejrzenia budynków. W modelach nie ma ich fragmentów, tekstur, znaków firm ani napisów sklepów. Figura na fontannie na Rynku (`fontanna-rynek.glb`) to własna, umowna bryła.

Do sprawdzenia kształtu Spa i Interlagos posłużyła też baza TUMFTM (LGPL-3.0). Jej plików ani punktów nie ma w repozytorium.

Tor z folderu `tory/przyklad` jest w całości zmyślony i ma licencję kodu gry.

Map FIA użyłem tylko do sprawdzenia kształtu oraz odczytania metrów stref DRS, sektorów, paneli i posterunków. Są chronione prawem autorskim i nie ma ich w grze.

## Dane centrum Poznania (makieta z generatora torów)

Wycinki leżą w `tory-wlasne/poznan-centrum/zrodla`. Ten tor nie wchodzi do zwykłej paczki gry, otwiera go tylko generator:

- ulice, budynki, zieleń, tramwaje, latarnie, przystanki, ogrodzenia i inne drobne obiekty (`mapa.json`): Overture Maps, © OpenStreetMap contributors, ODbL 1.0. Wycinek i dane przerobione udostępniam na tej samej licencji,
- wysokości terenu (`teren.json`) oraz pomiary dachów, drzew i nawierzchni (`pomiary.json`): numeryczny model terenu, model pokrycia terenu i ortofotomapa GUGiK, dane publiczne (art. 40a Prawa geodezyjnego i kartograficznego). W repozytorium są tylko pomiary, bez zdjęć lotniczych,
- kształty dachów (`zrodla/dachy.json`): zmierzone przez `generator/narzedzia/dachy.py` z numerycznego modelu pokrycia terenu GUGiK (państwowy zasób geodezyjny i kartograficzny, dane otwarte),
- stadion przy Bułgarskiej (`zrodla/stadion.json` i dwa modele `stadion-*`): ulice, domy i parkingi z Overture Maps 2026-12-16.0, © OpenStreetMap contributors, ODbL 1.0. Kształt dachu to wzór dopasowany do państwowego modelu powierzchni, a podział na trawę, bruk i drzewa odczytałem ze zdjęcia lotniczego GUGiK. Samego zdjęcia nie ma w repozytorium. Model nie ma napisów, herbów ani znaków firm,
- modele budynków (`tory-wlasne/poznan-centrum/modele`): własne, zbudowane przez `generator/narzedzia/poznan.ts` z obrysów mapy i zmierzonych wysokości. Kolory i podział fasad odwzorowałem na podstawie zdjęć z Wikimedia Commons, które służyły tylko do podglądu. Wyjątkiem są południowa i północna pierzeja Starego Rynku oraz domy na południe od ulicy Woźnej: wysokości są zmierzone, a kolory i szczyty dobrane. W modelach nie ma zdjęć, tekstur, znaków firm ani napisów. Rzeźby i pomniki to własne, umowne bryły.

## Jak sprawdzona jest nitka Monzy

Kształt porównałem z niezależnym pomiarem z bazy TUMFTM racetrack-database (Politechnika w Monachium, linie z OpenStreetMap). Po nałożeniu obu nitek typowa odległość wynosi 1,5 m, w 95% miejsc do 3,0 m, a największa 3,9 m. Dane TUMFTM nie są częścią gry, posłużyły tylko do kontroli. Długość 5793 m jest zgodna z oficjalną.

## Świadome uproszczenia

- Jezdnia ma w grze 13,2 m szerokości, prawdziwa średnio około 9,4 m. Dzięki temu bolidy są czytelne z góry.
- Położenie granic sektorów Monzy jest przybliżone (1960 m i 3900 m). Wysokości pochodzą z siatki satelitarnej co około 30 m: widać ogólny spadek terenu, a garbów na jezdni w niej nie ma. Nie wpływają na jazdę.
- Zakręty między punktami źródła są wygładzone, więc promienie szykan są zbliżone, a nie zmierzone.
- Trybuny i budynki Monzy stoją według mapy, ale trybuny są odsunięte za bandę, bo jezdnia w grze jest szersza. Listę przesunięć ma `tory/monza/raport.json`. Żwir i asfalt poboczy odczytano ze zdjęcia o dokładności 10 m, a drzewa stoją w prawdziwych lasach, lecz w przypadkowych miejscach. Bandy, budynek boksów, przekrój starego owalu, kładki i zjazdy pod tor są uproszczone.
- Osiągi aut dobrałem pod rozgrywkę. Dla porównania: Brembo podaje dla pierwszej szykany hamowanie z około 337 km/h do 89 km/h, w grze jest to 333 km/h i 76 km/h.

- W Monako jezdnia ma w całym okrążeniu 10 m szerokości, a prawdziwa zmienia się i bywa węższa. Bariery, tarki i trybuny są przybliżone, a wygląd znanych budynków uproszczony.
- Różnice wysokości w Monako i na Spielbergu widać, ale nie wpływają na osiągi aut.
- Spielberg ma w całym okrążeniu 12 m szerokości; zarządca toru podaje 12-13 m. Okrążenie liczy się na linii startu, a prawdziwa meta leży 126 m wcześniej. Bandy, tarki, tablice odległości, telebimy i kamery są przybliżone. Panele i posterunki przeniesiono z mapy na sezon 2025 z dokładnością kilkunastu metrów, a kilka z nich stoi po drugiej stronie toru, bo na pasie między torem i aleją nie ma miejsca. Bez logo i rzeźb właściciela toru.

Nazwy torów służą tylko wskazaniu miejsca. Gra jest niezależnym projektem i nie jest związana z Formułą 1, FIA, właścicielami torów ani z żadną drużyną.

## Treść licencji nitki toru

Copyright (c) 2019-2025 Tomislav Bacinger

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Treść licencji three.js

The MIT License

Copyright © 2010-2023 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Treść licencji React

MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Treść licencji kroju Archivo

Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

---

SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1. Neither the Font Software nor any of its individual components,
   in Original or Modified Versions, may be sold by itself.

2. Original or Modified Versions of the Font Software may be bundled,
   redistributed and/or sold with any software, provided that each copy
   contains the above copyright notice and this license. These can be
   included either as stand-alone text files, human-readable headers or
   in the appropriate machine-readable metadata fields within text or
   binary files as long as those fields can be easily viewed by the user.

3. No Modified Version of the Font Software may use the Reserved Font
   Name(s) unless explicit written permission is granted by the corresponding
   Copyright Holder. This restriction only applies to the primary font name as
   presented to the users.

4. The name(s) of the Copyright Holder(s) or the Author(s) of the Font
   Software shall not be used to promote, endorse or advertise any
   Modified Version, except to acknowledge the contribution(s) of the
   Copyright Holder(s) and the Author(s) or with their explicit written
   permission.

5. The Font Software, modified or unmodified, in part or in whole,
   must be distributed entirely under this license, and must not be
   distributed under any other license. The requirement for fonts to
   remain under this license does not apply to any document created
   using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
