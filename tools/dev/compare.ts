/**
 * DEV-12: porównanie zdjęć z zatwierdzonymi wzorcami. Wzorzec zmienia tylko polecenie `obraz --zapisz "powód"`,
 * nigdy sama próba. Każdy rodzaj renderera ma własne wzorce, bo karta graficzna rysuje inaczej niż procesor.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeId, PRIVATE, ROOT } from './env.ts';
import { loadCameras, type Graphics } from './picture.ts';
import { difference, readPng, shrink, sideBySide, smallest, ssim, writePng, type Picture } from './png.ts';
import type { Problem } from './race.ts';
import type { Report } from './report.ts';
import type { Scenario } from './scenario.ts';

/** Zdjęcie i to, co było wtedy na stronie: nazwy widocznych paneli. */
export interface Photo {
  readonly file: Buffer;
  readonly panels: readonly string[];
}
interface Reference {
  readonly version: string;
  readonly build: string;
  readonly browser: string;
  readonly date: string;
  readonly why: string;
  readonly panels: readonly string[];
  /** Czy na zdjęciu są nazwy z folderu prywatne/. Starsze wzorce nie mają tego pola i powstały z prywatnymi nazwami. */
  readonly data?: Names;
}
export type Names = 'prywatne' | 'demonstracyjne';
export type Index = Record<string, Reference>;

/** Wzorce mają połowę boku zdjęcia: mniej miejsca, a uśrednienie gasi drobny szum na krawędziach. */
const SCALE = 2;
/** O tyle może się zmienić kolor punktu (0–255), zanim policzymy go jako inny. */
const COLOUR = 12;
/** Gdy ujęcie nie ma własnej tolerancji w kamery.json: procent zmienionych punktów. */
export const USUAL = 0.1;

export const folder = (g: Pick<Graphics, 'kind'>, base = join(ROOT, 'wzorce-obrazu')): string =>
  join(base, g.kind === 'programowy' ? 'programowy' : 'karta');
export const readIndex = (dir: string): Index =>
  existsSync(join(dir, 'wzorce.json')) ? (JSON.parse(readFileSync(join(dir, 'wzorce.json'), 'utf8')) as Index) : {};

/** Co jest nie tak z obrazem względem wzorca; pusta lista znaczy, że wszystko się zgadza. */
export function judge(
  reference: Picture,
  now: Picture,
  limit: number,
  panels: { before: readonly string[]; now: readonly string[] },
): {
  percent: number;
  where: string;
  map: Picture;
  problems: Array<{ rule: string; expected: string; actual: string }>;
} {
  const { percent, map, worst } = difference(reference, now, COLOUR);
  const problems = [];
  const gone = panels.before.filter((p) => !panels.now.includes(p));
  if (gone.length) problems.push({ rule: 'panele na ekranie', expected: gone.join(', '), actual: 'zniknęły' });
  if (percent > limit)
    problems.push({
      rule: 'obraz jak wzorzec',
      expected: `najwyżej ${limit}% zmienionych punktów`,
      actual: `${percent}%, najwięcej ${worst.where} (${worst.percent}% tego miejsca)`,
    });
  return { percent, where: worst.where, map, problems };
}

