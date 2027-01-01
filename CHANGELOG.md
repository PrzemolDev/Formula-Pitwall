# Historia zmian

Numery wersji są wewnętrzne i oznaczają kolejne etapy rozwoju. Pierwsze oficjalne wydanie powstanie dopiero po ukończeniu gry. Układ według [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/).

## Następna wersja

### Dodane

- Edytor i generator torów ulicznych dla autora gry (`Edytor-Torow.cmd`, opis w `docs/GENERATOR-TOROW.md`): trasa klikana na mapie prawdziwego miasta, boksy, otoczenie, kontrola błędów i przejazd w prawdziwej grze. Pierwsze projekty to makiety GP Rybnika i GP Kamienia. Edytora ani tych torów nie ma w menu ani w paczce dla graczy.
- Radio zespołowe na cały weekend: 310 nowych kwestii, 220 inżyniera i 90 kierowcy, tymi samymi głosami co dotąd. Inżynier mówi o odstępach, sektorach, oponach rywali, walce, pogodzie i pracy służb, a w treningu i kwalifikacjach prowadzi od wyjazdu z garażu do wyniku. Pamięta, o czym mówił przed chwilą, i sprawdza każde zdanie jeszcze raz tuż przed wypowiedzeniem.
- W pełnych rozmowach kierowca czasem sam o coś pyta albo zgłasza kłopot, a inżynier odpowiada tym, co jest prawdą w tej chwili. Na okrążeniu pomiarowym radio milczy, poza ostrzeżeniami i samą próbą.
- Zgodę na DRS, pracę służb, usunięty wrak, koniec żółtej flagi, stronę ustępowania i powód zjazdu po próbie słychać teraz także przez radio, w tej samej chwili co na ekranie.

### Poprawione

- Radio wie o zdarzeniach, które dotyczą rywali obok gracza, na przykład o zjeździe do boksu i wypadku auta z przodu. Wcześniej część z nich do niego nie docierała.
- Inżynier nie powtarza tego samego zdania co okrążenie: w długim treningu i w walce z jednym rywalem mówi za każdym razem o czymś innym albo milczy.

## 0.8.0, 31 grudnia 2026

### Dodane

- Wolne miejsce na szybkim okrążeniu. W treningu i kwalifikacjach wolne auto z wyprzedzeniem zjeżdża na jedną stronę prostej, lekko odpuszcza dopiero z boku i wraca na linię, gdy minie je cała grupa. Gdy nie ma miejsca, jedzie przewidywalnie i ustępuje przy pierwszej okazji. Tak samo jeżdżą gracze i komputer. Panel mówi, co się dzieje, na przykład „Szybkie auto za nami. Zostajemy po prawej.”.
- Przejazd w kwalifikacjach ma swoje etapy: wyjazd, rozgrzewkę przed linią, próbę, chłodzenie i próbę przerwaną. Tempo następnej próby wybierasz już na okrążeniu wyjazdowym, a „Przerwij próbę” zostawia auto na torze do następnej. Po każdej próbie inżynier podaje powód: chłodzimy opony, zjeżdżamy po nowe, awans jest bezpieczny albo brakuje czasu.
- Trzy programy treningu: tempo kwalifikacyjne, tempo wyścigowe i inżynier. Po sesji są trzy krótkie wnioski: które opony, kiedy zjechać i gdzie tracisz czas. Każdy mówi, czy pochodzi z Twoich okrążeń, z okrążeń stawki czy z obliczeń, i na ilu okrążeniach się opiera. Pominięcie treningu niczego nie zabiera.
- Odprawa przed wyścigiem w weekendzie: plan, który radzi inżynier, i druga możliwość, każdy z oponami, oknem zjazdu i powodem. Uwzględnia dystans, pole startowe, pogodę i zużycie z treningu. Gdy trening był suchy, a wyścig ma być mokry, mówi, że te dane niewiele pomogą.
- W wyścigu plansza mówi, gdy opony trzymają wyraźnie dłużej albo krócej, niż zakładał plan. Gdy pęknie opona i zespół sam wzywa auto, przy boksach widać dlaczego.

### Zmienione

- Spadek tempa w treningu liczy się z kolejności okrążeń na jednym komplecie, bez okrążeń z błędem, ruchem i flagą. Wcześniej była to różnica między najlepszym i najgorszym czasem.
- Trening trwa siedem spokojnych okrążeń zamiast pięciu, więc mieści się w nim dłuższy przejazd.
- Gra przez sieć ma nową wersję wiadomości (21). Wszyscy przy wspólnym wyścigu potrzebują tej samej wersji gry.
- Model jazdy ma numer 28. Sam wyścig przebiega jak dotąd, zmieniły się trening i kwalifikacje. Powtórki i zapisy ze starszych wersji nie otworzą się, a gra poda powód. Plików nie kasuje.

## 0.7.6, 31 grudnia 2026

### Dodane

- Szósty tor, dodatkowy: prawdziwa duża pętla Toru Poznań w Przeźmierowie w skali 1:1, z 14 zakrętami, jedną strefą DRS na prostej startowej, limitem 60 km/h w alei i barierami tam, gdzie stoją naprawdę. „Grand Prix Polski” to zmyślony weekend: pełny dystans ma 75 okrążeń.
- Za ogrodzeniem Toru Poznań widać ulicę Bukowską z jadącymi samochodami i lotnisko Ławica, z którego startują i na którym lądują samoloty. W nocy świecą reflektory, okna terminalu i lampy pasa.

