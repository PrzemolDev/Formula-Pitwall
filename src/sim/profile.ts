/**
 * Profil prędkości: ile auto może jechać w każdym punkcie toru, żeby zdążyć zahamować
 * i zmieścić się w zakręcie. Liczony raz dla toru i zestawu parametrów.
 */
import { CAR, TEMPO, WET, type Tempo, type TempoParams } from './params.ts';
import { sample, type Lane, type Track } from './track.ts';

export const V_MAX = 110;

export const lateralLimit = (v: number): number => CAR.lateral + CAR.lateralAero * v * v;
export const brakeLimit = (v: number): number => {
  const a = CAR.brake + CAR.brakeAero * v * v;
  return a < CAR.maxBrake ? a : CAR.maxBrake;
};
export const resistance = (v: number): number => CAR.rolling + CAR.drag * v * v;

/** Jaka część przyczepności zostaje na przyspieszanie albo hamowanie, gdy auto skręca (koło tarcia). */
export function gripLeft(v: number, curvature: number, share: number): number {
  const used = (v * v * curvature) / (lateralLimit(v) * share);
  const left = 1 - used * used;
  return left > 0 ? Math.sqrt(left) : 0;
}

export interface SpeedProfile {
  readonly params: TempoParams;
  /** Największa bezpieczna prędkość w próbkach toru (m/s). */
  readonly speed: Float64Array;
  /** Profil następnego poziomu przyczepności i jaką część drogi do niego przejść (0..1). Bez tego profil jest dokładny. */
  readonly upper?: Float64Array;
  readonly part?: number;
}

const cache = new WeakMap<Lane, Map<string, SpeedProfile>>();

/** Bez podania toru jazdy liczy profil linii wyścigowej. */
export function speedProfile(track: Track, params: TempoParams, lane: Lane = track.lanes[0]): SpeedProfile {
  let byParams = cache.get(lane);
  if (!byParams) cache.set(lane, (byParams = new Map()));
  const key = `${params.lateral}|${params.brake}`;
  const known = byParams.get(key);
  if (known) return { params, speed: known.speed };

  const n = track.n;
  const speed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // v² * k = udział * (stała + docisk * v²)
    const den = lane.curvature[i]! - params.lateral * CAR.lateralAero;
    const v2 = den > 0 ? (params.lateral * CAR.lateral) / den : V_MAX * V_MAX;
    const v = Math.sqrt(v2);
    speed[i] = v < V_MAX ? v : V_MAX;
  }
  // przejście wstecz: dwa okrążenia wystarczą, żeby pętla się domknęła
  for (let j = 2 * n - 1; j >= 0; j--) {
    const i = j % n;
    const next = speed[(i + 1) % n]!;
    const grip = gripLeft(next, lane.curvature[i]!, params.lateral);
    const decel = params.brake * brakeLimit(next) * (0.12 + 0.88 * grip) + resistance(next);
    const v = Math.sqrt(next * next + 2 * decel * track.ds * lane.scale[i]!);
    if (v < speed[i]!) speed[i] = v;
  }
  const profile = { params, speed };
  byParams.set(key, profile);
  return profile;
}

/** Poziomy przyczepności, dla których powstają profile: co 0,04. Przyczepność 1 jest dokładnie jednym z nich. */
const LEVELS = 25;
/**
 * Prędkość w szybkim łuku rośnie z przyczepnością coraz szybciej, więc prosta między dwoma poziomami wychodziłaby
 * odrobinę za wysoko. O taką część kroku profil pośredni jest niższy i dzięki temu nigdy nie przekracza dokładnego:
 * na obu torach, od nowej miękkiej do skończonej i przegrzanej twardej opony, wystarcza 0,075.
 */
const CAUTION = 0.08;

const levels = new WeakMap<Lane, Map<TempoParams, Array<Float64Array | undefined>>>();

function levelSpeed(track: Track, tempo: TempoParams, level: number, lane: Lane): Float64Array {
  let byTempo = levels.get(lane);
  if (!byTempo) levels.set(lane, (byTempo = new Map()));
  let known = byTempo.get(tempo);
  if (!known) byTempo.set(tempo, (known = []));
  return (known[level] ??= speedProfile(track, withGrip(tempo, 1, level / LEVELS), lane).speed);
}

/** Tempo kierowcy na oponach o danej przyczepności: pace to jego własny mnożnik, który działa też na moc. */
export const withGrip = (p: TempoParams, pace: number, grip: number): TempoParams => ({
  lateral: p.lateral * pace * grip,
  brake: p.brake * pace * grip,
  traction: p.traction * pace * grip,
  power: p.power * pace,
});

const inRain: Readonly<Record<Tempo, TempoParams>> = {
  save: withGrip(TEMPO.save, 1, WET.hold),
  normal: withGrip(TEMPO.normal, 1, WET.hold),
  attack: withGrip(TEMPO.attack, 1, WET.hold),
};
/** Tempo na nowych oponach właściwych dla tego toru: podstawa każdego wzorca, z którym porównuje się auta. */
export const roadTempo = ({ wet, water }: Pick<Track, 'wet' | 'water'>, tempo: Tempo): TempoParams =>
  water && water.hold < 1 ? onHold(tempo, water.hold) : (wet ? inRain : TEMPO)[tempo];
/** Przy zmiennej pogodzie wzorzec zmienia się w kilku stopniach, a każdy powstaje raz. */
const holds = new Map<string, TempoParams>();
function onHold(tempo: Tempo, hold: number): TempoParams {
  const key = `${tempo} ${hold}`;
  let known = holds.get(key);
  if (!known) holds.set(key, (known = withGrip(TEMPO[tempo], 1, hold)));
  return known;
}

/**
 * Profil dla bieżącej przyczepności, która zmienia się co krok. Powstaje z dwóch sąsiednich gotowych profili, wspólnych
 * dla wszystkich aut, więc nie trzeba niczego liczyć od nowa. tempo: jedna ze stałych z params.ts.
 */
export function gripProfile(
  track: Track,
  tempo: TempoParams,
  pace: number,
  grip: number,
  lane: Lane = track.lanes[0],
): SpeedProfile {
  const params = withGrip(tempo, pace, grip);
  const at = pace * grip * LEVELS;
  const low = Math.floor(at);
  const speed = levelSpeed(track, tempo, low, lane);
  const rest = at - low;
  if (rest === 0) return { params, speed };
  return { params, speed, upper: levelSpeed(track, tempo, low + 1, lane), part: rest * (1 - CAUTION * (1 - rest)) };
}

export function profileSpeed(track: Track, p: SpeedProfile, s: number): number {
  const low = sample(track, p.speed, s);
  return p.upper ? low + (sample(track, p.upper, s) - low) * p.part! : low;
}
