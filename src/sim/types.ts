import type { SkyChange, SkyPlan, SkyStart } from './weather.ts';
import { compoundsOn, type Compound, type Tempo } from './params.ts';
import type { LaneId } from './track.ts';
import type { Persona } from './battle/traits.ts';
import type { HelpKind } from './battle/help.ts';
import type { CrewStyle } from './pit/crew.ts';
import type { BoxOrder, PitRecord, PitState } from './pit/state.ts';
import type { Burst, Retired } from './burst.ts';
import type { Damage, Hit } from './damage.ts';
import type { RunOrder, SessionRules } from './quali.ts';
import type { PassKind } from '../rules/stewards.ts';
import type { Trouble } from './trouble.ts';
import type { Tyres } from './tyres.ts';

/** Zmiana tempa zaplanowana przed startem: od podanej drogi (m od linii startu) kierowca jedzie nowym tempem. */
export interface PlannedTempo {
  readonly from: number;
  readonly tempo: Tempo;
}

/** Zachowanie rywala bez gracza. Jest częścią konfiguracji, więc wyścig pozostaje w pełni powtarzalny. */
export interface RivalPlan {
  readonly tempos: readonly PlannedTempo[];
  /** Czy broni wewnętrznej, gdy ktoś go atakuje. */
  readonly defends: boolean;
  /** Zjazdy do boksu: na końcu którego okrążenia i po jakie opony. Bez listy rywal nie zjeżdża. */
  readonly stops?: readonly BoxOrder[];
  /** Usterka opony: droga (m od linii startu), na której pęka bez względu na zużycie. */
  readonly fault?: number;
}

export interface GridEntry {
  readonly driverId: string;
  /** Numer pola startowego od 0; pola są co 8 m. */
  readonly slot: number;
  /** Mnożnik przyczepności i mocy kierowcy, 1 = wzorcowy. */
  readonly pace: number;
  readonly tempo: Tempo;
  /** Mieszanka na starcie; bez wyboru pośrednia. */
  readonly tyres?: Compound;
  /** Plan rywala prowadzonego przez grę. Auto gracza go nie ma. */
  readonly rival?: RivalPlan;
  /** Osobowość kierowcy; bez niej zrównoważona. Zmienia decyzje, a nie osiągi. */
  readonly persona?: Persona;
  /** Numer stanowiska w alei. Bez niego decyduje pole startowe. Auta jednego zespołu mają ten sam numer. */
  readonly box?: number;
}

/** Komplet danych potrzebny do odtworzenia wyścigu. */
export interface RaceConfig {
  readonly trackId: string;
  readonly laps: number;
  readonly grid: readonly GridEntry[];
  /** Sesja bez wspólnego startu: trening albo kwalifikacje. Bez tego pola: wyścig. laps to wtedy dystans opon. */
  readonly session?: SessionRules;
  /** Dystans, do którego dopasowane są opony, gdy jest inny niż laps: sprint jedzie na oponach głównego wyścigu. */
  readonly tyreLaps?: number;
  /** Długość sesji w okrążeniach, do której dopasowany jest przebieg zmiennej pogody, gdy jest inna niż laps. */
  readonly skyLaps?: number;
  /** Pora dnia: tylko wygląd, bez wpływu na osiągi. Bez tego pola (stare zapisy): dzień. */
  readonly timeOfDay?: 'day' | 'night';
  /**
   * 'rain': ulewa przez cały wyścig, wszyscy na oponach W, bez DRS. 'dynamic': pogoda zmienia się w trakcie, a sky mówi,
   * co o niej wiadomo przed startem. Bez tego pola (stare zapisy): sucho.
   */
  readonly weather?: 'dry' | 'rain' | 'dynamic';
  readonly sky?: SkyStart;
  readonly skyPlan?: SkyPlan;
  /**
   * Ziarno pogody. Ma je tylko strona prowadząca wyścig, bo zdradza cały przebieg. Bez niego wyścig dostaje pogodę
   * z poleceń 'sky': tak jest u znajomych i w powtórce.
   */
  readonly skySeed?: number;
  /** 'crash': w połowie wyścigu jeden z bolidów prowadzonych przez grę rozbija się i wyjeżdża Safety Car. */
  readonly scenario?: 'none' | 'crash';
  /**
   * 'battle' (domyślnie): jazda obok siebie i wyprzedzanie. 'queue': jazda gęsiego dokładnie jak w wersji 0.1.1,
   * zachowana jako wzorzec do porównań.
   */
  readonly style?: 'battle' | 'queue';
  /** Osiągi bolidów wybrane przed startem, do opisu wyścigu: same liczby są w grid. Bez tego pola (stare zapisy): zróżnicowane. */
  readonly carPace?: 'equal' | 'near' | 'varied';
  /** Wyrównywanie rywalizacji (battle/help.ts). Bez tego pola: wyłączone. */
  readonly help?: HelpKind;
  /** 'on' (domyślnie): strefy jak w Monzy 2025. 'off': wyścig bez DRS. 'long': próbna, dłuższa strefa na starcie. */
  readonly drs?: 'on' | 'off' | 'long';
  /** false: kontakty nie zostawiają szkód. Tylko do prób porównawczych. */
  readonly damage?: boolean;
  /** 'full' (domyślnie): kontakt ma skutki. 'light': samo lekkie odbicie, bez wyjazdu, obrotu, szkód i kar za kolizje. */
  readonly contacts?: 'full' | 'light';
  /** Ziarno losowości (liczba całkowita, domyślnie 0): blokady kół i czasy pracy mechaników. To samo ziarno i te same polecenia dają ten sam wyścig. */
  readonly seed?: number;
  /** 'sure' (domyślnie): mechanicy nie popełniają błędów. 'real': czasem trzeba powtórzyć dokręcanie koła. */
  readonly crew?: CrewStyle;
  /** Ustawienia prób: kara nałożona przed startem i koło, które trzeba poprawić przy pierwszym postoju. */
  readonly trial?: {
    readonly penalties?: Readonly<Record<string, number>>;
    readonly passes?: Readonly<Record<string, PassKind>>;
    readonly retry?: Readonly<Record<string, number>>;
    /** Auto uszkodzone już na starcie. */
    readonly damage?: Readonly<Record<string, Partial<Damage>>>;
  };
}

