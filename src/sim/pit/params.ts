/** Wymiary alei, zasady ruchu w niej i czasy pracy mechaników. Metry, sekundy, m/s i m/s². */
export const PIT = {
  /** Środek stanowiska leży tyle metrów od osi szybkiego pasa, a auto drugie w kolejce czeka w połowie drogi. */
  stall: 5.4,
  queueSide: 3.4,
  /** ...i tyle metrów za stanowiskiem. */
  queueBack: 7.6,
  /** Zjazd do kolejki jest krótszy niż na stanowisko, żeby minąć auto stojące na poprzednim. */
  queueTurn: 14,
  /** Połowa szerokości szybkiego pasa i całej alei od strony garaży, licząc od osi pasa. */
  fastLane: 2.4,
  garages: 9.6,
  /** Droga zjazdu na stanowisko: zaczyna się tyle metrów przed nim i kończy tyle przed nim. */
  turnIn: 20,
  straighten: 2,
  /** Wyjazd ze stanowiska: pierwsze metry na wprost i miejsce, w którym auto jest już na szybkim pasie. */
  pullOut: 1.2,
  merged: 19,
  /** Najmniejsza odległość środków aut jadących aleją i opóźnienie, z jakim wolno ją zmniejszać. */
  gap: 7.6,
  closing: 7,
  /** Zapas za autem wyjeżdżającym ze stanowiska, ponad długość auta. */
  releaseMargin: 3,
  /** Rozpędzanie się z miejsca w alei i zatrzymanie na stanowisku. */
  launch: 10,
  stopping: 11.5,
  /** Udział siły hamowania i przyczepności bocznej na dojeździe i wyjeździe z alei. */
  brake: 0.72,
  lateral: 0.78,
  /** Kierowca trzyma ogranicznik o tyle poniżej limitu (m/s). */
  underLimit: 0.05,
  /** Auto przechodzi z toru do alei i z powrotem, gdy jest tyle metrów od krawędzi jezdni. */
  edge: 1.45,
  /** Do takiej odległości środka auta od krawędzi jezdni widzą je i uwzględniają jadący po torze. */
  visible: 1.6,
  /** Największa różnica położenia w bok, przy której kierowca jeszcze zmieści się we wjeździe. */
  miss: 1.6,
  /** Na takiej drodze wyrównuje do osi alei. */
  settle: 35,
  /** Ostatnia chwila na odwołanie: tyle sekund przed wjazdem. */
  commitTime: 1.2,
  /** Ostatnia chwila na wezwanie: początek ostatniego hamowania przed wjazdem, ale nie dalej niż tyle metrów. */
  decideMost: 500,
  decideLeast: 300,
  /** Auto wolniejsze od tylu m/s zdąży do alei, jeśli do wjazdu zostało mu więcej niż tyle metrów. */
  slow: 45,
  slowNeeds: 150,
  /** Od szczytu ostatniego zakrętu, najdalej tyle metrów przed wjazdem, kierowca trzyma się strony alei. */
  lineMost: 420,
  /** Udział przyczepności bocznej, z którym kierowca wchodzi w ostatni zakręt przed wjazdem: reszta to zapas na poprawkę. */
  approachGrip: 0.93,
  /** Na takiej drodze, nie krótszej, liczy powrót na oś wjazdu, ale nigdy nie zwalnia bardziej niż do tej części zwykłej prędkości. */
  lineUp: 30,
  approachLeast: 0.8,
  /** Tyle metrów przed ostatnim hamowaniem kończy walkę, jeśli wjazd leży w samym zakręcie. */
  calm: 350,
  /** Wpuszcza przed siebie auto od strony alei, które jest obok albo będzie obok w tyle sekund. */
  yieldTime: 0.7,
  /** Po straconym zjeździe opony mają dotrwać do następnego z takim zapasem (w okrążeniach). */
  tyreReserve: 0.15,
  /** Auto na wyjeździe zwalnia za autem z toru, które zajmuje jego miejsce, o tyle względem niego. */
  yieldSpeed: 7,
  /** Światło na końcu alei stoi tyle metrów za końcem ogranicznika. */
  light: 3,
} as const;

/** Praca mechaników w krokach symulacji (1/60 s): [najkrócej, najdłużej]. */
export const CREW = {
  /** Od zatrzymania do pierwszego ruchu, gdy nie ma kary. */
  reaction: 5,
  frontJack: [13, 17],
  rearJack: [15, 20],
  /** Klucz przy odkręcaniu, zdjęcie koła, założenie koła, klucz przy dokręcaniu. */
  gunOff: [19, 26],
  off: [24, 31],
  on: [26, 42],
  gunOn: [24, 48],
  /** Przednie skrzydło: zdjęcie starego i założenie nowego. Zaczyna się, gdy przód jest w górze. */
  noseOff: [150, 180],
  noseOn: [200, 250],
  /** Od ostatniego potwierdzenia do opuszczenia auta, opuszczanie i sygnał gotowości. */
  confirm: 4,
  down: 13,
  ready: 4,
  /** Poprawka dokręcania: przerwa i drugi klucz. */
  retryPause: [14, 24],
  retryGun: [45, 75],
  /** Szansa na poprawkę w jednym postoju, gdy gospodarz włączył błędy mechaników. */
  retryChance: 0.07,
} as const;
