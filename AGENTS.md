# Zasady pracy dla agentów AI

Ten plik czytają wszystkie narzędzia AI. `CLAUDE.md` powtarza decyzje właściciela i odsyła tutaj po resztę. Zmieniasz decyzję: popraw oba pliki.

## Decyzje właściciela

Obowiązują w każdej sesji. Zmienia je tylko właściciel projektu.

1. **Gra zostaje przeglądarkowa.** Nie twórz aplikacji EXE, instalatorów ani osobnego launchera.
2. **Serwer uruchamia się prosto, plikiem CMD** (`paczka-windows/Uruchom-serwer.cmd`), a znajomi grają przez WireGuard. Nie komplikuj tego.
3. **GitHub Actions służy tylko do testów, kontroli jakości i sprawdzania, czy gra się buduje.** Żadnych automatycznych GitHub Releases ani paczek do pobrania po zmianach.
4. **Numery wersji są wewnętrzne** i rosną razem z `CHANGELOG.md`. Pierwsze oficjalne wydanie powstanie dopiero po ukończeniu gry i decyzji właściciela.
5. **Repozytorium jest publiczne.** Nic prywatnego nie może do niego trafić, także do historii, opisów commitów i logów. Zasady są niżej.
6. **Jeden gracz prowadzi jednego kierowcę i jeden bolid.** Drużyny, sponsorzy i rywale są fikcyjni.
7. **Bez force push** i bez kasowania lokalnych plików właściciela.
8. **Bez płatnych maszyn, stałych usług w tle i wysyłania lokalnych danych na zewnątrz**, chyba że właściciel się na to zgodzi.

Właściciel pisze po polsku i nie musi znać się na programowaniu. Odpowiadaj po polsku, prosto i krótko. Teksty w grze, komentarze i dokumenty też są po polsku.

## Prywatność

Nigdy nie publikuj: haseł, tokenów, kluczy, certyfikatów, konfiguracji WireGuard, prywatnych adresów IP, imion, nicków i adresów e-mail właściciela oraz graczy, ścieżek z nazwą użytkownika, zapisów wyścigów, zgłoszeń błędów, prywatnych rozmów i raportów z nich, plików `.env` ani materiałów bez prawa do publikacji.

- Przed każdym commitem działa `npm run skan` (włącza go `npm install` przez `.githooks/pre-commit`). Nie obchodź go przez `--no-verify`. Fałszywy alarm popraw w regule razem z testem w `tests/skan.test.ts`.
- W testach i przykładach używaj adresów `192.0.2.x` i zmyślonych imion.
- Folder `prywatne/` istnieje tylko na komputerze właściciela. Są w nim nazwy kierowców i kwestie radiowe z imionami (`przyklady/prywatne/CZYTAJ.md`). Kod musi działać z nim i bez niego. Testy zawsze sprawdzają wersję publiczną, a `PUBLICZNA=1` buduje ją ręcznie.
- Zrzuty ekranu i filmy do repozytorium rób tylko z wersji publicznej.
- Nowy materiał (model, dźwięk, zdjęcie, dane) dodawaj dopiero po sprawdzeniu licencji i wpisaniu go do `docs/LICENCJE.md`. Przy wątpliwości wstrzymaj go i zapytaj właściciela.

## Gałęzie i zmiany

- `develop` to bieżący rozwój, `main` to stabilne wersje rozwojowe.
- Pracuj na własnej gałęzi z `develop` i otwórz do niej pull request. Łącz dopiero wtedy, gdy sprawdzenia są zielone.
- `main` dostaje zmiany z `develop`, gdy wersja jest skończona i sprawdzona.
- Każdą zmianę widoczną dla gracza dopisz w `CHANGELOG.md` w części „Następna wersja”. Przy zamykaniu wersji zmień też numer w `package.json` i w `README.md`.
- Nie commituj wyników budowania, raportów, paczek ani `node_modules`.

## Architektura w skrócie

Pełny opis jest w `docs/ARCHITEKTURA.md`. Najważniejsze reguły:

