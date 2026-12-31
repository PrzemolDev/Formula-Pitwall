# Menu gry

Wygląd i układ pochodzą z zaakceptowanego prototypu z etapu 0. Działanie i dane pochodzą z gry. W menu nie ma przykładowych wyników, kont ani prognoz.

## Ekrany

| Adres         | Ekran             | Co robi                                                                                                 |
| ------------- | ----------------- | ------------------------------------------------------------------------------------------------------- |
| `#menu`       | menu główne       | ekran startowy gry, pole „Masz kod?”                                                                    |
| `#pokoj`      | Graj ze znajomymi | dołączanie linkiem, adresem z kodem albo samym kodem, gdy adres jest znany, powrót do ostatniego pokoju |
| `#link`       | zaproszenie       | otwiera się po wejściu z linku, pyta o pseudonim                                                        |
| `#lobby`      | pokój             | miejsca, gotowość, zasady gospodarza, start i następny wyścig                                           |
| `#gp`         | tor i zasady      | tor, liczba okrążeń, pora dnia, pogoda, scenariusz, start, DRS, zderzenia, próby                        |
| `#start`      | pola startowe     | kolejność, pierwsze opony i plany postojów z prognozy gry                                               |
| `#weekend`    | weekend GP        | program, wyniki sesji, pola startowe z karami, punkty, start następnej sesji                            |
| `#garaz`      | Profil i garaż    | pseudonim, numer, zespół, malowanie, zapisane malowania, statystyki, plik z profilem                    |
| `#sezon`      | Mistrzostwa       | sezon lokalny: rundy, klasyfikacja, zakończenie i poprzednie sezony                                     |
| `#ustawienia` | Ustawienia        | grafika, dźwięk, klawisze, kamera, pomoc, czytelność                                                    |
| `#wyniki`     | meta              | wynik po karach, najszybsze okrążenia, rewanż, następna runda                                           |

Pliki leżą w `src/ui/menu`, a dane w `src/app` (`route.ts`, `history.ts`, `season.ts`, `garage.ts`, `prefs.ts`, `keys.ts`, `profile-file.ts`, `invitation.ts`). Style mają wspólny korzeń `.ekran`, więc nie dotykają paneli wyścigu. Tor powstaje dopiero dla wyścigu albo pokoju, a studio garażu zwalnia pamięć po wyjściu z garażu. Jest jedna pętla rysowania, ta sama co w wyścigu.

## Liczba okrążeń

Gracz wybiera dowolną liczbę od 1 do pełnego Grand Prix. Granicę podaje `TrackInfo.laps`: Monza 53, Monako 78, Spielberg 71, Spa 44, Interlagos 71, Tor Poznań 75. Nowy tor musi podać swoją. Tor bez prawdziwego Grand Prix dostaje w `words.ts` podpis `label` („Tor dodatkowy”), nazwę zmyślonego weekendu `event` i własne źródło nitki `credit`. Przycina ją `lapsOn` w ekranach, w kliencie i na serwerze.

Do 10 okrążeń opony zużywają się jak dotąd. W dłuższym wyścigu starczają proporcjonalnie dłużej (`getTrack(id, wet, laps)` daje tor z polem `stretch`), bo przy krótkim życiu opon pełny wyścig wymagałby od 7 do 11 postojów. Prognoza opon w długim wyścigu liczy krótki wzorzec i mnoży wynik, a końcówkę życia opony liczy dokładnie.

## Zapisy

Zapisy z wcześniejszych wersji działają dalej: wygląd bolidu, dźwięk, jakość grafiki, DRS i mapa. Nowe klucze zaczynają się od `pitwall-`: profil, historia, malowania, sezon, ustawienia, klawisze, ostatni pokój. Wynik wyścigu ma własny numer, więc odświeżenie strony nie zapisze go drugi raz i nie doda punktów.

## Jak zmieniać menu

Ekrany nie wiedzą o sobie nawzajem i dostają te same dwie rzeczy: `s` (stan gry do pokazania) i `game` (metody do wywołania). Zmiana jednego ekranu nie rusza pozostałych ani wyścigu.

- **Kolory, pismo, odstępy.** Wygląd ekranów jest w `menu.css` pod klasą `.ekran`. Kolory są zmiennymi (`--red`, `--paper`, `--ink`) na początku `src/ui/style.css`, wspólnymi z panelami wyścigu. Układ na telefonie ma klasy `.L-port` (pion) i `.L-land` (poziom).
- **Napis, zdjęcie, opis toru.** Napisy stoją przy swoim ekranie. Opis, porada i zdjęcie toru są w `PLACES` w `words.ts`, a zdjęcia w `img`.
- **Nowa pozycja w menu głównym albo nowy ekran.** Nazwa do `ROUTES` w `src/app/route.ts`, komponent do `SCREENS` w `MenuScreen.tsx`, link w `Menu.tsx`. Przycisk Wstecz i odświeżanie działają same. Wspólne części (tło, dolny pasek, ikony) są w `parts.tsx`.
- **Nowa zasada wyścigu.** Pole i lista wartości w `src/sim/setup.ts`, sprawdzenie w `src/net/protocol.ts` (i wyższy `PROTOCOL`), a w `Rules.tsx` lista wyboru oraz wiersz w `RulesList`. Pojawi się od razu w szybkim wyścigu i w pokoju. Sezon jedzie na zasadach domyślnych.
- **Nowe ustawienie gracza.** Pole, wartość domyślna i odczyt w `src/app/prefs.ts`, a przełącznik w `Options.tsx`. Stare zapisy dostają wartość domyślną.
- **Nowy skrót klawiszowy.** Nazwa w `src/app/keys.ts` i działanie w `onKey` w `src/app/game.ts`. Lista w Ustawieniach powstaje sama.
- **Nowy tor.** Wpis w `TRACKS` z polem `laps`. Karta, obrys, sezon i pokój biorą go same. Zdjęcie i opis są w `PLACES`; bez nich karta ma sam obrys i kolor.

Po zmianie uruchom `npm run build:plik`, a potem `node tools/test-przegladarki.mjs menu sezon powroty`. Próba `menu` sama znajduje martwe przyciski, ucięte napisy i ekrany szersze niż okno. Zmiany w pokoju sprawdza `node tools/test-sieci.mjs pokoj`.
