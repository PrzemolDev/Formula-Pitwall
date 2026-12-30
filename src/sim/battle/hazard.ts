/**
 * Nagłe hamowanie na prostej: ktoś z przodu zwalnia tam, gdzie zwykle się nie hamuje. Kierowca widzi to po ruchu aut,
 * a nie po czyichkolwiek poleceniach, i odpowiada w dwóch krokach. Najpierw liczy, jak mocno sam musi zwolnić, żeby się
 * zmieścić, i zaczyna to robić od razu, łagodnie. Potem szuka wolnej strony: takiej, na którą zdąży zjechać na całą
 * szerokość auta, także przed autami jadącymi obok i dojeżdżającymi z tyłu.
 */
import { CAR, DT, HAZARD } from '../params.ts';
import { braking, clamp } from '../motion.ts';
import type { Seen } from '../seen.ts';
import { sample, type Track } from '../track.ts';

/** Auto w tej ocenie: metry od kierowcy wzdłuż toru i położenie w poprzek, przeniesione na jego wysokość. */
export interface Near {
  readonly car: Seen;
  readonly gap: number;
  readonly lateral: number;
}

/** Zjazd na wolną stronę. over: kierowca już z niego zrezygnował i nie zaczyna drugiego, dopóki trwa zagrożenie. */
export interface Escape {
  readonly side: -1 | 1;
  readonly since: number;
  readonly over: boolean;
}

export interface Ahead extends Near {
  /** Jedzie śladem kierowcy albo zaraz na niego wjedzie. */
  readonly crosses: boolean;
  /** Prędkość, z którą zwykle się tędy jedzie; kto hamuje do niej, tylko dojeżdża do zakrętu. */
  readonly usual: number;
}

export interface Threat extends Near {
  /** Widoczne opóźnienie (m/s²), z którym prognoza prowadzi to auto dalej. */
  readonly slowing: number;
  /** Stałe opóźnienie, z którym ten kierowca zmieści się za nim (m/s²). */
  readonly need: number;
}

/**
 * Opóźnienie potrzebne, żeby nie dojechać do auta z przodu: ono hamuje jeszcze przez chwilę, a potem jedzie równo.
 * free: metry między zderzakami, v: prędkość własna, u i slowing: prędkość i opóźnienie tamtego auta.
 */
export function brakingNeed(
  free: number,
  v: number,
  u: number,
  slowing: number,
  goesOn: number = HAZARD.goesOn,
): number {
  const room = Math.max(free, 0.3);
  const time = slowing > 0 ? Math.min(goesOn, u / slowing) : 0;
  const least = u - slowing * time;
  const closing = v - u;
  if (closing > 0) {
    const now = slowing + (closing * closing) / (2 * room);
    // najbliżej będą jeszcze w trakcie jego hamowania
    if (closing <= (now - slowing) * time) return now;
  }
  const over = v - least;
  return over > 0 ? (over * over) / (2 * (room + (slowing * time * time) / 2)) : 0;
}

/** Od ilu kroków to auto widocznie hamuje bez przerwy; dalej niż ślad, który kierowca pamięta, nie sięga. */
function slowsFor({ speed, acceleration, trail }: Seen): number {
  if (!braking(speed, acceleration)) return 0;
  let steps = 0;
  while (steps < trail.length && braking(trail[steps]!.speed, trail[steps]!.acceleration)) steps++;
  return steps;
}

/**
 * Auta, które z przodu nagle zwalniają. toBrake: metry od kierowcy do zwykłego hamowania; bliżej niż ono to zwykły
 * dojazd do zakrętu, którym zajmuje się jazda za rywalem. ahead: auta z przodu, od najbliższego.
 */
export function threats(ahead: readonly Ahead[], speed: number, toBrake: number): Threat[] {
  const out: Threat[] = [];
  for (const near of ahead) {
    const { car, gap } = near;
    if (gap > HAZARD.range || car.official || car.finished) continue;
    if (toBrake - gap < car.speed * HAZARD.beforeZone) continue;
    if (!near.crosses || car.speed > near.usual * HAZARD.usual) continue;
    // auto między nami, które jedzie tym samym śladem, też będzie musiało zahamować i zajmie miejsce
    const between = ahead.filter((o) => o.gap < gap - CAR.length && Math.abs(o.lateral - near.lateral) < HAZARD.inWay);
    const steps = slowsFor(car);
    const seen = steps > HAZARD.notice ? -car.acceleration : 0;
    // im dłużej hamuje, tym pewniej będzie hamował dalej
    const goesOn = HAZARD.goesOnLeast + steps * DT * HAZARD.goesOnGrows;
    // wolniejsze auto, które już przyspiesza, zaraz przestanie być przeszkodą
    if (seen === 0 && (speed - car.speed < HAZARD.muchSlower || car.acceleration > 1)) continue;
    const free = gap - CAR.length - HAZARD.reserve - between.length * (CAR.length + HAZARD.reserve);
    out.push({
      ...near,
      slowing: seen,
      need: brakingNeed(free, speed, car.speed, seen, Math.min(goesOn, HAZARD.goesOn)),
    });
  }
  return out;
}