### Poprawione

- Bolid i kamera nie podskakują już w alei serwisowej. Najmocniej było to widać na wyjeździe z boksów na Spielbergu, a słabiej w Monako, Spa i Interlagos. Gra liczyła wysokość auta w alei schodkami, a teraz jedzie ono płynnie po całej alei i równo wraca na tor.
- W Monako bolid nie zapada się już bokiem w nawierzchnię tuż za wjazdem do alei serwisowej. Napis z ograniczeniem prędkości na asfalcie leży równo także na pochyłości i nie chowa się w nim do połowy.

### Zmienione

- Na początku 2. okrążenia u góry ekranu pojawia się plansza „DRS dostępny”, tak jak w transmisji wyścigu. Widać ją raz, przez 4 sekundy, w automacie i w trybie ręcznym, także przy oglądaniu rywala. Jeśli akurat jest żółta flaga albo ważniejsza wiadomość, plansza pokaże się zaraz po niej. Tak samo jest po restarcie i po deszczu. Wejście w strefę w trybie ręcznym ogłasza teraz osobna plansza „Strefa DRS, skrzydło gotowe”.

## 0.7.5, 31 grudnia 2026

### Dodane

- Plansze jak w transmisji wyścigu. U góry ekranu pojawia się krótka wiadomość o wypadku i jego miejscu, pracy służb, zabranym wraku, DRS, deszczu albo ostatnim okrążeniu i po chwili sama znika. Są w dużym i małym HUD-zie, także przy oglądaniu rywala.
- DRS mówi trzy różne rzeczy: że jest dozwolony, że Twoje auto dostało go na następną prostą i że skrzydło jest otwarte. Gdy pomiar się nie uda, widać prawdziwy odstęp. W trybie ręcznym kafelek DRS ma grubą ramkę dokładnie wtedy, gdy skrzydło wolno otworzyć.
- Służby widać przy pracy. Za bandą podjeżdża wóz z dźwigiem, porządkowi w pomarańczowych strojach podchodzą do rozbitego bolidu, zaczepiają go, zbierają odłamki i niosą urwane koło, a dźwig przenosi auto na platformę pod plandekę. Tam, gdzie za bandą nie ma miejsca, na przykład w wąskich ulicach Monako, zasłaniają je parawanem. Rozbite auto lekko dymi, a wokół leżą odłamki. Działa to na wszystkich torach i nie zmienia czasu neutralizacji.
- Ujęcie na pracę służb. Podczas neutralizacji pokazuje je reżyser, jeśli go włączysz, a przy oglądaniu rozbitego auta także kamera z pobocza. Jednym kliknięciem wracasz do swojego bolidu. Powtórka ma na liście chwilę „Służby zabierają bolid”.
- Żółta flaga podaje nazwę zakrętu, a po niej widać, że znów wolno wyprzedzać.

### Poprawione

- Wyścig ze znajomymi zaczyna się tak samo jak solo: najpierw cały tor z góry, potem przejazd po polach startowych, a dopiero po nim światła. Serwer czeka, aż wszyscy obejrzą prezentację albo ją pominą i wczytają tor, najwyżej 20 sekund, więc światła zapalają się u wszystkich naraz. Tak samo zaczyna się wyścig w weekendzie Grand Prix.
- Kafelek DRS nie pisze już tego samego przed strefą i w strefie, a w kwalifikacjach poza próbą nie twierdzi, że nikogo nie ma z przodu.
- Gdy drugi wypadek zdarzy się podczas zjazdu Safety Cara, pasek mówi, że wróci on na tor, a nie że „wyjeżdża”.
- Na telefonie w pionie z ręcznym DRS napis Boosta nie wychodzi z przycisku, a na ekranie 1280 px mieści się „Oszczędzaj”.
- Po zabraniu rozbitego auta nic po nim nie zostaje na torze. Wcześniej bolid znikał, ale jego podpis z numerem stał w tym miejscu do końca wyścigu, także na widoku całego toru, więc wyglądało to jak porzucony wrak. Gdy oglądasz auto, które właśnie zabrano, kamera wraca do Twojego bolidu.
- Służby zabierają także auto rozbite w ostatnich sekundach wyścigu i już po mecie zwycięzcy. Wyniki na to nie czekają.
- Auto uderzone drugi raz, gdy wracało na tor po obrocie, zostaje na miejscu i czeka na służby. Wcześniej potrafiło jechać dalej jako rozbite.
- Na Spielbergu DRS działa we wszystkich trzech strefach. Zgoda na zjazd do czwórki ginęła od razu po pomiarze, więc skrzydło nigdy się tam nie otwierało, a gra pisała „nikt z przodu”.
- Prognoza postoju nie liczy już rozbitych aut: nie ostrzega przed wyjazdem obok wraku i nie zaniża pozycji po zjeździe.

### Zmienione

- Zgłoszenie F8 ma oś czasu każdego rozbitego auta: uderzenie, zatrzymanie, decyzję dyrekcji, początek pracy służb i zabranie.
- Gra przez sieć ma nową wersję wiadomości (20). Wszyscy przy wspólnym wyścigu potrzebują tej samej wersji gry.
- Model jazdy ma numer 27. Powtórki i zapisy ze starszych wersji nie otworzą się, a gra poda powód. Plików nie kasuje.

