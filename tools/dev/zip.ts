/** Paczka ZIP z folderów, bez bibliotek: jeden plik do przekazania z laptopa. */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const LARGEST = 64e6;
/** Zawartość paczki ZIP: nazwa pliku i jego dane. Nic nie trafia na dysk, więc nazwy z cudzej paczki niczego nie nadpiszą. */
export function unzip(data: Buffer, largest = LARGEST): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('To nie jest plik ZIP.');
  let at = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    if (data.readUInt32LE(at) !== 0x02014b50) throw new Error('Paczka ZIP jest uszkodzona.');
    const [method, crc, packed] = [data.readUInt16LE(at + 10), data.readUInt32LE(at + 16), data.readUInt32LE(at + 20)];
    const [name, extra, note] = [28, 30, 32].map((k) => data.readUInt16LE(at + k)) as [number, number, number];
    const head = data.readUInt32LE(at + 42);
    const from = head + 30 + data.readUInt16LE(head + 26) + data.readUInt16LE(head + 28);
    const raw = data.subarray(from, from + packed);
    const file = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: largest });
    const path = data.toString('utf8', at + 46, at + 46 + name);
    if (crc32(file) !== crc) throw new Error(`Plik ${path} w paczce ZIP jest uszkodzony.`);
    out.set(path, file);
    at += 46 + name + extra + note;
  }
  return out;
}

/** Pliki z folderów names w folderze base, bez zagłębiania się dalej. */
export function zipFolders(base: string, names: readonly string[], out: string): void {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  const files = names
    .flatMap((n) => readdirSync(join(base, n)).map((f) => `${n}/${f}`))
    .filter((f) => statSync(join(base, f)).isFile());
  for (const f of files) {
    const data = readFileSync(join(base, f));
    // obrazy są już skompresowane
    const packed = f.endsWith('.png') ? data : deflateRawSync(data);
    const path = Buffer.from(f, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // nazwy w UTF-8
    head.writeUInt16LE(packed === data ? 0 : 8, 8);
    head.writeUInt16LE(0x21, 12); // stała data: ta sama zawartość daje ten sam plik
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(path.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(at, 42);
    parts.push(head, path, packed);
    index.push(entry, path);
    at += head.length + path.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  writeFileSync(out, Buffer.concat([...parts, list, end]));
}
