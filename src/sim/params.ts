/**
 * Wszystkie parametry osiągów i zasad ruchu w jednym miejscu.
 *
 * To przybliżenie dobrane pod czytelną rozgrywkę, a nie model prawdziwego bolidu.
 * Jednostki: metry, sekundy, m/s, m/s². Przyspieszenia zakładają masę 1 (siła na kilogram).
 */

/**
 * Wersja modelu jazdy. Zwiększ ją przy każdej zmianie, która może zmienić przebieg wyścigu:
 * dzięki temu stary zapis nie zostanie po cichu odtworzony na innych zasadach.
 */
export const MODEL_VERSION = 28;
/** Starsze wersje, w których każdy ich wyścig jest bit w bit taki sam, więc ich zapisy i zgłoszenia nadal się odtwarzają. */
export const SAME_MODELS: readonly number[] = [];
export const knownModel = (model: number): boolean => model === MODEL_VERSION || SAME_MODELS.includes(model);

/** Krok symulacji: 60 obliczeń na sekundę, niezależnie od liczby klatek obrazu. */
export const STEPS_PER_SECOND = 60;
export const DT = 1 / STEPS_PER_SECOND;

export type Tempo = 'save' | 'normal' | 'attack';
export const TEMPOS: readonly Tempo[] = ['save', 'normal', 'attack'];

export const CAR = {
  /** Moc na kilogram (W/kg). */
  power: 900,
  /** Opór powietrza: a = drag * v². Z mocą daje prędkość maksymalną około 340 km/h. */
  drag: 0.00108,
  /** Opór toczenia. */
  rolling: 0.25,
  /** Przyczepność przy przyspieszaniu: stała + część rosnąca z dociskiem (v²). */
  traction: 9.5,
  tractionAero: 0.0036,
  /** Hamowanie: stała + docisk, do granicy maxBrake. */
  brake: 21,
  brakeAero: 0.0036,
  maxBrake: 50,
  /** Przyspieszenie boczne w zakręcie: stała + docisk. */
  lateral: 27,
  lateralAero: 0.0042,
  /** Szybkość narastania przyspieszenia i hamowania (m/s³): pedał nie działa skokowo. */
  throttleRate: 45,
  brakeRate: 220,
  /** O ile sekund wcześniej kierowca reaguje na profil prędkości przed sobą. */
  lookAhead: 0.12,
  /** Ile sekund przed sobą pilnuje granicy przyczepności i jak mocno na nią reaguje (1/s). */
  limitAhead: 0.035,
  limitGain: 35,
  /** Reakcja na zgaśnięcie świateł. */
  reaction: 0.22,
  length: 5.4,
  width: 2,
} as const;

/**
 * Energia odzyskiwana z hamulców. Moc w W/kg jak w CAR.power, zapas 0..1, pojemność w J/kg.
 * Uwaga: razem z base dobrane tak, żeby na samym automacie okrążenie było takie jak przed wprowadzeniem energii.
 */
export const ENERGY = {
  capacity: 2600,
  /** O ile mniejszą moc od typowej ma auto bez żadnego wsparcia. */
  base: 56,
  /** Udział mocy hamulców, który wraca do baterii, i najwięcej naraz. */
  recovery: 0.4,
  recoveryMost: 240,
  /** Moc automatu, zapas, którego nie rusza, i zapas ponad nim, od którego daje pełną moc. */
  auto: 95,
  autoFloor: 0.1,
  autoRamp: 0.5,
  /** Automat kończy na tyle sekund przed hamowaniem i wygasza się przez tyle sekund wcześniej. */
  autoUntil: 0.4,
  autoFade: 1.1,
  /** Od tej prędkości (m/s) automat daje coraz mniej, aż do podanej części po tylu m/s więcej. */
  fastFrom: 78,
  fastOver: 12,
  fastShare: 0.5,
  /** W walce automat daje więcej, dopóki w baterii jest ponad tyle. */
  fight: 1.35,
  fightFrom: 0.5,
  /** Boost: moc, część baterii na jeden impuls, najdłuższy czas (s) i ile sekund przed hamowaniem już się nie opłaca. */
  boost: 250,
  impulse: 0.25,
  longest: 4,
  tooLate: 0.8,
} as const;

export interface TempoParams {
  /** Udział przyczepności bocznej używanej w zakrętach. */
  readonly lateral: number;
  /** Udział siły hamowania: mniejszy oznacza wcześniejsze hamowanie. */
  readonly brake: number;
  /** Udział przyczepności przy wyjściu z zakrętu. */
  readonly traction: number;
  /** Udział mocy. */
  readonly power: number;
}

/** Oszczędzaj hamuje wcześniej i łagodniej wychodzi z zakrętów, Atakuj robi odwrotnie. */
export const TEMPO: Readonly<Record<Tempo, TempoParams>> = {
  save: { lateral: 0.95, brake: 0.74, traction: 0.86, power: 0.965 },
  normal: { lateral: 0.975, brake: 0.88, traction: 0.93, power: 0.99 },
  attack: { lateral: 1, brake: 1, traction: 0.98, power: 1.005 },
};

/** Jazda po mecie: spokojny zjazd, bez wpływu na wyniki. Gdy wszyscy skończą, auta zatrzymują się na torze. */
export const COOL_DOWN: TempoParams = { lateral: 0.55, brake: 0.4, traction: 0.5, power: 0.5 };

/** Opony na suchy tor: S miękka, M pośrednia, H twarda. I: przejściowe na wilgotny tor. W: deszczowe, jedyne w stałej ulewie. */
export type DryCompound = 'S' | 'M' | 'H';
export type RainCompound = 'I' | 'W';
export type Compound = DryCompound | RainCompound;
export const DRY_COMPOUNDS: readonly DryCompound[] = ['S', 'M', 'H'];
const WET_COMPOUNDS: readonly Compound[] = ['W'];
/** Wszystkie mieszanki w stałej kolejności: na niej opiera się skrót stanu, więc nową dopisuje się na końcu. */
export const COMPOUNDS: readonly Compound[] = ['S', 'M', 'H', 'W', 'I'];
const ALL_COMPOUNDS: readonly Compound[] = ['S', 'M', 'H', 'I', 'W'];
export const isSlick = (compound: Compound): compound is DryCompound => compound !== 'I' && compound !== 'W';
/**
 * Opony, które wolno założyć na tym torze: w stałej ulewie tylko deszczowe, na stale suchym tylko gładkie, a przy
 * zmiennej pogodzie każde.
 */
export const compoundsOn = ({ wet, water }: { readonly wet: boolean; readonly water?: object }): readonly Compound[] =>
  wet ? WET_COMPOUNDS : water ? ALL_COMPOUNDS : DRY_COMPOUNDS;

/**
 * Ulewa. hold: jaka część przyczepności suchego toru zostaje na nowych oponach deszczowych. Działa tak samo na
 * hamowanie, skręt i gaz, więc droga hamowania wydłuża się, a auto wolniej wchodzi w zakręt i łagodniej z niego rusza.
 * Moc i opór powietrza są takie same jak na suchym torze.
 * heat: woda odbiera oponom część ciepła. recovery: słabsze hamowanie oddaje do baterii mniej energii.
 */
export const WET = { hold: 0.74, heat: 0.55, recovery: 0.7 } as const;
/**
 * Kałuże i woda w powietrzu. loss: ile przyczepności zabiera najgłębsza kałuża od prędkości fast (m/s), poniżej slow nic.
 * Mgła za autem sięga mistReach metrów i ma mistWide metrów szerokości w każdą stronę, a dalej rośnie z odległością.
 */
export const WATER = {
  loss: 0.3,
  slow: 18,
  fast: 60,
  mistReach: 90,
  mistSlow: 15,
  mistWide: 1.3,
  mistSpread: 0.02,
} as const;

/**
 * Pogoda zmienna. Czasy zjawisk są w jednostkach (skyUnit): na 5 okrążeniach jednostka to nieco ponad pół okrążenia,
 * a w pełnym wyścigu trzy. Woda i opad: 0 sucho, 1 ulewa, taka jak przy stałym ustawieniu „Ulewa”.
 */
