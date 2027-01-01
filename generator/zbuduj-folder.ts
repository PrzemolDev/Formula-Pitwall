/**
 * Składa folder z edytorem, który działa bez instalowania: dist-edytor/. Brakuje w nim tylko program/node.exe, bo
 * repozytorium nie zawiera programów. Folder jest prywatny, nie trafia do wydań ani do paczki dla graczy.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { localFiles } from '../vite.prywatne.ts';
import { KORZEN, TORY, projekty } from './dysk.ts';

const CEL = join(KORZEN, 'dist-edytor');
const wspolne = { ...localFiles, root: KORZEN, configFile: false, logLevel: 'warn' } as const;
rmSync(CEL, { recursive: true, force: true });
await build({
  ...wspolne,
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    outDir: join(CEL, 'program', 'strona'),
    chunkSizeWarningLimit: 1e5,
    rollupOptions: { input: [join(KORZEN, 'generator/index.html'), join(KORZEN, 'generator/gra.html')] },
  },
});
await build({
  ...wspolne,
  build: {
    ssr: join(KORZEN, 'generator/samodzielny.ts'),
    outDir: join(CEL, 'program'),
    emptyOutDir: false,
    copyPublicDir: false,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'edytor.mjs' } },
  },
  ssr: { noExternal: true },
});
for (const id of projekty())
  cpSync(join(TORY, id), join(CEL, 'tory-wlasne', id), {
    recursive: true,
    filter: (p) => p !== join(TORY, id, 'wynik'),
  });
mkdirSync(CEL, { recursive: true });
cpSync(join(KORZEN, 'docs', 'GENERATOR-TOROW.md'), join(CEL, 'INSTRUKCJA.md'));
writeFileSync(
  join(CEL, 'Edytor-Torow.cmd'),
  [
    '@echo off',
    'setlocal',
    'title Edytor torow - Formula Pitwall',
    'pushd "%~dp0"',
    'if not exist "program\\node.exe" goto brak',
    '"program\\node.exe" "program\\edytor.mjs"',
    'pause',
    'exit /b',
    ':brak',
    'echo Brakuje pliku program\\node.exe. Skopiuj go z folderu program w paczce z gra.',
    'pause',
    'exit /b 1',
    '',
  ].join('\r\n'),
);
console.log(CEL);
