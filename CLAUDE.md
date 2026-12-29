# Formula Pitwall

Przeglądarkowa gra strategiczna o wyścigach: TypeScript, React, three.js, serwer w Node.js. Pełne zasady pracy, architektura i testowanie są w pliku poniżej.

@AGENTS.md

## Decyzje właściciela, zawsze obowiązują

- Gra zostaje przeglądarkowa. Bez aplikacji EXE, instalatorów i osobnego launchera.
- Serwer uruchamia prosty plik CMD, a znajomi grają przez WireGuard.
- GitHub Actions tylko testuje, kontroluje jakość i sprawdza budowanie. Bez automatycznych GitHub Releases i paczek do pobrania.
- Numery wersji są wewnętrzne, a zmiany opisuje `CHANGELOG.md`. Pierwsze oficjalne wydanie dopiero po ukończeniu gry i decyzji właściciela.
- Repozytorium jest publiczne: przed wysłaniem `npm run skan`, nigdy danych prywatnych ani materiałów bez licencji.
- Bez force push i bez kasowania lokalnych plików właściciela.

## Na start sesji

1. Przeczytaj `docs/ARCHITEKTURA.md` w części, której dotyczy zadanie.
2. Pracuj na gałęzi z `develop`.
3. Po zmianie uruchom `npm run test-quick`, przed pull requestem `npm run test-standard`, `npm run format` i `npm run skan`.
