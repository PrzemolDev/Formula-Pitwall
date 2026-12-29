import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';
import { localFiles } from './vite.prywatne.ts';

// tryb "plik" składa całą grę w jeden plik HTML, który otwiera się dwuklikiem
export default defineConfig(({ mode }) => ({
  ...localFiles,
  base: './',
  plugins: [react(), ...(mode === 'plik' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'plik' ? 'dist-plik' : 'dist', chunkSizeWarningLimit: 1500 },
  server: { port: 5173, strictPort: true },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 90000 },
}));
