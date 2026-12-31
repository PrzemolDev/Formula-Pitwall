/**
 * Który łuk rządzi prędkością w danym miejscu toru. Auto jadące na zewnątrz rywala ma mniej przyczepności tylko
 * w tym łuku, w którym naprawdę jest na zewnątrz: w szykanie strony zamieniają się między pierwszym a drugim łukiem.
 */
import { roadTempo, speedProfile } from '../profile.ts';
import { mod, type Track } from '../track.ts';

export interface Arcs {
  /** 0..1: jak bardzo w tym miejscu szkodzi rywal jadący obok po prawej (tor skręca w prawo) albo po lewej. */
  readonly right: Float64Array;
  readonly left: Float64Array;
}

/** Od takiej krzywizny tor uznajemy za łuk. */
const BEND = 0.0055;
/** Na takiej drodze (m) wpływ łuku narasta i zanika, żeby prędkość nie zmieniała się skokiem. */
const FADE = 30;

const cache = new WeakMap<Track, Arcs>();

export function arcsOf(track: Track): Arcs {
  let arcs = cache.get(track);
  if (!arcs) cache.set(track, (arcs = find(track)));
  return arcs;
}

function find(track: Track): Arcs {
  const { n, ds, curvature } = track;
  const { speed } = speedProfile(track, roadTempo({ wet: track.wet }, 'normal'), track.lanes[0]);
  const side = new Int8Array(n);
  // od końca: hamowanie przed łukiem należy już do tego łuku
  for (let k = 2 * n - 1; k >= 0; k--) {
    const i = k % n;
    const next = (i + 1) % n;
    if (Math.abs(curvature[i]!) > BEND) side[i] = curvature[i]! > 0 ? 1 : -1;
    else side[i] = speed[next]! < speed[i]! - 0.05 ? side[next]! : 0;
  }
  const half = Math.round(FADE / ds / 2);
  const smooth = (which: 1 | -1): Float64Array => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = -half; j <= half; j++) if (side[mod(i + j, n)] === which) sum++;
      out[i] = sum / (2 * half + 1);
    }
    return out;
  };
  return { right: smooth(1), left: smooth(-1) };
}
