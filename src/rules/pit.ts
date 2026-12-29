/** Przepisy alei serwisowej: kiedy wolno wezwać auto, zmienić zdanie i wypuścić je ze stanowiska. Czyste funkcje. */
import { allow, forbid, type Verdict } from './types.ts';

export interface BoxFacts {
  /** Okrążenie, na końcu którego auto ma zjechać, i bieżące; 0 przed przejazdem linii po starcie. */
  readonly lap: number;
  readonly current: number;
  readonly laps: number;
  /** Na bieżącym okrążeniu jest już za późno na nowe wezwanie. */
  readonly late: boolean;
  /** Auto jest już w alei albo tuż przed wjazdem, więc decyzji nie da się cofnąć. */
  readonly committed: boolean;
  readonly finished: boolean;
}

/** Nowe wezwanie albo zmiana opon. */
export function boxVerdict(f: BoxFacts): Verdict {
  if (f.finished) return forbid('BOX-01', 'wyścig już się skończył');
  if (f.committed) return forbid('BOX-02', 'auto już zjeżdża, decyzji nie da się zmienić');
  if (f.lap >= f.laps) return forbid('BOX-01', 'na ostatnim okrążeniu nie ma już zjazdu');
  if (f.lap < Math.max(f.current, 1)) return forbid('BOX-02', 'to okrążenie już minęło');
  if (f.lap === f.current && f.late) return forbid('BOX-02', 'za późno na to okrążenie, najbliższy zjazd za okrążenie');
  return allow('BOX-01');
}

/** Zjazd wyłącznie po karę: te same terminy co zwykły zjazd, ale nie podczas neutralizacji. */
export function serveVerdict(f: BoxFacts & { readonly owed: boolean; readonly neutral: boolean }): Verdict {
  if (!f.owed) return forbid('KARA-03', 'nie masz kary do odbycia w alei');
  if (f.neutral) return forbid('KARA-03', 'podczas neutralizacji nie odbywa się kary');
  return boxVerdict(f);
}

/** Odwołanie zjazdu. */
export const cancelVerdict = (committed: boolean): Verdict =>
  committed ? forbid('BOX-02', 'auto już zjeżdża, za późno na odwołanie') : allow('BOX-02');

export interface ReleaseFacts {
  /** Odległość do najbliższego auta, które nadjeżdża szybkim pasem, i odległość potrzebna, żeby nie musiało hamować. */
  readonly gap: number;
  readonly needed: number;
  /** Ktoś stoi na drodze wyjazdu ze stanowiska. */
  readonly blocked: boolean;
}

/** Bezpieczne wypuszczenie: nikt w alei nie może przez to hamować. */
export function releaseVerdict({ gap, needed, blocked }: ReleaseFacts): Verdict {
  if (blocked) return forbid('BOX-09', 'ktoś stoi na drodze wyjazdu');
  if (gap < needed) return forbid('BOX-09', 'nadjeżdża auto');
  return allow('BOX-09');
}
