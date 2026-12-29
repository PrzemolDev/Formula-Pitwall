import { defineConfig } from 'vite';
import { localFiles } from './vite.prywatne.ts';

// narzędzie do testów w jednym pliku: na laptopie nie trzeba niczego instalować
export default defineConfig({
  ...localFiles,
  build: {
    ssr: 'tools/dev/auto.ts',
    outDir: 'dist-testy',
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'testy.mjs' } },
  },
  ssr: { noExternal: true },
});
