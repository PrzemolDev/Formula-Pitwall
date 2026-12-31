# Komunikaty podczas jazdy

Ważne wiadomości pokazuje plansza u góry ekranu, taka jak w transmisji telewizyjnej: krótki tytuł, jeden fakt pod spodem i koniec. Plansza niczego nie każe naciskać. Klawisz stoi tylko na kafelku polecenia.

- Treść i kolejność: `src/app/notices.ts`. Wygląd: `src/ui/Notice.tsx`. Walka o pozycję: `src/app/messages.ts`, w dużym HUD-zie nad poleceniami, w małym w miejscu planszy, gdy planszy nie ma.
- Naraz widać jedną planszę. Najpierw bezpieczeństwo (4 s), potem praca służb i odmowa polecenia (3 s), na końcu DRS i pogoda (2,5 s). Wśród równych wygrywa najnowsza.
- Plansza znika wcześniej, gdy przestaje być prawdą. Żółta flaga, neutralizacja, zjazd do boksu, obrót i meta od razu zabierają plansze o DRS.
- Stan, który trwa, ma swoje stałe miejsce: flagi i Safety Car na pasku u góry, DRS, Boost, tempo i boksy na kafelkach.
- Po powrocie do gry (F5) widać aktualny stan na paskach i kafelkach, a dawnych plansz nie ma.
- Przy oglądaniu rywala plansza o własnym aucie zaczyna się od słów „Twój bolid”.

## Trzy różne rzeczy w DRS

| Co się stało                                                               | Plansza                                        | Kafelek                                                 |
| -------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| dyrekcja pozwoliła używać DRS (początek 2. okrążenia, restart, po deszczu) | DRS dostępny, gdy do rywala jest mniej niż 1 s | poza strefą                                             |
| pomiar zaliczony, strefa dopiero będzie                                    | DRS przyznany na następną prostą               | przyznany, a po naciśnięciu uzbrojony                   |
| skrzydło wolno otworzyć teraz, tryb ręczny                                 | Strefa DRS, skrzydło gotowe                    | dostępny, z grubą ramką                                 |
| skrzydło otwarte                                                           | DRS aktywny                                    | aktywny, aż do zamknięcia                               |
| pomiar niezaliczony                                                        | Za daleko · 1,24 s albo Brak rywala przed Tobą | za daleko, nikt przed                                   |
| próba bez zgody                                                            | DRS niedostępny i powód                        | powód                                                   |
| blokada                                                                    | DRS wyłączony przez deszcz                     | od 2. okr., mokry tor, żółta flaga, SC / VSC, wyłączony |

„DRS dostępny” pojawia się raz na początku 2. okrążenia, u każdego i w obu trybach, na 4 sekundy. Gdy trwa wtedy żółta flaga, zjazd do boksu albo ważniejsza wiadomość, plansza czeka i pokazuje się zaraz po nich.

W automacie skrzydło otwiera się w tej samej chwili, w której wolno, więc od razu widać „DRS aktywny”. Ten sam wynik pomiaru nie wraca co okrążenie, chyba że do zgody brakuje mniej niż pół sekundy. Tryb zaawansowany dodaje zmierzony odstęp.

## Wszystkie zdarzenia

„Góra” to pasek albo plansza u góry, „dół” to linia nad poleceniami w dużym HUD-zie i to samo miejsce co plansza w małym. „Historia” to lista wiadomości inżyniera.