- **Symulacja jest powtarzalna co do bitu.** `src/sim` i `src/rules` nie znają przeglądarki, zegara, `Math.random` ani grafiki. Używają tylko `+ - * /` i pierwiastka, bo inne funkcje dają różne wyniki w różnych przeglądarkach. Pilnuje tego `tests/determinism.test.ts`.
- **Krok trwa 1/60 s**, a liczba klatek obrazu na nic nie wpływa.
- **Jedyną drogą do auta są polecenia** (`RaceSession.order`), zapisywane z numerem kroku. Z konfiguracji i poleceń da się odtworzyć cały wyścig.
- **Kierowca widzi tylko to, co widać z zewnątrz.** Nie podawaj mu ukrytego tempa ani planów rywala (`tests/ukryte-polecenie.test.ts`).
- **Widok, dźwięk i interfejs tylko czytają stan.** Zmiana grafiki nie może zmienić wyniku wyścigu.
- **W grze przez sieć rozstrzyga serwer.** Po zmianie wpływającej na wyścig podnieś `MODEL_VERSION` (`src/sim/params.ts`), a po zmianie wiadomości `PROTOCOL` (`src/net/protocol.ts`).
- Nowy rodzaj obiektu 3D, który pojawia się w trakcie wyścigu, dopisz do `prepare()` w `src/render/view.ts`, bo inaczej obraz stanie przy jego pierwszym pokazaniu.
- Liczby do strojenia są w `src/sim/params.ts`, a przepisy w `src/rules/fia2025.ts`. Zmiany równowagi mierz na co najmniej 160 wyścigach: 40 daje mylące wyniki.
- `src/sim/walls.ts`, `src/sim/pit/data.ts`, `src/render/broadcast/cameras.data.ts`, `src/render/scene/heights` i `src/render/scene/city/*.data.js` tworzą narzędzia. Nie poprawiaj ich ręcznie: ręczne zmiany otoczenia toru wpisuje się z powodem do `tory/<tor>/poprawki.json`.

| Folder                                          | Co w nim jest                                          |
| ----------------------------------------------- | ------------------------------------------------------ |
| `src/sim`, `src/rules`                          | wyścig, kierowcy, opony, aleja, przepisy               |
| `src/render`, `src/audio`, `src/ui`, `src/look` | obraz, dźwięk, panele i menu, wygląd bolidu            |
| `src/app`                                       | klasa `Game`: łączy symulację, widok i sterowanie      |
| `src/net`, `server`                             | gra przez sieć                                         |
| `src/local.ts`, `vite.prywatne.ts`              | wczytanie folderu `prywatne`                           |
| `tory`, `tools/tory`                            | dane i narzędzia do budowania torów                    |
| `tools/dev`, `scenariusze`                      | automatyczne testy                                     |
| `paczka-windows`, `paczka-testy`                | pliki do folderów składanych na komputerze właściciela |

## Testowanie

Najpierw `npm ci` (Node.js 22.12 lub nowszy). Szczegóły są w `docs/TESTY-AUTOMATYCZNE.md`.

| Kiedy                                       | Polecenie                             |
| ------------------------------------------- | ------------------------------------- |
| w trakcie pracy                             | `npx vitest run tests/<plik>.test.ts` |
| po małej poprawce                           | `npm run test-quick`                  |
| po skończonej funkcji                       | `npm run test-standard`               |
| przed zamknięciem wersji                    | `npm run test-full`                   |
| końcowa weryfikacja commita w osobnym wątku | `npm run audit -- --sha … --baza …`   |
| przed wysłaniem                             | `npm run format` i `npm run skan`     |

- Po małej zmianie uruchamiaj tylko testy zmienionych części, a komplet raz, na końcu etapu.
- Nową mechanikę dodawaj razem z testem albo scenariuszem. Test wyścigu musi mieć stałe ziarno.
- Nie luzuj progów, nie wyłączaj testów i nie nadpisuj wzorców tylko po to, żeby było zielono.
- W chmurze i w GitHub Actions nie ma karty graficznej, więc `test-full` kończy się tam wynikiem NIEPEŁNY (kod 3). To celowe. Płynność i prawdziwy obraz sprawdza się na komputerze właściciela.
- Zmianę grafiki obejrzyj na zrzutach (`npm run auto -- zdjecia …`), zanim uznasz ją za gotową.
- Po zmianie otoczenia toru: `npm run otoczenie -- <id toru>`, `npm run build:plik`, potem `npm run bariery`, `npm run kamery` i `npm run czysty-tor -- <id toru>`. Zasady: `docs/OTOCZENIE-TORU.md`. Nowy tor albo przebudowa: `docs/NOWY-TOR.md` i `npm run tor -- sprawdz`.

GitHub Actions (`.github/workflows/testy.yml`) uruchamia przy każdej zmianie naraz: typy i format, strażnika prywatności z całą historią, testy w kilku częściach, budowanie gry i serwera oraz wyścig w prawdziwej przeglądarce. Gotowej gry nigdzie nie wysyła.
