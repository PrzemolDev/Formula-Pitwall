import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { localFiles } from './vite.prywatne.ts';

/** Generator torów: osobna strona, której zwykłe budowanie gry nie widzi. */
export default defineConfig({
  ...localFiles,
  root: import.meta.dirname,
  plugins: [react()],
  server: { port: 5180, strictPort: true, host: '127.0.0.1', open: false },
});
