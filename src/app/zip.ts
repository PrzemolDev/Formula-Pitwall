/** Paczka ZIP w pamięci, bez bibliotek i bez kompresji: tyle wystarcza na kilka małych plików zgłoszenia. */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type Files = Readonly<Record<string, string | Uint8Array>>;

/** Nagłówki mają kolejno liczby 2- i 4-bajtowe, więc każdy opisuje lista par: rozmiar, wartość. */
function numbers(...pairs: ReadonlyArray<readonly [2 | 4, number]>): Uint8Array {
  const out = new DataView(new ArrayBuffer(pairs.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, v] of pairs) {
    if (size === 2) out.setUint16(at, v, true);
    else out.setUint32(at, v, true);
    at += size;
  }
  return new Uint8Array(out.buffer);
}

export function zip(files: Files): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  const size = (list: readonly Uint8Array[]): number => list.reduce((sum, p) => sum + p.length, 0);
  for (const [name, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? text.encode(content) : content;
    const path = text.encode(name);
    const at = size(parts);
    // wersja, nazwy w UTF-8, bez kompresji, godzina i data, suma kontrolna, rozmiary, długość nazwy
    const about = numbers(
      ...([
        [2, 20],
        [2, 0x0800],
        [2, 0],
        [2, 0],
        [2, 0x21],
      ] as const),
      ...([
        [4, crc32(data)],
        [4, data.length],
        [4, data.length],
        [2, path.length],
        [2, 0],
      ] as const),
    );
    parts.push(numbers([4, 0x04034b50]), about, path, data);
    index.push(numbers([4, 0x02014b50], [2, 20]), about, numbers([2, 0], [2, 0], [2, 0], [4, 0], [4, at]), path);
  }
  const n = Object.keys(files).length;
  const end = numbers([4, 0x06054b50], [2, 0], [2, 0], [2, n], [2, n], [4, size(index)], [4, size(parts)], [2, 0]);
  const all = [...parts, ...index, end];
  const out = new Uint8Array(size(all));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
