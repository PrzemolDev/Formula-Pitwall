/**
 * Sędziowie: kto zawinił i jaka jest kara. Czyste funkcje na zapisanych faktach, więc decyzję można policzyć
 * jeszcze raz z samego zapisu incydentu i zawsze wyjdzie ta sama. Punkty winy są wyborem gry; FIA podaje tylko słowa.
 */
import { FIA, GAME } from './fia2025.ts';
import type { RuleId } from './types.ts';

/** Co wiadomo o jednej stronie zderzenia. */
export interface Party {
  /** Było z tyłu i próbowało wyprzedzić. */
  readonly attacking: boolean;
  /** Prawo do miejsca w tym zakręcie: ocena z wejścia w zakręt albo null, gdy jej nie było. */
  readonly entitled: boolean | null;
  /** Wjechało w zakręt za szybko, żeby zmieścić się na swoim torze jazdy. */
  readonly tooFast: boolean;
  /** Zmieniło kierunek podczas hamowania albo drugi raz na prostej. */
  readonly moved: boolean;
  /** Ile metrów zostawiło drugiemu autu do krawędzi toru. */
  readonly room: number;
  /** Nie panowało nad autem z cudzej winy albo stało obrócone. */
  readonly helpless: boolean;
}

export interface CollisionFacts {
  /** true: najechanie na tył, false: kontakt bokami. */
  readonly rear: boolean;
  readonly level: 1 | 2 | 3;
  readonly striker: Party;
  readonly struck: Party;
  /** Uderzający jechał w odcinku z żółtą flagą. */
  readonly yellow: boolean;
  readonly firstLap: boolean;
  /** Ile pozycji stracił poszkodowany do chwili decyzji. */
  readonly lostByStriker: number;
  readonly lostByStruck: number;
}

export type Outcome = 'none' | 'racing' | 'warning' | 'penalty';

export interface Ruling {
  readonly outcome: Outcome;
  /** Strona, której dotyczy decyzja, albo null, gdy nie ma winnego. */
  readonly guilty: 'striker' | 'struck' | null;
  readonly seconds: number;
  /** Udział winy tej strony, 0..1. */
  readonly share: number;
  readonly rule: RuleId;
  readonly reason: string;
  /** Kara odbywana w alei zamiast sekund: przejazd albo Stop & Go. */
  readonly pass?: PassKind;
}

/** drive: przejazd przez aleję bez zatrzymania, stop: zatrzymanie na 10 s bez obsługi. */
export type PassKind = 'drive' | 'stop';

/** Sekundy doliczane za karę, której kierowca nie odbył. */
export const missedPass = (kind: PassKind): number => (kind === 'drive' ? FIA.driveMissed : FIA.stopMissed);

/**
 * Kolejne kary tego samego kierowcy są coraz poważniejsze: dwie pierwsze czasowe, trzecia to przejazd przez aleję,
 * a następne Stop & Go. Dopóki przejazd czeka na odbycie, nowe przewinienie daje zwykłe sekundy, więc kary się nie
 * piętrzą. earlier: ile kar dostał wcześniej, waiting: czy ma już karę do odbycia.
 */
export function escalated(ruling: Ruling, earlier: number, waiting: boolean): Ruling {
  if (ruling.outcome !== 'penalty' || earlier < 2 || waiting) return ruling;
  const pass = earlier === 2 ? 'drive' : 'stop';
  return {
    ...ruling,
    pass,
    seconds: missedPass(pass),
    rule: 'KARA-03',
    reason: `${ruling.reason}, kara nr ${earlier + 1}`,
  };
}

interface Charge {
  readonly points: number;
  readonly reason: string;
  readonly rule: RuleId;
}

function charges(p: Party, other: Party, f: CollisionFacts, isStriker: boolean): Charge[] {
  if (p.helpless) return [];
  const out: Charge[] = [];
  const add = (when: boolean, points: number, reason: string, rule: RuleId = 'KARA-10'): void => {
    if (when) out.push({ points, reason, rule });
  };
  add(p.tooFast, 5, 'za późne hamowanie');
  add(p.moved, 4, 'zmiana kierunku podczas hamowania', 'KARA-11');
  add(f.rear && isStriker && (!other.helpless || f.yellow), 4, 'najechanie na tył');
  add(p.attacking && p.entitled === false, 3, 'atak bez prawa do miejsca');
  add(
    !f.rear && !p.attacking && other.entitled === true && p.room < GAME.roomNeeded,
    4,
    'nie zostawił miejsca rywalowi',
    'KARA-11',
  );
  add(!f.rear && isStriker, 1, 'zjechał na rywala');
  return out;
}