## 0.7.0, 31 grudnia 2026

### Dodane

- Weekend Grand Prix. Przed startem wybierasz przebieg: Szybki wyścig jak dotąd, Krótkie GP z jednym okrążeniem czasowym, Pełne GP z Q1, Q2 i Q3 albo weekend ze sprintem. Działa solo, w sezonie i w pokoju. Od razu widać kolejność sesji, przybliżony czas, dystanse i punkty.
- Kwalifikacje na wspólnym torze. Wybierasz opony, chwilę wyjazdu i następną próbę albo zdajesz się na inżyniera. Tabela pokazuje czasy, sektory, granicę awansu i to, ile Ci brakuje. Skasowane okrążenie, spóźniony start pomiaru i kara za blokowanie mają podany powód.
- Trening dla chętnych, z wnioskami o tempie i zużyciu opon. Można go pominąć albo skończyć w każdej chwili.
- Sprint: krótki wyścig bez obowiązkowego postoju, z własnymi kwalifikacjami i punktami. Nie zmienia pól głównego wyścigu.
- Ekran między sesjami: wyniki, pola startowe z wyjaśnieniem każdej zmiany, prognoza, opony i punkty.
- Weekend można przerwać i dokończyć później, także po zamknięciu serwera, a nawet między Q1 i Q2. Pogoda i rywale zostają ci sami. Kto straci połączenie w kwalifikacjach, wraca do swojego auta, a w tym czasie jedzie za niego inżynier.
- Inżynier mówi w kwalifikacjach o Twoim okrążeniu, awansie i skasowanym czasie (18 nowych nagrań).
- Piąty tor: Interlagos w skali 1:1, jazda przeciwnie do ruchu wskazówek zegara. Aleja leży po lewej i ma osobny wyjazd za Curva do Sol, a po Junção jedzie się pod górę aż do mety. DRS działa na Reta Oposta i na prostej startowej, tak jak w sezonie 2025.

### Zmienione

- Plany opon przed startem mówią, ile okrążeń trzeba oszczędzać, gdy jeden komplet ma dojechać do mety. Bez tego opony pękały na ostatnim okrążeniu.
- Model jazdy ma numer 25. Zwykły wyścig jest taki sam jak w 0.6.0, więc jego powtórki nadal się otwierają.
- Gra przez sieć ma nową wersję wiadomości (19). Wszyscy przy wspólnym wyścigu potrzebują tej samej wersji gry.

## 0.6.0, 31 grudnia 2026

### Dodane

- Wyścig dziesięciu bolidów. Przed startem wybierasz 5 albo 10 aut: w szybkim wyścigu, w sezonie i w pokoju ze znajomymi. Nowe wyścigi mają domyślnie 10, a rozpoczęte sezony i zapisane powtórki zostają przy swojej liczbie. Doszło pięcioro fikcyjnych kierowców z własnymi numerami, skrótami i malowaniami: Torvik, Kalnis, Miral, Bergen i Novari.
- Zmniejszenie stawki w pokoju nikogo nie wyrzuca po cichu. Gdy ktoś siedzi w aucie, które by zniknęło, gospodarz widzi ostrzeżenie i sam decyduje o przesadzeniu.
- Tabela wyścigu mieści całą dziesiątkę. Na małym ekranie pokazuje lidera, Ciebie i najbliższych rywali, a jeden przycisk otwiera pełną kolejność.
- Czwarty tor: Spa-Francorchamps w skali 1:1, z najdłuższym okrążeniem w grze (7 km) i wzniesieniami z prawdziwych danych. Aleja zaczyna się w Bus Stop i kończy za La Source, a DRS działa na Kemmel i na prostej startowej, tak jak w sezonie 2025. Tor jest w szybkim wyścigu, w pokoju, w sezonie i w powtórkach.
- Na kartach torów w menu są flaga kraju i liczba okrążeń pełnego Grand Prix.
- Pogoda „Dynamiczna” obok „Sucho” i „Ulewa”. Chmury, mżawka, deszcz i ulewa przychodzą i odchodzą płynnie, a czasem mimo prognozy nie spada nic. Zmiany pasują do długości wyścigu, także krótkiego. W ustawieniach możesz wybrać dużą zmienność albo powtarzalną próbę, na przykład krótki deszcz albo start w ulewie.
- Woda na torze. Deszcz dochodzi do sektorów po kolei, w zagłębieniach woda stoi dłużej, auta wycierają suchą linię, a w tunelu w Monako jest sucho. Od wody zależą prędkość, droga hamowania, uślizgi oraz ciepło i zużycie opon. Kierowcy omijają mokre miejsca, gdy mają wolną drogę.
- Zielone opony przejściowe „I”, najszybsze na mokrym torze bez głębokiej wody. Są w wyborze na start, w boksach, w tabeli i w podpowiedziach strategii.
- Prognoza: na mapie widzisz warunki i to, czy pada coraz mocniej, a w panelu strategii spodziewaną wodę na kolejnych okrążeniach. Rywale znają tę samą prognozę co Ty.
- Inżynier mówi o pogodzie po polsku (22 nowe nagrania): uprzedza o deszczu, proponuje przejściówki, deszczówki albo powrót na slicki i mówi też, kiedy zjazd się nie opłaci. Decydujesz Ty: zamówionego kompletu nikt nie podmienia.
- Na mokrym torze dyrekcja wyłącza DRS, a po wyschnięciu linii go przywraca. Powód widać na przycisku.