| Zdarzenie                                         | Kiedy                                | Duży HUD                 | Mały HUD          | Radio i historia | Czego brakowało                                      | Po poprawce                                    |
| ------------------------------------------------- | ------------------------------------ | ------------------------ | ----------------- | ---------------- | ---------------------------------------------------- | ---------------------------------------------- |
| żółta flaga                                       | odcinek gracza albo następny         | góra, do końca           | góra, do końca    | tak              | miejsca                                              | nazwa zakrętu i zakaz wyprzedzania             |
| koniec żółtej                                     | gracz mija odcinek albo flaga gaśnie | plansza                  | plansza           | nie              | nic nie mówiło, że znów wolno wyprzedzać             | „Zielona flaga, wolno wyprzedzać”              |
| VSC i jego koniec                                 | decyzja dyrekcji                     | góra, do końca           | góra, do końca    | tak              | nic                                                  | bez zmian, krótsze słowa                       |
| Safety Car: wyjazd, zbieranie, praca służb, zjazd | fazy neutralizacji                   | góra, do końca           | góra, do końca    | tak              | przy drugim wypadku na zjeździe pisał, że „wyjeżdża” | „Safety Car wróci na tor”                      |
| restart i zielona flaga                           | od zjazdu do linii mety              | góra                     | góra              | tak              | nic                                                  | restart nie jest ogłaszany przy samym zjeździe |
| utrata panowania, pęknięta opona, wypadek rywala  | od razu                              | plansza                  | plansza           | tak              | mała linia u dołu, znikała przy oglądaniu rywala     | plansza z miejscem i przyczyną                 |
| bolid stoi                                        | po zatrzymaniu                       | plansza                  | plansza           | nie              | nie było wiadomo, czy blokuje tor                    | „na torze” albo „przy torze”                   |
| służby pracują, wrak usunięty                     | początek i koniec interwencji        | plansza                  | plansza           | nie              | początku pracy; koniec brzmiał „Tor wolny”           | obie chwile i liczba wraków, które zostały     |
| uszkodzenie, naprawa                              | po uderzeniu i w boksie              | dół i tablica auta       | plansza i tablica | tak              | nic                                                  | bez zmian                                      |
| własny obrót, powrót do jazdy                     | obrót, odzyskanie kontroli           | dół, potem plansza       | plansza           | tak              | końca obrotu                                         | „Auto opanowane”                               |
| zużycie opon, okno zjazdu, oszczędzanie           | stale i przy progach                 | tablica auta, plan       | tablica, boksy    | tak              | nic                                                  | bez zmian                                      |
| zamówienie, zmiana, anulowanie i odmowa zjazdu    | po poleceniu                         | dół i kafelek            | plansza i panel   | tak              | nic                                                  | kafelek zostaje także pod żółtą flagą          |
| deszcz zaczyna się i kończy                       | zmiana opadu, najwyżej co 20 s       | plansza, mapa            | plansza, pasek    | tak              | samej chwili zmiany                                  | plansza                                        |
| mokry sektor, sucha linia, rada o oponach         | dopóki aktualne                      | mapa i rada przy boksach | mapa i panel      | tak              | nic                                                  | bez zmian                                      |
| Boost: gotowy, działa, przerwany, powód blokady   | stale                                | kafelek, dół             | przycisk          | nie              | nic                                                  | bez zmian                                      |
| atak, obrona, rywal obok, zmiana pozycji          | walka gracza                         | dół                      | miejsce planszy   | tak              | znikały przy oglądaniu rywala                        | wracają z dopiskiem „Twój bolid”               |
| kara, ostrzeżenie, oddanie pozycji                | decyzja sędziów                      | karta u góry             | karta u góry      | tak              | nic                                                  | bez zmian                                      |
| ostatnie okrążenie                                | linia mety przed nim                 | plansza                  | plansza           | tak              | widoczne tylko w liczniku                            | plansza                                        |
| kwalifikacje: próba, czas, skasowanie, awans      | sesje weekendu                       | dół i tabela             | plansza i tabela  | tak              | DRS poza próbą pisał „nikt z przodu”                 | kafelek „na próbie”                            |
| ustępowanie szybkiemu autu, wolny tor przed próbą | dopóki trwa przyczyna                | panel przejazdu          | panel przejazdu   | samo „przepuść”  | powodu i strony                                      | zdanie w panelu                                |
| co po próbie, strata w ruchu                      | po linii mety                        | dół                      | plansza           | nie              | powodu                                               | jedno zdanie                                   |
| opony trzymają dłużej albo krócej niż plan        | raz na komplet, od 3 okrążeń         | plansza                  | plansza           | nie              | całej wiadomości                                     | plansza                                        |
| zjazd wezwany przez zespół po pęknięciu opony     | dopóki czeka zjazd                   | rada przy boksach        | panel boksów      | nie              | powodu                                               | rada przy boksach                              |

Zmiana pozycji przez zjazd rywala do boksu nie jest nazywana wyprzedzeniem.

## Głos do plansz

Służby na torze, usunięty wrak, bolid na torze, koniec żółtej flagi, DRS dostępny oraz opony lepsze albo gorsze od planu mają po wersji 0.8.0 także głos. Radio korzysta z tych samych warunków co plansza, więc oba mówią to samo, a przy żółtej fladze, w boksie i przy kłopotach czeka albo milknie.

W treningu i kwalifikacjach słychać też, po której stronie auto zostaje, gdy przepuszcza szybszego. Bez głosu zostają celowo plansze o pojedynczych strefach DRS, bo powtarzałyby się co okrążenie.

Czego nie ma w nagraniach: nazw rywali i zakrętów, odstępów co do dziesiątej sekundy oraz numerów okrążeń. Te widać na ekranie.

Porównanie przed zmianą i po niej: `grafika/hud-0-7-5.jpg`.
