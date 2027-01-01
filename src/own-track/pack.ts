/**
 * Paczka toru z generatora: wszystko, czego gra potrzebuje, żeby na nim jechać i go pokazać. Zwykła gra nie woła niczego
 * z tego folderu, robi to tylko strona generatora (generator/gra.html), więc paczka dla graczy go nie zawiera.
 */
import type { PitData } from '../sim/pit/data.ts';
import { addPit } from '../sim/pit/lane.ts';
import { addTrack, type TrackInfo, type TrackSource } from '../sim/track.ts';
import { addHouses } from '../render/scene/city/houses.js';
import { addGround } from '../render/scene/city/world.js';
import { addScene, type SceneSettings } from '../render/scene/path.ts';
import { build } from './build.ts';
import { groundPictures, type SurfaceKind } from './ground.ts';
import { readModels } from './models.ts';

/** Decymetry: pierwszy punkt, potem przyrosty. */
export type Ring = readonly number[];
/** Obiekt przy boksach: środek w metrach, kierunek dłuższego boku (rad) i wymiary. */
export interface PitObject {
  readonly rodzaj: string;
  readonly nazwa: string;
  readonly dlugosc: number;
  readonly szerokosc: number;
  readonly wysokosc: number;
  readonly x: number;
  readonly z: number;
  readonly kat: number;
}
/** Migające światło na modelu, na przykład sygnał wozu strażackiego. Widać je tylko w nocnym wyścigu. */
export interface ModelSignal {
  /** Miejsce w osiach modelu (m): x w prawo, y w górę, z do tyłu. */
  readonly gdzie: readonly [number, number, number];
  readonly barwa: string;
  /** Promień lampy (m). */
  readonly rozmiar: number;
  /** Cały cykl (s) i przesunięcie w cyklu (0..1). Światło błyska raz na cykl. */
  readonly okres: number;
  readonly faza: number;
}
export interface WorldModel {
  readonly plik: string;
  readonly nazwa: string;
  readonly x: number;
  readonly z: number;
  /** Stopnie, zgodnie z zegarem. */
  readonly obrot: number;
  readonly skala: number;
  readonly uniesienie: number;
  readonly sygnaly?: readonly ModelSignal[];
  /** Zwykły budynek, na przykład sklep: nie ma go na liście miejsc do obejrzenia. */
  readonly tlo?: true;
}
/** Rondo: jezdnia z wlotami, wyspa z wnętrzem, pierścień, wysepki i linie. */
export interface Roundabout {
  readonly nazwa?: string;
  readonly jezdnia: Ring;
  readonly wyspa: Ring;
  readonly pierscien: readonly [kind: string, Ring] | null;
  readonly wnetrze: ReadonlyArray<readonly [kind: string, Ring]>;
  readonly wysepki: ReadonlyArray<readonly [kind: string, Ring]>;
  readonly linie: ReadonlyArray<readonly [kind: string, Ring]>;
}
/** Otoczenie w takim zapisie, jaki czyta scena 3D. Tu są tylko pola używane w tym folderze. */
export interface TrackWorld {
  readonly ob: readonly [number, number, number, number];
  readonly ib: readonly [number, number, number, number];
  readonly deck: ReadonlyArray<readonly [number, number]>;
  readonly b: ReadonlyArray<
    readonly [
      height: number,
      from: number,
      roof: string,
      ring: Ring,
      holes?: readonly Ring[],
      /** Kalenica, 0 dla płaskiego dachu albo lista połaci (x, z, wysokość w dm: pierwszy róg, potem przyrosty). */
      ridge?: readonly number[] | ReadonlyArray<readonly number[]> | 0 | null,
      /** Ściana: rodzaj domu (1 kamienica, 2 blok, 3 dom, 4 hala, 5 cegła) i barwa. */
      wall?: readonly [number, string],
    ]
  >;
  readonly podloze: {
    readonly obszary: ReadonlyArray<readonly [string, Ring]>;
    readonly drogi: ReadonlyArray<readonly [string, number, Ring]>;
    readonly plac: Ring | null;
    /** Posadzki placów: barwa, obrys i wzór [rodzaj, x, z, kierunek (rad), odstęp, szerokość linii, rozmiar, barwa]. */
    readonly posadzki?: ReadonlyArray<
      readonly [
        string,
        Ring,
        (readonly ['kregi' | 'kratka' | 'promienie', number, number, number, number, number, number, string])?,
      ]
    >;
    /** Rodzaj nawierzchni po cztery bity na oczko, w tym samym układzie co trawa. */
    readonly nawierzchnia?: TrackWorld['podloze']['trawa'];
    readonly trawa?: {
      readonly w: number;
      readonly h: number;
      readonly dane: string;
      readonly rog: readonly [number, number];
      readonly wschod: readonly [number, number];
      readonly poludnie: readonly [number, number];
    };
  };
  readonly ulice: {
    readonly jezdnie: ReadonlyArray<
      readonly [width: number, kind: number, line: Ring, look: readonly [number, number, number, number]]
    >;
    readonly rzeczy: Readonly<Record<string, readonly number[]>>;
    readonly linie: ReadonlyArray<readonly [kind: string, line: Ring]>;
    readonly strzalki: readonly number[];
    readonly tory: readonly Ring[];
    readonly tramwaje?: readonly Ring[];
    readonly przejscia: ReadonlyArray<readonly [x: number, z: number, angle: number, width: number]>;
    readonly auta: readonly number[];
    readonly latarnie: readonly number[];
    /** Skrzyżowania (x, z, promień w dm) i zaokrąglone narożniki jezdni. */
    readonly wezly: readonly number[];
    readonly narozniki: readonly Ring[];
    readonly ronda: readonly Roundabout[];
    readonly miejsca: readonly number[];
  };
  /** Mosty obok toru: rodzaj (0 jezdnia, 1 dla pieszych, 2 szyny) i próbki x, z, wysokość, skraj lewy i prawy (dm). */
  readonly mosty?: ReadonlyArray<readonly [kind: number, samples: readonly number[]]>;
  readonly obiekty: readonly PitObject[];
  readonly modele: readonly WorldModel[];
  readonly miejsca?: ReadonlyArray<{ nazwa: string; x: number; z: number; wysoko: number }>;
  readonly fasady: ReadonlyArray<readonly [house: number, walls: readonly number[]]>;
}
export interface TrackPack {
  readonly format: 'formula-pitwall/paczka-toru';
  readonly wersja: number;
  readonly generator: number;
  readonly id: string;
  readonly nazwa: string;
  readonly source: TrackSource;
  readonly info: TrackInfo;
  readonly pit: PitData | null;
  /** Wysokość jezdni w próbkach toru (cm) i poziom linii startu nad morzem (m). */
  readonly wysokosci: readonly number[];
  readonly poziom: number;
  readonly scena: SceneSettings;
  readonly swiat: TrackWorld;
  readonly domy: ReadonlyArray<readonly number[]>;
  /** Własne modele GLB zapisane jako tekst (base64), po nazwie pliku. */
  readonly modele: Readonly<Record<string, string>>;
}
export const PACK_VERSION = 2;