export const DYNAMIC = {
  /** Długość odcinka toru z własną ilością wody (m). */
  zone: 250,
  /** Do tylu metrów od linii jazdy leży woda z linii, a od tylu już ta spoza niej. */
  near: 1.3,
  far: 3.6,
  /** Jaka część jednego i drugiego stanu to okrążenia: jednostka rośnie z długością wyścigu, od i do tylu okrążeń. */
  unitLaps: 12,
  unit: [0.55, 3],
  /** Jak szybko woda dochodzi do poziomu opadu i jak szybko schnie (1/jednostkę), i ile schnie zawsze. */
  fill: 1.4,
  dry: 0.2,
  air: 0.06,
  /** Na linii jazdy zostaje mniej wody i szybciej z niej znika. */
  lineShare: 0.9,
  lineDry: 1.4,
  /** Przejazd auta wyciera linię: siła, najmniejsza prędkość (m/s) i ile zostaje, gdy dalej pada. */
  wipe: 6.6,
  wipeFrom: 15,
  wipeLeaves: 0.85,
  /** Odpływ: najsłabszy i najlepszy odcinek względem średniego. */
  drain: [0.7, 1.35],
  /** O tyle jednostek później front dochodzi do pierwszego i ostatniego odcinka toru. */
  lag: [0.04, 0.5],
  /** Od tylu zaczynają się mżawka, deszcz i ulewa. */
  words: [0.04, 0.3, 0.7],
  /** Prognoza: jak daleko sięga (jednostki), jak szybko traci dokładność i jak pewna jest daleko i blisko. */
  horizon: 5,
  vague: 0.22,
  sure: [0.45, 0.95],
  falseUntil: 0.8,
  cloudAhead: 2.5,
  /** Szansa startu w deszczu i wyścigu bez deszczu: przy zwykłej i dużej zmienności. */
  wetStart: [0.14, 0.25],
  stayDry: [0.3, 0.06],
  /** Droga hamowania, na którą kierowca patrzy, czy jest mokra: prędkość do kwadratu dzielona przez tyle metrów. */
  look: 60,
  /** Ile przyczepności kierowca odejmuje w myślach za wodę 1, gdy porównuje dwie drogi. */
  damp: 0.4,
  /** Co ile zmienia się przyczepność, dla której liczone są wzorce czasu okrążenia. */
  holdStep: 0.065,
  /** Woda, od której w zagłębieniach stają kałuże, i ta, przy której są pełne. */
  pools: [0.45, 0.85],
  /** Od tylu wody auta podnoszą mgłę i przy tylu jest ona pełna. */
  mist: [0.2, 0.75],
  /** W planach: ile razy szybciej schnie linia, po której jeżdżą auta, i o ile sekund lepszy musi być zjazd, żeby się w nim znalazł. */
  sweptBy: 1.1,
  /** Rywal zjeżdża, gdy rachunek daje mu tyle sekund (od najśmielszego do najostrożniejszego), a na świeżych oponach więcej. */
  callMargin: [1.5, 5],
  keepLaps: 2,
  keepMargin: 6,
  planMargin: 1.5,
  /** DRS: dyrekcja wyłącza go przy takiej wodzie na najbardziej mokrym odcinku, a przywraca dopiero przy mniejszej. */
  drsOff: 0.3,
  drsOn: 0.14,
} as const;

/**
 * Przyczepność opon zależnie od ilości wody, względem opony pośredniej na suchym torze. Punkty łączy linia prosta.
 * Slicki tracą ją od pierwszych kropel, przejściówki są najlepsze na mokrym, ale nie zalanym torze, a deszczowe przy 1
 * mają dokładnie tyle, co w stałej ulewie.
 */
export const SURFACE = {
  slick: [
    [0, 1],
    [0.08, 0.965],
    [0.2, 0.87],
    // głębsza woda: gładka opona płynie po niej, zamiast ją odprowadzać
    [0.35, 0.74],
    [0.5, 0.62],
    [0.7, 0.47],
    [1, 0.38],
  ],
  I: [
    [0, 0.93],
    [0.1, 0.922],
    [0.3, 0.88],
    [0.5, 0.815],
    [0.7, 0.74],
    [1, 0.64],
  ],
  W: [
    [0, 0.84],
    [0.3, 0.82],
    [0.6, 0.78],
    [1, 0.74],
  ],
} as const;

export interface CompoundParams {
  /** Przyczepność nowej opony względem pośredniej. */
  readonly grip: number;
  /** Szybkość zużycia względem pośredniej. */
  readonly wear: number;
  /** Okno pracy (°C): poniżej opona jest zimna, powyżej przegrzana. */
  readonly cold: number;
  readonly hot: number;
  /** Ile razy szybciej niż zwykle przegrzana opona traci przyczepność. */
  readonly melt?: number;
  /** Temperatura po zdjęciu koców, gdy jest inna niż zwykle. */
  readonly blanket?: number;
}

export const TYRES = {
  compounds: {
    S: { grip: 1.015, wear: 1.55, cold: 66, hot: 95 },
    M: { grip: 1, wear: 1, cold: 72, hot: 98 },
    H: { grip: 0.985, wear: 0.82, cold: 77, hot: 101 },
    // przejściówki lubią chłodną, wilgotną nawierzchnię, a na suchej szybko się przegrzewają
    I: { grip: 0.93, wear: 1.05, cold: 45, hot: 82, melt: 2, blanket: 60 },
    // woda chłodzi bieżnik, więc opona deszczowa pracuje w niższej temperaturze i nie potrzebuje mocnych koców, ale jej
    // miękkie klocki szybko tracą przyczepność po przegrzaniu: bez tego stały Atakuj w ulewie nie miałby żadnej ceny
    W: { grip: WET.hold, wear: 1, cold: 38, hot: 73, melt: 3, blanket: 55 },
  } satisfies Readonly<Record<Compound, CompoundParams>>,
  /**
   * Strata przyczepności: równa przez całe życie opony, a poniżej cliffFrom dodatkowo coraz szybsza. Od endFrom do
   * endLow opona puszcza wyraźnie (endDrop), a potem do zera traci jeszcze endLoss.
   */
  wearLoss: 0.045,
  cliffFrom: 0.25,
  cliffLoss: 0.08,
  endFrom: 0.06,
  endLow: 0.05,
  endDrop: 0.07,
  endLoss: 0.12,
  /** Progi kondycji, o których inżynier mówi graczowi: rada, wyraźne ostrzeżenie i utrata przyczepności. */
  marks: [0.2, 0.1, 0.05],
  /** Zużycie na metr drogi przy obciążeniu 1. Każdy tor ma do tego własny mnożnik. */
  wearRate: 0.00014,
  /** O ile szybciej zużywa się przegrzana opona, na każdy °C ponad okno pracy. */
  hotWear: 0.003,
  /** Temperatura po zdjęciu koców i temperatura, do której opona stygnie (°C). */
  blanket: 70,
  air: 30,
  /** Nagrzewanie (°C/s przy obciążeniu 1) i chłodzenie (1/s): stałe i rosnące z prędkością. */
  heatRate: 4.8,
  cooling: 0.0052,
  coolingAir: 0.00014,
  /** O ile mocniej grzeje się opona tuż za rywalem, w jego zawirowaniach. */
  dirtyHeat: 0.12,
  /** Od tej prędkości (m/s) brudne powietrze działa w całości, a wolniej tym słabiej, im mniej jest docisku. */
  dirtyFull: 70,
  /** Strata przyczepności na każdy °C poza oknem pracy i największa. */
  coldLoss: 0.0025,
  coldMost: 0.04,
  hotLoss: 0.007,
  hotMost: 0.09,
  /** Obciążenie ponad granicę liczy się najwyżej do tej wartości. */
  mostLoad: 1.1,
} as const;

