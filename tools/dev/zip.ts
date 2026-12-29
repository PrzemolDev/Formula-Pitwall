/** Paczka ZIP z folderów, bez bibliotek: jeden plik do przekazania z laptopa. */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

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
