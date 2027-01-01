/**
 * Scenariusz „Wypadek w połowie”: w środku wyścigu, w losowym miejscu toru, jeden z bolidów prowadzonych przez grę wypada
 * z trasy, uderza w barierę, traci koło i odpada, a na tor wyjeżdża Safety Car. Miejsce wynika z ziarna wyścigu, więc u każdego
 * gracza jest takie samo. Bolid gracza nigdy nie jest wybierany.
 */
import { lockSeed, nextLuck } from './locks.ts';
import { CAR, CRASH } from './params.ts';
import { around } from './seen.ts';
import { halfAt, openAt, sample, wallAt, type Track } from './track.ts';
import type { CarState, RaceConfig } from './types.ts';

/** Dwie liczby od 0 do 1 z ziarna wyścigu, osobne dla każdego pytania. */
function lucky(config: RaceConfig, about: string): readonly [number, number] {
  const first = nextLuck(lockSeed(config.seed ?? 0, `wypadek/${about}`));
  return [first / 4294967296, nextLuck(first) / 4294967296];
}

/** Czy po tej stronie bariera stoi blisko na całej drodze, na której wypadnie bolid. */
function barrier(track: Track, distance: number, side: -1 | 1): boolean {
  for (let d = 0; d <= CRASH.runway; d += CRASH.grid) {
    const s = distance + d;
    if (openAt(track, s, side) || wallAt(track, s, side) > halfAt(track, s) + CRASH.close) return false;
  }
  return true;
}

/** Droga prowadzącego (m od linii startu), od której ma się zdarzyć wypadek: losowe miejsce, przy którym jest bariera. */
export function crashFrom(config: RaceConfig, track: Track): number {
  const { laps } = config;
  const start = ((laps - 1) / 2) * track.length;
  // w najkrótszym wyścigu Safety Car musi jeszcze zdążyć wyjechać przed prowadzącym
  const room = track.length * (laps <= CRASH.short ? CRASH.shortPart : 1);
  const places: number[] = [];
  for (let s = 0; s < room; s += CRASH.grid)
    if (barrier(track, start + s, -1) || barrier(track, start + s, 1)) places.push(s);
  return start + places[Math.floor(lucky(config, 'miejsce')[0] * places.length)]!;
}

/**
 * Auto, które właśnie teraz wypada z trasy, albo null. Wybierane jest auto gry najbliżej przed graczem, żeby wypadek było
 * widać. Czeka, aż jedzie szybko i nikogo nie ma obok; im dłużej to trwa, tym mniejsze są wymagania.
 */
export function crashVictim(config: RaceConfig, track: Track, cars: readonly CarState[], from: number): number | null {
  // drugi raz to się już nie zdarzy
  if (cars.some((c) => c.trouble?.cause === 'crash')) return null;
  const racing = (c: CarState): boolean => !c.out && c.finishTime === null;
  const lead = Math.max(...cars.map((c) => (racing(c) ? c.distance : -Infinity)));
  if (lead < from) return null;
  const waited = lead - from;
  const human = cars.filter((c, i) => !config.grid[i]!.rival && racing(c) && !c.pit);
  let best: { i: number; far: number } | null = null;
  cars.forEach((c, i) => {
    if (!config.grid[i]!.rival || !racing(c) || c.pit || c.burst || c.trouble || c.lap === 0) return;
    if (c.box?.lap === c.lap) return;
    const far = Math.min(
      ...human.map((h) => {
        const gap = around(h.distance, c.distance, track.length);
        return gap >= CRASH.ahead ? gap : CRASH.behind + Math.abs(gap);
      }),
      1e6 + i,
    );
    if (!best || far < best.far) best = { i, far };
  });
  const found = best as { i: number; far: number } | null;
  if (!found) return null;
  const car = cars[found.i]!;
  if (car.speed < (waited < CRASH.patience ? CRASH.speed : CRASH.slower)) return null;
  if (!barrier(track, car.distance, -1) && !barrier(track, car.distance, 1)) return null;
  const beside = cars.some(
    (c) => c !== car && !c.pit && Math.abs(around(car.distance, c.distance, track.length)) < CAR.length + CRASH.clear,
  );
  return beside && waited < CRASH.patience ? null : found.i;
}

/** Strona, na którą ucieka, i część prędkości uciekająca w bok. */
export function crashSlide(config: RaceConfig, track: Track, distance: number): { side: -1 | 1; angle: number } {
  const [a, b] = lucky(config, 'kierunek');
  const bend = sample(track, track.curvature, distance);
  // w zakręcie bolid ucieka na zewnątrz, chyba że bariera jest blisko tylko po drugiej stronie
  const wanted = Math.abs(bend) > CRASH.straight ? (bend > 0 ? -1 : 1) : a < 0.5 ? -1 : 1;
  const side = barrier(track, distance, wanted) ? wanted : (-wanted as -1 | 1);
  return { side, angle: CRASH.angle[0] + (CRASH.angle[1] - CRASH.angle[0]) * b };
}
