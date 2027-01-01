/**
 * Woda na torze w czasie ulewy: jedna mapa kałuż dla wyścigu, obrazu i dźwięku, więc kałuża leży tam, gdzie auto naprawdę
 * traci przyczepność. Mapa zależy tylko od toru i nie zmienia się w czasie wyścigu. Same działania + - * /, bo każdy
 * komputer musi dostać te same liczby.
 */
import { DYNAMIC, WATER } from './params.ts';
import { halfAt, mod, type Track } from './track.ts';

/** Szerokość pasa (m), na którym leżą kałuże, po obu stronach osi toru, i liczba pól w poprzek. */
export const WATER_WIDTH = 24;
export const WATER_CELLS = 32;
const STEP = 1.5;
/** Płytsza woda to tylko mokry asfalt. */
const SHALLOW = 0.4;
/** Koła są po tyle metrów od osi auta. */
const WHEELS = 0.8;

export interface WaterMap {
  /** Głębokość 0..255, wiersz po wierszu wzdłuż toru. */
  readonly data: Uint8Array;
  readonly rows: number;
}

/** Miejsca pod dachem (m od linii startu): deszcz tam nie pada i nie ma kałuż. */
const ROOFS: Readonly<Record<string, readonly [number, number]>> = { monaco: [1457, 1875] };
export const roofOf = ({ id }: Pick<Track, 'id'>): readonly [number, number] | null => ROOFS[id] ?? null;

/** e do potęgi -t z samych mnożeń; dla kałuż i zaniku wody na wjeździe do tunelu wystarcza z nawiązką. */
function fading(t: number): number {
  if (t >= 32) return 0;
  let q = 1 - t / 32;
  for (let k = 0; k < 5; k++) q *= q;
  return q;
}

const maps = new WeakMap<Track, WaterMap>();

/** Kałuże stoją przy krawędziach, w zagłębieniach i po wewnętrznej łuków, a na linii jazdy tylko z rzadka. */
export function waterMap(track: Track): WaterMap {
  const known = maps.get(track);
  if (known) return known;
  const rows = Math.round(track.length / STEP);
  const data = new Uint8Array(rows * WATER_CELLS);
  const roof = roofOf(track);
  let seed = Math.round(track.length * 7);
  const random = (): number => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return seed / 4294967296;
  };
  const pour = (s: number, lat: number, long: number, wide: number, deep: number): void => {
    if (roof && s > roof[0] && s < roof[1]) return;
    const [a, b] = [Math.floor((s - long * 1.6) / STEP), Math.ceil((s + long * 1.6) / STEP)];
    for (let r = a; r <= b; r++)
      for (let c = 0; c < WATER_CELLS; c++) {
        const across = (((c + 0.5) / WATER_CELLS - 0.5) * WATER_WIDTH - lat) / wide;
        const along = (r * STEP - s) / long;
        const at = mod(r, rows) * WATER_CELLS + c;
        const q = Math.round(fading(along * along + across * across) * deep * 255);
        if (q > data[at]!) data[at] = q;
      }
  };
  const { curvature, n, ds } = track;
  for (let s = 0; s < track.length; s += 9 + random() * 24) {
    const bend = curvature[Math.floor(s / ds) % n]!;
    const half = halfAt(track, s);
    // woda spływa na wewnętrzną łuku, a na prostej na obie strony
    const inner = bend > 0.002 ? 1 : bend < -0.002 ? -1 : 0;
    const side = inner && random() < 0.7 ? inner : random() < 0.5 ? -1 : 1;
    const middle = random() < 0.13;
    const lat = middle ? (random() - 0.5) * half : side * (half * (0.8 + random() * 0.42));
    pour(s, lat, 1.6 + random() * (middle ? 3 : 7), 0.7 + random() * (middle ? 0.7 : 1.3), 0.75 + random() * 0.25);
  }
  const map = { data, rows };
  maps.set(track, map);
  return map;
}

