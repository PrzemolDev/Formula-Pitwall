import { defineConfig } from 'vite';
import { localFiles } from './vite.prywatne.ts';

// serwer gry w jednym pliku: gospodarz nie instaluje żadnych bibliotek
export default defineConfig({
  ...localFiles,
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-serwer',
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'serwer.mjs' } },
  },
  ssr: { noExternal: true },
});
