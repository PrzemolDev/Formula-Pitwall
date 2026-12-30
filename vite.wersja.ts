import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = import.meta.dirname;
const git = (...args: string[]): string =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** Numer i nazwa wersji z package.json oraz commit, z którego powstaje gra. Bez repozytorium Git commit jest pusty. */
export function versionHere(): { number: string; name: string; commit: string } {
  const { version, wydanie = '' } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    version: string;
    wydanie?: string;
  };
  let commit = '';
  try {
    // „+” na końcu: gra powstała ze zmian, których nie ma w tym commicie
    commit = git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--', 'src', 'server', 'index.html') ? '+' : '');
  } catch {
    // źródła pobrane bez repozytorium
  }
  return { number: version, name: wydanie, commit };
}
