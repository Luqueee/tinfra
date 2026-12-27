import { Effect } from 'effect';
import { readAsset } from './asset';
import { EmbeddedError } from './errors';
import type { Entry } from './manifest';
import type { EmbeddedWasm } from './model';
import { once, run } from './run';

const compile = (entry: Entry) =>
  Effect.flatMap(readAsset(entry), (bytes) =>
    Effect.tryPromise({
      try: () => WebAssembly.compile(bytes),
      catch: (cause) =>
        new EmbeddedError({
          reason: 'compile',
          assetId: entry.id,
          message: `Cannot compile embedded asset "${entry.id}": ${String(cause)}`,
          cause,
        }),
    }),
  );

const instantiate = (
  assetId: string,
  module: WebAssembly.Module,
  imports: WebAssembly.Imports | undefined,
) =>
  Effect.gen(function* () {
    const missing = WebAssembly.Module.imports(module)
      .filter((required) => imports?.[required.module]?.[required.name] === undefined)
      .map((required) => `${required.module}.${required.name}`);
    if (missing.length > 0) {
      return yield* new EmbeddedError({
        reason: 'link',
        assetId,
        message: `Embedded asset "${assetId}" is missing imports: ${missing.join(', ')}`,
      });
    }
    return yield* Effect.tryPromise({
      try: () => WebAssembly.instantiate(module, imports),
      catch: (cause) =>
        new EmbeddedError({
          // Not `TypeError`: with every import present, only the start function's imports throw it.
          reason: cause instanceof WebAssembly.LinkError ? 'link' : 'start',
          assetId,
          message: `Cannot instantiate embedded asset "${assetId}": ${String(cause)}`,
          cause,
        }),
    });
  });

/** WebAssembly access of one handle; compiled modules are shared by digest. */
export function wasmLoader(lookup: (id: string) => Effect.Effect<Entry, EmbeddedError>) {
  const modules = new Map<string, Effect.Effect<WebAssembly.Module, EmbeddedError>>();
  return (id: string): EmbeddedWasm => {
    const compiled = Effect.gen(function* () {
      const entry = yield* lookup(id);
      if (entry.kind !== 'wasm') {
        return yield* new EmbeddedError({
          reason: 'kind',
          assetId: id,
          message: `Embedded asset "${id}" is ${entry.kind}, not wasm`,
        });
      }
      // Dropped on failure so a retry reads the file of the id that asks, not of the first one.
      const forget = Effect.sync(() => modules.delete(entry.sha256));
      const shared =
        modules.get(entry.sha256) ?? once(compile(entry).pipe(Effect.onError(() => forget)));
      modules.set(entry.sha256, shared);
      return yield* shared;
    });
    return {
      compile: (options) => run(compiled, options?.signal),
      instantiate: (options) =>
        run(
          Effect.flatMap(compiled, (module) => instantiate(id, module, options?.imports)),
          options?.signal,
        ),
    };
  };
}
