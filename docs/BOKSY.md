# Aleja serwisowa

Zjazd do boksu, postój, praca mechaników i powrót na tor. Wyścig, w którym nikt nie zjeżdża, liczy się co do bitu tak samo jak bez alei.

## Styk z resztą gry

- `car.tyres` zmienia tylko `fitTyres(car, compound)` w `race.ts`.
- `race.callToBox(driverId, compound)` wzywa auto z wnętrza symulacji, np. po pęknięciu opony. Zwraca okrążenie zjazdu albo `null`, gdy przed metą zjazdu już nie ma. Wołać tylko w trakcie kroku. Wcześniejsze wezwanie gracza i wybrane przez niego opony zostają. Wolne auto (poniżej 45 m/s) zdąży także po ostatniej chwili na zwykłe wezwanie.
- `src/sim/pit/advice.ts` to jedyny plik z radami o zjeździe. Korzystają z niego także plany rywali.
- Auta w alei prowadzi `PitSystem`, a jadące po torze ich nie widzą. Rozbite auto (`car.trouble`) nie wjedzie do alei.
- Po każdej zmianie, która wpływa na wyścig albo na wiadomości sieciowe, podnieś `MODEL_VERSION` lub `PROTOCOL`.

## Zdarzenia i dane dla dźwięku

Zdarzenia w `race.events`, zawsze z krokiem symulacji:

| Rodzaj                                           | Znaczenie                                                     | Pola                                                |
| ------------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------- |
| `pit-order`, `pit-cancel`, `pit-refused`         | wezwanie, odwołanie, odmowa                                   | `reason`: opony S/M/H albo powód, `lead`: okrążenie |
| `pit-entry`, `pit-limit`, `pit-free`, `pit-exit` | zjazd z toru, ogranicznik włączony i wyłączony, powrót na tor | `pit-exit.lead`: strata w sekundach                 |
| `pit-queue`, `pit-stop`                          | czeka na zajęte stanowisko, stanął u mechaników               |                                                     |
| `pit-penalty`, `pit-service`                     | początek kary i początek pracy                                | `pit-penalty.lead`: sekundy                         |
| `pit-hold`, `pit-release`                        | „czekaj” i zielone światło                                    | `pit-hold.rivalId`: kto nadjeżdża                   |

Cały plan postoju jest w `car.pit.stop` od chwili zatrzymania, w krokach symulacji: `at`, `service`, `frontUp`, `rearUp`, `wheels[4]` (`gunOff`, `off`, `on`, `gunOn`, `retry`, `done`), `down`, `ready`, `release`. Koła: lewe przednie, prawe przednie, lewe tylne, prawe tylne. Dźwięki da się więc zaplanować z wyprzedzeniem.

Odgłosy mechaników rozpisuje z tego planu `src/audio/pit.ts`. Radio mówi o wezwaniu dopiero po `pit-order` przyjętym przez grę, „Czekaj” tylko wtedy, gdy auto naprawdę czeka, a „Jedź” pada razem z zielonym światłem i przerywa każde inne zdanie. Kara ogłoszona przed zaplanowanym zjazdem ma osobne zdania („Odbędziemy ją w boksie”).

## Jak to działa

- `src/sim/pit/lane.ts`: aleja to osobna droga. `u` to metry wzdłuż, `w` metry w stronę garaży. `car.distance` rośnie tak jak na torze, więc linia, okrążenia i kolejność działają bez wyjątków.
- `system.ts`: wezwania, wjazd, ruch, kolejka, postój, wypuszczenie. Cały stan jest w aucie (`box`, `pit`, `pits`, `tyres`).
- `crew.ts`: harmonogram mechaników ze skrótu ziarna wyścigu. Animacja (`src/render/pit/moves.ts`) tylko go odczytuje.
- Nowy tor: opisz aleję w `tory/<tor>/aleja.json` (strona, ogranicznik, stanowiska, linia startu i oś szybkiego pasa co około 10 m), a potem `npm run aleje -- <tor>`. Pozostałe aleje się nie zmieniają, a `--sprawdz` tylko porównuje. Aleje Monzy, Monako i Spielbergu powstały starszą drogą, z folderu z danymi torów. Aleja z tunelem w Yas Marina nie była próbowana.
- `npm run boksy -- monza 0 20 14 4` liczy losowe postoje i wypisuje nałożenia aut. Szóste pole to tempo stawki, np. `0.45` jak za samochodem bezpieczeństwa.

## Obraz postoju

Wszystko w `src/render/pit` tylko czyta plan postoju z symulacji. Nic nie wydłuża postoju i nie pamięta poprzednich klatek, więc po powrocie do gry i przy innej liczbie klatek ekipa stoi tak samo.

| Plik         | Co robi                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `plan.ts`    | wybiera auto obsługiwane przy stanowisku. Ekipa wychodzi dopiero do auta w alei, więc nie zdradza rozkazów rywala |
| `moves.ts`   | miejsce, postawa i dłonie każdego mechanika, koła, podnośniki i nosy w rękach                                     |
| `nose.ts`    | chwile, w których stary przód odchodzi od auta i nowy trafia na miejsce. Czyta je też dźwięk                      |
| `crew.ts`    | rysuje ludzi, narzędzia, węże i koła jednym zestawem brył na wszystkie ekipy                                      |
| `garages.ts` | wnętrza garaży, sprzęt i tablice. Odległość bramy mierzy na gotowym otoczeniu, więc nowy tor nie wymaga ustawień  |
| `board.ts`   | napisy na tablicy: tylko to, co widać przy aucie albo podaje dyrekcja                                             |
| `film.ts`    | ujęcia: dojazd, praca, poprawiane koło, wymiana przodu, czekanie na ruch, wyjazd                                  |

Każde koło i każdy przód jest zawsze w jednym miejscu: na aucie, w rękach albo w garażu. Pilnuje tego `tests/boksy-obraz.test.ts`.

Klatki z dowolnego postoju robi `node --experimental-strip-types tools/obraz/postoj.ts dist-plik/index.html tools/obraz/plan-postoj.json <folder>`. Ten sam plan uruchomiony na dwóch wersjach gry daje porównanie przed i po.