/** Mieszanki, które wolno założyć przy tej pogodzie. */
export const compoundsFor = ({ weather }: Pick<RaceConfig, 'weather'>): readonly Compound[] =>
  compoundsOn({ wet: weather === 'rain', ...(weather === 'dynamic' && { water: {} }) });
/** Opony, na których auto rusza. */
export const startTyres = ({ weather }: Pick<RaceConfig, 'weather'>, { tyres }: Pick<GridEntry, 'tyres'>): Compound =>
  weather === 'rain' ? 'W' : (tyres ?? 'M');
/** Strefy DRS w tym wyścigu. W czasie ulewy cały system jest wyłączony, niezależnie od wyboru w menu. */
export const drsIn = ({ weather, drs }: Pick<RaceConfig, 'weather' | 'drs'>): 'on' | 'off' | 'long' =>
  weather === 'rain' ? 'off' : (drs ?? 'on');

/** Polecenie gracza. Krok mówi, od którego obliczenia działa, więc serwer i klient policzą to samo. */
export interface TempoCommand {
  readonly type: 'tempo';
  readonly step: number;
  readonly driverId: string;
  readonly tempo: Tempo;
}
/** Włącza obronę do końca najbliższego hamowania, najwyżej na 12 s. */
export interface DefendCommand {
  readonly type: 'defend';
  readonly step: number;
  readonly driverId: string;
}
export type DrsMode = 'auto' | 'manual';
/** DRS: wybór automatu albo trybu ręcznego oraz naciśnięcie przycisku. */
export interface DrsCommand {
  readonly type: 'drs';
  readonly step: number;
  readonly driverId: string;
  readonly drs: DrsMode | 'press';
}
/** Czy zatrzymać pozycję zdobytą poza torem. Bez tego polecenia kierowca oddaje ją sam. */
export interface KeepCommand {
  readonly type: 'keep';
  readonly step: number;
  readonly driverId: string;
  readonly on: boolean;
}
/** Decyzja dyrekcji o całym systemie DRS. driverId jest dowolnym autem z wyścigu, bo dotyczy wszystkich. */
export interface DirectionCommand {
  readonly type: 'direction';
  readonly step: number;
  readonly driverId: string;
  readonly drsEnabled: boolean;
}
/** Zjazd do boksu na końcu podanego okrążenia po podane opony. null odwołuje zjazd. */
export interface PitCommand {
  readonly type: 'pit';
  readonly step: number;
  readonly driverId: string;
  readonly compound: Compound | null;
  readonly lap: number;
  /** Czy wymienić przednie skrzydło; bez tego pola decyduje opłacalność. */
  readonly wing?: boolean;
}
/** Boost: jeden krótki impuls z baterii, od razu albo wcale. */
export interface BoostCommand {
  readonly type: 'boost';
  readonly step: number;
  readonly driverId: string;
}
/** Zjazd po karę przejazdu albo Stop & Go na końcu podanego okrążenia. Opon nikt wtedy nie zmienia. */
export interface ServeCommand {
  readonly type: 'serve';
  readonly step: number;
  readonly driverId: string;
  readonly lap: number;
}
/** Decyzja o pogodzie na najbliższe sekundy. Dotyczy wszystkich, więc driverId jest dowolnym autem z wyścigu. */
export interface SkyCommand extends SkyChange {
  readonly type: 'sky';
  readonly step: number;
  readonly driverId: string;
}
/** Decyzja w treningu albo w kwalifikacjach. */
export type RunCommand = RunOrder & {
  readonly type: 'run';
  readonly step: number;
  readonly driverId: string;
};
export type Command =
  | RunCommand
  | SkyCommand
  | BoostCommand
  | ServeCommand
  | TempoCommand
  | DefendCommand
  | DrsCommand
  | KeepCommand
  | DirectionCommand
  | PitCommand;

