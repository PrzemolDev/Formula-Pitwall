/** Buduje stronę z próbkami, otwiera ją w Chrome bez okna i zapisuje wyniki. node tools/probki/nagraj.mjs [katalog] [tylko] */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { build } from 'vite';

const out = process.argv[2] ?? 'probki';
const only = process.argv[3] ?? '';
mkdirSync(out, { recursive: true });
const site = mkdtempSync(join(tmpdir(), 'probki-'));
await build({
  ...{ root: import.meta.dirname, base: './', configFile: false, logLevel: 'error' },
  // próbki powstają zawsze z publicznych nagrań
  define: { __WERSJA__: '"próbki"', __PRYWATNE__: 'null' },
  resolve: { alias: { '@prywatne': join(import.meta.dirname, 'prywatne-wylaczone') } },
  build: { outDir: site, emptyOutDir: true, assetsInlineLimit: 1e7 },
});
const type = { html: 'text/html', js: 'text/javascript' };
const server = createServer((q, a) => {
  const { pathname } = new URL(q.url, 'http://x');
  if (q.method !== 'POST') {
    try {
      const file = pathname === '/' ? 'index.html' : pathname.slice(1).replaceAll('..', '');
      const voices = process.env.GLOSY ?? 'glosy';
      const scenes = join(process.env.SCENY ?? 'filmy', basename(file, '.json'), 'dzwiek.json');
      const from = file.startsWith('glosy/')
        ? join(voices, basename(file))
        : file.startsWith('sceny/')
          ? scenes
          : join(site, file);
      const body = readFileSync(from);
      a.writeHead(200, { 'content-type': type[file.split('.').pop()] ?? 'application/octet-stream' }).end(body);
    } catch {
      a.writeHead(404).end();
    }
    return;
  }
  const parts = [];
  q.on('data', (d) => parts.push(d));
  q.on('end', () => {
    const body = Buffer.concat(parts);
    const name = basename(pathname);
    a.end('ok');
    if (name === 'log' || name === 'koniec') console.log(name, body.toString());
    else writeFileSync(join(out, name), body);
    if (name === 'koniec') {
      chrome.kill();
      server.close();
      setTimeout(() => process.exit(body.toString() === 'ok' ? 0 : 1), 300);
    }
  });
});
let chrome;
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/?tylko=${only}${process.env.GRUPY ? '&grupy' : ''}`;
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--user-data-dir=${mkdtempSync(join(tmpdir(), 'chrome-'))}`,
  ];
  chrome = spawn(process.env.CHROME ?? 'google-chrome', [...args, url], { stdio: 'ignore' });
});
setTimeout(() => {
  console.log('Za długo.');
  chrome.kill();
  process.exit(1);
}, 170000).unref();
