# Szybsza końcowa weryfikacja: pomiar przed i po

Pomiar z 29 i 30 grudnia 2026. Obok leży ten sam wynik w `szybsza-weryfikacja.json`. Instrukcja polecenia: `docs/TESTY-AUTOMATYCZNE.md`, część „Audyt”.

## Wynik

Ten sam commit gry (`286ce32b6625f3612dde6d9f0ba0779df257ccc8`), ten sam komputer w chmurze (4 rdzenie, 15 GB pamięci, bez karty graficznej), ten sam zakres testów.

| Sposób                                                      | Czas całości        | Przebiegi                    |
| ----------------------------------------------------------- | ------------------- | ---------------------------- |
| Dotychczasowy: pobranie, `obraz`, `pogoda` × 2, `test-full` | 1350 s (22,5 min)   | 1                            |
| `npm run audit`, świeże pobranie, z wynikami Actions        | **304 s (5,1 min)** | mediana z 3: 307, 304, 294 s |
| `npm run audit`, wszystko liczone od zera                   | 575 s (9,6 min)     | 1                            |
| To samo polecenie drugi raz                                 | 16 s                | 1                            |

Dotychczasowy sposób zmierzyłem raz, a w czasie jego pełnego testu ten komputer wykonywał też drobną pracę. Różnica jest wielokrotnie większa niż rozrzut trzech nowych przebiegów.

| Etap                     | Dotychczas | Nowy, z Actions  | Nowy, od zera |
| ------------------------ | ---------- | ---------------- | ------------- |
| Pobranie i pakiety       | 3 s        | 3 s              | 0 s, już były |
| Kopie, wzorce, budowanie | w testach  | 2–6 s            | 2 s           |
| Testy i zdjęcia          | 1346 s     | ok. 285 s        | 561 s         |
| Czekanie na Actions      | –          | 0 s, były gotowe | –             |
| Porównanie obrazów       | w testach  | 6 s              | 6 s           |
| Arkusz i raport          | brak       | 6–8 s            | 6 s           |

Najdłuższy etap to nadal testy i zdjęcia. Bez Actions najdłuższe zadanie to część 5 testów kodu (126 s), a z Actions zdjęcia nocnej ulewy w Monako (ok. 68 s). Obejrzenie arkusza jest osobną pracą: to 17 obrazów z planszami zamiast kilkudziesięciu pojedynczych zdjęć. Narzędzie nie mierzy jego czasu.

| Zadania         | Wykonane tutaj | Z GitHub Actions | Wznowione | Pominięte    |
| --------------- | -------------- | ---------------- | --------- | ------------ |
| Świeże pobranie | 18             | 7                | 0         | pomiar karty |
| Od zera         | 25             | 0                | 0         | pomiar karty |
| Powtórka        | 0              | 7                | 18        | pomiar karty |

Zakres nie jest mniejszy: komplet testów kodu, wszystkie scenariusze z powtórką, 100 wyścigów, menu, zgodność obrazu z symulacją, bandy i cztery warianty pogody na trzech torach. Doszły krótkie sekwencje ruchu i porównanie obrazu ze Spielberga i Monako.

## Skąd przyspieszenie

1. **Zdjęcia bez zbędnych klatek.** Na drodze do ujęcia gra liczyła i rysowała dziesiątki klatek, których nikt nie ogląda. Teraz tylko je liczy. Jeden zestaw Monzy trwa 24 s zamiast 58 s. Sprawdzone na 30 zdjęciach i klatkach z trzech torów: 27 jest takich samych co do punktu, a w trzech różniło się od 10 do 44 punktów na wygładzeniu liter panelu, nie w obrazie 3D.
2. **Zadania naraz.** Cztery zestawy zdjęć Monzy: 117 s przy jednym procesie, 73 s przy dwóch, 64 s przy trzech, 53 s przy czterech. Osiem zestawów z dwóch pozostałych torów: 128 s przy czterech naraz, 142 s przy sześciu i 127 s przy ośmiu, więc powyżej liczby rdzeni nie ma już zysku. Szczyt pamięci przy czterech: 4,4 GB dla całego systemu. Stąd domyślne ustawienie: tyle zadań, ile rdzeni i ile zmieści pamięć.
3. **Wyniki GitHub Actions** dla dokładnie tego samego commita zastępują typy i sześć części testów kodu.
4. **Wznawianie.** Powtarza się tylko to, czego brakuje albo co zmieniło warunki.

