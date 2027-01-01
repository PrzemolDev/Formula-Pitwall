# Architektura i przygotowanie do multiplayera

## Podział

Symulacja (`src/sim`) nie zna grafiki, interfejsu, klawiatury, zegara ani losowości. Widok dostaje gotowe położenia aut i niczego nie zmienia w wyścigu. Interfejs czyta migawki stanu 10 razy na sekundę i wywołuje metody klasy `Game`.

## Czas

Symulacja liczy zawsze krok 1/60 s (`FixedLoop`). Liczba klatek obrazu wpływa tylko na to, ile kroków przypada na klatkę, a obraz jest wygładzany między dwoma krokami. Gdy karta przeglądarki jest ukryta, lokalny wyścig trwa, a brakujące kroki są doliczane po powrocie, najwyżej 1800 na klatkę. W grze przez sieć czas należy do serwera. Po ostatnim finiszu auta zjeżdżają, stają i symulacja się kończy.

## Polecenia i uprawnienia

Jedyną drogą do auta są metody `RaceSession`: `setTempo`, `defend` i ogólna `order` (także DRS i wstrzymanie oddania pozycji), każda z identyfikatorem gracza i kierowcy. Sesja sprawdza, czy gracz prowadzi to auto, i nadaje poleceniu numer kroku. `Race` zapisuje wykonane polecenia. Konfiguracja, lista poleceń i liczba kroków wystarczą do odtworzenia wyścigu co do bitu. `stateHash` obejmuje stan aut, pamięć kierowców, ślad ruchu i oczekujące polecenia. Zapis ma numer wersji modelu (`MODEL_VERSION`; starsze numery z `SAME_MODELS` nadal się odtwarzają, bo wyścig jest w nich taki sam), nazwę pakietu przepisów i polecenia, które jeszcze nie zadziałały. Zapis z niemożliwą liczbą kroków kończy się czytelnym błędem. Zgodny skrót 32-bitowy to bardzo mocna wskazówka, a nie dowód.

Dokładną chwilę minięcia dowolnej linii liczy `src/sim/crossing.ts`. `Timing.gap` służy tylko do wyświetlania, bo podaje stratę z ostatniego punktu pomiaru co około 50 m.

## Gra przez sieć

Jeden komputer, gospodarza, prowadzi prawdziwy wyścig. Pozostałe przeglądarki liczą ten sam wyścig u siebie, ale tylko do kroku, który serwer już potwierdził. Nie zgadują więc przyszłości i nie cofają aut.

| Zasada               | Działanie                                                                                                                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kolejność poleceń    | Polecenie działa od kroku, w którym dotarło do serwera. Nie ma spóźnionych poleceń: przy dwóch naraz decyduje kolejność dotarcia.                           |
| Kto może sterować    | Serwer sprawdza, czyje jest miejsce. Polecenia dla cudzego albo wolnego auta są odrzucane z powodem.                                                        |
| Powtórzona wiadomość | Każde polecenie ma numer, więc to samo nie zadziała dwa razy, a odpowiedź na powtórkę jest taka sama jak za pierwszym razem.                                |
| Dołączenie           | Przeglądarka sama losuje klucz i podaje go w pierwszej wiadomości. Serwer wiąże z nim miejsce, więc zgubiona odpowiedź nie zajmuje drugiego auta.           |
| Start i rewanż       | Żądanie podaje numer wyścigu, po którym ma nastąpić. Druga kopia dotyczy już innego wyścigu i nic nie robi.                                                 |
| Potwierdzenie kroku  | 20 razy na sekundę. Przeglądarka jedzie za serwerem o tyle, ile wymaga nierówność łącza, od 4 do 45 kroków.                                                 |
| Porównanie stanu     | Co 300 kroków przeglądarka wysyła `stateHash` bez poleceń, które dopiero zadziałają. Przy różnicy serwer zapisuje przebieg do pliku i wysyła poprawny stan. |
| Rozłączenie          | Auto jedzie dalej w ostatnim tempie i nadal samo walczy. Miejsce czeka przez cały wyścig, a w pokoju 60 s.                                                  |
| Powrót               | Serwer wysyła pełny stan (`Race.save` i `Race.load`), więc gracz od razu widzi bieżącą chwilę.                                                              |
| Zacięcie serwera     | Dłuższa przerwa niż 1 s nie jest nadrabiana, wyścig po prostu rusza dalej.                                                                                  |
| Przyspieszanie czasu | Wyłączone.                                                                                                                                                  |

Pliki: `src/net/protocol.ts` (wiadomości i ich sprawdzanie), `src/net/clock.ts` (zegar odtwarzania), `src/net/session.ts` (wyścig widziany z przeglądarki), `src/net/client.ts` (połączenie), `server/room.ts` (pokój i zasady), `server/server.ts` (HTTP i WebSocket), `server/main.ts` (program gospodarza).

**Bezpieczeństwo.** Serwer słucha tylko na wybranym adresie. Odrzuca strony i połączenia z obcych nazw, zbyt długie i zbyt częste wiadomości oraz wszystko, czego nie rozumie. Kod pokoju jest losowy przy każdym uruchomieniu, a uprawnienia gospodarza daje osobny klucz. Połączenie nie ma własnego szyfrowania, zapewnia je WireGuard. Tej wersji nie wolno wystawiać do internetu.

Symulacja używa tylko działań + - * / i pierwiastka, bo ich wynik jest identyczny w każdej przeglądarce. Pilnuje tego test w `tests/determinism.test.ts`.

## Transmisja: kamery, reżyser i powtórka

Wszystko w tej części tylko czyta stan wyścigu. Nie wysyła poleceń, nie używa losowości symulacji i niczego nie zmienia w grze przez sieć.

**Kamery** (`src/render/broadcast`). Zwykły śmigłowiec jest zawsze ujęciem zapasowym. Miejsca kamer z pobocza i dozwolona wysokość ujęcia z góry są w `cameras.data.ts`. Ten plik tworzy `npm run kamery`: program ustawia kamery w narysowanej scenie i promieniami sprawdza, z których metrów toru widać auto ponad bandą, obok ścian i pod dachem. Na metrach bez dobrego widoku wraca śmigłowiec. Kamera pokładowa nie potrzebuje danych, bo jedzie z autem, więc działa też w tunelu. Tor bez danych ma śmigłowiec i kamerę pokładową.

**Reżyser** (`src/app/broadcast/director.ts`) ocenia odstępy, wyprzedzenia potwierdzone przez symulację, postoje, wypadki i finisz. Nie zna poleceń, baterii ani planów rywali. Zamiana pozycji przez zjazd do boksu nie jest zdarzeniem `pass`, więc nie przyciąga kamery. Ujęcie trwa co najmniej 5 s, a tylko ważne zdarzenie może je skrócić, najwyżej do 2 s. Pracę służb przy wraku pokazuje podczas neutralizacji, a w zwykłej jeździe tylko wtedy, gdy nikt z nikim nie walczy.

**Ujęcie służb** (`src/render/rescue/shot.ts`). Gdy oglądane auto jest rozbite, kamera z pobocza staje naprzeciw niego nad jezdnią, a nie w stałym punkcie przy torze. Na żywo nic nie włącza jej samo: robi to reżyser, jeśli gracz go włączył, albo gracz, gdy ogląda to auto. Powrót to zwykłe „Wróć do mnie”. W powtórce chwila „Służby zabierają bolid” (`services` w `moments.ts`) otwiera się od razu z tym ujęciem.

**Powtórka** (`src/app/replay`) ma własny wyścig i własny zegar.

| Plik         | Zadanie                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `tape.ts`    | po otwarciu liczy wyścig z konfiguracji i poleceń, a co jakiś czas odkłada jego pełny stan, najwyżej stałą liczbę razy   |
| `trail.ts`   | droga aut i poślizgi: z nich powstają ślady na jezdni                                                                    |
| `moments.ts` | lista ważnych chwil, każda z kilkoma sekundami przed i po                                                                |
| `player.ts`  | pauza, prędkość i przewijanie: najbliższy wcześniejszy stan i dogonienie właściwego kroku                                |
| `view.ts`    | dane paneli, tylko to, co widać z trybun                                                                                 |
| `store.ts`   | sześć ostatnich wyścigów w pamięci przeglądarki, bez obrazków sponsorów; pełna pamięć usuwa najstarsze, a wyniki zostają |

Przewinięcie daje ten sam stan co oglądanie od startu (`tests/powtorka.test.ts`, `tests/transmisja.test.ts`). Zdarzenia sprzed miejsca, do którego przewinięto, nie są odgrywane drugi raz, a gumę i ślady na jezdni układa `src/render/recorded-marks.ts` z zapisanej drogi. `refusal()` w `src/sim/replay.ts` mówi, dlaczego zapisu nie da się obejrzeć, na przykład przez inny `MODEL_VERSION`. W trwającym wyścigu powtórki nie ma, także przez sieć: przycisk jest dopiero w wynikach.

**Prezentacja i podium.** Przed startem z menu wyścig czeka na pierwszym kroku, najwyżej kilka sekund. W grze przez sieć na pierwszym kroku trzyma wszystkich serwer (`hold` w `server/room.ts`): rusza, gdy każdy połączony gracz zgłosi `placed`, czyli obejrzał albo pominął prezentację i ma gotowy tor, najpóźniej po 20 s. Światła zapalają się więc u wszystkich naraz. Rewanż bez powrotu do pokoju nie czeka i ma tylko krótki przejazd po polach w trakcie odliczania. Podium (`src/render/podium.ts`) otwiera się dopiero, gdy sędziowie zamknęli wszystkie sprawy, i jest osobną małą sceną zwalnianą po zamknięciu.

