/** Próby z prawdziwą grą w przeglądarce: zdjęcia z tych samych ujęć, plansze, menu, zgodność z symulacją i karta graficzna. */
import { spawnSync } from 'node:child_process';
import { configMark, verify } from '../../src/sim/replay.ts';
import { grid22 } from '../stawka.ts';
import { Browser } from './browser.ts';
import { GameWindow, loadCameras, loadSequences, type Camera } from './picture.ts';
import type { Photo } from './compare.ts';
import { badPicture, look, readPng } from './png.ts';
import { runRace, type Problem, type Status } from './race.ts';
import type { Report } from './report.ts';
import { missingIn, setupOf, type Scenario } from './scenario.ts';

const problem = (rule: string, expected: string, actual: string, step = 0): Problem => ({
  ...{ rule, step, time: 0, driverId: null, expected, actual },
});
const since = (from: number): number => (performance.now() - from) / 1000;
const text = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 600);

export interface PhotoOptions {
  readonly width?: number;
  readonly height?: number;
  readonly quality?: 'low' | 'medium' | 'high';
  readonly cameras?: readonly string[] | undefined;
  /**
   * Przejdź po kolei także przez wcześniejsze ujęcia, choć zdjęć z nich nie trzeba. Mgła i kamera pamiętają, co było
   * rysowane wcześniej, więc tylko wtedy wybrane ujęcie jest co do punktu takie jak w pełnym zestawie.
   */
  readonly inOrder?: boolean;
  /** Kolejne klatki co 0,1 s z ujęcia za grupą: ruch deszczu i wody widać dopiero w serii. */
  readonly series?: number;
  /** Krótkie sekwencje ruchu z sekwencje.json dla tego toru i scenariusza. */
  readonly motion?: boolean;
  /** Rysuje każdą klatkę po drodze, jak dawniej. Tylko do sprawdzenia, że skrót niczego nie zmienia w obrazie. */
  readonly drawAll?: boolean;
  /** Czy brak funkcji w grze czyni zestaw niepełnym. */
  readonly required?: boolean;
}

