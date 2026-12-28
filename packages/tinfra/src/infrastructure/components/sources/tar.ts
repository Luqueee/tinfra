import { componentError } from '../errors';

const block = 512;

interface Entry {
  readonly type: string;
  readonly name: string;
  readonly data: Buffer;
}

interface Overrides {
  readonly path?: string;
  readonly size?: number;
}

const malformed = (reason = 'Malformed package tarball') => componentError('input-failed', reason);

function text(bytes: Buffer, from: number, to: number): string {
  const field = bytes.subarray(from, to);
  const end = field.indexOf(0);
  return field.toString('utf8', 0, end === -1 ? field.length : end);
}

function octal(header: Buffer): number {
  const value = text(header, 124, 136).trim();
  if (!/^[0-7]*$/.test(value)) throw malformed();
  return Number.parseInt(value || '0', 8);
}

/** The `path` and `size` records of a pax header, each `<length> <key>=<value>\n`. */
function pax(data: Buffer): Overrides {
  const records = new Map<string, string>();
  for (let offset = 0; offset < data.length;) {
    const space = data.indexOf(' ', offset);
    const length = Number(data.toString('utf8', offset, space));
    if (space === -1 || !Number.isSafeInteger(length) || length <= 0) throw malformed();
    const record = data.toString('utf8', space + 1, offset + length - 1);
    const equals = record.indexOf('=');
    records.set(record.slice(0, equals), record.slice(equals + 1));
    offset += length;
  }
  const path = records.get('path');
  const size = records.get('size');
  if (size !== undefined && !/^\d+$/.test(size)) throw malformed();
  return {
    ...(path === undefined ? {} : { path }),
    ...(size === undefined ? {} : { size: Number(size) }),
  };
}

function headerName(header: Buffer): string {
  const name = text(header, 0, 100);
  // Only POSIX ustar has a prefix field; GNU tar keeps times there.
  const prefix = header.toString('latin1', 257, 263) === 'ustar\0' ? text(header, 345, 500) : '';
  return prefix === '' ? name : `${prefix}/${name}`;
}

/** What the next entry inherits from this one, or `undefined` when this one is an entry. */
function extension(type: string, data: Buffer, overrides: Overrides): Overrides | undefined {
  if (type === 'x') return pax(data);
  if (type === 'L') return { ...overrides, path: text(data, 0, data.length) };
  return type === 'g' || type === 'K' ? overrides : undefined;
}

/** The entries with pax and GNU long names applied. */
function* entries(tar: Buffer): Generator<Entry> {
  let overrides: Overrides = {};
  for (let offset = 0; offset + block <= tar.length && tar[offset] !== 0;) {
    const header = tar.subarray(offset, offset + block);
    const size = overrides.size ?? octal(header);
    const data = tar.subarray(offset + block, offset + block + size);
    if (data.length !== size) throw malformed('Truncated package tarball');
    offset += block + Math.ceil(size / block) * block;
    const type = String.fromCodePoint(header[156] ?? 0);
    const next = extension(type, data, overrides);
    if (!next) yield { type, name: overrides.path ?? headerName(header), data };
    overrides = next ?? {};
  }
}

const regular = ['0', '\0', '7'];

/**
 * The files of an npm tarball by their path below its single root directory. Links and special
 * entries map to `null`: they are never served.
 */
export function readTarball(tar: Buffer): ReadonlyMap<string, Buffer | null> {
  const files = new Map<string, Buffer | null>();
  const roots = new Set<string>();
  for (const { type, name, data } of entries(tar)) {
    if (type === '5' || name.endsWith('/')) continue;
    const path = name.replace(/^(\.\/)+/, '');
    const slash = path.indexOf('/');
    roots.add(path.slice(0, slash));
    if (slash <= 0 || roots.size > 1) throw malformed('Package tarball has no single root');
    const file = path.slice(slash + 1);
    if (files.has(file)) throw malformed('Package tarball has a duplicate entry');
    files.set(file, regular.includes(type) ? data : null);
  }
  return files;
}
