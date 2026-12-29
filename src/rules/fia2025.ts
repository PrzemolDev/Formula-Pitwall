/**
 * Pakiet przepisów sezonu 2025 w zakresie etapu 2B. Osobno trzymamy to, co wynika z dokumentów FIA,
 * i to, co jest wyborem gry. Wersja trafia do zapisu wyścigu, więc stary zapis nie odtworzy się na nowych zasadach.
 */
export const RULESET = {
  id: 'fia-2025',
  version: '3B.1',
} as const;
export const rulesetName = `${RULESET.id}/${RULESET.version}`;

/** Z dokumentów FIA: wytyczne jazdy 4.1 (20.02.2025) i załącznik L do kodeksu ISC, rozdział IV. */
export const FIA = {
  /** Ile razy wolno zmienić kierunek w obronie na jednej prostej. */
  defensiveMoves: 1,
  /** Od jakiej straty (s) dublowane auto dostaje niebieskie światła: notatki dyrektora, Monza 2025. */
  blueFlagGap: 1.2,
  /** Koniec VSC: od zapowiedzi do zielonej flagi mija tyle sekund (art. 56.7). */
  vscEnding: [10, 15],
  /** DRS: strata na linii pomiaru musi być mniejsza niż tyle sekund (art. 22.1 d)... */
  drsGap: 1,
  /** ...a skrzydło działa dopiero po tylu pełnych okrążeniach (art. 22.1 c). */
  drsLockedLaps: 1,
  /** Limity toru: przy tylu wyjazdach ostrzeżenie, a za każdy następny kara (wytyczne jazdy, pkt D). */
  limitWarnings: 3,
  /** Kary czasowe doliczane do wyniku (art. 54.3 a i b). */
  smallPenalty: 5,
  bigPenalty: 10,
  /** Przejazd przez aleję i Stop & Go (art. 54.3 c i d): ile sekund stoi auto i ile dolicza się za nieodbytą karę. */
  stopAndGo: 10,
  driveMissed: 20,
  stopMissed: 30,
} as const;

/** Wybory gry, które nie są przepisami. */
export const GAME = {
  /** Obrona działa najwyżej tyle sekund. */
  defenceTime: 12,
  /** Obrona ma sens, gdy rywal jest z tyłu nie dalej niż tyle sekund. */
  defenceGap: 1.5,
  /** Tyle sekund przed hamowaniem jest ostatnia chwila na ruch obronny. */
  defenceLead: 0.1,
  /** Najwięcej aut obok siebie w zakręcie. */
  abreastInCorner: 2,
  /** Położenie lusterka względem środka auta (m): przybliżenie z naszego modelu bolidu. */
  mirror: 0.45,
  /** Położenie przedniej osi względem środka auta (m). */
  frontAxle: 1.72,
  /** O ile szybciej niż pozwala tor jazdy wolno wejść w zakręt, żeby manewr nadal był „pod kontrolą”. */
  controlledEntry: 1.04,
  /** Udział winy, od którego jedna strona jest „w przeważającej części winna” (art. 54.2 a podaje tylko słowa). */
  predominant: 0.7,
  /** Ile sekund po zdarzeniu gracz widzi, że sędziowie je odnotowali, i kiedy zapada decyzja. */
  notedAfter: 1,
  decidedAfter: 9,
  /** Ile miejsca (m) trzeba zostawić autu obok, które ma do niego prawo: szerokość auta. */
  roomNeeded: 2,
  /** Ile sekund ma kierowca na oddanie pozycji zdobytej poza torem. */
  giveBackTime: 30,
  /** Rywal dalej z tyłu niż tyle sekund stracił pozycję z innego powodu, więc nie ma czego oddawać. */
  giveBackGap: 3,
  /** Żółta flaga świeci jeszcze tyle sekund po usunięciu zagrożenia. */
  yellowTail: 2,
  /** Auto wolniejsze niż tyle m/s jest zagrożeniem. */
  slowCar: 8,
  /** Długość odcinka flagowego (m) i ostrzeżenie przed odcinkiem. */
  flagSector: 410,
  flagWarning: 150,
  /** Dyrekcja czeka tyle sekund od zatrzymania się rozbitego auta, zanim zdecyduje o VSC albo Safety Carze. */
  decision: 2.5,
  /**
   * Ocena zagrożenia: auto na linii jazdy, przy torze (m za krawędzią albo od linii jazdy), prędkość miejsca (m/s),
   * mocne uderzenie (m/s) i progi punktów. Punkty i progi są opisane w RACE_DIRECTOR.md.
   */
  hazard: { line: 2.6, edge: 0.7, nearLine: 5.2, medium: 40, fast: 65, hard: 6, soon: 10, vsc: 9, sc: 10 },
} as const;