/** Zdjęcia jednego scenariusza ze wszystkich ujęć. Zwraca pliki według ujęcia. */
export async function photos(report: Report, s: Scenario, options: PhotoOptions = {}): Promise<Map<string, Photo>> {
  const files = new Map<string, Photo>();
  const again = `npm run auto -- zdjecia ${s.id}`;
  const missing = missingIn(s.setup);
  if (missing.length) {
    report.add({
      ...{
        id: `zdjęcia ${s.id}`,
        kind: 'obraz',
        status: 'SKIP',
        required: options.required ?? true,
        seconds: 0,
        problems: [],
        again,
      },
      note: `Gra nie ma jeszcze: ${missing.join(', ')}`,
    });
    return files;
  }
  const from = performance.now();
  const { width = 1280, height = 720, quality = 'high' } = options;
  const names: string[] = [];
  const problems: Problem[] = [];
  let game: GameWindow | null = null;
  let status: Status = 'PASS';
  let note = '';
  const details: Record<string, unknown> = {};
  try {
    const chosen = (c: Camera): boolean => !options.cameras?.length || options.cameras.includes(c.id);
    const inTime = loadCameras().sort((a, b) => a.step - b.step);
    const cameras = options.inOrder ? inTime.slice(0, inTime.findLastIndex(chosen) + 1) : inTime.filter(chosen);
    if (!cameras.length) throw new Error(`Nie ma ujęcia ${options.cameras?.join(', ')}.`);
    // autopilot jedzie bez obrazu, a gra dostaje jego polecenia
    const motion = options.motion
      ? loadSequences()
          .filter((q) => q.track === s.track && q.scenario === s.id)
          .sort((a, b) => a.step - b.step)
      : [];
    const steps = [...cameras.map((c) => c.step), ...motion.map((q) => q.step + q.every * q.count)];
    const plan = runRace(s, s.seed, { stopAt: Math.max(...steps) + 600 });
    game = await GameWindow.open({ width, height, quality });
    report.graphics = game.graphics;
    if (game.graphics.kind === 'brak') throw new Error('Przeglądarka nie ma WebGL, więc obrazu nie da się sprawdzić.');
    await game.start(setupOf(s), s.seed, plan.recording!.commands);
    const sparing = !options.drawAll;
    /** Dojazd do chwili zdjęcia. Bez rysowania, chyba że ktoś chce sprawdzić sam skrót. */
    const go = async (step: number, drawn: number, fps: number): Promise<number> => {
      if (sparing) await game!.drawing(false);
      return game!.advance({ step }, drawn, fps);
    };
    const save = async (c: Camera, name: string): Promise<void> => {
      const file = await game!.shot(c, sparing);
      const why = badPicture(file, width, height);
      if (why) problems.push(problem(`obraz ${name}`, 'prawidłowa klatka', why, c.step));
      names.push(report.write(`${s.id}-${name}.png`, file));
      const { panels, missing } = await game!.health();
      details[name] = { krok: c.step, ...(why ? {} : look(readPng(file))), ...(await game!.stats()), panele: panels };
      if (missing.length) problems.push(problem(`tekstury ${name}`, 'wszystkie wczytane', missing.join(', '), c.step));
      if (c.hud && !panels.length) problems.push(problem(`panele ${name}`, 'widoczne', 'nie ma żadnego', c.step));
      if (name === c.id) files.set(name, { file, panels });
    };
    for (const c of cameras) {
      const step = await go(c.step, 0.6, 15);
      if (step !== c.step) problems.push(problem(`chwila zdjęcia ${c.id}`, `krok ${c.step}`, `krok ${step}`, step));
      if (chosen(c)) await save(c, c.id);
      else await game.aim(c, sparing);
    }
    // kolejne klatki dopiero na końcu, bo przesuwają wyścig, a zdjęcia wszystkich wariantów mają być z tej samej chwili
    const group = cameras.find((c) => c.id === 'za-grupa');
    const last = cameras.at(-1)?.step ?? 0;
    for (let k = 1; group && k <= (options.series ?? 0); k++) {
      await go(last + k * 6, 1, 10);
      await save({ ...group, step: last + k * 6 }, `za-grupa-klatka-${k}`);
    }
    for (const q of motion) {
      const { hud, follow, dist = 0, ...view } = q.camera ?? { hud: true, follow: 0 };
      for (let k = 0; k < q.count; k++) {
        const step = q.step + q.every * k;
        // pierwsza klatka ma rozbieg, dalej czas płynie równo co dwa kroki, żeby sprężyny i dym nie skakały
        await game.pose(follow, q.lateral ?? null);
        const shot = q.shots?.[k];
        if (shot) await game.gameShot(shot);
        const at = await go(step, k ? q.every / 60 : 1.5, 30);
        if (at !== step) problems.push(problem(`chwila klatki ${q.id}`, `krok ${step}`, `krok ${at}`, at));
        // równe kroki powiększenia, a nie odległości, bo o wymianie modelu decyduje wielkość auta na obrazie
        const far = dist * ((q.distTo ?? dist) / dist) ** (k / Math.max(1, q.count - 1));
        const c: Camera = { id: q.id, about: q.about, step, hud, follow, ...view, ...(dist ? { dist: far } : {}) };
        await save(c, `ruch-${q.id}-${k + 1}`);
      }
      await game.pose(follow, null);
    }
    for (const e of game.browser.errors) problems.push(problem('bez błędów w konsoli', 'brak błędów', e));
    if (problems.length) status = 'FAIL';
    note = `${names.length} obrazów, renderer ${game.graphics.kind}. To kontrola pliku, wygląd trzeba obejrzeć`;
  } catch (e) {
    status = 'ERROR';
    note = text(e);
  } finally {
    await game?.close();
  }
  report.add({
    ...{ id: `zdjęcia ${s.id}`, kind: 'obraz', status, required: true, seconds: since(from), note, problems, again },
    ...{ data: details, files: names },
  });
  return files;
}

