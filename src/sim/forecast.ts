/**
 * Prognoza opon: na ile okrążeń wystarczy ten komplet w każdym tempie. Czysta funkcja bieżącego stanu: niczego nie zmienia
 * i liczy tymi samymi wzorami co wyścig, dla auta jadącego samotnie linią wyścigową.
 */
import { DT, TEMPO, type Tempo } from './params.ts';
import { gripProfile } from './profile.ts';
import { queueMove } from './queue.ts';
import { mod, sample, type Track } from './track.ts';
import { ageTyres, tyreGrip, tyreLoad, type Tyres } from './tyres.ts';

/** Kawałek okrążenia: ile trwa i jakie obciążenie daje oponom. */
interface Piece {
  readonly time: number;
  readonly speed: number;
  /** Średnia czwarta potęga obciążenia (po drodze) i szósta (po czasie): od nich zależy zużycie i ciepło. */
  readonly fourth: number;
  readonly sixth: number;
}

/** Długość kawałka: około 40 m, czyli mniej niż sekunda jazdy. */
const PIECE = 40;
/** Dalej prognoza nie sięga. W długim wyścigu, w którym opony starczają na dłużej, granica rośnie razem z nimi. */
export const LONGEST_FORECAST = 30;

/** Na słabszych oponach auto dłużej jedzie na granicy przyczepności, a poniżej 6% kondycji inaczej niż przedtem, stąd trzy wzorce. */
const GOOD = 1;
const WEAK = 0.86;
const DONE = 0.72;

interface Laps {
  readonly good: readonly Piece[];
  readonly weak: readonly Piece[];
  readonly done: readonly Piece[];
}
/** Wzorce okrążeń zależą od geometrii, a nie od zużycia, więc wyścigi różnej długości mają wspólne. */
const cache = new WeakMap<Float64Array, Readonly<Record<Tempo, Laps>>>();

function lapsOf(track: Track): Readonly<Record<Tempo, Laps>> {
  let all = cache.get(track.x);
  if (!all) {
    const laps = (tempo: Tempo): Laps => ({
      good: drive(track, tempo, GOOD * track.hold),
      weak: drive(track, tempo, WEAK * track.hold),
      done: drive(track, tempo, DONE * track.hold),
    });
    cache.set(track.x, (all = { save: laps('save'), normal: laps('normal'), attack: laps('attack') }));
  }
  return all;
}

/** Jedno samotne okrążenie linią wyścigową na oponach o stałej przyczepności, podzielone na kawałki. */
function drive(track: Track, tempo: Tempo, grip: number): Piece[] {
  const profile = gripProfile(track, TEMPO[tempo], 1, grip);
  const plan = { params: profile.params, profile, startDistance: 0, startLateral: 0, heldAt: 0 };
  const now = { time: 1, endTime: 1 + DT, parking: null };
  const count = Math.round(track.length / PIECE);
  const sums = Array.from({ length: count }, () => ({ time: 0, way: 0, fourth: 0, sixth: 0 }));
  // z rozpędu: pomiar zaczyna się na linii, a tyle metrów wcześniej wystarcza, żeby nabrać zwykłej prędkości
  let car = { distance: -1500, speed: 60, acceleration: 0 };
  while (car.distance < track.length) {
    const { distance, speed, acceleration } = queueMove(track, [{ ...car, trail: [car] }], 0, plan, now);
    const piece = sums[Math.floor((distance / track.length) * count)];
    if (piece) {
      const load = tyreLoad({ speed, acceleration, bend: sample(track, track.lineCurvature, distance) }, grip);
      const fourth = load * load * load * load;
      piece.time += DT;
      piece.way += speed * DT;
      piece.fourth += fourth * speed * DT;
      piece.sixth += fourth * load * load * DT;
    }
    car = { distance, speed, acceleration };
  }
  return sums.map(({ time, way, fourth, sixth }) => ({
    time,
    speed: way / time,
    fourth: fourth / way,
    sixth: sixth / time,
  }));
}

/** Ile okrążeń (z ułamkiem) zostało do kondycji zero, gdyby od tej chwili jechać stale jednym z trzech temp. */
export function tyreForecast(
  track: Track,
  car: { readonly tyres: Tyres; readonly distance: number },
): Readonly<Record<Tempo, number>> {
  const laps = lapsOf(track);
  return {
    save: remaining(track, laps.save, car),
    normal: remaining(track, laps.normal, car),
    attack: remaining(track, laps.attack, car),
  };
}

/** To samo dla jednego tempa. */
export const lapsAt = (track: Track, car: { readonly tyres: Tyres; readonly distance: number }, tempo: Tempo): number =>
  remaining(track, lapsOf(track)[tempo], car);

/** Samotna jazda na jednym komplecie: ile okrążeń przetrwa i ile czasu zajmie ich dowolna część. */
export interface Stint {
  readonly laps: number;
  /** Czas (s) od teraz po tylu okrążeniach, nie więcej niż laps. */
  readonly time: (laps: number) => number;
}
/**
 * Z tego samego wzorca, co zasięg na ekranie, więc plan postojów i prognoza nigdy sobie nie przeczą. Liczy się raz na
 * krótkim życiu opony, a dłuższe jest równo stretch razy wolniejszym przejściem przez te same stany.
 */
