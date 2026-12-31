import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { check } from '../tools/skan.mjs';

const why = (path: string, text: string, own?: Parameters<typeof check>[2]): string[] =>
  check(path, Buffer.from(text), own).map((p) => p.why);
/** Sklejane w locie, żeby w repozytorium nie było niczego, co wygląda jak prawdziwy sekret. */
const glue = (...parts: string[]): string => parts.join('');

describe('strażnik prywatności', () => {
  it('zatrzymuje pliki, których nie wolno wysłać', () => {
    for (const path of [
      'prywatne/ustawienia.json',
      '.env',
      '.env.local',
      'wg0.conf',
      'klucz.pem',
      'server/zapisy/wyscig.json',
      'raporty/a/raport.md',
      'gra.zip',
      'Formula.exe',
      'docs/RAPORT-0.4.7.md',
      'BugReport-2026.zip',
    ])
      expect(why(path, 'x'), path).not.toEqual([]);
  });
  it('przepuszcza przykłady i zwykłe źródła', () => {
    expect(why('przyklady/wireguard/gospodarz.example.conf', 'PrivateKey = <KLUCZ_PRYWATNY_GOSPODARZA>')).toEqual([]);
    expect(why('przyklady/prywatne/ustawienia.json', '{}')).toEqual([]);
    expect(why('.env.example', 'PORT=5317')).toEqual([]);
    expect(why('src/a.ts', 'const u = "http://127.0.0.1:5317"; // np. 192.0.2.1, wersja 10.2.3')).toEqual([]);
    expect(why('a.md', 'Co-Authored-By: Claude <noreply@anthropic.com>')).toEqual([]);
    expect(why('a.md', 'C:\\Users\\<nazwa>\\Gry, $HOME\\Downloads')).toEqual([]);
  });
  it.each([
    ['klucz prywatny', glue('-----BEGIN OPENSSH ', 'PRIVATE KEY-----')],
    ['klucz WireGuard', glue('PrivateKey', ' = ', 'a'.repeat(43), '=')],
    ['token GitHub', glue('ghp', '_', 'A1'.repeat(18))],
    ['hasło albo token', glue('password', ': "', 'tajne-haslo-1', '"')],
    ['prywatny adres IP', glue('10.', '8.0.', '2')],
    ['prywatny adres IP', glue('192.', '168.1.', '20:5317')],
    ['adres e-mail', glue('ktos', '@', 'poczta.pl')],
    ['ścieżka z nazwą użytkownika Windows', glue('C:\\', 'Users\\', 'Zenon\\Gry')],
  ])('znajduje: %s', (name, text) => {
    expect(why('src/a.ts', `// ${text}`)).toContain(name);
  });
  it('zna prywatne słowa i kopie prywatnych plików, także zaszyte w stronie', () => {
    const file = Buffer.from('to jest prywatny model '.repeat(10));
    const own = {
      words: ['Zenek'],
      files: new Map([[createHash('sha256').update(file).digest('hex'), 'bolid/race.glb']]),
    };
    expect(why('a.ts', 'wygrywa ZENEK!', own)).toEqual(['prywatne słowo']);
    expect(why('a.ts', 'github.com/ZenekDev', own)).toEqual([]);
    expect(why('src/audio/glosy/box-zenek.mp3', 'x', own)).toEqual(['prywatne słowo w nazwie pliku']);
    expect(check('model.glb', file, own).map((p) => p.why)).toEqual(['kopia prywatnego pliku']);
    const page = `<img src="data:model/gltf-binary;base64,${file.toString('base64')}">`;
    expect(why('index.html', page, own)).toEqual(['kopia prywatnego pliku (zaszyty w stronie)']);
  });
  it('nie bierze szumu w pikselach za adres e-mail, ale sprawdza opisy obrazu i to, co jest za nim', () => {
    const mail = glue('ktos', '@', 'poczta.pl');
    const chunk = (kind: string, body: string): Buffer => {
      const size = Buffer.alloc(4);
      size.writeUInt32BE(body.length);
      return Buffer.concat([size, Buffer.from(kind + body, 'latin1'), Buffer.alloc(4)]);
    };
    const picture = (...parts: Buffer[]): string[] =>
      check('a.png', Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), ...parts])).map((p) => p.why);
    const end = chunk('IEND', '');
    expect(picture(chunk('IDAT', ` ${mail} `), end)).toEqual([]);
    expect(picture(chunk('tEXt', ` ${mail} `), end)).toEqual(['adres e-mail']);
    expect(picture(end, Buffer.from(` ${mail} `))).toEqual(['adres e-mail']);
    expect(picture(chunk('IDAT', glue(' ghp', '_', 'A1'.repeat(18))), end)).toEqual(['token GitHub']);
  });
  it('w zdjęciu JPEG też pomija tylko szum, a nie komentarz ani dopisek za obrazem', () => {
    const mail = glue('ktos', '@', 'poczta.pl');
    const part = (mark: number, body: string): Buffer => {
      const head = Buffer.from([0xff, mark, 0, 0]);
      head.writeUInt16BE(body.length + 2, 2);
      return Buffer.concat([head, Buffer.from(body, 'latin1')]);
    };
    const noise = (text: string): Buffer =>
      Buffer.concat([part(0xda, 'abc'), Buffer.from(` ${text} \xff\x00 ${text} `, 'latin1')]);
    const end = Buffer.from([0xff, 0xd9]);
    const picture = (...parts: Buffer[]): string[] =>
      check('a.jpg', Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts])).map((p) => p.why);
    expect(picture(noise(mail), end)).toEqual([]);
    expect(picture(part(0xfe, ` ${mail} `), noise('x'), end)).toEqual(['adres e-mail']);
    expect(picture(noise('x'), part(0xfe, ` ${mail} `), noise('y'), end)).toEqual(['adres e-mail']);
    expect(picture(noise('x'), end, Buffer.from(` ${mail} `))).toEqual(['adres e-mail']);
    expect(picture(noise(glue('ghp', '_', 'A1'.repeat(18))), end)).toEqual(['token GitHub', 'token GitHub']);
  });
});
