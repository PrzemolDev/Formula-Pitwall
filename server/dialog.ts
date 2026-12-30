/**
 * Rozmowa z gospodarzem w czarnym oknie: jak grać, na którym adresie i co zrobić, gdy port jest zajęty. Pytanie i
 * wypisywanie przychodzą z zewnątrz, więc testy sprawdzają całą rozmowę bez okna.
 */
import { MAX_PLAYERS } from '../src/net/protocol.ts';
import type { Address } from './addresses.ts';

export interface Talk {
  readonly say: (text?: string) => void;
  /** Pytanie i odpowiedź bez spacji na końcach. */
  readonly ask: (question: string) => Promise<string>;
}

export const LOCAL = '127.0.0.1';
export type Mode = 'solo' | 'znajomi';
export const isMode = (x: string | undefined): x is Mode => x === 'solo' || x === 'znajomi';

export async function askMode({ say, ask }: Talk): Promise<Mode> {
  say('Jak chcesz grać?');
  say();
  say('  1. Solo          Ty i kierowcy komputera, bez WireGuarda i bez internetu');
  say(`  2. Ze znajomymi  przez tunel WireGuard, od 2 do ${MAX_PLAYERS} osób`);
  say();
  for (;;) {
    const answer = await ask('Wpisz 1 albo 2 i naciśnij Enter: ');
    if (answer === '1') return 'solo';
    if (answer === '2') return 'znajomi';
  }
}

/** Adres tunelu. Gdy widać dokładnie jeden, wystarczy Enter. look czyta karty sieciowe od nowa po każdej próbie. */
export async function askAddress({ say, ask }: Talk, look: () => Address[]): Promise<string> {
  for (;;) {
    const list = look();
    const tunnels = list.filter((a) => a.tunnel);
    const only = tunnels.length === 1 ? tunnels[0]! : null;
    say();
    if (list.length) say('Na którym adresie ma działać gra? Wybierz adres swojego tunelu WireGuard.');
    else say('Ten komputer nie jest teraz w żadnej sieci.');
    say();
    list.forEach(({ name, address, tunnel }, i) =>
      say(`  ${i + 1}. ${address.padEnd(16)} ${name}${tunnel ? '   (wygląda na tunel)' : ''}`),
    );
    if (list.length) say();
    if (!tunnels.length) {
      say('Nie widzę tunelu WireGuard. Otwórz aplikację WireGuard, kliknij „Aktywuj” przy swoim tunelu,');
      say('wróć do tego okna i naciśnij Enter. Adresu domowego Wi-Fi znajomi spoza domu nie otworzą.');
      say();
    }
    const enter = only ? `Enter, żeby użyć ${only.address}` : 'Enter, żeby sprawdzić jeszcze raz';
    const answer = await ask(list.length ? `Wpisz numer albo naciśnij ${enter}: ` : `Naciśnij ${enter}: `);
    if (!answer && only) return only.address;
    const picked = /^\d+$/.test(answer) ? list[Number(answer) - 1] : undefined;
    if (picked) return picked.address;
    if (answer) say(`Nie ma takiego numeru: ${answer}`);
  }
}

const PROBLEMS: Readonly<Record<string, (port: number) => string>> = {
  EADDRINUSE: (port) => `Port ${port} jest zajęty przez inny program.`,
  EACCES: (port) => `Windows nie pozwala użyć portu ${port}.`,
  EADDRNOTAVAIL: () => 'Tego adresu nie ma teraz na tym komputerze. Sprawdź, czy tunel jest włączony.',
};
export const isKnownProblem = (code: string | undefined): boolean =>
  code !== undefined && Object.hasOwn(PROBLEMS, code);
/** Wyjaśnienie, dlaczego serwer nie ruszył. running: wersja gry, która zajmuje ten port. */
export const problemText = (code: string, port: number, running: string | null): string =>
  code === 'EADDRINUSE' && running
    ? `Na porcie ${port} działa już Formula Pitwall (${running}), uruchomiona w innym oknie. Zamknij tamto okno.`
    : PROBLEMS[code]!(port);

/** Port do następnej próby. Enter zostaje przy tym samym. */
export async function askPort({ say, ask }: Talk, port: number): Promise<number> {
  for (;;) {
    const answer = await ask(`Naciśnij Enter, żeby spróbować jeszcze raz, albo wpisz inny port, np. ${port + 1}: `);
    if (!answer) return port;
    const n = Number(answer);
    if (/^\d+$/.test(answer) && n >= 1024 && n <= 65535) return n;
    say('Port to liczba od 1024 do 65535.');
  }
}
