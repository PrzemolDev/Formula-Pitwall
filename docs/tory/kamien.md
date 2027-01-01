# GP Kamienia (makieta)

Uliczno-leśny tor w Rybniku-Kamieniu, drugi projekt z edytora opisanego w `docs/GENERATOR-TOROW.md`. To osobny tor, niezależny od GP Rybnika. Tak jak Rybnik jest makietą do oceny: nie ma go w menu ani w paczce dla graczy.

```
npm run makieta -- kamien AB            jeden plik HTML: mapa 2D i gra 3D
npm run generator:proby -- kamien A 2   próby wyścigu
```

## Warianty

| Wielkość                | A, ulice i las (główny)         | B, pętla uliczna           |
| ----------------------- | ------------------------------- | -------------------------- |
| Długość osi             | 5683 m                          | 3432 m                     |
| Zakręty                 | 22                              | 7                          |
| Okrążenie jednego auta  | 1:37,0                          | 0:55,7                     |
| Najwężej                | 9,6 m                           | 9,8 m                      |
| Najciaśniejszy łuk osi  | 11,5 m                          | 8,2 m                      |
| Różnica wysokości       | 23,8 m                          | 9,9 m                      |
| Największe nachylenie   | 11,5%                           | 3,5%                       |
| Dorysowana droga        | 3081 m: powrót przez łąki i las | brak                       |
| Budynki usunięte w grze | 0                               | 2                          |
| Boksy na 10 stanowisk   | na prostej w lesie              | na łące przy ul. Szewczyka |

A jedzie Jodłową, Księdza Jana Pojdy, przez rondo Ukraińskie, Alojzego Szewczyka, rondo Pod Zegarem i Teofila Brzozy, a wraca autorską drogą przez łąki i las. Przebieg pochodzi z makiety właściciela projektu. B to pętla Szewczyka, rondo Pod Zegarem, Willowa, Arki Bożka, Robotnicza i rondo Ukraińskie, w całości po prawdziwych ulicach.

Na obu rondach A skraca łuk i jedzie lewą stroną wyspy.

## Znane miejsca

- Szkoła Podstawowa nr 28 z boiskiem i niebieską wiatą przystanku.
- Remiza OSP z otwartymi garażami i dwoma wozami. W nocnym wyścigu większy wóz błyska na niebiesko, w dzień światła są zgaszone.
- Kościół św. Brata Alberta z domem parafialnym, srebrną wieżą i krzyżem 26 m nad ziemią.
- Ronda Ukraińskie i Pod Zegarem z prawdziwymi krawężnikami i wysepkami.

Hotel Olimpia i basen MOSiR nie mają własnych modeli: stoją jako zwykłe bryły z mapy.

## Próby

Pełna symulacja gry, po 2 wyścigi każdego rodzaju, 10 aut. Liczby to sumy z dwóch wyścigów.

| Próba                                   | A          | B          |
| --------------------------------------- | ---------- | ---------- |
| Sucho: wyprzedzenia, kontakty, rozbici  | 35, 1, 1   | 30, 2, 0   |
| Ulewa: wyprzedzenia, kontakty, rozbici  | 22, 1, 1   | 15, 2, 0   |
| Noc, zmienna pogoda: to samo            | 34, 0, 1   | 19, 0, 0   |
| Dotknięcia barier na sucho              | 3          | 0          |
| Dwa auta obok siebie na sucho           | 113 s      | 163 s      |
| Kwalifikacje: pomiary, kary za blokadę  | 37, 0      | 29, 0      |
| Zjazd 10 aut naraz, najdłużej w alei    | 30,7 s     | 27,4 s     |
| Safety Car i restart w trzech miejscach | 3 z 3      | 3 z 3      |
| Powtórka z tego samego ziarna           | identyczna | identyczna |

To próby grywalności, a nie pomiar równowagi, na który potrzeba co najmniej 160 wyścigów.

## Co jest przybliżone

- Nachylenie widać, ale symulacja liczy tor jako płaski, tak jak na innych torach.
- Wysokości 1923 z 3494 budynków są zmierzone. Reszta stoi poza zmierzonym pasem albo jest nowsza niż pomiar lotniczy, więc ma wysokość domyślną.
- Elewacje zwykłych domów są własne. Znane miejsca mają prawdziwe obrysy i wysokości, a podział okien i detale są uproszczone.
- Zegar na rondzie Pod Zegarem stoi we właściwym miejscu, ale jego wygląd jest umowny: z lotu ptaka widać tylko słup i cztery ramiona.
- Drzewa stoją w prawdziwych miejscach i mają zmierzoną wysokość, ale gatunki i kształt są z gry.

Źródła i licencje: `docs/LICENCJE.md`.