/** Plansza 2 × 2 dla jednego ujęcia. Brakujący wariant ma puste pole z podpisem, a nie zostaje po cichu pominięty. */
export async function sheet(
  report: Report,
  camera: string,
  tiles: ReadonlyArray<{ title: string; file: Buffer | null }>,
): Promise<void> {
  const browser = await Browser.open({ width: 1600, height: 960 });
  try {
    await browser.run(
      ({ tiles, camera }) => {
        document.body.style.cssText =
          'margin:0;background:#101418;color:#fff;font:600 20px system-ui;display:grid;grid-template:repeat(2,480px)/1fr 1fr';
        for (const { title, data } of tiles) {
          const box = document.createElement('div');
          const name = document.createElement('div');
          name.textContent = `${title} | ${camera}${data ? '' : ' | brak w grze'}`;
          name.style.cssText = 'height:30px;line-height:30px;padding:0 12px';
          box.append(name);
          if (data) {
            const image = new Image();
            image.src = `data:image/png;base64,${data}`;
            image.style.cssText = 'width:800px;height:450px;object-fit:cover;display:block';
            box.append(image);
          }
          document.body.append(box);
        }
        return Promise.all([...document.images].map((i) => i.decode())).then(() => true);
      },
      { tiles: tiles.map(({ title, file }) => ({ title, data: file?.toString('base64') ?? null })), camera },
    );
    report.write(`plansza-${camera}.png`, await browser.shot());
  } finally {
    await browser.close();
  }
}

/**
 * DEV-02: ten sam wyścig w grze z obrazem i bez niego. Gra dostaje nierówne klatki, część z nich rysuje, a po drodze
 * zapisuje przebieg. Node.js odtwarza każdy zapis i porównuje skrót stanu.
 */
export async function agreement(report: Report, s: Scenario, until = Infinity): Promise<void> {
  const from = performance.now();
  const again = `npm run auto -- zgodnosc ${s.id}`;
  const problems: Problem[] = [];
  let game: GameWindow | null = null;
  let status: Status = 'PASS';
  let note = '';
  try {
    const plain = runRace(s, s.seed);
    game = await GameWindow.open({ width: 640, height: 360, quality: 'low' });
    report.graphics ??= game.graphics;
    await game.start(setupOf(s), s.seed, plain.recording!.commands);
    const last = Math.min(until, plain.steps);
    const points = [...new Set([600, 1800, 3600, 7200, last].filter((p) => p <= last))];
    let checked = 0;
    for (const point of points) {
      await game.unevenly(point);
      const rec = await game.recording();
      if (rec.configMark !== configMark(plain.recording!.config)) {
        problems.push(problem('ta sama konfiguracja', plain.recording!.configMark, rec.configMark, rec.step));
        break;
      }
      const { race, matches } = verify(rec);
      if (!matches) {
        problems.push(
          problem(
            'ten sam stan z obrazem i bez',
            'zgodny skrót stanu',
            `różnica między krokiem ${checked} a ${race.step}`,
            race.step,
          ),
        );
        break;
      }
      checked = race.step;
    }
    if (problems.length) status = 'FAIL';
    note = `zgodne do kroku ${checked} z ${plain.steps}, sprawdzone w ${points.length} miejscach`;
  } catch (e) {
    status = 'ERROR';
    note = text(e);
  } finally {
    await game?.close();
  }
  report.add({
    id: `zgodność ${s.id}`,
    kind: 'zgodność',
    status,
    required: true,
    seconds: since(from),
    note,
    problems,
    again,
  });
}

