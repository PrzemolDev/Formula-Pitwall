/**
 * Ustawienia grafiki: cztery gotowe profile i jeden własny. Czyste dane bez three.js, więc da się je testować.
 *
 * Żadne ustawienie nie ukrywa niczego, co mówi o wyścigu: tablice, flagi, panele, tylne światła, deszcz i mgła wodna są
 * w każdym profilu. Zmienia się tylko to, jak dokładnie są narysowane ozdoby i otoczenie.
 */
export type Preset = 'low' | 'medium' | 'high' | 'ultra';
export type Quality = Preset | 'own';

export interface Graphics {
  /** 0: bez cieni, dalej coraz dokładniejsza mapa. */
  readonly shadows: 0 | 1 | 2 | 3;
  /** Drzewa i budynki: 0 mało, 1 większość, 2 wszystkie. */
  readonly world: 0 | 1 | 2;
  /** Ruchomi kibice: 0 tylko malowana widownia, 1 blisko kamery, 2 wszędzie tam, gdzie widać pojedyncze osoby. */
  readonly crowd: 0 | 1 | 2;
  /** Odbicia lamp w mokrym asfalcie. */
  readonly shine: 0 | 1;
  /** Liczba kropel i cząstek mgły wodnej. */
  readonly weather: 0 | 1 | 2 | 3;
  /** Dokładna faktura jezdni, trawy i ścian oraz połysk lakieru. Bez niej zostają same barwy. */
  readonly surface: 0 | 1;
  /** Dokładny bolid z bliska i ostrzejszy Safety Car. */
  readonly models: 0 | 1;
  /** Czy profil pozwala na rozmycie ruchu. O włączeniu decyduje osobny wybór gracza. */
  readonly blur: 0 | 1;
  /** Skala obrazu 3D w procentach. Powyżej 100 obraz jest liczony dokładniej, niż pokazuje ekran. */
  readonly scale: number;
  /** Największa gęstość pikseli ekranu, którą profil wykorzystuje. */
  readonly cap: number;
}

export const IMAGE_SCALE = { min: 50, max: 150, step: 10 } as const;
export const PRESETS: Readonly<Record<Preset, Graphics>> = {
  low: { shadows: 0, world: 0, crowd: 0, shine: 0, weather: 0, surface: 0, models: 0, blur: 0, scale: 100, cap: 1 },
  medium: {
    shadows: 1,
    world: 1,
    crowd: 1,
    shine: 1,
    weather: 1,
    surface: 1,
    models: 1,
    blur: 1,
    scale: 100,
    cap: 1.25,
  },
  high: { shadows: 2, world: 2, crowd: 2, shine: 1, weather: 2, surface: 1, models: 1, blur: 1, scale: 100, cap: 2 },
  ultra: { shadows: 3, world: 2, crowd: 2, shine: 1, weather: 3, surface: 1, models: 1, blur: 1, scale: 150, cap: 2 },
};
export const PRESET_NAMES: ReadonlyArray<readonly [Preset, string]> = [
  ['low', 'Niska, bez cieni'],
  ['medium', 'Średnia'],
  ['high', 'Wysoka'],
  ['ultra', 'Ultra'],
];
export const isPreset = (v: unknown): v is Preset => typeof v === 'string' && Object.hasOwn(PRESETS, v);

/** Mapa cieni, drzewa, krople i cząstki dla kolejnych stopni. */
export const SHADOW_SIZE = [0, 1024, 2048, 4096] as const;
export const DROPS = [4200, 5000, 7000, 9000] as const;
export const SPRAY = [800, 1600, 2600, 4000] as const;
/** Część odległości, z której widać ruchomych kibiców. */
export const CROWD_REACH = [0, 0.6, 1] as const;

/** Gęstość obrazu 3D względem punktów strony. */
export const density = ({ scale, cap }: Graphics, screen: number, fluent: number): number =>
  Math.max(0.5, Math.min(screen || 1, cap) * (scale / 100) * fluent);

/** Czy zmiana wymaga zbudowania toru od nowa. Reszta działa od następnej klatki. */
export const rebuilds = (a: Graphics, b: Graphics): boolean => a.shadows !== b.shadows || a.world !== b.world;

/** Własny profil z pamięci przeglądarki. Zepsute pole wraca do profilu Wysokiego, a reszta zostaje. */
export function readOwn(from: unknown): Graphics {
  const base = PRESETS.high;
  if (!from || typeof from !== 'object') return base;
  const v = from as Readonly<Record<string, unknown>>;
  const pick = <K extends keyof Graphics>(key: K, most: number): Graphics[K] => {
    const n = v[key];
    return (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= most ? n : base[key]) as Graphics[K];
  };
  const { min, max, step } = IMAGE_SCALE;
  const scale = Number(v['scale']);
  const cap = Number(v['cap']);
  return {
    shadows: pick('shadows', 3),
    world: pick('world', 2),
    crowd: pick('crowd', 2),
    shine: pick('shine', 1),
    weather: pick('weather', 3),
    surface: pick('surface', 1),
    models: pick('models', 1),
    blur: pick('blur', 1),
    scale: scale >= min && scale <= max ? Math.round(scale / step) * step : base.scale,
    cap: cap >= 1 && cap <= 2 ? cap : base.cap,
  };
}
export const graphicsOf = (q: Quality, own: Graphics): Graphics => (q === 'own' ? own : PRESETS[q]);
/** Gracz ruszył jeden przełącznik: powstaje profil własny na podstawie tego, co ma teraz. */
export const changed = (now: Graphics, part: Partial<Graphics>): Graphics =>
  // skala liczy się od pełnej ostrości ekranu, inaczej 100% na profilu Niskim znaczyłoby co innego niż na Wysokim
  ({ ...now, ...part, ...(part.scale === undefined ? {} : { cap: 2 }) });
