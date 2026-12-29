/**
 * Przeglądarka sterowana bez dodatkowych bibliotek: Edge albo Chrome, który już jest w systemie, z własnym profilem
 * w folderze tymczasowym i świeżym oknem prywatnym. Polecenia idą prywatnym kanałem procesu (--remote-debugging-pipe), więc nie ma
 * otwartego portu, a ustawienia gracza i jego przeglądarka zostają nietknięte.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Readable, Writable } from 'node:stream';

const WINDOWS = platform() === 'win32';

export function findBrowser(): string | null {
  const e = process.env;
  const under = (base: string | undefined, path: string): string[] => (base ? [join(base, path)] : []);
  const places = [
    ...(e.PRZEGLADARKA ? [e.PRZEGLADARKA] : []),
    ...(WINDOWS
      ? [
          ...under(e['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
          ...under(e.ProgramFiles, 'Microsoft/Edge/Application/msedge.exe'),
          ...under(e.ProgramFiles, 'Google/Chrome/Application/chrome.exe'),
          ...under(e['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'),
          ...under(e.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
        ]
      : [
          '/opt/pw-browsers/chromium_headless_shell',
          '/opt/pw-browsers/chromium',
          '/usr/bin/google-chrome',
          '/usr/bin/chromium',
          '/usr/bin/microsoft-edge',
        ]),
  ];
  return places.find((p) => existsSync(p)) ?? null;
}

/** Proces zabity sygnałem ma exitCode null, więc trzeba patrzeć na oba pola. */
const ended = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null;

/** Zatrzymuje proces razem z tym, co sam uruchomił. Dotyczy tylko procesów wystartowanych przez to narzędzie. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || ended(child)) return;
  if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
}

/** Procesy, które trzeba zamknąć także po Ctrl+C albo po awarii samego narzędzia. */
const running = new Set<ChildProcess>();
export const track = (child: ChildProcess): ChildProcess => {
  running.add(child);
  child.once('exit', () => running.delete(child));
  return child;
};
export const stopAll = (): void => running.forEach(killTree);
process.on('exit', stopAll);

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const locks = new Set<string>();
const release = (lock: string): void => {
  rmSync(lock, { force: true });
  locks.delete(lock);
};
process.on('exit', () => locks.forEach(release));
/**
 * Pierwszy wolny stały folder na profil. Program antywirusowy potrafi zabronić kasowania plików profilu, więc zamiast
 * nowego folderu przy każdym przebiegu używamy wciąż tych samych: tylu, ile przeglądarek działa naraz.
 */
export function takeProfile(dir = tmpdir()): { path: string; lock: string } {
  for (let n = 1; ; n++) {
    const path = join(dir, `pitwall-profil-${n}`);
    const lock = `${path}.zajety`;
    try {
      // plik po przebiegu, który ktoś zabił, nie może blokować folderu na zawsze
      if (existsSync(lock) && !alive(Number(readFileSync(lock, 'utf8')))) rmSync(lock, { force: true });
      writeFileSync(lock, String(process.pid), { flag: 'wx' });
    } catch (e) {
      if (n > 50) throw e;
      continue;
    }
    locks.add(lock);
    return { path, lock };
  }
}

export interface OpenOptions {
  readonly width: number;
  readonly height: number;
  /** Widoczne okno zamiast pracy w tle. */
  readonly visible?: boolean;
  /** Bez czekania na odświeżenie ekranu: pomiar pokazuje wtedy, ile naprawdę trwa klatka. */
  readonly unlimited?: boolean;
  /** Sekundy na jedno polecenie. */
  readonly timeout?: number;
}

type Reply = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { message: string };
};

export class Browser {
  readonly errors: string[] = [];
  private readonly child: ChildProcess;
  private readonly lock: string;
  private readonly timeout: number;
  private sessionId = '';
  private next = 1;
  private rest = '';
  private readonly waiting = new Map<number, { done: (v: unknown) => void; fail: (e: Error) => void }>();
  private stderr = '';
  private lost = '';

