/**
 * Porównanie zdjęć audytu z wzorcem albo z wersją odniesienia, każde zadanie w osobnym wątku. Tu powstaje stan każdego
 * zdjęcia i obrazy do arkusza, a decyzja o wyniku audytu zapada w audit.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { Strip, Tile } from './arkusz.ts';
import { differ, half, readIndex, USUAL } from './compare.ts';
import { loadCameras, loadSequences } from './picture.ts';
import { readPng, writePng } from './png.ts';
import type { ReportData } from './report.ts';

export const readJson = <T>(path: string): T | null => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
};
export type ShotState =
  | 'zgodne ze wzorcem'
  | 'inne niż wzorzec'
  | 'bez zmian względem odniesienia'
  | 'zmiana do oceny'
  | 'zmiana obejrzana'
  | 'usterka'
  | 'błąd'
  | 'niepełne';
export interface Verdict {
  readonly wynik: 'dobrze' | 'usterka' | null;
  readonly opis: string;
}
export type Verdicts = Readonly<Record<string, Verdict>>;
/** Ocena najdokładniejszego klucza: monza/noc-ulewa/za-grupa przed monza/noc-ulewa, monza i *. */
export const verdictFor = (all: Verdicts, key: string): Verdict | null => {
  const parts = key.split('/');
  for (let n = parts.length; n >= 0; n--) {
    const v = all[n ? parts.slice(0, n).join('/') : '*'];
    if (v?.wynik) return v;
  }
  return null;
};
/** Stan jednego zdjęcia. Porównanie z odniesieniem nigdy nie daje „zgodne ze wzorcem”. */
export function shotState(
  way: 'wzorzec' | 'odniesienie' | null,
  problems: ReadonlyArray<{ rule: string }>,
  seen: Verdict | null,
): ShotState {
  if (problems.some((p) => /panele|tekstury|pusta klatka|obraz /.test(p.rule) && p.rule !== 'obraz jak wzorzec'))
    return 'błąd';
  if (seen?.wynik === 'usterka') return 'usterka';
  if (!way) return 'niepełne';
  if (!problems.length) return way === 'wzorzec' ? 'zgodne ze wzorcem' : 'bez zmian względem odniesienia';
  if (way === 'wzorzec') return 'inne niż wzorzec';
  return seen?.wynik === 'dobrze' ? 'zmiana obejrzana' : 'zmiana do oceny';
}
export const TONE: Readonly<Record<ShotState, Tile['tone']>> = {
  ...{ błąd: 'bad', usterka: 'bad', 'inne niż wzorzec': 'bad', 'zmiana do oceny': 'look', 'zmiana obejrzana': 'look' },
  ...{ niepełne: 'none', 'zgodne ze wzorcem': 'good', 'bez zmian względem odniesienia': 'good' },
};

/** Zdjęcia zadania z panelami, które były wtedy widoczne. */
function photosOf(
  dir: string | null,
  data: ReportData | null,
): Map<string, { file: string; panels: readonly string[] }> {
  const all = new Map<string, { file: string; panels: readonly string[] }>();
  if (!dir || !data) return all;
  for (const c of data.cases)
    for (const [name, d] of Object.entries((c.id.startsWith('zdjęcia ') ? c.data : null) ?? {})) {
      const file = c.files?.find((f) => f.endsWith(`-${name}.png`));
      if (file) all.set(name, { file: join(dir, file), panels: (d as { panele?: string[] }).panele ?? [] });
    }
  return all;
}

/** Jedno zadanie ze zdjęciami: foldery raportów badanej wersji i wersji odniesienia oraz gotowe wzorce. */
export interface Job {
  readonly id: string;
  readonly out: string;
  readonly now: string | null;
  readonly before: string | null;
  readonly references: string;
  readonly ready: readonly string[];
  readonly verdicts: Verdicts;
}
export interface Compared {
  readonly tiles: Tile[];
  readonly strips: Strip[];
  readonly states: ShotState[];
}