## Jeden krok wyścigu

1. Sesja przyjmuje polecenia na ten krok.
2. Powstaje obraz wszystkich aut z początku kroku (`seen.ts`). Każdy kierowca decyduje tylko na jego podstawie, więc kolejność aut w tablicy nie ma znaczenia.
3. Kierowca (`battle/driver.ts`) wybiera zamiar, tor jazdy i prędkość. O prawo do miejsca i do obrony pyta `src/rules/racecraft.ts`.
4. Wszystkie auta przesuwają się jednocześnie. Auto po uderzeniu prowadzi przez chwilę `trouble.ts`.
   Potem `contact.ts` zatrzymuje je na barierach (`Track.walls`), szuka zetknięcia nadwozi i rozdziela auta, aż żadna para
   na siebie nie zachodzi.
5. Pomiary: linie, sektory, kolejność, odstępy, a na liniach pomiaru zgody na DRS (`drs.ts`).
   Sędziowie (`officials.ts`) aktualizują flagi, limity toru, incydenty i pozycje do oddania, osobno dla każdego rywala.
6. Zdarzenia (atak, odpuszczenie, wyprzedzenie, obrona, odmowa) trafiają do rejestru z regułą i powodem. Kolejność ustala dokładny czas, potem ważność, potem identyfikator.

Remis zawsze rozstrzyga identyfikator kierowcy. Zakaz wygrywa ze zgodą.

## Model jazdy

Dla każdego tempa i każdego toru jazdy liczony jest profil największej bezpiecznej prędkości. Krzywizna ogranicza prędkość w zakręcie, a przejście wstecz wyznacza punkt hamowania. Podstawowych torów jest pięć: linia wyścigowa, lewy i prawy, na których mieszczą się dwa auta obok siebie, oraz dwa skrajne do obrony (`track.ts`).

**Trasy do walki** (`routes.ts`) powstają z tych torów i ze stref hamowania, po jednej dla każdej strony:

| Numer | Trasa                                                                               | Kiedy kierowca ją wybiera (`battle/driver.ts`)                                                          |
| ----- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ±3    | nurkowanie: wejście po wewnętrznej, a od szczytu cała szerokość jezdni              | prognoza mówi, że na szczycie zakrętu będzie już cały przed rywalem                                     |
| ±4    | kontra: w szykanie wejście po zewnętrznej, która w drugim łuku staje się wewnętrzną | rywal na szczycie będzie cały z przodu, ale na wyjściu to auto znów będzie tuż przy nim                 |
| ±5    | środek jezdni, 1 m w stronę wewnętrznej                                             | szukanie miejsca do ataku bez wychodzenia z cienia albo obrona, gdy atakującemu wyraźnie brakuje metrów |
| ±7    | późny szczyt: szerokie wejście, późniejszy skręt i wcześniejsze prostowanie         | rywal trzyma wewnętrzną w pojedynczym zakręcie, a po jego zwolnieniu miejsce za jego tyłem będzie wolne |
| ±8    | długi łuk po zewnętrznej z miejscem dla auta po wewnętrznej na wyjściu              | jest miejsce obok, a przyczepność pozwala utrzymać większą prędkość                                     |
| ±9    | wczesne odsunięcie na wolną stronę jeszcze przed hamowaniem                         | rywal dogania wolniejszą grupę, a po wolnej stronie nikt nie jedzie aż do zakrętu                       |
| ±10   | proste wyjście: odstęp na wejściu i mocniejszy gaz na prostą                        | wyprzedzenie w zakręcie jest zbyt ryzykowne, a za nim jest prosta                                       |

Wybór wynika z prognozy (`foresee.ts`) i nigdy z losowania. Auto obok zawsze ma pierwszeństwo przed zaplanowaną trasą.

**Jeden błąd, jedna konsekwencja** (`locks.ts`). Przy mocnym hamowaniu kierowca raz na zakręt losuje ze swojego ziarna, czy koło się zablokuje i jak mocno. Słaba blokada to sam dym. Mocniejsza odejmuje w kolejnych krokach część hamowania i skrętu, więc auto jedzie dalej prosto, a kierowca sam odpuszcza. Nie ma odejmowania sekund ani drugiego losowania, a wyjazd szeroko kończy blokadę, żeby nie liczyć straty dwa razy. Uślizg tyłu na wyjściu działa tak samo: krótko ogranicza gaz.

**Wybór i odrzucony wariant.** `Race.choiceOf` oddaje ostatni wybór toru, drugi wariant i powód. Pokazuje to okno F2, a `npm run wybory` liczy, co kierowcy naprawdę wybierają.

**Ruch w bok zużywa przyczepność.** Tyle, ile auto potrzebuje na utrzymanie się w łuku, nie jest dostępne na zmianę toru jazdy, dlatego bolid nie przeskakuje.

**Sąsiedzi.** Kierowca zna obrysy aut, ich prędkość w bok i to, gdzie będą za chwilę. Za rywalem trzyma odstęp tylko wtedy, gdy ich tory się pokrywają albo zaraz się pokryją. Na prostej odzyskuje odstęp przez odjęcie gazu, a hamuje dopiero, gdy grozi najechanie.

**Hamowanie.** Kierowca patrzy na granicę prędkości 0,035 s przed autem, dlatego zaczyna hamować odrobinę wcześniej i dociska płynnie. Dawniej reagował dopiero po przekroczeniu granicy i opóźnienie skakało w jednym kroku.

**Obrona** to dwa osobne zdarzenia: prośba i ruch. Prośba dostaje od razu zgodę albo odmowę. Wolniejszy zakręt kosztuje dopiero wtedy, gdy auto naprawdę zajmuje wewnętrzną.

**Atak** zaczyna się od prognozy (`battle/foresee.ts`): gdzie oba auta będą na skręcie i na szczycie zakrętu. Tempo decyduje, ile ryzyka kierowca przyjmie. W trakcie prognoza jest powtarzana, a gdy się pogorszy, kierowca odpuszcza. Prognoza uwzględnia też trzecie auto, za którym utknął rywal.

**Szykana** to dwa łuki (`battle/arcs.ts`). Auto po zewnętrznej traci przyczepność tylko w tym łuku, w którym naprawdę jest na zewnątrz, więc w drugim role się odwracają. Raz na strefę, przed hamowaniem, kierowca może zmienić stronę ataku. Gdy atak na wejściu nie ma sensu, hamuje wcześniej i planuje szybsze wyjście.

**Zderzenia.** Skutek zależy od prędkości zbliżania i miejsca uderzenia: otarcie, uderzenie albo mocne uderzenie z obrotem. Obrócone auto czeka, aż tor będzie wolny. Nie ma losowania.

**DRS** zmniejsza opór o 15%. `rules/drs.ts` odpowiada na pytanie „czy wolno” i podaje powód, a `sim/drs.ts` pamięta zgody dla każdego auta i strefy.

**Sędziowie.** `rules/stewards.ts` rozstrzyga na podstawie samych faktów, więc każdą decyzję da się policzyć ponownie z zapisu incydentu.

**Znaki przy torze** (`render/scene/boards.ts` i `track-signs.ts`) biorą miejsca z tych samych stref hamowania i DRS, których używa symulacja. To jedna siatka i jedna tekstura. Nie są wysyłane przez sieć.

`src/sim/queue.ts` to jazda gęsiego z wersji 0.1.1. Gra jej nie używa. Test `tests/queue.test.ts` sprawdza, że daje wyniki co do bitu takie jak przed przebudową, więc wiadomo, że pomiar czasu i pętla kroku się nie zepsuły.

## Myślenie kierowcy (od 0.4.7)

**Co widzi.** `battle/observe.ts` zamienia rywala na jego obraz z zewnątrz: położenie, prędkość, hamowanie, tor odczytany z ruchu, rodzaj i wiek opon, widoczna szkoda. Polecenie tempa, prośba o obronę, plan toru, zamówiony zjazd i prawdziwe zużycie opon nie trafiają do żadnej decyzji. Test `tests/ukryte-polecenie.test.ts` sprawdza to na każdym kroku.

**Jak przewiduje.** `battle/rollout.ts` rozgrywa krótką prognozę do hamowania przed następnym zakrętem, a `battle/plan.ts` powtarza ją dla kilku możliwych zachowań rywala (jedzie swoje, zamyka wewnętrzną, zwalnia) z wagami. Wynikiem jest spodziewana przewaga w metrach i szansa, że auto będzie wtedy z przodu. Prognoza to te same wzory, którymi jeździ gra, ale liczone rzadko: kilka razy na zakręt, a nie w każdym kroku.

| Plik w `battle`   | Za co odpowiada                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `rival-memory.ts` | jak często rywal zamyka wewnętrzną w tej strefie; świeże obserwacje ważą więcej, nowy wyścig zaczyna się od zera |
| `hazard.ts`       | nagłe hamowanie na prostej: jak mocno zwolnić i na którą wolną stronę zjechać                                    |
| `column.ts`       | rozkład skrętów przy dogrzewaniu opon w kolejce za Safety Carem                                                  |
| `feint.ts`        | zwód: jeden ruch na strefę, tylko z wolną drogą powrotu                                                          |
| `weakness.ts`     | chwilowa słabość rywala (blokada, uślizg, szeroki wyjazd, walka z kimś innym) i jak długo jest okazją            |
| `situation.ts`    | koniec wyścigu, zjazd, zużyte opony i ktoś z tyłu: o ile metrów pewniejsza ma być decyzja                        |
| `rain.ts`         | omijanie kałuż i mgły na prostej oraz ostrożność w ulewie                                                        |
| `error.ts`        | pomyłki przy hamowaniu i dodawaniu gazu: skąd bierze się szansa i jak duży jest błąd                             |
| `help.ts`         | wyrównywanie rywalizacji: komu i za kim przysługuje dłuższy, słaby cień                                          |
| `traits.ts`       | cztery charaktery i ich cechy, jedyne miejsce do strojenia                                                       |
| `skills.ts`       | wyłączniki umiejętności do pomiarów i dziennik decyzji                                                           |