/** Trening i kwalifikacje: sesje bez wspólnego startu. Czasy w sekundach, drogi w metrach. */
export const SESSION = {
  /** Długość treningu i jednej części kwalifikacji w spokojnych okrążeniach: przygotowanie, próba i zapas na drugą. */
  practice: 7,
  clock: 3.5,
  /** Pierwszy wyjazd po rozpoczęciu części i odstęp między następnymi, gdy decyduje inżynier. */
  first: 2,
  gap: 7,
  /** Rozpędzanie się ze stanowiska dokłada tyle do przejazdu aleją z ogranicznikiem. */
  launch: 2.5,
  /** Tyle przed ostatnią możliwą chwilą inżynier wysyła auto, które jeszcze nie jechało. */
  lastCall: 6,
  lastGap: 4,
  /** Najkrótszy pobyt w garażu między wyjazdami. */
  stand: 20,
  /** Przewaga nad pierwszym odpadającym, przy której inżynier nie ryzykuje następnej próby. */
  safe: 0.6,
  /** Zapas czasu na okrążenie przygotowawcze i kondycja opon, przy której warto jechać drugi raz bez zjazdu. */
  spare: 4,
  keep: 0.45,
  /** Gdy zostało więcej niż tyle spokojnych okrążeń, inżynier woli zjazd po nowe opony. */
  returnLaps: 2.4,
  /** Trening: przy tej kondycji inżynier wzywa po następny komplet. */
  worn: 0.45,
  /** Trening: szybkie okrążenia na jednym komplecie i długość długiego przejazdu, gdy programy układa inżynier. */
  tries: 2,
  stint: 3,
  /** Tyle sekund przed linią kierowca szykuje się do próby, a od tylu pilnuje miejsca za autem z przodu. */
  prep: 14,
  settle: 30,
  /** Odstęp (s) od auta z przodu na początku próby i najmniejsza część spokojnej prędkości przy robieniu miejsca. */
  space: 3,
  slowest: 0.72,
  /** O ruchu inżynier mówi od tylu sekund jazdy za kimś i od takiej straty w sektorze. */
  slowed: [0.8, 0.1],
  /** Szybkie auto tyle przed i tyle za miejscem wyjazdu każe poczekać w garażu. */
  clear: [3, 7],
  /** Woda na linii, od której przy schnącym torze opłaca się poczekać. */
  wet: 0.06,
  /** Wolne auto ustępuje, gdy szybkie jest bliżej niż tyle za nim. */
  yieldTime: 1.6,
  /** Blokowanie: odległość między zderzakami, czas na jednym okrążeniu i kara w polach startowych. */
  blockGap: 14,
  blocked: 2.5,
  blockDrop: 3,
  /** Kolizja z własnej winy: tyle pól, a powyżej tylu sekund zwykłej kary więcej. */
  minor: 5,
  contactDrop: [3, 5],
  /** O jaką część przyczepności kierowca może nie wykorzystać w sektorze: Normalnie i Atakuj. */
  form: [0.014, 0.024],
  /** Pojedyncze okrążenie: droga rozbiegu, jego prędkość, odstęp między autami i zjazd po próbie. */
  flying: 900,
  flyingPace: 0.96,
  flyingGap: 6,
  coolDown: 12,
  /** Przerwa między częściami i wyniki po ostatniej. */
  pause: 18,
  end: 6,
} as const;

/**
 * Wolne miejsce na szybkim okrążeniu (way.ts): jak auto spoza próby przepuszcza w treningu i kwalifikacjach auto, które
 * jedzie na czas. Metry, sekundy i części spokojnej prędkości.
 */
export const WAY = {
  /** Tyle sekund przed spotkaniem kierowca zaczyna o nim myśleć i od tylu wie, że szybki jest już blisko. */
  warn: 8,
  close: 2.2,
  /** Bliżej niż tyle sekund za wolnym autem szybki traci już czas, więc trzeba go przepuścić wcześniej. */
  interferes: 1.4,
  /** Co ile kroków powstaje nowa decyzja i ile najbliższych odcinków kierowca porównuje. */
  every: 6,
  choices: 8,
  /** Odstęp między bokami aut, zapas przy zjeździe i dopuszczalny brak (m) oraz odległość boku auta od krawędzi toru. */
  gap: 1.05,
  spare: 0.9,
  slack: 0.15,
  settled: 0.4,
  edge: 0.45,
  /** Odcinek: największa krzywizna linii (1/m), najmniejsza długość (m) i o ile metrów krótszy przy mokrym hamowaniu. */
  bend: 0.002,
  /** Wąski odcinek, na którym szybki też musi się przesunąć: większa dopuszczalna krzywizna. */
  tightBend: 0.004,
  /** Tyle metrów drogi potrzebuje szybki, żeby przed hamowaniem wrócić na linię o metr. */
  back: 30,
  shortest: 60,
  /** Na tylu metrach przed końcem odcinka auta jadą obok siebie. */
  passing: 160,
  /** O tyle metrów od swojej linii szybki może najwyżej odejść. Droższe miejsce wolny pomija i jedzie do następnego. */
  dearest: 1.5,
  braking: 110,
  /** Ruch w bok (m/s) i czas na jego początek (s). */
  sideways: 2.8,
  start: 0.5,
  /** Najmniejsza część prędkości w planie i w trakcie manewru, i największa, gdy linia jest już wolna. */
  least: 0.66,
  floor: 0.55,
  most: 0.96,
  /** Odpuszczenie gazu (m/s²): bez hamowania, które zaskoczyłoby auto z tyłu. */
  coast: 8,
  /** Tyle metrów między zderzakami ma być na końcu odcinka i od tylu auta jadą już obok siebie. */
  clear: 12,
  beside: 3,
  /** Za końcem odcinka czeka z boku na auto, które jest najwyżej tyle sekund za nim, jeśli linia jest wolna przez tyle metrów. */
  late: 1,
  reach: 30,
  /** Wolny wraca na linię dopiero, gdy szybki jest o tyle metrów z przodu. */
  past: 10,
  /** Szybkie auta bliżej siebie niż tyle sekund przepuszcza się razem. */
  together: 2.6,
  /** Tyle sekund przed zrównaniem szybki zaczyna robić sobie miejsce obok auta, które stoi już z boku. */
  seen: 2.2,
  /** Drugie wolne auto bliżej niż tyle metrów zjeżdża na tę samą stronę. */
  pair: 130,
  /** Przed metą: od tylu sekund auto, które zaraz zacznie próbę, ma już prawo do swojej linii. */
  soon: 6,
} as const;

/** Auto zatrzymane tuż za wrakiem: cofa, przesuwa się w bok i omija go, zamiast stać za nim do końca. */
export const STUCK = {
  /** Poniżej tej prędkości (m/s) auto za wrakiem stoi i trzeba je ustawić obok niego. */
  still: 0.5,
  /** Do tylu metrów za wrakiem, licząc między zderzakami. */
  reach: 12,
  /** Drugi wrak najwyżej tyle metrów dalej: auto stojące przy pierwszym podjeżdża powoli między nimi. */
  between: 32,
  /** Odstęp w bok (m), przy którym można go już ominąć. */
  clear: 2.5,
  /** Prędkość cofania i podjeżdżania oraz ruchu w bok podczas wykręcania (m/s). */
  speed: 1.6,
  sideways: 0.8,
  /** Ile miejsca przed autem wystarcza, żeby przestać cofać, a ile, żeby podjechać (m). */
  room: 6,
  least: 6.5,
  /** Tyle miejsca (m) musi być za autem, żeby cofać. Bez niego kierowca wykręca niemal w miejscu, tą częścią tempa. */
  behind: 3,
  tight: 0.35,
} as const;

/** Pęknięta opona: pęka przy kondycji 0, o ile tor ma aleję serwisową. */
export const BURST = {
  /** Poniżej tej prędkości (m/s) kierowca utrzymuje auto na torze. */
  control: 42,
  /** Część prędkości uciekająca w bok: najmniejsza i największa, i ile dokłada zakręt na każdy 1/m skrętu. */
  angle: [0.025, 0.12],
  bend: 6,
  /** Poniżej takiego skrętu (1/m) to prosta i o stronie decyduje los. */
  straight: 0.0015,
  /** Opóźnienie w poślizgu (m/s²): stałe i rosnące z kwadratem prędkości, oraz największe przyspieszenie w bok. */
  slide: 9,
  slideAero: 0.0022,
  push: 26,
  /** Uderzenie w barierę: od takiej prędkości w bok (m/s) auto jest rozbite i odpada. */
  crash: 4,
  /** Powrót do boksu: największa prędkość (m/s), część zwykłej prędkości w zakrętach, hamowanie i przyspieszenie. */
  speed: 34,
  pace: 0.72,
  brake: 5,
  accel: 3,
  /** Odległość środka auta od krawędzi toru (m), prędkość w bok i ile metrów naprzód kierowca patrzy na linię innych. */
  edge: 1.15,
  /** Z takiej odległości (m) zaczyna omijać stojące auto. */
  around: 90,
  sideways: 2.6,
  look: 120,
  /** Dopiero gdy linia jest tak daleko od środka toru (m), auto zmienia krawędź, i to z taką luką (s) za sobą. */
  change: 0.7,
  crossTime: 5,
} as const;

