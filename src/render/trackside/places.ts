/**
 * Co i gdzie stoi przy torze. Same dane, bez grafiki. Położenia paneli i posterunków Monzy, Monako, Spielbergu i Spa odczytaliśmy
 * z map toru FIA na sezon 2025 i przenieśliśmy na nitkę z gry (dokładność około 5-10 m). Nowy tor działa od razu
 * z rozmieszczeniem automatycznym, a po odczytaniu jego mapy wystarczy dopisać plan.
 */
import { mod, type Track } from '../../sim/track.ts';
import { heavyZones, zonesOf } from '../scene/boards.ts';

export type Side = -1 | 1;

/** Miejsce obiektu: metry od linii startu i strona toru (1 = prawa). Reszta to ręczne poprawki. */
export interface Place {
  readonly s: number;
  readonly side: Side;
  /** Odległość środka obiektu od osi toru; bez niej obiekt sam szuka miejsca między jezdnią a bandą. */
  readonly away?: number;
  /** O ile metrów przysunąć tablicę na bandzie w stronę toru, gdy tuż za bandą stoi dom. */
  readonly inset?: number;
  /** O ile metrów wyżej niż zwykle. */
  readonly up?: number;
}

/** Telebim: środek ekranu, szerokość w metrach i to, czy obok stoi wieża z klasyfikacją. */
export interface ScreenPlace extends Place {
  readonly width: number;
}

/** Droga awaryjna albo pole wyłączone z jazdy, malowane na poboczu wzdłuż toru. */
export interface EscapeRoad {
  readonly kind: 'road' | 'hatch';
  /** Metry od linii startu i odległość środka pasa od osi toru, ze znakiem strony. */
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly width: number;
  /** Miejsca strzałek, które pokazują powrót na tor. */
  readonly arrows: readonly number[];
  /** Słupki po zewnętrznej, poza zasięgiem aut w wyścigu. */
  readonly bollards: boolean;
}

/**
 * Dojazd służb do rozbitego auta. Cały wpis jest nieobowiązkowy: bez niego program sam sprawdza, ile jest miejsca za bandą,
 * i bierze najbliższą bramę albo wóz techniczny. Zasady są w src/render/rescue/plan.ts.
 */
export interface RescueAccess {
  /** Punkty dojazdu: z tej strony wyjeżdża wóz z dźwigiem. Bez listy są nimi `gates` i `vehicles`. */
  readonly access?: readonly Place[];
  /**
   * Odcinki poprawione ręcznie (od, do i strona): "dzwig" to przeniesienie auta nad bandą, "oslona" to parawan tam, gdzie
   * wóz nie ma jak stanąć. away: odległość środka wozu od osi toru.
   */
  readonly spots?: ReadonlyArray<{
    readonly from: number;
    readonly to: number;
    readonly side: Side;
    readonly how: 'dzwig' | 'oslona';
    readonly away?: number;
  }>;
}

