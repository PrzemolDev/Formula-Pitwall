/**
 * Program gospodarza: pyta o adres tunelu, uruchamia serwer tylko na nim i pokazuje linki.
 * Nie zmienia ustawień Windows, zapory, routera ani tunelu i nie czyta plików WireGuard.
 *
 * Bez pytań: node serwer.mjs --adres 192.0.2.1 --port 5317 --bez-przegladarki
 * Do testów: --posrednik 127.0.0.1:6001 wpuszcza stronę otwartą przez pośrednika, który opóźnia połączenie.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { addresses } from './addresses.ts';
import { startServer } from './server.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RECORDINGS = join(here, '..', 'zapisy');
const DEFAULT_PORT = 5317;
const LOCAL = '127.0.0.1';

const option = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const time = (): string => new Date().toLocaleTimeString('pl-PL');
const say = (text = ''): void => console.log(text);

async function choose(): Promise<string> {
  const given = option('adres');
  if (given) return given;
  const list = addresses();
  say('Na którym adresie ma działać gra? Wybierz adres swojego tunelu WireGuard.');
  say();
  list.forEach(({ name, address, tunnel }, i) =>
    say(`  ${i + 1}. ${address.padEnd(16)} ${name}${tunnel ? '   (wygląda na tunel)' : ''}`),
  );
  say(`  ${list.length + 1}. ${LOCAL.padEnd(16)} tylko ten komputer, do próby bez znajomych`);
  say();
  if (!list.some((a) => a.tunnel)) {
    say('Nie widzę tunelu. Włącz go w aplikacji WireGuard i uruchom ten program jeszcze raz.');
    say();
  }
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const n = Number((await input.question('Wpisz numer i naciśnij Enter: ')).trim());
      if (n === list.length + 1) return LOCAL;
      const picked = list[n - 1];
      if (picked) return picked.address;
      say(`Wpisz liczbę od 1 do ${list.length + 1}.`);
    }
  } finally {
    input.close();
  }
}

function openBrowser(url: string): void {
  if (process.platform !== 'win32' || process.argv.includes('--bez-przegladarki')) return;
  // adres trafia do programu jako osobny argument, więc żaden znak w nim nie jest poleceniem
  spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore' })
    .on('error', () => undefined)
    .unref();
}

function saveRecording(name: string, recording: object): void {
  try {
    mkdirSync(RECORDINGS, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    writeFileSync(join(RECORDINGS, `${stamp}-${name}.json`), JSON.stringify(recording));
  } catch (e) {
    say(`${time()}  Nie udało się zapisać wyścigu: ${(e as Error).message}`);
  }
}

const PROBLEMS: Readonly<Record<string, string>> = {
  EADDRINUSE: 'Ten adres i port są już zajęte. Najczęściej serwer gry działa w innym oknie: zamknij je.',
  EADDRNOTAVAIL: 'Tego adresu nie ma teraz na tym komputerze. Sprawdź, czy tunel jest włączony.',
  EACCES: 'Windows nie pozwala użyć tego portu. Uruchom program z innym, na przykład: --port 5400',
};

async function main(): Promise<void> {
  say('Formula Pitwall, serwer gry dla znajomych (WG-01)');
  say();
  const page = readFileSync(join(here, 'gra.html'));
  const address = await choose();
  const port = Number(option('port') ?? DEFAULT_PORT);
  const log = (text: string): void => say(`${time()}  ${text}`);
  const alsoAllow = option('posrednik')?.split(',') ?? [];
  const server = await startServer({ address, port, page, log, save: saveRecording, alsoAllow });
  say();
  say('Serwer działa. Nie zamykaj tego okna, dopóki gracie.');
  say();
  say('Link dla znajomych:');
  say(`  ${server.guestUrl}`);
  say();
  say('Twój link gospodarza (nie wysyłaj go nikomu):');
  say(`  ${server.hostUrl}`);
  say();
  say('Jeśli Windows zapyta o dostęp do sieci dla programu Node.js, zezwól dla sieci swojego tunelu.');
  say('Aby zakończyć, naciśnij Ctrl+C albo zamknij to okno.');
  say();
  openBrowser(server.hostUrl);
  process.on('SIGINT', () => {
    say('Kończę serwer.');
    void server.close().then(() => process.exit(0));
  });
}

main().catch((e: NodeJS.ErrnoException) => {
  say();
  say(PROBLEMS[e.code ?? ''] ?? `Nie udało się uruchomić serwera: ${e.message}`);
  process.exitCode = 1;
});