/** Porównuje zdjęcia jednego scenariusza. Brak wzorca jest pominięciem z gotową komendą, a nie zaliczeniem. */
export function againstReferences(
  report: Report,
  s: Scenario,
  photos: ReadonlyMap<string, Photo>,
  { required = false, base }: { required?: boolean; base?: string | undefined } = {},
): void {
  const graphics = report.graphics as Graphics | null;
  if (!graphics || !photos.size) return;
  const from = performance.now();
  const dir = folder(graphics, base);
  const index = readIndex(dir);
  const cameras = new Map(loadCameras().map((c) => [c.id, c]));
  const id = `obraz jak wzorzec: ${s.id}${s.track === 'monza' ? '' : ` ${s.track}`}`;
  const again = `npm run auto -- obraz ${s.id}`;
  const problems: Problem[] = [];
  const files: string[] = [];
  const data: Record<string, unknown> = {};
  let compared = 0;
  for (const [camera, photo] of photos) {
    const key = `${s.id}-${s.track}-${camera}`;
    const reference = index[key];
    if (!reference) continue;
    const before = readPng(readFileSync(join(dir, `${key}.png`)));
    const now = shrink(readPng(photo.file), SCALE);
    compared++;
    if (before.width !== now.width || before.height !== now.height) {
      const [expected, actual] = [before, now].map((p) => `${p.width * SCALE}×${p.height * SCALE}`);
      problems.push({
        rule: `${camera}: rozmiar`,
        step: 0,
        time: 0,
        driverId: null,
        expected: expected!,
        actual: actual!,
      });
      continue;
    }
    const limit = cameras.get(camera)?.tolerance ?? USUAL;
    const found = judge(before, now, limit, { before: reference.panels, now: photo.panels });
    data[camera] = { procent: found.percent, limit, najwiecej: found.where, wzorzec: reference.version };
    files.push(report.write(`porownanie-${key}.png`, writePng(sideBySide([before, now, found.map]))));
    for (const p of found.problems)
      problems.push({
        ...p,
        rule: `${camera}: ${p.rule}`,
        step: cameras.get(camera)?.step ?? 0,
        time: 0,
        driverId: null,
      });
  }
  const seconds = (performance.now() - from) / 1000;
  if (!compared) {
    const note = `Nie ma wzorców dla renderera „${graphics.kind}”. Zatwierdzenie: ${again} --zapisz "powód"`;
    // na laptopie i na torach bez wzorców zwykłe zdjęcia są nadal pełną próbą, więc wystarcza uwaga w raporcie
    if (!required) return void report.notes.push(`${id}: ${note}`);
    return void report.add({ id, kind: 'obraz', status: 'SKIP', required, seconds, note, problems: [], again });
  }
  const note = problems.length
    ? `Obejrzyj porownanie-*.png (wzorzec, teraz, różnice). Zmiana zamierzona: ${again} --zapisz "powód"`
    : `${compared} ujęć, najwyżej ${Math.max(...Object.values(data).map((d) => (d as { procent: number }).procent))}% zmienionych punktów`;
  report.add({
    ...{ id, kind: 'obraz', status: problems.length ? 'FAIL' : 'PASS', required: true, seconds, note, problems, again },
    ...{ data, files },
  });
}

