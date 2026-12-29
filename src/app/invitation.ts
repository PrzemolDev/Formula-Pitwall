/**
 * Zaproszenie do pokoju: adres komputera gospodarza i kod. Pochodzi z linku, z pola w menu albo z poprzedniego
 * uruchomienia. Nie ma żadnej listy pokoi w internecie, więc sam kod wystarcza tylko wtedy, gdy adres jest już znany.
 */
import { NetClient, type Socket } from '../net/client.ts';
import { isRecord } from './storage.ts';

export interface Invitation {
  /** Adres z portem, na przykład 192.0.2.1:5317. */
  readonly address: string;
  readonly room: string;
  /** Klucz gospodarza, ma go tylko osoba, która uruchomiła serwer. */
  readonly host?: string;
}

export const DEFAULT_PORT = 5317;
const ADDRESS = '([a-z0-9][a-z0-9.-]*(?::\\d{1,5})?)';
const LINK = new RegExp(`^(?:https?://)?${ADDRESS}/?\\?pokoj=([\\w-]{4,64})(?:#gospodarz=([\\w-]{4,64})|#\\w*)?$`, 'i');
const PAIR = new RegExp(`^${ADDRESS}[\\s,;/]+([\\w-]{4,64})$`, 'i');
const ONLY_ADDRESS = new RegExp(`^(?:https?://)?${ADDRESS}/?$`, 'i');
const isAddress = (text: string): boolean => /[.:]/.test(text) || text === 'localhost';

/**
 * Czyta to, co gracz wpisał albo wkleił: cały link, adres i kod po spacji albo sam kod, gdy znany jest adres (known).
 * Zwraca zaproszenie albo zdanie, które mówi, czego brakuje.
 */
export function readInvitation(text: string, known: string | null): Invitation | string {
  const clean = text.trim();
  if (!clean) return 'Wklej link od gospodarza albo wpisz adres i kod pokoju.';
  const link = LINK.exec(clean);
  if (link) return { address: link[1]!, room: link[2]!, ...(link[3] ? { host: link[3] } : {}) };
  const pair = PAIR.exec(clean);
  if (pair && isAddress(pair[1]!))
    return { address: pair[1]!.includes(':') ? pair[1]! : `${pair[1]}:${DEFAULT_PORT}`, room: pair[2]! };
  if (/^[\w-]{4,64}$/.test(clean) && clean !== 'localhost')
    return known
      ? { address: known, room: clean }
      : 'Sam kod nie wystarczy, bo gra nie zna adresu gospodarza. Wklej cały link, który gospodarz widzi w swoim oknie.';
  if (ONLY_ADDRESS.test(clean)) return 'To jest sam adres. Dopisz po spacji kod pokoju albo wklej cały link.';
  return 'Nie rozpoznaję tego zaproszenia. Link wygląda tak: http://192.0.2.1:5317/?pokoj=KOD';
}

export const linkOf = ({ address, room }: Invitation): string => `http://${address}/?pokoj=${room}`;
/** Czy ta strona może połączyć się sama. Strona innego gospodarza nie może, więc trzeba przejść pod jego adres. */
export const canConnect = ({ address }: Invitation): boolean =>
  location.protocol === 'file:' || location.host === address;

const HOST_KEY = 'pitwall-gospodarz';
const seatKey = ({ room }: Invitation): string => `pitwall-miejsce-${room}`;

/** Zaproszenie z adresu strony. Plik otwarty z dysku nie ma takiego adresu. */
export function invitationHere(): Invitation | null {
  if (!/^https?:$/.test(location.protocol)) return null;
  const room = new URLSearchParams(location.search).get('pokoj');
  if (!room) return null;
  // klucz gospodarza znika z paska adresu, żeby nie trafił przypadkiem do skopiowanego linku
  const found = /^#gospodarz=([\w-]+)$/.exec(location.hash)?.[1];
  if (found) history.replaceState(null, '', location.pathname + location.search);
  return { address: location.host, room, ...(found ? { host: found } : {}) };
}

/** Czy ta przeglądarka była już w tym pokoju albo jest gospodarzem. */
export const isKnown = (x: Invitation): boolean => read(seatKey(x)) !== null || !!(x.host ?? read(HOST_KEY + x.room));

export function clientOf(x: Invitation): NetClient {
  if (x.host) write(HOST_KEY + x.room, x.host);
  const host = x.host ?? read(HOST_KEY + x.room);
  const secure = location.protocol === 'https:' && location.host === x.address;
  const address = `${secure ? 'wss' : 'ws'}://${x.address}/gra`;
  const key = seatKey(x);
  return new NetClient({
    open: () => new WebSocket(address) as unknown as Socket,
    room: x.room,
    ...(host ? { host } : {}),
    now: () => performance.now(),
    token: () => read(key) ?? write(key, randomKey()),
  });
}

// ---- pokój, w którym gracz jest albo był ----
const LAST = 'pitwall-ostatni-pokoj';
const ACTIVE = 'pitwall-polaczenie';
const parse = (text: string | null): Invitation | null => {
  try {
    const v: unknown = JSON.parse(text ?? 'null');
    if (!isRecord(v)) return null;
    const { address, room } = v;
    return typeof address === 'string' && typeof room === 'string' ? { address, room } : null;
  } catch {
    return null;
  }
};
export const lastRoom = (): Invitation | null => parse(read(LAST));
const textOf = (x: Invitation): string => JSON.stringify({ address: x.address, room: x.room });
/** Pokój, który naprawdę odpowiedział. Tylko do takiego gra proponuje powrót następnego dnia. */
export const setLastRoom = (x: Invitation): void => void write(LAST, textOf(x));
/** Zapamiętuje połączenie. Do zamknięcia karty odświeżenie strony wraca prosto do pokoju. null: gracz wyszedł. */
export function setActive(x: Invitation | null): void {
  const text = x && textOf(x);
  try {
    if (text) sessionStorage.setItem(ACTIVE, text);
    else sessionStorage.removeItem(ACTIVE);
  } catch {
    // bez zapisu po odświeżeniu trzeba dołączyć jeszcze raz
  }
}
export function activeRoom(): Invitation | null {
  try {
    const found = parse(sessionStorage.getItem(ACTIVE));
    return found && canConnect(found) ? found : null;
  } catch {
    return null;
  }
}

/** Klucz nie do odgadnięcia. crypto.randomUUID nie działa na stronach http, a getRandomValues tak. */
const randomKey = (): string =>
  [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * localStorage przetrwa zamknięcie karty. Gdy przeglądarka go blokuje, zostaje nazwa karty (window.name): żyje do jej
 * zamknięcia, więc odświeżenie strony nadal wraca na to samo miejsce.
 */
const TAB = 'pitwall:';
const tab = (): Record<string, string> => {
  try {
    return window.name.startsWith(TAB) ? (JSON.parse(window.name.slice(TAB.length)) as Record<string, string>) : {};
  } catch {
    return {};
  }
};
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return tab()[key] ?? null;
  }
}
function write(key: string, value: string): string {
  try {
    localStorage.setItem(key, value);
  } catch {
    window.name = TAB + JSON.stringify({ ...tab(), [key]: value });
  }
  return value;
}
