/** Ustawienia obrazu i paneli, które gracz wybiera raz dla wszystkich wyścigów. */
import { isRecord, load, save } from './storage.ts';

export interface Prefs {
  /** Skala napisów i paneli w procentach. */
  readonly scale: number;
  /** Spokojna kamera: bez ujęć filmowych, najazdów i ruchomych flag. */
  readonly calm: boolean;
  /** Mniej kropel, mgły wodnej, dymu i iskier. */
  readonly light: boolean;
  /** Smugi otoczenia przy dużej prędkości. */
  readonly blur: boolean;
  /** Napisy tego, co mówi radio. */
  readonly captions: boolean;
  /** Prezentacja toru i pól przed startem oraz podium po mecie. */
  readonly show: boolean;
  /** Od czego zaczyna się wyścig: od bolidu gracza albo od widoku całego toru. */
  readonly shot: 'own' | 'full';
  /** Zaawansowany HUD: odstępy z trendem, telemetria i zasięg opon przy każdym tempie. */
  readonly advanced: boolean;
  /** Odstępy w tabeli: do lidera albo do poprzednika. */
  readonly toLeader: boolean;
  /** Cała tabela także tam, gdzie domyślnie jest skrót: na laptopie i telefonie przy dużej stawce. */
  readonly fullTower: boolean;
}
export const SCALE = { min: 80, max: 130, step: 5 } as const;
export const DEFAULT_PREFS: Prefs = {
  scale: 100,
  calm: false,
  light: false,
  blur: true,
  captions: true,
  show: true,
  shot: 'own',
  advanced: false,
  toLeader: true,
  fullTower: false,
};
const KEY = 'pitwall-ustawienia';

export function readPrefs(v: unknown = load(KEY)): Prefs {
  if (!isRecord(v)) return DEFAULT_PREFS;
  const scale = Number(v['scale']);
  const on = (key: 'calm' | 'light' | 'blur' | 'captions' | 'show' | 'advanced' | 'toLeader' | 'fullTower'): boolean =>
    typeof v[key] === 'boolean' ? v[key] : DEFAULT_PREFS[key];
  return {
    scale: Number.isFinite(scale) && scale >= SCALE.min && scale <= SCALE.max ? Math.round(scale) : 100,
    calm: on('calm'),
    light: on('light'),
    blur: on('blur'),
    captions: on('captions'),
    show: on('show'),
    shot: v['shot'] === 'full' ? 'full' : 'own',
    advanced: on('advanced'),
    toLeader: on('toLeader'),
    fullTower: on('fullTower'),
  };
}
export const savePrefs = (p: Prefs): boolean => save(KEY, p);