interface Way {
  readonly side: -1 | 1;
  /** Stałe opóźnienie (m/s²), dopóki auto nie zjedzie na wolną stronę. */
  readonly brake: number;
  readonly target: number;
}

/**
 * Czy po podanej stronie da się przejechać obok grupy, i jak mocno trzeba przy tym zwolnić. Prognoza prowadzi wszystkie
 * auta co 0,1 s: hamujące hamują dalej, reszta jedzie równo, a kierowca zjeżdża w bok nie szybciej, niż umie.
 */
export function way(
  track: Track,
  me: Seen,
  group: readonly Threat[],
  others: readonly Near[],
  side: -1 | 1,
  edge: number,
  spacing: number,
  most: number,
  /** Sam hamulec już nie wystarczy: kierowca skręca najmocniej, jak umie, i godzi się na mniejszy zapas. */
  urgent: boolean,
): Way | null {
  const line = track.lineLat;
  const here = sample(track, line, me.distance);
  let target = me.lateral;
  for (const o of group) {
    const at = o.lateral + side * spacing;
    if ((at - target) * side > 0) target = at;
  }
  if (target * side > edge) return null;
  const { step, steps, sideways } = HAZARD;
  const across = urgent ? HAZARD.acrossMost : HAZARD.across;
  const reserve = urgent ? HAZARD.reserveLeast : HAZARD.reserve;
  const bodies = others.map((o) => {
    const threat = group.find((g) => g.car === o.car);
    // kto jedzie za hamującym autem, zaraz sam zahamuje, nawet jeśli jeszcze tego nie widać
    const inFront = group.find((g) => g !== threat && g.gap > o.gap && Math.abs(g.lateral - o.lateral) < HAZARD.inWay);
    const pushed = inFront
      ? brakingNeed(inFront.gap - o.gap - CAR.length - HAZARD.reserve, o.car.speed, inFront.car.speed, inFront.slowing)
      : 0;
    return { o, slowing: Math.max(threat?.slowing ?? 0, o.gap > 0 ? pushed : 0) };
  });
  for (const share of urgent ? HAZARD.urgentEfforts : HAZARD.efforts) {
    const brake = share * most;
    let [x, v, y, w] = [0, me.speed, me.lateral, me.lateralSpeed];
    let there = false;
    let clear = true;
    const now = bodies.map(({ o, slowing }) => ({
      ...{ x: o.gap, v: o.car.speed, y: o.lateral, w: o.car.lateralSpeed },
      ...{ slowing, behind: o.gap <= 0, closing: o.car.speed - me.speed },
    }));
    for (let k = 1; k <= steps && clear; k++) {
      const t = k * step;
      const left = target - y;
      const fastest = Math.min(sideways, Math.sqrt(1.4 * across * Math.abs(left)));
      w += clamp((left < 0 ? -fastest : fastest) - w, -across * step, across * step);
      y += w * step;
      if (!there) {
        v = Math.max(v - brake * step, 5);
        there = Math.abs(target - y) < 0.35;
      }
      x += v * step;
      // jezdnia skręca razem z linią, więc krawędź liczy się względem niej
      const shift = sample(track, line, me.distance + x) - here;
      if (Math.abs(y + shift) > edge + 0.3) clear = false;
      for (const b of now) {
        if (t <= HAZARD.goesOn) b.v = Math.max(b.v - b.slowing * step, 3);
        b.x += b.v * step;
        // auto obok może jeszcze chwilę płynąć w bok
        b.y += b.w * Math.max(0, 1 - t) * step;
        const apart = Math.abs(b.y - y) - CAR.width;
        const long = Math.abs(b.x - x) - CAR.length;
        const need = b.behind && b.x < x ? HAZARD.behind + clamp(b.closing, 0, 15) * HAZARD.behindTime : reserve;
        if (apart < HAZARD.side && long < need) clear = false;
      }
    }
    if (clear) return { side, brake, target };
  }
  return null;
}