/** Scenariusz „Wypadek w połowie”. */
export const CRASH = {
  /** Przy tylu okrążeniach wypadek zdarza się w pierwszej części środkowego okrążenia, a nie w dowolnym miejscu. */
  short: 3,
  shortPart: 0.5,
  /** Miejsca do losowania co tyle metrów. */
  grid: 10,
  /** Najlepiej auto co najmniej tyle metrów przed graczem; każde bliżej albo z tyłu liczy się jak o tyle dalsze. */
  ahead: 25,
  behind: 700,
  /** Najmniejsza prędkość (m/s), a po tylu metrach czekania mniejsza, i wolne miejsce przed i za autem (m). */
  speed: 40,
  slower: 28,
  patience: 2500,
  clear: 6,
  /** Poniżej takiego skrętu (1/m) to prosta. Część prędkości uciekająca w bok i najmniejsza prędkość w bok (m/s). */
  straight: 0.0015,
  angle: [0.13, 0.24],
  sideways: 6.5,
  /** Na tylu metrach przed autem banda musi stać najwyżej tak daleko od krawędzi toru (m). */
  runway: 120,
  close: 6.5,
  /** Do uderzenia auto nie zwalnia poniżej tej prędkości (m/s), a uderzenie zostawia mu taką część prędkości. */
  carries: 15,
  left: 0.45,
  /** Szkody liczą się jak po uderzeniu z co najmniej taką siłą (m/s). */
  force: 13,
  /** Odbicie od bandy (m/s): największe i na metr miejsca między bandą a jezdnią, oraz jak szybko wygasa (m/s²). */
  bounce: 2.9,
  bounceFrom: 1.9,
  bounceRoom: 0.2,
  /** Na wąskiej ulicy: od takiej części prędkości po uderzeniu wraca ku bandzie (m/s, m/s²) i staje tyle metrów od niej. */
  along: 0.75,
  drift: 1.5,
  pull: 6,
  beside: 0.65,
  settle: 2.6,
  /** Od tej prędkości (m/s) auto rozbite wcześniej przez rywala jeszcze odbija się od bandy, wolniej już się tylko opiera. */
  rolling: 3,
} as const;

/**
 * Neutralizacja wyścigu. Wszyscy jadą ułamkiem tej samej wzorcowej prędkości (samotne okrążenie w tempie Oszczędzaj),
 * niezależnie od tempa i opon, dlatego odstępy między autami zostają.
 */
export const NEUTRAL = {
  /** Udział wzorcowej prędkości podczas VSC i w drodze do kolejki za Safety Carem. */
  vsc: 0.72,
  chase: 0.84,
  /** Największa prędkość podczas neutralizacji (m/s). */
  top: 68,
  /** Od takiego udziału zaczyna się zwalnianie, a zmienia się on o tyle na sekundę. */
  from: 1.05,
  ramp: 0.085,
  /** Ile sekund pracują służby: pod żółtą flagą, podczas VSC i za zebraną stawką. */
  yellowWork: 20,
  vscWork: 24,
  scWork: 15,
  /** Typowa prędkość na końcu okrążenia (m/s): z niej rywal ocenia, czy zdąży zjechać podczas VSC. */
  pitRun: 75,
  /** Najwyżej tyle okrążeń za Safety Carem służby czekają, aż stawka się zbierze, a Safety Car z zapowiedzią zjazdu. */
  workAfter: 0.12,
  patience: 0.35,
} as const;

/** Safety Car: osiągi mocnego auta drogowego i zasady prowadzenia stawki. */
/** Kolejka za Safety Carem: dogrzewanie opon łagodnymi skrętami. */
export const COLUMN = {
  /** Tyle °C ponad dolną granicę okna opony kierowca uznaje jeszcze za chłodno i na takim zakresie rośnie potrzeba. */
  wantBelow: 6,
  wantRange: 20,
  /** Przerwa między seriami (s), zakres ruchu od toru jazdy (m) i czas jednego skrętu (s). */
  /** Najdłużej tyle sekund prostej mija, zanim kierowca zacznie skręcać. */
  delay: 2.2,
  waitLeast: 1.5,
  waitMost: 8,
  reachLeast: 0.8,
  reachMost: 1.9,
  swingLeast: 1.8,
  swingMost: 2.6,
  swingsMost: 4,
  /** Tor jazdy bliżej środka drogi niż tyle metrów: kierowca sam wybiera stronę. */
  middle: 1,
  /** Powrót na tor jazdy po serii i po jej przerwaniu (s). */
  back: 1.6,
  backLeast: 0.9,
  /** Jak często i jak długo kierowca najpierw odbudowuje odstęp, o ile metrów i o ile wolniej wtedy jedzie (m/s i m/s²). */
  gapOften: 0.35,
  gapTime: 5,
  /** Tyle sekund po odbudowaniu odstępu czeka jeszcze na prostą. */
  patience: 14,
  gapMore: 6,
  gapSlower: 1.2,
  gapBrake: 1.2,
  /** Odrabia odstęp najwyżej o tyle m/s szybciej od poprzednika i o tyle więcej na każdy metr luki. */
  catches: 0.8,
  catchesFar: 0.22,
  /** Do auta z przodu: najdalej tyle metrów, żeby to była kolejka, i najmniej metrów plus sekund, żeby zacząć i nie przerwać. */
  joined: 75,
  startGap: 7,
  startTime: 0.16,
  keepGap: 5.5,
  keepTime: 0.11,
  /** Auto z tyłu: najmniej metrów. Poprzednik zwalnia mocniej niż tyle (m/s²) albo zbliżanie przekracza tyle (m/s): stop. */
  behind: 6.5,
  ease: 3,
  closing: 3,
  /** Najwolniej tyle m/s, największa krzywizna drogi (1/m) i tyle sekund zapasu przed hamowaniem do zakrętu. */
  slowest: 24,
  bend: 0.0028,
  beforeZone: 1.4,
  /** Tyle sekund drogi przed sobą sprawdza. */
  looks: 13,
  /** Tyle razy dłuższej prostej potrzebuje na start serii, bo auto jeszcze przyspiesza. */
  faster: 1.25,
  /** Tyle metrów przed wjazdem do alei i za wyjazdem z niej jedzie się prosto. */
  pitMouth: 130,
  /** Stojące albo rozbite auto bliżej niż tyle metrów: żadnych skrętów. */
  wreck: 260,
} as const;

export const SAFETY_CAR = {
  params: { lateral: 0.42, brake: 0.35, traction: 0.5, power: 0.5 },
  /** Największa prędkość (m/s). */
  top: 62,
  /** Udział wzorcowej prędkości: aż lider dojedzie, aż stawka się zbierze, i potem. */
  alone: 0.5,
  gathering: 0.6,
  leading: 0.72,
  /** Wyjazd na tor na tyle sekund przed liderem: najmniej i najwięcej. */
  ahead: [2.5, 7],
  /** Po tylu sekundach czekania w alei rusza przy pierwszej okazji. */
  longest: 125,
  /** Kto jest najwyżej tyle metrów za liderem stojącym w boksie, wyprzedzi go, zanim ten wróci na tor. */
  overtaken: 900,
  /** Lider jest już za Safety Carem, gdy dzieli ich najwyżej tyle metrów; tyle samo między autami to zwarta kolejka. */
  caught: 70,
  /** Do końca kolejki zostało najwyżej tyle metrów: inżynier uprzedza o hamowaniu. */
  near: 260,
  /** Służby muszą skończyć co najmniej tyle sekund, zanim Safety Car dojedzie do wjazdu, żeby mógł zapowiedzieć zjazd. */
  spare: 6,
  /** Zapowiedź zjazdu najpóźniej tyle metrów przed wjazdem do alei. */
  notice: 350,
  /** Najwcześniej na tylu okrążeniach przed wjazdem. */
  early: 0.28,
  /** Tempo lidera po zjeździe Safety Cara i w jakiej części drogi do linii rusza: Oszczędzaj, Normalnie, Atakuj. */
  hold: 0.62,
  go: { save: 0.9, normal: 0.55, attack: 0.12 },
  /** Ruch w bok (m/s i m/s²), największy skręt po wyjeździe z alei i odległość środka auta od krawędzi toru, gdy przepuszcza innych. */
  sideways: 2.4,
  sidePush: 4,
  sideMost: 10,
  edge: 1.35,
  /** Światło na końcu alei jest czerwone, gdy Safety Car jest bliżej niż tyle metrów od wjazdu do alei. */
  closeBefore: 150,
} as const;