### Zmienione

- Luźny start dziesięciu aut ustawia je co 24 metry, więc cała stawka mieści się na prostej startowej.
- Model jazdy ma numer 24. Powtórki i zapisy z wersji 0.5.2 i starszych nie otworzą się, a gra poda powód. Plików nie kasuje.
- Gra przez sieć ma nową wersję wiadomości (18). Wszyscy przy wspólnym wyścigu potrzebują tej samej wersji gry. W pokoju nadal jest miejsce dla pięciu osób, resztę aut prowadzi komputer.
- Dalekie auta rysują się lżej, żeby dziesiątka na ekranie nie zabierała płynności: cztery koła powstają naraz, a znikają szczegóły wielkości piksela.

### Poprawione

- Auto, które po wypadnięciu z toru stanęło przy zwężającym się poboczu, wraca na tor w kilkanaście sekund. Wcześniej mogło ocierać się o barierę nawet dwie minuty.
- Na telefonie w pionie napis radia nie zachodzi na podpis Twojego auta, gdy w tej samej chwili widać komunikat o walce.

## 0.5.2, Playtest 1, 30 grudnia 2026

### Dodane

- Kierowcy czasem się mylą, tak samo Twój i rywale. Mała pomyłka blokuje koło i kosztuje ułamek sekundy, większa kończy się szerokim wyjazdem, a największa obrotem. Ryzyko rośnie przy długiej presji z tyłu, długiej jeździe na „Atakuj”, walce koło w koło, w wodzie za innym autem, na mokrym torze i na zużytych oponach. „Oszczędzaj” je zmniejsza. Komunikat podaje powód.

### Zmienione

- Auto, które obróciło się i mocno uderzyło w barierę, odpada z wyścigu. Dyrekcja ocenia je tak jak każde inne rozbite auto.
- Model jazdy ma numer 22. Powtórki i zapisy z wersji 0.5.1 i starszych nie otworzą się, a gra poda powód. Plików nie kasuje.

## 0.5.1, Playtest 1, 30 grudnia 2026

### Dodane

- Dwa nowe wybory przed wyścigiem, solo i w pokoju. „Osiągi bolidów”: równe, zbliżone albo zróżnicowane. „Wyrównywanie rywalizacji”: wyłączone albo towarzyskie, czyli dłuższy, słabszy cień za najbliższym rywalem na prostej, taki sam dla ludzi i komputera. W pokoju wybiera gospodarz, wszyscy widzą oba ustawienia przed startem i w wynikach.

### Zmienione

- Lider rzadziej ucieka po pierwszej szykanie. Auta jadące za kimś nie przegrzewają już opon w wolnych zakrętach, a rywale nie zaczynają oszczędzać tuż za autem, które gonią. Dobry start i lepsza jazda nadal pozwalają odjechać.
- W pierwszej szykanie po starcie jest mniej stłuczek: kierowca widzi, że auto przed nim prawie staje w zakręcie, i wcześniej odpuszcza atak, na który nie ma już miejsca. Trzy auta atakujące naraz na prostej nie wypychają się już poza tor.
- Radio mówi to samo przy każdej liczbie klatek na sekundę. Wcześniej z dwóch prawie równoczesnych zdań mogło paść inne na wolniejszym komputerze.
- Nowy wyścig zaczyna się z równymi osiągami bolidów. Dotąd jeden z rywali był odrobinę szybszy i z pierwszego pola wygrywał prawie zawsze.

## 0.5.0, Playtest 1, 30 grudnia 2026

### Dodane

