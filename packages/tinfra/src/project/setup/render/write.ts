import { randomUUID } from 'node:crypto';
import { Effect } from 'effect';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { validate } from '../check';
import { ProjectError } from '../errors';
import type { Manifest } from '../manifest';
import { boundNames, extend, snippet } from './existing';
import { pieces, renderFile } from './pieces';

/** Options of {@link write}. */
export interface WriteOptions {
  /**
   * The content of the file when the caller last read it (`''` if it did not exist). `write`
   * refuses when the file is different now, so an edit made meanwhile is never overwritten.
   */
  readonly read?: string;
}

/** What {@link write} did. */
export interface WriteResult {
  /** `created` a new file, `updated` the chain of an existing one, `unchanged` (nothing to add), `printed` (the file was not touched: `text` is what to add). */
  readonly status: 'created' | 'updated' | 'unchanged' | 'printed';
  readonly file: string;
  /** Bindings written (or, for `printed`, to be added). */
  readonly added: readonly string[];
  /** Bindings the file already declares, left as they are. */
  readonly skipped: readonly string[];
  readonly text?: string;
}

export async function current(file: string): Promise<string | undefined> {
  return readFile(file, 'utf8').catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  });
}

export function changed(file: string): ProjectError {
  return new ProjectError(
    'file-changed',
    `${file} changed after it was read, so nothing was written`,
    'Read the file again, check what changed and call write again',
  );
}

/**
 * Writes through a temporary file and a rename, after checking the file is still what was read.
 * The temporary file is removed on every path except the rename.
 */
export const replace = (file: string, text: string, expected: string | undefined) =>
  Effect.scoped(
    Effect.gen(function* () {
      const temporary = join(dirname(file), `.${randomUUID().slice(0, 8)}.tmp`);
      let moved = false;
      yield* Effect.acquireRelease(
        Effect.tryPromise({
          try: () => writeFile(temporary, text, { flag: 'wx' }),
          catch: (cause) => cause,
        }),
        () =>
          moved
            ? Effect.void
            : Effect.tryPromise({
                try: () => rm(temporary, { force: true }),
                catch: (cause) => cause,
              }).pipe(Effect.catch(() => Effect.void)),
      );
      const now = yield* Effect.tryPromise({ try: () => current(file), catch: (cause) => cause });
      if (now !== expected) yield* Effect.fail(changed(file));
      yield* Effect.tryPromise({ try: () => rename(temporary, file), catch: (cause) => cause });
      moved = true;
    }),
  );

function invalid(manifest: Manifest): ProjectError | undefined {
  if (manifest.version !== 1)
    return new ProjectError(
      'unsupported-version',
      `Manifest version ${String(manifest.version)} is not supported`,
      'Build the manifest with plan() from the installed @tinfra/kit',
    );
  const problems = validate(manifest);
  return problems.length
    ? new ProjectError(
        'invalid-manifest',
        problems.map((item) => `${item.code}: ${item.message}`).join('\n'),
        'Call validate(manifest), fix each problem following its hint and write again',
      )
    : undefined;
}

/**
 * Renders a manifest to `tinfra.config.ts`. A new file is created; an existing one is never
 * regenerated: its chain is extended with the bindings it does not have yet, or, when its shape is
 * not one that can be extended, it is left alone and the text to add is returned. Secrets are
 * rendered as reads of the environment and their values are never written.
 *
 * @param manifest - A valid manifest.
 * @param file - The configuration path.
 * @param options - `read`: the content the caller last saw, to refuse over a newer edit.
 * @throws {ProjectError} `invalid-manifest`, `unsupported-version` or `file-changed`.
 */
export async function write(
  manifest: Manifest,
  file: string,
  options: WriteOptions = {},
): Promise<WriteResult> {
  const problem = invalid(manifest);
  if (problem) throw problem;
  const before = await current(file);
  if (options.read !== undefined && (before ?? '') !== options.read) throw changed(file);
  if (before === undefined) {
    await Effect.runPromise(replace(file, renderFile(manifest), undefined));
    return {
      status: 'created',
      file,
      added: pieces(manifest).binds.map((bind) => bind.name),
      skipped: [],
    };
  }
  const skip = boundNames(before);
  const parts = pieces(manifest, skip);
  const added = parts.binds.map((bind) => bind.name);
  const skipped = manifest.bindings
    .map((item) => item.name)
    .filter((name) => skip.has(name))
    .toSorted();
  if (added.length === 0) return { status: 'unchanged', file, added, skipped };
  const text = extend(before, parts);
  if (text === undefined) return { status: 'printed', file, added, skipped, text: snippet(parts) };
  await Effect.runPromise(replace(file, text, before));
  return { status: 'updated', file, added, skipped };
}
