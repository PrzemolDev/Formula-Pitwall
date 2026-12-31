# Tor Poznań, duża pętla

Prawdziwa duża pętla Toru Poznań w Przeźmierowie: 4,083 km według operatora, 14 zakrętów, jazda zgodnie z ruchem wskazówek zegara. W menu ma podpis „Tor dodatkowy”, bo nie gości Formuły 1. „Grand Prix Polski” to zmyślony weekend: 75 okrążeń, 306,2 km. Wszystkie obrazy poniżej pochodzą z publicznej wersji gry.

![Cała nitka na mapie i profil wysokości](../grafika/tory/poznan/karta.jpg)

## Galeria

| Miejsce                                   | Obraz                                                        |
| ----------------------------------------- | ------------------------------------------------------------ |
| Start dziesięciu bolidów                  | ![Start](../grafika/tory/poznan/start.jpg)                   |
| Duża patelnia                             | ![Duża patelnia](../grafika/tory/poznan/duza-patelnia.jpg)   |
| Zakręt 2, zwykła kamera z panelami gry    | ![Widok gracza](../grafika/tory/poznan/gracz-hud.jpg)        |
| Zakręt Sławińskiego                       | ![Zakręt Sławińskiego](../grafika/tory/poznan/slawinski.jpg) |
| Mała patelnia                             | ![Mała patelnia](../grafika/tory/poznan/mala-patelnia.jpg)   |
| Odcinek przy ulicy Bukowskiej             | ![Bukowska](../grafika/tory/poznan/bukowska.jpg)             |
| Ostatni zakręt                            | ![Zakręt 14](../grafika/tory/poznan/ostatni-zakret.jpg)      |
| Aleja serwisowa                           | ![Aleja](../grafika/tory/poznan/aleja.jpg)                   |
| Noc i ulewa, zwykła kamera z panelami gry | ![Noc i ulewa](../grafika/tory/poznan/noc-ulewa-hud.jpg)     |
| Ulica Bukowska i lotnisko w tle           | ![Okolica](../grafika/tory/poznan/okolica.jpg)               |
| Samolot nad prostą startową               | ![Samolot](../grafika/tory/poznan/samolot.jpg)               |
| Całe okrążenie w czternastu ujęciach      | ![Przejazd](../grafika/tory/poznan/przejazd.jpg)             |

Zdjęcia i przejazd da się powtórzyć, bo wyścig ma stałe ziarno:

```
PUBLICZNA=1 npm run build:plik
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-poznan.json <folder>
node --experimental-strip-types tools/obraz/ujecia.ts dist-plik/index.html tools/obraz/plan-poznan-przejazd.json <folder>
```

Całe okrążenie najłatwiej obejrzeć w grze: Szybki wyścig, Tor Poznań, dowolna liczba okrążeń, a po wyścigu powtórka z kamery bolidu.

## Wymiary

| Wielkość              | W grze                             | Odniesienie                                                       | Różnica                              |
| --------------------- | ---------------------------------- | ----------------------------------------------------------------- | ------------------------------------ |
| Długość osi jezdni    | 4078,3 m                           | 4083 m (operator); 4080,2 m (pomiar na zdjęciu)                   | −0,12%                               |
| Położenie osi         | cała nitka                         | środek między białymi liniami na zdjęciu GUGiK: do 0,23 m         | -                                    |
| Położenie osi         | cała nitka                         | oś z OpenStreetMap: średnio 0,46 m, najwięcej 1,39 m              | -                                    |
| Szerokość jezdni      | 11,7 m wszędzie                    | 11,5 m między środkami linii na zdjęciu; operator podaje 12 m     | w granicach pomiaru                  |
| Zakręty               | 9 w prawo, 5 w lewo                | tyle samo u operatora                                             | -                                    |
| Różnica wysokości     | 3,35 m (86,4 do 89,75 m n.p.m.)    | numeryczny model terenu GUGiK, siatka 1 m; operator podaje 6,70 m | źródła się nie zgadzają              |
| Największe nachylenie | 1,4%                               | ten sam model                                                     | -                                    |
| Aleja serwisowa       | 449 m, limit 60 km/h               | droga „Depot” z OpenStreetMap; limit z regulaminu zawodów         | początek i koniec limitu przybliżone |
| Strata przy postoju   | 20,7 s sucho, 20,9 s ulewa         | zmierzona w symulacji                                             | -                                    |
| Czas okrążenia        | 64 do 66 s sucho, 76 do 81 s ulewa | rekord toru 1:14,7 (2007), nie w Formule 1                        | w grze jedzie bolid F1               |

## Co jest zmierzone

- **Przebieg, szerokość i linia startu** z ortofotomapy (nalot 17 września 2024, piksel 5 cm). Około 331 m nitki przebiega pod koronami drzew albo w cieniu, więc tam oś jest wyrysowana łagodnym łukiem między widocznymi odcinkami.
- **Wysokość jezdni** z numerycznego modelu terenu.
- **Barierki i mury** z OpenStreetMap. Tam, gdzie mapa ich nie ma, pobocze jest otwarte, a auto zatrzymuje się na trawie.
- **Pułapki żwirowe, sześć wież dla porządkowych, budynki, tor kartingowy i łączniki** z OpenStreetMap, sprawdzone na zdjęciu.

