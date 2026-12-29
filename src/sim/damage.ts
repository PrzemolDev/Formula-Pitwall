/**
 * Uszkodzenia bolidu. Powstają wyłącznie z prawdziwego uderzenia: liczy się jego siła, kierunek i miejsce na aucie.
 * Nic nie jest losowane. Każda część ma dwie strony i stan od 0 (cała) do 1 (zniszczona).
 *
 * Skutki: przednie skrzydło pogarsza skręt, tylne wyjścia z zakrętów i stabilność, podłoga szybkie łuki, zawieszenie
 * prowadzenie w każdym zakręcie, a opona traci kondycję i dalej działa jej zwykła logika. Mechanicy wymieniają przednie
 * skrzydło i koła. Reszta zostaje do mety.
 */
import { clamp } from './motion.ts';
import { DAMAGE } from './params.ts';

/** wing: przednie skrzydło, rear: tylne, floor: podłoga, arm: zawieszenie, paint: rysy bez wpływu na jazdę. */
export const PARTS = ['wing', 'rear', 'floor', 'arm', 'paint'] as const;
export type Part = (typeof PARTS)[number];
/** Lewa i prawa strona auta. */
export type Sides = readonly [left: number, right: number];
/** null: część jest cała. */
export type Damage = Readonly<Record<Part, Sides>>;

export const INTACT: Damage = { wing: [0, 0], rear: [0, 0], floor: [0, 0], arm: [0, 0], paint: [0, 0] };

/**
 * Trwające uderzenie: z kim (rywal albo bariera), kiedy ostatnio i jak mocno najwyżej. Dopóki auta się stykają, liczy
 * się tylko nadwyżka ponad to, co już zostało policzone.
 */
export interface Hit {
  readonly by: string;
  readonly time: number;
  readonly hardest: number;
}

export type Place = 'nose' | 'middle' | 'tail';
export interface Blow {
  readonly place: Place;
  /** Strona auta: ile uderzenia przypada na lewą (0..1). */
  readonly left: number;
  /** wall: bariera, rear: najechanie jeden na drugiego, side: bok w bok. */
  readonly kind: 'wall' | 'rear' | 'side';
  /** Prędkość zbliżania (m/s). */
  readonly closing: number;
}

/** Siła uderzenia ponad zwykłe otarcie: 0 do 1, a przy bardzo mocnym więcej. */
export const force = ({ kind, closing }: Pick<Blow, 'kind' | 'closing'>): number => {
  const [from, full] = DAMAGE[kind];
  return Math.max(0, (closing - from) / (full - from));
};

type Loss = Partial<Record<Part, number>>;
/** Co psuje jedno uderzenie, zanim rozłoży się na strony. Do progu to samo otarcie: rysy. */
function losses(b: Blow): Loss {
  const f = force(b);
  if (f === 0) return { paint: b.closing > DAMAGE.scratch ? 0.35 : 0 };
  const strong = DAMAGE.least + (1 - DAMAGE.least) * f;
  const paint = 1;
  if (b.kind === 'rear') {
    return b.place === 'nose' ? { wing: strong, paint } : { rear: strong * 0.7, floor: strong * 0.35, paint };
  }
  // bok i bariera: najbardziej obrywa to, co jest najbliżej miejsca uderzenia
  if (b.place === 'nose') return { wing: strong * 0.8, arm: strong * DAMAGE.arm, paint };
  if (b.place === 'tail') return { rear: strong * 0.7, arm: strong * DAMAGE.arm, paint };
  return { floor: strong * 0.7, arm: strong * DAMAGE.arm * 0.6, paint };
}

/** Stan po uderzeniu. counted: siła, która w tym samym zetknięciu została już policzona. */
export function strike(d: Damage, blow: Blow, counted = 0): Damage {
  const all = losses(blow);
  const before: Loss = counted > 0 ? losses({ ...blow, closing: counted }) : {};
  const out: Record<Part, Sides> = { ...d };
  let changed = false;
  for (const part of PARTS) {
    const more = (all[part] ?? 0) - (before[part] ?? 0);
    if (more <= 0) continue;
    changed = true;
    const [l, r] = d[part];
    const right = 1 - blow.left;
    // uderzenie z jednej strony psuje przede wszystkim tę stronę
    out[part] = [
      Math.min(1, l + more * Math.min(1, blow.left * 1.6)),
      Math.min(1, r + more * Math.min(1, right * 1.6)),
    ];
  }
  return changed ? out : d;
}

