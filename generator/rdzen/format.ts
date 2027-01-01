/**
 * Zapis projektu toru. Trzy rzeczy są rozdzielone i leżą w osobnych plikach:
 *
 *  tory-wlasne/<id>/zrodla/   dane źródłowe z mapy i terenu; edytor ich nie zmienia,
 *  tory-wlasne/<id>/projekt.json   decyzje i ręczne poprawki autora, czyli to, co opisuje ten plik,
 *  tory-wlasne/<id>/wynik/    tor dla gry, plan i raport, liczone od nowa z dwóch powyższych.
 *
 * Każda poprawka jest przypięta do miejsca na mapie, a nie do numeru metra trasy. Dzięki temu przesunięcie jednego
 * zakrętu nie rusza poprawek zrobionych gdzie indziej.
 */
import type { LonLat } from './uklad.ts';

export const FORMAT = 'formula-pitwall/tor-wlasny';
/** Rośnie, gdy zmienia się znaczenie zapisu. Starsze projekty przerabia `wczytajProjekt`. */
export const WERSJA_FORMATU = 1;
/** Rośnie, gdy ten sam projekt daje inny tor. Trafia do paczki i raportu. */
export const WERSJA_GENERATORA = 1;

export type Strona = 'lewa' | 'prawa';
/** Jak pewne są dane: zmierzone, policzone z innych danych albo wymyślone przez autora toru. */
export type Pewnosc = 'potwierdzone' | 'oszacowane' | 'autorskie';

/**
 * Jak trasa dochodzi do punktu: po jezdniach, po jezdniach i deptakach albo dorysowaną linią prosto z poprzedniego
 * punktu. Dorysowany odcinek nigdy nie powstaje sam, zawsze wybiera go autor.
 */
export type Droga = 'jezdnia' | 'deptak' | 'lacznik';
export interface PunktTrasy {
  readonly gdzie: LonLat;
  readonly droga: Droga;
  /** Opis dla człowieka, na przykład „rondo Gliwickie”. */
  readonly nazwa?: string;
  /** Rondo pod prąd: tylko na wyraźne życzenie, bo zwykle trasa jedzie nim tak jak samochody. */
  readonly podPrad?: boolean;
  /** Nazwa dorysowanej drogi do tego punktu, na przykład „Las”. Przechodzi na następne punkty tego samego łącznika. */
  readonly ulica?: string;
}

/** Wspólne dla poprawek: miejsce na mapie i długość odcinka (m), na którym poprawka działa w całości. */
export interface Miejsce {
  readonly gdzie: LonLat;
  readonly dlugosc: number;
  /** Na tylu metrach przed odcinkiem i za nim poprawka narasta i zanika. Domyślnie 30. */
  readonly przejscie?: number;
  readonly opis?: string;
}
/** Szerokość jezdni w wyścigu (m), od krawędzi do krawędzi. */
export interface PoprawkaSzerokosci extends Miejsce {
  readonly szerokosc: number;
}
/** Przesunięcie osi w bok (m), dodatnie w prawo. */
export interface PoprawkaOsi extends Miejsce {
  readonly wBok: number;
}
/** Promień, na którym oś jest wygładzana (m). Większy łagodzi zakręt i bardziej ścina jego wierzchołek. */
export interface PoprawkaLuku extends Miejsce {
  readonly promien: number;
}
/** Odległość bariery od krawędzi jezdni (m) albo brak bariery. */
export interface PoprawkaBariery extends Miejsce {
  readonly strona: Strona | 'obie';
  readonly odstep: number | null;
}
/** Szykana: jezdnia odchodzi w bok, wraca i kończy tam, gdzie zaczęła. */
export interface Szykana {
  readonly gdzie: LonLat;
  readonly wBok: number;
  readonly dlugosc: number;
  readonly opis?: string;
}

export interface Asfalt {
  /** Zwykła szerokość jezdni w wyścigu (m). Węziej robi się tylko tam, gdzie nie pozwalają domy albo poprawka. */
  readonly szerokosc: number;
  /** Zwykły promień wygładzania osi (m) i najmniejszy promień zakrętu, do którego generator dociąga oś. */
  readonly wygladzenie: number;
  readonly najmniejszyPromien: number;
  /** Zwykła odległość bariery od krawędzi jezdni (m) i zapas do ściany domu za barierą. */
  readonly bariera: number;
  readonly odDomu: number;
  readonly szerokosci: readonly PoprawkaSzerokosci[];
  readonly przesuniecia: readonly PoprawkaOsi[];
  readonly luki: readonly PoprawkaLuku[];
  readonly bariery: readonly PoprawkaBariery[];
  readonly szykany: readonly Szykana[];
}

