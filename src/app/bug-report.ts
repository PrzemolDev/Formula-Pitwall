/**
 * Zgłoszenie błędu (F8): obraz, stan gry i ostatnie sekundy z chwili naciśnięcia, zebrane w jednym pliku ZIP. Nic nie
 * jest wysyłane ani zapisywane poza tym plikiem, a prywatne dane są z niego usuwane.
 */
import type { Recording } from '../sim/replay.ts';
import { stateHash } from '../sim/replay.ts';
import type { Race } from '../sim/race.ts';
import { zip, type Files } from './zip.ts';

/** Tyle ostatnich chwil pamięta gra: co 6 kroków, czyli 20 sekund wyścigu. */
const EVERY = 6;
const KEPT = 200;
const NOTES = 50;

/** Komunikaty błędów z całej strony, od jej otwarcia. */
const notes: string[] = [];
const note = (kind: string, what: readonly unknown[]): void => {
  const text = what.map((w) => (w instanceof Error ? (w.stack ?? w.message) : String(w))).join(' ');
  notes.push(`${(performance.now() / 1000).toFixed(1)} s ${kind}: ${text.slice(0, 2000)}`);
  if (notes.length > NOTES) notes.shift();
};
export function watchErrors(): void {
  addEventListener('error', (e) => note('błąd', [e.error ?? e.message]));
  addEventListener('unhandledrejection', (e) => note('błąd', [e.reason]));
  for (const kind of ['error', 'warn'] as const) {
    const own = console[kind].bind(console);
    console[kind] = (...what: unknown[]) => {
      note(kind === 'error' ? 'błąd' : 'ostrzeżenie', what);
      own(...what);
    };
  }
}

export interface Moment {
  readonly krok: number;
  readonly czas: number;
  /** Najdłuższa klatka od poprzedniej chwili (ms). */
  readonly klatkaMs: number;
  /** Skrót stanu: przy odtwarzaniu pokazuje pierwszą chwilę, w której coś poszło inaczej. */
  readonly skrot: string;
  readonly auta: ReadonlyArray<Readonly<Record<string, string | number | null>>>;
}

/** Ostatnie sekundy wyścigu, zapisywane w trakcie jazdy. */
export class BlackBox {
  private race: Race | null = null;
  private moments: Moment[] = [];
  private longest = 0;

  frame(ms: number): void {
    this.longest = Math.max(this.longest, ms);
  }
  look(race: Race): void {
    const last = this.moments.at(-1)?.krok ?? -Infinity;
    // nowy wyścig albo powrót do wcześniejszej chwili zaczyna zapis od nowa
    if (race !== this.race || race.step < last) this.moments = [];
    else if (race.step < last + EVERY) return;
    this.race = race;
    this.moments.push({
      ...{ krok: race.step, czas: +race.time.toFixed(2), klatkaMs: +this.longest.toFixed(1) },
      skrot: stateHash(race, false),
      auta: race.cars.map((c) => ({
        ...{ auto: c.driverId, droga: +c.distance.toFixed(2), wBok: +c.lateral.toFixed(2) },
        ...{ kmh: +(c.speed * 3.6).toFixed(1), tempo: c.tempo, stan: c.mode, rywal: c.rivalId, torJazdy: c.lane },
        ...{ klopot: c.trouble?.kind ?? null, aleja: c.pit?.phase ?? null, bateria: +c.energy.toFixed(3) },
      })),
    });
    this.longest = 0;
    if (this.moments.length > KEPT) this.moments.shift();
  }
  of(race: Race): readonly Moment[] {
    return race === this.race ? [...this.moments] : [];
  }
}

/** Oś czasu jednego rozbitego auta, w sekundach wyścigu. null: jeszcze do tego nie doszło. */
export interface WreckTimes {
  readonly auto: string;
  readonly miejsce: string;
  readonly uderzenie: number;
  stoi: number | null;
  wykrycie: number | null;
  /** Co wybrała dyrekcja (local, vsc albo sc) i kiedy. */
  decyzja: string | null;
  decyzjaO: number | null;
  /** Kiedy służby dostały termin zabrania auta i jaki to termin. */
  praca: number | null;
  termin: number | null;
  zabrany: number | null;
  kmh: number;
}

