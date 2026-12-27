import { readdir, realpath, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';

const kinds = ['text', 'json', 'binary', 'wasm'] as const;
type Kind = (typeof kinds)[number];
type Declaration = {
  readonly id: string;
  readonly kind: Kind;
  readonly path: string;
  /** A missing file is left out instead of failing. */
  readonly optional: boolean;
};
type Asset = { readonly id: string; readonly kind: Kind; readonly bytes: Uint8Array<ArrayBuffer> };

const failure = (id: unknown, path: unknown, problem: string) =>
  new Error(`embedded.json: asset ${JSON.stringify(id)} (${JSON.stringify(path)}): ${problem}`);

function hasExactKeys(value: unknown, keys: string): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && Object.keys(value).toSorted().join() === keys
  );
}

/** The declaration's keys; `optional` is the only one that may be left out. */
function fields(value: unknown): Record<string, unknown> {
  const flagged = typeof value === 'object' && value !== null && 'optional' in value;
  if (!hasExactKeys(value, flagged ? 'id,kind,optional,path' : 'id,kind,path'))
    throw new Error(
      `embedded.json: an asset takes exactly "id", "kind", "path" and optionally "optional": ${JSON.stringify(value)}`,
    );
  return { optional: false, ...value };
}

function declaration(value: unknown): Declaration {
  const entry = fields(value);
  const { id, path, optional } = entry;
  const kind = kinds.find((known) => known === entry.kind);
  if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))
    throw failure(id, path, 'the id must be kebab-case');
  if (!kind) throw failure(id, path, `the kind must be one of ${kinds.join(', ')}`);
  if (
    typeof path !== 'string' ||
    path.includes('\\') ||
    isAbsolute(path) ||
    path.split('/').includes('..')
  )
    throw failure(id, path, 'the path must be relative to the package root, with "/" and no ".."');
  if (typeof optional !== 'boolean') throw failure(id, path, '"optional" must be a boolean');
  return { id, kind, path, optional };
}

function declarations(value: unknown): Declaration[] {
  if (!hasExactKeys(value, 'assets') || !Array.isArray(value.assets))
    throw new Error('embedded.json: expected exactly { "assets": [...] }');
  const found = value.assets.map(declaration);
  const ids = new Set<string>();
  for (const { id, path } of found) {
    if (ids.has(id)) throw failure(id, path, 'duplicate id');
    ids.add(id);
  }
  return found;
}

function checkContent(kind: Kind, bytes: Uint8Array<ArrayBuffer>): void {
  if (kind === 'wasm' && !WebAssembly.validate(bytes)) throw new Error('not valid WebAssembly');
  if (kind !== 'text' && kind !== 'json') return;
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (kind === 'json') JSON.parse(text);
}

async function load(
  root: string,
  { id, kind, path, optional }: Declaration,
): Promise<Asset | undefined> {
  const file = await realpath(join(root, path)).catch((cause: unknown) => {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') return undefined;
    throw failure(id, path, String(cause));
  });
  if (!file) {
    if (optional) return undefined;
    throw failure(id, path, 'the file does not exist');
  }
  if (!file.startsWith(`${root}${sep}`))
    throw failure(id, path, 'the file resolves outside the package root');
  if (!(await stat(file)).isFile()) throw failure(id, path, 'not a regular file');
  const bytes = await Bun.file(file).bytes();
  try {
    checkContent(kind, bytes);
  } catch (cause) {
    throw failure(id, path, String(cause));
  }
  return { id, kind, bytes };
}

async function read(packageDirectory: string): Promise<Asset[]> {
  const file = Bun.file(join(packageDirectory, 'embedded.json'));
  if (!(await file.exists())) return [];
  const root = await realpath(packageDirectory);
  const assets: Asset[] = [];
  const source: unknown = await file.json().catch((cause: unknown) => {
    throw new Error(`embedded.json: ${String(cause)}`);
  });
  for (const item of declarations(source)) {
    const asset = await load(root, item);
    if (asset) assets.push(asset);
  }
  return assets.toSorted((a, b) => (a.id < b.id ? -1 : 1));
}

async function update(path: string, bytes: Uint8Array): Promise<void> {
  const file = Bun.file(path);
  if ((await file.exists()) && Buffer.compare(await file.bytes(), bytes) === 0) return;
  await Bun.write(path, bytes);
}

async function prune(directory: string, keep: ReadonlySet<string>): Promise<void> {
  for (const name of await readdir(directory))
    if (!keep.has(name)) await rm(join(directory, name), { recursive: true });
}

/**
 * Syncs `dist/embedded` with the package's `embedded.json`. Every declaration is validated before
 * anything is written, and only files whose bytes differ are rewritten.
 */
export async function collectEmbedded(packageDirectory: string): Promise<void> {
  const assets = await read(packageDirectory);
  const output = join(packageDirectory, 'dist/embedded');
  if (assets.length === 0) return rm(output, { recursive: true, force: true });
  for (const { id, bytes } of assets) await update(join(output, 'assets', id), bytes);
  const manifest = {
    version: 1,
    assets: assets.map(({ id, kind, bytes }) => ({
      id,
      kind,
      file: `assets/${id}`,
      size: bytes.length,
      sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
    })),
  };
  await update(
    join(output, 'manifest.json'),
    new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  );
  await prune(join(output, 'assets'), new Set(assets.map(({ id }) => id)));
  await prune(output, new Set(['assets', 'manifest.json']));
}

if (import.meta.main) await collectEmbedded(process.argv[2] ?? process.cwd());