/** Zakręt: puste listy oznaczają, że generator proponuje je sam. */
export interface ZakretProjektu {
  readonly nazwa: string;
  readonly gdzie: LonLat;
}
export interface StrefaDrs {
  readonly nazwa: string;
  readonly pomiar: LonLat;
  readonly poczatek: LonLat;
}
export interface Weekend {
  readonly start: LonLat | null;
  /** Końce pierwszego i drugiego sektora. Bez nich generator dzieli okrążenie na trzy części podobne czasem. */
  readonly sektory: readonly [LonLat, LonLat] | null;
  readonly zakrety: readonly ZakretProjektu[];
  /** null: generator szuka prostych sam. Pusta lista: tor bez DRS. */
  readonly drs: readonly StrefaDrs[] | null;
  /** Liczba okrążeń pełnego Grand Prix. Bez niej tyle, żeby wyszło trochę ponad 305 km. */
  readonly okrazenia?: number;
  readonly asfalt?: { readonly zuzycie: number; readonly grzanie: number };
  readonly odzysk?: number;
}

export interface Boksy {
  /** Strona toru, po której aleja odchodzi, i strona alei, po której stoją garaże. */
  readonly strona: Strona;
  readonly garaze: Strona;
  /** Gdzie aleja oddziela się od toru i gdzie do niego wraca. */
  readonly wjazd: LonLat;
  readonly wyjazd: LonLat;
  /** Punkty osi alei między wjazdem a wyjazdem, po kolei. Bez nich aleja biegnie równolegle do toru. */
  readonly przez: readonly LonLat[];
  /** Promień łuków alei (m). */
  readonly promien: number;
  /** Odległość osi alei od osi toru (m), gdy aleja biegnie przy torze. */
  readonly odToru: number;
  readonly stanowiska: number;
  readonly odstep: number;
  /** Miejsce środka rzędu stanowisk. */
  readonly srodek: LonLat;
  readonly ograniczenie: number;
  /** Plac, który ma być płaski i utwardzony: garaże, padok, trybuna. */
  readonly plac: readonly LonLat[];
  /** Miejsca obiektów przy boksach. Położenie, obrót (stopnie, zgodnie z zegarem od północy) i wymiary (m). */
  readonly obiekty: readonly ObiektBoksow[];
}
export interface ObiektBoksow {
  readonly rodzaj: 'trybuna' | 'kontrola' | 'podium' | 'vip' | 'ciezarowki' | 'medyczny' | RodzajModulu;
  readonly nazwa: string;
  readonly gdzie: LonLat;
  readonly obrot: number;
  readonly dlugosc: number;
  readonly szerokosc: number;
  readonly wysokosc: number;
}

/** Gotowe elementy, które autor stawia przy torze sam. Zwykłe bandy, siatki i tablice hamowania generator dokłada bez nich. */
export type RodzajModulu = 'bariera' | 'ogrodzenie' | 'tablica' | 'swiatla' | 'maszt';