- W każdym wyścigu jedzie pięć bolidów. Piąty to Sorel z numerem 52 w turkusowych barwach zespołu Halcyon, z własnym stanowiskiem w boksach. Przez sieć może nim pojechać piąta osoba, a bez niej prowadzi go komputer.
- W grze solo i w sezonie wybierasz pole startowe, od P1 do P5, na ekranie „Pola startowe”. Rywale zachowują swoją kolejność. Bez wyboru ruszasz jak dotąd z P3.
- Jeden plik `START.cmd` do gry solo i ze znajomymi. Solo otwiera grę w przeglądarce bez WireGuarda, a „Ze znajomymi” podpowiada adres tunelu i pokazuje gotowy link. Gdy port jest zajęty, okno mówi, czy to gra uruchomiona drugi raz, czy inny program, i pozwala wpisać inny.
- Numer wersji w menu głównym, w pokoju i w zgłoszeniu błędu.
- Powtórka po wyścigu. W wynikach i w historii jest przycisk „Obejrzyj powtórkę”: lista najważniejszych chwil, pasek czasu, pauza, przewijanie, prędkości od 0,25× do 2× i wybór kamery. Gra pamięta sześć ostatnich wyścigów. Zapis z innej wersji gry nie otworzy się, a obok przycisku jest powód.
- Trzy nowe kamery w wyścigu i w powtórce: z pobocza, znad głowy kierowcy i szerokie ujęcie z góry. Zmienia je klawisz C. Gdy ściana, tunel albo drzewa zasłaniają auto, wraca zwykły widok ze śmigłowca.
- Reżyser (klawisz V): gra sama wybiera auto i kamerę tam, gdzie coś się dzieje. Działa dopiero po włączeniu, a własny wybór auta lub kamery od razu go wyłącza.
- Krótka prezentacja toru i pól startowych przed wyścigiem oraz podium po ostatecznych wynikach. Obie da się pominąć jednym klawiszem i wyłączyć w ustawieniach.
- Trybuny żyją: siedzą na nich kibice w różnych strojach i grupach, z wolnymi miejscami. Wodzą głowami za autami, część wstaje przy walce koło w koło, a po prawdziwym wyprzedzeniu i na mecie przechodzi przez trybunę krótki wiwat. Po wypadku i w neutralizacji nikt nie świętuje, a w ulewie widać peleryny.
- Sędzia na posterunku podnosi flagę, gdy pojawia się sygnał. Kolor jest ważny od pierwszej chwili. Fotografowie, operatorzy kamer i ekipy przy wozach technicznych odwracają się za najbliższymi autami.
- Wiatr: flagi na masztach i transparenty przy trybunach, korony drzew i trawa poruszają się w jednym kierunku, w ulewie mocniej. Flagi mają symbole gry i nie przypominają sygnałów dla kierowców.
- W suchy dzień po torze suną łagodne cienie chmur, a w niskich ujęciach widać niebo, przymglenie w oddali i lekkie drganie gorącego powietrza nad jezdnią. Zwykły widok wyścigu zostaje czysty.
- W tunelu w Monako obraz lekko się rozjaśnia, a po wyjeździe światło dzienne przez chwilę razi.
- Nocą pod reflektorami widać delikatne smugi światła, w ulewie mocniejsze.
- Monza stoi w prawdziwym miejscu: park, las, budynki i 29 trybun pod prawdziwymi nazwami, boksy przy alei, kładki, zjazdy dróg pod tor i różnice wysokości do 14,5 m. Przebieg toru i jazda się nie zmieniły.
- Jedno narzędzie do dodawania i sprawdzania torów (`npm run tor`), opisane w `docs/NOWY-TOR.md`.
- Końcowa weryfikacja wybranego commita jednym poleceniem (`npm run audit`): trzy tory, porównanie z poprzednią wersją i jeden raport.
- Nowy HUD wyścigu na komputerze: kolejność ze znakami drużyn, mapa z sektorami i strefami DRS, radio z falą głosu i historią, skośny pasek poleceń i panel bolidu. Środek obrazu zostaje wolny. Telefon i małe okno zachowują prosty HUD.
- Dwa tryby HUD-u, uproszczony i zaawansowany. Zmienia je klawisz Z, przełącznik pod mapą albo ustawienia, także w trakcie wyścigu, a gra pamięta wybór. Zaawansowany pokazuje telemetrię, zasięg opon dla każdego tempa oraz to, jak szybko maleje odstęp do rywala.
- Strategia boksów na jednej osi: wybierasz okrążenie zjazdu, także późniejsze, i widzisz, które opony wystarczą do mety.
- Polecenia pokazują, czy zostały wysłane, przyjęte albo odrzucone, a zablokowane podają krótki powód. HUD osobno mówi, co kierowca robi i czy wolno teraz wyprzedzać.
- Przy wymianie przedniego skrzydła widać całą pracę: jeden mechanik zdejmuje uszkodzony przód i zanosi go do garażu, drugi przynosi nowy, zakłada go i mocuje. Oba przody mają malowanie bolidu.
- Garaże przy stanowiskach mają wnętrza w barwach zespołów, a pod ścianą stoją stojaki z oponami, wózki i butle. Klucze mechaników mają węże z wysięgnika nad autem.
- Tablica nad stanowiskiem oglądanego auta pokazuje miejsce, okrążenie, opony i czas postoju, a przy dłuższym postoju jego powód: poprawkę koła, nowe skrzydło albo ruch w alei.
- Filmowe ujęcia postoju działają na wszystkich torach. Gdy postój się wydłuża, kamera pokazuje dlaczego: poprawiane koło, zakładane skrzydło albo nadjeżdżające auto. Klawisz i przycisk widoku z góry działają jak dotąd.
- Uszkodzenia bolidu widać od najlżejszych: po małym uderzeniu skrzydło albo krawędź podłogi lekko się wygina, po mocniejszym brakuje kawałka, a w miejscu pęknięcia widać ciemny laminat. Uszkodzone koło jest przechylone i skręcone.