## Co jest przybliżone

- **Wiadukt drogi technicznej** za Zakrętem 13 jest w grze o około 1,2 m wyższy niż naprawdę, żeby nad jezdnią zostawało co najmniej 4,5 m.
- **Nachylenie nie wpływa na jazdę**, tak samo jak na innych torach. Tutaj różnica jest prawie niezauważalna.
- **Garby i łaty na asfalcie** nie są odwzorowane.
- **Domy i lotnisko** stoją według mapy, ale ich wygląd jest własny. Mapa zwykle nie podaje wysokości budynków.
- **Pole position** jest po lewej, tak jak podaje operator. Lista torów FIA z marca 2026 podaje prawą stronę.

## Co dodała gra

- Pola startowe dla dziesięciu bolidów, światła, panele, telebimy, reklamy i oświetlenie nocne.
- Dziesięć stanowisk Formuły w alei. Prawdziwy tor nie ma stałych garaży tego rodzaju, więc stoją wzdłuż istniejącego budynku.
- Cztery tymczasowe trybuny: przy starcie, przy Dużej patelni, przy Małej patelni i przy ulicy Bukowskiej.
- Strefa DRS na prostej startowej (pomiar 3638 m, otwarcie 3893 m, koniec 377 m) i podział na trzy sektory.
- Samochody na ulicy Bukowskiej i samoloty. Ulica jest prawdziwa i ma dwie jezdnie, ale ruch jest zmyślony. Jeden samolot ląduje i jeden startuje mniej więcej co pięć minut.

Tor kartingowy, łączniki i drogi techniczne widać, ale nie należą do okrążenia: wyścig liczy metry po dużej pętli, a najbliższe dwie nitki dzieli ponad 80 m.

## Próby

118 pełnych wyścigów prowadzonych przez grę (`npm run seria`), ziarna od 0, model jazdy 27. Mijanki liczone są po pierwszym okrążeniu, a „wygrane z P1” to wyścigi, które wygrało auto z pierwszego pola.

| Wyścig                             | Wyścigi | Dojechało | Mijanki w wyścigu | Wygrane z P1 | Zderzenia lekkie / średnie / ciężkie |
| ---------------------------------- | ------- | --------- | ----------------- | ------------ | ------------------------------------ |
| 5 okrążeń, 5 aut                   | 8       | 40 z 40   | 1,1               | 8 z 8        | 0 / 0 / 0                            |
| 5 okrążeń, 10 aut                  | 8       | 80 z 80   | 5,4               | 8 z 8        | 2 / 0 / 0                            |
| 10 okrążeń, 5 aut, sucho           | 12      | 60 z 60   | 2,7               | 5 z 12       | 0 / 0 / 0                            |
| 10 okrążeń, 5 aut, zmienna pogoda  | 12      | 60 z 60   | 2,0               | 6 z 12       | 0 / 0 / 0                            |
| 10 okrążeń, 5 aut, ulewa           | 12      | 60 z 60   | 1,8               | 11 z 12      | 0 / 0 / 0                            |
| 10 okrążeń, 10 aut, sucho          | 12      | 120 z 120 | 8,8               | 5 z 12       | 0 / 0 / 1                            |
| 10 okrążeń, 10 aut, zmienna pogoda | 12      | 120 z 120 | 8,5               | 4 z 12       | 0 / 3 / 0                            |
| 10 okrążeń, 10 aut, ulewa          | 12      | 120 z 120 | 7,8               | 11 z 12      | 0 / 5 / 0                            |
| 20 okrążeń, 5 i 10 aut             | 16      | 119 z 120 | 8,1               | 8 z 16       | 0 / 1 / 0                            |
| 75 okrążeń, 5 i 10 aut             | 14      | 110 z 110 | 20,9              | 9 z 14       | 1 / 0 / 0                            |

Żadne auto nie utknęło ani nie nałożyło się na inne. Na 903 postoje gra cztery razy odłożyła zjazd o okrążenie, za każdym razem z podanym powodem: auto nie zmieściło się we wjeździe albo zajmował go rywal. Jedyne auto, które nie dojechało, obróciło się i uderzyło w bandę, a służby zabrały je podczas wirtualnego samochodu bezpieczeństwa.

W ulewie wygrywa prawie zawsze auto z pierwszego pola: 11 z 12 wyścigów na 10 okrążeń. Tak samo jest na Interlagos (11 z 12). Na Monzy i Spielbergu, w tej samej próbie, jest to 7 do 10 z 12.

## Jak odtworzyć tor z plików

```
npm run tor -- nitka poznan --sprawdz
npm run aleje -- poznan --sprawdz
npm run tor -- bandy poznan --sprawdz
npm run tor -- buduj poznan --sprawdz
npm run tor -- sprawdz poznan
```

Samodzielną makietę z lotu ptaka składa `npm run tor -- makieta poznan`. Źródła i licencje: `docs/LICENCJE.md` i `tory/poznan/zrodla/spis.json`.
