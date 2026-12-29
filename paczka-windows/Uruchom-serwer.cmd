@echo off
setlocal
title Formula Pitwall - serwer gry
cd /d "%~dp0"
if not exist "program\node.exe" goto zip
if not exist "program\serwer.mjs" goto zip
"program\node.exe" "program\serwer.mjs" %*
echo.
echo Serwer jest zatrzymany.
pause
exit /b
:zip
echo Najpierw rozpakuj caly plik ZIP: kliknij go prawym przyciskiem i wybierz "Wyodrebnij wszystkie".
echo Potem uruchom Uruchom-serwer.cmd z rozpakowanego folderu.
pause