- Kierowca uczy się rywala. Gdy ktoś stale broni wewnętrznej, szuka kontry w drugim łuku szykany albo lepszego wyjścia na prostą, a po dwóch nieudanych próbach tej samej drogi wybiera inną. Gdy rywal zmieni zwyczaj, kierowca też zmienia plan.
- Gdy auta z przodu nagle hamują na prostej, kierowca zwalnia od razu i zjeżdża na wolną stronę, jeśli naprawdę się tam zmieści. Bez miejsca zostaje za nimi.
- W walce kierowca korzysta z niskiej części tarek, gdy to skraca drogę albo poprawia wyjście.
- Za Safety Carem kierowcy dogrzewają opony łagodnymi skrętami, każdy w swojej chwili, i trzymają równy odstęp.
- 60 nowych kwestii radiowych inżyniera i kierowcy: kolejka za Safety Carem, restart, VSC, żółta flaga, ulewa, zimne opony i walka z rywalem, który stale się broni. Częste sytuacje mają kilka różnych zdań.
- Plan opon na cały wyścig. Ekran „Pola startowe” i panel „Strategia” pokazują wprost, ile postojów się opłaca, na których okrążeniach i po jakie opony, na przykład „M → H · 1 postój”. Pierwsza propozycja jest gotowa od razu, a po każdym postoju plan liczy się od nowa. Nic nie dzieje się bez Twojego polecenia.
- Rywale naprawdę robią dwa postoje, gdy to szybsze, i liczą plan od nowa po wcześniejszym zjeździe albo za Safety Carem.
- Gdy opony nie dojadą do mety w tempie Normalnie, plan może zaproponować jazdę bez postoju z częścią okrążeń na Oszczędzaj i mówi, ile to okrążeń.
- Grafika ma cztery profile: Niska, Średnia, Wysoka i Ultra, oraz własny, w którym osobno wybierasz cienie, otoczenie, kibiców, odbicia lamp, krople i mgłę, dokładność bolidu z bliska, rozmycie i skalę obrazu. Flagi, tablice, światła i pogoda są widoczne w każdym profilu.
- Przycisk „Sprawdź mój komputer” w ustawieniach rysuje dwie najcięższe sceny, pokazuje czasy klatek i proponuje profil. Możesz go przyjąć, odrzucić albo wrócić do poprzedniego. Gra nigdy nie zmienia profilu sama.

### Zmienione

