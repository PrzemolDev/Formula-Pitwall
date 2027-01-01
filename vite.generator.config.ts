import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { serwerEdytora } from './generator/serwer.ts';
import { localFiles } from './vite.prywatne.ts';

/** Edytor torów: npm run generator. Działa tylko na tym komputerze i nie wchodzi do gry dla graczy. */
export default defineConfig({
  ...localFiles,
  plugins: [react(), serwerEdytora()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: true,
    // zapis projektu nie może przeładować edytora w trakcie pracy
    watch: { ignored: ['**/tory-wlasne/**', '**/dist*/**'] },
  },
  optimizeDeps: { entries: ['generator/index.html', 'generator/gra.html'] },
});
