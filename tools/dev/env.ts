/** Gdzie jesteśmy, jaki to kod i jaki komputer: do raportów, żeby wyniki z chmury i z laptopa dało się połączyć. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cpus, freemem, platform, release, totalmem } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL } from '../../src/net/protocol.ts';
import { MODEL_VERSION } from '../../src/sim/params.ts';

const here = dirname(fileURLToPath(import.meta.url));
/** Pakiet na laptop: narzędzie w jednym pliku obok gotowej gry, bez źródeł i bez instalowania czegokolwiek. */
export const PACKAGED = existsSync(join(here, 'gra.html'));
/** PITWALL_KOD: audyt sprawdza czystą kopię commita narzędziami z innego folderu. */
export const ROOT = PACKAGED ? here : (process.env.PITWALL_KOD ?? join(here, '../..'));
export const SCENARIOS = join(ROOT, 'scenariusze');
/** Własny folder narzędzia: czasy prób i to, co ostatnio przeszło. Nie należy do źródeł. */
export const CACHE = join(ROOT, '.testy');
/** W paczce raporty leżą obok Testuj-Gre.cmd, a nie w folderze programu. */
export const REPORTS = PACKAGED ? join(here, '../raporty') : join(ROOT, 'raporty');
export const GAME_HTML = PACKAGED ? join(here, 'gra.html') : join(ROOT, 'dist-plik/index.html');

/** Czy zbudowana tu gra ma nazwy z folderu prywatne/ (vite.prywatne.ts). */
export const PRIVATE = !PACKAGED && process.env.PUBLICZNA !== '1' && existsSync(join(ROOT, 'prywatne'));

const SKIP = new Set([
  'node_modules',
  '.git',
  '.testy',
  'raporty',
  'dist',
  'dist-plik',
  'dist-serwer',
  'dist-testy',
  'prywatne',
]);
export function filesIn(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const path = join(dir, e.name);
    return e.isDirectory() ? filesIn(path, base) : [relative(base, path).split(sep).join('/')];
  });
}

export const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
/** Odciski plików, od których zależy wynik prób. */
export function prints(): Record<string, string> {
  const files = ['src', 'server', 'tests', 'tools', 'scenariusze'].flatMap((d) => filesIn(join(ROOT, d), ROOT));
  const single = ['index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'vite.serwer.config.ts'];
  return Object.fromEntries(
    [...files, ...single.filter((f) => existsSync(join(ROOT, f)))]
      .sort()
      .map((f) => [f, sha(readFileSync(join(ROOT, f)))]),
  );
}

/**
 * Czym różni się gra z nazwami prywatnymi od demonstracyjnej. Odcisk kodu tego nie widzi, bo folder prywatne/ nie
 * należy do źródeł, a bez tej różnicy gotowa gra z jednymi nazwami uchodziłaby za grę z drugimi.
 */
export function namesPrint(folder: string | null): string {
  if (!folder) return 'demonstracyjne';
  const files = ['ustawienia.json', ...filesIn(join(folder, 'glosy')).map((f) => `glosy/${f}`)].sort();
  const parts = files
    .filter((f) => existsSync(join(folder, f)))
    .map((f) => `${f} ${sha(readFileSync(join(folder, f)))}`);
  return `prywatne-${sha(parts.join('\n')).slice(0, 12)}`;
}

export interface CodeId {
  readonly version: string;
  readonly model: number;
  readonly protocol: number;
  /** Odcisk plików gry (src, server, index.html): ten sam odcisk to ta sama gra, także bez repozytorium Git. */
  readonly build: string;
  readonly git: { readonly commit: string; readonly changed: readonly string[] } | null;
}

const git = (...args: string[]): string =>
  execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

export function codeId(): CodeId {
  if (PACKAGED) return JSON.parse(readFileSync(join(ROOT, 'wersja.json'), 'utf8')) as CodeId;
  const all = Object.entries(prints()).filter(([f]) => /^(src|server)\/|^index\.html$/.test(f));
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  let state: CodeId['git'] = null;
  try {
    // repozytorium musi być tym projektem, a nie folderem gdzieś wyżej
    if (existsSync(join(ROOT, '.git')))
      state = {
        commit: git('rev-parse', 'HEAD'),
        changed: git('status', '--porcelain').split('\n').filter(Boolean).slice(0, 50),
      };
  } catch {
    // bez Gita wystarcza odcisk plików
  }
  const build = sha(all.map(([f, h]) => `${f} ${h}`).join('\n')).slice(0, 12);
  return { version, model: MODEL_VERSION, protocol: PROTOCOL, build, git: state };
}

export interface Machine {
  readonly place: string;
  readonly system: string;
  readonly node: string;
  readonly cpu: string;
  readonly threads: number;
  readonly memoryGB: number;
  readonly freeGB: number;
}
const GB = 1024 ** 3;
export const machine = (): Machine => ({
  // bez nazwy komputera i użytkownika: raport ma się dać bezpiecznie przekazać dalej
  place: platform() === 'win32' ? 'laptop z Windows' : 'chmura albo Linux',
  system: `${platform()} ${release()}`,
  node: process.version,
  cpu: cpus()[0]?.model.trim() ?? 'nieznany',
  threads: cpus().length,
  memoryGB: +(totalmem() / GB).toFixed(1),
  freeGB: +(freemem() / GB).toFixed(1),
});

/** Ile wyścigów naraz: jeden wątek zostaje dla systemu, a w pamięci 2,5 GB zapasu i 0,25 GB na wyścig (zmierzone: 22 bolidy na trzech wątkach to razem 0,5 GB). */
export function poolSize(wanted?: number): number {
  const byMemory = Math.floor((freemem() / GB - 2.5) / 0.25);
  return Math.max(1, Math.min(wanted ?? Infinity, cpus().length - 1, Math.max(1, byMemory), 12));
}
export const sizeOf = (path: string): number => (existsSync(path) ? statSync(path).size : 0);
