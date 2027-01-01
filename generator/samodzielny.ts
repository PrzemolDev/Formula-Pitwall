/**
 * Edytor bez instalowania: zbudowana strona i serwer w jednym folderze (npm run generator:folder). Działa na samym Node.js.
 * Słucha tylko na tym komputerze, a projekty zapisuje w tory-wlasne obok pliku startowego.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { api } from './serwer.ts';

const STRONA = join(import.meta.dirname, 'strona');
const ADRES = 'http://127.0.0.1:5180/generator/';
const TYPY: Readonly<Record<string, string>> = {
  ...{
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
  },
  ...{ '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' },
  ...{ '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg' },
};

const serwer = createServer((q, r) => {
  if (api(q, r)) return;
  const sciezka = decodeURIComponent(new URL(q.url ?? '/', ADRES).pathname);
  if (sciezka === '/') return void r.writeHead(302, { Location: '/generator/' }).end();
  const plik = normalize(join(STRONA, sciezka.endsWith('/') ? `${sciezka}index.html` : sciezka));
  if (!plik.startsWith(STRONA + sep) || !existsSync(plik) || !statSync(plik).isFile())
    return void r.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Nie ma takiej strony.');
  r.writeHead(200, {
    'Content-Type': TYPY[extname(plik)] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  }).end(readFileSync(plik));
});
const otworz = (): void => {
  if (process.platform === 'win32' && !process.argv.includes('--bez-okna'))
    spawn('cmd', ['/c', 'start', '', ADRES], { stdio: 'ignore', detached: true }).unref();
};
serwer.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\nEdytor już działa w innym oknie: ${ADRES}\n`);
    otworz();
  } else console.error(`\nEdytor nie ruszył: ${e.message}\n`);
  process.exitCode = 1;
});
serwer.listen(5180, '127.0.0.1', () => {
  console.log(`\nEdytor torów działa: ${ADRES}`);
  console.log('Zostaw to okno otwarte. Koniec pracy: zamknij okno.\n');
  otworz();
});