export interface TrackPlan {
  /** Panele świetlne według numerów z mapy. */
  readonly lights: readonly Place[];
  /** Posterunki sędziów: nazwa z mapy i miejsce. */
  readonly posts: ReadonlyArray<Place & { readonly name: string }>;
  readonly screens: readonly ScreenPlace[];
  /** Kamery telewizyjne na rusztowaniach albo podestach. */
  readonly cameras: readonly Place[];
  readonly photographers: readonly Place[];
  readonly vehicles: readonly Place[];
  /** Bramy serwisowe w ogrodzeniu. */
  readonly gates: readonly Place[];
  readonly clocks: readonly Place[];
  readonly towers: readonly Place[];
  readonly escapes: readonly EscapeRoad[];
  /** Odcinki siatki ochronnej nad bandą: od, do, strona. */
  readonly fences: ReadonlyArray<readonly [number, number, Side]>;
  /** Tunel: od, do. Lampy wiszą na obu ścianach. */
  readonly tunnel: readonly [number, number] | null;
  /** Zakręty z dodatkową tablicą 200, licząc od 0 w kolejności mocnych hamowań. */
  readonly far: readonly number[];
  /** Pojedyncze obiekty wyłączone po nazwie, na przykład "tablica-100-parabolica" albo "panel-7". */
  readonly off: readonly string[];
  /**
   * Ręczne poprawki pojedynczych obiektów po nazwie. Nazwy wypisuje `npm run otoczenie -- <tor>`. Tablicy z odległością
   * nie wolno przesuwać wzdłuż toru, bo zostałaby przy niej nieprawdziwa liczba: takie `s` jest pomijane i zgłaszane.
   */
  readonly fix: Readonly<Record<string, Partial<Place>>>;
  /**
   * Widownia pojedynczych trybun po nazwie: 0 to pusta, 1 to pełna. Nazwy wypisuje `npm run miejsca -- <tor>`.
   * Bez wpisu trybuna jest prawie pełna.
   */
  readonly crowd?: Readonly<Record<string, number>>;
  readonly rescue?: RescueAccess;
  /** Plan ułożony z samych danych toru: strony i odstępy dobiera program, a nie człowiek. */
  readonly automatic?: boolean;
}

const list = (text: string): Place[] =>
  text
    .trim()
    .split(/\s+/)
    .map((x) => ({ s: parseFloat(x), side: x.endsWith('P') ? 1 : -1 }));
const posts = (text: string): Array<Place & { name: string }> =>
  text
    .trim()
    .split(/\s*,\s*/)
    .map((x) => {
      const [name, at] = x.split(' ') as [string, string];
      return { name, ...list(at)[0]! };
    });

const MONZA: TrackPlan = {
  lights: [
    ...list('5463L 160L 468L 768P 1033L 1263L 1653P 2068L 2498L 2795P 3110P 3225L 3488P 4125P 4680L 4995L 5165L'),
    // na mapie przerwa na prostych przekracza 500 m, a panel ma być widać przed każdym zagrożeniem
    ...list('3800L 4400P'),
  ],
  posts: posts(
    `M0 0P, M0.1 125L, M0.2 245L, M0.3 263P, M0.4 365L, M0.5 508P, M1 615L, M2 685P, M2.1 778L, M2.2 830P, M2.3 973P,
    M2.4 1053L, M3 1308L, M3.1 1328P, M3.2 1528P, M3.3 1730P, M3.4 1743L, M4 1843P, M5 1870L, M5.1 2135P, M5.2 2195L,
    M6.1 2243P, M6 2290L, M6.2 2400P, M7 2578L, M7.1 2648P, M7.2 2738P, M7.3 2825L, M7.4 3050P, M7.5 3190P, M7.6 3273L,
    M7.7 3330L, M8.1 3525P, M8 3653P, M8.2 3690L, M9 3775L, M10.1 3878L, M10 3888P, M10.2 4090P, M10.3 4268P,
    M10.4 4418P, M10.5 4605P, M11.1 4783P, M11 4858L, M11.3 4908P, M11.2 4920L, M11.4 5028L, M11.5 5093L, M11.7 5198L,
    M11.6 5260P, M11.8 5275L, M12.1 5388P, M12 5483P, M12.2 5545L, M12.3 5648L`,
  ),
  screens: [
    // prosta startowa: jeden ekran tuż przed bramą mety, w kadrze stojących na polach
    { s: 5787, side: -1, width: 8 },
    { s: 5652, side: -1, width: 8 },
    { s: 5240, side: -1, width: 9 },
    { s: 420, side: -1, width: 9 },
    { s: 655, side: -1, width: 7 },
    { s: 1690, side: -1, width: 8 },
    { s: 2075, side: -1, width: 8 },
    { s: 3440, side: -1, width: 9 },
    { s: 3912, side: -1, width: 8 },
    { s: 4615, side: -1, width: 9 },
  ],
  cameras: list('45L 530L 700P 1700L 1880L 2150L 2590L 3505L 3700L 3940L 4745L 4900L 5290L'),
  photographers: list('545L 640L 1770P 2215L 2560L 3570L 3625L 4815L 4870L'),
  vehicles: list('655L 1860L 2620L 3885L 4960L'),
  gates: list('900L 1400P 2700L 3150P 4050L 4500L'),
  clocks: list('5662L 5000L'),
  towers: [{ s: 14, side: -1 }],
  escapes: [
    {
      // pierwsza szykana: objazd po zewnętrznej, między jezdnią a bandą z gry
      kind: 'road',
      points: [
        [578, -8.6],
        [592, -11],
        [606, -14.2],
        [622, -15.6],
        [636, -13.4],
        [650, -9.8],
        [664, -8.9],
      ],
      width: 4.2,
      arrows: [594, 612, 632, 648],
      bollards: true,
    },
    {
      kind: 'road',
      points: [
        [1796, 8.6],
        [1812, 10.6],
        [1826, 14],
        [1842, 16],
        [1858, 15],
        [1874, 11.6],
        [1890, 9],
      ],
      width: 4.2,
      arrows: [1812, 1832, 1852, 1872],
      bollards: true,
    },
  ],
  fences: [
    [5300, 5790, -1],
    [0, 480, -1],
    [860, 1240, -1],
    [1950, 2090, -1],
    [2090, 2130, 1],
    [3380, 3500, -1],
    [4560, 4740, -1],
    [5120, 5230, 1],
  ],
  tunnel: null,
  far: [0],
  off: [],
  fix: {
    // po prawej tuż za murem biegnie jeszcze aleja, więc sędziowie stoją po drugiej stronie toru
    'posterunek-M0.3': { s: 300, side: -1 },
    'posterunek-M0': { s: 36, side: -1 },
    'posterunek-M12': { side: -1 },
    'posterunek-M12.1': { side: -1 },
    // na 4418. metrze stoi noga kładki ze schodami
    'posterunek-M10.4': { s: 4386 },
  },
};