**Nagłe hamowanie z przodu.** Zwykłą jazdą za autem przed zakrętem zajmuje się reguła odstępu. Gdy ktoś hamuje tam, gdzie się zwykle nie hamuje, `hazard.ts` liczy potrzebne opóźnienie dla każdego auta z przodu, także zasłoniętego przez inne, a potem prowadzi prognozę po obu stronach. Kierowca zjeżdża tylko wtedy, gdy zmieści się całą szerokością auta także przed tym, kto jedzie obok albo dojeżdża z tyłu. Jednej strony trzyma się do końca, a gdy okno się zamknie, zostaje za autami z przodu. Liczby są w `HAZARD`.

**Obrona.** Broniący się zjeżdża na wewnętrzną dopiero wtedy, gdy nie musi do tego hamować. Na prośbę o obronę wydaną w szybkim łuku czeka na prostą.

**Czego się uczy.** Po każdym przejeździe kierowca porównuje wynik z własną prognozą, osobno dla każdego toru oraz dla zamkniętej i wolnej wewnętrznej. Tor, który drugi raz wychodzi gorzej, traci w następnym porównaniu. Gdy rywal zacznie jechać inaczej niż prawie zawsze dotąd, dawne obserwacje od razu tracą większość wagi. Za powtarzaną obroną kierowca szuka nie tylko innej strony hamowania, ale też późniejszego gazu, który daje wyższą prędkość na następnej prostej.

**Tarki.** `src/sim/kerbs.ts` zna jedną regułę ich położenia i korzystają z niej obraz oraz trasy do walki. Trasa może wejść kołami najwyżej 0,45 m na niską część tarki, nigdy przy bandzie, przy alei ani w ulewie.

**Pamięć i zapis.** Wszystko, co kierowca pamięta między krokami, jest w `DriverMemory`, a więc w zapisie wyścigu, w stanie wysyłanym po powrocie do gry i w sumie kontrolnej.

**Pomyłki** (`battle/error.ts`, liczby w `ERROR`). Na początku każdego mocnego hamowania kierowca raz losuje z własnego ciągu (`luck` w `DriverMemory`), czy się pomyli. Szansa to suma obciążeń, każde liczone raz: długa presja z tyłu, długi atak, walka koło w koło, mgła wodna, mokry tor i zużyte opony, przemnożona przez charakter i tempo. Napięcie po presji i ataku (`nerves`) narasta przez kilkadziesiąt sekund i tak samo schodzi, więc krótki atak prawie nic nie kosztuje, a przełączanie tempa niczego nie kasuje. Mała pomyłka blokuje koło, większa to szeroki wyjazd, a największa obrót. Najmocniejszy uślizg na wyjściu też może skończyć się obrotem (`slideRisk`). Obrót z uderzeniem w barierę od `BURST.crash` kończy wyścig auta, tak samo jak po pękniętej oponie. Pod żółtą flagą, za Safety Carem, przy VSC i w drodze do boksu kierowca się nie myli. Dyrekcja nie wie, skąd wziął się wypadek: niczego nie losuje i nie nadrabia. Powód jest w polu `reason` zdarzeń `lockup`, `wide` i `spin`.

**Granice.** Hamowanie przed kontaktem działa zawsze i przed każdym planem. Spóźnione hamowanie jest ograniczone (`BATTLE.lateSure`), bo przy większym auto wyjeżdża szeroko w rywala obok. Inny tor na wyjście kosztuje opony, więc musi dać prawdziwy zysk (`BATTLE.planGain`, `BATTLE.planReach`).

**Woda.** Mapa kałuż jest w `src/sim/water.ts` i korzystają z niej obraz, dźwięk i kierowca. Widoczność za innym autem liczy się z odległości i wody na torze, a nie z cząsteczek na ekranie, więc jakość obrazu niczego nie zmienia.

**Charaktery.** Pole `characters` w ustawieniach wyścigu: `equal` (domyślnie) albo `varied`. Charakter należy do bolidu (`CHARACTERS` w `setup.ts`), trafia do konfiguracji wyścigu i jest widoczny przed startem. Zmienia wagę decyzji, a nie osiągi auta.

**Dlaczego tak pojechał.** `npm run dziennik -- <plik z zapisem> [kierowca] [od] [do]` liczy wyścig od nowa i wypisuje, co kierowca widział, jakie tory porównał i dlaczego odrzucił pozostałe. W grze to samo, tylko dla własnego kierowcy, pokazuje okno F2.

## Opony

`tyres.ts` liczy zużycie i temperaturę z tego, co auto naprawdę zrobiło w kroku: z hamowania, przyspieszania i siły w zakręcie. Z obu wychodzi jedna liczba, przyczepność (`tyreGrip`), a od niej zależą profile prędkości, hamowanie i prognozy walki. Każdy kierowca widzi przyczepność rywala w obrazie z początku kroku. `forecast.ts` przewiduje, na ile okrążeń opony wystarczą, a `pit/advice.ts` robi z tego radę o zjeździe. Liczą ją z tego, co widać na ekranie, więc wezwany, ale jeszcze niewykonany zjazd rywala nie zmienia prognozy. Najwyżej jedną radę naraz wybiera `app/tip.ts`, a tę samą radę mówi radio. Rywale korzystają z tych samych liczb (`battle/rivals.ts`).

**Trwałość na wybrany dystans** (`tyreStretch` w `track.ts`). Jeden mnożnik, liczony raz przy budowie toru i wspólny dla całej stawki, rozciąga zużycie na wybraną liczbę okrążeń. Tor podaje w `TrackInfo.medium`, jaką część pełnego Grand Prix ma przejechać komplet pośrednich (domyślnie `MEDIUM_SHARE`). Najkrótsze wyścigi mają zużycie z modelu, bez rozciągania. Temperatura, energia, kontakty i czas w alei się nie skalują. `getTrack(id)` bez dystansu daje tor bez rozciągania.

**Plan postojów** (`pit/plan.ts`) porównuje jazdę bez postoju, z jednym i z dwoma, z tej samej prognozy zużycia, którą widzi gracz. Do każdego postoju dolicza zmierzony czas z `TrackInfo.stop` i przeciętną stratę w ruchu z `TrackInfo.traffic`. `startPlans` układa plany od nowego kompletu, `plansFrom` od opon, na których auto już jedzie, a `outlook` robi z tego propozycję dla ekranu i radia. Rywale mają plan w konfiguracji wyścigu, a po każdym postoju liczą go od nowa (`stopsAfter`, pole `CarState.stops`). Plan gracza jest tylko propozycją: zjazd zamawia wyłącznie on sam.

**Pęknięta opona** (`burst.ts`): gdy kondycja spadnie do zera, a tor ma aleję, auto dostaje stan `burst`. Powyżej `BURST.control` zaczyna się poślizg, którego kąt i strona wynikają z prędkości, zakrętu i ziarna wyścigu. Uderzenie w barierę mocniejsze niż `BURST.crash` ustawia `out`: auto odpada, a po `BURST.clear` sekundach znika z toru. W pozostałych przypadkach auto jedzie wolno krawędzią, a wyścig sam wzywa je do boksu. Na torze bez alei opona nie pęka, tylko auto jest bardzo wolne do mety. Kto dojedzie do mety z pękniętą oponą, ma zwykły wynik.

Opona, która pęknie już w alei, nie zaczyna poślizgu, a nowy komplet kasuje `burst` i `trouble` (`fitTyres`). Uszkodzenia i kary zostają. Pęknięcie po wyjeździe to nowe zdarzenie.

**Dojazd do wjazdu** (`pit/approach.ts`). Na Spielbergu wjazd leży 49 m za szczytem ostatniego zakrętu, więc auto musi przejechać ten zakręt już po stronie alei. `lane.settle` mówi, od którego miejsca kierowca kończy zmiany linii i trzyma tę stronę. `approachSpeed` zwalnia go tyle, ile brakuje do ustawienia (najwyżej do `PIT.approachLeast` zwykłej prędkości), a `inTheWay` każe wpuścić przed siebie auto jadące od strony alei. Gdy auto nie zmieści się we wjeździe, `pit-refused` niesie prawdziwy powód (`PIT_MISS`), polecenie przechodzi na następne okrążenie, a `lead` mówi, czy opony do niego dotrwają. Pilnuje tego `tests/zjazd.test.ts`.

**Progi 20, 10 i 5%** (`TYRES.marks`) wysyłają zdarzenie `tyres-low` z powodem: `stop` (czas na zjazd), `last` (zjazdu już nie ma), `enough` (wystarczą do mety), `boxed` (zjazd jest już ustalony). Z tego samego zdarzenia korzystają radio i tablica auta. Od 5% krzywa przyczepności (`wearGrip`) schodzi o 7%, żeby gracz to poczuł.

## Energia i Boost