export function stintOf(track: Track, car: { readonly tyres: Tyres; readonly distance: number }, tempo: Tempo): Stint {
  const pattern = lapsOf(track)[tempo];
  const seen: number[] = [];
  const pieces = pattern.good.length;
  // koce i dogrzewanie trwają okrążenie, a nie część życia opony, więc wzorzec zaczyna się od opon już rozgrzanych
  const warm = warmed(track, pattern, car);
  lapsLeft(shortOf(track), pattern, { tyres: warm, distance: car.distance }, seen);
  // czas całego okrążenia przy każdej przyczepności, żeby długi odcinek nie zależał od tego, w którym zakręcie był wzorzec
  const whole = (of: readonly Piece[]): number => of.reduce((sum, p) => sum + p.time, 0);
  const [good, weak, done] = [whole(pattern.good), whole(pattern.weak), whole(pattern.done)];
  let sum = 0;
  const clock = seen.map((grip) => {
    const lap =
      grip < WEAK
        ? weak + ((done - weak) * (WEAK - grip)) / (WEAK - DONE)
        : good + ((weak - good) * (GOOD - grip)) / (GOOD - WEAK);
    return (sum += lap / pieces);
  });
  return {
    laps: remaining(track, pattern, car),
    time: (laps) => {
      const at = Math.min((laps / track.stretch) * pieces, clock.length);
      const k = Math.floor(at);
      const before = k > 0 ? clock[k - 1]! : 0;
      const after = k < clock.length ? clock[k]! : before;
      return (before + (after - before) * (at - k)) * track.stretch;
    },
  };
}

/** Te same opony po dwóch okrążeniach w tym tempie, ale bez zużycia. */
function warmed(track: Track, { good }: Laps, { tyres, distance }: { tyres: Tyres; distance: number }): Tyres {
  const start = Math.floor((mod(distance, track.length) / track.length) * good.length);
  let now = tyres;
  for (let k = 0; k < 2 * good.length; k++) {
    const { fourth, sixth, speed, time } = good[(start + k) % good.length]!;
    now = { ...ageTyres(now, fourth, sixth, { speed, dirty: 0 }, track, time), wear: tyres.wear };
  }
  return now;
}

/** Ten sam tor ze zwykłym, krótkim życiem opon. */
const shorts = new WeakMap<Track, Track>();
function shortOf(track: Track): Track {
  const { stretch, asphalt } = track;
  if (stretch === 1) return track;
  let short = shorts.get(track);
  if (!short)
    shorts.set(track, (short = { ...track, stretch: 1, asphalt: { ...asphalt, wear: asphalt.wear * stretch } }));
  return short;
}
/** Od tylu okrążeń zwykłego życia opony przelicznik jest dokładny co do ułamka procentu. */
const QUICK_FROM = 3;
/** Do takiego wydłużenia (20 okrążeń) dokładne liczenie jest jeszcze tanie. */
const EXACT_UP_TO = 2;
/**
 * W długim wyścigu komplet starcza na kilkadziesiąt okrążeń, a liczenie ich kawałek po kawałku zacinałoby obraz. Zużycie
 * jest wtedy równo stretch razy wolniejsze, więc wystarczy krótki wzorzec i mnożenie. Końcówka liczy się dokładnie.
 */
function remaining(track: Track, laps: Laps, car: { tyres: Tyres; distance: number }): number {
  const { stretch } = track;
  if (stretch <= EXACT_UP_TO) return lapsLeft(track, laps, car);
  const quick = lapsLeft(shortOf(track), laps, car);
  return quick >= QUICK_FROM ? quick * stretch : lapsLeft(track, laps, car);
}

/** seen: gdy podane, zbiera przyczepność na początku każdego kawałka. */
function lapsLeft(
  track: Track,
  { good, weak, done }: Laps,
  car: { readonly tyres: Tyres; readonly distance: number },
  seen?: number[],
): number {
  let { tyres } = car;
  const start = Math.floor((mod(car.distance, track.length) / track.length) * good.length);
  const longest = LONGEST_FORECAST * track.stretch;
  for (let k = 0; k < longest * good.length; k++) {
    if (tyres.wear === 0) return k / good.length;
    const at = (start + k) % good.length;
    const grip = tyreGrip(tyres) / track.hold;
    seen?.push(grip);
    const last = grip < WEAK;
    const a = (last ? weak : good)[at]!;
    const b = (last ? done : weak)[at]!;
    const part = last ? (WEAK - grip) / (WEAK - DONE) : grip < GOOD ? (GOOD - grip) / (GOOD - WEAK) : 0;
    const mix = (of: keyof Piece): number => a[of] + (b[of] - a[of]) * part;
    tyres = ageTyres(tyres, mix('fourth'), mix('sixth'), { speed: mix('speed'), dirty: 0 }, track, mix('time'));
  }
  return longest;
}