/** Blokada koła przy hamowaniu. */
export const LOCK = {
  /** Zdarza się na końcu hamowania: od tylu do tylu metrów przed najwolniejszym punktem zakrętu. */
  from: 75,
  to: 38,
  /** Najmniejsze opóźnienie (m/s²), przy którym koło może się zablokować. */
  braking: 12,
  /** Do tej części dostępnej siły hamowania koło się nie blokuje, a dalej szansa rośnie równo. */
  safe: 0.74,
  chance: 1.6,
  /** Skończona opona zwiększa szansę o tyle razy, a zimna o tyle (od coldRange °C poniżej okna pracy w pełni). */
  worn: 1.5,
  cold: 1,
  coldRange: 15,
  /** Czas blokady (s) od najsłabszej do najmocniejszej. Kończy się wcześniej, gdy auto prawie nie hamuje (m/s²). */
  shortest: 0.12,
  longest: 0.7,
  release: 4,
  /** Do tej siły (0..1) blokada to tylko dym, a najmocniejsza zabiera tyle hamowania i przyczepności w skręcie. */
  harmless: 0.35,
  following: 0.6,
  brakeLoss: 0.22,
  turnLoss: 0.3,
  /** O tyle wolniej kierowca przejeżdża potem zakręt i przez tyle sekund wraca pełna przyczepność. */
  paceLoss: 0.1,
  fade: 2.2,
  /** Od tej siły blokada jest błędem, który widać na torze i o którym mówi zdarzenie. */
  mistake: 0.5,
} as const;

/** Uślizg tyłu na wyjściu z zakrętu. */
export const SLIP = {
  /** Do tylu metrów za najwolniejszym punktem, przy takim gazie (m/s²), skręcie (1/m) i najwyżej takiej prędkości. */
  after: 90,
  throttle: 2,
  bend: 0.004,
  fastest: 62,
  /** Od takiej części przyczepności w użyciu może się zdarzyć i jak szybko rośnie wtedy szansa. */
  from: 0.9,
  chance: 1.6,
  worn: 1.5,
  cold: 1,
  shortest: 0.15,
  longest: 0.45,
  /** Najmocniejszy uślizg: jaką część gazu kierowca odejmuje, o ile m/s² ucieka na zewnątrz i jaki kąt ma nadwozie (rad). */
  throttleLoss: 0.6,
  drift: 2.2,
  angle: 0.11,
} as const;

export const PARKING = {
  /** Ile sekund po ostatnim aucie na mecie zaczyna się zatrzymywanie. */
  delay: 8,
  /** Opóźnienie przy zatrzymywaniu (m/s²). */
  braking: 7,
} as const;

export const FOLLOW = {
  /** Auto z tyłu powtarza ruch auta z przodu z tym opóźnieniem (s)... */
  headway: 0.22,
  /** ...i trzyma się dodatkowo tyle metrów za nim, licząc między środkami aut (auto ma 5,4 m). */
  minDistance: 7.8,
  /** Z jakim opóźnieniem względem rywala wolno wytracać różnicę prędkości przy doganianiu. */
  closing: 9,
  /** Jak mocno wyrównywana jest prędkość (1/s). */
  gain: 9,
  /** Tempo uznajemy za ograniczone przez rywala, gdy luz spada poniżej tylu metrów + sekund jazdy. */
  heldMargin: 0.6,
  heldTime: 0.04,
  /** Komunikat trzyma się jeszcze tyle sekund, żeby nie migał w zakrętach. */
  heldHold: 12,
  /** ...o ile auto nie odjechało na więcej niż tyle sekund ponad najmniejszy odstęp. */
  heldRelease: 0.16,
} as const;

/** Nagłe hamowanie aut na prostej (battle/hazard.ts). */
export const HAZARD = {
  /** Z jakiej odległości kierowca na to patrzy (m) i jak długo hamowanie musi być widoczne (kroki). */
  range: 130,
  notice: 9,
  /** Wolniej niż tyle (m/s) wystarcza zwykła jazda za autem. */
  slowest: 12,
  /** Bliżej zwykłego hamowania niż tyle sekund to już dojazd do zakrętu. */
  beforeZone: 0.3,
  /** Zwykłe hamowanie: prędkość auta jest nie mniejsza niż taka część tej, która w tym miejscu wystarcza. */
  usual: 0.93,
  /** Auta bliżej siebie w bok niż tyle metrów jadą tym samym śladem. */
  inWay: 2.35,
  /** O tyle wolniejsze auto (m/s) jest przeszkodą także wtedy, gdy już nie hamuje. */
  muchSlower: 9,
  /** Przez tyle sekund prognoza zakłada, że hamujące auto hamuje dalej tak samo. */
  goesOn: 1.2,
  /** Na początku krócej: tyle sekund i tyle na każdą sekundę hamowania, którą już było widać. */
  goesOnLeast: 0.4,
  goesOnGrows: 2.8,
  /** Odstęp między zderzakami, który ma zostać (m). */
  reserve: 1.2,
  /** Od takiej części hamulców kierowca zaczyna zwalniać i o ile mocniej, niż wynika z rachunku. */
  from: 0.06,
  extra: 1.15,
  /** Dalej niż tyle sekund od hamowania obrona może chwilę poczekać na wyprostowanie auta; od takiej krzywizny to łuk. */
  unhurried: 2.5,
  straight: 0.0012,
  /** Tor, który rozchodzi się z linią wyścigową szybciej niż tyle (m/s w bok), nie nadaje się jeszcze do zmiany. */
  partsAt: 2,
  /** Od takiej części hamulców szuka wolnej strony. */
  escapeFrom: 0.16,
  /** Zjazd na bok musi oszczędzać co najmniej taką część potrzebnego hamowania. */
  worth: 0.7,
  /** Prognoza: krok (s), liczba kroków, sprawdzane siły hamowania, prędkość (m/s) i przyspieszenie w bok (m/s²). */
  step: 0.1,
  steps: 24,
  efforts: [0, 0.12, 0.25, 0.4, 0.6],
  sideways: 4,
  across: 7,
  /** Gdy potrzeba większej części hamulców niż ta, zjazd jest ostatnią deską ratunku: mocniejszy i z mniejszym zapasem. */
  urgent: 0.9,
  urgentEfforts: [0.25, 0.5, 0.8, 1],
  acrossMost: 12,
  reserveLeast: 0.4,
  /** Miejsce z boku (m), miejsce przed autem z tyłu (m) i o ile sekund jego zbliżania więcej. */
  side: 0.5,
  behind: 2,
  behindTime: 0.8,
} as const;

/**
 * Wyrównywanie rywalizacji (src/sim/battle/help.ts). part: jaką część zwykłego cienia daje jego słaby koniec, hold: do
 * ilu metrów za rywalem trzyma się bez zmian, reach: gdzie znika. Na prostej i od prędkości from (m/s).
 * light nie zmienia mierzalnie odstępów (90 par wyścigów), dlatego nie ma go w menu: służy tylko pomiarom w `npm run luki`.
 * Kierowca widzi rywali do 160 m, więc dalej pomoc i tak nie sięga.
 * friendly na 180 parach skraca stratę P2 o 0,4 s, a P5 o 0,9 s, bez dodatkowych kontaktów.
 */
export const HELP = {
  light: { part: 0.2, hold: 60, reach: 100 },
  friendly: { part: 0.5, hold: 160, reach: 160 },
  from: 45,
  straight: 0.002,
} as const;