`energy.ts`: każde auto ma jeden zapas. Rośnie tylko przy prawdziwym hamowaniu, a wydają go automat i Boost, z tych samych jednostek. Moc bez wsparcia jest trochę mniejsza od typowej, dlatego auto na automacie ma takie same okrążenia jak w 0.4.3. `rules/energy.ts` odpowiada, czy Boost wolno włączyć, i podaje powód. Ten sam przepis obowiązuje gracza i rywali (`wantsBoost` w `battle/rivals.ts`). Boost to polecenie jak każde inne: trafia do zapisu i idzie przez serwer. Przerwany impuls nie wraca sam. Boost działa dopiero po pierwszym zakręcie wyścigu: wcześniej cień na długiej prostej i pełne baterie rywali zawsze zabierały prowadzącemu miejsce.

**Cień i brudne powietrze.** Cień zmniejsza opór na prostej, a brudne powietrze odbiera przyczepność w szybkich łukach. Oba wygaszają się płynnie (`BATTLE.towFade`), także wtedy, gdy rywal nagle zniknie sprzed auta. Oba liczą się z tego samego wzoru (`slipstream` w `motion.ts`): cały cień do 8 m za rywalem i 1 m w bok, żadnego od 60 m i od 2,4 m w bok, a z kilku aut działa tylko najsilniejszy. Auto w alei nie rzuca cienia na tor. `npm run tunel` mierzy atak z cieniem, Boostem i DRS osobno i razem, a `npm run cien` zysk w km/h i w sekundach dla różnych odstępów.

Brudne powietrze mocniej grzeje też opony (`TYRES.dirtyHeat`), ale tylko tam, gdzie auto naprawdę traci docisk: efekt rośnie z kwadratem prędkości i jest pełny od `TYRES.dirtyFull`. Wcześniej grzało tak samo w wolnej szykanie, więc cała grupa za liderem przegrzewała opony i nie mogła go gonić.

**Liczba bolidów.** `cars` w ustawieniach wyścigu: 5 albo 10 (`CAR_CHOICES` w `setup.ts`). Skład wynika z jednej listy `DRIVERS`: `roster(cars)` bierze jej początek i z niego powstają pola startowe, stanowiska w alei, plany postojów, tabela, miejsca w pokoju i malowania. Liczba aut nie zależy od liczby ludzi: wolne auta prowadzi komputer, a pokój ma `MAX_PLAYERS` miejsc. Ustawienie `cars` nie zmienia przebiegu wyścigu pięciu aut. Sezon, zapis i powtórka bez pola `cars` oznaczają pięć aut. Serwer odrzuca zmniejszenie stawki, które zabrałoby komuś zajęte auto, chyba że gospodarz wyraźnie poprosi o przesadzenie (`move`). Większe stawki do prób buduje się wprost przez siatkę startową, na przykład scenariusz `stawka-22`.

**Osiągi i wyrównywanie.** Dwa niezależne wybory przed startem, solo i w pokoju. `carPace` skaluje różnice osiągów z `PACE` w `setup.ts` (równe, połowa, całe) i trafia do wyścigu jako zwykłe `pace` każdego auta. `help` włącza `battle/help.ts`: na prostej słaby koniec cienia za najbliższym rywalem sięga dalej (`HELP` w `params.ts`). Z bliska pomoc daje dokładnie zwykły cień, nie grzeje opon, nie sumuje się i nie zależy od tego, kto prowadzi. Nie ma jej pod flagami, z karą na koncie, po innej liczbie postojów niż rywal ani za autem z innego okrążenia. Domyślnie bolidy są równe, a pomoc wyłączona. Menu i pokój proponują `off` i `friendly`; `light` nic mierzalnie nie zmieniało i służy tylko pomiarom. Balans całej stawki mierzy `npm run luki`.

## Kary w alei

- **5 i 10 s**: doliczane na mecie albo odbyte przed obsługą na najbliższym postoju, z odliczaniem.
- **Przejazd karny**: przejazd przez aleję bez zatrzymania. **Stop & Go**: 10 s postoju bez obsługi. Gracz sam wybiera chwilę, najpóźniej do końca okrążenia po najbliższym możliwym zjeździe i nigdy na ostatnim, a opon nikt wtedy nie zmienia.
- Kto kary nie odbędzie, dostaje na mecie 20 s (przejazd) albo 30 s (Stop & Go). Sekundy są dopisane od razu i znikają po odbyciu kary, więc nie da się zapłacić dwa razy.
- Za brak pit stopu nie ma żadnej kary. Falstartu nie ma, bo gracz nie wpływa na start.

## Uszkodzenia i naprawy

`damage.ts` to czyste funkcje: z rodzaju uderzenia (najechanie, bok, bariera), miejsca na aucie, strony i prędkości zbliżania liczą, które części ucierpiały. Nic nie jest losowane. Stan ma pięć części (przednie skrzydło, tylne, podłoga, zawieszenie, rysy), każda z lewą i prawą stroną od 0 do 1. `Race.harm` zbiera wszystkie uderzenia jednego kroku, a `Race.batter` pilnuje, żeby jedno zetknięcie liczyło się raz: dokłada się tylko nadwyżka, gdy to samo zetknięcie staje się mocniejsze.

`handling` zamienia stan na mnożniki przyczepności, wyjścia z zakrętu, szybkich łuków i podatności na uślizg. Te same mnożniki trafiają do jazdy, do opon i do obrazu auta, który widzą inni kierowcy. Dlatego nikt nie dostaje kary za tę samą szkodę dwa razy, a rywal za wolnym autem wie, że jest wolne.

`pit/repair.ts` odpowiada, ile sekund na okrążeniu zabiera szkoda i czy nowe skrzydło zdąży się zwrócić. Tę samą liczbę widzi gracz (`app/damage-view.ts`), mówi inżynier i stosują rywale. Mechanicy wymieniają przednie skrzydło i koła. Podłoga, tylne skrzydło i zawieszenie zostają do mety. Auta, którego nie da się prowadzić, nie ratuje nikt: `Race.wreck` wycofuje je, a flagę, VSC albo Safety Car wybiera dyrekcja.

Obraz (`render/scene/wreck.ts`) tylko pokazuje stan: lekko uszkodzona część się wygina, przy większej szkodzie z modelu znikają kawałki po właściwej stronie i widać laminat, koło się przechyla i skręca, a na bokach są rysy. Iskry i odłamki są ozdobą, mają limit i nie są przeszkodą. Tabela stanów: `docs/USZKODZENIA.md`. Nowe skrzydło pojawia się w tym samym kroku, w którym zakładają je mechanicy.

`npm run szkody` liczy szkody w zwykłych wyścigach, a `npm run okrazenie` czas okrążenia przed szkodą, po niej i po naprawie.

## Dyrekcja wyścigu

`rules/control.ts` to czyste funkcje: z położenia rozbitego auta, prędkości w tym miejscu, siły uderzenia i ruchu liczą punkty zagrożenia i wybierają żółtą flagę, VSC albo Safety Car. `sim/control.ts` (`RaceControl`) prowadzi przebieg: `none`, `vsc`, `vsc-ending`, `sc`, `sc-in`, `restart`. Gracz nie ma na to żadnego polecenia. Stan jest zwykłym obiektem, wchodzi do zapisu, do sumy stanu i do wiadomości sieciowych.

`sim/safety-car.ts` porusza Safety Carem w tym samym kroku co resztą aut. Kierowcy widzą go na obrazie toru jak inne auto, tylko ze znakiem `official`. Po alei prowadzi go ten sam kod co bolidy (`pit/system.ts`, `escort`). Szczegóły i liczby są w `SAFETY-CAR.md`.

Podczas neutralizacji wszyscy jadą wspólnym tempem (część wzorcowej prędkości w danym miejscu), DRS nie działa, a tempo wybrane przez gracza wraca po zielonej fladze. Widok bierze dane z `app/control-view.ts`. Krótkie plansze o wypadkach, służbach, DRS i pogodzie układa `app/notices.ts` (`docs/KOMUNIKATY.md`).

Auto, które stanęło tuż za wrakiem albo innym stojącym autem, wydostaje się samo (`sim/stuck.ts`): cofa, przesuwa się w bok i jedzie dalej.

Wrak znika z toru dopiero po terminie służb (`clearAt`): 20 s pod żółtą flagą, 24 s podczas VSC, a za Safety Carem 15 s od zebrania stawki. Po mecie zwycięzcy termin dostają wszystkie wraki, a wyścig liczy się dalej, aż ostatni zostanie zabrany (`Race.over`). Wyniki na to nie czekają. Zabrane auto odpada z obrazu w jednym miejscu (`stillThere` w `src/render/labels.ts`), razem z podpisem i pierścieniem. Oś czasu każdego wraku pokazuje `npm run wraki` i zgłoszenie F8.

## Tory

`src/sim/track.ts` przyjmuje dwa rodzaje danych. Monza powstaje z punktów GPS, które są wygładzane i skalowane do oficjalnej długości. Monako ma gotową nitkę co 2,5 m razem z wysokością (`monacoLine.ts`) i nie jest skalowane, bo wtedy jezdnia rozeszłaby się z budynkami. Długość nitki to 3299 m wobec oficjalnych 3337 m, a odległości na tablicach i w opisach są przeliczone.

Tor niesie wszystko, czego potrzebuje reszta gry: zakręty, sektory, strefę DRS, szerokość i pola startowe. Wysokość służy tylko obrazowi. Symulacja jej nie używa, więc zjazd nie wydłuża hamowania.

