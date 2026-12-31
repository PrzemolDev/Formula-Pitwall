# Autódromo José Carlos Pace, Interlagos

Pełny tor Grand Prix w układzie z sezonu 2025 (4,309 km, 71 okrążeń, jazda przeciwnie do ruchu wskazówek zegara). Wszystkie obrazy poniżej pochodzą z publicznej wersji gry.

![Cała nitka na mapie i profil wysokości](../grafika/tory/interlagos/karta.jpg)

## Galeria

| Miejsce                                         | Obraz                                                       |
| ----------------------------------------------- | ----------------------------------------------------------- |
| Start dziesięciu bolidów                        | ![Start](../grafika/tory/interlagos/start.jpg)              |
| S do Senna                                      | ![S do Senna](../grafika/tory/interlagos/senna.jpg)         |
| Descida do Lago, zwykła kamera z panelami gry   | ![Descida do Lago](../grafika/tory/interlagos/lago-hud.jpg) |
| Środek toru przed Bico de Pato                  | ![Środek](../grafika/tory/interlagos/srodek.jpg)            |
| Junção                                          | ![Junção](../grafika/tory/interlagos/juncao.jpg)            |
| Podjazd do mety, po prawej osobny wjazd do alei | ![Podjazd](../grafika/tory/interlagos/podjazd.jpg)          |
| Postój w boksach                                | ![Postój](../grafika/tory/interlagos/postoj.jpg)            |
| S do Senna w nocy i w ulewie                    | ![Noc](../grafika/tory/interlagos/noc-senna.jpg)            |
| Przed Bico de Pato w nocy i w ulewie            | ![Noc i ulewa](../grafika/tory/interlagos/noc-ulewa.jpg)    |
| Przejazd Junção, meta, S do Senna               | ![Przejazd](../grafika/tory/interlagos/przejazd.jpg)        |

Zdjęcia i przejazd da się powtórzyć, bo wyścig ma stałe ziarno:

```
PUBLICZNA=1 npm run build:plik
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-interlagos.json <folder>
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-interlagos-przejazd.json <folder>
```

## Wymiary

| Wielkość              | W grze                      | Odniesienie                                        | Różnica                   |
| --------------------- | --------------------------- | -------------------------------------------------- | ------------------------- |
| Długość osi jezdni    | 4289,7 m                    | 4309 m (FIA)                                       | −0,45%                    |
| Położenie osi         | cała nitka                  | TUMFTM: mediana 1,7 m, 95% do 4,3 m                | do 5,4 m w jednym miejscu |
| Położenie osi         | cała nitka                  | mapa FIA Grand Prix São Paulo 2025: mediana 0,76 m | -                         |
| Szerokość jezdni      | 11,8 m wszędzie             | TUMFTM: średnio 11,9 m                             | uśredniona                |
| Różnica wysokości     | 42,3 m                      | model terenu SRTM, siatka około 30 m               | -                         |
| Największe nachylenie | 10,2% (zjazd w S do Senna)  | ten sam model                                      | -                         |
| Koniec sektora 1 i 2  | 1178 m i 3115 m             | mapa FIA                                           | odczyt z mapy             |
| DRS Reta Oposta       | pomiar 416 m, start 772 m   | mapa FIA                                           | odczyt z mapy             |
| DRS prosta startowa   | pomiar 3402 m, start 3772 m | mapa FIA                                           | odczyt z mapy             |
| Aleja serwisowa       | 1347 m, limit 80 km/h       | mapa FIA                                           | stanowiska 14 m wcześniej |
| Strata przy postoju   | 22,5 s sucho, 23,6 s ulewa  | zmierzona w symulacji                              | -                         |

## Co jest przybliżone

- **Nachylenie nie wpływa na jazdę.** Podjazd od Junção do mety widać, ale symulacja liczy tor jako płaski, tak jak na innych torach. O walce na podjeździe decydują więc wyjście z Junção, cień i Boost, a nie stromizna. Zmiana wymagałaby przebudowy fizyki wszystkich torów.
- **Garby na jezdni** są drobniejsze niż siatka danych wysokości, więc ich nie ma.
- **Stanowiska w boksach stoją 14 m wcześniej niż na planie.** Na końcu budynku aleja zaczyna skręcać i ostatni garaż wchodziłby w nią rogiem.
- **Mur boksów nie ma daszków dla inżynierów**, bo między torem a aleją nie ma na nie miejsca. Brama startowa z tego samego powodu trzyma się jednej strony.
- **Trybuny na podjeździe i na Reta Oposta** ustawił autor. Nie ma ich na mapie, a podczas Grand Prix stoją w tych miejscach. Ich wymiary są przybliżone.
- **Domy** stoją według mapy do 420 m od toru. Mapa zwykle nie podaje ich wysokości, a wygląd jest własny.
- **Kolory tarek** (zielone i żółte) są własnym wyborem.
- **Deszcz nie zostaje na jednej części toru.** W pogodzie dynamicznej front przechodzi odcinek po odcinku, ale potem pada nad całym torem. Nierówno schnie dopiero jezdnia: linia jazdy szybciej, a zagłębienia i reszta toru wolniej.

## Próba przesychającego toru

Samotna jazda, 20 okrążeń, start w ulewie (`drying`, ziarno 1). Pilnuje tego `tests/pogoda-tory.test.ts`.

| Opony                         | Czas wyścigu |
| ----------------------------- | ------------ |
| W, na 7. okrążeniu M          | 1523,9 s     |
| W, na 3. okrążeniu I, na 7. M | 1528,2 s     |
| W do 12. okrążenia, potem M   | 1569,2 s     |

W pełnym wyścigu (71 okrążeń) plan W, I, S, M jest o niecałą sekundę wolniejszy od planu W, S, M, więc oba mają sens.

## Jak odtworzyć tor z plików

```
npm run tor -- nitka interlagos --sprawdz
npm run aleje -- interlagos --sprawdz
npm run tor -- buduj interlagos --sprawdz
npm run tor -- sprawdz interlagos
```

Źródła i licencje: `docs/LICENCJE.md` i `tory/interlagos/zrodla/spis.json`. Mapy FIA i baza TUMFTM posłużyły tylko do sprawdzenia. Nie ma ich w repozytorium.
