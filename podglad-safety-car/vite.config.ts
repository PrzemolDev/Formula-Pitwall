import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vite';

// jeden plik HTML z podglądem modelu: npx vite build --config podglad-safety-car/vite.config.ts
export default defineConfig({
  root: import.meta.dirname,
  base: './',
  plugins: [viteSingleFile()],
  build: { outDir: '../dist-podglad', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
});
