# Edytor i generator torów

Edytor robi tor uliczny z mapy prawdziwego miasta: klikasz ulice, ustawiasz boksy i od razu jedziesz w prawdziwej grze. Działa w przeglądarce na Twoim komputerze. Nie wchodzi do gry, którą dostają gracze.

## Uruchomienie

Kliknij dwa razy `Edytor-Torow.cmd` w głównym folderze kodu albo wpisz `npm run generator`. Przeglądarka otworzy się sama. Czarne okno musi zostać otwarte, a zamyka się je po pracy. Potrzebny jest Node.js 22.12 lub nowszy.

Dla kogoś bez kodu gry jest gotowy folder: `npm run generator:folder` składa go w `dist-edytor`, a po dołożeniu `program/node.exe` wystarczy w nim kliknąć `Edytor-Torow.cmd`. Projekty zapisują się wtedy w jego folderze `tory-wlasne`. Ten folder jest prywatny i nie trafia do repozytorium.

## Siedem kroków

1. **Projekt.** Wybierz gotowy tor albo utwórz nowy. Nowy tor bierze mapę z internetu dla wskazanego miejsca albo z Twojego pliku GeoJSON, GPX lub zapisu Overpass. Ślad GPX od razu staje się trasą.
2. **Trasa.** Kliknij „Klikaj skrzyżowania” i wskazuj kolejne miejsca, a linia poprowadzi się ulicami. Kliknięcie pierwszego punktu domyka pętlę. Punkty można przeciągać, kliknięcie w linię dokłada nowy. Łącznik, którego nie ma w mieście, rysuje się osobnym przyciskiem i jest zaznaczony innym kolorem.
3. **Asfalt.** Szerokość, łuki, przesunięcia, bariery i szykany. Poprawka jest przypięta do miejsca na mapie, więc nie rusza innych zakrętów. Przełącznik „Rzeczywistość / Wyścig” pokazuje miasto albo tor.
4. **Weekend GP.** Linia startu, sektory, DRS i boksy. Bez Twoich zmian generator sam proponuje sektory i DRS. Start jest niezależny od boksów.
5. **Otoczenie.** Kliknij budynek, żeby go usunąć, zmienić jego wysokość albo zastąpić własnym modelem GLB. Są tu też trybuny, tablice, bariery i obszary do oczyszczenia.
6. **Przejazd.** Prawdziwa gra na tym torze: jazda za bolidem, kokpit, przelot, wyścig 10 aut, ulewa i noc. W każdej chwili można ją zatrzymać.
7. **Zapis i eksport.** Zapis projektu, kopia wariantu, paczka dla gry, plan SVG lub PNG, boksy z góry i raport.

Po prawej jest **kontrola toru**. Czerwone wpisy to błędy, przez które wyścig może się nie udać. Kliknięcie wpisu przenosi mapę i widok 3D w to miejsce. Cofanie: Ctrl+Z, ponowienie: Ctrl+Y.

## Co jest w folderze projektu

| Miejsce                                 | Zawartość                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| `tory-wlasne/<tor>/projekt.json`        | trasa i wszystkie ręczne decyzje                                                      |
| `tory-wlasne/<tor>/zrodla/mapa.json`    | ulice, budynki, zieleń, drzewa, latarnie                                              |
| `tory-wlasne/<tor>/zrodla/teren.json`   | wysokości terenu                                                                      |
| `tory-wlasne/<tor>/zrodla/pomiary.json` | wysokości domów, barwy dachów i drzewa zmierzone z danych lotniczych (nieobowiązkowe) |
| `tory-wlasne/<tor>/zrodla/dachy.json`   | kształt dachów z modeli 3D GUGiK (nieobowiązkowe)                                     |
| `tory-wlasne/<tor>/zrodla/ronda.json`   | ronda zmierzone ze zdjęć lotniczych (nieobowiązkowe)                                  |
| `tory-wlasne/<tor>/modele`              | własne modele budynków GLB                                                            |
| `tory-wlasne/<tor>/wynik`               | paczki, plany i raporty, tworzone od nowa, poza repozytorium                          |

Każda warstwa danych ma zapisane źródło, datę, licencję i dokładność. Generator czyta tylko te pliki, więc działa bez internetu i z tego samego projektu zawsze robi identyczny tor.

## Polecenia bez okna

```
npm run generator:cli -- lista
npm run generator:cli -- sprawdz rybnik AB
npm run generator:cli -- zbuduj rybnik AB
npm run generator:cli -- porownaj rybnik AB
npm run generator:proby -- rybnik A 5
npm run makieta -- rybnik ABC
npm run generator:cli -- overture <folder z danymi> <id> <zachód,południe,wschód,północ>
```

`sprawdz` kończy się kodem 1, gdy tor ma błąd. `porownaj` buduje tor od nowa i sprawdza, czy wyszedł co do bajta taki sam jak w folderze `wynik`. `proby` jeździ po torze pełną symulacją gry: okrążenie, start 10 aut, wyścig na sucho, w ulewie i w nocy, kwalifikacje, wspólny zjazd do boksów, Safety Car w trzech miejscach i powtórkę z tego samego ziarna. Ostatnia liczba to liczba wyścigów każdego rodzaju, a jeden wariant trwa kilka minut. `makieta` składa jeden plik HTML z mapą i grą w folderze `dist-makieta`. `overture` zakłada mapę projektu z plików Overture Maps, gdy serwery OpenStreetMap są niedostępne.

## Szczegóły, których nie widać w edytorze

- **Migające światła na modelu.** Model w `projekt.json` może mieć listę `sygnaly`: miejsce w osiach modelu (x w prawo, y w górę, z do tyłu, w metrach), barwę, promień lampy, czas całego cyklu i przesunięcie od 0 do 1. Błyski widać tylko w nocnym wyścigu. Tak działają niebieskie światła wozu przy remizie w Kamieniu.
- **Pomiary z lotu ptaka.** `generator/narzedzia/pomiary.py` i `nawierzchnia.py` zamieniają model powierzchni i zdjęcie z Geoportalu na wysokości domów, dachy, drzewa i rodzaje nawierzchni. W lesie podaj im też sam grunt (`nmt.npy`).
- **Modele znanych miejsc** budują programy w `generator/narzedzia`, na przykład `kamien.ts`.

## Ograniczenia

- Mapę z internetu edytor pobiera z OpenStreetMap, a wysokości z Geoportalu, czyli tylko dla Polski. Poza nią profil jest płaski i oznaczony jako tymczasowy.
- Mosty i wiadukty generator rozpoznaje z mapy. Ich wysokość jest wyliczona z terenu przy przyczółkach, więc warto ją sprawdzić na zdjęciach.
- Dwa auta obok siebie potrzebują co najmniej 7 m jezdni. Węższe miejsca generator zgłasza, ale ich nie poszerza kosztem domów.
- Stanowiska w boksach co 14 m to najmniej, przy czym nowe projekty dostają 15,3 m.
- Gra nie sprawdza licencji wczytanego modelu. Do repozytorium trafiają tylko modele zrobione samodzielnie albo z licencją wpisaną do `docs/LICENCJE.md`.