- Opony dopasowują się do wybranego dystansu i toru tak samo dla wszystkich. Jeden komplet pośrednich starcza na podobną część wyścigu co w prawdziwym Grand Prix, dlatego w długim wyścigu nie trzeba już zjeżdżać co kilka okrążeń, a krótkie wyścigi nie są rozciągane.
- Miękkie opony zużywają się szybciej, a twarde wolniej niż dotąd, więc wybór mieszanki ma większe znaczenie.
- Kierowca, który ma zjechać do boksu, wcześniej kończy walkę i ustawia się po stronie alei. W ostatni zakręt wchodzi z małym zapasem, a rywala jadącego od strony wjazdu wpuszcza przed siebie. Na Spielbergu auta prawie przestały tracić zjazd i jechać dodatkowe okrążenie na zużytych oponach.
- Gdy zjazd się nie uda, gra podaje prawdziwy powód: rywal zajął drogę, auto nie zmieściło się we wjeździe albo wypadło z toru. Jeśli opony mogą nie dotrwać do następnej próby, dopisuje krótkie ostrzeżenie. O tempie nadal decydujesz Ty.
- W suchy dzień słońce jest mocniejsze, a cień ciemniejszy i chłodniejszy.
- Woda za autami ma postać rwących się kłębów spod kół zamiast gładkiej białej smugi, więc auto jadące w niej lepiej widać.
- Bolidy mają połysk lakieru, a karbon z bliska skośny splot.
- Drzewo, które zasłania jezdnię przy Twoim aucie, znika w całości, a nie tylko od góry.
- W szczegółach grafiki jest nowy wybór „Faktury i połysk”, a profil Ultra ma gęstszy deszcz i mgłę wodną. Profil Niska nie używa nowych faktur.
- Asfalt ma ziarno, łaty, spękania i ciemny ślad gumy na linii jazdy, a pobocza koszoną trawę, przetarte krawędzie i żwir z kamyków. Wzór nie powtarza się w widoczny sposób i nie migocze w oddali.
- Drzewa mają liście i igły, przez które przechodzi światło, zamiast gładkich brył. W profilu Niska zostają prostsze drzewa.
- Budynki przy torze mają wnęki okien, balkony, okiennice, attyki i dachy z dachówki.
- Woda w porcie Monako ma fale i płytszy pas przy nabrzeżu. Gdy budynek odsłania jezdnię, zamiast czarnej dziury widać pod nim bruk.
- W ulewie lampy odbijają się w mokrym asfalcie smugami pociętymi przez wodę, a kółka od kropel mają prawdziwą wielkość i widać je tylko z bliska.
- Rozmycie ruchu jest krótsze, więc fakturę jezdni i trawy widać także przy pełnej prędkości.
- Obrona (Q) nie każe już hamować na środku prostej ani w szybkim łuku. Kierowca czeka na miejsce, w którym zjedzie bez straty prędkości.
- Zjazd Safety Cara jest zapowiadany na ostatniej ćwiartce okrążenia przed aleją, a nie prawie całe okrążenie wcześniej. Sam zjazd wypada w tej samej chwili co dotąd.
- Model jazdy ma numer 20. Powtórki i zapisy z wcześniejszych wersji nie otworzą się, a gra poda powód. Plików nie kasuje.
- Odświeżenie strony u znajomego nie pobiera całej gry drugi raz, a pierwsze pobranie jest mniejsze o około 40%.
- Średnia grafika naprawdę jest lżejsza od wysokiej. Wcześniej przez pomyłkę miała te same cienie i tyle samo drzew.
- Telebimy malują nowy obraz tylko wtedy, gdy je widać, więc rzadziej trafia się dłuższa klatka.
- Nowa Monza buduje się o około jedną trzecią szybciej.
- Gdy komputer nie nadąża, gra najpierw odejmuje ozdoby (dalekich kibiców i odbicia lamp), potem rozmycie, a dopiero na końcu ostrość. Gdy znów jest płynnie, wszystko wraca po kolei.
- Zjazd zaplanowany na dalsze okrążenie kierowca tylko przyjmuje, a inżynier zapowiada go okrążenie wcześniej.
- Pilne ostrzeżenie przerywa radę inżyniera, a rada o ataku przepada, gdy pojawi się żółta flaga albo neutralizacja. Nie wraca po wznowieniu.
- Blask reflektora nie zasłania już bolidów, gdy lampa wypada na jezdni przy oglądanym aucie. Odbicia lamp na mokrej nawrotce w Monako są słabsze i nie zlewają się w białą plamę.
- Mechanicy mają pełniejsze sylwetki, stoją na pochyłej alei całymi stopami, a zdejmowane koło nie przeskakuje przy piaście.
- Odłamki lecą z tej części i tej strony auta, która ucierpiała, toczą się po pochyleniu drogi i wyglądają jak kawałki nadwozia. Klapa tylnego skrzydła opada razem z nim.
- Nowe przednie skrzydło nie ma już rys po starym, a przy przechylonym kole nie ma jasnej plamy na asfalcie.
- W Monako plac przed garażami jest równy. Wcześniej auto i mechanicy stali jednym bokiem w ziemi.
- Stary owal na Monzy leży na ziemi i ma pochylone łuki, a nad tor przechodzi tylko raz, jako wiadukt z podporami. Wcześniej jego koniec wisiał w powietrzu.
- Na Monzy trzy budki sędziów stały na skraju alei serwisowej, a jedna w schodach kładki. Mają nowe miejsca.
- Dane toru wczytują się dopiero po jego wybraniu.
- Koła i podłoga bolidu mają cień styku z asfaltem, liczony z kształtu auta. Na sucho zostaje ostry także przy dużej prędkości, gdy asfalt się rozmywa, a mgła i dym go zasłaniają.
- Trawa i asfalt ciemnieją lekko tuż przy bandach i garażach.
- Cienie są miękkie pod chmurami i pod wieloma lampami, a ostre w pełnym słońcu.
- Bolid pracuje na zawieszeniu: koło wspina się na tarkę, nadwozie nadąża za nim chwilę później, przy hamowaniu nos siada, a w zakręcie auto lekko się przechyla. To tylko obraz, jazda się nie zmienia.
- Na jezdni widać przebieg wyścigu: guma na linii jazdy ciemnieje z każdym okrążeniem, obok zbierają się kulki gumy, a auto wracające z pobocza wnosi ziemię. Ślady poślizgu zostawiają tylko koła, które naprawdę się ślizgają. Przyczepność się nie zmienia.
- Dym spod opon jest gęstszy i postrzępiony, a w nocy nie świeci. Iskry są krótkimi smugami i lecą też spod podłogi, gdy auto szybko wjeżdża w zagłębienie drogi albo na wysoką tarkę. W ulewie widać krople rozbijające się o asfalt i odrywające się od kół.
- W garażu, podczas filmowego postoju i po dużym przybliżeniu bolid ma dokładniejszą bryłę: gładsze skrzydła, lusterka, zawieszenie i boki oraz felgi z prawdziwymi szprychami. Mechanicy trzymają równie dokładne koła.
- Czystsze barwy drużyn: żółty nie blednie w słońcu, a czerwony nie wpada w róż w nocy. W czarnych bolidach widać kształt także po zmroku.
- Tablice 150, 100 i 50 są większe i zostają ostre przy pełnej prędkości, a czerwone pola pod liczbą odliczają do zakrętu. Wcześniej rozmycie ruchu zjadało cyfry.
- POMIAR i DRS da się rozróżnić z daleka: pomiar jest czarny i ma tarczę stopera, a strefa DRS jest zielona ze strzałkami. Gdy DRS jest wyłączony, tablice są szare i przekreślone.
- Tabliczki sektorów mają barwy z minimapy. Znaki, panele i ekrany mają ramy, nogi, podstawy albo uchwyty na bandzie.
- Panele LED mają daszki i moduły diod widoczne z bliska, a z daleka czysty sygnał. W nocy świecą spokojniej.
- Telebimy pokazują jedną dużą informację naraz. Czerwona flaga, samochód bezpieczeństwa i żółta flaga zajmują cały ekran i mają pierwszeństwo.
- Bandy mają spoiny, opony, uchwyty i słupy siatek, a tarki żebra, spoiny i wytartą farbę.
- W Monako i na Spielbergu znaki i ekrany, które chowały się za budynkiem, budką albo poza kadrem, stoją w widocznych miejscach.
- W Monako tablice i panele przy samych domach nie wchodzą już w ściany, między innymi przed Sainte-Dévote i Mirabeau, a budki sędziów stoją w lukach między budynkami.
- Historia radia przewija się kółkiem myszy w swoim panelu i nie zasłania „Boksów” ani „Strategii”, także w niskim oknie.

### Naprawione

