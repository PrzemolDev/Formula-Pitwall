/** Wybór grafiki zapisany w pamięci przeglądarki: profil, własne ustawienia i to, co było przed testem komputera. */
import { graphicsOf, isPreset, PRESETS, readOwn, type Graphics, type Quality } from '../render/graphics.ts';
import { isRecord, load, save } from './storage.ts';

export interface GraphicsChoice {
  readonly quality: Quality;
  /** Własne ustawienia zostają w pamięci także wtedy, gdy gracz wybrał gotowy profil. */
  readonly own: Graphics;
}
const QUALITY_KEY = 'pitwall-jakosc';
const OWN_KEY = 'pitwall-grafika-wlasna';
const BEFORE_KEY = 'pitwall-grafika-poprzednia';
const isQuality = (v: unknown): v is Quality => v === 'own' || isPreset(v);

export const graphicsNow = ({ quality, own }: GraphicsChoice): Graphics => graphicsOf(quality, own);

/** Czy gracz zapisał już własny profil. */
export const hasOwn = (): boolean => load(OWN_KEY) !== null;

export function readChoice(): GraphicsChoice {
  let quality: Quality = 'high';
  try {
    // ten zapis jest zwykłym słowem, a nie JSON-em, bo tak zapisywały go starsze wersje
    const q = localStorage.getItem(QUALITY_KEY);
    if (isQuality(q)) quality = q;
  } catch {
    // pamięć przeglądarki bywa zablokowana: zostaje wartość domyślna
  }
  return { quality, own: readOwn(load(OWN_KEY)) };
}
export function saveChoice({ quality, own }: GraphicsChoice): void {
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    // brak zapisu nie przeszkadza w grze
  }
  if (quality === 'own') save(OWN_KEY, own);
}

/** Ustawienia sprzed przyjęcia propozycji testu, żeby gracz mógł do nich wrócić. */
export function readBefore(): GraphicsChoice | null {
  const v = load(BEFORE_KEY);
  if (!isRecord(v) || !isQuality(v['quality'])) return null;
  return { quality: v['quality'], own: v['own'] ? readOwn(v['own']) : PRESETS.high };
}
export const saveBefore = (choice: GraphicsChoice | null): boolean => save(BEFORE_KEY, choice);
