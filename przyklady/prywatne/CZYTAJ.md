# Folder prywatny

Gra działa bez żadnych prywatnych plików. Kto chce mieć u siebie własne nazwy albo głosy z imionami, tworzy w głównym folderze projektu folder `prywatne`. Git go pomija, a `npm run skan` nie pozwala go wysłać.

| Plik | Do czego służy |
| --- | --- |
| `prywatne/ustawienia.json` | nazwy i skróty kierowców na tym komputerze |
| `prywatne/glosy/kwestie.json` i `*.mp3` | kwestie radiowe z imieniem: `proba-imie`, `box-imie`, `tuz-za-imie`, małymi literami |
| `prywatne/zakazane-slowa.txt` | słowa, których skaner nie przepuści, po jednym w wierszu, na przykład nicki |

Każdy z tych plików jest opcjonalny. Prywatne pliki nie zmieniają wyniku wyścigu, więc obie wersje mogą grać razem.

`PUBLICZNA=1 npm run build:plik` buduje grę bez tego folderu. W PowerShell: `$env:PUBLICZNA='1'; npm.cmd run build:plik; $env:PUBLICZNA=$null`.

Gry zbudowanej z prywatnym folderem nie wysyłaj do repozytorium ani obcym osobom: jest w niej wszystko, co w nim leży.
