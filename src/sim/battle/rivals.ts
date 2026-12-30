/** Rywale prowadzeni przez grę: tempo według planu z konfiguracji i proste, stałe zasady obrony. Nic nie losują. */
import { zoneAhead } from '../corners.ts';
import { lapsAt } from '../forecast.ts';
import { BATTLE, CAR, compoundsOn, TEMPOS, type Tempo } from '../params.ts';
import { lastsTo, mustStop, suggested, type Worn } from '../pit/advice.ts';
import { plansFrom, stopNow } from '../pit/plan.ts';
import type { BoxOrder } from '../pit/state.ts';
import { around, type Seen } from '../seen.ts';
import type { Track } from '../track.ts';
import type { RivalPlan } from '../types.ts';

export function plannedTempo(plan: RivalPlan, distance: number, fallback: Tempo): Tempo {
  let tempo = fallback;
  for (const p of plan.tempos) if (distance >= p.from) tempo = p.tempo;
  return tempo;
}

type Stopping = Worn & { readonly stops: readonly BoxOrder[] | null };
/** Zjazdy, które rywal ma jeszcze przed sobą. Odłożony o jedno okrążenie wypada na bieżącym. */
const ahead = (plan: RivalPlan, car: Stopping): readonly BoxOrder[] => {
  const lap = Math.max(car.lap, 1);
  return (car.stops ?? plan.stops ?? []).map((s) => (s.lap === lap - 1 ? { ...s, lap } : s));
};

/** Tyle okrążeń zjazd może odbiec od planu, żeby reszta planu nadal miała sens. */
const NEAR_PLAN = 1;
/**
 * Dalsze zjazdy po zmianie opon. Postój zgodny z planem zostawia resztę planu, a każdy inny (Safety Car, uszkodzenie,
 * pęknięta opona) wymaga nowego rachunku od tego miejsca.
 */
export function stopsAfter(track: Track, laps: number, plan: RivalPlan, car: Stopping): readonly BoxOrder[] {
  if (!plan.stops) return [];
  const [next, ...rest] = ahead(plan, car);
  const lap = Math.round(car.distance / track.length);
  if (next?.compound === car.tyres.compound && Math.abs(next.lap - lap) <= NEAR_PLAN) return rest;
  return plansFrom(track, laps, car, 'normal', 1)[0]?.stops ?? [];
}

/** Czas do najbliższego auta z przodu na torze (s), z samego położenia i prędkości. */
export function timeAhead(
  cars: readonly { readonly distance: number; readonly speed: number; readonly pit: unknown; readonly out: unknown }[],
  i: number,
  length: number,
): number {
  const me = cars[i]!;
  let best = Infinity;
  for (const o of cars) {
    if (o === me || o.pit || o.out) continue;
    const gap = around(me.distance, o.distance, length);
    if (gap > 0 && gap < best) best = gap;
  }
  return best / Math.max(me.speed, 15);
}

/** Tyle okrążeń zapasu zostawia sobie rywal, gdy pilnuje opon. */
const SPARE = 0.25;

/**
 * Tempo z planu, ale bez zajeżdżania opon: gdy przy planowanym tempie nie dotrwałyby do zjazdu albo do mety, rywal zwalnia.
 * Gdy nawet spokojna jazda nie wystarczy, a zjazd jest jeszcze możliwy, jedzie swoje i zjeżdża wcześniej.
 * gap: sekundy do auta z przodu. Planowane oszczędzanie czeka, dopóki kierowca kogoś goni.
 */
export function rivalTempo(
  track: Track,
  laps: number,
  plan: RivalPlan,
  car: Stopping & { readonly box: BoxOrder | null },
  fallback: Tempo,
  gap = Infinity,
): Tempo {
  const wanted = plannedTempo(plan, car.distance, fallback);
  const planned = wanted === 'save' && gap < BATTLE.contact ? 'normal' : wanted;
  const lap = Math.max(car.lap, 1);
  const stop = car.box?.lap ?? ahead(plan, car).find((s) => s.lap >= lap)?.lap ?? laps;
  const need = stop - car.distance / track.length + SPARE;
  for (let k = TEMPOS.indexOf(planned); k >= 0; k--) if (lapsAt(track, car, TEMPOS[k]!) >= need) return TEMPOS[k]!;
  return stop === laps && lap < laps ? planned : 'save';
}

/**
 * Czy rywal może odłożyć zaplanowany zjazd o jedno okrążenie, bo teraz wyjechałby w korek: tylko raz i tylko wtedy, gdy
 * opony na pewno wytrzymają, także gdy wjazd okaże się zajęty i trzeba będzie jechać jeszcze jedno kółko. Wie o tym
 * tyle, ile pokazuje prognoza postoju na ekranie gracza.
 */