const sum = (list: readonly Charge[]): number => list.reduce((a, c) => a + c.points, 0);

export function collisionRuling(f: CollisionFacts): Ruling {
  const a = charges(f.striker, f.struck, f, true);
  const b = charges(f.struck, f.striker, f, false);
  const [pa, pb] = [sum(a), sum(b)];
  const total = pa + pb;
  const guilty = pa >= pb ? 'striker' : 'struck';
  const share = total === 0 ? 0.5 : Math.max(pa, pb) / total;
  const racing = (reason: string): Ruling => ({
    outcome: 'racing',
    guilty: null,
    seconds: 0,
    share,
    rule: 'WALKA-14',
    reason,
  });
  if (f.striker.helpless || f.struck.helpless) if (total === 0) return racing('kierowca nie panował nad autem');
  // sam ruch w stronę rywala to jeszcze nie wina: obaj jechali blisko siebie
  if (total < 3) return racing('żadna strona nie jest wyraźnie winna');
  if (share < GAME.predominant) return racing('wina po obu stronach');
  const main = [...(guilty === 'striker' ? a : b)].sort((x, y) => y.points - x.points)[0]!;
  const base = { guilty, share, rule: main.rule, reason: main.reason } as const;
  if (f.level === 1) return { ...base, outcome: 'none', seconds: 0, reason: `${main.reason}, bez skutków` };
  const lost = guilty === 'striker' ? f.lostByStruck : f.lostByStriker;
  const serious = f.level === 3 || lost > 0;
  // pierwsze okrążenie sędziowie oceniają o jeden stopień łagodniej
  if (f.firstLap)
    return serious
      ? { ...base, outcome: 'penalty', seconds: FIA.smallPenalty }
      : { ...base, outcome: 'warning', seconds: 0 };
  return { ...base, outcome: 'penalty', seconds: serious ? FIA.bigPenalty : FIA.smallPenalty };
}

/** Limity toru: count to numer tego wyjazdu w wyścigu. */
export function limitsRuling(count: number): Ruling {
  const base = { guilty: 'striker', share: 1, rule: 'LIMIT-02', reason: `wyjazd poza tor nr ${count}` } as const;
  if (count > FIA.limitWarnings) return { ...base, outcome: 'penalty', seconds: FIA.smallPenalty };
  return { ...base, outcome: count === FIA.limitWarnings ? 'warning' : 'none', seconds: 0 };
}

export interface AdvantageFacts {
  /** Pozycja została oddana. */
  readonly returned: boolean;
  /** Rywal wypadł, skończył wyścig albo nie skorzystał z okazji, więc nie ma komu oddać. */
  readonly rivalGone: boolean;
  /** Gracz świadomie kazał jej nie oddawać. */
  readonly kept: boolean;
}

/** Korzyść zdobyta poza torem albo pod żółtą flagą. Oddanie pozycji zawsze zamyka sprawę. */
export function advantageRuling(f: AdvantageFacts): Ruling {
  const base = { guilty: 'striker', share: 1 } as const;
  if (f.returned) return { ...base, outcome: 'none', seconds: 0, rule: 'WALKA-09', reason: 'pozycja oddana' };
  if (f.rivalGone)
    return { ...base, outcome: 'none', seconds: 0, rule: 'WALKA-09', reason: 'rywal nie mógł jej odebrać' };
  return f.kept
    ? {
        ...base,
        outcome: 'penalty',
        seconds: FIA.bigPenalty,
        rule: 'KARA-08',
        reason: 'świadomie zatrzymana korzyść',
      }
    : { ...base, outcome: 'penalty', seconds: FIA.smallPenalty, rule: 'KARA-08', reason: 'pozycja nie została oddana' };
}