/** Jazda obok siebie, wyprzedzanie i obrona. To wybory gry, dobrane pomiarami, a nie przepisy. */
export const BATTLE = {
  /** Zjechanie w bok przed stojącym autem: tyle metrów na sekundę i tyle sekund na sam początek ruchu. */
  dodgeRate: 3.5,
  /** Auto zepchnięte na bok i wolniejsze o tyle (m/s) omija się tak samo ostrożnie jak stojące. */
  crawl: 22,
  /** Rywal tyle metrów po złej stronie atakującego (m) i tempo, w jakim da się jeszcze przejść za nim (m/s). */
  crossed: 1.2,
  crossRate: 5,
  dodgeStart: 0.4,
  /** Najmniejszy odstęp między bokami aut, którego pilnuje kierowca, i zapas ponad to (m). */
  sideGap: 0.8,
  sideReserve: 0.15,
  /** O tyle sekund ruchu w bok wcześniej kierowca reaguje, gdy zbliża się do sąsiada. */
  sideReaction: 0.2,
  /** Od takiego przesunięcia w bok auta są obok siebie, a nie jedno za drugim (m, między środkami). */
  clearLateral: 2.35,
  /** Odległość między zderzakami, przy której kierowca uznaje, że ktoś jest obok: stała i zależna od zbliżania (s). */
  besideMargin: 1,
  besideTime: 0.8,
  /** Rywal na innym śladzie, dalej niż tyle metrów i sekund zbliżania, w zakręcie jest z przodu, a nie obok. */
  trailGap: 1.5,
  trailTime: 0.25,
  /** Najszybszy ruch w bok i największe przyspieszenie boczne użyte do zmiany toru jazdy. */
  lateralSpeed: 4.2,
  lateralMove: 7,
  /** ...a tyle najwyżej, gdy trzeba uniknąć dotknięcia sąsiada. */
  lateralAvoid: 14,
  /** Z takim opóźnieniem w bok (m/s²) kierowca ocenia, czy po zmianie zamiaru zdąży wytracić ruch przed krawędzią. */
  sweepStop: 8,
  /** Dopuszczalne przekroczenie krawędzi (m) w tej ocenie: tyle auto ma jeszcze do bariery. */
  wideReserve: 0.1,
  /** Tak mocno hamuje (m/s²), gdy wynosi go z łuku ku krawędzi. */
  wideBrake: 18,
  /** Ile sekund przed siebie celuje kierowca, gdy wraca na swój tor jazdy przy krawędzi. */
  preview: 0.7,
  /** Opóźnienie za rywalem (s) zależnie od tempa: im mniejsze, tym bliżej jedzie kierowca. */
  headway: { save: 0.26, normal: 0.16, attack: 0.11 },
  /** To samo na prostej, daleko przed hamowaniem. */
  straightHeadway: { save: 0.25, normal: 0.07, attack: 0.03 },
  /**
   * Kiedy za rywalem wystarcza własny plan na zakręt: krok i długość prognozy (s, kroki), czas reakcji na nagłe
   * hamowanie (s), część zwykłej prędkości, poniżej której rywal zaraz przyspieszy, krótszy czas za takim rywalem (s), czas
   * w samym zakręcie i na wyjściu (s) oraz odstęp między zderzakami, który ma wtedy zostać (m).
   */
  roomStep: 0.1,
  roomSteps: 12,
  roomDelay: 0.25,
  roomSlowed: 0.9,
  roomFree: 0.1,
  roomExit: 0.2,
  roomLeast: 1,
  /**
   * Rywal zwalniający w łuku: od jakiego opóźnienia (m/s²), poniżej jakiej części spokojnej prędkości, gdzie droga jest krótsza niż taka część metrów osi toru
   * i ile miejsca ma zostać między zderzakami (m).
   */
  stopsFrom: 8,
  stopsBelow: 0.9,
  stopsScale: 0.97,
  stopsRoom: 0.5,
  /** Tyle metrów auta mają jechać obok siebie na wejściu w zakręt, żeby atakujący nie przerwał ataku w czasie hamowania. */
  overlapLeast: 1,
  /** Auto wolniejsze niż taka część jego spokojnego tempa w tym miejscu wlecze się, a przed atakiem widać je z tylu metrów. */
  crawls: 0.6,
  crawlsFrom: 160,
  /** Tak daleko z przodu liczy się auta w kolejce (m). */
  queueReach: 60,
  /** Bliżej niż tyle metrów z tyłu auto jedzie „tuż za”. */
  tail: 40,
  /** Auto z przodu wolniejsze niż taka część mojej prędkości jest dla kierowcy przeszkodą. */
  standing: 0.4,
  /** Najmniejsza odległość środków aut podczas jazdy jedno za drugim. */
  minDistance: 7.4,
  /** Auto nie dalej niż tyle metrów od wewnętrznego toru obrony już trzyma wewnętrzną. */
  holdsInside: 1,
  /** Cień aerodynamiczny: o ile mniejszy opór tuż za rywalem i gdzie efekt się kończy (m). */
  tow: 0.16,
  towFull: 8,
  towEnd: 60,
  /** Odstęp w bok, do którego cień działa cały i od którego nie działa wcale (m). */
  towBehind: 1,
  towAside: 2.4,
  /** Najkrótszy czas, w którym cały cień może się pojawić albo zniknąć (s). */
  towFade: 0.4,
  /** DRS: o ile mniejszy opór powietrza z otwartym skrzydłem. */
  drs: 0.15,
  /** Żółta flaga: udział zwykłej prędkości i najwyższa prędkość na prostej (m/s). */
  yellowPace: 0.85,
  yellowTop: 66,
  /** Bliżej niż tyle sekund za autem kierowca nie oszczędza: straciłby jego cień i cały dotychczasowy pościg. */
  contact: 1.5,
  /** Brudne powietrze: o ile wolniej tuż za rywalem w szybkim zakręcie. */
  dirtyAir: 0.02,
  /**
   * Jaką część zwykłej prędkości ma w zakręcie auto jadące na zewnątrz rywala: jedzie poza czystym śladem
   * i musi zostawić miejsce po wewnętrznej.
   */
  outsideGrip: 0.9,
  outsideLong: 0.925,
  /** Od jakiej odległości kierowca rozważa atak (m) i co ile kroków ocenia sytuację od nowa. */
  attackRange: 50,
  /** Ile sekund przed hamowaniem kierowca musi się zdecydować, czy wychodzi zza rywala. */
  lastCall: 2.6,
  /** Ile sekund trwa wyjście zza rywala: na tyle wcześniej trzeba je zacząć, gdy auto szybko się zbliża. */
  pullOut: 1.2,
  thinkEvery: 6,
  /**
   * Zapas (m) ponad położenie wymagane przepisem, przy którym kierowca zaczyna atak. Ujemny oznacza ryzyko:
   * liczy na to, że rywal zahamuje wcześniej.
   */
  courage: { save: 7, normal: 0.5, attack: -3.5 },
  /**
   * Zmiana strony, gdy rywal zamknie tę wybraną: najpóźniej tyle sekund przed hamowaniem i przy takim odstępie
   * między zderzakami (m), żeby przejść za jego plecami.
   */
  lastSwitch: 0.7,
  crossGap: 1.2,
  /** Do tylu metrów przed rywalem szuka się auta, za którym będzie musiał zwolnić, i jaki zysk (m) jest godny uwagi. */
  blockerRange: 45,
  stuckGain: 1.5,
  /**
   * Plan na dwa zakręty: kiedy zapada (s przed hamowaniem), z jakiej odległości (m) i jak długo za zakrętem auto
   * trzyma się wybranego toru (m).
   */
  planFrom: 0.9,
  planRange: 40,
  /**
   * Inny tor na wyjście kosztuje opony, więc musi dać co najmniej tyle sekund, a przed następnym hamowaniem nie wolno być
   * dalej za rywalem niż tyle metrów: z większej odległości i tak nie byłoby z czego skorzystać.
   */
  planGain: { normal: 0, attack: 0 },
  /** To samo bez cierpliwości (tylko w pomiarach porównawczych). */
  planGainPlain: { normal: 0.1, attack: 0.05 },
  planLastPlain: 0.8,
  /** Najpóźniej tyle sekund przed skrętem można jeszcze zmienić tor na ten zakręt i od kiedy (m za nim) szuka się ataku. */
  planLast: 0.5,
  planPass: 40,
  /** O ile sekund charakter przesuwa próg odejścia od linii wyścigowej. */
  planNerve: 0.03,
  /** „Oszczędzaj”: od takiej przewagi tempa rywal jest wyraźnie wolniejszy i tyle metrów zapasu wtedy wystarcza. */
  slowerBy: 1.02,
  slowerCourage: 1.5,
  /** Zwyczaj rywala: tyle zgodnych obserwacji go potwierdza, tak rzadki wyjątek go łamie i tyle z dawnych wtedy zostaje. */
  habitSure: 2,
  habitRare: 0.25,
  habitBroken: 0.35,
  /** Wybranego toru kierowca trzyma się najwyżej tyle sekund. */
  settledMost: 20,
  planReach: 35,
  /** Kontra szerokim wejściem tylko wtedy, gdy nikt trzeci nie jedzie bliżej niż tyle metrów. */
  counterClear: 15,
  /** Zahaczenie nosem o tył: na tyle sekund przed zetknięciem liczą się same nadwozia i z takim zapasem na boki (m). */
  nipTime: 0.7,
  nipRoom: 0.2,
  /** Za autem, które już przyspiesza i jest co najmniej tyle (m) przed nosem, wystarczy tak lekko zwolnić (m/s²). */
  leaveGap: 0.8,
  leaveEase: 4,
  exitRun: 120,
  /** Niepewność prognozy (m): przy takiej przewadze szansa, że auto będzie z przodu, wynosi około 85%. */
  planSpread: 6,
  /** Jak prawdopodobne jest, że rywal zamknie wewnętrzną: gdy ktoś go atakuje i gdy nikt go nie atakuje. */
  guardLikely: 0.35,
  guardUnlikely: 0.15,
  /** Tak często rywal, który broni się w jednym zakręcie, broni się też w następnym. */
  guardAgain: 0.9,
  /** Rywal zwalnia bez widocznego powodu: jak często, do jakiej części zwykłej prędkości i na jak długo (s). */
  liftLikely: 0.1,
  liftPace: 0.97,
  liftTime: 3,
  /**
   * Odłożenie ataku na następny zakręt: nigdy przy takim zapasie (m), najwyżej tyle razy z rzędu i przy takiej wartości
   * późniejszej szansy względem obecnej. Taką część ataków, które w prognozie wyglądają na przegrane, kierowca
   * naprawdę wygrywa, więc nie odkłada ich zbyt łatwo.
   */
  sureMargin: 3,
  waitMost: 2,
  waitWorth: 0.85,
  attackLuck: 0.25,
  /** Objazd dwóch walczących aut: najpóźniej tyle sekund przed hamowaniem i z takim zapasem przed skrętem (m). */
  packUntil: 1.5,
  packClear: 1.5,
  /** Inny tor obrony niż zwykły musi dawać o tyle większą szansę utrzymania pozycji. */
  guardBetter: 0.05,
  /** Słabość rywala: z jakiej odległości ją widać (m), jak długo jest okazją (s) i o ile metrów śmielszy jest atak. */
  weakRange: 40,
  weakTime: 1.5,
  weakCourage: { save: 2, normal: 1.5, attack: 0.5, coolDown: 0 },
  /**
   * Pamięć o rywalu: z jakiej odległości (m) widać, jak wjeżdża w zakręt, ile zwykłych obserwacji waży założenie na start,
   * po jakim czasie (s) z obserwacji zostaje połowa i jaki wzrost przyczepności oznacza nowe opony.
   */
  studyRange: 30,
  memoryPrior: 2,
  memoryTime: 400,
  memoryTyres: 0.04,
  /**
   * Nauka na własnych przejazdach: największa poprawka (s), różnica, po której rywal jedzie już inaczej (s), najwięcej
   * pamiętanych prób, waga wątpliwości i jaka część doświadczenia przechodzi na tor jeszcze niepróbowany.
   */
  lessonMost: 0.8,
  lessonBroken: 0.4,
  lessonKeep: 3,
  lessonDoubt: 0.3,
  lessonShared: 0.6,
  /** O ile metrów pewniejszy musi być atak po wewnętrznej na rywala, który zawsze ją zamyka, i do kiedy (s przed hamowaniem). */
  memoryMetres: 6,
  memoryLate: 0.7,
  /** O tyle częściej niż zwykle zamyka wewnętrzną rywal, przy którym kierowca od razu zostaje na zewnątrz. */
  memorySure: 0.2,
  /**
   * Zwód: najmniejsze wytracanie prędkości w zakręcie (m/s), od kiedy do kiedy przed hamowaniem można go zacząć i kiedy
   * trzeba wracać (s), odstęp do rywala od i do (m), najmniejsze zbliżanie (m/s), miejsce wolne z tyłu (m) i ruch rywala
   * w bok, który jest już odpowiedzią (m).
   */
  feintBraking: 28,
  feintFirst: 3.6,
  feintLast: 2.2,
  feintBack: 1.2,
  feintNear: 8,
  feintFar: 24,
  feintClosing: 0.5,
  feintBehind: 25,
  feintAnswer: 0.8,
  /** Presja: od jakiego odstępu (s) rośnie i w ile sekund osiąga najwięcej albo znika. */
  pressureGap: 0.8,
  pressureRise: 15,
  pressureFall: 6,
  /** Sytuacja w wyścigu: o ile metrów pewniejsza albo śmielsza ma być decyzja. */
  boxNear: 500,
  boxCaution: 3,
  wornOut: 0.15,
  wornCaution: 1,
  chasedGap: 0.35,
  chasedCaution: 0.5,
  lastLap: 1,
  /**
   * Omijanie wody na prostej: ile sekund naprzód patrzy kierowca, jak ważą kałuże, mgła i samo odsunięcie, o ile lepsze
   * musi być nowe miejsce, jak długo (s) po ruchu jedzie prosto i ile sekund przed hamowaniem wraca na swój tor.
   */
  dodgeLook: 2,
  dodgeWater: 6,
  dodgeMist: 0.35,
  dodgeAway: 0.03,
  dodgeBetter: 0.08,
  dodgeHold: 1.2,
  dodgeUntil: 0.8,
  /** Mgła: od ilu sekund przed hamowaniem liczy się w pełni, ile waży wcześniej i jaka poprawa jest warta słowa w radiu. */
  mistNear: 3,
  mistFar: 0.4,
  mistNoted: 0.3,
  /** Mgła przed kierowcą: o ile metrów pewniejszy musi być atak i o ile sekund większy odstęp przed hamowaniem. */
  mistCaution: 1.5,
  mistDelay: 0.08,
  /** Woda w strefie hamowania po stronie ataku: ile metrów kosztuje metr drogi bez przyczepności. */
  wetBraking: 1,
  /** Zmienna pogoda: od tylu wody kierowca szuka lepszego miejsca na prostej, a od tylu nie dogrzewa opon za Safety Carem. */
  dodgeFrom: 0.05,
  columnWet: 0.35,
  /** O tyle mniej gazu w kałuży. */
  gentleGas: 0.25,
  /** Osobowość: o ile metrów śmielej atakuje najbardziej agresywny kierowca. */
  boldness: 1,
  /** Tyle metrów za szczytem broniący się jest znowu na linii wyścigowej. */
  releaseRun: 30,
  /** Nurkowanie i kontra: o tyle metrów auta mają być od siebie na szczycie zakrętu, licząc między zderzakami. */
  clearAtApex: 1.5,
  /** Kontra: ile metrów za zakrętem liczy się jej zysk i najwyżej ile metrów może wtedy zostać do rywala. */
  counterRun: 30,
  counterReach: 6,
  /** To samo za pojedynczym zakrętem: na prostej zostaje jeszcze cień aerodynamiczny, więc może zostać więcej. */
  straightReach: 14,
  /** O tyle lepszy musi być drugi tor (s na wyjściu albo m na szczycie), żeby kierowca zmienił dla niego plan. */
  betterRoute: 0.03,
  betterMetres: 0.7,
  /**
   * Wczesne odsunięcie przed hamowaniem: najpóźniej tyle sekund przed nim i gdy zbliża się do rywala co najmniej tak
   * szybko (m/s), a przed rywalem jedzie jeszcze ktoś albo nie.
   */
  earlyUntil: 0.8,
  earlyQueue: 2.5,
  earlyClosing: 5,
  /** Po każdej nieudanej próbie z tej samej strony na tym samym rywalu kierowca wymaga tylu metrów więcej. */
  weary: 1,
  wearyMost: 3,
  /**
   * Środek toru w poszukiwaniu miejsca: gdy do ataku brakuje najwyżej tylu metrów, z takiej odległości (m), najpóźniej
   * tyle sekund przed hamowaniem i nie dalej w bok od rywala niż tyle metrów, bo dalej kończy się jego cień.
   */
  probeShort: 4,
  probeRange: 32,
  probeUntil: 1,
  probeShade: 1.2,
  /** Obrona środkiem wystarcza, gdy atakującemu brakuje co najmniej tylu metrów. */
  mildThreat: -8,
  /** Z otwartym skrzydłem kierowca wychodzi zza rywala wcześniej i dopiero przed hamowaniem ocenia, czy zdąży. */
  drsCourage: -4,
  /** O ile metrów prognoza może się pogorszyć, zanim kierowca odpuści. */
  patience: { save: 0.5, normal: 1.5, attack: 3.5 },
  /**
   * Późne hamowanie w ataku, tylko tempo „Atakuj”: kierowca, któremu brakuje kilku metrów, hamuje o tyle później
   * i dolicza zapas. Gdy przekroczy w skręcie podaną część prędkości granicznej, nie mieści się w zakręcie i wyjeżdża
   * szeroko. Zwykłe hamowanie kończy się przy około 0,93 do 0,95 tej prędkości.
   */
  lateEntry: 0.963,
  lateReserve: 0.4,
  lateMost: 4,
  /** Tyle metrów opóźnienia auto jeszcze wytraca przed skrętem, a o tyle więcej próbuje kierowca bez precyzji. */
  lateSure: 1.85,
  lateBold: 0.8,
  /**
   * Jak szybko ta odwaga maleje na słabszych oponach: przy przyczepności 0,96 zostaje połowa, a poniżej 0,92 nic.
   * Bez tego na zużytych i gorących oponach kierowca wyjeżdżał szeroko dwa razy częściej.
   */
  lateWorn: 12,
  /** O ile metrów mniej ryzykuje kierowca po każdym własnym błędzie w tym wyścigu i ile zawsze zostaje. */
  lesson: 1,
  calmest: 0.5,
} as const;