const MONACO: TrackPlan = {
  lights: [
    ...list(
      '3276L 126L 416P 575L 753P 896L 1077L 1137L 1236P 1384L 1493L 1721L 1976L 2221L 2484P 2662L 2845L 2954L 3135L',
    ),
    // w tunelu mapa ma jeden panel, a wyjście z niego jest ślepe
    ...list('1860L'),
  ],
  posts: posts(
    `21B 15L, 21A 37P, 21C 141L, 1B 223P, 2A 374P, 2B 428L, 2C 542P, 2D 624L, 3A 703P, 3B 760P, 3C 795L, 4A 889L,
    4B 924P, 5 1117L, 6 1251P, 7 1357L, 8B 1394P, 8A 1404L, 9A 1464L, 9B 1704L, 9C 1892L, 9D 2011L, 10 2090L,
    11A 2152P, 11C 2184L, 11B 2197P, 12A 2385L, 12B 2402P, 13B 2514P, 13A 2533L, 14 2556L, 15A 2675L, 15B 2689P,
    16 2719P, 17 2841P, 18 2883L, 19A 2947P, 19B 2979L, 20A 3088L, 20B 3217L`,
  ),
  screens: [
    // jedyna przerwa w zabudowie przed metą: gdzie indziej ekran wchodził w ścianę domu
    { s: 3263, side: -1, width: 7 },
    { s: 205, side: -1, width: 8 },
    { s: 925, side: -1, width: 8 },
    { s: 1170, side: -1, width: 7 },
    { s: 2150, side: -1, width: 9 },
    { s: 2300, side: -1, width: 8 },
    { s: 2600, side: -1, width: 8 },
    { s: 2965, side: -1, width: 8 },
  ],
  cameras: list('60L 230L 880L 1100L 1290L 1470L 1955L 2110L 2370L 2570L 2720P 2860L 3000L'),
  photographers: list('185L 700L 1260P 2035L 2325L 2540L 2925L'),
  vehicles: list('245L 2085L 2750L'),
  gates: list('330L 860L 1560L 2430L 3100L'),
  clocks: list('3205L'),
  towers: [{ s: 3240, side: -1 }],
  // drogi na wprost są w grze zamknięte bandami, więc zostają pola wyłączone i strzałki powrotu na tor
  escapes: [
    {
      kind: 'hatch',
      points: [
        [186, -7.6],
        [200, -8.4],
        [214, -7.8],
      ],
      width: 3.4,
      arrows: [207],
      bollards: false,
    },
    {
      kind: 'hatch',
      points: [
        [1984, -7.8],
        [2010, -8.2],
        [2048, -8],
      ],
      width: 3.6,
      arrows: [],
      bollards: false,
    },
    {
      kind: 'hatch',
      points: [
        [2088, 7],
        [2098, 7.8],
        [2108, 7.2],
      ],
      width: 2.6,
      arrows: [2100],
      bollards: false,
    },
  ],
  fences: [],
  tunnel: [1457, 1875],
  far: [],
  off: [],
  fix: {
    // mur stoi tu tuż przy jezdni
    'meta-prawa': { inset: -0.35 },
    // po prawej stoi ściana wyjazdu z tunelu, która zasłaniała cyfry
    'tablica-150-nouvelle-chicane': { side: -1 },
    'tablica-100-nouvelle-chicane': { side: -1 },
    'tablica-50-nouvelle-chicane': { side: -1 },
    // budki sędziów stały dokładnie przed tablicami i zasłaniały pierwszą cyfrę
    'posterunek-21C': { s: 156 },
    'posterunek-9D': { s: 2026 },
    'posterunek-11C': { s: 2173 },
    // w tym miejscu z mapy kończy się w grze wyjazd z alei
    'posterunek-1B': { s: 278 },
    // przed Tabac po prawej biegnie wyżej położona droga, która zasłaniała ostatnią tablicę
    'tablica-150-tabac': { side: -1 },
    'tablica-100-tabac': { side: -1 },
    'tablica-50-tabac': { side: -1 },
  },
};