export function comparePhotos({
  id: task,
  out,
  now: nowDir,
  before: beforeDir,
  references,
  ready,
  verdicts,
}: Job): Compared {
  const tiles: Tile[] = [];
  const states: ShotState[] = [];
  const cameras = loadCameras();
  const about = new Map([...cameras, ...loadSequences()].map((c) => [c.id, c.about]));
  const limits = new Map(cameras.map((c) => [c.id, c.tolerance ?? USUAL]));
  const index = readIndex(references);
  const [track, scenario] = task.split('/') as [string, string];
  const report = (dir: string | null): ReportData | null =>
    dir ? readJson<ReportData>(join(dir, 'raport.json')) : null;
  const data = report(nowDir);
  const now = photosOf(nowDir, data);
  const before = photosOf(beforeDir, report(beforeDir));
  const errors = (data?.cases ?? []).flatMap((c) => (c.id.startsWith('zdjęcia ') ? c.problems : []));
  const wanted = [...cameras.map((c) => c.id), ...[...now.keys()].filter((n) => !limits.has(n))];
  const motion = new Map<string, { before: string[]; now: string[]; most: number }>();
  for (const shot of wanted) {
    const id = `${task}/${shot}`;
    const mine = now.get(shot);
    const group = /^(?:ruch-(.+)|(za-grupa-klatka))-\d+$/.exec(shot);
    const name = `${track}-${scenario}-${shot}`;
    const reference = `${scenario}-${track}-${shot}`;
    const way = ready.includes(reference) ? 'wzorzec' : before.has(shot) ? 'odniesienie' : null;
    const save = (kind: string, file: Buffer): string => (
      writeFileSync(join(out, 'obrazy', `${name}-${kind}.png`), file),
      `obrazy/${name}-${kind}.png`
    );
    const picture = mine && half(readFileSync(mine.file));
    const earlier =
      way === 'wzorzec'
        ? { picture: readPng(readFileSync(join(references, `${reference}.png`))), panels: index[reference]!.panels }
        : way
          ? { picture: half(readFileSync(before.get(shot)!.file)), panels: before.get(shot)!.panels }
          : null;
    const d = picture && earlier ? differ(earlier, { picture, panels: mine.panels }, limits.get(shot) ?? USUAL) : null;
    const own = errors.filter((p) => p.rule.endsWith(` ${shot}`));
    const files = {
      now: picture ? save('teraz', writePng(picture)) : '',
      ...(earlier ? { before: save('przed', writePng(earlier.picture)) } : {}),
      ...(d && !group ? { map: save('roznice', writePng(d.map)) } : {}),
    };
    if (group) {
      const s = motion.get(group[1] ?? group[2]!) ?? { before: [], now: [], most: 0 };
      if (files.before) s.before.push(files.before);
      if (files.now) s.now.push(files.now);
      s.most = Math.max(s.most, d?.percent ?? 0);
      motion.set(group[1] ?? group[2]!, s);
      // ruch służy do obejrzenia: alarmem jest tylko klatka pusta, bez paneli albo bez tekstury
      if (own.length) states.push('błąd');
      continue;
    }
    const problems = [...own, ...(d?.problems ?? [])];
    const seen = verdictFor(verdicts, id);
    const state = mine ? shotState(way, problems, seen) : 'niepełne';
    states.push(state);
    const reason = problems
      .map((p) =>
        way === 'odniesienie' && p.rule === 'obraz jak wzorzec'
          ? `zmiana między wersjami: ${p.actual}`
          : `${p.rule}: jest ${p.actual}, ma być ${p.expected}`,
      )
      .join('; ');
    const lacks = state !== 'niepełne' ? '' : mine ? 'brak wzorca i brak zdjęcia odniesienia' : 'zdjęcie nie powstało';
    tiles.push({
      ...{ key: id, track, scenario, shot, state, tone: TONE[state] },
      why: [lacks, reason, seen ? `Ocena: ${seen.opis}` : ''].filter(Boolean).join('. ') || (about.get(shot) ?? ''),
      ...{ percent: d?.percent ?? null, ssim: d?.ssim ?? null, small: d?.small.percent ?? null, files },
      before: way === 'wzorzec' ? 'zatwierdzony wzorzec' : way ? 'wersja odniesienia' : 'z niczym',
    });
  }
  const strips = [...motion].map(([id, s]) => ({
    ...{
      key: `${task}/${id}`,
      about: about.get(id) ?? 'Kolejne klatki co 0,1 s za grupą',
      before: s.before,
      now: s.now,
    },
    note: s.before.length
      ? `Największa różnica klatki ${String(s.most).replace('.', ',')}%`
      : 'Bez porównania, do obejrzenia',
  }));
  return { tiles, strips, states };
}

/** Zadania po kolei na kilku wątkach, wyniki w kolejności zadań. Błąd jednego wątku przerywa porównanie. */
export async function compareAll(jobs: readonly Job[], lanes: number): Promise<Compared[]> {
  const results: Compared[] = new Array(jobs.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < jobs.length) {
      const i = next++;
      results[i] = await new Promise<Compared>((resolve, reject) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { obrazy: jobs[i] } });
        w.once('message', resolve);
        w.once('error', reject);
        w.once('exit', (code) => reject(new Error(`Porównanie ${jobs[i]!.id} przerwane, kod ${code}.`)));
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, lane));
  return results;
}
const job = isMainThread ? undefined : (workerData as { obrazy?: Job } | null)?.obrazy;
if (job) parentPort!.postMessage(comparePhotos(job));