## Co wykrywa: próby na kopiach

| Celowa usterka                              | Wynik                                                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Usunięty plik wzorca                        | na starcie „brakujące 1”, zdjęcie `niepełne`; z `--baza` porównanie dwóch wersji, bez słowa „zgodne” |
| Usunięta minimapa                           | dwa zdjęcia ze stanem `błąd`: „panele na ekranie: zniknęły, ma być mini”                             |
| Zabity proces jednego zadania               | AWARIA tego zadania, pozostałe skończyły, ponowienie wykonało tylko brakujące                        |
| Audyt przerwany w połowie                   | gotowe zadania zostały, następne uruchomienie dokończyło dwa brakujące                               |
| Actions zielone tylko dla próbnego scalenia | wynik odrzucony z podanym powodem, zadanie policzone na miejscu                                      |

Zatwierdzone wzorce nie były przy tym zmieniane. Usterki istniały tylko w kopiach poza repozytorium.

## Czego porównanie dotąd nie widziało

- **Łagodna zmiana barwy.** Czerwona tarka zmieniła odcień o około 11 stopni z 255 i porównanie pokazywało 0% różnic. Teraz jest na to osobny alarm. Znalazł trzy takie zdjęcia.
- **SSIM** pomaga w kolejności oglądania: najniższe wartości (0,82–0,92) miały zbliżenia opony, gdzie naprawdę zmienił się kształt felgi i cień. Duży procent zmienionych punktów przy SSIM powyżej 0,99 oznaczał inne światło na trawie. Nie służy do zaliczania prób.

- **Inne nazwy na zdjęciach.** Końcowy przebieg pokazał 14 różnic w tej samej wersji gry. Na wzorcach były nazwy demonstracyjne, a narzędzie opisało je jako prywatne, bo użyło gry zbudowanej wcześniej z innymi nazwami. Poprawiony jest opis wzorców, bez zmiany zdjęć, a narzędzie buduje teraz grę ponownie, gdy zmieniają się nazwy.
- **Mgła zależna od czasu wczytywania.** W jednym z trzech końcowych przebiegów trzy zdjęcia nocnej ulewy w Monako miały inny układ kłębów. Gra doczytuje w tle dokładny model bolidu, a to zużywa te same liczby losowe co mgła. Próba czeka teraz na ten model przed budową toru. Powtórzone przebiegi dały potem identyczne zdjęcia. Sześć wzorców Monzy z ulewy zapisałem ponownie po obejrzeniu, bo miały dawny układ mgły. W samej grze to nie jest usterka.

## Ostatni przebieg

Commit `3bc47d97f0cf9fcad83e719178662b61310ac5c5` (gra po sześciu etapach grafiki): część chmurowa **PASS**, 60 z 60 zdjęć zgodnych z wzorcami, 18 zadań policzonych tutaj i 7 z Actions. Pierwsze przejście trwało 311 s, a po zapisaniu sześciu wzorców to samo polecenie dokończyło porównanie w 18 s.

## Ograniczenia

- Bez karty graficznej wynik całości to zawsze NIEPEŁNY. Część chmurowa jest podana osobno, a pomiar karty dołącza się opcją `--laptop`.
- Wyniki Actions pomagają tylko tam, gdzie jest Linux i Node 22. Na Windowsie testy kodu liczą się na miejscu.
- Przy wolnej pamięci około 4 GB ogranicza ona liczbę zadań bardziej niż rdzenie, więc na takim komputerze pełny zakres trwa podobnie jak dotąd. Tam wystarcza samo zadanie `karta`.
- Zdjęcia pokazują renderer programowy. Płynność i wygląd na karcie trzeba sprawdzać osobno.

## Powtórzenie jednego zadania

```
npm run audit -- --sha <pełny SHA> --baza <pełny SHA> --zadania monaco/noc-ulewa --od-zera
```

Nazwa może być początkiem, na przykład `monaco` albo `testy-3`. Gotowe polecenie dla każdego błędu jest w raporcie.
