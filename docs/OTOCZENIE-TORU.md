# Otoczenie toru

Instrukcja dla autora następnego toru: co powstaje samo, co można dopisać i jak to sprawdzić. Dotyczy tablic, paneli LED, telebimów, posterunków, ogrodzeń i reszty wyposażenia z folderu `src/render/trackside`.

## Co nowy tor dostaje bez żadnej pracy

Tor z listy `src/sim/track.ts`, który nie ma wpisu w `PLANS` (`places.ts`), dostaje plan automatyczny. Program liczy go z długości, zakrętów, hamowań, sektorów i stref DRS:

| Obiekt                        | Skąd bierze miejsce                                                     |
| ----------------------------- | ----------------------------------------------------------------------- |
| tablice 150, 100 i 50         | przed każdym hamowaniem od 30 m, licząc od miejsca skrętu               |
| tablica 200                   | dodatkowo przed hamowaniem od 110 m                                     |
| POMIAR i DRS                  | z punktów `drs` w danych toru; wyścig bez DRS nie ma tych znaków        |
| S2, S3 i META                 | z końców sektorów i linii mety, tak jak minimapa i pomiar czasu         |
| panele LED i posterunki       | co około 250 m, na zmianę po obu stronach                               |
| telebimy                      | przed zakrętami i metą, w miejscu, które kamera wyścigu widzi najdłużej |
| siatki                        | po zewnętrznej mocnych hamowań i wzdłuż prostej startowej               |
| kamery, fotografowie, pojazdy | po zewnętrznej zakrętów                                                 |
| spoiny band, opony, słupy     | z narysowanych band (`barriers.ts`)                                     |
| zużycie i żebra tarek         | z krzywizny i linii jazdy (`src/render/scene/kerbs.ts`)                 |

Obiekt, który trafiłby na inny znak, na drugą nitkę toru albo na aleję, szuka miejsca do 60 m dalej. Tablica z liczbą i punkt pomiaru nie przesuwają się nigdy: mogą tylko zmienić stronę, a gdy obie są zajęte, znikają ze spisu z podanym powodem.

Program niczego nie zgaduje. Bez danych nie powstaje strefa DRS, tunel, droga awaryjna, trybuna ani wjazd do alei.

## Dane toru

Wymagane, w `src/sim/track.ts`: nitka, długość, szerokość jezdni, końce sektorów, zakręty z zakresami i strefy DRS (może ich nie być). Po zbudowaniu gry bandy odczytuje `npm run bariery`.

Opcjonalne:

- ustawienia w `SETTINGS` (`src/render/scene/path.ts`): trybuny, miasto, tor stały (`open`), zbocza. Bez nich tor ma zwykłe pobocza i nie ma trybun.
- wysokości w `MEASURED` w tym samym pliku; robi je `npm run tor -- buduj` (`docs/NOWY-TOR.md`),
- własny plan w `PLANS` (`src/render/trackside/places.ts`), gdy znamy prawdziwe miejsca z mapy toru.

Najkrótszy własny plan bierze automatyczny i zmienia tylko to, co znamy:

```ts
const NOWY: (track: Track) => TrackPlan = (track) => ({
  ...automaticPlan(track),
  // numery i miejsca paneli z mapy: metry od linii startu i strona, L albo P
  lights: list('120L 430P 760L'),
  // czwarte hamowanie w kolejności jazdy dostaje jeszcze tablicę 200
  far: [3],
  fences: [[4100, 4300, -1]],
  off: ['telebim-3'],
  fix: { 'tablica-100-nawrot': { side: 1 }, 'panel-7': { s: 1480 } },
});
```

Pole `automatic: true` zostaje, dopóki strony i odstępy ma dobierać program. Przy planie ułożonym w całości ręcznie wpisz `automatic: false`: wtedy obiekty stoją dokładnie tam, gdzie podano, chyba że wypadają w budynku.

## Domy tuż przy torze

Tor uliczny z danymi o budynkach dopisz w `tools/tory/sciany.mjs` i uruchom `npm run tor -- sciany`. Program ustawia wtedy znaki sam:

- tablica i panel wiszące na bandzie stają przed ścianą, a gdy między ścianą a jezdnią jest za ciasno, są mniejsze,
- panel w tunelu wisi wyżej, nad samym skrajem jezdni, tak że auto mieści się pod nim,
- budka sędziów, kamera albo wóz za bandą przesuwa się do najbliższej luki, najdalej o 30 m.

Czego nie da się tak ustawić, kontrola pokazuje jako `[ściana]`.

## Poprawka jednego obiektu

Nazwy i metry wypisuje `npm run otoczenie -- <tor> --wszystko`. Nazwa tablicy pochodzi od zakrętu (`tablica-150-tabac`), więc nie zmienia się po przesunięciu punktu hamowania.