export const whole = (d: Damage): boolean => PARTS.every((p) => d[p][0] === 0 && d[p][1] === 0);

/** Stan całej części: gorsza strona liczy się w całości, druga dokłada resztę. */
export const harmOf = ([l, r]: Sides): number => Math.min(1, Math.max(l, r) + 0.4 * Math.min(l, r));

/** none: cała, light: bez wpływu na wybór, medium: wolniej, ale można jechać, serious: część jest praktycznie stracona. */
export type Grade = 'none' | 'light' | 'medium' | 'serious';
export function gradeOf(sides: Sides): Grade {
  const harm = harmOf(sides);
  return harm < DAMAGE.shows ? 'none' : harm < DAMAGE.medium ? 'light' : harm < DAMAGE.serious ? 'medium' : 'serious';
}

/** Skutki dla jazdy jako mnożniki: 1 to auto całe. */
export interface Handling {
  /** Przyczepność w każdym zakręcie i na hamulcach: przednie skrzydło i zawieszenie. */
  readonly hold: number;
  /** Przyspieszanie na wyjściu z zakrętu: tylne skrzydło. */
  readonly traction: number;
  /** O jaką część wolniej w najszybszych łukach: podłoga i tylne skrzydło. */
  readonly fast: number;
  /** Ile razy łatwiej o uślizg tyłu. */
  readonly loose: number;
  /** Część przyczepności, którą opony mają do dyspozycji w całym aucie: od niej zależy, jak mocno się grzeją. */
  readonly tyres: number;
}
const FINE: Handling = { hold: 1, traction: 1, fast: 0, loose: 1, tyres: 1 };

export function handling(d: Damage): Handling {
  if (d === INTACT) return FINE;
  const { cost } = DAMAGE;
  const of = (p: Part): number => Math.max(0, harmOf(d[p]) - DAMAGE.shows) / (1 - DAMAGE.shows);
  const [wing, rear, floor, arm] = [of('wing'), of('rear'), of('floor'), of('arm')];
  const hold = (1 - cost.wing * wing) * (1 - cost.arm * arm);
  const fast = cost.floor * floor + cost.rearFast * rear;
  return {
    hold,
    traction: 1 - cost.rear * rear,
    fast,
    loose: 1 + cost.loose * rear,
    tyres: hold * (1 - 0.6 * cost.rear * rear) * (1 - 0.3 * fast),
  };
}

/** Jak bardzo w danym łuku liczy się docisk: 0 w wolnych zakrętach, 1 w najszybszych. */
export const downforce = (speed: number): number => clamp((speed - DAMAGE.fastFrom) / DAMAGE.fastOver, 0, 1);

/** Poważne uszkodzenie: kierowca jedzie najwyżej tak, jak przy Oszczędzaj. */
export const crippled = (d: Damage): boolean =>
  d !== INTACT && (harmOf(d.wing) >= DAMAGE.serious || harmOf(d.arm) >= DAMAGE.limp);
/** Auto nie da się prowadzić. */
export const undriveable = (d: Damage): boolean => harmOf(d.arm) >= 1;

/** Czy przednie skrzydło jest warte pracy mechaników. */
export const wingBroken = (d: Damage): boolean => harmOf(d.wing) >= DAMAGE.shows;
/** Nowe przednie skrzydło. Reszta auta zostaje taka, jaka była. */
export const newWing = (d: Damage): Damage => ({ ...d, wing: [0, 0] });

/** Najgorsza widoczna część: to o niej mówi ekran i inżynier. Przy remisie ważniejsza jest ta, którą można naprawić. */
export function worst(
  d: Damage,
): { readonly part: Exclude<Part, 'paint'>; readonly side: -1 | 0 | 1; readonly grade: Grade } | null {
  let best: Exclude<Part, 'paint'> | null = null;
  for (const part of ['wing', 'arm', 'rear', 'floor'] as const)
    if (harmOf(d[part]) >= DAMAGE.shows && (best === null || harmOf(d[part]) > harmOf(d[best]) + 0.05)) best = part;
  if (best === null) return null;
  const [l, r] = d[best];
  return { part: best, side: Math.abs(l - r) < 0.12 ? 0 : l > r ? -1 : 1, grade: gradeOf(d[best]) };
}
