import { existsSync } from 'node:fs';
import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Data, Effect, Schema } from 'effect';
import { componentSources } from 'tinfra/adapters';
import { cache, ComponentError } from 'tinfra/project';
import { createTempDirectory } from '../process';
import { releaseBase, releaseTag } from './release-name';

/** Where the SDK keeps the pack descriptor of each first-party component it references. */
const references = 'packages/tinfra/components';

/** The origins GitHub redirects a release download to. */
const githubDownloads = [
  'https://release-assets.githubusercontent.com',
  'https://objects.githubusercontent.com',
];

export interface ReferenceOptions {
  /** Replaces the release download URL of the repository. */
  readonly base?: string;
  /** Replaces the origins a download may be redirected to. */
  readonly redirects?: readonly string[];
}

/** Only what the gate reads; `cache.pull` validates the whole descriptor. */
const isDescriptor = Schema.is(
  Schema.Struct({
    version: Schema.Number,
    manifest: Schema.Struct({ id: Schema.String, componentVersion: Schema.String }),
    archive: Schema.Struct({ file: Schema.String, size: Schema.Number, sha256: Schema.String }),
  }),
);

class BadReferences extends Data.TaggedError('BadReferences')<{ readonly message: string }> {}

/** A cache of its own, so a reference is never satisfied by, or written to, the user's cache. */
const emptyCache = Effect.acquireRelease(
  Effect.promise(async () => {
    const directory = await createTempDirectory('tinfra-reference-');
    const previous = process.env['TINFRA_CACHE_DIR'];
    process.env['TINFRA_CACHE_DIR'] = directory;
    return { directory, previous };
  }),
  ({ directory, previous }) =>
    Effect.promise(async () => {
      if (previous === undefined) delete process.env['TINFRA_CACHE_DIR'];
      else process.env['TINFRA_CACHE_DIR'] = previous;
      await rm(directory, { recursive: true, force: true });
    }),
);

/** The source's own reason, such as the HTTP status, is the cause of the cache's error. */
function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { message, cause } = error;
  return cause instanceof ComponentError ? `${message}: ${cause.message}` : message;
}

/** Pulls one descriptor as a user will; the result is its problem, if it has one. */
function check(root: string, name: string, options: ReferenceOptions) {
  let tag = 'no release tag';
  const pull = Effect.gen(function* () {
    const value = yield* Effect.tryPromise({
      try: async (): Promise<unknown> =>
        JSON.parse(await readFile(join(root, references, name), 'utf8')),
      catch: (cause) => cause,
    });
    if (!isDescriptor(value)) return `${name}: not a pack descriptor`;
    const { id, componentVersion: version } = value.manifest;
    if (name !== `${id}-${version}.json`)
      return `${name}: the descriptor is for ${id} ${version}, name it ${id}-${version}.json`;
    tag = releaseTag({ id, version });
    yield* emptyCache;
    yield* Effect.tryPromise({
      try: async (signal) => {
        const base = options.base ?? (await releaseBase(root));
        const redirects = options.redirects ?? githubDownloads;
        const source = componentSources.http(`${base}${tag}`, { redirects });
        await cache.pull({ components: [{ id, source, manifest: value }], signal });
      },
      catch: (cause) => cause,
    });
    return undefined;
  });
  return pull.pipe(
    Effect.scoped,
    Effect.catch((error) => Effect.succeed(`${name} (${tag}): ${reasonOf(error)}`)),
  );
}

/**
 * Every first-party component the SDK references must be downloadable from its release with the
 * content its descriptor names. No directory means no reference.
 */
export function checkReferences(root: string, options: ReferenceOptions = {}): Promise<void> {
  const program = Effect.gen(function* () {
    const directory = join(root, references);
    if (!existsSync(directory)) return;
    const names = yield* Effect.promise(() => readdir(directory));
    // One at a time: each pull selects its cache through the process environment.
    const results = yield* Effect.forEach(names.toSorted(), (name) => check(root, name, options));
    const bad = results.filter((result) => result !== undefined);
    if (bad.length > 0)
      yield* new BadReferences({
        message: `Bad component references in ${references}; publish each component release before the SDK references it:\n${bad.map((line) => `- ${line}`).join('\n')}`,
      });
  });
  return Effect.runPromise(program);
}