`fix` przyjmuje:

- `side`: strona toru, -1 lewa, 1 prawa,
- `s`: metry od linii startu; zero jest poprawnym miejscem,
- `away`: odległość środka od osi toru, na przykład za aleją,
- `inset`: o ile przysunąć tablicę wiszącą na bandzie w stronę toru; wartość ujemna odsuwa,
- `up`: o ile wyżej.

Tablicy z odległością nie da się przesunąć wzdłuż toru, bo liczba przestałaby być prawdziwa. Taka poprawka i literówka w nazwie wychodzą w kontroli i w testach.

`off` wyłącza obiekt po nazwie. Znika razem z wolnym miejscem, które robił w drzewach i budynkach, więc nie zostaje po nim dziura.

Spis obiektów (`objects.ts`) jest jedynym źródłem położeń. Korzystają z niego rysowanie, wolne miejsca w otoczeniu i kontrola, więc poprawka działa wszędzie naraz.

## Sprawdzenie

1. `npm run otoczenie -- <tor>`: ile czego stoi, co pominięto i dlaczego, co wystaje nad jezdnię, co wisi bez bandy, co wchodzi w ścianę budynku, co stoi za ciasno i czego kamera prawie nie widzi. Uwagi z podanymi metrami to miejsca do ręcznego obejrzenia. Trwa sekundę i nie potrzebuje przeglądarki.
2. `npm run build:plik`, potem `npm run bariery` i `npm run czysty-tor -- <tor>`: narysowana scena, czyli budynki, drzewa i teren nad jezdnią.
3. `node --experimental-strip-types tools/obraz/czytelnosc.ts dist-plik/index.html <tor> <folder> dzien-sucho`: z ilu metrów każdy znak da się odczytać ze zwykłej kamery i czy coś go zasłania. Drugi zestaw warunków to `noc-ulewa`.
4. Gra z dopiskiem `?obraz` w adresie: suwak „Nazwy i metry obiektów przy torze” podpisuje każdy obiekt. Czerwony podpis to uwaga z kontroli, a żółte koło to wolne miejsce wokół obiektu.
5. `npx vitest run tests/nowy-tor.test.ts tests/otoczenie.test.ts`.
6. Na końcu, po każdej zmianie band, drzew, budynków albo trybun: `npm run build:plik`, potem `npm run kamery` (wszystkie tory naraz, około minuty). Program na nowo ustawia kamery z pobocza i dozwoloną wysokość ujęcia z góry. `npm run kamery -- --sprawdz` tylko porównuje.

`tests/petla.ts` to sztuczna pętla z nawrotem, wzniesieniem i hamowaniem przez linię mety. Nie ma jej w menu. Sprawdza, że nowy tor dostaje te same obiekty bez zmian w rysowaniu.

## Wspólne zasady wyglądu

- Najważniejsza jest czytelność ze zwykłej kamery wyścigu. Gdy realizm ją psuje, zostaje wersja czytelniejsza.
- Znaki, panele i ekrany rozmycie ruchu omija (`KEPT_SHARP`), bo przy 300 km/h smuga była grubsza niż cyfry.
- Każdy znak ma dwa rozpoznania: kształt i wzór z daleka, napis z bliska. Tablica odległości ma czerwone pola do odliczania, POMIAR czarne tło i tarczę stopera, a DRS zielone tło i strzałki. Panel LED ma symbol obok barwy.
- Gdy dyrekcja wyłączy DRS albo wyścig jest zneutralizowany, tablice DRS są szare i przekreślone.
- Napisów nie brudzimy. Zużycie widać na ramach, nogach, bandach i tarkach.
- Są dwa poziomy szczegółów. Pręty, siatki i słupy znikają przy oddaleniu, a wracają trochę bliżej, żeby na granicy nic nie migało.
- Komunikat o bezpieczeństwie zajmuje cały telebim i ma pierwszeństwo przed wynikami.

## Ludzie, flagi i wiatr

Żywe otoczenie (`src/render/life`, `src/render/trackside/staff.ts`) bierze miejsca z tego samego spisu co reszta wyposażenia, więc nowy tor dostaje je bez pracy:

| Kto albo co                     | Skąd bierze miejsce                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| kibice                          | rzędy narysowanych trybun (`path.stands`), z przejściami i dachem                  |
| maszty z flagami, transparenty  | tył i przód tych samych trybun                                                     |
| sędzia z flagą i pomocnik       | posterunki; kolor flagi z `signalsAt`, tak jak panel LED                           |
| fotografowie, operatorzy, ekipy | obiekty `fotograf`, `kamera` i `woz`; znikają razem z nimi po wpisie w `off`       |
| drzewa i trawa na wietrze       | materiał koron (`sway(material, 'tree')`) i ziemia, której kolor liczy `groundCol` |