  private constructor(program: string, { width, height, visible, unlimited, timeout = 120 }: OpenOptions) {
    this.timeout = timeout;
    const { path, lock } = takeProfile();
    this.lock = lock;
    const args = [
      '--remote-debugging-pipe',
      `--user-data-dir=${path}`,
      `--window-size=${width},${height}`,
      ...(visible ? [] : ['--headless=new', '--hide-scrollbars']),
      ...(unlimited ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
      '--hide-crash-restore-bubble',
      ...['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio'],
      ...[
        '--disable-breakpad',
        '--disable-background-mode',
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-default-apps',
      ],
      // okno w tle nie może zwalniać gry
      ...['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
      '--disable-backgrounding-occluded-windows',
      // karta graficzna, jeśli jest; bez niej obraz liczy procesor, a raport mówi o tym wprost
      ...['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--force_high_performance_gpu'],
      ...(!WINDOWS && process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      'about:blank',
    ];
    const child = spawn(program, args, {
      stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      detached: !WINDOWS,
      windowsHide: !visible,
    });
    this.child = track(child);
    child.stderr!.on('data', (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-4000)));
    const input = child.stdio[4] as Readable;
    input.setEncoding('utf8');
    input.on('data', (d: string) => this.read(d));
    input.on('error', () => undefined);
    (child.stdio[3] as Writable).on('error', () => undefined);
    const gone = (why: string) => () => {
      this.lost = why;
      for (const { fail } of this.waiting.values()) fail(new Error(`${why} ${this.stderr.slice(-600)}`));
      this.waiting.clear();
    };
    child.once('exit', gone('Przeglądarka się zamknęła.'));
    child.once('error', gone('Przeglądarka się nie uruchomiła.'));
  }

  static async open(options: OpenOptions): Promise<Browser> {
    const program = findBrowser();
    if (!program)
      throw new Error('Nie znalazłem przeglądarki Edge ani Chrome. Jej ścieżkę można podać w zmiennej PRZEGLADARKA.');
    const b = new Browser(program, options);
    try {
      const { targetInfos } = (await b.send('Target.getTargets', {}, false)) as {
        targetInfos: { type: string; targetId: string }[];
      };
      // okno prywatne: ustawienia gry z poprzedniego przebiegu nie przechodzą do następnego
      const { browserContextId } = (await b.send('Target.createBrowserContext', {}, false)) as {
        browserContextId: string;
      };
      const page = { url: 'about:blank', browserContextId, width: options.width, height: options.height };
      const { targetId } = (await b.send('Target.createTarget', page, false)) as { targetId: string };
      for (const t of targetInfos)
        if (t.type === 'page') await b.send('Target.closeTarget', { targetId: t.targetId }, false);
      const { sessionId } = (await b.send('Target.attachToTarget', { targetId, flatten: true }, false)) as {
        sessionId: string;
      };
      b.sessionId = sessionId;
      await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable'].map((m) => b.send(m)));
      if (!options.visible)
        await b.send('Emulation.setDeviceMetricsOverride', {
          ...{ width: options.width, height: options.height, deviceScaleFactor: 1, mobile: false },
        });
      return b;
    } catch (e) {
      await b.close();
      throw e;
    }
  }

  private read(data: string): void {
    const parts = (this.rest + data).split('\0');
    this.rest = parts.pop()!;
    for (const part of parts) {
      const m = JSON.parse(part) as Reply;
      if (m.id !== undefined) {
        const w = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        if (m.error) w?.fail(new Error(m.error.message));
        else w?.done(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params!.exceptionDetails as { text: string; exception?: { description?: string } };
        this.errors.push(d.exception?.description ?? d.text);
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params!.type === 'error')
        this.errors.push(
          (m.params!.args as { value?: unknown; description?: string }[])
            .map((a) => a.value ?? a.description)
            .join(' '),
        );
      else if (m.method === 'Log.entryAdded') {
        const { level, text } = m.params!.entry as { level: string; text: string };
        if (level === 'error') this.errors.push(text);
      }
    }
  }

  send(method: string, params: object = {}, inPage = true): Promise<unknown> {
    // zamknięta przeglądarka nie odpowie nigdy, więc nie ma na co czekać do limitu czasu
    if (this.lost) return Promise.reject(new Error(this.lost));
    const id = this.next++;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        fail(new Error(`Przeglądarka nie odpowiedziała w ${this.timeout} s (${method}).`));
      }, this.timeout * 1000);
      const end =
        <T>(fn: (v: T) => void) =>
        (v: T): void => {
          clearTimeout(timer);
          fn(v);
        };
      this.waiting.set(id, { done: end(done), fail: end(fail) });
      const message = { id, method, params, ...(inPage ? { sessionId: this.sessionId } : {}) };
      (this.child.stdio[3] as Writable).write(`${JSON.stringify(message)}\0`);
    });
  }

  /** Skrypt uruchamiany na stronie przed kodem gry. */
  async before(source: string): Promise<void> {
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source });
  }
  async goto(file: string): Promise<void> {
    const { errorText } = (await this.send('Page.navigate', { url: pathToFileURL(file).href })) as {
      errorText?: string;
    };
    if (errorText) throw new Error(`Nie otworzyłem gry: ${errorText}`);
  }
  /** Wykonuje funkcję na stronie. Funkcja nie widzi zmiennych stąd, dostaje tylko argument. */
  async run<A, R>(fn: (arg: A) => R, arg: A): Promise<Awaited<R>>;
  async run<R>(fn: () => R): Promise<Awaited<R>>;
  async run(fn: (arg: unknown) => unknown, arg?: unknown): Promise<unknown> {
    const { result, exceptionDetails } = (await this.send('Runtime.evaluate', {
      ...{ expression: `(${fn.toString()})(${JSON.stringify(arg) ?? ''})`, returnByValue: true, awaitPromise: true },
    })) as { result: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } };
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  async until(what: string, fn: () => unknown, seconds = 60): Promise<void> {
    const end = Date.now() + seconds * 1000;
    for (;;) {
      // zaraz po otwarciu strony stary dokument znika w trakcie pytania
      if (await this.run(fn).catch(() => false)) return;
      if (this.lost) throw new Error(this.lost);
      if (Date.now() > end)
        throw new Error(`Nie doczekałem się przez ${seconds} s: ${what}. ${this.errors.join('; ')}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  /** Prawdziwe kliknięcie myszą w środek elementu. Jak gracz czeka, aż zniknie napis zasłaniający przycisk. */
  async click(selector: string, seconds = 30): Promise<void> {
    const place = () =>
      this.run((s: string) => {
        const e = document.querySelector(s);
        if (!e) return null;
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect();
        const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
        const top = document.elementFromPoint(x, y);
        return {
          x,
          y,
          free: !!top && (e.contains(top) || top.contains(e)),
          top: top && `${top.tagName} ${top.id} ${top.className}`,
        };
      }, selector);
    const end = Date.now() + seconds * 1000;
    let at = await place();
    while (!at?.free && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 200));
      at = await place();
    }
    if (!at) throw new Error(`Na ekranie nie ma elementu ${selector}`);
    if (!at.free) throw new Error(`Element ${selector} jest zasłonięty przez: ${at.top ?? 'nic, leży poza oknem'}`);
    const mouse = (type: string) =>
      this.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
    await mouse('mousePressed');
    await mouse('mouseReleased');
  }
  /** Zrzut samej strony gry. Pulpit i inne okna nigdy nie trafiają do obrazu. */
  async shot(): Promise<Buffer> {
    const { data } = (await this.send('Page.captureScreenshot', { format: 'png' })) as { data: string };
    return Buffer.from(data, 'base64');
  }

  async close(): Promise<void> {
    if (!ended(this.child) && this.child.pid !== undefined) {
      const exit = new Promise((r) => this.child.once('exit', r));
      await this.send('Browser.close', {}, false).catch(() => undefined);
      await Promise.race([exit, new Promise((r) => setTimeout(r, 4000))]);
      killTree(this.child);
    }
    release(this.lock);
  }
}
