import type { Kerbs } from '../kerbs.ts';
import type { Rail, ScenePath } from '../path.ts';
import type { CrowdStand } from '../seats.ts';
import type { Around } from '../../life/surroundings.ts';
import type * as THREE from 'three';
import type { Flood, Mood } from '../mood.ts';

type Picture = HTMLImageElement | HTMLCanvasElement;
export type Ground = readonly [Picture, Picture, Picture];
export function loadGround(id: string): Promise<Ground>;
/** Tory, dla których są dane otoczenia. */
export const hasSurroundings: (id: string) => boolean;
/** Dokłada otoczenie toru spoza gry. Woła to tylko generator torów. */
export function addGround(id: string, load: () => Promise<object>, meta: object): void;

/** Linia jazdy i siła hamowania w punktach nitki, z której zbudowane jest otoczenie. */
export type Guide = (x: Float32Array, z: Float32Array) => { RL: Float32Array; BR: Float32Array };

export interface City {
  readonly G: THREE.Group;
  readonly D: { readonly around?: Around };
  readonly P: {
    readonly BD: readonly [Float32Array, Float32Array];
    readonly rails: readonly Rail[];
    readonly stands?: readonly CrowdStand[];
    readonly crowd?: THREE.Mesh | null;
    readonly BG: readonly [Float32Array, Float32Array];
    ground(x: number, z: number): number;
    laneY(x: number, z: number): number;
    readonly len: number;
    readonly ds: number;
  };
  readonly th: {
    readonly exp: number;
    readonly fog: string;
    readonly dir: [number, number, number];
    readonly envI: number;
    readonly sky: [string, string, string];
    readonly sun: string;
  };
  /** Barwy tej samej pory dnia w deszczu. */
  readonly wetTh: City['th'];
  /** Przy zmiennej pogodzie przesuwa barwy otoczenia między suchym a mokrym (0..1); oddaje siłę słońca i nieba. */
  adapt(k: number): { readonly sun: number; readonly sky: number };
  readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly env: THREE.Texture;
  readonly floods: readonly Flood[];
  kerbs: Kerbs;
  readonly tunnel: readonly [number, number] | null;
  dispose(): void;
}
export function buildCity(
  id: string,
  renderer: THREE.WebGLRenderer,
  options: {
    /** Drzewa i budynki: 0 mało, 1 większość, 2 wszystkie. */
    readonly detail: number;
    /** Bok mapy cieni w pikselach, 0 bez cieni. */
    readonly shadow: number;
    readonly ground: Ground;
    readonly guide: Guide;
    readonly mood: Mood;
    /** Nitka z gry; tor z danymi samego otoczenia jest budowany dokładnie wokół niej. */
    readonly path: ScenePath;
    readonly clear: ReadonlyArray<readonly [number, number, number]>;
  },
): City;

/** Punkt, który ma być widoczny mimo budynków (x, y, z) i promień odsłonięcia; 0 wyłącza. */
export const reveal: THREE.Vector4;
/** Miejsce pracy dźwigu (x, y, z) i promień, w którym drzewa się rozstępują; 0 wyłącza. */
export const aid: THREE.Vector4;
/** To samo znikanie dla innych materiałów stojących w mieście: kod shadera i jego liczby. */
export const REVEAL_GLSL: string;
/** Zanikanie poświaty i smug światła nad jezdnią przy bolidzie: kod shadera wierzchołków. */
export const HALO: string;
export const REVEAL: Readonly<Record<'uCar' | 'uWay' | 'uOB', { value: unknown }>>;
/** Zegar wody (s). */
export const clock: { value: number };
