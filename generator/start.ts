/** npm run generator: uruchamia edytor i otwiera go w przeglądarce. */
import { join } from 'node:path';
import { createServer } from 'vite';

const serwer = await createServer({
  configFile: join(import.meta.dirname, '..', 'vite.generator.config.ts'),
  logLevel: 'warn',
  ...(process.argv.includes('--bez-okna') ? {} : { server: { open: '/generator/' } }),
});
try {
  await serwer.listen();
  console.log('\nEdytor torów działa: http://127.0.0.1:5180/generator/');
  console.log('Zostaw to okno otwarte. Koniec pracy: Ctrl+C albo zamknij okno.\n');
} catch (e) {
  console.error(
    String(e).includes('5180')
      ? '\nEdytor już działa w innym oknie: http://127.0.0.1:5180/generator/\n'
      : `\nEdytor nie ruszył: ${e instanceof Error ? e.message : String(e)}\n`,
  );
  process.exit(1);
}
