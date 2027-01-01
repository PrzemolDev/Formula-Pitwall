# GP Rybnika (makieta)

Uliczny tor w centrum Rybnika, pierwszy projekt zrobiony edytorem z `docs/GENERATOR-TOROW.md`. To makieta do oceny: nie ma jej w menu ani w paczce dla graczy. Drużyny, sponsorzy i samo Grand Prix są zmyślone.

```
npm run generator                       edytor z gotowym projektem
npm run makieta -- rybnik ABC           jeden plik HTML: mapa 2D i gra 3D
npm run generator:proby -- rybnik A 5   próby wyścigu
```

## Warianty

| Wielkość                    | A, deptak                      | B, przez Łony                  | C, Focus Park i Chrobrego      |
| --------------------------- | ------------------------------ | ------------------------------ | ------------------------------ |
| Długość osi                 | 5090 m                         | 4988 m                         | 5645 m                         |
| Zakręty                     | 15                             | 16                             | 22                             |
| Okrążenie w wyścigu próbnym | 1:33,6                         | 1:35,7                         | 1:53,7                         |
| Najwężej                    | 6,4 m przez 25 m               | 5,7 m przez 35 m               | 6,2 m                          |
| Różnica wysokości           | 28,1 m                         | 28,0 m                         | 28,0 m                         |
| Największe nachylenie       | 5,4%                           | 9,1%                           | 13,5%                          |
| Odejście od osi ulic        | średnio 0,2 m, najwięcej 4,2 m | średnio 0,2 m, najwięcej 4,2 m | średnio 0,2 m, najwięcej 5,0 m |
| Dorysowany łącznik          | 36 m                           | 28 m                           | 193 m w 4 miejscach            |

Wariant główny to A. Każdy wariant ma trzy strefy DRS i boksy na 10 stanowisk na terenie po fabryce Ryfama, w stanie po jej wyburzeniu. W rzeczywistości planowane są tam mieszkania i żłobek.

## Skala

Metry są prawdziwe: poprzeczny Mercator z początkiem w środku Rybnika, błąd skali poniżej 1 : 1 000 000. Niczego nie rozciągam do wymyślonej długości. Ronda porównałem z [wykazem miasta](https://www.rybnik.eu/miasto/o-miescie/ronda), który nie brał udziału w pomiarze:

| Rondo         | Średnica w makiecie | Wykaz miasta |
| ------------- | ------------------- | ------------ |
| Wodzisławskie | 30-33 m             | 32 m         |
| Topolczany    | 28 m                | 28 m         |
| Wileńskie     | 63-78 m             | 64-78 m      |
| Gliwickie     | 43-46 m             | 40 m         |

Na rondzie Gliwickim makieta trzyma się krawężników ze zdjęcia lotniczego. Wykaz nie mówi, gdzie mierzono średnicę.

## Próby

Pełna symulacja gry, po 5 wyścigów każdego rodzaju, 10 aut. Liczby to sumy z pięciu wyścigów.

| Próba                                   | A          | B          | C          |
| --------------------------------------- | ---------- | ---------- | ---------- |
| Sucho: wyprzedzenia, kontakty, rozbici  | 97, 3, 2   | 62, 1, 0   | 44, 2, 1   |
| Ulewa: wyprzedzenia, kontakty, rozbici  | 82, 5, 0   | 69, 2, 1   | 63, 0, 1   |
| Noc, zmienna pogoda: to samo            | 92, 1, 3   | 66, 4, 0   | 53, 2, 2   |
| Dotknięcia barier na sucho              | 22         | 8          | 14         |
| Dwa auta obok siebie na sucho           | 306 s      | 192 s      | 117 s      |
| Kwalifikacje: pomiary, kary za blokadę  | 33, 0      | 32, 0      | 37, 0      |
| Zjazd 10 aut naraz, najdłużej w alei    | 45,6 s     | 38,9 s     | 48,8 s     |
| Safety Car i restart w trzech miejscach | 3 z 3      | 3 z 3      | 3 z 3      |
| Powtórka z tego samego ziarna           | identyczna | identyczna | identyczna |

To próby grywalności, a nie pomiar równowagi, na który potrzeba co najmniej 160 wyścigów.

## Co jest przybliżone

- Nachylenie widać, ale symulacja liczy tor jako płaski, tak jak na innych torach.
- Zakręt z Gliwickiej w Powstańców Śląskich ma promień osi 7,8 m, bo domy nie pozwalają na więcej. Tu najczęściej auta ocierają się o bandę.
- Szerokość ulic pochodzi z mapy i pomiaru nawierzchni, z dokładnością około 0,5 m. Krawężniki rond są zmierzone ręcznie.
- Dachy 1374 z 3497 budynków mają prawdziwy kształt z modeli 3D GUGiK. Reszta jest płaska albo dobrana.
- Elewacje zwykłych domów są własne. Ponad czterdzieści modeli znanych miejsc ma prawdziwe wymiary, a podział okien i detale są uproszczone.
- Drzewa stoją w prawdziwych miejscach, ale ich gatunki i kształt są z gry.
- Wysokość jezdni na wiadukcie jest wyliczona z terenu przy przyczółkach.

Źródła i licencje: `docs/LICENCJE.md`.