/** Wybór ustawień prawdziwymi kliknięciami i porównanie z konfiguracją, na której ruszył wyścig. */
export async function menu(
  report: Report,
  wanted: Readonly<Record<string, string>> = {},
  strict = true,
): Promise<void> {
  const from = performance.now();
  const names = Object.entries(wanted).map(([k, v]) => `${k}=${v}`);
  const id = `menu: monaco, 5 okrążeń${names.length ? `, ${names.join(', ')}` : ''}`;
  const missing = missingIn(wanted);
  const base = {
    id,
    kind: 'menu',
    required: true,
    again: `npm run auto -- menu ${names.map((n) => `--${n.replace('=', ' ')}`).join(' ')}`.trim(),
  } as const;
  if (missing.length)
    return void report.add({
      ...base,
      required: strict,
      status: 'SKIP',
      seconds: 0,
      problems: [],
      note: `Gra nie ma jeszcze: ${missing.join(', ')}`,
    });
  const problems: Problem[] = [];
  let game: GameWindow | null = null;
  let status: Status = 'PASS';
  let note = '';
  try {
    game = await GameWindow.open({ width: 1280, height: 720, quality: 'low' });
    const { browser } = game;
    await browser.click('.glowne nav a[href="#gp"]');
    await browser.click('[data-track="monaco"]');
    await browser.click('[data-laps="5"]');
    // przyciski pory dnia i pogody mają nazwę pola i wartość w atrybucie, tak jak tory mają data-track
    for (const [key, value] of Object.entries(wanted)) await browser.click(`[data-${key.toLowerCase()}="${value}"]`);
    await browser.click('.choose');
    await browser.click('.go');
    await browser.until('budowa toru', () => !(window as any).pitwall.getSnapshot().building); // eslint-disable-line
    await game.unevenly(400);
    const rec = await game.recording();
    const config = rec.config as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries({ trackId: 'monaco', laps: 5, ...wanted }))
      if (config[key] !== value) problems.push(problem(`menu przekazuje ${key}`, String(value), String(config[key])));
    if (rec.step < 400) problems.push(problem('wyścig rusza po kliknięciu', 'krok 400', `krok ${rec.step}`));
    for (const e of browser.errors) problems.push(problem('bez błędów w konsoli', 'brak błędów', e));
    if (problems.length) status = 'FAIL';
    note = 'tor, okrążenia i start wybrane prawdziwymi kliknięciami';
  } catch (e) {
    status = 'ERROR';
    note = text(e);
  } finally {
    await game?.close();
  }
  report.add({ ...base, status, seconds: since(from), note, problems });
}

/** Sceny pomiaru płynności: ten sam tor i ziarno, więc różnicę robią tylko warunki i liczba aut. */
const SCENES = [
  { name: 'suchy dzień, 5 aut', setup: {}, more: 0 },
  { name: 'nocna ulewa, 5 aut', setup: { timeOfDay: 'night', weather: 'rain' }, more: 0 },
  { name: 'suchy dzień, próbnie 22 auta', setup: {}, more: 17 },
  { name: 'nocna ulewa, próbnie 22 auta', setup: { timeOfDay: 'night', weather: 'rain' }, more: 17 },
] as const;
/** Pomiar wybranego toru: stawka, jaką naprawdę jeździ gracz od wersji 0.6.0. */
const TEN = [
  { name: 'suchy dzień, start dziesięciu aut', setup: {}, more: 0 },
  { name: 'nocna ulewa, start dziesięciu aut', setup: { timeOfDay: 'night', weather: 'rain' }, more: 0 },
] as const;
/** Odbiór wersji 0.6.0 i 0.7.0: te same cztery chwile wyścigu z pięcioma i z dziesięcioma autami. */
const NIGHT = { timeOfDay: 'night', weather: 'rain' } as const;
const FIVE_TEN = ([5, 10] as const).flatMap(
  (cars) =>
    [
      { name: `start, ${cars} aut`, setup: { cars, laps: 10 }, more: 0 },
      { name: `nocna ulewa, ${cars} aut`, setup: { ...NIGHT, cars, laps: 10 }, more: 0 },
      { name: `wspólny zjazd w nocnej ulewie, ${cars} aut`, setup: { ...NIGHT, cars, laps: 10 }, more: 0, at: 'zjazd' },
      { name: `restart po Safety Car, ${cars} aut`, setup: { cars, laps: 10 }, more: 0, at: 'restart' },
    ] as const,
);
interface Scene {
  readonly name: string;
  readonly setup: Readonly<Record<string, unknown>>;
  readonly more: number;
  readonly at?: 'zjazd' | 'restart';
}

export interface Smooth {
  readonly fps: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly low1: number;
}
/** low1: średnia liczba klatek na sekundę w najwolniejszym jednym procencie klatek. */
export function smoothness(frames: readonly number[]): Smooth {
  const sorted = [...frames].sort((a, b) => a - b);
  const at = (share: number): number =>
    +(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0).toFixed(1);
  const rate = (list: readonly number[]): number =>
    list.length ? +(1000 / (list.reduce((a, b) => a + b, 0) / list.length)).toFixed(1) : 0;
  const slow = sorted.slice(-Math.max(1, Math.floor(sorted.length / 100)));
  return { fps: rate(sorted), p50: at(0.5), p95: at(0.95), p99: at(0.99), low1: rate(slow) };
}
const median = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Zasilacz albo bateria: na baterii laptop zwalnia, więc bez tego pomiarów nie da się porównać. */
function power(): string {
  if (process.platform !== 'win32') return 'nieznane';
  const ask = '(Get-CimInstance Win32_Battery | Select-Object -First 1).BatteryStatus';
  const { stdout } = spawnSync('powershell', ['-NoProfile', '-Command', ask], { encoding: 'utf8', timeout: 15_000 });
  const state = (stdout ?? '').trim();
  return state === '1' ? 'bateria' : state ? 'zasilacz' : 'bez baterii albo nieznane';
}

