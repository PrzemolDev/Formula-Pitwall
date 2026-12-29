/** Nazwy, trzyliterowe skróty i wygląd bolidów kierowców. W grze przez sieć zajęte auto ma nazwę gracza, wolne zostaje przy swojej. */
import type { Flag, Look } from '../look/look.ts';
import { TEAM_LOOKS, TEAMS } from '../render/teams.ts';
import { DRIVERS, type Driver } from '../sim/setup.ts';

export interface Person {
  readonly name: string;
  readonly code: string;
  /** Wybrany przez gracza albo fabryczny. */
  readonly look: Look;
  /** Numer na bolidzie: wybrany przez gracza, jeśli nikt go nie zajął, albo fabryczny. */
  readonly number: number;
  readonly team: string;
  readonly flag: Flag | null;
}
export type People = Readonly<Record<string, Person>>;

export type Looks = Readonly<Record<string, Look | null>>;

export function peopleFrom(names: Readonly<Record<string, string>> = {}, looks: Looks = {}): People {
  const out: Record<string, Person> = {};
  const numbers = numbersFor(new Set(Object.keys(names)), looks);
  const rest = ({ id, team }: Driver): Pick<Person, 'look' | 'number' | 'team' | 'flag'> => {
    const look = looks[id] ?? TEAM_LOOKS[id]!;
    return { look, number: numbers[id]!, team: look.team ?? TEAMS[team]!.name, flag: look.flag ?? null };
  };
  const human = new Set(Object.values(names).map((n) => n.toLocaleLowerCase('pl')));
  const taken = new Set<string>();
  for (const d of DRIVERS) {
    if (names[d.id]) continue;
    // gracz mógł wziąć inny bolid niż ten, który nosi jego nazwę
    const free = !human.has(d.name.toLocaleLowerCase('pl'));
    const { name, code } = free ? d : { name: `Komputer ${numbers[d.id]}`, code: `#${numbers[d.id]}` };
    out[d.id] = { name, code, ...rest(d) };
    taken.add(out[d.id]!.code);
  }
  for (const d of DRIVERS) {
    const name = names[d.id];
    if (!name) continue;
    const letters = name
      .replace(/[^\p{L}\p{N}]/gu, '')
      .slice(0, 3)
      .toLocaleUpperCase('pl');
    // skrót ma rozróżniać auta, więc przy powtórce albo za krótkiej nazwie zostaje numer
    const code = letters.length < 2 || taken.has(letters) ? `#${numbers[d.id]}` : letters;
    taken.add(code);
    out[d.id] = { name, code, ...rest(d) };
  }
  return out;
}

/**
 * Numery wszystkich bolidów, każdy inny. Pierwszeństwo mają ludzie w kolejności bolidów, a kto trafi na zajęty numer,
 * jedzie z fabrycznym albo z najbliższym wolnym. Każda przeglądarka liczy to samo z tych samych danych.
 */
function numbersFor(human: ReadonlySet<string>, looks: Looks): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  const used = new Set<number>();
  const give = (id: string, wanted: number): void => {
    let n = wanted;
    while (used.has(n)) n = (n + 1) % 100;
    used.add(n);
    out[id] = n;
  };
  const wish = ({ id }: Driver): number | undefined => looks[id]?.number;
  const chosen = DRIVERS.filter((d) => human.has(d.id) && wish(d) !== undefined);
  for (const d of chosen) if (!used.has(wish(d)!)) give(d.id, wish(d)!);
  for (const d of [...DRIVERS].sort((a, b) => Number(human.has(b.id)) - Number(human.has(a.id))))
    if (out[d.id] === undefined) give(d.id, human.has(d.id) ? d.number : (wish(d) ?? d.number));
  return out;
}