/** Panele i posterunki z mapy FIA na sezon 2025, telebimy i reszta rozstawione po naszemu między trybunami. */
const SPIELBERG: TrackPlan = {
  lights: list('4134P 202L 429L 679L 999P 1161L 1348L 1673P 1947L 2202L 2419P 2764P 3091P 3305L 3503L 3792L'),
  posts: posts(
    `M0 4182P, M1 185L, M2 282L, M4 300P, M3 322L, M5 389L, M6 694P, M7 974P, M8 1238L, M10 1288L, M9 1301P, M10A 1465L,
    M11 1630P, M12 1777P, M13 2047L, M14 2132P, M14A 2229L, M15 2304P, M15A 2399L, M16 2541P, M17 2659P, M17A 2796P,
    M18 2918P, M19 2966L, M20 3016P, M21 3146L, M21B 3353P, M22 3418L, M23 3622L, M24 3750P, M25 3867L, M26 3989P,
    M27 4029L`,
  ),
  screens: [
    { s: 4286, side: -1, width: 8 },
    { s: 405, side: -1, width: 8 },
    { s: 650, side: -1, width: 8 },
    { s: 1100, side: -1, width: 9 },
    { s: 1420, side: -1, width: 8 },
    { s: 1890, side: -1, width: 9 },
    // w szerokim żwirze banda stoi ponad 30 m od jezdni i kamera wyścigu nie widziała ekranu, więc stoi obok
    { s: 2435, side: -1, width: 8 },
    { s: 2712, side: -1, width: 8 },
    { s: 3460, side: -1, width: 9 },
    { s: 2950, side: -1, width: 8 },
    { s: 3982, side: -1, width: 8 },
  ],
  cameras: list('40L 345L 860L 1262L 1560L 2085L 2280L 2590P 2890P 3130L 3640L 3850L 4055L'),
  photographers: list('305L 1250L 2065L 2620P 2935P 3610L 3835L'),
  vehicles: list('405L 1330L 2150L 2745L 3180L 3690L'),
  gates: list('560L 1010L 1700P 2360P 3280L 4010L'),
  clocks: list('4240L 3990L'),
  towers: [{ s: 24, side: -1 }],
  escapes: [],
  fences: [
    [4080, 4274, -1],
    [34, 160, -1],
    [440, 640, -1],
    [662, 840, -1],
    [1275, 1322, -1],
    [2450, 2735, -1],
    [3715, 3870, -1],
  ],
  tunnel: null,
  far: [],
  off: [],
  fix: {
    // po prawej biegnie aleja, a między nią i torem nie ma miejsca
    'panel-1': { s: 4134, side: -1 },
    'posterunek-M0': { s: 4182, side: -1 },
    'drs-pomiar-3': { side: -1 },
    // za bandą stoi tu trybuna
    'posterunek-M2': { s: 262 },
    // przy wjeździe i wyjeździe sędziowie stoją za aleją
    'posterunek-M4': { away: 20.5 },
    'posterunek-M24': { away: 21 },
    'posterunek-M26': { away: 23 },
  },
};