const LIVE = { width: 1920, height: 1080, quality: 'high', live: true } as const;
/**
 * Prawdziwa gra na prawdziwej karcie, w czasie rzeczywistym. Najpierw raz tak, jak widzi ją gracz, z limitem
 * odświeżania ekranu, a potem `rounds` razy bez limitu, żeby poznać zapas mocy. Bez karty graficznej próba jest
 * pominięta, a nie zaliczona. Nie ma progów, dopóki nie znamy naturalnego rozrzutu na laptopie (DEV-11).
 */
export async function realGraphics(
  report: Report,
  s: Scenario,
  {
    rounds = 0,
    seconds = 6,
    force = false,
    track,
    fiveTen = false,
  }: { rounds?: number; seconds?: number; force?: boolean; track?: string | undefined; fiveTen?: boolean } = {},
): Promise<void> {
  const from = performance.now();
  const base = {
    kind: 'obraz',
    required: true,
    again: `npm run auto -- karta${fiveTen ? ' --stawki' : ''}${track ? ` --track ${track}` : ''}`,
  } as const;
  const scenes: readonly Scene[] = fiveTen ? FIVE_TEN : track ? TEN : SCENES;
  const whole = 'karta graficzna, gra na żywo';
  let game: GameWindow | null = null;
  try {
    game = await GameWindow.open(LIVE);
    report.graphics = { ...game.graphics, zasilanie: power() };
    if (game.graphics.kind !== 'sprzętowy' && !force)
      return void report.add({
        ...{ ...base, id: whole, status: 'SKIP', seconds: since(from), problems: [] },
        note: `Tu nie ma karty graficznej (renderer ${game.graphics.kind}). Tę próbę trzeba zrobić na laptopie.`,
      });
    const measured = (scene: Scene, unlimited: boolean) => ({
      ...scene,
      unlimited,
      runs: [] as Smooth[],
      errors: [] as string[],
      frames: 0,
      seconds: 0,
      stats: {},
    });
    const onScreen = scenes.map((scene) => measured(scene, false));
    const free = rounds ? scenes.map((scene) => measured(scene, true)) : [];
    // sceny na zmianę, a nie jedna po drugiej: nagrzanie laptopa rozkłada się wtedy na wszystkie tak samo
    for (const round of [onScreen, ...Array.from({ length: rounds }, () => free)])
      for (const scene of round) {
        if (missingIn(scene.setup).length) continue;
        const begin = performance.now();
        // próbne auta zostają w widoku do zamknięcia okna, więc każda scena dostaje własne
        await game.close();
        game = await GameWindow.open({ ...LIVE, unlimited: scene.unlimited });
        await game.start(
          { ...setupOf(s), ...(track && { track, cars: 10 }), ...scene.setup } as ReturnType<typeof setupOf>,
          s.seed,
        );
        if (scene.more) await game.crowd(grid22(scene.more));
        if (scene.at) await game.until(scene.at);
        // 7 s rozgrzewki: shadery trafiają na kartę, gasną światła i pomiar obejmuje start całej stawki. Zjazd całej
        // dziesiątki trwa około 10 s od pierwszego auta w alei, więc tam rozgrzewka jest krótsza, a pomiar dłuższy
        const frames = scene.at ? await game.frames(3, seconds + 3) : await game.frames(7, seconds);
        scene.frames += frames.length;
        scene.runs.push(smoothness(frames));
        scene.stats = await game.stats();
        scene.errors.push(...game.browser.errors);
        scene.seconds += since(begin);
      }
    for (const { name, unlimited, setup, runs, errors, frames, seconds, stats } of [...onScreen, ...free]) {
      const id = `płynność${track ? ` ${track}` : ''}${unlimited ? ' bez limitu ekranu' : ''}: ${name}`;
      const missing = missingIn(setup);
      if (missing.length) {
        const note = `Gra nie ma jeszcze: ${missing.join(', ')}`;
        report.add({ ...base, id, required: false, status: 'SKIP', seconds: 0, problems: [], note });
        continue;
      }
      const middle = Object.fromEntries(
        (['fps', 'p50', 'p95', 'p99', 'low1'] as const).map((k) => [k, median(runs.map((r) => r[k]))]),
      ) as unknown as Smooth;
      const all = runs.map((r) => r.fps);
      const spread = runs.length > 1 ? `, przebiegi od ${Math.min(...all)} do ${Math.max(...all)}` : '';
      const ok = frames > 30 * runs.length && !errors.length;
      report.add({
        ...{ ...base, id, status: ok ? 'PASS' : 'FAIL', seconds, data: { ...middle, klatki: frames, runs, ...stats } },
        note: `${middle.fps} klatek/s${spread}, 95% do ${middle.p95} ms, najwolniejszy 1% ${middle.low1} klatek/s`,
        problems: ok
          ? []
          : [
              problem(
                'gra rysuje na żywo',
                'ponad 30 klatek bez błędów',
                `${frames} klatek; ${[...new Set(errors)].join('; ')}`,
              ),
            ],
      });
    }
    report.notes.push(
      `Płynność: 1920×1080, jakość wysoka, zasilanie: ${(report.graphics as { zasilanie: string }).zasilanie}.`,
    );
  } catch (e) {
    report.add({ ...base, id: whole, status: 'ERROR', seconds: since(from), note: text(e), problems: [] });
  } finally {
    await game?.close();
  }
}

