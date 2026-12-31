/**
 * Co o aucie rywala widać z zewnątrz. Kierowca zna dokładnie tylko własne auto. O innych wie to, co widzi każdy: gdzie są,
 * jak szybko jadą i skręcają, czy hamują, co mają uszkodzone, na jakich oponach jadą i od kiedy. Polecenia tempa i obrony,
 * zamierzony tor jazdy, zamiar ataku i prawdziwy stan opon zostają w aucie, którego dotyczą.
 */
import { lapsAt, roadFor } from '../forecast.ts';
import { handling, type Damage } from '../damage.ts';
import { TYRES, type Compound } from '../params.ts';
import type { Seen } from '../seen.ts';
import { sample, type LaneId, type Track } from '../track.ts';
import { freshTyres, onWater, tyreGrip, type Tyres } from '../tyres.ts';

/** Na tyle sekund naprzód ruch w bok pokazuje, dokąd auto zjeżdża. */
const LOOK = 0.4;
/** O tyle metrów bliżej musi być inny tor niż linia wyścigowa, żeby uznać, że auto naprawdę nim jedzie. */
const DOUBT = 0.25;
const ROADS: readonly LaneId[] = [0, 1, -1, 2, -2, 5, -5];

/** Tor, którym jedzie auto, odczytany z samego ruchu. Zjazd, który jeszcze się nie zaczął, pozostaje nieznany. */
export function laneSeen(track: Track, car: Pick<Seen, 'distance' | 'speed' | 'lateral' | 'lateralSpeed'>): LaneId {
  const at = car.distance + car.speed * LOOK;
  const there = car.lateral + car.lateralSpeed * LOOK;
  let best: LaneId = 0;
  let least = Infinity;
  for (const id of ROADS) {
    const off = Math.abs(sample(track, track.lanes[id].lat, at) - there);
    if (off < least - DOUBT) [best, least] = [id, off];
  }
  return best;
}

const lives = new WeakMap<Track, Map<Compound, number>>();
/** Ile okrążeń zwykle wytrzymuje nowy komplet: wie to każdy, kto zna mieszankę. */
function lifeOf(on: Track, compound: Compound): number {
  const track = roadFor(on, compound);
  let known = lives.get(track);
  if (!known) lives.set(track, (known = new Map()));
  let life = known.get(compound);
  if (life === undefined)
    known.set(compound, (life = lapsAt(track, { tyres: freshTyres(compound, 0, 0), distance: 0 }, 'normal')));
  return life;
}

/** Rozgrzana opona: temperatury rywala nie widać, więc kierowca zakłada, że mieści się w oknie pracy. */
const warm = (track: Track, compound: Compound): number =>
  track.water ? (TYRES.compounds[compound].cold + TYRES.compounds[compound].hot) / 2 : track.wet ? 60 : 85;
/** Mniejszej kondycji nie da się odgadnąć z samej liczby okrążeń. */
const LEAST_WEAR = 0.1;

/** Przyczepność oceniona z mieszanki i liczby okrążeń, którą auto na niej przejechało. */
export function gripSeen(track: Track, { compound, set, fittedAt }: Tyres, distance: number): number {
  const laps = Math.max(0, distance - fittedAt) / track.length;
  const wear = Math.max(LEAST_WEAR, 1 - laps / lifeOf(track, compound));
  return tyreGrip({ compound, set, fittedAt, wear, temperature: warm(track, compound) });
}

/** To samo auto oczami innych. */
export const fromOutside = (track: Track, own: Seen, tyres: Tyres, damage: Damage): Seen => ({
  ...own,
  tempo: own.shown,
  lane: laneSeen(track, own),
  // wodę na torze i rodzaj opon rywala widzi każdy
  grip:
    gripSeen(track, tyres, own.distance) *
    handling(damage).hold *
    (own.water === undefined ? 1 : onWater(tyres.compound, own.water)),
  mode: 'free',
  rivalId: null,
});
