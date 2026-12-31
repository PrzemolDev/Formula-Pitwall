/**
 * Weekend pokoju na dysku gospodarza, w folderze zapisy. Powstaje po każdej sesji i między częściami kwalifikacji, więc po
 * zamknięciu serwera można go dokończyć. Każdy weekend ma własny plik, a gra żadnego nie kasuje.
 */
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pack, unpack } from '../src/net/protocol.ts';
import { checkWeekend, nextSession, type SavedWeekend } from '../src/weekend/weekend.ts';

const NAME = /^weekend-[0-9a-z]{1,16}\.json$/;
const fileOf = (folder: string, id: string): string => join(folder, `weekend-${id}.json`);

/** null: gospodarz zamknął ten weekend, więc gra już go nie zaproponuje, ale plik zostaje. */
export function keepWeekend(folder: string, id: string, saved: SavedWeekend | null): void {
  const file = fileOf(folder, id);
  const content = saved ?? { ...unpack<object>(readFileSync(file, 'utf8')), closed: true };
  mkdirSync(folder, { recursive: true });
  // najpierw obok, a potem zamiana: przerwany zapis nie psuje poprzedniego
  writeFileSync(`${file}.tmp`, pack(content));
  renameSync(`${file}.tmp`, file);
}

export interface FoundWeekend {
  readonly resume: SavedWeekend | null;
  readonly notice: string | null;
}
/** Ostatni niedokończony weekend. Niezgodny zapis daje wiadomość dla gospodarza zamiast błędu. */
export function lastWeekend(folder: string): FoundWeekend {
  const none = { resume: null, notice: null };
  let files: string[];
  try {
    files = readdirSync(folder).filter((f) => NAME.test(f));
  } catch {
    return none;
  }
  const newest = files.map((f) => ({ f, at: statSync(join(folder, f)).mtimeMs })).sort((a, b) => b.at - a.at)[0]?.f;
  if (!newest) return none;
  try {
    const content = unpack<{ closed?: boolean }>(readFileSync(join(folder, newest), 'utf8'));
    if (content.closed) return none;
    const found = checkWeekend(content);
    if ('problem' in found) return { resume: null, notice: `${found.problem} (${newest})` };
    return nextSession(found.ok.weekend) ? { resume: found.ok, notice: null } : none;
  } catch {
    return { resume: null, notice: `Nie udało się odczytać zapisu weekendu ${newest}. Plik zostaje bez zmian.` };
  }
}