/** Wyścig w widocznym oknie, prowadzony przez autopilota, od świateł do mety. Pilnuje postępu i limitu czasu. */
export async function watchRace(report: Report, s: Scenario, rate: number, limit: number): Promise<void> {
  const from = performance.now();
  const base = { id: `wyścig w oknie: ${s.id} #${s.seed}`, kind: 'wyścig', required: true } as const;
  const again = `npm run auto -- wyscig --okno --track ${s.track} --laps ${s.laps} --seed ${s.seed} --predkosc ${rate}`;
  const missing = missingIn(s.setup);
  if (missing.length)
    return void report.add({
      ...base,
      status: 'SKIP',
      seconds: 0,
      problems: [],
      again,
      note: `Gra nie ma jeszcze: ${missing.join(', ')}`,
    });
  const plain = runRace(s, s.seed);
  let game: GameWindow | null = null;
  let status: Status = 'PASS';
  let note = '';
  const problems: Problem[] = [...plain.problems];
  try {
    game = await GameWindow.open({ width: 1600, height: 900, live: true, visible: true });
    report.graphics = game.graphics;
    await game.start(setupOf(s), s.seed, plain.recording!.commands);
    await game.browser.run((r: number) => (window as any).pitwall.setRate(r), rate); // eslint-disable-line
    let [step, moved] = [-1, Date.now()];
    for (;;) {
      const now = await game.progress();
      if (now.over) break;
      if (now.step !== step) [step, moved] = [now.step, Date.now()];
      if (Date.now() - moved > 30000) throw new Error(`Brak postępu od 30 s, wyścig stoi w kroku ${step}.`);
      if (since(from) > limit) throw new Error(`Przekroczony limit ${limit} s w kroku ${step}.`);
      await new Promise((r) => setTimeout(r, 500));
    }
    const rec = await game.recording();
    if (!verify(rec).matches || rec.step < plain.steps)
      problems.push(problem('ten sam stan z obrazem i bez', 'zgodny skrót stanu', 'różnica', rec.step));
    for (const e of game.browser.errors) problems.push(problem('bez błędów w konsoli', 'brak błędów', e));
    if (problems.length) status = 'FAIL';
    note = `${rate}× czas gry, wynik zgodny z wyścigiem bez obrazu: ${problems.length ? 'nie' : 'tak'}`;
  } catch (e) {
    status = 'ERROR';
    note = text(e);
  } finally {
    await game?.close();
  }
  report.add({
    ...base,
    status,
    seconds: since(from),
    note,
    problems,
    again,
    data: { table: plain.table, facts: plain.facts },
  });
}