- Opona, która pękła już w alei serwisowej, nie obraca auta po wyjeździe na nowych oponach.
- Kierowca rzadziej najeżdża na auto, które przed szykaną hamuje wcześniej niż zwykle, bo zostawia większy zapas na reakcję.
- Za ominięcie auta, które samo wywołało żółtą flagę, nie trzeba już oddawać pozycji.
- Nocą na linii startu Monzy światło reflektorów nie urywa się już równą krawędzią w poprzek toru i trawy. Maszty stoją teraz co równą część okrążenia na każdym torze.
- Maszt oświetlenia, który z kamery wypada przy tabliczce, nie ma już dziury w środku.

## 0.4.8, 29 grudnia 2026

### Dodane

- Zgłaszanie błędu klawiszem F8: obraz, opis i cały wyścig w jednym pliku na komputerze gracza. Nic nie jest wysyłane.
- Porównywanie zdjęć gry z zatwierdzonymi wzorcami (`npm run auto -- obraz`).
- Publiczne repozytorium z gałęziami `main` i `develop` oraz sprawdzaniem każdej zmiany w GitHub Actions.
- `npm run skan`: strażnik, który nie wpuszcza do repozytorium haseł, kluczy, prywatnych adresów i danych osobowych.
- Folder `prywatne` na własne nazwy kierowców i kwestie radiowe z imieniem. Git go nie wysyła.
- Baner gry i polecenie `npm run grafika`, które robi go z prawdziwej gry.

### Zmienione

- Domyślne nazwy bolidów #17 i #24 to Gracz i Lemar. Wyniki wyścigów się nie zmieniają.
- Tylne światła migają przy odzysku energii, w ulewie, w alei i podczas neutralizacji.
- Gra sama przywraca ostrość obrazu, gdy komputer przestaje być zajęty.

### Naprawione

- Pierwszy zjazd do boksów, wypadek i wyjazd Safety Cara nie zatrzymują już obrazu, a tory wczytują się szybciej.
- Poszarpane brzegi kałuż na starcie Monzy.
- Pamięć karty graficznej nie rośnie przy zmianach toru.

## 0.4.7, 29 grudnia 2026

- Nowe menu: szybki wyścig, gra ze znajomymi, garaż, sezon i ustawienia.
- Trzeci tor: Spielberg, z bandami, aleją serwisową, znakami i telebimami.
- Dowolna liczba okrążeń, od 1 do pełnego Grand Prix.
- Inteligentny kierowca: pamięta rywala, przewiduje, planuje wyjście z zakrętu i mówi przez radio, co robi. Do wyboru równe szanse albo różne charaktery.
- Rozmycie otoczenia przy dużej prędkości, z wyłącznikiem.
- Własny dźwięk silnika Safety Cara.
- Protokół sieci 14, model jazdy 16: wszyscy w pokoju muszą mieć tę samą wersję.

## 0.4.6, 29 grudnia 2026

- Noc i ulewa: opony deszczowe, wyłączony DRS, mgła wodna i mrugające światła.
- Bandy stoją w symulacji dokładnie tam, gdzie je widać, a auta się od nich odbijają.
- Scenariusz „Wypadek w połowie”.
- Przejazd karny szybkim pasem alei.
- Kierowca komputera nie zna już ukrytego tempa rywala.

## 0.4.5, 29 grudnia 2026

- Uszkodzenia konkretnych części auta, widoczne na bolidzie i odczuwalne w jeździe.
- Wymiana przedniego skrzydła w boksie i rada, czy się opłaca.

## 0.4.4, 29 grudnia 2026

- Bateria ładowana hamowaniem i jeden przycisk Boost.
- Przejazd karny i Stop & Go, kary odbywane na postoju.

## 0.4.3, 29 grudnia 2026

- Zablokowane koło naprawdę wydłuża hamowanie i psuje skręt.
- Nowe tory jazdy: późny szczyt, długi łuk po zewnętrznej, wczesne odsunięcie i proste wyjście.

## 0.4.2, 29 grudnia 2026

- Inżynier uprzedza o ostatnim bezpiecznym zjeździe i podaje powód każdej rady.
- Szybszy zjazd Safety Cara w Monako, auto zatrzymane za wrakiem samo go omija.

## 0.4.1, 29 grudnia 2026

- Żółta flaga, VSC i Safety Car po wypadku, bez udziału gracza.
- Postój nie jest obowiązkowy, decydują same opony.

## 0.4.0, 28 grudnia 2026

- Zużycie i temperatura opon, trzy mieszanki i pęknięta opona.
- Aleja serwisowa z pracą mechaników.
- Nowa minimapa i otoczenie torów.

## 0.3.3, 28 grudnia 2026

- Kierowca nie hamuje na zapas za zwalniającym rywalem.

## 0.3.2, 28 grudnia 2026

- Jazda i obrona środkiem toru, nurkowanie po wewnętrznej i kontra w szykanie.
- Silniki V10 i V6 do wyboru oraz głosy w radiu.

## 0.3.1, 28 grudnia 2026

- Tor Monako, nowy model bolidu i własne malowanie.

## 0.3.0, 28 grudnia 2026

- Zderzenia, DRS, sędziowie i kary, tablice przy torze.

## 0.2.1, 28 grudnia 2026

- Wyścig w 2 do 4 osób przez sieć i dźwięk.

## 0.2.0, 28 grudnia 2026

- Jazda obok siebie, wyprzedzanie i obrona.

## 0.1.1, 28 grudnia 2026

- Pierwszy grywalny wyścig: Monza, czterech kierowców i trzy tempa jazdy.
