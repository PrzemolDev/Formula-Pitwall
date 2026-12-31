# Circuit de Spa-Francorchamps

Pełny tor Grand Prix w układzie z sezonu 2025 (7,004 km, 44 okrążenia, jazda zgodnie z ruchem wskazówek zegara). Wszystkie obrazy poniżej pochodzą z publicznej wersji gry.

![Cała nitka na mapie i profil wysokości](../grafika/tory/spa/karta.jpg)

## Galeria

| Miejsce                                        | Obraz                                                 |
| ---------------------------------------------- | ----------------------------------------------------- |
| Start                                          | ![Start](../grafika/tory/spa/start.jpg)               |
| Eau Rouge i Raidillon                          | ![Raidillon](../grafika/tory/spa/raidillon.jpg)       |
| Prosta Kemmel                                  | ![Kemmel](../grafika/tory/spa/kemmel.jpg)             |
| Les Combes, zwykła kamera z panelami gry       | ![Les Combes](../grafika/tory/spa/les-combes-hud.jpg) |
| Pouhon                                         | ![Pouhon](../grafika/tory/spa/pouhon.jpg)             |
| Postój w boksach                               | ![Postój](../grafika/tory/spa/postoj.jpg)             |
| Raidillon w nocy i w ulewie                    | ![Noc](../grafika/tory/spa/noc-raidillon.jpg)         |
| Bus Stop w nocy, w ulewie, z wjazdem do alei   | ![Noc i ulewa](../grafika/tory/spa/noc-ulewa.jpg)     |
| Przejazd Eau Rouge, Raidillon, Kemmel (okr. 2) | ![Przejazd](../grafika/tory/spa/przejazd.jpg)         |

Zdjęcia i przejazd da się powtórzyć klatka w klatkę, bo wyścig ma stałe ziarno:

```
PUBLICZNA=1 npm run build:plik
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-spa.json <folder>
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-spa-przejazd.json <folder>
```

## Wymiary

| Wielkość              | W grze                      | Odniesienie                                     | Różnica                                 |
| --------------------- | --------------------------- | ----------------------------------------------- | --------------------------------------- |
| Długość osi jezdni    | 6989,8 m                    | 7004 m (FIA), 7000,8 m (TUMFTM)                 | −0,2%                                   |
| Położenie osi         | cała nitka                  | TUMFTM: mediana 0,65 m, 95% do 1,9 m            | do 5,6 m w jednym miejscu               |
| Położenie osi         | cała nitka                  | mapa FIA Grand Prix Belgii 2025: mediana 0,17 m | -                                       |
| Szerokość jezdni      | 11,0 m wszędzie             | 9-19 m, średnio 9,8-11 m zależnie od źródła     | uśredniona                              |
| Różnica wysokości     | 100,8 m                     | 102,2 m (formula1.com)                          | −1,4 m                                  |
| Największe nachylenie | 12,3% (Raidillon)           | 12,3% z niezależnego modelu terenu              | patrz niżej                             |
| Koniec sektora 1 i 2  | 2124 m i 4908 m             | mapa FIA                                        | odczyt z mapy                           |
| DRS Kemmel            | pomiar 660 m, start 1474 m  | mapa FIA                                        | odczyt z mapy                           |
| DRS prosta startowa   | pomiar 6408 m, start 6698 m | mapa FIA                                        | odczyt z mapy                           |
| Aleja serwisowa       | 771 m, limit 80 km/h        | mapa FIA                                        | wjazd z zewnętrznej Bus Stop, po prawej |
| Strata przy postoju   | 16,2 s sucho, 15,6 s ulewa  | zmierzona w symulacji                           | -                                       |

Nic nie jest rozciągnięte do długości oficjalnej. Brakujące 14 m to różnica między osią jezdni a linią, którą mierzy FIA.

## Co jest przybliżone

- **Nachylenie nie wpływa na jazdę.** Góry i doliny widać na obrazie, a auta stoją na nich kołami, ale symulacja liczy tor jako płaski. Tak samo jest na Monako i Spielbergu. Zmiana wymagałaby przebudowy fizyki wszystkich torów, więc nie jest częścią tego toru.
- **Raidillon jest łagodniejszy niż w opowieściach.** Dane wysokości mają siatkę około 30 m, więc najostrzejsze miejsce (podawane bywa 17%) wychodzi na 12,3%.
- **Prosta Kemmel między 1230 a 1660 m wznosi się równo.** Oba modele terenu pokazywały tam korony drzew, a nie drogę. Odcinki o mniejszej pewności zaznacza `tory/spa/profil.svg`.
- **Jezdnia ma wszędzie 11 m.** Prawdziwa bywa węższa w lesie i szersza przy La Source.
- **Granice sektorów, strefy DRS, panele i posterunki** odczytano z mapy z dokładnością kilku metrów.
- **Domy i trybuny** stoją według mapy, ale ich wygląd jest własny. Mapa często nie podaje wysokości, więc jest dobrana (`tory/spa/poprawki.json`). Trybuna rallycrossu jest pusta, bo podczas Grand Prix nie patrzy na tor.
- **Las** ma prawdziwe granice, ale pojedyncze drzewa są rozsypane losowo ze stałym ziarnem.
- **Deszcz nie zostaje na jednej części toru.** W pogodzie dynamicznej front przechodzi nad torem odcinek po odcinku, więc początek i koniec deszczu nie wypadają wszędzie naraz. Potem pada jednak nad całym torem, a woda na odcinkach różni się najwyżej o około 0,18 w skali od 0 do 1. Trwała ulewa w jednym sektorze przy suchym drugim wymaga zmiany wspólnej pogody.

## Próba zmiennej pogody

Samotna jazda, 20 okrążeń, deszcz w środku wyścigu (`cycle`, ziarno 1). Pilnuje tego `tests/pogoda-tory.test.ts`.

| Opony                                             | Czas wyścigu |
| ------------------------------------------------- | ------------ |
| M, na 6. okrążeniu I, na 13. S                    | 2246,1 s     |
| M, na 7. okrążeniu W, na 14. S                    | 2268,3 s     |
| M przez cały deszcz, na 13. okrążeniu S na suchym | 2474,7 s     |

## Jak odtworzyć tor z plików

```
npm run tor -- nitka spa --sprawdz
npm run aleje -- spa --sprawdz
npm run tor -- buduj spa --sprawdz
npm run tor -- sprawdz spa
```

Źródła i licencje: `docs/LICENCJE.md` i `tory/spa/zrodla/spis.json`. Mapy FIA i baza TUMFTM posłużyły tylko do sprawdzenia. Nie ma ich w repozytorium.
