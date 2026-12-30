# Uszkodzenia bolidu na obrazie

O tym, co i jak mocno ucierpiało, rozstrzyga symulacja (`src/sim/damage.ts`). Obraz (`src/render/scene/wreck.ts`, `car.ts`) tylko to powtarza: czyta stan auta w każdej klatce i niczego nie pamięta. Dlatego wygląd jest taki sam po zmianie kamery, zjeździe do boksu, powrocie do gry i w powtórce.

## Tabela stanów

Stopień części liczy `gradeOf`: lekkie od 10%, średnie od 30%, poważne od 70% szkody. Każda strona auta ma własny stan. Druga strona i inne części wyglądają wtedy jak całe.

| Część, strona L i P       | Lekkie                                    | Średnie                                              | Poważne                                                      |
| ------------------------- | ----------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------ |
| Przednie skrzydło         | końcówka lekko opada, ślady styku na boku | brak końcówki, opadnięta krawędź z ciemnym laminatem | brak połowy skrzydła, przy nosie postrzępiony kikut          |
| Tylne skrzydło            | bok lekko opada razem z lampą i klapą     | brak bocznej płyty i jej lampy, ciemna krawędź       | brak połowy skrzydła i klapy; bez obu boków nie ma też klapy |
| Podłoga                   | krawędź lekko pofalowana                  | brak krawędzi, wygięty brzeg                         | brak krawędzi, brzeg mocno opada                             |
| Zawieszenie (koło przodu) | koło przechylone o 2°, skręcone o 1°      | przechył 7°, skręcenie 5°                            | przechył 15°, skręcenie 10°                                  |
| Rysy                      | kilka smug po otarciu (35%)               | pełne smugi po prawdziwym uderzeniu                  | tak samo jak średnie: symulacja zna tylko dwa stany          |

| Wersja modelu       | Co widać                                                                      |
| ------------------- | ----------------------------------------------------------------------------- |
| zbliżenie (`close`) | wszystko z tabeli, na dokładnej bryle                                         |
| wyścig (`race`)     | wszystko z tabeli                                                             |
| daleko (`far`)      | wszystko z tabeli na prostszej bryle; z góry czytelne są głównie braki i koło |

Wszystkie wersje mają te same nazwy części (`FrontWing_TipL`, `RearWing_EndR`, `Floor_EdgeL` i tak dalej), więc zmiana odległości nie zmienia uszkodzenia. Pogięcie, rysy i laminat to ustawienia jednego auta (`Hurt`) dla wspólnego programu karty graficznej. Bryły bez brakujących części są wspólne dla wszystkich aut z takim samym brakiem.

## Naprawa

Mechanicy wymieniają przód i koła, więc po postoju znika tylko uszkodzenie przodu, i to w chwili, gdy nowy nos trafia na auto (`noseSwap`). Nowy przód nie ma rys po starym. Rysy na bokach, tył, podłoga i zawieszenie zostają do mety. Gdy gracz zostawi stare skrzydło, nic się nie zmienia.

## Odłamki i iskry

- Lecą tylko ze zdarzenia `damage` o średnim albo poważnym stopniu, z uszkodzonej części i strony. Symulacja zgłasza je raz na zmianę stopnia, więc jedno długie zetknięcie nie sypie odłamkami w każdej klatce.
- Średnie: 5 kawałków. Poważne: 11 kawałków i krótka smuga iskier. Na słabszych ustawieniach jest ich mniej.
- W całej grze jest ich najwyżej 48. Toczą się po pochyleniu drogi i znikają po 6 do 9 sekundach.
- To ozdoba: nie ma zderzeń, kar ani flag. Zmiana kamery przez cięcie i nowy wyścig je usuwają.

## Czego gra nie pokazuje

Symulacja nie zna tych stanów, więc obraz ich nie udaje. To pomysły na później, do decyzji właściciela:

- urwane koło albo zerwane cięgna zawieszenia,
- uszkodzone tylne zawieszenie (stan `arm` dotyczy przednich kół),
- pęknięte chłodnice, wyciek i dym z silnika,
- urwane lusterko, uszkodzona osłona głowy albo pokrywa silnika,
- odłamki, które trzeba omijać albo które przebijają oponę.

Przebita opona ma własny stan i wygląd (spłaszczone koło), niezależny od uszkodzeń.

## Zdjęcia do porównań

`tools/obraz/postoj.ts` przyjmuje w widoku pole `damage`: ta sama chwila wyścigu w kilku stanach auta, bez czekania na zderzenie. Gotowy zestaw: `tools/obraz/plan-uszkodzenia.json`.