Id toru jest częścią ustawień wyścigu, więc trafia do zapisu i do pokoju. Serwer przyjmuje tylko tory z listy `TRACKS`. Przy zmianie wiadomości rośnie `PROTOCOL` w `src/net/protocol.ts`, dlatego przeglądarka ze starszą stroną dostanie prośbę o odświeżenie.

`src/render/scene/venue.ts` buduje otoczenie, a `view.ts` zwalnia pamięć karty graficznej po poprzednim torze. Wszystkie tory rysuje `src/render/scene/city/world.js` z danych o prawdziwym miejscu. Plik z danymi toru (`city/<tor>.data.js`) wczytuje się dopiero po jego wybraniu. Od startu gry jest w pamięci tylko mały `houses.data.js` ze ścianami domów przy torach ulicznych, bo potrzebują go znaki. W Monako budynki, które zasłoniłyby jezdnię przy śledzonym aucie, stają się przezroczyste tylko nad pasem drogi.

Spielberg też ma gotową nitkę z wysokością (`spielbergLine.ts`), ale leży na zboczu, więc `path.ts` ma dla niego ustawienie `slopes`: znaki, ekrany i siatki stoją na ziemi (`path.GY`), a nie na poziomie jezdni. W danych otoczenia włącza je razem z `snug`: banda omija trybuny, aleja wygładza uskok zbocza, a budynek boksów cofa się za bramy garaży. Na każdym torze z `city` auta w alei jadą po narysowanej nawierzchni (`path.LY`), bo obok toru aleja bywa niżej lub wyżej niż jezdnia.

Tor Poznań ma w `path.ts` ustawienie `mapped`: bandy stoją tam, gdzie bariery na mapie (`src/render/scene/rails`), a poza nimi pobocze jest otwarte. Odstęp krótszy niż 15 m między dwiema barierami jest zamknięty, bo to brama albo przeskok linii, a nie otwarte pobocze.

Spa to pierwszy tor zbudowany w całości z plików w repozytorium: nitkę (`spaLine.ts`) robi `npm run tor -- nitka spa`, aleję `npm run aleje -- spa`, a wysokości i otoczenie `npm run tor -- buduj spa`. Jego metry są prawdziwe (elipsoida WGS84), bez dociągania do długości oficjalnej. Opis i porównanie z rzeczywistością: `docs/tory/spa.md`. Tak samo powstał Interlagos (`docs/tory/interlagos.md`) i Tor Poznań (`docs/tory/poznan.md`), którego nitka i wysokości pochodzą z pomiaru na danych GUGiK. Jego bariery stoją tam, gdzie są na mapie: `rails/poznan.ts` podaje odległość barierki co 5 m, a `verge.ts` zostawia resztę pobocza otwartą.

Za ogrodzeniem Toru Poznań żyje okolica (`life/surroundings.ts` i `life/neighbours.ts`): samochody na ulicy Bukowskiej i samoloty na lotnisku. Ich położenie zależy tylko od czasu sceny, więc na powtórce i u wszystkich graczy jest takie samo. Dane (`around` w `poznan.data.js`) układa `buduj` z części `okolica` w `tor.json`.

Monza to **tor stały** (`open` w `path.ts` i `city/monza.js`). Jej dane mają samo otoczenie (`own`), a nitkę bierze wprost z symulacji, więc auta jadą dokładnie po narysowanej jezdni. Bandy wynikają tylko z kształtu toru (`verge.ts`), a nie z domów, dlatego zmiana otoczenia nie przesuwa ich w symulacji. Boksy, mur i stanowiska ustawia `city/open.js` z alei, którą jadą auta. Ten sam plik rysuje stary owal, kładki i zjazdy dróg pod tor. Wysokości jezdni są w `heights/monza.ts`, w centymetrach na próbkę.

Pełna droga od danych źródłowych do toru w grze jest w `docs/NOWY-TOR.md`. W skrócie, aby dodać tor:

1. podaj dane w `track.ts`, zbuduj otoczenie (`npm run tor -- buduj <id>`, `npm run tor -- sprawdz <id>`) i dopisz ustawienia w `path.ts`,
2. zrób aleję serwisową: `node --experimental-strip-types tools/aleje.ts <folder z danymi>`,
3. znaki, panele i ekrany powstają same; prawdziwe miejsca z mapy dopisz w `trackside/places.ts` według `docs/OTOCZENIE-TORU.md`,
4. uruchom `npm run otoczenie -- <id>`: spis obiektów, pominięte z powodem i miejsca do ręcznej poprawki,
5. uruchom `npm run build:plik`, potem `npm run bariery`,
6. uruchom `npm run czysty-tor -- <id>`. Program przegląda narysowaną scenę i wypisuje wszystko, co stoi nad jezdnią, nad aleją albo przed bandą, oraz miejsca, w których auta jechałyby na innej wysokości niż nawierzchnia. Wysokość, po której auta jadą aleją, liczy `laneHeights` w `src/render/pit/where.ts`: jest wygładzona i na końcach schodzi się z torem. `tests/wysokosc-alei.test.ts` pilnuje na każdym torze, żeby nie było w niej progów, bo auto i kamera na nich podskakują.

## Tory własne z generatora

Edytor i generator (`generator/`, instrukcja w `docs/GENERATOR-TOROW.md`) robią tor z mapy miasta bez zmian w silniku. Składa się to z trzech części:

- `generator/rdzen` liczy: z projektu (`tory-wlasne/<id>/projekt.json`) i zapisanych danych źródłowych powstaje paczka toru. To czysty kod bez przeglądarki, zegara i losowości, więc ten sam projekt daje zawsze te same bajty. Z rdzenia korzystają edytor, polecenia w oknie tekstowym i makieta.
- `src/own-track` wczytuje paczkę do gry. `registerTrack` w `pack.ts` dopisuje nitkę, aleję, domy, ustawienia sceny i otoczenie do tych samych rejestrów, z których korzystają tory wbudowane. Wyścig, kierowcy, minimapa i boksy nie wiedzą, skąd tor pochodzi.
- `generator/gra.html` uruchamia prawdziwą grę na takiej paczce. Importuje ją tylko ta strona i makieta, dlatego zwykła paczka dla graczy nie zawiera generatora ani danych miast.

Silnik nie ma warunków dla konkretnego miasta. Nowy projekt to tylko dane, a brakująca możliwość powinna trafić do rdzenia jako ogólna.

Serwer nie zna torów własnych, więc na razie działają tylko w grze dla jednej osoby. Tor, który ma trafić do menu i do gry przez sieć, trzeba dopisać do `TRACKS` i podnieść `MODEL_VERSION`.

## Bandy

`src/sim/walls.ts` mówi, jak daleko od środka jezdni stoi z obu stron najbliższa banda, mur albo ściana. Plik nie jest pisany ręcznie. `tools/bariery.mjs` bierze narysowane otoczenie toru, przecina je na wysokości nadwozia i dla każdego miejsca szuka najbliższej pionowej powierzchni. Dzięki temu banda w symulacji stoi tam, gdzie ją widać. Po każdej zmianie otoczenia i po dodaniu toru trzeba uruchomić `npm run build:plik`, a potem `npm run bariery`. `npm run bariery -- --sprawdz` tylko porównuje, a `tests/bandy.test.ts` nie przepuści toru bez band.

Wartość ujemna oznacza miejsce bez bandy, na przykład wjazd do alei albo wnętrze ciasnego łuku. Auto wytraca tam ruch w bok samo i od niczego się nie odbija (`Track.open`).

`stopAtWall` w `contact.ts` liczy uderzenie z prędkości prostopadłej do bandy, więc banda ustawiona skosem boli mocniej. Bandy dotyka narożnik obróconego auta (`halfAcross`), a nie jego środek. Auto rozbite o bandę dostaje `Trouble.rest`: odbija się, kończy obrót i staje prawie wzdłuż bandy. Auto rozbite przez rywala z dala od bandy najpierw stacza się z toru, a odbija się dopiero wtedy, gdy do bandy dojedzie (`Race.bounce`). Na wąskiej ulicy sunie tuż przy niej, żeby zostawić innym miejsce. Na widoku z góry auta są powiększone, dlatego `src/render/clear-wall.ts` odsuwa obrócone auto od bandy jeszcze o tyle, ile brakuje. To tylko obraz.

## Pora dnia i pogoda

Obie rzeczy wybiera się przed startem. Pogoda „Sucho” i „Ulewa” nie zmienia się do mety, a „Dynamiczną” opisuje następna część. Noc jest tylko obrazem: te same polecenia dają w dzień i w nocy ten sam wyścig co do bitu. Stała ulewa zmienia tor przy budowie (`WET` w `params.ts`): jedna wartość przyczepności dla całego toru, inne nagrzewanie opon i odzysk energii, do tego wspólne opony W i wyłączony DRS. Opona W po przegrzaniu traci przyczepność trzy razy szybciej niż sucha (`melt`), żeby stały Atakuj także w ulewie miał cenę, a `Asphalt.rain` mówi, jaka część zużycia zostaje na danym torze w deszczu. Mapa kałuż jest jedna dla jazdy, obrazu i dźwięku (`src/sim/water.ts`), a obraz tylko łagodzi jej brzegi.