/**
 * Panele i posterunki z mapy FIA na sezon 2025. Telebimy, kamery i wozy rozstawiamy po naszemu: tam, gdzie auto hamuje,
 * a las odsuwa się od bandy. Drogi awaryjne w Les Combes i na Bus Stop są w grze zamknięte bandami, więc ich nie malujemy.
 */
const SPA: TrackPlan = {
  lights: list(
    `6829P 118P 517L 810L 1090L 1497L 2147L 2508L 2743L 3031L 3499P 3844P 4217L 4589P 4709L 4964L 5346L 5616L 6075P
    6382L 6676P`,
  ),
  posts: posts(
    `M19C 134L, M1 262L, M1B 371L, M1C 716L, M2 887P, M3 1153L, M4 1273P, M4B 1528L, M4C 1816P, M5 2250L, M7 2482L,
    M7B 2608P, M8 2815L, M8B 2961L, M9 3126P, M9B 3398P, M10 3627P, M10B 3770P, M11 3935P, M12 4291P, M12B 4427L,
    M13 4573P, M14 4771L, M15 4991L, M15B 5135L, M15C 5394L, M16 5736P, M17 6113P, M18 6525L, M19 6658P, M19B 6769L`,
  ),
  screens: [
    { s: 6976, side: -1, width: 9 },
    { s: 405, side: -1, width: 8 },
    { s: 700, side: -1, width: 9 },
    { s: 1330, side: -1, width: 8 },
    { s: 2060, side: -1, width: 9 },
    { s: 2660, side: -1, width: 8 },
    { s: 3480, side: -1, width: 8 },
    { s: 4130, side: -1, width: 8 },
    { s: 4660, side: -1, width: 8 },
    { s: 5480, side: -1, width: 8 },
    { s: 6340, side: -1, width: 9 },
  ],
  cameras: list('60L 285L 850L 1230L 1950L 2330L 2560L 2930L 3200P 3700P 4350L 4830L 5060L 5900P 6600L'),
  photographers: list('255L 940L 2290L 2880L 3650P 4310P 4800L 5030L 6560L'),
  vehicles: list('310L 1020L 2420L 3000L 3990P 4610P 5180L 6630L'),
  gates: list('590L 1400L 1960P 2700P 3350P 4050P 5300P 6250P'),
  clocks: list('6900L 6395L'),
  towers: [{ s: 40, side: -1 }],
  escapes: [],
  fences: [
    [6780, 6980, -1],
    [30, 160, -1],
    [430, 690, -1],
    [1040, 1200, -1],
    [2130, 2240, -1],
    [2770, 2860, -1],
    [3600, 3760, 1],
    [4690, 4770, -1],
    [6440, 6560, -1],
  ],
  tunnel: null,
  far: [0, 2],
  off: [],
  fix: {
    // po prawej biegnie aleja, a między nią i torem nie ma miejsca
    'panel-1': { s: 6829, side: -1 },
    'panel-2': { s: 98, side: -1 },
    'panel-21': { s: 6674, side: -1 },
    'posterunek-M19': { side: -1 },
    // o kilka metrów dalej, żeby nie stały tuż przy tablicach odległości
    'panel-9': { s: 2755 },
    'posterunek-M18': { s: 6508 },
    // tuż obok stoi tablica 100, więc znak sektora wisi wyżej
    'sektor-2-lewa': { up: 1.6 },
  },
  // tor rallycrossowy: widać z niej własną arenę, a nie wyścig
  crowd: { 'trybuna-rx': 0 },
};

