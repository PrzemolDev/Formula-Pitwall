/**
 * Profil w pliku. Gra otwarta z dysku i gra z adresu gospodarza mają w przeglądarce osobną pamięć, więc plik pozwala
 * przenieść nazwę, malowania, historię, sezon i ustawienia. Każda część przechodzi te same sprawdzenia co zapis.
 */
import { cleanName } from '../net/protocol.ts';
import { readLook, type Look } from '../look/look.ts';
import { readLiveries, type Livery } from './garage.ts';
import { readHistory, type RaceRecord } from './history.ts';
import { readKeys, type Keys } from './keys.ts';
import { readPrefs, type Prefs } from './prefs.ts';
import { readCareer, type Career } from './season.ts';
import { isRecord } from './storage.ts';

export interface Profile {
  readonly nick: string | null;
  readonly look: Look | null;
  readonly liveries: readonly Livery[];
  readonly history: readonly RaceRecord[];
  readonly career: Career;
  readonly prefs: Prefs;
  readonly keys: Keys;
}
const KIND = 'formula-pitwall-profil';

export const writeProfile = (p: Profile): string => JSON.stringify({ plik: KIND, wersja: 1, ...p });

/** null: to nie jest plik profilu. */
export function readProfile(text: string): Profile | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(v) || v['plik'] !== KIND) return null;
  return {
    nick: (typeof v['nick'] === 'string' && cleanName(v['nick'])) || null,
    look: readLook(v['look']),
    liveries: readLiveries(v['liveries']),
    history: readHistory(v['history']),
    career: readCareer(v['career']),
    prefs: readPrefs(v['prefs']),
    keys: readKeys(v['keys']),
  };
}
