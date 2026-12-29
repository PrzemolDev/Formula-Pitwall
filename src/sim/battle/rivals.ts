/** Rywale prowadzeni przez grę: tempo według planu z konfiguracji i proste, stałe zasady obrony. Nic nie losują. */
import { zoneAhead } from '../corners.ts';
import { lapsAt } from '../forecast.ts';
import { CAR, compoundsOn, TEMPOS, type Tempo } from '../params.ts';
import { lastsTo, mustStop, suggested, type Worn } from '../pit/advice.ts';
import type { BoxOrder, PitRecord } from '../pit/state.ts';
import { around, type Seen } from '../seen.ts';
import type { Track } from '../track.ts';
import type { RivalPlan } from '../types.ts';

export function plannedTempo(plan: RivalPlan, distance: number, fallback: Tempo): Tempo {
  let tempo = fallback;
  for (const p of plan.tempos) if (distance >= p.from) tempo = p.tempo;
  return tempo;
}

type Stopping = Worn & { readonly pits: readonly PitRecord[] };
/**
 * Zjazdy z planu, które rywal ma jeszcze przed sobą. Wcześniejszy postój zastępuje ten zaplanowany, a odłożony o jedno
 * okrążenie wypada na bieżącym.
 */
const ahead = (plan: RivalPlan, car: Stopping): readonly BoxOrder[] => {
  const lap = Math.max(car.lap, 1);
  const left = plan.stops?.slice(car.pits.filter((p) => p.compound !== null).length) ?? [];
  return left.map((s) => (s.lap === lap - 1 ? { ...s, lap } : s));
};

/** Tyle okrążeń zapasu zostawia sobie rywal, gdy pilnuje opon. */
const SPARE = 0.25;

/**
 * Tempo z planu, ale bez zajeżdżania opon: gdy przy planowanym tempie nie dotrwałyby do zjazdu albo do mety, rywal zwalnia.
 * Gdy nawet spokojna jazda nie wystarczy, a zjazd jest jeszcze możliwy, jedzie swoje i zjeżdża wcześniej.
 */
export function rivalTempo(
  track: Track,
  laps: number,
  plan: RivalPlan,
  car: Stopping & { readonly box: BoxOrder | null },
  fallback: Tempo,
): Tempo {
  const planned = plannedTempo(plan, car.distance, fallback);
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
  const done = plan.stops?.[car.pits.filter((p) => p.compound !== null).length];
  if (done?.lap !== lap || lap + 2 >= laps) return false;
  const way = lap - car.distance / track.length + SPARE;
  return lapsAt(track, car, tempo) >= way + 1 && lapsAt(track, car, 'save') >= way + 2;
}

/** Zjazd rywala na tym okrążeniu: zaplanowany albo wymuszony przez opony. Null, gdy jedzie dalej. */
export function rivalStop(track: Track, laps: number, plan: RivalPlan, car: Stopping, tempo: Tempo): BoxOrder | null {
  const lap = Math.max(car.lap, 1);
  if (lap >= laps) return null;
  const next = ahead(plan, car).find((s) => s.lap === lap);
  if (!next && !mustStop(track, laps, car, tempo)) return null;
  const left = laps - lap;
  // miękkie z planu tylko wtedy, gdy dotrwają do mety, a w ulewie nigdy nie zakłada opon na suchy tor
  const compound =
    next && compoundsOn(track).includes(next.compound) && lastsTo(track, next.compound, left, 'normal')
      ? next.compound
      : suggested(track, left, 'normal');
  return { lap, compound };
}

/** Tani zjazd podczas neutralizacji: rywal, którego i tak czeka postój, zjeżdża od razu, o ile nowe opony dotrwają do mety. */
export function cheapStop(track: Track, laps: number, plan: RivalPlan, car: Stopping): BoxOrder | null {
  const lap = Math.max(car.lap, 1);
  const left = laps - lap;
  if (left < 1) return null;
  const planned = ahead(plan, car).some((s) => s.lap >= lap);
  if (!planned && lapsAt(track, car, 'normal') >= laps - car.distance / track.length + SPARE) return null;
  const compound = suggested(track, left, 'normal');
  return lastsTo(track, compound, left, 'save') ? { lap, compound } : null;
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
