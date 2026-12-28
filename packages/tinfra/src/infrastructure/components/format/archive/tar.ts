import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

export interface TarEntry {
  readonly name: string;
  readonly bytes: Uint8Array;
}

const block = 512;

/** ustar splits a long path at a `/` into a prefix (155) and a name (100). */
export function splitName(name: string): readonly [prefix: string, name: string] | undefined {
  if (name.length <= 100) return ['', name];
  const slash = name.indexOf('/', name.length - 101);
  if (slash < 0 || slash > 155) return undefined;
  return [name.slice(0, slash), name.slice(slash + 1)];
}

function octal(value: number, width: number) {
  return `${value.toString(8).padStart(width - 1, '0')}\0`;
}

function header({ name, bytes }: TarEntry) {
  const split = splitName(name);
  if (!split) throw new Error('Path does not fit a ustar header');
  const out = Buffer.alloc(block);
  out.write(split[1], 0);
  out.write(`${octal(0o644, 8)}${octal(0, 8)}${octal(0, 8)}`, 100);
  out.write(`${octal(bytes.length, 12)}${octal(0, 12)}        0`, 124);
  out.write('ustar\x0000', 257);
  out.write(split[0], 345);
  const sum = out.reduce((total, byte) => total + byte, 0);
  out.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return out;
}

function padding(length: number) {
  return (block - (length % block)) % block;
}

function parts(entries: readonly TarEntry[]): Uint8Array[] {
  const body = entries.flatMap((entry) => [
    header(entry),
    entry.bytes,
    Buffer.alloc(padding(entry.bytes.length)),
  ]);
  return [...body, Buffer.alloc(2 * block)];
}

/** Deterministic tar.gz of the entries in the given order. */
export async function encode(entries: readonly TarEntry[]): Promise<Buffer> {
  const compressed = await promisify(gzip)(Buffer.concat(parts(entries)), { level: 9 });
  compressed[9] = 255; // The OS byte differs between platforms; mtime is already zero.
  return compressed;
}

function text(tar: Buffer, start: number, length: number) {
  const field = tar.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.toString('latin1', 0, end < 0 ? length : end);
}

function entryAt(tar: Buffer, offset: number): TarEntry {
  const prefix = text(tar, offset + 345, 155);
  const base = text(tar, offset, 100);
  const length = Number.parseInt(text(tar, offset + 124, 12), 8);
  const start = offset + block;
  if (!Number.isInteger(length) || length < 0 || start + length > tar.length)
    throw new Error('Truncated or malformed entry');
  return {
    name: prefix ? `${prefix}/${base}` : base,
    bytes: tar.subarray(start, start + length),
  };
}

function isCanonical(tar: Buffer, entries: readonly TarEntry[]) {
  let offset = 0;
  for (const part of parts(entries)) {
    if (!tar.subarray(offset, offset + part.length).equals(part)) return false;
    offset += part.length;
  }
  return offset === tar.length;
}

/**
 * Accepts only what `encode` writes: links, special entries, odd headers, duplicates and trailing
 * data all fail. Throws; a `RangeError` means the expanded size passed `maxBytes`.
 */
export async function decode(
  archive: Uint8Array,
  maxBytes: number,
  maxEntries: number,
): Promise<readonly TarEntry[]> {
  const tar = await promisify(gunzip)(archive, { maxOutputLength: maxBytes });
  const entries: TarEntry[] = [];
  const names = new Set<string>();
  for (let offset = 0; offset + block <= tar.length && tar[offset] !== 0;) {
    const entry = entryAt(tar, offset);
    if (names.has(entry.name) || entries.length === maxEntries)
      throw new Error('Duplicate or excess entry');
    names.add(entry.name);
    entries.push(entry);
    offset += block + entry.bytes.length + padding(entry.bytes.length);
  }
  if (!isCanonical(tar, entries)) throw new Error('Not a canonical component archive');
  return entries;
}