/** Zderzenia. Prędkości zbliżania (m/s): od pierwszej jest uderzenie, od drugiej mocne uderzenie. */
export const CONTACT = {
  rear: [4, 11],
  side: [2, 5],
  /** Jaka część prędkości zbliżania wraca jako odbicie. */
  bounce: 0.2,
  /** Strata prędkości (m/s) przy otarciu i u auta, które uderzyło mocniej. */
  scrub: 0.8,
  strikerLoss: 4,
  /** Ile prędkości zabiera bariera na każdy m/s uderzenia w bok i od jakiego uderzenia jest o tym komunikat. */
  wallLoss: 1.2,
  /** Poniżej tej prędkości (m/s) banda już nie hamuje: auto ociera się o nią i odjeżdża wzdłuż niej. */
  wallCrawl: 1.5,
  wallHit: 1,
  /** Jaka część prędkości uderzenia wraca jako odbicie od bandy. */
  wallBounce: 0.35,
  /** Największa liczona prędkość uderzenia w bandę (m/s). */
  hitMost: 18,
  /** Gdzie bandy nie ma: hamowanie ruchu w bok (m/s²) i prędkość powrotu na węższe miejsce (m/s). */
  verge: 12,
  back: 5,
  /** Kolejne dotknięcia tej samej pary w tym czasie (s) to nadal jeden kontakt. */
  episode: 1.5,
} as const;

