/**
 * Harmonogram pracy mechaników. Cały postój jest znany w chwili zatrzymania auta: czasy wynikają ze skrótu ziarna
 * wyścigu, kierowcy, numeru postoju i koła, więc każdy komputer policzy to samo, a animacja, dźwięk i liczba klatek
 * niczego nie zmieniają. Jedyną niewiadomą zostaje wypuszczenie, bo zależy od ruchu w alei.
 */
import { textMark } from '../mark.ts';
import { STEPS_PER_SECOND } from '../params.ts';
import { CREW } from './params.ts';

/** Od kroku do kroku. */
export type Span = readonly [from: number, to: number];

export interface WheelWork {
  readonly gunOff: Span;
  readonly off: Span;
  readonly on: Span;
  readonly gunOn: Span;
  /** Drugie dokręcanie, gdy pierwsze nie chwyciło. */
  readonly retry: Span | null;
  /** Mechanik podnosi rękę: to koło jest gotowe. */
  readonly done: number;
}

/** Postój od zatrzymania do ruszenia. Wszystko w krokach symulacji od początku wyścigu. */
export interface Stop {
  readonly at: number;
  /** Ile kroków auto odbywa karę, zanim wolno je dotknąć. */
  readonly penalty: number;
  /** Początek pracy: po karze, a bez niej w chwili zatrzymania. */
  readonly service: number;
  readonly frontUp: Span;
  readonly rearUp: Span;
  /** Kolejność kół: przednie lewe, przednie prawe, tylne lewe, tylne prawe. */
  readonly wheels: readonly [WheelWork, WheelWork, WheelWork, WheelWork];
  /** Wymiana przedniego skrzydła albo null, gdy mechanicy go nie ruszają. */
  readonly nose: { readonly off: Span; readonly on: Span } | null;
  /** Auto wraca na ziemię. */
  readonly down: Span;
  /** Praca skończona: można jechać, jeśli droga jest wolna. */
  readonly ready: number;
  /** Zielone światło albo null, dopóki auto czeka. */
  readonly release: number | null;
}

export type CrewStyle = 'sure' | 'real';

/** Liczba od 0 do 1 z nazwy: zamiast losowania. */
export const chance = (name: string): number => {
  // samo FNV słabo miesza ostatnie znaki, dlatego skrót przechodzi jeszcze przez końcowe mieszanie
  let h = textMark(name);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const pick = ([lo, hi]: readonly [number, number], name: string): number => Math.round(lo + (hi - lo) * chance(name));

export interface StopOrder {
  /** Krok zatrzymania i kara do odbycia w sekundach. */
  readonly at: number;
  readonly penalty: number;
  /** Ziarno wyścigu, kierowca i numer postoju. */
  readonly key: string;
  readonly crew: CrewStyle;
  /** Próba: koło, przy którym dokręcanie trzeba powtórzyć. */
  readonly forceRetry?: number;
  /** Wymienić przednie skrzydło. */
  readonly wing?: boolean;
}

export function planStop({ at, penalty, key, crew, forceRetry, wing }: StopOrder): Stop {
  const waiting = Math.round(penalty * STEPS_PER_SECOND);
  const service = at + waiting;
  const start = service + CREW.reaction;
  const frontUp: Span = [start, start + pick(CREW.frontJack, `${key}:przód`)];
  const rearUp: Span = [start + 2, start + 2 + pick(CREW.rearJack, `${key}:tył`)];
  const raised = Math.max(frontUp[1], rearUp[1]);
  const slip =
    forceRetry ?? (crew === 'real' && chance(`${key}:błąd`) < CREW.retryChance ? pick([0, 3], `${key}:koło`) : -1);
  const wheels = [0, 1, 2, 3].map((k): WheelWork => {
    const name = `${key}:${k}`;
    const gunOff: Span = [start + 1, start + 1 + pick(CREW.gunOff, `${name}:odkręca`)];
    const free = Math.max(gunOff[1], raised);
    const off: Span = [free, free + pick(CREW.off, `${name}:zdejmuje`)];
    const on: Span = [off[1], off[1] + pick(CREW.on, `${name}:zakłada`)];
    const gunOn: Span = [on[1], on[1] + pick(CREW.gunOn, `${name}:dokręca`)];
    const again = gunOn[1] + pick(CREW.retryPause, `${name}:przerwa`);
    const retry: Span | null = k === slip ? [again, again + pick(CREW.retryGun, `${name}:poprawia`)] : null;
    return { gunOff, off, on, gunOn, retry, done: retry ? retry[1] : gunOn[1] };
  }) as unknown as Stop['wheels'];
  // skrzydło zdejmuje się dopiero z podniesionego przodu, równolegle z pracą przy kołach
  const loose = frontUp[1] + (wing ? pick(CREW.noseOff, `${key}:skrzydło`) : 0);
  const nose = wing
    ? ({ off: [frontUp[1], loose], on: [loose, loose + pick(CREW.noseOn, `${key}:nowe`)] } as const)
    : null;
  const last = Math.max(...wheels.map((w) => w.done), nose?.on[1] ?? 0);
  const down: Span = [last + CREW.confirm, last + CREW.confirm + CREW.down];
  return {
    at,
    penalty: waiting,
    service,
    frontUp,
    rearUp,
    wheels,
    nose,
    down,
    ready: down[1] + CREW.ready,
    release: null,
  };
}

/** Krok, który nigdy nie nadejdzie: przy Stop & Go mechanicy nie dotykają auta. */
const NEVER = 1e9;
const NEVER_SPAN: Span = [NEVER, NEVER];
const UNTOUCHED: WheelWork = {
  ...{ gunOff: NEVER_SPAN, off: NEVER_SPAN, on: NEVER_SPAN, gunOn: NEVER_SPAN },
  ...{ retry: null, done: NEVER },
};

/** Stop & Go: auto stoi podany czas i rusza bez żadnej obsługi. */
export function planPenalty(at: number, seconds: number): Stop {
  const penalty = Math.round(seconds * STEPS_PER_SECOND);
  return {
    ...{ at, penalty, service: at + penalty, frontUp: NEVER_SPAN, rearUp: NEVER_SPAN, down: NEVER_SPAN },
    wheels: [UNTOUCHED, UNTOUCHED, UNTOUCHED, UNTOUCHED],
    nose: null,
    ...{ ready: at + penalty, release: null },
  };
}

/** Auto czeka w sesji na swoim stanowisku: nikt przy nim nie pracuje, a ruszy dopiero, gdy dostanie nową chwilę ready. */
export const planWait = (at: number): Stop => ({ ...planPenalty(at, 0), service: NEVER, ready: NEVER });
/** Auto czeka w garażu na swój wyjazd w treningu albo kwalifikacjach: nikt go nie obsługuje. */
export const resting = (stop: Stop | null | undefined): boolean => stop?.service === NEVER;

/** Średni czas samej obsługi (s), do prognozy: dokładny wynik gracz pozna dopiero na stanowisku. */
const average = (wing: boolean): number => {
  let sum = 0;
  for (let k = 0; k < 200; k++) sum += planStop({ at: 0, penalty: 0, key: `średnia:${k}`, crew: 'sure', wing }).ready;
  return sum / 200 / STEPS_PER_SECOND;
};
export const usualService = average(false);
/** O ile dłużej trwa postój z wymianą przedniego skrzydła (s). */
export const wingTime = average(true) - usualService;
