/** Skróty klawiszowe wyścigu. Gracz może zmienić każdy z nich, a napisy na przyciskach pokazują to, co wybrał. */
import { isRecord, load, save } from './storage.ts';

export const ACTIONS = [
  'save',
  'normal',
  'attack',
  'defend',
  'boost',
  'drs',
  'box',
  'keep',
  'shot',
  'film',
  'hud',
  'sound',
  'camera',
  'director',
  'detail',
] as const;
export type Action = (typeof ACTIONS)[number];
export type Keys = Readonly<Record<Action, string>>;

export const ACTION_NAMES: Readonly<Record<Action, string>> = {
  save: 'Oszczędzaj',
  normal: 'Normalnie',
  attack: 'Atakuj',
  defend: 'Obrona',
  boost: 'Boost',
  drs: 'DRS',
  box: 'BOX',
  keep: 'Nie oddawaj pozycji',
  shot: 'Cały tor',
  film: 'Ujęcia filmowe',
  hud: 'Ukryj panele',
  sound: 'Wycisz dźwięk',
  camera: 'Zmień kamerę',
  director: 'Reżyser',
  detail: 'Prosty albo pełny HUD',
};
export const DEFAULT_KEYS: Keys = {
  save: 'Digit1',
  normal: 'Digit2',
  attack: 'Digit3',
  defend: 'KeyQ',
  boost: 'KeyE',
  drs: 'KeyD',
  box: 'KeyB',
  keep: 'KeyW',
  shot: 'KeyM',
  film: 'KeyF',
  hud: 'KeyH',
  sound: 'KeyG',
  camera: 'KeyC',
  director: 'KeyV',
  detail: 'KeyZ',
};
const KEY = 'pitwall-klawisze';

/** Klawisze, które można przypisać. Esc, F2, F8 i strzałki mają stałe znaczenie. */
const NAMES: Readonly<Record<string, string>> = {
  Space: 'Spacja',
  Enter: 'Enter',
  Backquote: '~',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
};
export function keyName(code: string): string | null {
  const plain = /^(?:Key|Digit)(\w)$/.exec(code)?.[1];
  const pad = /^Numpad(\d)$/.exec(code)?.[1];
  return plain ?? (pad ? `Num ${pad}` : (NAMES[code] ?? null));
}

/** Klawisze zapasowe: jest ich więcej niż poleceń, więc zawsze któryś jest wolny. */
const SPARE = [...'ZXCVNKLPTYUIOJARS'].map((x) => `Key${x}`);

export function readKeys(v: unknown = load(KEY)): Keys {
  if (!isRecord(v)) return DEFAULT_KEYS;
  const out = { ...DEFAULT_KEYS };
  const added: Action[] = [];
  for (const a of ACTIONS)
    if (typeof v[a] === 'string' && keyName(v[a])) out[a] = v[a];
    else if (v[a] === undefined) added.push(a);
  // zapis ze starszej wersji nie zna nowych poleceń, a gracz mógł już zająć ich klawisz: wtedy dostają pierwszy wolny
  for (const a of added) {
    const taken = ACTIONS.filter((x) => x !== a).map((x) => out[x]);
    if (taken.includes(out[a])) out[a] = SPARE.find((code) => !taken.includes(code))!;
  }
  // dwa polecenia na jednym klawiszu: zapis jest uszkodzony
  return new Set(Object.values(out)).size === ACTIONS.length ? out : DEFAULT_KEYS;
}
export const saveKeys = (keys: Keys): boolean => save(KEY, keys);

/** Przypisuje klawisz. Gdy należał już do innego polecenia, oba zamieniają się klawiszami. */
export function assign(keys: Keys, action: Action, code: string): Keys {
  const other = ACTIONS.find((a) => a !== action && keys[a] === code);
  return { ...keys, [action]: code, ...(other ? { [other]: keys[action] } : {}) };
}
/** Klawiatura numeryczna zawsze zastępuje zwykłe cyfry, chyba że gracz dał jej własne polecenie. */
export function actionOf(keys: Keys, code: string): Action | null {
  const find = (c: string): Action | undefined => ACTIONS.find((a) => keys[a] === c);
  return find(code) ?? find(code.replace(/^Numpad(\d)$/, 'Digit$1')) ?? null;
}
