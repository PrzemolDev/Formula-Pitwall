/** Rozmowa w czarnym oknie paczki dla graczy i to, co serwer podaje przeglądarce. */
import { afterEach, describe, expect, it } from 'vitest';
import type { Address } from '../server/addresses.ts';
import { askAddress, askMode, askPort, isKnownProblem, problemText } from '../server/dialog.ts';
import { startServer, type RunningServer } from '../server/server.ts';
import { GAME } from '../src/version.ts';

const talk = (...answers: string[]) => {
  const said: string[] = [];
  return {
    said,
    say: (text = '') => void said.push(text),
    ask: async (question: string) => {
      said.push(question);
      const next = answers.shift();
      if (next === undefined) throw new Error(`Za dużo pytań: ${question}`);
      return next;
    },
  };
};
const wifi: Address = { name: 'Wi-Fi', address: '192.0.2.10', tunnel: false };
const dom: Address = { name: 'dom', address: '192.0.2.1', tunnel: true };
const praca: Address = { name: 'praca', address: '192.0.2.2', tunnel: true };

describe('czarne okno', () => {
  it('pyta o tryb, aż dostanie 1 albo 2', async () => {
    expect(await askMode(talk('', '3', '1'))).toBe('solo');
    expect(await askMode(talk('2'))).toBe('znajomi');
  });
  it('przy jednym tunelu wystarczy Enter, a numer wybiera inny adres', async () => {
    expect(await askAddress(talk(''), () => [dom, wifi])).toBe(dom.address);
    expect(await askAddress(talk('2'), () => [dom, wifi])).toBe(wifi.address);
  });
  it('przy dwóch tunelach Enter nie zgaduje', async () => {
    expect(await askAddress(talk('', '2'), () => [dom, praca, wifi])).toBe(praca.address);
  });
  it('bez tunelu mówi, co zrobić, i po Enterze sprawdza sieć jeszcze raz', async () => {
    const t = talk('', '');
    const seen = [[], [dom]];
    expect(await askAddress(t, () => seen.shift()!)).toBe(dom.address);
    expect(t.said.join('\n')).toMatch(/Nie widzę tunelu WireGuard/);
  });
  it('odrzuca zły numer adresu', async () => {
    const t = talk('0', '9', 'dom', '1');
    expect(await askAddress(t, () => [dom])).toBe(dom.address);
    expect(t.said.filter((x) => /Nie ma takiego numeru/.test(x))).toHaveLength(3);
  });
  it('port: Enter zostaje przy tym samym, zła liczba pyta jeszcze raz', async () => {
    expect(await askPort(talk(''), 5317)).toBe(5317);
    expect(await askPort(talk('80', '70000', 'abc', '5318'), 5317)).toBe(5318);
  });
  it('odróżnia grę w drugim oknie od obcego programu', () => {
    expect(problemText('EADDRINUSE', 5317, 'Playtest 1, 0.5.0')).toMatch(/działa już Formula Pitwall \(Playtest 1/);
    expect(problemText('EADDRINUSE', 5317, null)).toMatch(/inny program/);
    expect(isKnownProblem('toString')).toBe(false);
  });
});

describe('serwer gry', () => {
  let server: RunningServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });
  const start = async (page: string, port = 0): Promise<string> => {
    server = await startServer({ address: '127.0.0.1', port, page });
    return `http://127.0.0.1:${server.port}`;
  };

  it('nie wysyła drugi raz tej samej gry, a po zmianie wysyła nową', async () => {
    const url = await start('<p>stara</p>');
    const { port } = server!;
    const first = await fetch(url);
    expect(await first.text()).toBe('<p>stara</p>');
    expect(first.headers.get('cache-control')).toBe('no-cache');
    const headers = { 'if-none-match': first.headers.get('etag')! };
    expect((await fetch(url, { headers })).status).toBe(304);
    await server!.close();
    await start('<p>nowa</p>', port);
    const next = await fetch(url, { headers });
    expect([next.status, await next.text()]).toEqual([200, '<p>nowa</p>']);
  });
  it('mówi, jaką ma wersję, i nie podaje niczego innego', async () => {
    const url = await start('gra');
    expect(await (await fetch(`${url}/wersja`)).json()).toEqual(GAME);
    expect((await fetch(`${url}/zapisy`)).status).toBe(404);
    expect((await fetch(url, { method: 'POST' })).status).toBe(404);
  });
});