/** Panele i posterunki z mapy FIA na sezon 2025. Środek toru to kilka nitek obok siebie, więc duże ekrany stoją tylko na zewnątrz. */
const INTERLAGOS: TrackPlan = {
  lights: list(`28L 213L 500L 833P 1237L 1574P 1917L 2119L 2308L 2444P 2600L 2943P 3209P 3544P 3679P 3878L 4023P`),
  posts: posts(
    `M0.9 209P, M2 361P, M3 540L, M3.1 755P, M3.3 890L, M3.9 1241P, M4 1347L, M5 1565P, M6 2006L, M7 2136L, M8 2297L,
    M9 2454P, M14.5 2629L, M10 2749L, M11 2907P, M12 3221P, M13.5 3499P, M14 3659P, M15 3984P`,
  ),
  screens: [
    { s: 340, side: -1, width: 8 },
    { s: 820, side: -1, width: 8 },
    { s: 1100, side: -1, width: 8 },
    { s: 1480, side: -1, width: 8 },
    { s: 1840, side: -1, width: 8 },
    { s: 2360, side: -1, width: 8 },
    { s: 3080, side: -1, width: 8 },
    { s: 3420, side: -1, width: 8 },
    { s: 3700, side: -1, width: 8 },
  ],
  cameras: list('60P 285P 470P 770P 1210P 1440P 1820P 2090P 2340L 2490P 2730L 2960P 3235P 3570P 3940P'),
  photographers: list('255P 420P 1360P 1980L 2310L 2720L 3240P'),
  vehicles: list('390P 720P 1420P 2160P 2480P 2990P 3330P 3820P'),
  gates: list('600P 1190P 1660P 2220P 3100P 3450P 3700P'),
  clocks: list('4270P 3780P'),
  towers: [{ s: 15, side: 1 }],
  escapes: [],
  fences: [
    [4170, 4285, 1],
    [5, 240, 1],
    [3980, 4120, 1],
    [840, 1160, 1],
  ],
  tunnel: null,
  far: [],
  off: [],
  fix: {
    // po lewej biegnie aleja, a między nią i torem nie ma miejsca
    'panel-1': { s: 28, side: 1 },
    'panel-2': { s: 213, side: 1 },
    'panel-16': { s: 3878, side: 1 },
    'posterunek-M3': { side: 1 },
    'posterunek-M3.3': { side: 1 },
  },
};

/**
 * Tor Poznań nie ma mapy FIA z wyścigu, więc panele, ekrany i kamery to oprawa dodana na zmyślone Grand Prix. Prawdziwe
 * jest sześć wież porządkowych z OpenStreetMap: tam stoją posterunki W1-W6, a pozostałe wypełniają przerwy między nimi.
 */
