import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vite';
import { localFiles } from './vite.prywatne.ts';

/** Makieta toru z generatora w jednym pliku HTML. Dane dokłada do niej generator/zbuduj-makiete.ts. */
export default defineConfig({
  ...localFiles,
  root: 'generator',
  base: './',
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: '../dist-makieta',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: 'generator/makieta.html' },
  },
});
