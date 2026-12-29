/** Profil gracza i jego zapisane malowania. Numer, zespół i flaga należą do wyglądu bolidu, bo widzą je także inni. */
import { cleanName } from '../net/protocol.ts';
import { readLook, type Look } from '../look/look.ts';
import { isRecord, load, newId, save } from './storage.ts';

const PROFILE = 'pitwall-profil';
const LIVERIES = 'pitwall-malowania';
export const MOST_LIVERIES = 12;

/** Nick albo null, gdy gracz jeszcze go nie wybrał. */
export function readNick(): string | null {
  const v = load(PROFILE);
  return (isRecord(v) && typeof v['nick'] === 'string' && cleanName(v['nick'])) || null;
}
export const saveNick = (nick: string | null): boolean => save(PROFILE, nick ? { nick } : null);

export interface Livery {
  readonly id: string;
  readonly name: string;
  readonly look: Look;
}
export function readLiveries(v: unknown = load(LIVERIES)): readonly Livery[] {
  if (!Array.isArray(v)) return [];
  return v
    .flatMap((x: unknown) => {
      if (!isRecord(x) || typeof x['id'] !== 'string' || typeof x['name'] !== 'string') return [];
      const look = readLook(x['look']);
      return look ? [{ id: x['id'], name: cleanName(x['name']) || 'Malowanie', look }] : [];
    })
    .slice(0, MOST_LIVERIES);
}
/** Zwraca nową listę albo null, gdy zabrakło miejsca. */
export function addLivery(list: readonly Livery[], name: string, look: Look): readonly Livery[] | null {
  if (list.length >= MOST_LIVERIES) return null;
  const next = [...list, { id: newId(), name: cleanName(name) || `Malowanie ${list.length + 1}`, look }];
  return save(LIVERIES, next) ? next : null;
}
export const saveLiveries = (list: readonly Livery[]): boolean => save(LIVERIES, list);
export function removeLivery(list: readonly Livery[], id: string): readonly Livery[] {
  const next = list.filter((l) => l.id !== id);
  save(LIVERIES, next);
  return next;
}
