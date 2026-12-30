@echo off
setlocal
title Formula Pitwall
pushd "%~dp0"
if not exist "program\node.exe" goto zip
if not exist "program\serwer.mjs" goto zip
if not exist "program\gra.html" goto zip
"program\node.exe" --version >nul 2>&1
if errorlevel 1 goto blokada
"program\node.exe" "program\serwer.mjs" %*
echo.
echo Gra jest zatrzymana. Aby zagrac znowu, uruchom START.cmd jeszcze raz.
pause
exit /b
:zip
echo Brakuje plikow gry. Najpierw rozpakuj caly plik ZIP:
echo kliknij go prawym przyciskiem i wybierz "Wyodrebnij wszystkie".
echo Potem uruchom START.cmd z rozpakowanego folderu.
pause
exit /b 1
:blokada
echo Windows albo program antywirusowy nie pozwala uruchomic pliku program\node.exe.
echo Nic nie zostalo zainstalowane ani zmienione. Co zrobic, opisuje plik POMOC.txt.
pause
exit /b 1
