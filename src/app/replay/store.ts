/**
 * Zapisy ostatnich wyścigów w pamięci przeglądarki, żeby powtórkę dało się otworzyć także z historii. Zapis to same
 * zasady wyścigu i polecenia, więc zajmuje mało miejsca. Zostają na komputerze gracza i nigdzie nie wychodzą.
 */
import { readLook } from '../../look/look.ts';
import { TEAM_LOOKS } from '../../render/teams.ts';
import { refusal, type Recording } from '../../sim/replay.ts';
import { DRIVERS } from '../../sim/setup.ts';
import type { People, Person } from '../people.ts';
import { isRecord, load, save } from '../storage.ts';
import type { ReplaySource } from './player.ts';

const KEY = 'pitwall-powtorki';
export const MOST_REPLAYS = 6;

interface Stored extends ReplaySource {
  readonly id: string;
}

/** Bez obrazków sponsorów: kilka takich wyglądów zajęłoby całą pamięć przeglądarki. */
const light = (people: People): People =>
  Object.fromEntries(
    Object.entries(people).map(([id, p]): [string, Person] => {
      const sponsors = Object.fromEntries(Object.entries(p.look.sponsors).filter(([, s]) => 'text' in s));
      return [id, { ...p, look: { ...p.look, sponsors } }];
    }),
  );

const recordingOk = (v: unknown): v is Recording =>
  isRecord(v) &&
  isRecord(v['config']) &&
  Array.isArray(v['config']['grid']) &&
  Array.isArray(v['commands']) &&
  typeof v['step'] === 'number';

/** Uszkodzony wpis znika sam. Wygląd i nazwy przechodzą te same kontrole co dane z sieci. */
function read(v: unknown): Stored | null {
  if (!isRecord(v) || typeof v['id'] !== 'string' || typeof v['me'] !== 'string') return null;
  const { id, me, recording, people } = v;
  if (!recordingOk(recording) || !isRecord(people)) return null;
  const out: Record<string, Person> = {};
  const { grid } = recording.config;
  for (const d of DRIVERS.filter(({ id: x }) => grid.some((g) => g.driverId === x))) {
    const p = people[d.id];
    if (!isRecord(p) || typeof p['name'] !== 'string' || typeof p['code'] !== 'string') return null;
    const look = readLook(p['look']) ?? TEAM_LOOKS[d.id]!;
    const number = Number.isInteger(p['number']) ? (p['number'] as number) : d.number;
    const team = typeof p['team'] === 'string' ? p['team'] : '';
    out[d.id] = {
      name: p['name'].slice(0, 40),
      code: p['code'].slice(0, 5),
      look,
      number,
      team,
      flag: look.flag ?? null,
    };
  }
  return out[me] ? { id, me, recording, people: out } : null;
}

export const readReplays = (v: unknown = load(KEY)): readonly Stored[] =>
  Array.isArray(v) ? v.flatMap((x) => read(x) ?? []) : [];

/** Dopisuje wyścig na początku. Gdy brakuje miejsca, ustępują najstarsze zapisy, a historia wyników zostaje cała. */
export function keepReplay(id: string, { recording, people, me }: ReplaySource): void {
  let next: readonly Stored[] = [
    { id, recording, people: light(people), me },
    ...readReplays().filter((r) => r.id !== id),
  ].slice(0, MOST_REPLAYS);
  while (next.length && !save(KEY, next)) next = next.slice(0, -1);
}

/** Zapis wyścigu z historii albo powód, dla którego powtórki nie ma. */
export function findReplay(id: string): { readonly source: ReplaySource | null; readonly why: string | null } {
  const source = readReplays().find((r) => r.id === id) ?? null;
  if (!source)
    return { source: null, why: `Gra trzyma powtórki ${MOST_REPLAYS} ostatnich wyścigów, a tej już nie ma.` };
  return { source, why: refusal(source.recording) };
}