/** Zatwierdza zdjęcia jako nowe wzorce. Wołane tylko na wyraźne polecenie z podanym powodem. */
export function approve(
  report: Report,
  s: Scenario,
  photos: ReadonlyMap<string, Photo>,
  why: string,
  base?: string,
): void {
  const graphics = report.graphics as Graphics;
  const dir = folder(graphics, base);
  mkdirSync(dir, { recursive: true });
  const index = readIndex(dir);
  const { version, build } = codeId();
  for (const [camera, { file, panels }] of photos) {
    const key = `${s.id}-${s.track}-${camera}`;
    writeFileSync(join(dir, `${key}.png`), writePng(shrink(readPng(file), SCALE)));
    const date = new Date().toISOString().slice(0, 10);
    index[key] = {
      version,
      build,
      browser: graphics.browser,
      date,
      why,
      panels,
      data: PRIVATE ? 'prywatne' : 'demonstracyjne',
    };
  }
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(dir, 'wzorce.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  report.notes.push(`Zatwierdzone wzorce: ${s.id}, ${[...photos.keys()].join(', ')}. Powód: ${why}`);
}

/** Stan wzorców przed audytem: gotowy, brakujący albo zrobiony w innych warunkach, więc nieporównywalny. */
export interface Stock {
  readonly ready: readonly string[];
  readonly missing: readonly string[];
  readonly unfit: ReadonlyArray<{ readonly key: string; readonly why: string }>;
  /** Nazwy, z którymi trzeba zbudować grę, żeby zdjęcia dało się porównać z gotowymi wzorcami. */
  readonly names: Names | null;
}
export function stock(
  wanted: readonly string[],
  index: Index,
  here: { readonly browser: string; readonly names: readonly Names[]; readonly exists: (key: string) => boolean },
): Stock {
  const [ready, missing, unfit]: [string[], string[], { key: string; why: string }[]] = [[], [], []];
  // jedna budowa gry ma jedne nazwy, więc przy mieszanych wzorcach liczą się te, których jest więcej
  const count = (n: Names): number => wanted.filter((k) => index[k] && (index[k].data ?? 'prywatne') === n).length;
  const names = [...here.names].sort((a, b) => count(b) - count(a))[0] ?? null;
  for (const key of wanted) {
    const r = index[key];
    if (!r || !here.exists(key)) {
      missing.push(key);
      continue;
    }
    const data = r.data ?? 'prywatne';
    const why =
      r.browser !== here.browser
        ? `przeglądarka ${r.browser}, a tu jest ${here.browser}`
        : !here.names.includes(data)
          ? `na wzorcu są nazwy ${data}, a tu ich nie ma`
          : data !== names
            ? `na wzorcu są nazwy ${data}, a większość wzorców ma ${names}`
            : '';
    if (why) unfit.push({ key, why });
    else ready.push(key);
  }
  return { ready, missing, unfit, names: ready.length ? names : null };
}

export interface Difference {
  readonly percent: number;
  readonly limit: number;
  readonly where: string;
  readonly ssim: number;
  readonly worst: number;
  /** Najmocniej zmieniony kwadrat 24 × 24 punkty zdjęcia: procent i miejsce. */
  readonly small: { readonly percent: number; readonly x: number; readonly y: number; readonly count: number };
  readonly problems: ReadonlyArray<{ readonly rule: string; readonly expected: string; readonly actual: string }>;
  readonly map: Picture;
}
/** Tyle punktów małego kwadratu musi się zmienić, żeby uznać, że zniknął albo zmienił się drobny element. */
export const SMALL = 25;
/** Tyle procent powierzchni może łagodnie zmienić barwę, zanim ktoś ma na to spojrzeć. */
export const TINT = 1;
/**
 * Łagodna zmiana barwy większej powierzchni. Tarka, która zmieniła odcień o kilka stopni, nie ma ani jednego punktu
 * ponad tolerancją, ale cała przesunęła się w tę samą stronę. Wynik to procent pól, w których średni kolor się przesunął.
 */
export function tint(a: Picture, b: Picture, shift = 5, side = 12): { percent: number; most: number } {
  const [columns, rows] = [Math.floor(a.width / side), Math.floor(a.height / side)];
  const sums = new Int32Array(columns * rows * 3);
  for (let y = 0; y < rows * side; y++)
    for (let x = 0; x < columns * side; x++) {
      const [i, t] = [(y * a.width + x) * 3, (Math.floor(y / side) * columns + Math.floor(x / side)) * 3];
      for (let k = 0; k < 3; k++) sums[t + k]! += b.rgb[i + k]! - a.rgb[i + k]!;
    }
  let [count, most] = [0, 0];
  for (let t = 0; t < sums.length; t += 3) {
    const moved = Math.max(...[0, 1, 2].map((k) => Math.abs(sums[t + k]!))) / (side * side);
    if (moved > shift) count++;
    most = Math.max(most, moved);
  }
  return { percent: +((300 * count) / Math.max(1, sums.length)).toFixed(1), most: +most.toFixed(1) };
}
/**
 * Porównanie dwóch zdjęć tą samą miarą, której używają wzorce, i dodatkowo kontrola drobnych elementów. Zdjęcia
 * z audytu są pełnej wielkości, a zapisany wzorzec jest już pomniejszony.
 */
export function differ(
  before: { readonly picture: Picture; readonly panels: readonly string[] },
  now: { readonly picture: Picture; readonly panels: readonly string[] },
  limit: number,
): Difference {
  const [a, b] = [before.picture, now.picture];
  const { percent, where, map, problems } = judge(a, b, limit, { before: before.panels, now: now.panels });
  const small = smallest(a, b);
  const { mean, worst } = ssim(a, b);
  const colour = tint(a, b);
  const found = [...problems];
  if (percent <= limit && small.percent >= SMALL)
    found.push({
      rule: 'drobny element',
      expected: `najwyżej ${SMALL}% zmian w każdym małym polu`,
      actual: `${small.percent}% w polu obok punktu ${small.x * SCALE}, ${small.y * SCALE}`,
    });
  if (!found.length && colour.percent > TINT)
    found.push({
      rule: 'łagodna zmiana barwy',
      expected: `najwyżej ${TINT}% powierzchni`,
      actual: `${colour.percent}% powierzchni, najmocniej o ${colour.most} z 255`,
    });
  return { percent, limit, where, ssim: mean, worst, small, problems: found, map };
}
export const half = (file: Buffer): Picture => shrink(readPng(file), SCALE);
