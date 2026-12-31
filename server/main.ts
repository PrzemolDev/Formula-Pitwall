/**
 * Program z paczki dla graczy. Pyta, jak grać, uruchamia serwer tylko na wybranym adresie i otwiera przeglądarkę:
 * solo na adresie widocznym wyłącznie na tym komputerze, ze znajomymi na adresie tunelu.
 * Nie zmienia ustawień Windows, zapory, routera ani tunelu i nie czyta plików WireGuard.
 *
 * Bez pytań: node serwer.mjs solo --port 5317 --bez-przegladarki
 *            node serwer.mjs --adres 192.0.2.1 --port 5317 --bez-przegladarki
 * Do testów: --posrednik 127.0.0.1:6001 wpuszcza stronę otwartą przez pośrednika, który opóźnia połączenie.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { GAME, versionText } from '../src/version.ts';
import { addresses } from './addresses.ts';
import {
  askAddress,
  askMode,
  askPort,
  isKnownProblem,
  isMode,
  LOCAL,
  problemText,
  type Mode,
  type Talk,
} from './dialog.ts';
import { keepWeekend, lastWeekend } from './weekend-store.ts';
import type { RoomOptions } from './room.ts';
import { startServer, VERSION_PATH, type RunningServer } from './server.ts';

const here = dirname(fileURLToPath(import.meta.url));
const RECORDINGS = join(here, '..', 'zapisy');
const DEFAULT_PORT = 5317;

const option = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const time = (): string => new Date().toLocaleTimeString('pl-PL');
const say = (text = ''): void => console.log(text);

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

const keep: RoomOptions['keep'] = (id, weekend) => {
  try {
    keepWeekend(RECORDINGS, id, weekend);
  } catch (e) {
    say(`${time()}  Nie udało się zapisać weekendu: ${(e as Error).message}`);
  }
};

/** Wersja gry, która działa już pod tym adresem, albo null, gdy to inny program. */
async function running(address: string, port: number): Promise<string | null> {
  const get = (path: string): Promise<Response> =>
    fetch(`http://${address}:${port}${path}`, { signal: AbortSignal.timeout(2000) });
  try {
    const answer = await get(VERSION_PATH);
    if (answer.ok) {
      const { number, name } = (await answer.json()) as Partial<typeof GAME>;
      return typeof number === 'string' ? [name, number].filter(Boolean).join(', ') : null;
    }
    // serwery do 0.4.8 nie znają tej ścieżki, ale podają stronę gry
    return (await (await get('/')).text()).includes('Formula Pitwall') ? 'starsza wersja' : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  say(`Formula Pitwall, ${versionText}`);
  say();
  const page = readFileSync(join(here, 'gra.html'));
  const given = option('adres');
  const word = process.argv.slice(2).find(isMode);
  let port = Number(option('port') ?? DEFAULT_PORT);
  const log = (text: string): void => say(`${time()}  ${text}`);
  // solo weekend zapisuje przeglądarka, a pokój ma go na dysku gospodarza
  const found = lastWeekend(RECORDINGS);
  if (found.resume) log('Znalazłem niedokończony weekend. Gospodarz może go wznowić w pokoju.');
  if (found.notice) log(found.notice);
  const alsoAllow = option('posrednik')?.split(',') ?? [];
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const talk: Talk = { say, ask: async (question) => (await input.question(question)).trim() };
  let mode: Mode = 'znajomi';
  let address = '';
  let server: RunningServer | null = null;
  try {
    if (!given) mode = word ?? (await askMode(talk));
    const pick = async (): Promise<string> => given ?? (mode === 'solo' ? LOCAL : await askAddress(talk, addresses));
    address = await pick();
    while (!server)
      try {
        server = await startServer({ address, port, page, log, save: saveRecording, alsoAllow, keep, ...found });
      } catch (e) {
        const { code = '' } = e as NodeJS.ErrnoException;
        if (!isKnownProblem(code)) throw e;
        say();
        say(problemText(code, port, code === 'EADDRINUSE' ? await running(address, port) : null));
        // uruchomienie z podanym adresem nie zadaje pytań, bo zwykle robi to inny program
        if (given) return void (process.exitCode = 1);
        if (code === 'EADDRNOTAVAIL') address = await pick();
        else port = await askPort(talk, port);
      }
  } finally {
    input.close();
  }

  const { guestUrl, hostUrl, close } = server;
  const own = mode === 'solo' ? `http://${address}:${server.port}/` : hostUrl;
  say();
  if (mode === 'solo') {
    say('Gra działa tylko na tym komputerze. Przeglądarka otworzy się sama, a jeśli nie, wpisz w niej adres:');
    say(`  ${own}`);
  } else {
    say('Serwer działa. Link dla znajomych:');
    say(`  ${guestUrl}`);
    say();
    say('Ten sam link skopiujesz w grze przyciskiem „Kopiuj link”. Tak jest najwygodniej.');
    say();
    say('Twój link gospodarza (nie wysyłaj go nikomu):');
    say(`  ${own}`);
    say();
    say('Jeśli Windows zapyta o dostęp do sieci dla programu Node.js, zezwól dla sieci swojego tunelu.');
  }
  say();
  say('Nie zamykaj tego okna, dopóki grasz. Aby zakończyć, naciśnij Ctrl+C albo je zamknij.');
  say();
  openBrowser(own);
  process.on('SIGINT', () => {
    say('Kończę serwer.');
    void close().then(() => process.exit(0));
  });
}

main().catch((e: NodeJS.ErrnoException) => {
  say();
  say(`Nie udało się uruchomić gry: ${e.message}`);
  process.exitCode = 1;
});