/** Polecenie gracza bez kroku i kierowcy: te dopisuje sesja. Decyzje dyrekcji nie należą do poleceń gracza. */
type Bare<C> = C extends Command ? Omit<C, 'step' | 'driverId'> : never;
export type Order = Bare<
  BoostCommand | ServeCommand | TempoCommand | DefendCommand | DrsCommand | KeepCommand | PitCommand | RunCommand
>;

export type Phase = 'countdown' | 'racing' | 'finished';

/**
 * free: jedzie swoje; tow: w cieniu rywala; attack: atakuje; beside: ma prawo do miejsca i jedzie obok w zakręcie;
 * yield: odpuszcza; defend: broni wewnętrznej.
 */
export type Mode = 'free' | 'tow' | 'attack' | 'beside' | 'yield' | 'defend';
export const MODES: readonly Mode[] = ['free', 'tow', 'attack', 'beside', 'yield', 'defend'];

export interface CarState {
  readonly driverId: string;
  /** Droga wzdłuż środka toru od linii startu; na polu startowym ujemna. */
  distance: number;
  /** Położenie w bok od środka jezdni. */
  lateral: number;
  /** Prędkość ruchu w bok (m/s), dodatnia w prawo. */
  lateralSpeed: number;
  speed: number;
  acceleration: number;
  tempo: Tempo;
  /** Tor jazdy, którym auto jedzie albo na który zjeżdża. */
  lane: LaneId;
  mode: Mode;
  /** Rywal, którego dotyczy mode. */
  rivalId: string | null;
  /** Czas wyścigu, do którego obowiązuje prośba o obronę, albo null. */
  defendUntil: number | null;
  /** Obrona jest wykonywana; false przy trwającej prośbie znaczy, że kierowca czeka na miejsce. */
  guarding: boolean;
  /** Bieżące okrążenie od 1; 0, dopóki auto nie minie linii po starcie. */
  lap: number;
  /** Czas wyścigu na początku bieżącego okrążenia. */
  lapStart: number;
  lapTimes: number[];
  /** Czasy sektorów bieżącego okrążenia. */
  sectors: number[];
  /** Tempo jest ograniczone przez auto z przodu. */
  held: boolean;
  /** Czas wyścigu, w którym rywal ostatnio ograniczył tempo. */
  heldAt: number;
  /** Czas na mecie albo null, jeśli kierowca nadal jedzie. */
  finishTime: number | null;
  /** Kolejność przejazdu przez linię mety. Miejsce w wynikach zależy jeszcze od kar. */
  finishPlace: number;
  /** Wyjazd poza linię albo obrót; null, gdy kierowca panuje nad autem. */
  trouble: Trouble | null;
  /** Otwarte skrzydło DRS. */
  drs: boolean;
  /** Bateria (0..1), reszta trwającego impulsu Boost w tych samych jednostkach (0: nie trwa), jego początek i ile ich było. */
  energy: number;
  boost: number;
  boostAt: number;
  boosts: number;
  /** Moc wsparcia użyta w ostatnim kroku (W/kg): do pokazania i do pomiarów. */
  spent: number;
  /** Suma kar (s), doliczana do wyniku: czasowe i te, których kierowca nie odbył jeszcze w alei. */
  penalty: number;
  /** Ile z tej sumy przypada na przejazd albo Stop & Go: tych sekund nie da się odstać przy zmianie opon. */
  passPenalty: number;
  /** Kara do odbycia w alei i ostatnie okrążenie, na końcu którego wolno po nią zjechać. */
  pass: { readonly kind: PassKind; readonly until: number } | null;
  /** Kontakty z rywalami. */
  contacts: number;
  /** Komplet na aucie. Zmienia go tylko fitTyres, a zużycie i temperaturę każdy krok wyścigu. */
  tyres: Tyres;
  /** Koło zablokowane przy hamowaniu: 0 lewe przednie, 1 prawe przednie, -1 żadne; ile sekund jeszcze i jak mocno (0..1). */
  locked: -1 | 0 | 1;
  lockFor: number;
  lockForce: number;
  /** Ile skutków ostatniej blokady jeszcze zostało w skręcie (0..1): po puszczeniu hamulca maleją do zera. */
  lockFade: number;
  /** Ciąg losowy tego auta do blokad kół i ostatnie hamowanie, przed którym kierowca już losował. */
  lockLuck: number;
  lockCorner: number;
  /** Uślizg tyłu przy dodawaniu gazu: ile sekund jeszcze, jak mocno (0..1), w którą stronę i osobny ciąg losowy. */
  slipFor: number;
  slipForce: number;
  slipSide: -1 | 0 | 1;
  slipLuck: number;
  slipCorner: number;
  /** Przyjęte wezwanie do boksu albo null. */
  box: BoxOrder | null;
  /** Przejazd przez aleję; null, gdy auto jest na torze. */
  pit: PitState | null;
  /** Pęknięta opona: auto wraca powoli do boksu. Znika po założeniu nowego kompletu. */
  burst: Burst | null;
  /** Uszkodzenia części i trwające zetknięcia, które już zostały policzone. */
  damage: Damage;
  hits: readonly Hit[];
  /** Auto rozbite i wycofane z wyścigu. */
  out: Retired | null;
  /** Zakończone przejazdy przez aleję. */
  pits: readonly PitRecord[];
  /** Rywal prowadzony przez grę: zjazdy, które ma jeszcze przed sobą po zmianie opon. Null, dopóki jedzie plan sprzed startu. */
  stops: readonly BoxOrder[] | null;
}

