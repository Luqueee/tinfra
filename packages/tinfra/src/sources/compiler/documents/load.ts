import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { Schema } from 'effect';
import { parseDocument } from 'yaml';
import type { JsonValue } from '../../../protocols/contracts/json-schema';
import type { PortableSource } from '../../../protocols/contracts/portable';

export type Document = { readonly id: string; readonly path: string; readonly value: JsonValue };
export type Prepare = (value: JsonValue) => JsonValue;
const maxBytes = 1_048_576;
const maxDocuments = 32;

const decodeJson = Schema.decodeUnknownSync(Schema.Json);

export function record(value: unknown, where: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${where}: expected an object`);
  }
  return Object.fromEntries(Object.entries(value));
}
async function readText(path: string, canonical: string): Promise<string> {
  const info = await stat(canonical);
  if (!info.isFile() || info.size > maxBytes)
    throw new Error(`Invalid or oversized document: ${path}`);
  return readFile(canonical, 'utf8');
}

function parseText(path: string, text: string): { text: string; value: JsonValue } {
  if (Buffer.byteLength(text) > maxBytes) throw new Error(`Oversized document: ${path}`);
  const parsed = parseDocument(text, { uniqueKeys: true, stringKeys: true });
  if (parsed.errors.length || parsed.warnings.length)
    throw new Error(
      `Invalid YAML/JSON in ${path}: ${(parsed.errors[0] ?? parsed.warnings[0])?.message}`,
    );
  return { text, value: decodeJson(parsed.toJS({ maxAliasCount: 0 })) };
}

function decodeReference(
  reference: string,
  location: string,
  rawFragment: string,
): { decoded: string; fragment: string } {
  let decoded: string;
  let fragment: string;
  try {
    decoded = decodeURIComponent(location);
    fragment = decodeURIComponent(rawFragment);
  } catch {
    throw new Error(`Invalid reference encoding: ${reference}`);
  }
  if (decoded.includes('\\') || isAbsolute(decoded) || /^[a-z][a-z\d+.-]*:/i.test(decoded))
    throw new Error(`Only relative local references are allowed: ${reference}`);
  return { decoded, fragment };
}

export function pointer(value: unknown, fragment: string): unknown {
  if (fragment === '') return value;
  if (!fragment.startsWith('/')) throw new Error(`Unsupported JSON pointer: #${fragment}`);
  let current = value;
  for (const encoded of fragment.slice(1).split('/')) {
    if (/~(?![01])/.test(encoded)) throw new Error(`Invalid JSON pointer: #${fragment}`);
    const key = encoded.replaceAll('~1', '/').replaceAll('~0', '~');
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, key)) {
      throw new Error(`Unresolved JSON pointer: #${fragment}`);
    }
    current = Reflect.get(current, key);
  }
  return current;
}

export class Documents {
  private readonly cache = new Map<string, Document>();
  private readonly hashes = new Map<string, string>();
  private constructor(
    private readonly roots: readonly string[],
    private readonly prepare: Prepare,
  ) {}

  /** `prepare` rewrites every loaded document before it is cached, referenced documents included. */
  static async create(
    roots: readonly string[],
    prepare: Prepare = (value) => value,
  ): Promise<Documents> {
    if (roots.length === 0) throw new Error('At least one explicit source root is required');
    return new Documents(await Promise.all(roots.map((root) => realpath(root))), prepare);
  }

  /** `source` stands in for the content of the file, such as the document compiled from it. */
  async load(path: string, source?: string): Promise<Document> {
    const canonical = await realpath(path);
    const cached = this.cache.get(canonical);
    if (cached) return cached;
    const rootIndex = this.roots.findIndex((root) => {
      const part = relative(root, canonical);
      return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part);
    });
    if (rootIndex < 0) throw new Error(`Reference outside permitted roots: ${path}`);
    if (this.cache.size >= maxDocuments) throw new Error('OpenAPI document limit exceeded');
    const { text, value } = parseText(path, source ?? (await readText(path, canonical)));
    const root = this.roots[rootIndex];
    if (root === undefined) throw new Error('Source root disappeared');
    const id = `root${rootIndex}/${relative(root, canonical).split(sep).join('/')}`;
    const document = { id, path: canonical, value: this.prepare(value) };
    this.cache.set(canonical, document);
    this.hashes.set(id, createHash('sha256').update(text).digest('hex'));
    return document;
  }

  async reference(
    from: Document,
    reference: string,
  ): Promise<{ document: Document; fragment: string; value: unknown }> {
    const hash = reference.indexOf('#');
    const location = hash < 0 ? reference : reference.slice(0, hash);
    const rawFragment = hash < 0 ? '' : reference.slice(hash + 1);
    if (
      location.includes('?') ||
      location.includes('\\') ||
      isAbsolute(location) ||
      /^[a-z][a-z\d+.-]*:/i.test(location)
    ) {
      throw new Error(`Only relative local references are allowed: ${reference}`);
    }
    const { decoded, fragment } = decodeReference(reference, location, rawFragment);
    const document = location ? await this.load(resolve(dirname(from.path), decoded)) : from;
    return { document, fragment, value: pointer(document.value, fragment) };
  }

  sources(): readonly PortableSource[] {
    return [...this.hashes]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([id, sha256]) => ({ id, sha256 }));
  }
}