/** Migające światło na modelu, na przykład sygnał wozu strażackiego. Widać je tylko w nocnym wyścigu. */
export interface SygnalModelu {
  /** Miejsce w osiach modelu (m): x w prawo, y w górę, z do tyłu. */
  readonly gdzie: readonly [number, number, number];
  readonly barwa: string;
  /** Promień lampy (m). */
  readonly rozmiar: number;
  /** Cały cykl (s) i przesunięcie w cyklu (0..1). Światło błyska raz na cykl. */
  readonly okres: number;
  readonly faza: number;
}
/** Własny model GLB w miejscu bryły z mapy albo obok niej. */
export interface ModelGlb {
  readonly plik: string;
  readonly nazwa: string;
  readonly gdzie: LonLat;
  /** Stopnie, zgodnie z zegarem od północy. */
  readonly obrot: number;
  readonly skala: number;
  /** Wysokość podstawy nad ziemią (m). */
  readonly uniesienie: number;
  /** Budynek z mapy, który model zastępuje. */
  readonly zamiast?: string | readonly string[];
  readonly sygnaly?: readonly SygnalModelu[];
  /** false: budynek tła. Kamera się przy nim nie odsuwa i nie ma go na liście zwiedzania. */
  readonly widok?: boolean;
  /** true: budynek jest na liście miejsc, ale kamera się przy nim nie odsuwa, bo stoi zaraz za innym. */
  readonly bezKamery?: boolean;
}
export interface Trybuna {
  readonly nazwa: string;
  readonly gdzie: LonLat;
  readonly strona: Strona;
  readonly dlugosc: number;
  readonly rzedy: number;
}
export type StylDomu = 'kamienica' | 'blok' | 'dom' | 'hala' | 'cegla';
export interface ZmianaBudynku {
  readonly id: string;
  readonly usun?: boolean;
  readonly wysokosc?: number;
  /** Barwa dachu. */
  readonly kolor?: string;
  /** Barwa ściany i rodzaj domu; bez nich generator dobiera je sam z rodzaju i wielkości budynku. */
  readonly sciana?: string;
  readonly styl?: StylDomu;
  readonly powod: string;
}
/** Plac z kostki albo płyt: barwa i wzór powtarzany od podanego środka. */
export interface Posadzka {
  readonly nazwa: string;
  readonly obrys: readonly LonLat[];
  readonly kolor: string;
  readonly wzor?: {
    /** Kręgi wokół środka, kratka kwadratowych ramek albo linie rozchodzące się od środka. */
    readonly rodzaj: 'kregi' | 'kratka' | 'promienie';
    readonly srodek: LonLat;
    /** Kierunek kratki od północy (stopnie). */
    readonly obrot: number;
    /** Odstęp powtórzeń i szerokość rysowanej linii (m). Przy promieniach odstęp mierzy się na podanym promieniu. */
    readonly co: number;
    readonly szerokosc: number;
    /** Jak daleko od środka sięgają kręgi, bok ramki w kratce albo promień, na którym mierzy się odstęp linii (m). */
    readonly rozmiar: number;
    readonly kolor: string;
  };
}

export interface Otoczenie {
  /** Budynki stoją tylko tak daleko od toru (m). */
  readonly pas: number;
  readonly budynki: readonly ZmianaBudynku[];
  readonly modele: readonly ModelGlb[];
  readonly trybuny: readonly Trybuna[];
  readonly moduly: readonly ObiektBoksow[];
  /** Miejsca, przy których kamera na chwilę się odsuwa. Własne modele przy torze są nimi same z siebie. */
  readonly widoki?: ReadonlyArray<{ readonly nazwa: string; readonly gdzie: LonLat; readonly wysokosc: number }>;
  /** Posadzki placów z rysunkiem widocznym z góry. */
  readonly posadzki?: readonly Posadzka[];
  /** Odcinki, na których domy dostają gzymsy, witryny i lukarny. */
  readonly szczegoly: readonly Miejsce[];
  /** Obszary oczyszczone z budynków, na przykład teren po fabryce. */
  readonly puste: ReadonlyArray<{ readonly obrys: readonly LonLat[]; readonly powod: string }>;
}

export interface Wariant {
  readonly nazwa: string;
  readonly opis: string;
  readonly trasa: {
    readonly punkty: readonly PunktTrasy[];
    /** Pętla domknięta: z ostatniego punktu wraca się do pierwszego, tak jak mówi droga pierwszego punktu. */
    readonly zamknieta: boolean;
    /** Miejsca, przez które trasa nie może przejść. */
    readonly wylaczone: ReadonlyArray<{ readonly gdzie: LonLat; readonly promien: number; readonly powod: string }>;
  };
  readonly asfalt: Asfalt;
  readonly weekend: Weekend;
  readonly boksy: Boksy | null;
  readonly otoczenie: Otoczenie;
  /** Uwagi autora, przepisywane do raportu: co jest zmianą wobec miasta i dlaczego. */
  readonly uwagi: readonly string[];
}

export type RodzajToru = 'uliczny' | 'mieszany' | 'wlasny';
export interface Projekt {
  readonly format: typeof FORMAT;
  readonly wersja: number;
  readonly id: string;
  readonly nazwa: string;
  readonly miejsce: string;
  readonly rodzaj: RodzajToru;
  readonly odniesienie: LonLat;
  readonly glowny: string;
  readonly warianty: Readonly<Record<string, Wariant>>;
}