/** Pilnuje, co stało się z każdym rozbitym autem: od uderzenia do zabrania z toru. */
export class WreckLog {
  private race: Race | null = null;
  private step = -1;
  private readonly wrecks = new Map<string, WreckTimes>();

  look(race: Race): void {
    if (race !== this.race || race.step < this.step) this.wrecks.clear();
    this.race = race;
    this.step = race.step;
    const { time, control } = race;
    for (const c of race.cars) {
      if (!c.out) continue;
      let w = this.wrecks.get(c.driverId);
      if (!w) {
        w = {
          ...{ auto: c.driverId, miejsce: c.out.corner, uderzenie: c.out.at, stoi: null, wykrycie: null },
          ...{ decyzja: null, decyzjaO: null, praca: null, termin: null, zabrany: null, kmh: 0 },
        };
        this.wrecks.set(c.driverId, w);
      }
      const hazard = control?.state.hazards.find((h) => h.driverId === c.driverId);
      w.kmh = c.speed * 3.6;
      if (c.speed === 0) w.stoi ??= time;
      if (hazard) w.wykrycie ??= hazard.since;
      if (hazard?.ruling) {
        w.decyzja = hazard.ruling.response;
        w.decyzjaO ??= time;
      }
      if (hazard && hazard.clearAt !== null) {
        w.praca ??= time;
        w.termin = hazard.clearAt;
      }
      if (c.out.cleared) w.zabrany ??= time;
    }
  }
  of(race: Race): readonly WreckTimes[] {
    return race === this.race ? [...this.wrecks.values()].map((w) => ({ ...w })) : [];
  }
}

