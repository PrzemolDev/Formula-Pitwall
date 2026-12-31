/**
 * Gdzie leżą tarki: jedna reguła dla obrazu i dla symulacji. Obraz rysuje z niej tarki (src/render/scene/city/world.js),
 * a kierowca wie, na ile wolno wjechać kołami, gdy to skraca drogę albo poprawia wyjście z zakrętu.
 */
import { pitLane } from './pit/lane.ts';
import { halfAt, mod, smoothLoop, wallFace, type Track } from './track.ts';

/** Szerokość tarki po wewnętrznej i na wyjściu (m). */
export const KERB_WIDTH = { inner: 1.5, outer: 1.25 } as const;
export type KerbKind = keyof typeof KERB_WIDTH;

/**
 * Rodzaj tarki po danej stronie albo null. k: krzywizna drogi w tym miejscu, before i after: wygładzona krzywizna
 * KERB_BEFORE próbek toru wcześniej i KERB_AFTER dalej (próbka ma około 2,5 m).
 */
export function kerbKind(k: number, before: number, after: number, side: number): KerbKind | null {
  if (k * side > 0.0045) return 'inner';
  return -before * side > 0.0055 || -after * side > 0.008 ? 'outer' : null;
}
/** O tyle próbek wcześniej i dalej patrzy reguła tarki na wyjściu i na wejściu. */
export const KERB_BEFORE = 14;
export const KERB_AFTER = 18;

/** Tyle metrów poza zwykłą krawędź toru jazdy może wejść auto na niskiej części tarki. */
export const KERB_USE = 0.45;
/** Tyle miejsca (m) musi być za jezdnią, żeby tarka na pewno tam leżała, a do bandy został zapas. */
const ROOM = 1.6;
/** Tarka zaczyna się i kończy łagodnie: tyle metrów od jej końców kierowca już z niej nie korzysta. */
const ENDS = 6;
/** Przy zjeździe do alei i wyjeździe z niej tarek nie ma: tyle metrów przed alejką i za nią. */
const PIT_SIDE = 80;

/**
 * Ile metrów niskiej tarki jest do dyspozycji po danej stronie w każdym punkcie toru. Tylko tam, gdzie tarka leży na pewno;
 * w ulewie nigdzie, bo mokra farba nie trzyma.
 */
export function kerbRoom(track: Track, side: -1 | 1): Float64Array {
  const { n, ds, curvature, length } = track;
  const room = new Float64Array(n);
  if (track.wet) return room;
  const wide = smoothLoop(curvature, 60, ds);
  const lane = pitLane(track);
  // po stronie alei liczy się cały odcinek obok niej
  const beside = (i: number): boolean =>
    lane !== null &&
    side === lane.side &&
    mod(i * ds - lane.entry + PIT_SIDE, length) < mod(lane.exit - lane.entry, length) + 2 * PIT_SIDE;
  const lies = (i: number): boolean => {
    const at = mod(i, n);
    if (beside(at) || wallFace(track, mod(at * ds, length), side) < halfAt(track, at * ds) + ROOM) return false;
    const [before, after] = [wide[mod(at - KERB_BEFORE, n)]!, wide[mod(at + KERB_AFTER, n)]!];
    return kerbKind(curvature[at]!, before, after, side) !== null;
  };
  const ends = Math.ceil(ENDS / ds);
  for (let i = 0; i < n; i++) {
    let whole = true;
    for (let k = -ends; k <= ends && whole; k++) whole = lies(i + k);
    if (whole) room[i] = KERB_USE;
  }
  return smoothLoop(room, 8, ds);
}