export function canWait(track: Track, laps: number, plan: RivalPlan, car: Stopping, tempo: Tempo): boolean {
  const lap = Math.max(car.lap, 1);
  const done = (car.stops ?? plan.stops)?.[0];
  if (done?.lap !== lap || lap + 2 >= laps) return false;
  const way = lap - car.distance / track.length + SPARE;
  return lapsAt(track, car, tempo) >= way + 1 && lapsAt(track, car, 'save') >= way + 2;
}

/** Zjazd rywala na tym okrążeniu: zaplanowany albo wymuszony przez opony. Null, gdy jedzie dalej. */
export function rivalStop(track: Track, laps: number, plan: RivalPlan, car: Stopping, tempo: Tempo): BoxOrder | null {
  const lap = Math.max(car.lap, 1);
  if (lap >= laps) return null;
  const stops = ahead(plan, car);
  const at = stops.findIndex((s) => s.lap === lap);
  if (at < 0 && !mustStop(track, laps, car, tempo)) return null;
  const next = stops[at];
  // opony z planu tylko wtedy, gdy dotrwają do następnego zjazdu albo do mety, a w ulewie nigdy te na suchy tor
  const until = stops[at + 1]?.lap ?? laps;
  const compound =
    next && compoundsOn(track).includes(next.compound) && lastsTo(track, next.compound, until - lap, 'normal')
      ? next.compound
      : suggested(track, laps - lap, 'normal');
  return { lap, compound };
}

/** Tyle sekund musi dać zjazd podczas neutralizacji, żeby rywal zmienił dla niego plan. */
const CHEAP_GAIN = 2;
/**
 * Tani zjazd podczas neutralizacji: rywal porównuje resztę wyścigu ze swoim najlepszym planem i zjeżdża od razu, gdy to
 * się opłaca. loss: ile ten postój kosztuje teraz, z tej samej prognozy, którą widzi gracz.
 */
export function cheapStop(track: Track, laps: number, car: Stopping, loss: number): BoxOrder | null {
  const lap = Math.max(car.lap, 1);
  const now = stopNow(track, laps, car, loss);
  if (!now) return null;
  const usual = plansFrom(track, laps, car, 'normal')[0];
  return !usual || now.time < usual.time - CHEAP_GAIN ? { lap, compound: now.compound } : null;
}

/**
 * Boost rywala: na prostej, gdy ma kogo gonić albo przed kim się bronić. Do ostatniego okrążenia zostawia sobie połowę
 * baterii, a potem wydaje resztę. Wie tylko to, co widać z toru, i ma ten sam zapas co gracz.
 */
export function wantsBoost(
  track: Track,
  laps: number,
  seen: readonly Seen[],
  i: number,
  plan: RivalPlan,
  car: { readonly lap: number; readonly energy: number; readonly boost: number },
): boolean {
  const me = seen[i]!;
  const last = car.lap >= laps;
  if (car.boost > 0 || car.lap < 1 || me.finished || me.speed < 45 || car.energy < (last ? 0.25 : 0.45)) return false;
  if (zoneAhead(track, me.distance).toBrake < me.speed * 3) return false;
  return seen.some((other, j) => {
    if (j === i || other.finished) return false;
    const gap = around(me.distance, other.distance, track.length);
    const chasing = gap > CAR.length + 1 && gap < me.speed * 0.7;
    const chased = plan.defends && -gap > CAR.length && -gap < me.speed * 0.4 && other.speed > me.speed;
    return chasing || chased;
  });
}

/**
 * Rywal broni się, gdy przed hamowaniem ktoś jest tuż za nim, ale jeszcze nie obok. Ten, kto pokazuje się po wewnętrznej,
 * jest groźniejszy, więc wystarcza większy odstęp. Pod dłuższą presją obrona zaczyna się wcześniej.
 */
export function wantsToDefend(track: Track, seen: readonly Seen[], i: number, plan: RivalPlan, pressure = 0): boolean {
  if (!plan.defends) return false;
  const me = seen[i]!;
  if (me.finished || me.speed < 50) return false;
  const z = zoneAhead(track, me.distance);
  const toBrake = z.toBrake / me.speed;
  if (toBrake < 1.6 || toBrake > 3.6 + pressure) return false;
  return seen.some((car, j) => {
    if (j === i || car.finished) return false;
    const gap = -around(me.distance, car.distance, track.length);
    const shown = (car.lateral - me.lateral) * z.zone.inside > 1.2 ? 0.15 : 0;
    return gap > CAR.length + 1 && gap < car.speed * (0.42 + shown + 0.1 * pressure) && car.speed > me.speed - 1;
  });
}
