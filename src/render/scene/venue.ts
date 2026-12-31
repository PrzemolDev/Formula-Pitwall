/** Otoczenie toru: na każdym torze powstaje tak samo, z danych o prawdziwym miejscu (docs/NOWY-TOR.md). */
import type { Around } from '../life/surroundings.ts';
import * as THREE from 'three';
import { pitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { mod, sample, type Track } from '../../sim/track.ts';
import { inLane } from '../pit/where.ts';
import { aid, buildCity, clock, hasSurroundings, loadGround, reveal, type Ground } from './city/world.js';
import type { Kerbs } from './kerbs.ts';
import type { ScenePath } from './path.ts';
import type { Flood, Mood } from './mood.ts';
import { openVerge } from './verge.ts';

/**
 * Ile razy mocniejsze słońce i ile razy słabsze światło nieba. W słońcu asfalt ma prawie tę samą jasność co wcześniej,
 * a cień jest wyraźnie ciemniejszy i chłodniejszy. W ulewie całe światło idzie z chmur, więc proporcja się nie zmienia.
 */
const balance = ({ night, rain }: Mood): readonly [sun: number, sky: number] =>
  rain ? [1, 1] : night ? [1.12, 0.85] : [1.2, 0.6];

export interface World {
  G: THREE.Group;
  /** Droga i lotnisko obok toru, jeśli tor je ma. */
  around: Around | null;
  sun: THREE.DirectionalLight;
  env: THREE.Texture;
  envI: number;
  /** Reflektory przy torze; w dzień lista jest pusta. */
  floods: readonly Flood[];
  kerbs: Kerbs;
  /** Początek i koniec tunelu (m od linii mety) albo null. */
  tunnel: readonly [number, number] | null;
  th: {
    exposure: number;
    fog: string;
    sunDir: [number, number, number];
    sky: [string, string, string];
    sunColor: string;
  };
  line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Budynki nie zasłaniają jezdni w tym promieniu (m) od punktu; ujemny odsłania sam punkt, a 0 wyłącza. */
  uncover?(x: number, y: number, z: number, radius: number): void;
  /** Rozsuwa drzewa wokół dźwigu służb; promień 0 zostawia je na miejscu. */
  makeRoom?(at: { readonly x: number; readonly y: number; readonly z: number }, radius: number): void;
  /** Proporcja słońca i nieba: 0 dawna, 1 pełna. */
  light(strength: number): void;
  /** Zmienna pogoda: światło i barwy między suchym dniem (0) a ulewą (1). */
  adapt(k: number): void;
  /** Barwy nieba i mgły w ulewie o tej samej porze. */
  wet: { readonly fog: string; readonly sky: [string, string, string]; readonly sunColor: string };
  /** Ruch wody (s). */
  animate?(seconds: number): void;
  dispose(): void;
}

export interface VenueQuality {
  /** Drzewa i budynki: 0 mało, 1 większość, 2 wszystkie. */
  readonly world: number;
  /** Bok mapy cieni w pikselach. */
  readonly shadow: number;
}

/** Obrazy, bez których nie da się zbudować toru. Trzeba je odczytać wcześniej, bo samo budowanie na nic nie czeka. */
export type VenueImages = Ground;
export function loadVenue({ id }: ScenePath): Promise<VenueImages> {
  if (!hasSurroundings(id))
    throw new Error(`Tor ${id} nie ma otoczenia: zbuduj je poleceniem npm run tor -- buduj ${id}`);
  return loadGround(id);
}

export function buildVenue(
  path: ScenePath,
  track: Track,
  quality: VenueQuality,
  renderer: THREE.WebGLRenderer,
  images: VenueImages,
  mood: Mood,
): World {
  // nitka z danych miasta ma trochę inny podział niż tor w grze, więc punkty dopasowuje położenie, a nie numer;
  // tor z danymi samego otoczenia stoi na nitce gry i nie woła guide
  let points: { x: ArrayLike<number>; z: ArrayLike<number> } = { x: path.X, z: path.Z };
  const verge = path.cfg.open ? openVerge(path).BD : null;
  const city = buildCity(path.id, renderer, {
    detail: quality.world,
    shadow: quality.shadow,
    ground: images,
    mood,
    path,
    // znaki stoją przy bandzie: na ulicach jest tuż za krawędzią jezdni, a na torze stałym za szerokim poboczem
    clear: path.cfg.clear.map(([s, side, radius]) => {
      const p = path.at(s, side * (verge ? verge[side > 0 ? 1 : 0][path.idx(s)[0]]! + 3 : track.halfWidth + 5));
      return [p.x, p.z, radius] as const;
    }),
    guide: (x, z) => {
      points = { x, z };
      const at = Array.from(x, (_, k) => path.near(x[k]!, z[k]!)[1]);
      return {
        RL: Float32Array.from(at, (i) => sample(track, track.lineLat, i * path.ds)),
        BR: Float32Array.from(at, (i) => path.BR[i]!),
      };
    },
  });
  const n = points.x.length;
  const far = (i: number, k: number): number =>
    (points.x[mod(k, n)]! - path.X[i]!) ** 2 + (points.z[mod(k, n)]! - path.Z[i]!) ** 2;
  let k = 0;
  const matched = Array.from(path.X, (_, i) => {
    while (far(i, k + 1) < far(i, k)) k++;
    return mod(k, n);
  });
  const onPath = ([l, r]: readonly [Float32Array, Float32Array]) =>
    [Float32Array.from(matched, (i) => l[i]!), Float32Array.from(matched, (i) => r[i]!)] as const;
  path.rails = city.P.rails;
  path.stands = city.P.stands ?? [];
  path.crowd = city.P.crowd ?? null;
  path.BD = onPath(city.P.BD);
  path.BG = onPath(city.P.BG);
  if (path.cfg.slopes || path.cfg.open) path.GY = city.P.ground;
  const lane = pitLane(track);
  if (lane) {
    // poza garażami obok alei jest już tylko zbocze, więc tam liczy się sama oś
    const garages = (u: number): boolean => u > lane.stalls[0]! - 20 && u < lane.stalls.at(-1)! + 20;
    const heights = (w: number): Float32Array =>
      Float32Array.from({ length: lane.n }, (_, u) => {
        const p = inLane(path, lane, u, garages(u) ? w : 0);
        return city.P.laneY(p.x, p.z);
      });
    path.LY = [heights(0), heights(PIT.stall), heights(PIT.garages)];
  }
  city.sun.castShadow = quality.shadow > 0;
  if (quality.shadow) city.sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  let full: { sun: number; sky: number } = { sun: city.sun.intensity, sky: city.hemi.intensity };
  let wet = 0;
  return {
    G: city.G,
    around: city.D.around ?? null,
    sun: city.sun,
    env: city.env,
    envI: city.th.envI,
    floods: city.floods,
    kerbs: city.kerbs.along(matched, path.ds),
    tunnel: city.tunnel,
    th: { exposure: city.th.exp, fog: city.th.fog, sunDir: city.th.dir, sky: city.th.sky, sunColor: city.th.sun },
    line: city.line,
    uncover: (x, y, z, radius) => reveal.set(x, y, z, radius),
    makeRoom: ({ x, y, z }, radius) => aid.set(x, y, z, radius),
    light: (strength) => {
      const [a, b] = [balance(mood), balance({ ...mood, rain: true })];
      const [direct, sky] = [a[0] + (b[0] - a[0]) * wet, a[1] + (b[1] - a[1]) * wet];
      city.sun.intensity = full.sun * (1 + (direct - 1) * strength);
      city.hemi.intensity = full.sky * (1 + (sky - 1) * strength);
    },
    adapt: (k) => {
      wet = k;
      full = city.adapt(k);
    },
    wet: { fog: city.wetTh.fog, sky: city.wetTh.sky, sunColor: city.wetTh.sun },
    animate: (seconds) => {
      clock.value += seconds;
    },
    dispose: () => {
      reveal.w = aid.w = 0;
      city.dispose();
    },
  };
}