const POZNAN = (track: Track): TrackPlan => ({
  ...automaticPlan(track),
  lights: list(
    `127L 382L 600L 860L 1060P 1190P 1440P 1640P 1890L 2150L 2380L 2620L 2790P 2960P 3140L 3380L 3640L 3830L`,
  ),
  posts: [
    ...posts(
      `1 90L, 2 300L, 3 500L, W1 716L, 4 960P, 5 1160P, 6 1420P, 7 1660P, W2 1901L, 8 2110L, W3 2279P, W4 2559L`,
    ),
    ...posts(`9 2760P, 10 2972P, W5 3176L, 11 3400L, 12 3620L, W6 3904L`),
  ],
  // wewnątrz pętli kilka nitek biegnie obok siebie, więc duże ekrany stoją tylko tam, gdzie za nimi jest las
  screens: [
    { s: 3985, side: -1, width: 9 },
    { s: 230, side: -1, width: 8 },
    { s: 820, side: -1, width: 8 },
    { s: 1800, side: -1, width: 8 },
    { s: 2510, side: -1, width: 8 },
    { s: 3300, side: -1, width: 8 },
    { s: 3590, side: -1, width: 8 },
  ],
  // na początku ogranicznika aleja biegnie tuż przy jezdni i lewy znak stałby na asfalcie; prawy zostaje
  off: ['limit-start-lewy'],
});

/** Plany z map torów. Zamiast gotowego planu może stać funkcja, która bierze automatyczny i zmienia tylko to, co znamy. */
const PLANS: Readonly<Record<string, TrackPlan | ((track: Track) => TrackPlan)>> = {
  monza: MONZA,
  monaco: MONACO,
  spielberg: SPIELBERG,
  spa: SPA,
  interlagos: INTERLAGOS,
  poznan: POZNAN,
};

/** Najkrótsze hamowanie (m), przed którym staje jeszcze tablica 200. */
const LONG_BRAKING = 110;

/**
 * Nowy tor bez własnego planu: wszystko wynika z długości, zakrętów i hamowań. Program nie wymyśla dróg awaryjnych,
 * tunelu ani niczego, czego nie ma w danych; to dopisuje autor toru. Strony i odstępy dobiera objects.ts.
 */
export function automaticPlan(track: Track): TrackPlan {
  const { length } = track;
  const n = Math.max(4, Math.round(length / 250));
  const each = length / n;
  const zones = zonesOf(track);
  const heavy = heavyZones(track);
  const at = (s: number, side: number): Place => ({ s: mod(s, length), side: side as Side });
  const around = (m: number, side: (inside: number) => number, list = zones): Place[] =>
    list.map((z) => at(z.turnIn + m, side(z.inside)));
  // siatka stoi tam, gdzie auto może wypaść najszybciej: po zewnętrznej mocnych hamowań i wzdłuż prostej startowej
  const guard = (from: number, to: number, side: number): Array<readonly [number, number, Side]> => {
    const a = mod(from, length);
    const b = a + (to - from);
    return b <= length
      ? [[a, b, side as Side]]
      : [
          [a, length, side as Side],
          [0, b - length, side as Side],
        ];
  };
  return {
    lights: Array.from({ length: n }, (_, k) => at((k + 0.5) * each, k % 2 ? 1 : -1)),
    posts: Array.from({ length: n }, (_, k) => ({ name: `${k + 1}`, ...at(k * each + 60, k % 2 ? -1 : 1) })),
    screens: [at(-14, -1), ...around(-190, () => -1)].map((p, i) => ({ ...p, width: i ? 8 : 9 })),
    cameras: around(40, (inside) => -inside),
    photographers: around(15, (inside) => -inside),
    vehicles: around(
      55,
      (inside) => -inside,
      heavy.filter((_, i) => i % 2 === 0),
    ),
    gates: heavy.map((z) => at(z.exit + 120, z.inside)),
    clocks: [at(-130, -1)],
    towers: [{ s: 22, side: -1 }],
    escapes: [],
    fences: [...guard(-300, 60, -1), ...heavy.flatMap((z) => guard(z.turnIn - 60, z.apex + 40, -z.inside))],
    tunnel: null,
    far: heavy.flatMap((z, i) => (z.turnIn - z.brake >= LONG_BRAKING ? [i] : [])),
    off: [],
    fix: {},
    automatic: true,
  };
}

export function planFor(track: Track): TrackPlan {
  const own = PLANS[track.id] ?? automaticPlan;
  return typeof own === 'function' ? own(track) : own;
}
