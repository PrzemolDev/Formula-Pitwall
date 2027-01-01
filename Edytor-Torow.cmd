@echo off
setlocal
title Edytor torow - Formula Pitwall
pushd "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto brak
if not exist "node_modules\vite" call npm ci
if errorlevel 1 goto blad
node --experimental-strip-types --disable-warning=ExperimentalWarning generator\start.ts
if errorlevel 1 goto blad
pause
exit /b
:brak
echo Brakuje programu Node.js w wersji 22.12 albo nowszej. Pobierz go z https://nodejs.org
echo i uruchom ten plik jeszcze raz.
pause
exit /b 1
:blad
echo Edytor nie ruszyl. Powod jest wypisany powyzej.
pause
exit /b 1
