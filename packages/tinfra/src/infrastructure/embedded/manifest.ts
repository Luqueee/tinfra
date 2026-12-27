import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Effect, Schema } from 'effect';
import { EmbeddedError } from './errors';

const asset = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)),
  kind: Schema.Literals(['text', 'json', 'binary', 'wasm']),
  file: Schema.String,
  size: Schema.Number,
  sha256: Schema.String,
}).check(Schema.makeFilter((value) => value.file === `assets/${value.id}`));

const decode = Schema.decodeUnknownSync(
  Schema.Struct({ version: Schema.Literal(1), assets: Schema.Array(asset) }),
  { onExcessProperty: 'error' },
);

export type Entry = typeof asset.Type & { readonly url: URL };

/** `dist/embedded/` of the package that contains this module, at any bundle chunk depth. */
function installedDirectory(): URL {
  let current = new URL('./', import.meta.url);
  while (!existsSync(new URL('package.json', current))) {
    const parent = new URL('../', current);
    if (parent.href === current.href) throw new Error(`No package.json above ${import.meta.url}`);
    current = parent;
  }
  return new URL('dist/embedded/', current);
}

async function read(directory: URL) {
  const url = new URL('manifest.json', directory);
  const { assets } = decode(JSON.parse(await readFile(url, 'utf8')));
  const entries: ReadonlyMap<string, Entry> = new Map(
    assets.map((item) => [item.id, { ...item, url: new URL(item.file, directory) }] as const),
  );
  return { url, entries };
}

export const loadManifest = (directory: URL | undefined) =>
  Effect.tryPromise({
    try: async () => read(directory ?? installedDirectory()),
    catch: (cause) =>
      new EmbeddedError({
        reason: 'manifest',
        message: `Cannot load the embedded manifest: ${String(cause)}`,
        cause,
      }),
  });
