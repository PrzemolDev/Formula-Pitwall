/** Weekend solo w pamięci przeglądarki. Zapis powstaje po każdej sesji i między częściami kwalifikacji. */
import { pack, unpack } from '../net/protocol.ts';
import { checkWeekend, type SavedWeekend } from '../weekend/weekend.ts';

const KEY = 'pitwall-weekend';

/** Zapisany weekend albo powód, dla którego nie da się go wznowić. Niezgodny zapis zostaje, dopóki nie zastąpi go nowy. */
export function readWeekend(): { readonly saved: SavedWeekend | null; readonly problem: string | null } {
  try {
    const text = localStorage.getItem(KEY);
    if (!text) return { saved: null, problem: null };
    const found = checkWeekend(unpack(text));
    return 'ok' in found ? { saved: found.ok, problem: null } : { saved: null, problem: found.problem };
  } catch {
    return { saved: null, problem: null };
  }
}
/** false: przeglądarka nie zapisała weekendu. Przerwana część jest duża, więc przy braku miejsca zostają same wyniki. */
export function saveWeekend(saved: SavedWeekend | null): boolean {
  try {
    if (!saved) localStorage.removeItem(KEY);
    else
      try {
        localStorage.setItem(KEY, pack(saved));
      } catch {
        localStorage.setItem(KEY, pack({ ...saved, live: null }));
      }
    return true;
  } catch {
    return false;
  }
}