export const NOWY_ASFALT: Asfalt = {
  szerokosc: 10,
  wygladzenie: 14,
  najmniejszyPromien: 11,
  bariera: 1.4,
  odDomu: 0.6,
  szerokosci: [],
  przesuniecia: [],
  luki: [],
  bariery: [],
  szykany: [],
};
export const NOWY_WARIANT: Wariant = {
  nazwa: 'Wariant A',
  opis: '',
  trasa: { punkty: [], zamknieta: false, wylaczone: [] },
  asfalt: NOWY_ASFALT,
  weekend: { start: null, sektory: null, zakrety: [], drs: null },
  boksy: null,
  otoczenie: { pas: 140, budynki: [], modele: [], trybuny: [], moduly: [], szczegoly: [], puste: [] },
  uwagi: [],
};
export const nowyProjekt = (
  id: string,
  nazwa: string,
  miejsce: string,
  rodzaj: RodzajToru,
  odniesienie: LonLat,
): Projekt => ({
  format: FORMAT,
  wersja: WERSJA_FORMATU,
  id,
  nazwa,
  miejsce,
  rodzaj,
  odniesienie,
  glowny: 'A',
  warianty: { A: NOWY_WARIANT },
});

/** Tylko takie identyfikatory nadają się na nazwę folderu i toru w grze. */
export const DOBRE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const punkt = (v: unknown): v is LonLat =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(v[0] as number) <= 180 &&
  Math.abs(v[1] as number) <= 85;

/** Czyta projekt z pliku. Rzuca błąd z wyjaśnieniem po polsku, gdy pliku nie da się użyć. */
export function wczytajProjekt(dane: unknown): Projekt {
  const p = dane as Partial<Projekt> | null;
  if (!p || typeof p !== 'object' || p.format !== FORMAT) throw new Error('To nie jest projekt toru Formula Pitwall.');
  if (typeof p.wersja !== 'number' || p.wersja > WERSJA_FORMATU)
    throw new Error(`Projekt zapisał nowszy generator (format ${p.wersja}). Zaktualizuj repozytorium.`);
  if (typeof p.id !== 'string' || !DOBRE_ID.test(p.id))
    throw new Error('Identyfikator projektu może mieć tylko małe litery, cyfry i myślniki.');
  if (!punkt(p.odniesienie)) throw new Error('Projekt nie ma punktu odniesienia.');
  if (!p.warianty || !Object.keys(p.warianty).length) throw new Error('Projekt nie ma ani jednego wariantu.');
  const warianty = Object.fromEntries(
    Object.entries(p.warianty).map(([k, w]) => {
      const pelny: Wariant = {
        ...NOWY_WARIANT,
        ...w,
        trasa: { ...NOWY_WARIANT.trasa, ...w.trasa },
        asfalt: { ...NOWY_ASFALT, ...w.asfalt },
        weekend: { ...NOWY_WARIANT.weekend, ...w.weekend },
        otoczenie: { ...NOWY_WARIANT.otoczenie, ...w.otoczenie },
      };
      if (pelny.trasa.punkty.some((q) => !punkt(q.gdzie)))
        throw new Error(`Wariant ${k} ma punkt trasy bez położenia.`);
      return [k, pelny];
    }),
  );
  const glowny = p.glowny && warianty[p.glowny] ? p.glowny : Object.keys(warianty)[0]!;
  return {
    ...{ format: FORMAT, wersja: WERSJA_FORMATU, id: p.id, nazwa: p.nazwa ?? p.id, miejsce: p.miejsce ?? '' },
    ...{ rodzaj: p.rodzaj ?? 'uliczny', odniesienie: p.odniesienie, glowny, warianty },
  };
}

/** Zapis zawsze w tej samej kolejności, więc ten sam projekt daje ten sam plik. */
export const zapiszProjekt = (p: Projekt): string => `${JSON.stringify(p, null, 2)}\n`;

/** Kopia wariantu pod nową literą. */
export function kopiaWariantu(p: Projekt, z: string, nazwa: string): { projekt: Projekt; klucz: string } {
  const klucz =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !p.warianty[l]) ?? `W${Object.keys(p.warianty).length + 1}`;
  return {
    projekt: { ...p, warianty: { ...p.warianty, [klucz]: { ...structuredClone(p.warianty[z]!), nazwa } } },
    klucz,
  };
}