/**
 * Uszkodzenia. Progi w m/s prędkości zbliżania: od jakiej coś się psuje i przy jakiej część jest zniszczona. Zwykłe
 * otarcie bok w bok i lekkie dotknięcie zderzaka zostawia tylko rysy.
 */
/** Od takiej krzywizny (1/m) droga jest łukiem, w którym liczy się docisk. */
export const CORNER = 0.0025;

export const DAMAGE = {
  rear: [4, 13],
  side: [2.2, 7],
  wall: [2, 6.6],
  scratch: 0.6,
  /** Najmniejsza szkoda, gdy próg już jest przekroczony. */
  least: 0.15,
  /** Zawieszenie jest mocniejsze niż skrzydła. */
  arm: 0.55,
  /** Uderzenie w bok z taką siłą i większą niszczy zawieszenie: auto odpada. */
  wreck: 1.25,
  /** Od takiego stanu szkoda jest widoczna i działa, a potem średnia i poważna. */
  shows: 0.1,
  medium: 0.3,
  serious: 0.7,
  /** Zawieszenie w takim stanie: kierowca jedzie ostrożnie. */
  limp: 0.55,
  /** Ile części przyczepności zabiera zniszczona część. */
  cost: { wing: 0.1, arm: 0.12, rear: 0.13, rearFast: 0.02, floor: 0.1, loose: 0.8 },
  /** Od tej prędkości (m/s) w łuku liczy się docisk podłogi i po tylu m/s więcej działa w całości. */
  fastFrom: 42,
  fastOver: 28,
  /** Ile sekund na kilometr zabierają uślizgi i grzanie opon przy zniszczonej części. */
  slides: { rear: 0.3, floor: 0.15 },
  /** Kondycja opony zabrana przez uderzenie w koło: na jednostkę siły, i ile musi zostać. */
  tyre: 0.18,
  tyreLeft: 0.06,
  /** Od takiej różnicy położenia (m) uderzenie trafia w przód albo w tył auta, a nie w środek. */
  end: 1.4,
} as const;

/** Wyjazd poza linię jazdy i obrót. */
/** Pomyłki kierowców (`battle/error.ts`). */
export const ERROR = {
  /** Po tylu sekundach ciągłej presji albo tempa „Atakuj” napięcie jest pełne i przez tyle sekund schodzi do zera. */
  strainRise: 60,
  strainFall: 40,
  pushRise: 120,
  pushFall: 60,
  /** Od takiej chwilowej presji (0..1) liczy się, że rywal naprawdę siedzi na ogonie. */
  pressed: 0.5,
  /** Szansa na jedno mocne hamowanie: zawsze i dodatkowo przy pełnym obciążeniu z każdego powodu. */
  base: 0.0008,
  by: { strain: 0.006, push: 0.005, fight: 0.012, spray: 0.014, wet: 0.003, worn: 0.006 },
  composure: 0.35,
  precision: 0.2,
  /** Tempo z tej chwili: kto oszczędza, hamuje z zapasem i myli się rzadziej. */
  pace: { save: 0.5, normal: 1, attack: 1.2 },
  /** Od takiej siły (0..1) pomyłka to spóźnione hamowanie i szeroki wyjazd, o tyle metrów: najmniej i najwięcej. */
  wide: 0.2,
  least: 2.5,
  most: 7,
  /** Mniejsza blokuje koło co najmniej z taką siłą (0..1), tyle metrów przed skrętem. */
  lock: 0.75,
  lockAt: 35,
  /** Tylko hamowania z takiej odległości do skrętu (m) są na tyle długie, żeby się pomylić. */
  braking: 25,
  /** Udział najmocniejszych uślizgów tyłu, który kończy się obrotem, i jaka jego część zostaje na suchym torze. */
  spin: 0.003,
  spinDry: 0.2,
  /** Od takiej siły pomyłki (0..1) wyjazd kończy się obrotem. */
  snap: 0.8,
  /** Jaką część prędkości obrócone auto oddaje w bok; w zakręcie dochodzi tyle, co po pęknięciu opony (`BURST.bend`). */
  spinAway: 0.12,
} as const;

export const TROUBLE = {
  /** Ile metrów za krawędzią toru jest środek auta, gdy wyjechało szeroko i gdy się obróciło. */
  wideOut: 2.3,
  spinOut: 1.5,
  /** Na ile sekund jazdy naprzód kierowca patrzy na barierę i ile metrów chce od niej zostawić. */
  wallLook: 0.5,
  wallGap: 0.4,
  lateralSpeed: 8,
  /** Siła wynoszenia po spóźnionym hamowaniu (m/s²): najmniejsza, rosnąca z nadmiarem prędkości i największa. */
  widePush: 6.8,
  wideExcess: 125,
  widePushMost: 11,
  /** Udział zwykłej prędkości i hamulców na poboczu. */
  widePace: 0.84,
  /** ...i o ile wolniej, gdy pomyłka była największa. */
  rough: 0.35,
  wideBrake: 0.8,
  wideTime: 0.9,
  /** Opóźnienie podczas obrotu: stałe i rosnące z prędkością. */
  slide: 11,
  slideAero: 0.003,
  /** Prędkość na końcu poślizgu (m/s) i czas ustawienia się przodem do jazdy. */
  spinSpeed: 4,
  turnTime: 0.9,
  /** Przez tyle sekund inni nie widzą jeszcze, że auto wypadło z ręki: czas reakcji na niespodziankę. */
  surprise: 0.35,
  /** Po tylu sekundach czekania kierowca przyjmuje mniejszą lukę. */
  patience: 12,
  /** Poza torem auto traci część przyczepności i mocy. */
  offGrip: 0.55,
} as const;

export const GRID = {
  /** Odległość pierwszego pola od linii startu i rozstaw pól. */
  first: 7.5,
  spacing: 8,
  /** Przesunięcie pól w bok od osi prostej. */
  lateral: 2.7,
  /** Na tylu metrach po starcie auto przechodzi z pola startowego na linię jazdy. */
  mergeDistance: 260,
} as const;

export const START = {
  /** Co ile sekund zapala się kolejne z pięciu świateł. */
  lightInterval: 1,
  lights: 5,
  /** Ile sekund palą się wszystkie, zanim zgasną. */
  hold: 0.8,
} as const;

/** Odstęp punktów pomiaru czasu na torze (m). */
export const CHECKPOINT_SPACING = 50;