/** Usuwa z tekstu foldery, adresy i nazwy graczy. names: nazwa gracza i to, co ma stać zamiast niej. */
export function withoutPrivate(text: string, names: Readonly<Record<string, string>> = {}): string {
  let out = text
    .replace(/file:\/\/[^\s"'<>()]*\//gi, '')
    .replace(/\b(?:https?|wss?):\/\/[^\s"'<>()]+/gi, '(adres)')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]*\w/g, '(e-mail)')
    .replace(/\b[a-z]:[\\/](?:[^\\/\n"'<>|:]+[\\/])*/gi, '')
    .replace(/\\\\[^\s\\]+\\(?:[^\\\n"'<>|:]+\\)*/g, '')
    .replace(/\/(?:home|Users|root|mnt|tmp)\/(?:[^/\s"'<>:]+\/)*/g, '');
  // najdłuższe pierwsze, bo jedna nazwa może być częścią drugiej
  for (const [name, instead] of Object.entries(names).sort(([a], [b]) => b.length - a.length)) {
    const plain = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (plain) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${plain}(?![\\p{L}\\p{N}])`, 'giu'), instead);
  }
  return out;
}

/** Karta graficzna i ekran: tyle wystarcza, żeby zrozumieć kłopot z obrazem albo płynnością. */
export function hardware(gl: WebGL2RenderingContext | null): Record<string, string | number | null> {
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    karta: gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null,
    ekran: `${screen.width}x${screen.height}, skala ${devicePixelRatio}`,
    rdzenie: navigator.hardwareConcurrency ?? null,
  };
}

/** Panele z tej chwili jako obraz do położenia na widoku 3D. null: przeglądarka tego nie potrafi. */
function panels(stage: HTMLElement, names: Readonly<Record<string, string>>): Promise<HTMLImageElement | null> {
  const { clientWidth: w, clientHeight: h } = stage;
  const copy = stage.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('canvas').forEach((c) => (c.style.visibility = 'hidden'));
  const walk = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) walk.currentNode.nodeValue = withoutPrivate(walk.currentNode.nodeValue ?? '', names);
  const rules = [...document.styleSheets].flatMap((s) => {
    try {
      return [...s.cssRules].map((r) => r.cssText);
    } catch {
      return [];
    }
  });
  const root = document.createElement('div');
  root.id = 'root';
  const style = document.createElement('style');
  style.textContent = `${rules.join('\n').replace(/:root|\bhtml\b|\bbody\b/g, '#strona')}\n#strona{width:${w}px;height:${h}px;background:none!important}#stage{background:none!important}`;
  root.append(copy);
  const page = document.createElement('div');
  page.id = 'strona';
  page.append(style, root);
  const inside = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${inside}</foreignObject></svg>`;
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    setTimeout(() => resolve(null), 4000);
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/**
 * Obraz z tej chwili. Widok 3D trzeba skopiować od razu po narysowaniu klatki, bo przeglądarka zaraz go wyczyści,
 * dlatego kopia powstaje przed pierwszym czekaniem.
 */
export async function picture(
  canvas: HTMLCanvasElement | null,
  names: Readonly<Record<string, string>>,
): Promise<{ readonly file: Uint8Array; readonly panels: boolean } | null> {
  const stage = document.querySelector<HTMLElement>('#stage');
  if (!stage) return null;
  const sheet = document.createElement('canvas');
  [sheet.width, sheet.height] = [stage.clientWidth, stage.clientHeight];
  const x = sheet.getContext('2d')!;
  if (canvas) x.drawImage(canvas, 0, 0, sheet.width, sheet.height);
  const above = panels(stage, names);
  const bytes = async (): Promise<Uint8Array | null> => {
    const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, 'image/png'));
    return blob && new Uint8Array(await blob.arrayBuffer());
  };
  const plain = await bytes();
  try {
    const image = await above;
    if (!image) throw new Error('bez paneli');
    x.drawImage(image, 0, 0);
    return { file: (await bytes())!, panels: true };
  } catch {
    return plain && { file: plain, panels: false };
  }
}

/** Wszystko, co zostało zapamiętane w chwili naciśnięcia F8. */
export interface Caught {
  readonly at: Date;
  readonly facts: Readonly<Record<string, unknown>>;
  /** null poza wyścigiem. */
  readonly recording: Recording | null;
  readonly history: readonly Moment[];
  readonly names: Readonly<Record<string, string>>;
  readonly picture: ReturnType<typeof picture>;
}

export const caughtErrors = (names: Readonly<Record<string, string>>): string[] =>
  notes.map((n) => withoutPrivate(n, names));

const two = (n: number): string => String(n).padStart(2, '0');
export const reportName = (at: Date): string =>
  `BugReport-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.zip`;

const HOW = (recording: Recording | null): string =>
  `Zgłoszenie błędu z gry Formula Pitwall

opis.txt         co zauważył gracz
obraz.png        ekran z chwili naciśnięcia F8
raport.json      stan aut, decyzje, sędziowie, pogoda, płynność, komunikaty błędów
historia.json    ostatnie 20 sekund wyścigu, co 0,1 s
wyscig.json      zapis wyścigu do dokładnego odtworzenia

Odtworzenie, w folderze ze źródłami tej samej wersji gry:
  npm run auto -- zgloszenie <ten plik zip>
${recording ? `Błąd zgłoszono w kroku ${recording.step} (60 kroków na sekundę).` : 'Zgłoszenie powstało poza wyścigiem, więc nie ma czego odtwarzać: zostaje obraz i raport.'}

Nazwy graczy, foldery, adresy i kod pokoju nie trafiają do pliku.
`;

export async function reportFiles(c: Caught, text: string): Promise<Files> {
  // czyszczone są same teksty, żeby nazwa gracza taka jak nazwa pola nie zepsuła pliku
  const clean = (v: unknown): string =>
    JSON.stringify(v, (_, x: unknown) => (typeof x === 'string' ? withoutPrivate(x) : x), 1);
  const image = await c.picture;
  return {
    'opis.txt': `${withoutPrivate(text.trim()) || '(bez opisu)'}\n`,
    ...(image ? { 'obraz.png': image.file } : {}),
    'raport.json': clean({ ...c.facts, obrazZPanelami: image?.panels ?? null }),
    ...(c.recording
      ? { 'historia.json': JSON.stringify(c.history), 'wyscig.json': JSON.stringify({ recording: c.recording }) }
      : {}),
    'JAK-ODTWORZYC.txt': HOW(c.recording),
  };
}

export const reportZip = async (c: Caught, text: string): Promise<Uint8Array<ArrayBuffer>> =>
  zip(await reportFiles(c, text));