/** Głębokość kałuży (0..1) w tym miejscu. Nie sprawdza, czy pada. */
export function puddleAt(track: Track, s: number, lateral: number): number {
  const c = Math.floor((lateral / WATER_WIDTH + 0.5) * WATER_CELLS);
  if (c < 0 || c >= WATER_CELLS) return 0;
  const { data, rows } = waterMap(track);
  const deep = data[(Math.floor((mod(s, track.length) / track.length) * rows) % rows) * WATER_CELLS + c]! / 255;
  return deep < SHALLOW ? 0 : deep;
}

const share = ([from, to]: readonly [number, number], w: number): number =>
  w <= from ? 0 : w >= to ? 1 : (w - from) / (to - from);
/** Ile wody jest na asfalcie w tym miejscu (0..1): w stałej ulewie wszędzie 1, a przy zmiennej pogodzie tyle, ile zostało. */
export const wetAt = (track: Track, s: number, lateral: number): number =>
  track.wet ? 1 : track.water ? track.water.at(s, lateral) : 0;
/** Czy na tym torze w ogóle może być woda. */
export const canBeWet = ({ wet, water }: Pick<Track, 'wet' | 'water'>): boolean => wet || water !== undefined;

/** Głębsza z kałuż pod lewymi i prawymi kołami; na suchym torze zawsze zero. Kałuże stają dopiero, gdy wody jest dużo. */
export function underWheels(track: Track, s: number, lateral: number): number {
  if (!canBeWet(track)) return 0;
  const pools = track.water ? share(DYNAMIC.pools, track.water.at(s, lateral)) : 1;
  if (pools === 0) return 0;
  const left = puddleAt(track, s, lateral - WHEELS);
  const right = puddleAt(track, s, lateral + WHEELS);
  return (left > right ? left : right) * pools;
}

/** Jaka część przyczepności zostaje w kałuży: im głębiej i szybciej, tym mniej. Powoli opona zdąży wycisnąć wodę. */
export function puddleGrip(depth: number, speed: number): number {
  if (depth === 0 || speed <= WATER.slow) return 1;
  const fast = speed >= WATER.fast ? 1 : (speed - WATER.slow) / (WATER.fast - WATER.slow);
  return 1 - WATER.loss * depth * fast;
}

const ramp = (from: number, to: number, x: number): number => {
  const t = x <= from ? 0 : x >= to ? 1 : (x - from) / (to - from);
  return t * t * (3 - 2 * t);
};
/** Jak głęboko pod dachem jest to miejsce (0..1). */
export function underRoof(track: Track, distance: number): number {
  const roof = roofOf(track);
  if (!roof) return 0;
  const s = mod(distance, track.length);
  return ramp(roof[0] - 1, roof[0] + 9, s) * (1 - ramp(roof[1] - 9, roof[1] + 1, s));
}
/** Ile wody jest na asfalcie (0..1) podczas ulewy: w tunelu tylko tyle, ile auta wniosły na pierwsze metry. */
export function soaked(track: Track, distance: number): number {
  const inside = underRoof(track, distance);
  if (!inside) return 1;
  const into = mod(distance, track.length) - roofOf(track)![0];
  const brought = inside * 0.6 * fading((into > 0 ? into : 0) / 55);
  return 1 - inside > brought ? 1 - inside : brought;
}

/**
 * Chmura wody za autem (0..1), widziana z odległości gap za nim i o side metrów w bok: gęsta tuż za kołami, a im dalej,
 * tym rzadsza i szersza. Zależy tylko od położenia i prędkości aut, a nie od obrazu.
 */
export function mistBehind(track: Track, at: number, speed: number, gap: number, side: number): number {
  if (!canBeWet(track) || gap <= 0 || gap > WATER.mistReach || speed < WATER.mistSlow) return 0;
  const wide = WATER.mistWide + gap * WATER.mistSpread;
  const apart = side < 0 ? -side : side;
  const across = apart <= wide ? 1 : apart >= 2 * wide ? 0 : 2 - apart / wide;
  const fast = speed >= WATER.fast ? 1 : speed / WATER.fast;
  const lifted = track.water ? share(DYNAMIC.mist, track.water.at(at, side)) : soaked(track, at);
  return lifted * (1 - gap / WATER.mistReach) * across * fast;
}