- Tor bez trybun nie ma publiczności. `npm run miejsca -- <tor>` podaje, ilu jest widzów, i powód przy każdej pustej trybunie. Dopisek `--wszystko` wypisuje wszystkie trybuny.
- Pojedynczą trybunę opróżnia albo przerzedza pole `crowd` w planie toru, na przykład `crowd: { 'trybuna-0004P': 0.4 }`. Zero to pusta trybuna. Literówkę w nazwie zgłasza `npm run miejsca`.
- Wszystko porusza się w czasie symulacji i z własnym ziarnem obrazu. Pauza zatrzymuje cały obraz naraz, a po powrocie do gry i przewinięciu nie ma dawnych owacji. Procesor nie dotyka pojedynczych kibiców: ruch liczy karta graficzna.
- Owację wywołuje tylko zapisane wyprzedzenie na torze albo meta (`src/app/crowd-facts.ts`). Zmiana pozycji w boksach, dublowanie, kara i neutralizacja jej nie wywołują. Przy samej walce koło w koło część widzów wstaje.
- Ludzie zza band śledzą auta wzdłuż toru do 150 m, a między domami do 85 m, więc nikt nie patrzy przez mur na drugą nitkę.
- Flagi ozdobne nie mogą być jednolicie żółte, czerwone, zielone ani niebieskie, bo to barwy sygnałów.
- Suwaki `?obraz`: „Ruchomi kibice na trybunach”, „Wiatr”, „Ruch ludzi zza band” i „Śmigłowiec transmisji”. Śmigłowiec jest wyłączony: ze zwykłej kamery go nie widać, a gdy raz wszedł w kadr, zasłonił auta.

Sprawdza to `npx vitest run tests/zywe-otoczenie.test.ts tests/miejsca.test.ts`.

## Służby przy rozbitym aucie

Po wypadku wóz z dźwigiem i porządkowi zabierają bolid (`src/render/rescue`). Nowy tor dostaje to bez pracy: program sam mierzy, ile jest miejsca za bandą do ściany, trybuny, alei albo innego odcinka toru, i wybiera sposób:

| Sposób    | Kiedy                                   | Co widać                                                                            |
| --------- | --------------------------------------- | ----------------------------------------------------------------------------------- |
| `dzwig`   | za bandą mieści się wóz                 | wóz stoi za bandą, przenosi auto nad nią na platformę i przykrywa plandeką          |
| `pobocze` | do bandy jest daleko                    | wóz staje na szerokim poboczu 9 m od auta, a ekipa z niego wysiada i do niego wraca |
| `oslona`  | mur, dom, aleja albo tunel tuż za bandą | porządkowi rozkładają parawan z dachem i auto znika dopiero pod nim                 |

Wóz przyjeżdża od strony najbliższego punktu dojazdu. Bez wpisu są nimi `gates` i `vehicles`. Gdy program wybrał źle, w planie toru dopisz pole `rescue`. Żaden zakręt nie potrzebuje własnego kodu:

```ts
rescue: {
  // punkty dojazdu: metry od linii startu i strona
  access: list('900L 2700L 3150P'),
  // odcinki poprawione ręcznie: od, do, strona, sposób i, jeśli trzeba, odległość środka wozu od osi toru
  spots: [
    { from: 1240, to: 1310, side: 1, how: 'oslona' },
    { from: 2050, to: 2120, side: -1, how: 'dzwig', away: 15.5 },
  ],
},
```

- Czasu pracy nie ustala obraz, tylko dyrekcja wyścigu (`Hazard.clearAt`). Auto znika z hakiem i plandeką dokładnie w chwili, w której przestaje istnieć w symulacji, na każdym profilu grafiki tak samo.
- Porządkowi czekają za bandą, dopóki dyrekcja nie pozwoli zacząć, nigdy nie stoją bliżej jezdni niż rozbite auto i są z powrotem za bandą, zanim odcinek się zwolni.
- Drzewa w zasięgu ramienia rozstępują się na czas pracy (`makeRoom`).

Sprawdza to `npx vitest run tests/sluzby.test.ts` na każdym torze z listy oraz próba `wraki` w przeglądarce.

## Obraz z toru na telebimach

To próba, domyślnie wyłączona. Włącza ją suwak „Obraz z toru na telebimach” w trybie `?obraz`. Jedna klatka 512×288 powstaje najwyżej 10 razy na sekundę i tylko wtedy, gdy któryś ekran jest w kadrze i ma co najmniej 90 pikseli szerokości. Kosztuje około 80 do 100 dodatkowych wywołań rysowania w tej jednej klatce. Pełna realizacja transmisji to osobny etap.
