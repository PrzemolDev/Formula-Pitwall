/**
 * DEV-12: porównanie zdjęć z zatwierdzonymi wzorcami. Wzorzec zmienia tylko polecenie `obraz --zapisz "powód"`,
 * nigdy sama próba. Każdy rodzaj renderera ma własne wzorce, bo karta graficzna rysuje inaczej niż procesor.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeId, ROOT } from './env.ts';
import { loadCameras, type Graphics } from './picture.ts';
import { difference, readPng, shrink, sideBySide, writePng, type Picture } from './png.ts';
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
}
type Index = Record<string, Reference>;

/** Wzorce mają połowę boku zdjęcia: mniej miejsca, a uśrednienie gasi drobny szum na krawędziach. */
const SCALE = 2;
/** O tyle może się zmienić kolor punktu (0–255), zanim policzymy go jako inny. */
const COLOUR = 12;
/** Gdy ujęcie nie ma własnej tolerancji w kamery.json: procent zmienionych punktów. */
const USUAL = 0.1;

const folder = (g: Graphics, base = join(ROOT, 'wzorce-obrazu')): string =>
  join(base, g.kind === 'programowy' ? 'programowy' : 'karta');
const readIndex = (dir: string): Index =>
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
    index[key] = { version, build, browser: graphics.browser, date, why, panels };
  }
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(dir, 'wzorce.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  report.notes.push(`Zatwierdzone wzorce: ${s.id}, ${[...photos.keys()].join(', ')}. Powód: ${why}`);
}
