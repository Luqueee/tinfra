import { Effect } from 'effect';
import { decodeAsset, readAsset } from './asset';
import { EmbeddedError } from './errors';
import { loadManifest } from './manifest';
import type { Embedded } from './model';
import { once, run } from './run';
import { wasmLoader } from './wasm';

const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * A handle on the assets of one `embedded` directory; creating it does no I/O.
 *
 * @param directory - The folder holding `manifest.json`, with a trailing slash. Defaults to
 * `dist/embedded/` of the package that contains this module.
 */
export function embedded(directory?: URL): Embedded {
  const manifest = once(loadManifest(directory));
  const lookup = (id: string) =>
    Effect.flatMap(manifest, ({ url, entries }) => {
      const entry = entries.get(id);
      if (entry) return Effect.succeed(entry);
      const message = `Unknown embedded asset "${id}" in ${url.href}`;
      return Effect.fail(new EmbeddedError({ reason: 'unknown-asset', assetId: id, message }));
    });
  return {
    file: (id) => {
      const bytes = Effect.flatMap(lookup(id), readAsset);
      const text = Effect.flatMap(bytes, (value) => decodeAsset(id, () => utf8.decode(value)));
      const json = Effect.flatMap(text, (value) =>
        decodeAsset(id, (): unknown => JSON.parse(value)),
      );
      return {
        bytes: (options) => run(bytes, options?.signal),
        text: (options) => run(text, options?.signal),
        json: (options) => run(json, options?.signal),
      };
    },
    wasm: wasmLoader(lookup),
  };
}
