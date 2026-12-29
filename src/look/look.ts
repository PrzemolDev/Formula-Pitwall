/**
 * Wygląd bolidu wybrany przez gracza: wzór, kolory, kask i sponsorzy. To zwykłe dane, które przeglądarka zapisuje
 * i wysyła innym graczom. Moduł nie zna grafiki, bo tych samych reguł używa serwer.
 */
export const PATTERNS = ['comet', 'chevron', 'split', 'waves', 'ring', 'stripe', 'solid'] as const;
export type Pattern = (typeof PATTERNS)[number];

/** Miejsca na sponsorów, w kolejności od największego. */
export const PLACES = ['boki', 'pokrywa', 'tyl', 'przod', 'nos', 'plytkiTyl', 'plytkiPrzod'] as const;
export type Place = (typeof PLACES)[number];

/** Napis albo obrazek PNG zapisany jako tekst. */
export type Sponsor = { readonly text: string } | { readonly image: string };

/** Flagi, które da się narysować z samych pasów. */
export const FLAGS = ['pl', 'cz', 'ua', 'lt', 'de', 'at', 'hu', 'it', 'fr', 'be', 'nl', 'ie'] as const;
export type Flag = (typeof FLAGS)[number];

export interface Look {
  /** Numer startowy od 0 do 99. Bez niego zostaje fabryczny numer bolidu. */
  readonly number?: number;
  /** Nazwa zespołu. Bez niej zostaje fabryczna. */
  readonly team?: string;
  /** Flaga przy nazwie gracza. */
  readonly flag?: Flag;
  readonly p: Pattern;
  readonly c1: string;
  readonly c2: string;
  readonly c3: string;
  readonly helmet: readonly [string, string];
  readonly sponsors: { readonly [K in Place]?: Sponsor };
}

export const SPONSOR_LENGTH = 16;
/** Dłuższy bok obrazka w pikselach. */
export const IMAGE_SIDE = 512;
/** Najdłuższy zapis jednego obrazka (około 36 kB) i całego wyglądu z obrazkiem w każdym miejscu. */
export const IMAGE_TEXT = 48_000;
export const LOOK_TEXT = PLACES.length * IMAGE_TEXT + 2_000;

const PNG = 'data:image/png;base64,';
/** Pierwsze bajty pliku PNG: podpis i nagłówek IHDR, w którym stoją wymiary. */
const HEAD = '\x89PNG\r\n\x1a\n\0\0\0\rIHDR';

/**
 * Przyjmuje tylko mały PNG zapisany w tekście, nigdy adres z internetu. Wymiary czyta z nagłówka, zanim ktokolwiek
 * rozpakuje obrazek: kilka kilobajtów może się rozwinąć w miliardy pikseli.
 */
export function isPicture(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > IMAGE_TEXT || !v.startsWith(PNG)) return false;
  const body = v.slice(PNG.length);
  if (body.length < 60 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return false;
  const start = atob(body.slice(0, 32));
  const size = (at: number): number => [0, 1, 2, 3].reduce((sum, i) => sum * 256 + start.charCodeAt(at + i), 0);
  const fits = (n: number): boolean => n >= 1 && n <= IMAGE_SIDE;
  return start.startsWith(HEAD) && fits(size(16)) && fits(size(20));
}

/** Napis sponsora: bez znaków sterujących i bez #, które w sieci oznacza liczby specjalne. */
export const cleanText = (text: string): string =>
  text
    .replace(/[\p{C}#<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trimStart()
    .slice(0, SPONSOR_LENGTH);

export const isNumber = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 99;
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);

function readSponsor(v: unknown): Sponsor | null {
  const { text, image } = (v ?? {}) as { text?: unknown; image?: unknown };
  if (isPicture(image)) return { image };
  if (typeof text !== 'string' || text.length > 200) return null;
  const clean = cleanText(text).trimEnd();
  return clean ? { text: clean } : null;
}

/** Sprawdza wygląd z sieci albo z pamięci przeglądarki. Zły kolor lub wzór odrzuca całość, zły sponsor znika sam. */
export function readLook(v: unknown): Look | null {
  if (!v || typeof v !== 'object') return null;
  const { p, c1, c2, c3, helmet, sponsors, number, team, flag } = v as Record<string, unknown>;
  const [h1, h2] = Array.isArray(helmet) ? (helmet as unknown[]) : [];
  const pattern = PATTERNS.find((x) => x === p);
  if (!pattern || !isColor(c1) || !isColor(c2) || !isColor(c3) || !isColor(h1) || !isColor(h2)) return null;
  const from = (sponsors ?? {}) as Record<string, unknown>;
  const found = PLACES.flatMap((k) => {
    const sponsor = Object.hasOwn(from, k) ? readSponsor(from[k]) : null;
    return sponsor ? [[k, sponsor] as const] : [];
  });
  const name = typeof team === 'string' && team.length <= 200 ? cleanText(team).trimEnd() : '';
  const country = FLAGS.find((f) => f === flag);
  return {
    ...(isNumber(number) ? { number } : {}),
    ...(name ? { team: name } : {}),
    ...(country ? { flag: country } : {}),
    p: pattern,
    c1,
    c2,
    c3,
    helmet: [h1, h2],
    sponsors: Object.fromEntries(found),
  };
}
