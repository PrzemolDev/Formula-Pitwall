/**
 * Krótki test komputera: rysuje dwie najcięższe sceny gry i proponuje profil grafiki. Uruchamia go tylko gracz, z menu,
 * a wynik niczego nie zmienia, dopóki gracz go nie przyjmie. Tu jest sam przebieg i ocena, a rysowanie podaje gra.
 */
import type { Preset } from '../render/graphics.ts';
import { DEFAULT_SETUP, type RaceSetup } from '../sim/setup.ts';

export interface CheckScene {
  readonly name: string;
  readonly setup: RaceSetup;
  /** Krok wyścigu, od którego zaczyna się rysowanie: cztery bolidy blisko siebie. */
  readonly step: number;
}
export const CHECK_SCENES: readonly CheckScene[] = [
  { name: 'Monza, dzień, grupa po starcie', setup: DEFAULT_SETUP, step: 900 },
  {
    name: 'Monako, noc i ulewa, grupa po starcie',
    setup: { ...DEFAULT_SETUP, track: 'monaco', timeOfDay: 'night', weather: 'rain' },
    step: 900,
  },
];
/** Ziarno wyścigu w teście. Stałe, żeby dwa testy na tym samym komputerze rysowały to samo. */
export const CHECK_SEED = 13;

export interface CheckRow {
  readonly scene: string;
  readonly preset: Preset;
  /** Typowa klatka i klatka gorsza niż 95 na 100 (ms). */
  readonly median: number;
  readonly p95: number;
  readonly frames: number;
}
export interface CheckState {
  /** Co mierzy się teraz; null po teście. */
  readonly now: string | null;
  readonly rows: readonly CheckRow[];
  readonly advice: Preset | null;
}

/**
 * Najdłuższa dopuszczalna klatka (ms), gorsza niż 95 na 100. Przy 60 obrazach na sekundę jest na nią 16,7 ms, a test
 * czeka na koniec pracy karty po każdej klatce, więc wynik jest ostrożny. Ultra musi mieć większy zapas.
 */
const LIMIT: Readonly<Record<Preset, number>> = { low: Infinity, medium: 15, high: 15, ultra: 12 };
export const fits = (preset: Preset, rows: readonly CheckRow[]): boolean => rows.every((r) => r.p95 <= LIMIT[preset]);

export function rowOf(scene: string, preset: Preset, frames: readonly number[]): CheckRow {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (part: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))]!;
  return { scene, preset, median: at(0.5), p95: at(0.95), frames: sorted.length };
}

/** measure: rysuje scenę w danym profilu i zwraca czasy klatek, a null, gdy test przerwano. */
export async function checkup(
  measure: (scene: CheckScene, preset: Preset) => Promise<readonly number[] | null>,
  tell: (state: CheckState) => void,
): Promise<CheckState | null> {
  const rows: CheckRow[] = [];
  const tryOut = async (preset: Preset): Promise<boolean | null> => {
    const mine: CheckRow[] = [];
    for (const scene of CHECK_SCENES) {
      tell({ now: scene.name, rows: [...rows], advice: null });
      const frames = await measure(scene, preset);
      if (!frames?.length) return null;
      mine.push(rowOf(scene.name, preset, frames));
      rows.push(mine.at(-1)!);
      // profil za ciężki już w pierwszej scenie nie potrzebuje drugiej
      if (!fits(preset, mine)) return false;
    }
    return true;
  };
  const high = await tryOut('high');
  if (high === null) return null;
  // droga w górę ma jeden krok, a w dół najwyżej jeden pomiar: poniżej średniego jest już tylko niski
  const next = await tryOut(high ? 'ultra' : 'medium');
  if (next === null) return null;
  const advice: Preset = high ? (next ? 'ultra' : 'high') : next ? 'medium' : 'low';
  return { now: null, rows, advice };
}