/**
 * defend: auto zaczęło zjeżdżać na wewnętrzną; hold: już ją trzyma; waiting: prośba przyjęta, kierowca czeka
 * na miejsce; refused: obrony nie będzie.
 */
export type EventKind =
  | 'attack'
  /**
   * Trening i kwalifikacje: wyjazd z garażu (reason: opony), wezwanie w ostatniej chwili, początek pomiaru, spóźniony
   * początek, czas okrążenia (lead: tysięczne sekundy, reason: best albo slower i miejsce), okrążenie, które już się nie
   * liczy, i czas skasowany na linii.
   */
  | 'run-go'
  | 'run-call'
  | 'run-late'
  | 'run-refused'
  | 'lap-start'
  /** Co dalej po próbie (reason: powód) i sektor, w którym ruch zabrał czas (lead). */
  | 'run-plan'
  | 'run-traffic'
  | 'lap-done'
  | 'lap-spoiled'
  | 'lap-void'
  /** Początek, koniec czasu i wyniki części (lead: jej numer od 0), odpadnięcie i kara za blokowanie (lead: pola). */
  | 'part-start'
  | 'part-flag'
  | 'part-end'
  | 'knocked-out'
  | 'impeding'
  | 'beside'
  | 'yield'
  | 'pass'
  | 'defend'
  | 'hold'
  | 'waiting'
  /** Kierowca przeszedł na drugą stronę rywala albo czeka na lepsze wyjście z zakrętu. */
  | 'switch'
  | 'plan'
  /** Środek toru w poszukiwaniu miejsca, nurkowanie po wewnętrznej i kontra z ciasnym wyjściem. */
  | 'probe'
  | 'dive'
  | 'cutback'
  /** Kierowca zauważył chwilową słabość rywala (reason: jaką). */
  | 'chance'
  /** Zwód: pokazanie się po wewnętrznej (inside: true) i powrót, gdy rywal zjechał bronić (false). */
  | 'feint'
  /** Ulewa: kierowca wyjechał z chmury wody za rywalem. */
  | 'spray'
  /** Dyrekcja wyłączyła DRS na mokrym torze albo przywróciła go, gdy linia wyschła. */
  | 'drs-wet'
  | 'drs-dry'
  | 'refused'
  /** Kontakt; lead to siła 1, 2 albo 3. driverId: kto uderzył, rivalId: kogo. */
  | 'contact'
  | 'wide'
  | 'spin'
  /** Zablokowane koło, które kosztowało drogę hamowania; lead to siła w procentach. */
  | 'lockup'
  /** Dotknięcie bariery; lead to siła 1, 2 albo 3. */
  | 'wall'
  /** Wyjazd poza limity toru; lead to numer wyjazdu. */
  | 'limits'
  /** Trzeba oddać pozycję, pozycja oddana, sprawa nieaktualna. */
  | 'giveback'
  | 'gaveback'
  | 'dropped'
  /** Sędziowie odnotowali incydent i podjęli decyzję; lead to sekundy kary. */
  | 'noted'
  | 'ruling'
  | 'yellow'
  | 'green'
  | 'drs'
  | 'drs-refused'
  /** Boost: ruszył (lead: ile impulsów zostało), odmowa i przerwanie (reason: powód). */
  | 'boost'
  | 'boost-refused'
  | 'boost-cut'
  /** Kondycja opon spadła do zera, raz na komplet; lead to numer kompletu. */
  | 'tyres-gone'
  /** Opona pękła (lead: 1, gdy auto wpadło w poślizg) i auto rozbite, wycofane z wyścigu. */
  | 'burst'
  | 'retired'
  /** Część auta właśnie weszła w gorszy stan (reason: część|strona|stan) i nowe skrzydło na miejscu. */
  | 'damage'
  | 'repaired'
  /**
   * Dyrekcja po wypadku; lead to punkty zagrożenia, reason to powód. hazard: wystarczy żółta flaga, cleared: służby
   * zabrały auto. VSC: ogłoszony, kończy się, zielona flaga. Safety Car: wezwany, prowadzi lidera, zostaje dłużej,
   * zjeżdża na końcu okrążenia, zielona flaga.
   */
  | 'hazard'
  | 'cleared'
  | 'vsc'
  | 'vsc-ending'
  | 'vsc-end'
  | 'sc'
  | 'sc-led'
  | 'sc-stays'
  | 'sc-in'
  | 'sc-end'
  /**
   * Opony spadły do jednego z progów (lead: 20, 10 albo 5 procent). reason: enough, gdy w tym tempie wystarczą do mety,
   * boxed, gdy zjazd jest już ustalony, last, gdy zjazdu przed metą już nie ma, a w pozostałych razach stop.
   */
  | 'tyres-low'
  /**
   * Boksy. Wezwanie (reason: opony, lead: okrążenie), odwołanie i odmowa (reason: powód), zjazd z toru, ogranicznik,
   * po straconym zjeździe lead odmowy to ryzyko opon: 0 dotrwają, 1 tylko w tempie Oszczędzaj, 2 raczej nie;
   * czekanie na zajęte stanowisko, zatrzymanie, początek kary (lead: sekundy) i pracy, wstrzymanie wyjazdu
   * (rivalId: kto nadjeżdża), zielone światło, koniec ogranicznika i powrót na tor (lead: strata w sekundach).
   */
  | 'pit-order'
  /** Zjazd po karę (reason: drive albo stop, lead: okrążenie), kara odbyta w alei i nieodbyta (lead: doliczone sekundy). */
  | 'serve-order'
  | 'served'
  | 'unserved'
  | 'pit-cancel'
  | 'pit-refused'
  | 'pit-entry'
  | 'pit-limit'
  | 'pit-queue'
  | 'pit-stop'
  | 'pit-penalty'
  | 'pit-service'
  | 'pit-hold'
  | 'pit-release'
  | 'pit-free'
  | 'pit-exit';

/** Zdarzenie walki: do komunikatów, raportu i późniejszych decyzji sędziów. */
export interface RaceEvent {
  readonly step: number;
  readonly time: number;
  readonly kind: EventKind;
  readonly driverId: string;
  readonly rivalId: string | null;
  /** Najbliższy zakręt. */
  readonly corner: string;
  readonly lap: number;
  /** Strona względem najbliższego zakrętu. */
  readonly inside: boolean;
  /** O ile metrów auto było przed rywalem. */
  readonly lead: number;
  readonly reason: string;
  /** Przepis, który rozstrzygnął, jeśli zdarzenie wynika z przepisu. */
  readonly rule: string | null;
}
