/**
 * Decyzje dyrekcji wyścigu po wypadku: wystarczy żółta flaga, potrzebny jest VSC albo Safety Car. Czyste funkcje: ten sam
 * wypadek w tym samym miejscu zawsze daje tę samą decyzję. Gracz nie ma na nią żadnego wpływu.
 */
import { GAME } from './fia2025.ts';
import { allow, forbid, type Verdict } from './types.ts';

/** yellow: żółta flaga w odcinku, vsc: wszyscy zwalniają i odstępy zostają, sc: na tor wyjeżdża Safety Car. */
export type Response = 'yellow' | 'vsc' | 'sc';

export interface HazardFacts {
  /** O ile metrów środek auta jest za krawędzią jezdni; ujemne, gdy stoi na jezdni. */
  readonly outside: number;
  /** Odległość od linii wyścigowej (m). */
  readonly toLine: number;
  /** Z jaką prędkością (m/s) jedzie się tędy w wyścigu. */
  readonly speed: number;
  /** Siła uderzenia (m/s): od niej zależy, ile zostało odłamków i ile pracy mają służby. */
  readonly hit: number;
  /** Ile aut dojedzie tu w ciągu kilku sekund i ile ich jest jeszcze w wyścigu. */
  readonly coming: number;
  readonly running: number;
  /** Ile innych rozbitych aut czeka jeszcze na torze. */
  readonly others: number;
}

export interface Assessment {
  readonly response: Response;
  /** Suma punktów zagrożenia, od 0 do 17. */
  readonly points: number;
  /** Co przeważyło, słowami. */
  readonly reason: string;
}

/** Ocena zagrożenia według tabeli z RACE_DIRECTOR.md: miejsce, przeszkoda, prędkość, praca służb i ruch na torze. */
export function assess(f: HazardFacts): Assessment {
  const { hazard } = GAME;
  const onLine = f.outside < 0 && f.toLine < hazard.line;
  const near = f.outside < hazard.edge || f.toLine < hazard.nearLine;
  const place = onLine ? 3 : near ? 2 : 1;
  // rozbite auto stoi i samo nie odjedzie
  const obstacle = 3;
  const speed = f.speed >= hazard.fast ? 3 : f.speed >= hazard.medium ? 2 : 1;
  const work = f.hit >= hazard.hard || onLine ? 3 : 2;
  const traffic = f.coming >= Math.min(3, Math.max(2, f.running - 1)) ? 1 : 0;
  const points = place + obstacle + speed + work + traffic + Math.min(f.others, 1) * 2;
  const response: Response = onLine || points >= hazard.sc ? 'sc' : points >= hazard.vsc ? 'vsc' : 'yellow';
  const where = onLine ? 'auto stoi na linii jazdy' : near ? 'auto stoi przy samym torze' : 'auto stoi na poboczu';
  const pace = speed === 3 ? 'w bardzo szybkim miejscu' : speed === 2 ? 'w szybkim miejscu' : 'w wolnym miejscu';
  return { response, points, reason: `${where} ${pace}` };
}

export interface DeployFacts {
  /** Tor ma aleję, z której Safety Car może wyjechać. */
  readonly lane: boolean;
  /** Okrążenie, na którym Safety Car przejąłby lidera, i długość wyścigu. */
  readonly pickUp: number;
  readonly laps: number;
}

/** Safety Car ma sens tylko wtedy, gdy po jego zjeździe zostanie choć jedno okrążenie ścigania. */
export function safetyCarVerdict(f: DeployFacts): Verdict {
  if (!f.lane) return forbid('SC-01', 'tor nie ma alei serwisowej');
  if (f.pickUp >= f.laps) return forbid('SC-01', 'za mało okrążeń do mety');
  return allow('SC-01');
}
