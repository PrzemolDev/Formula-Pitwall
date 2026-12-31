<p align="center">
  <img src="docs/grafika/baner.jpg" alt="Formula Pitwall, pre-alpha. Trzy bolidy jadą blisko siebie prostą startową Monzy." />
</p>

# Formula Pitwall

[![Testy](https://github.com/PrzemolDev/Formula-Pitwall/actions/workflows/testy.yml/badge.svg?branch=develop)](https://github.com/PrzemolDev/Formula-Pitwall/actions/workflows/testy.yml)

Przeglądarkowa gra strategiczna o wyścigach. Nie kręcisz kierownicą: siedzisz na murku serwisowym i decydujesz o tempie, obronie, energii, oponach i zjeździe do boksu. Kierowca sam jedzie, wyprzedza, broni się i mówi przez radio, co próbuje zrobić.

> **Pre-alpha.** Gra jest w trakcie tworzenia i nie ma jeszcze oficjalnego wydania. Bieżąca wersja rozwojowa: 0.8.0. Zmiany opisuje [CHANGELOG.md](CHANGELOG.md).

## Co już działa

- Sześć torów: Monza, Monako, Spielberg, Spa-Francorchamps, Interlagos i dodatkowy Tor Poznań, od jednego okrążenia do pełnego dystansu Grand Prix.
- Weekend Grand Prix: trening, kwalifikacje Q1, Q2 i Q3, sprint i wyścig. Można go przerwać i dokończyć później.
- Walka koło w koło z cieniem aerodynamicznym, DRS, Boostem, zderzeniami i decyzjami sędziów.
- Opony, które się zużywają, grzeją i pękają, oraz postoje w alei serwisowej.
- Uszkodzenia konkretnych części auta, żółta flaga, VSC i Safety Car.
- Dzień i noc, sucha nawierzchnia, ulewa i zmienna pogoda z prognozą.
- Własne malowanie bolidu, sezon, dźwięk silników i radio z inżynierem.
- Wyścig 5 albo 10 bolidów, w 1 do 5 osób przez przeglądarkę.

## Uruchomienie

Potrzebny jest [Node.js](https://nodejs.org) 22.12 lub nowszy oraz aktualny Chrome, Edge albo Firefox. W Windows Node.js zainstalujesz poleceniem `winget install OpenJS.NodeJS.LTS`.

Pobierz projekt przyciskiem **Code** i **Download ZIP** albo przez Git, a potem w jego folderze:

```powershell
npm.cmd ci
npm.cmd run dev
```

Otwórz adres z wiersza `Local`, zwykle http://localhost:5173. Grę zatrzymuje Ctrl+C. W systemach Linux i macOS pisz `npm` zamiast `npm.cmd`.

**Gra w jednym pliku.** `npm.cmd run build:plik` tworzy `dist-plik\index.html`. Otwórz go dwuklikiem, działa bez serwera i bez internetu.

## Wyścig ze znajomymi

Grę prowadzi komputer jednej osoby, gospodarza. Pozostali otwierają link w przeglądarce i niczego nie instalują. Komputery łączy tunel [WireGuard](https://www.wireguard.com), a gospodarz uruchamia grę plikiem `START.cmd` i wybiera „Ze znajomymi”. Ten sam plik uruchamia też grę solo.

1. Pobierz z [nodejs.org](https://nodejs.org/dist/v22.24.0/) archiwum `node-v22.24.0-win-x64.zip` i rozpakuj je.
2. Złóż paczkę: `npm.cmd run paczka -- <folder z Node.js>`. Gra zbuduje się sama z bieżącego commita, a wynik trafi do `dist-paczka`.
3. Kliknij w niej `START.cmd`. Instrukcja jest obok, w `START-TUTAJ.txt`, a rozwiązania kłopotów w `POMOC.txt`.

Przykładowe konfiguracje tunelu, bez prawdziwych danych, są w [`przyklady/wireguard`](przyklady/wireguard). Serwer nie szyfruje połączenia sam, dlatego **nie wystawiaj go do internetu**: używaj go tylko w tunelu.

Próba na jednym komputerze, bez tunelu:

```powershell
npm.cmd run build:plik
npm.cmd run build:serwer
Copy-Item dist-plik\index.html dist-serwer\gra.html
node dist-serwer\serwer.mjs --adres 127.0.0.1
```

## Sterowanie

| Klawisz           | Działanie                                                                |
| ----------------- | ------------------------------------------------------------------------ |
| 1, 2, 3           | tempo: Oszczędzaj, Normalnie, Atakuj                                     |
| Q                 | obrona wewnętrznej przed zakrętem                                        |
| E                 | Boost: jeden krótki impuls z baterii                                     |
| B                 | BOX: zjazd po nowe opony, a przy złamanym skrzydle także po skrzydło     |
| D                 | DRS, gdy w menu włączysz ręczne otwieranie                               |
| M                 | cały tor i powrót do mojego auta                                         |
| kółko myszy, +, - | przybliżenie                                                             |
| G                 | dźwięk                                                                   |
| F1 lub H          | panele                                                                   |
| Z                 | HUD uproszczony albo zaawansowany (na komputerze)                        |
| F2                | diagnostyka: co kierowca porównywał i dlaczego wybrał dany tor jazdy     |
| F8                | zgłoszenie błędu: obraz i cały wyścig w jednym pliku na Twoim komputerze |
| Esc               | pauza                                                                    |

Klawisze zmienisz w Ustawieniach. Na ekranie dotykowym te same polecenia są na przyciskach.

## Dla programisty

```
src/sim        symulacja: czysty TypeScript, bez przeglądarki, powtarzalna co do bitu
src/rules      przepisy: prawo do miejsca, DRS, kary, dyrekcja wyścigu
src/render     widok 3D (three.js)
src/app        połączenie symulacji, widoku i sterowania
src/ui         panele wyścigu i menu (React)
src/audio      silniki, otoczenie i radio
src/net        gra przez sieć po stronie przeglądarki
server         pokój i serwer gospodarza (Node.js)
tests          testy (Vitest)
tools          pomiary, testy w przeglądarce i strażnik prywatności
scenariusze    scenariusze testów automatycznych
docs           architektura, testy, menu, aleja, Safety Car i licencje
```

| Polecenie               | Co robi                                                                   |
| ----------------------- | ------------------------------------------------------------------------- |
| `npm run test-quick`    | po małej poprawce: typy, najbliższe testy i dwa krótkie wyścigi           |
| `npm run test-standard` | po skończonej funkcji: szersze testy i wszystkie scenariusze              |
| `npm run test-full`     | przed zamknięciem wersji: komplet, także obraz i karta graficzna          |
| `npm test`              | sam komplet Vitest, kilka minut                                           |
| `npm run skan`          | czy w plikach nie ma haseł, kluczy, prywatnych adresów i danych osobowych |
| `npm run build`         | sprawdza typy i buduje wersję na serwer WWW                               |

Zacznij od [docs/ARCHITEKTURA.md](docs/ARCHITEKTURA.md) i [docs/TESTY-AUTOMATYCZNE.md](docs/TESTY-AUTOMATYCZNE.md). Zasady pracy są w [AGENTS.md](AGENTS.md). Gałąź `develop` to bieżący rozwój, a `main` to stabilne wersje rozwojowe.

Własne nazwy kierowców i kwestie radiowe z imieniem trzymaj w folderze `prywatne`, którego Git nie wysyła: [instrukcja](przyklady/prywatne/CZYTAJ.md).

## Licencje

Kod gry nie ma jeszcze licencji otwartej: wszystkie prawa zastrzeżone, dopóki właściciel nie zdecyduje inaczej. Materiały innych autorów zachowują własne licencje, a ich pełna lista jest w [docs/LICENCJE.md](docs/LICENCJE.md). Najważniejsze:

- model bolidu: „2026 Redbull RB22 3D Model”, Tyler_Dave, Sketchfab, CC BY 4.0, wersja przerobiona i bez logo,
- dane otoczenia torów Monako, Monza, Spielberg, Spa, Interlagos i Poznań: © autorzy OpenStreetMap i Overture Maps Foundation, ODbL 1.0,
- głosy w radiu są wygenerowane komputerowo i nie należą do żadnej prawdziwej osoby.

Gra jest niezależnym projektem. Nie jest związana z Formułą 1, FIA, właścicielami torów, Red Bullem ani z żadną drużyną. Drużyny, sponsorzy i kierowcy w grze są fikcyjni.