/** Wygląd wspólny dla torów z generatora: ulice, mury tuż przy jezdni i siatka nad nimi. */
const LOOK = {
  ...{ theme: 'day', open: true, streets: true, lanePits: true, flatLane: true, noShutters: true, off: 0, wall: 2 },
  ...{
    kerb: ['#cf2f2a', '#efece2'],
    kerb2: null,
    width: 10,
    con: 0.12,
    crown: ['#55703a', '#48622f', '#6b7d42', '#5d7038'],
  },
  pal: ['#dccfae', '#cdb497', '#dedad0', '#a8604a', '#d0c6b0', '#d3d6d2', '#b9ad9c', '#dfc48f', '#c9c8ba', '#96503f'],
};

/** Dokłada tor do gry otwartej w tej karcie. Potem wybiera się go tak jak każdy inny. */
export function registerTrack(pack: TrackPack): void {
  if (pack.format !== 'formula-pitwall/paczka-toru' || pack.wersja !== PACK_VERSION)
    throw new Error('To nie jest paczka toru dla tej wersji gry. Zbuduj ją jeszcze raz w generatorze.');
  addTrack(pack.source, pack.info);
  addPit(pack.id, pack.pit);
  addScene(pack.id, pack.scena, pack.wysokosci);
  addHouses(pack.id, pack.domy);
  let models: Awaited<ReturnType<typeof readModels>> = [];
  let surface: SurfaceKind = () => null;
  addGround(
    pack.id,
    async () => {
      models = await readModels(pack);
      const { kind, ...pictures } = await groundPictures(pack.swiat);
      surface = kind;
      return { ...pack.swiat, ...pictures };
    },
    { ...LOOK, build: (tools: Parameters<typeof build>[0]) => build(tools, pack, models, surface) },
  );
}