- `src/render/scene/mood.ts` trzyma kolory i światła czterech nastrojów, a materiały toru czytają wspólne wartości.
- `rain.ts` rysuje krople i mokry asfalt, a `spray.ts` mgłę wodną za autami. Mgła rzednie, gdy obok jest inny bolid, żeby z góry było widać walkę.
- `rear-lights.ts` rysuje wszystkie czerwone światła jednym rysowaniem. Kiedy mrugają, decyduje `RearSignal`: odzysk energii, opony na deszcz, aleja, neutralizacja, żółta flaga i bardzo wolna jazda. Światła hamowania nie ma, tak jak w F1. Gdy system prosi o mniej ruchu, zamiast błysków jasność płynnie faluje.
- `prepare()` w `src/render/view.ts` rysuje raz, jeszcze przy wczytywaniu toru, wszystko, co pojawia się dopiero w trakcie wyścigu. Nowy rodzaj obiektu trzeba tam dopisać, inaczej obraz stanie przy jego pierwszym pokazaniu.
- `src/render/scene/contact.ts` rysuje cień styku pod autem z gotowej mapy (`cien.png`, robi ją `tools/cien-kontaktowy.py` z modelu). Rysuje się po rozmyciu ruchu, razem z autem, a zdjęte koło nie zostawia cienia. W ulewie rysuje się wcześniej, pod mgłą wodną, a dym na sucho później, bo oba mają go zasłaniać. Zacienianie całego obrazu (GTAO) zostało sprawdzone i odrzucone: rysowało całą scenę drugi raz i zostawiało obwódki na malowaniach leżących na asfalcie.
- `src/render/scene/wear.ts` trzyma ślady wyścigu na jezdni: gumę, kulki gumy i ziemię z pobocza. To jedna mapa 2048 na 32 pola na całe okrążenie, więc pamięć nie rośnie z długością wyścigu. Auto dopisuje rzędy, które właśnie minęło, dlatego wynik nie zależy od liczby klatek. Po skoku w czasie albo dołączeniu w trakcie brakujące okrążenia liczą się linią jazdy. Mapa trafia na kartę graficzną najwyżej dwa razy na sekundę, a oba shadery jezdni nakładają ją pod białymi liniami. Symulacja o niej nie wie.
- `src/render/trackside/objects.ts` układa jeden spis wszystkiego, co stoi przy torze, już po ręcznych poprawkach. Korzystają z niego rysowanie, wolne miejsca w drzewach i budynkach oraz kontrola (`check.ts`), więc obiekt nie może stać gdzie indziej, niż myśli reszta. Zasady i instrukcja dla nowego toru są w `docs/OTOCZENIE-TORU.md`.
- `src/render/trackside/barriers.ts` dokłada do narysowanych band spoiny, opony, uchwyty i słupy. Leży na nich, a nie zamiast nich, więc bandy w symulacji się nie zmieniają. Słupy i zastrzały stoją tylko w promieniu 130 m od kamery.
- `src/render/scene/kerbs.ts` ma wspólny shader tarek: spoiny, żebra, wytarta farba i guma. Kształt i wysokość tarki zostają.
- `src/render/trackside/live.ts` to próba obrazu z toru na telebimach, domyślnie wyłączona, bo dokłada rysowanie sceny.
- `src/render/trackside/skids.ts` rysuje ślady kół, które się ślizgają (blokada, buksowanie, obrót). Zapas ma 1000 odcinków, a 120 najstarszych stopniowo blednie.
- Cząstki mają stałe zapasy, więc koszt nie rośnie w walce ani w wypadku: dym (`smoke.ts`, 420), iskry (`sparks.ts`, 200), woda (`spray.ts`, 2600, a w Ultra 4000, i osobne 700 na krople spod kół) i uderzenia deszczu (`patter.ts`, 2200). Iskry, wodę i deszcz liczy karta graficzna, a procesor zapisuje cząstkę tylko raz. Auta dalej niż 320 m od środka obrazu nie zabierają miejsca bliższym. Na sucho uderzenia deszczu się nie rysują.
- `src/render/floor.ts` mówi, kiedy podłoga trąca asfalt: w zagłębieniu drogi z prawdziwego profilu toru, na wysokiej tarce albo bez opony. Jedno zdarzenie to jeden snop i przerwa. Monza ma w danych płaską drogę, więc tam iskry daje tylko tarka i kontakt.
- `src/render/scene/tone.ts` zamienia policzone światło na barwy ekranu. Zastępuje krzywą ACES, która gasiła czernie i odbarwiała jasne lakiery. Ekspozycja jest stała dla danej pory i pogody, więc zmiana kamery nie zmienia jasności. Jedyny wyjątek to tunel w dzień. Sprawdzone i odrzucone: AgX (wyblakłe barwy) oraz liczone niebo HDR z chmurami i linią drzew w odbiciach (lakier w grze jest za mało błyszczący, więc auto robiło się tylko bardziej płaskie).
- `src/render/scene/air.ts` dokłada cienie chmur sunące po torze, przymglenie dalekich miejsc i niebo. Zmienia wspólne fragmenty shaderów three.js, więc działa na każdym materiale bez dodatkowego rysowania sceny. Przymglenie to lekkie przybliżenie Rayleigha i Mie: powietrze zabiera najpierw błękit, a w stronę słońca świeci. Zaczyna się dopiero 150 m od kamery i znika przy patrzeniu w dół, więc zwykłe ujęcie wyścigu i widok całego toru zostają czyste. Niebo rysuje się tylko z horyzontem w kadrze. Chmury rzucają cień wyłącznie w suchy dzień i jadą na zegarze sceny, więc pauza je zatrzymuje.
- Poświata lampy (`HALO` w `city/world.js`) gaśnie, gdy z kamery wypadałaby na jezdni przy oglądanym bolidzie, tak samo jak budynki. `shafts.ts` rysuje smugi światła pod sześcioma najbliższymi lampami w jednym poleceniu i gasi je tą samą regułą.
- `Eye` w `tone.ts` rozjaśnia obraz w tunelu o 16% i oddaje jasność w niecałe 2 sekundy po wyjeździe. Działa tylko w dzień.
- Niskie ujęcia (`lowShot` w `mirror.ts`) mają dwa dodatki, których zwykła kamera nie włącza: drganie gorącego powietrza w `motion-blur.ts` (sucho i w dzień, omija auta, tablice i ekrany) oraz próbę odbić w kałużach w `mirror.ts`. Odbicia są domyślnie wyłączone: druga kamera kosztuje 28–39 poleceń rysowania, a widać z niej głównie ciemne spody aut. Zostają tańsze smugi lamp i czerwonych świateł w mokrym asfalcie.
- Wschód i zachód słońca są tylko pokazem do prób: adres gry z dopiskiem `?obraz&swiatlo=wschod` albo `zachod`. W wyścigu ich nie ma, bo pora dnia należy do symulacji, a ta zna dzień i noc.
- `src/render/effects.ts` trzyma siłę dodatków graficznych od 0 do 1. Zero daje obraz sprzed dodatku i pomija jego koszt. Suwaki pokazują się tylko z dopiskiem `?obraz` w adresie gry.
- `src/render/scene/surface.ts` liczy raz na karcie dwa kafle faktury (asfalt 13 m, trawa 9 m) i nic nie pobiera. Shader miesza dwa obrócone położenia kafla, więc wzór się nie powtarza, a oddalone miejsca wygładzają mipmapy. `dress()` łączy siłę z suwaka z wyborem gracza („Faktury i połysk”).
- `src/render/scene/foliage.ts` buduje korony z kart z gałązkami, a `city/facade.js` i `city/roofs.js` okna, balkony i dachy. Wszystkie tory mają te same materiały; plik wyglądu toru podaje tylko barwy i proporcje (`docs/NOWY-TOR.md`).
- `balance()` w `src/render/venue.ts` wzmacnia słońce i osłabia światło nieba, osobno dla suchego dnia i suchej nocy. W ulewie nic nie zmienia.
- Woda za autami (`spray.ts`) to dwa pióropusze spod tylnych kół, rozrywane szumem w shaderze. Ich gęstość zależy od prędkości i wody na jezdni.
- Lakier i karbon bolidów (`GLOSS` i `WEAVE` w `wreck.ts`): przezroczysta warstwa lakieru liczona w tym samym shaderze, bez drugiego rysowania. Lustrzane odbicia aut na mokrej jezdni w zwykłej kamerze zostały sprawdzone i odrzucone: 28–40 poleceń rysowania więcej, a różnica na obrazie najwyżej 12 na 255.
- `src/render/graphics.ts` to profile grafiki: czyste dane, bez three.js. Profil Wysoka rysuje dokładnie to, co wzorce obrazu, więc jego zmiana wymaga ich obejrzenia. Zmiana cieni albo otoczenia buduje tor od nowa, reszta działa od następnej klatki. Nowa ozdoba dostaje tu swój stopień, a rzecz potrzebna w wyścigu (flaga, tablica, światło, pogoda) nigdy.
- `src/render/fluency.ts` obniża jakość, gdy klatki są za wolne: najpierw ozdoby, potem rozmycie, na końcu ostrość. Gdy obraz jest płynny, przywraca wszystko po stopniu.
- `src/app/checkup.ts` to test komputera: przebieg i ocena bez rysowania. Klatki rysuje `Game.measureScene` z osobnego wyścigu o stałym ziarnie, schowanego za menu, i czeka na kartę po każdej klatce. Po teście tor znika, a wybór gracza wraca.
- `src/ui/MoodPicker.tsx` ma trzy wybory: porę dnia, pogodę i scenariusz.

## Zmienna pogoda (od 0.6.0)

Wyścig ze stałą pogodą liczy się tak jak dawniej, co do bitu: wszystko poniżej działa tylko wtedy, gdy w konfiguracji jest `sky`.

