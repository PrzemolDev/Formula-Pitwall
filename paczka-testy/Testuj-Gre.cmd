@echo off
setlocal
title Formula Pitwall - testy gry
set "TU=%~dp0"
if not exist "%TU%program\node.exe" goto zip
if not exist "%TU%program\testy.mjs" goto zip
if not exist "%TU%program\gra.html" goto zip
rem Z argumentami: bez pytan i bez otwierania okien, dla automatu. Kod wyjscia mowi o wyniku.
if not "%~1"=="" goto automat
echo.
echo   Formula Pitwall - testy gry
echo.
echo   1  Pelny test z grafika, kilka minut (Enter)
echo   2  Szybkie sprawdzenie, okolo pol minuty
echo   3  Pokaz wyscig prowadzony przez komputer, w oknie, 4 razy szybciej
echo   4  Co na tym komputerze da sie sprawdzic
echo   5  Plynnosc z 5 i 10 autami: start, nocna ulewa, wspolny zjazd, restart, okolo 6 minut
echo.
set "WYBOR=1"
set /p "WYBOR=  Wpisz numer i nacisnij Enter: "
set "ZESTAW="
if "%WYBOR%"=="1" set "ZESTAW=test-full"
if "%WYBOR%"=="2" set "ZESTAW=test-quick"
if "%WYBOR%"=="3" set "ZESTAW=wyscig --okno --predkosc 4"
if "%WYBOR%"=="4" set "ZESTAW=doctor"
if "%WYBOR%"=="5" set "ZESTAW=karta --stawki --ile 1"
if not defined ZESTAW set "ZESTAW=test-full"
echo.
echo   Trwa test. Zeby przerwac, nacisnij Ctrl+C.
echo.
"%TU%program\node.exe" "%TU%program\testy.mjs" %ZESTAW%
set "KOD=%ERRORLEVEL%"
echo.
if "%KOD%"=="0" echo   WSZYSTKO DOBRZE.
if "%KOD%"=="1" echo   TEST ZNALAZL BLAD. Szczegoly sa w raporcie.
if "%KOD%"=="2" echo   TEST SIE NIE UDAL. Szczegoly sa w raporcie.
if "%KOD%"=="3" echo   NIEPELNY WYNIK: czesci prob nie dalo sie wykonac.
echo   Do przekazania jest jeden plik: raporty\OSTATNI-RAPORT.zip
if exist "%TU%raporty" start "" "%TU%raporty"
echo.
pause
exit /b %KOD%
:automat
"%TU%program\node.exe" "%TU%program\testy.mjs" %*
exit /b %ERRORLEVEL%
:zip
echo Najpierw rozpakuj caly plik ZIP: kliknij go prawym przyciskiem i wybierz "Wyodrebnij wszystkie".
echo Potem uruchom Testuj-Gre.cmd z rozpakowanego folderu.
if "%~1"=="" pause
exit /b 2
