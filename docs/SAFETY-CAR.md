# VSC i Safety Car

Stan po wersji 0.4.2. Zasada: o wszystkim decyduje gra, gracz nie ma żadnego przycisku.

## Kto decyduje i jak

Po wypadku auto, które nie może jechać dalej, dostaje żółtą flagę od razu, a flaga świeci do chwili, gdy służby je zabiorą. 2,5 sekundy po zatrzymaniu auta gra liczy punkty zagrożenia (`src/rules/control.ts`):

| Co się liczy                                             | Punkty  |
| -------------------------------------------------------- | ------- |
| Miejsce: linia jazdy, blisko toru, pobocze               | 3, 2, 1 |
| Stojące auto                                             | 3       |
| Prędkość w tym miejscu: od 65 m/s, od 40 m/s, mniej      | 3, 2, 1 |
| Praca służb: mocne uderzenie albo auto na linii, inaczej | 3, 2    |
| Kilka aut dojedzie tu w ciągu 10 sekund                  | 1       |
| Inny wrak czeka na torze                                 | 2       |

Do 8 punktów wystarczy żółta flaga, 9 to VSC, od 10 albo przy aucie na linii jazdy wyjeżdża Safety Car. Jeśli Safety Car przejąłby lidera dopiero na ostatnim okrążeniu, gra wybiera VSC. Progi są w `GAME.hazard` w `src/rules/fia2025.ts`. To liczby gry, a nie FIA.

## VSC

1. Wszyscy zwalniają do 72% wzorcowej prędkości. Odstępy w sekundach zostają takie same.
2. Służby pracują 24 sekundy.
3. Gra zapowiada koniec, a po 10 do 15 sekundach daje zieloną flagę. Chwila jest wylosowana z ziarna wyścigu, więc u wszystkich jest taka sama.

## Safety Car

1. Wyjeżdża z alei tak, żeby znaleźć się tuż przed liderem. Pomarańczowe światła.
2. Auta między nim a liderem dostają zielone światło, mijają go i dojeżdżają na koniec kolejki.
3. Służby zaczynają pracę, gdy stawka się zbierze albo gdy za Safety Carem minie 0,12 okrążenia. Pracują 15 sekund.
   W zebranej kolejce kierowcy dogrzewają opony łagodnymi skrętami. Każdy robi serię od dwóch do czterech wychyleń w swojej chwili, tylko na dość prostym i szerokim odcinku, i wraca na tor przed zakrętem. Przestaje, gdy ktoś jest blisko, na drodze coś stoi albo auto ma polecenie zjazdu. W Monako takiego miejsca prawie nie ma, więc tam trzymają tylko odstęp.
4. Zapowiedź zjazdu na ostatniej ćwiartce okrążenia przed wjazdem do alei. Chwila zjazdu się przez to nie zmienia. Światła gasną, Safety Car zjeżdża do alei, a lider prowadzi stawkę i sam wybiera chwilę, w której rusza.
5. Wyprzedzać wolno dopiero za linią mety.

Kolejny wypadek przed zjazdem zatrzymuje go na torze. Na ostatnim okrążeniu nie ma restartu, stawka mija metę bez wyprzedzania.

## Dla gracza

- Tempo i BOX działają dalej. Postój podczas neutralizacji kosztuje mniej, bo inni jadą wolniej, i prognoza to uwzględnia.
- Jeśli wyjazd z alei jest zamknięty, auto czeka na końcu alei na zielone światło.
- DRS i obrona są wtedy wyłączone.
- Pasek na górze zawsze mówi o zakazie wyprzedzania, na telefonie w pionie w krótszej wersji.
- Safety Car jest w tabeli, na minimapie i można go obserwować kamerą.

## Ile daje dogrzewanie

Ciepło bierze się wyłącznie z prawdziwej siły na oponach (`tyres.ts`), bez żadnej premii. W parach tych samych wyścigów opony są przed wznowieniem cieplejsze o około 1 °C na Monzy, a na Spielbergu i w Monako różnicy praktycznie nie ma. Przyczepność przy restarcie jest taka sama. Porównanie z dogrzewaniem i bez: `npm run kolejka-sc -- [--tor monza] [--ulewa] [--ile 8]`.

## Model

`src/render/safety-car`: fikcyjne auto sportowe bez znaków firmowych ze światłami na dachu. Koła liczą obrót z przejechanej drogi.

## Czego jeszcze nie ma

- oddublowania przed restartem,
- czerwonej flagi i odłamków na torze.