**Kto co wie** (`src/sim/weather.ts`). Cały przebieg opadu losuje `SkySource` z osobnego ziarna `skySeed`. Zna je tylko strona prowadząca wyścig: serwer, a w grze solo ta przeglądarka. Serwer usuwa ziarno z konfiguracji, zanim ją wyśle, i losuje je raz na wyścig, więc zmiana ustawień w tę i z powrotem nie daje wygodniejszej pogody. Co dziesięć sekund strona prowadząca wydaje polecenie `sky`: opad i chmury na następne dziesięć sekund oraz prognozę. Polecenie trafia do zapisu jak każde inne, dlatego zapis, powtórka i dołączenie w deszczu odtwarzają tę samą pogodę. Rywale, inżynier i ekran znają tylko tę samą prognozę: przedział czasu, moc i pewność, tym dokładniejsze, im bliżej zmiany. Czas zjawisk rośnie z długością wyścigu.

**Woda to nie opad** (`src/sim/water-state.ts`). Tor ma odcinki po około 250 m, a każdy pamięta wodę na linii jazdy i obok niej. Front dochodzi do odcinków po kolei, zagłębienia odpływają wolniej, przejeżdżające auta wycierają linię, a w tunelu w Monako jest sucho. Stan wody należy do `Race`: jest w zapisie i w skrócie kontrolnym. Temperatury asfaltu nie ma.

**Jazda.** Przyczepność zależy od wody pod autem i opon (`grip` w `DYNAMIC` i krzywe w `tyres.ts`), a z niej wynikają prędkość w zakrętach, droga hamowania, przyspieszenie, ryzyko pomyłki, ciepło i zużycie. Kierowca hamuje według najgorszego miejsca przed sobą, porównuje linię z torem obok i wraca na nią, gdy ma miejsce. Obraz i cząstki niczego tu nie liczą. Kary za wodę nie dodają się drugi raz do stałej kary za ulewę, bo ta działa tylko przy pogodzie „Ulewa”.

**Opony i strategia.** Przejściówki (`I`) są między slickami a pełnymi deszczówkami (`W`). `src/sim/pit/weather-plan.ts` liczy dla kilku możliwych przebiegów prognozy najszybszy dojazd do mety i porównuje zjazd teraz z jazdą dalej, razem z kosztem postoju. Ten sam rachunek mają rywale, inżynier i panel strategii, więc nie ma jednej granicy wody dla wszystkich torów. Potwierdzonego kompletu nikt nie podmienia. Krzywe czasu okrążenia od wody pilnuje `tests/pogoda.test.ts`.

**DRS** wyłącza dyrekcja, gdy tor jest za mokry, i przywraca przy wyraźnie mniejszej wodzie, żeby nie migał. Powód na ekranie: „mokry tor”.

**Ekran i radio.** `src/app/weather-view.ts` zamienia stan i prognozę na opis warunków i jedną radę, z histerezą. Czytają go HUD, menu i radio, więc mówią to samo. Zdania radia: `SKY` w `src/audio/radio.ts`.

**Obraz.** Mokry asfalt, kałuże, mgła i chmury idą za wodą i opadem płynnie (`mood.changing`, `uFlowK`). Przy stałej pogodzie te ścieżki są wyłączone, a obraz jest taki jak we wzorcach.

**Powtarzalne próby.** W ustawieniach i w `npm run seria -- --niebo …` są przebiegi `cycle`, `drying`, `shower`, `finale` i `clear`.

## Weekend Grand Prix (od 0.7.0)

Weekend składa się z sesji, a każda sesja to zwykły `Race` z własną konfiguracją. Solo i serwer używają tych samych plików.

- `src/rules/qualifying.ts`: czyste przepisy. Tabela części, awans (10, 8, 5 albo 5, 4, 3), klasyfikacja i pola startowe po karach. `src/rules/points.ts`: punkty za wyścig i sprint.
- `src/sim/quali.ts`: `QualiSession`, czyli to, co odróżnia trening i kwalifikacje od wyścigu. Pilnuje zegara części, wyjazdów, okrążeń pomiarowych, skasowanych czasów, blokowania i przerw. Wyścig pyta ją o tempo i o to, kogo widzi kierowca, a po każdym kroku podaje jej, co się stało. Liczby są w `SESSION` (`params.ts`).
- `src/sim/way.ts`: gdzie i po której stronie wolne auto robi miejsce szybkiemu. Odcinki (`gatesOf`) wynikają z linii jazdy i szerokości aut, a `makeWay` wybiera odcinek i stronę. Liczby są w `WAY` (`params.ts`).
- `src/weekend/practice.ts`: wnioski z treningu z czystych okrążeń. `src/weekend/briefing.ts`: odprawa przed wyścigiem (`briefFor`) i rada o oponach na start (`adviceFor`), ta sama solo i na serwerze.
- `src/weekend/weekend.ts`: program (`sessionsOf`), konfiguracja następnej sesji (`configOf`), odczyt wyniku (`readResult`), pola (`gridOf`), punkty (`pointsOf`) i zapis (`SavedWeekend`).
- `src/app/session-view.ts`: widok sesji dla ekranu, `src/ui/Session.tsx`: tabela czasów i panel przejazdu, wspólne dla obu HUD-ów. `src/ui/menu/Weekend.tsx`: ekrany między sesjami.

**Przebiegi.** `race`: sam wyścig. `short`: jedno okrążenie czasowe i wyścig. `full`: Q1, Q2, Q3 i wyścig. `sprint`: okrążenie czasowe do sprintu, sprint, pełne kwalifikacje i wyścig. Trening jest dodatkiem do każdego poza pierwszym. Sprint ma jedną trzecią głównego wyścigu, najmniej 3 okrążenia, dlatego główny wyścig ma wtedy co najmniej 6.

**Jedno okrążenie czasowe.** Każdy rusza lotnym startem z tego samego miejsca, na rozgrzanych oponach i widzi tylko siebie. Auta są na torze jedno po drugim, ale nie mogą się dotknąć ani przyhamować, a woda na torze jest wspólna.

**Pełne kwalifikacje.** Wszyscy są na wspólnym torze: wyjazd, okrążenie pomiarowe, ewentualne wolne okrążenie i powrót. Część trwa 3,5 spokojnego okrążenia. Po końcu czasu można dokończyć próbę zaczętą wcześniej, a część zamyka się, gdy na torze nie ma już ważnej próby. Remis co do tysięcznej wygrywa wcześniejszy czas. Kto nie ma czasu, jest niżej: najpierw skasowany czas, potem przerwana próba, sam wyjazd i garaż, a na końcu poprzednia kolejność. Blokowanie szybkiego auta przez 2,5 s to 3 pola w tył, kolizja z własnej winy to 3 albo 5 pól.

**Kto komu ustępuje.** Pierwszeństwo ma auto na ważnej próbie, a tuż przed linią także to, które zaraz ją zacznie. Dwie próby mają równe prawa. Wszyscy inni (`out`, `prep`, `cool`, `abort`, `in`) ustępują: kilka sekund wcześniej zjeżdżają na jedną stronę wolnego odcinka i czekają, aż minie ich cała grupa. Pod żółtą flagą, w alei i przy wjeździe do niej tego nie robią. Szybki kierowca wie z `Seen.open`, że linia jest wolna, więc nie hamuje. Decyzja zapada w `QualiSession.giveWay`, w symulacji, dlatego jest taka sama u wszystkich graczy. Pomiary: `npm run kwalifikacje`.

**Trening.** Program (`Runner.program`) wybiera opony, tempo i długość przejazdu. Każde okrążenie ma opis (`Attempt.run`): komplet, kolejność, tempo, zużycie, temperaturę, wodę, czas za kimś, błąd i flagę. Wnioski biorą tylko czyste okrążenia i podają źródło: własne, stawki albo szacunek. Do planu wyścigu przechodzi jedynie poprawka zużycia opon.

**Co przechodzi dalej.** Tylko kolejność i kary z kwalifikacji, punkty i wnioski z treningu. Każdą sesję zaczyna sprawne auto na świeżych oponach. Wynik sprintu nie ustawia głównego wyścigu, a wypadek w sprincie nie zabiera w nim miejsca. Park zamknięty jest umowny: ustawień auta i tak się nie zmienia, a opony na inną pogodę wolno zakładać zawsze.

**Zapis.** Ziarna wyścigu i pogody losuje się raz, na początku weekendu, a każda sesja bierze z nich własne. Wczytanie zapisu niczego więc nie losuje od nowa. Zapis powstaje po każdej sesji i w przerwach między Q1, Q2 i Q3. Solo leży w przeglądarce, a pokój zapisuje `zapisy/weekend-<id>.json` u gospodarza. Zapis z innej wersji weekendu daje komunikat, a pliku nikt nie kasuje. Przerwana sesja z innego modelu jazdy zaczyna się od nowa, a skończone wyniki zostają.

**Pokój.** Stan weekendu ma serwer (`server/room.ts`). Goście dostają opis bez ziaren (`infoOf`), więc nie znają przyszłej pogody. Kto wraca, poznaje swoje auto po nazwie. Gdy ktoś straci połączenie w kwalifikacjach, po 10 s jego przejazdy prowadzi inżynier. Wynik sesji dopisuje się tylko wtedy, gdy weekend na nią czeka, dlatego powrót, odświeżenie i powtórzona wiadomość nie dodają punktów drugi raz.

## HUD wyścigu

Panele leżą w `src/ui/hud`, a telefon i małe okno mają osobny `src/ui/HudMaly.tsx`. `model.ts` zamienia migawkę na proste modele, a komponenty rysują się od nowa tylko po zmianie swojego modelu. Skąd są dane, jak liczy się układ i co przeszło ze starego HUD-u: `docs/HUD.md`.

