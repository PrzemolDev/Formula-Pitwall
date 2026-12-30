/**
 * Z ilu metrów widać miejsce obok toru w zwykłej kamerze wyścigowej. Czysta matematyka na danych toru, bez obrazu,
 * więc strona, po której stanie tablica, wychodzi tak samo za każdym razem i dla każdego nowego toru.
 */
import { FOV, OWN_VIEW } from '../camera.ts';
import { mod, type Track } from '../../sim/track.ts';

/** Kadr 1920×1080 z grą na komputerze: tyle miejsca zostaje między panelami (część szerokości i wysokości). */
const FREE = { left: 0.17, right: 1, top: 0.06, bottom: 0.9 };
const ASPECT = 16 / 9;
const TAN = Math.tan((FOV * Math.PI) / 360);
/** Kamera uśrednia kierunek toru na tylu metrach przed autem i za nim. */
const AVERAGE = 100;
const FAR = 90;

const heads = new WeakMap<Track, Float64Array>();
/** Kierunek toru uśredniony tak samo jak w kamerze. */
function heading(track: Track): Float64Array {
  let H = heads.get(track);
  if (H) return H;
  const { n, ds, tx, tz } = track;
  const R = Math.round(AVERAGE / ds);
  H = new Float64Array(n);
  let [sx, sz] = [0, 0];
  for (let k = -R; k <= R; k++) {
    sx += tx[mod(k, n)]!;
    sz += tz[mod(k, n)]!;
  }
  for (let i = 0; i < n; i++) {
    H[i] = Math.atan2(sz, sx);
    sx += tx[mod(i + R + 1, n)]! - tx[mod(i - R, n)]!;
    sz += tz[mod(i + R + 1, n)]! - tz[mod(i - R, n)]!;
  }
  heads.set(track, H);
  return H;
}

/** Punkt na ekranie (0..1 od lewej i od góry) z auta jadącego środkiem toru w miejscu car. */
export function onScreen(
  track: Track,
  car: number,
  { s, lateral, up }: { readonly s: number; readonly lateral: number; readonly up: number },
): readonly [number, number] {
  const { n, ds, x, z, tx, tz } = track;
  const [i, j] = [mod(Math.round(car / ds), n), mod(Math.round(s / ds), n)];
  const h = heading(track)[i]!;
  const [ux, uz] = [Math.cos(h + OWN_VIEW.turn), Math.sin(h + OWN_VIEW.turn)];
  // punkt względem miejsca, na które patrzy kamera
  const dx = x[j]! - tz[j]! * lateral - x[i]! - Math.cos(h) * OWN_VIEW.lookAhead;
  const dz = z[j]! + tx[j]! * lateral - z[i]! - Math.sin(h) * OWN_VIEW.lookAhead;
  const [along, right] = [dx * ux + dz * uz, dz * ux - dx * uz];
  const [sin, cos] = [Math.sin(OWN_VIEW.tilt), Math.cos(OWN_VIEW.tilt)];
  const depth = OWN_VIEW.dist + along * sin - up * cos;
  const height = along * cos + up * sin;
  return [
    (FREE.left + FREE.right) / 2 + right / depth / TAN / 2 / ASPECT,
    (FREE.top + FREE.bottom) / 2 - height / depth / TAN / 2,
  ];
}

/** Największa odległość przed znakiem (m), od której cały znak jest w kadrze aż do samego minięcia. */
export function seenFrom(track: Track, s: number, lateral: number, width: number, height: number): number {
  let best = 0;
  for (let d = 4; d <= FAR; d += 2) {
    const whole = [-width / 2, width / 2].every((r) =>
      [0, height].every((up) => {
        const [u, v] = onScreen(track, s - d, { s, lateral: lateral + r, up });
        return u > FREE.left && u < FREE.right && v > 0 && v < FREE.bottom;
      }),
    );
    if (!whole) break;
    best = d;
  }
  return best;
}