## Żywe otoczenie

Kibice, wiatr, flagi i ludzie zza band (`src/render/life`, `src/render/trackside/staff.ts`, `watchers.ts`) tylko czytają wyścig. Zegar sceny to krok symulacji w sekundach (`life/pace.ts`), a losowość ma własne ziarno z nazwy trybuny, więc nic z obrazu nie wraca do symulacji. `src/app/crowd-facts.ts` zamienia zapis zdarzeń na owacje i ciszę. Zasady dla nowego toru są w `docs/OTOCZENIE-TORU.md`.

## Scenariusz z wypadkiem

`src/sim/scenario.ts` wybiera miejsce w środkowym okrążeniu z ziarna wyścigu, a potem najbliższe odpowiednie auto prowadzone przez grę. Auto gracza nigdy nie jest wybierane. Dalej działają zwykłe mechanizmy: poślizg, uderzenie w bandę, uszkodzenia, żółta flaga i Safety Car. Dodatkowo odpada koło (`Retired.torn`), którego tor lotu jest gotowym wzorem w `loose-wheel.ts`, więc u każdego leży w tym samym miejscu. Ujęcia kamery są w `accident-film.ts`.

## Służby przy rozbitym aucie

`src/render/rescue` rysuje wóz z dźwigiem, porządkowych, parawan i odłamki. Dane idą w jedną stronę: `src/app/poses.ts` czyta z dyrekcji (`Hazard.since`, `Hazard.clearAt`) i ze zdarzenia `cleared` zegar każdego wraku, `timeline.ts` zamienia go na postęp kolejnych czynności, `plan.ts` wybiera sposób i miejsce wozu, a `scene.ts` liczy położenia ramienia, auta na haku i ludzi. Wszystko to czyste funkcje czasu, więc powtórka przewija się w obie strony, a gospodarz i goście widzą to samo. `index.ts` tylko ustawia bryły. Praca przy aucie zajmuje ostatnie 12 s przed jego zabraniem (`WORK`), a dojazd kończy się wcześniej nawet przy najkrótszej pracy służb. Punkty dojazdu i poprawki odcinków opisuje `docs/OTOCZENIE-TORU.md`.

## Bolid i jego wygląd

`src/render/scene/car.ts` wczytuje jeden model w trzech wersjach, a wszystkie auta dzielą jego bryły. `livery.ts` maluje obraz nadwozia ze wzoru, kolorów i sponsorów, `tyre.ts` opony.

| Wersja  | Trójkąty | Kiedy                                                                                   |
| ------- | -------- | --------------------------------------------------------------------------------------- |
| `far`   | 4 944    | bolid krótszy na ekranie niż 70 pikseli, wraca do wyścigowej od 80                      |
| `race`  | 27 159   | zwykła jazda i zdjęcia bolidu w menu                                                    |
| `close` | 66 531   | bolid oglądanego gracza dłuższy niż 520 pikseli, wraca do wyścigowej poniżej 450, garaż |

Wersja `far` nie ma numeru ani kamery nad głową, a jej części poza nadwoziem nie rzucają cieni. Cztery koła są w niej jedną bryłą, dopóki auto ma komplet takich samych, całych opon i proste zawieszenie; inaczej wracają osobne koła (`join()` w `car.ts`). Przy dziesięciu autach to o połowę mniej poleceń na dalekie auto.

Wersja `close` doczytuje się w tle i ma ją naraz tylko jedno auto, bo jej malowanie zajmuje na karcie ponad 20 MB. W profilu bez dokładnego bolidu nie powstaje. Felgę ze szprychami składa `rim.ts` z opony wersji wyścigowej; te same koła trzymają mechanicy, gdy kamera pokazuje postój. Przy szybkim obrocie szprych się nie rysuje, bo obraz felgi jest już rozmyty.

Wygląd to zwykłe dane (`src/look/look.ts`), zapisywane w przeglądarce i wysyłane innym graczom. Te same reguły sprawdza serwer: obrazek musi być plikiem PNG do 512 pikseli i około 36 kB, zapisanym w danych. Adresy z internetu są odrzucane. Wygląd nie wchodzi do symulacji ani do sumy stanu.

## Koła

`src/render/wheels.ts` liczy obrót każdego koła z przejechanej drogi i promienia opony, więc obrót zawsze zgadza się z prędkością auta i kończy się razem z jazdą. Koło ma jeden obraz w trzech wersjach (ostra, ze smugami, rozmyta), a materiał przechodzi między nimi zależnie od prędkości kątowej. Napisy i kolory są częścią tego obrazu, więc obracają się z oponą.

O blokadzie koła decyduje symulacja (`locks.ts`), a obraz i dźwięk tylko ją pokazują: koło staje, dymi i piszczy. Skutek w jeździe opisuje część o blokadach.

`src/render/suspension.ts` liczy pracę zawieszenia tylko dla obrazu: z podłoża pod kołami i z przyspieszeń, które podała symulacja. Koło idzie za podłożem od razu, a nadwozie na sprężynie. Wzór sprężyny jest dokładny, więc liczba klatek niczego nie zmienia, a granice wynikają z prześwitu modelu. Wysokość tarek zapisuje się przy ich budowaniu (`src/render/scene/kerbs.ts`). W zwykłym wyścigu kierowcy prawie nie dotykają tarek, bo tak prowadzi ich symulacja, więc wjazd na tarkę widać głównie przy błędach i walce.

## Dźwięk

`src/audio` tylko słucha wyścigu. Nie zmienia symulacji, nie wchodzi do zapisu wyścigu ani do sumy stanu, więc nie wpływa na zgodność gry przez sieć, a każdy gracz może mieć inną głośność.

- `drive.ts` odtwarza bieg, obroty i gaz z prędkości i przyspieszenia auta.
- `synth.ts` liczy raz przy starcie pętle silnika i szumu. Wysokość dźwięku zmienia potem szybkość odtwarzania.
- `engines.ts` opisuje brzmienie silników V10 i V6. Pełne brzmienie ma najwyżej sześć aut, resztę stawki zastępuje wspólny, daleki szum.
- `radio.ts` dobiera całe, nagrane zdanie do zdarzeń i faktów z `src/app/radio-facts.ts`. Teksty są w `glosy/kwestie.json`. Własny kierowca mówi o tym, co naprawdę robi (`Race.intentOf`), a kwestia, która zdążyła stracić sens, nie jest już wypowiadana. Na jedną sytuację jest kilka zdań, a gra wybiera to, którego dawno nie było. Rozmowę z całego wyścigu za Safety Carem wypisuje `npx vite-node tools/radio.ts kolejka [ziarno] [tryb] [tor]`, a `npx vite-node tools/radio.ts nagrania` sprawdza wszystkie pliki.
- `radio-race.ts` i `radio-session.ts` to reguły rozmów w wyścigu oraz w treningu i kwalifikacjach, a `radio-when.ts` ich wspólne warunki i ważność. Reguła dodaje zdanie do kolejki z warunkiem, który jest sprawdzany jeszcze raz tuż przed wypowiedzeniem. Temat ma swój czas odpoczynku, więc ta sama sprawa nie wraca przy każdym przekroczeniu progu, a uwagi czekają na dłuższą ciszę niż ważne wiadomości. Na okrążeniu pomiarowym słychać tylko zagrożenia i to, co dotyczy samej próby.
- `src/app/radio-detail.ts` podaje radiu odstępy, sektory, opony i DRS. O rywalach mówi tylko to, co widać z toru i tabeli czasów: bez ich poleceń, energii i planów. Sektory porównuje wyłącznie z czystych okrążeń obu aut.
- `npx vite-node tools/radio-weekendy.ts 1 30` mierzy radio w całych weekendach: wiadomości na minutę, zajęty czas, powtórki i spóźnione ostrzeżenia, osobno w każdym trybie.
- `pit.ts` rozpisuje postój z `car.pit.stop` na odgłosy podnośników, kluczy i kół. Pilnuje kroków symulacji, a nie klatek, więc po powrocie do gry nic nie dogrywa zaległych dźwięków.
- `mixer.ts` łączy silniki, radio, opony, wiatr, sygnały i nagrania. Ogranicznik na końcu pilnuje, żeby suma nie była przesterowana.
- `surroundings.ts` decyduje, kiedy słychać trybuny, wiwaty, łąkę i klucze. Nagrania są wbudowane w stronę.
- `sound.ts` pilnuje ustawień gracza i tego, że przeglądarka pozwala grać dopiero po pierwszym kliknięciu albo klawiszu.

Nie używam AudioWorklet, bo przeglądarka blokuje go na stronach `http://`, a tak otwiera się gra przez tunel.

## Dług techniczny

Folder `src/render/scene/city` pochodzi z osobnej prezentacji torów i nie ma sprawdzania typów. To sama dekoracja, a reszta gry używa jej przez otypowany `venue.ts`. Dane Monako i Spielbergu powstały poza repozytorium, więc z czystej kopii da się je tylko czytać. Monza i każdy następny tor budują się z plików w `tory/`.

Najmniejszy odstęp dwóch torów jazdy obok siebie w Monako to 2,94 m, a na Monzy i Spielbergu ponad 3 m (tam pilnuje tego ustawienie `apart`). Tory jazdy i warianty, które kierowca wybiera, opisuje część „Drogi przejazdu”.

Ekrany menu, zapisy i zasady liczby okrążeń opisuje `docs/MENU.md`.
