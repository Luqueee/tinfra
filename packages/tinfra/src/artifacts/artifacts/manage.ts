import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rename, unlink } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Effect, Result, Schema } from 'effect';

export interface ArtifactInputs {
  readonly files: Readonly<Record<string, string>>;
  readonly generator: string;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly sources: readonly { readonly id: string; readonly sha256: string }[];
}

export const manifestName = 'tinfra-manifest.json';
const manifestSchema = Schema.Struct({
  version: Schema.Literal(1),
  generator: Schema.String,
  dependencies: Schema.Record(Schema.String, Schema.String),
  sources: Schema.Array(Schema.Struct({ id: Schema.String, sha256: Schema.String })),
  files: Schema.Record(Schema.String, Schema.String),
});
const decodeManifest = Schema.decodeUnknownSync(manifestSchema, { onExcessProperty: 'error' });

function digest(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}
export function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
function safeName(path: string): boolean {
  return (
    path !== manifestName && path.split('/').every((part) => /^[A-Za-z0-9_$][\w$.-]*$/.test(part))
  );
}
export const attempt = <A>(operation: () => Promise<A>) =>
  Effect.tryPromise({ try: operation, catch: (error) => error });

export function realDirectory(directory: string) {
  return Effect.gen(function* () {
    const absolute = resolve(directory);
    const canonical = yield* attempt(() => realpath(absolute));
    if (canonical !== absolute) {
      if (process.platform !== 'win32' || canonical.toLowerCase() !== absolute.toLowerCase())
        return yield* Effect.fail(new Error(`Directory must not contain symlinks: ${directory}`));
      let current = absolute;
      while (true) {
        if (!(yield* attempt(() => lstat(current))).isDirectory())
          return yield* Effect.fail(new Error(`Directory must not contain symlinks: ${directory}`));
        const parent = dirname(current);
        if (parent === current) break;
        current = parent;
      }
    } else if (!(yield* attempt(() => lstat(absolute))).isDirectory()) {
      return yield* Effect.fail(new Error(`Directory must not contain symlinks: ${directory}`));
    }
    return canonical;
  });
}

function inspectPathPart(current: string, name: string, isParent: boolean, create: boolean) {
  return Effect.gen(function* () {
    const info = yield* attempt(() => lstat(current)).pipe(
      Effect.catchIf(missing, () => Effect.succeed(undefined)),
    );
    if (info === undefined) {
      if (create && isParent) yield* attempt(() => mkdir(current));
    } else if (info.isSymbolicLink() || (isParent ? !info.isDirectory() : !info.isFile())) {
      yield* Effect.fail(new Error(`Unsafe generated path: ${name}`));
    }
  });
}

export function safePath(root: string, name: string, create: boolean) {
  return Effect.gen(function* () {
    if (name !== manifestName && !safeName(name))
      return yield* Effect.fail(new Error(`Invalid generated path: ${name}`));
    const parts = name.split('/');
    let current = root;
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      yield* inspectPathPart(current, name, index < parts.length - 1, create);
    }
    return current;
  });
}

function readOptional(path: string) {
  return attempt(() => readFile(path, 'utf8')).pipe(
    Effect.catchIf(missing, () => Effect.succeed(undefined)),
  );
}

export function prior(root: string, generator: string) {
  return Effect.gen(function* () {
    const path = yield* safePath(root, manifestName, false);
    const text = yield* readOptional(path);
    if (text === undefined) return undefined;
    const manifest = yield* Effect.try({
      try: () => decodeManifest(JSON.parse(text) as unknown),
      catch: (error) => error,
    });
    if (manifest.generator !== generator)
      return yield* Effect.fail(
        new Error(
          `${root} has files of generator ${manifest.generator}, not ${generator}. If an earlier version of Tinfra wrote them, delete that folder and generate again.`,
        ),
      );
    for (const [name, hash] of Object.entries(manifest.files)) {
      if (!safeName(name) || !/^[a-f0-9]{64}$/.test(hash))
        return yield* Effect.fail(new Error(`Invalid manifest entry: ${name}`));
    }
    return manifest;
  });
}

export function prepare(plan: ArtifactInputs): {
  files: Readonly<Record<string, string>>;
  manifest: string;
} {
  const { files } = plan;
  for (const name of Object.keys(files)) {
    if (!safeName(name)) throw new Error(`Invalid generated path: ${name}`);
  }
  const hashes = Object.fromEntries(
    Object.entries(files)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([name, text]) => [name, digest(text)]),
  );
  const manifest =
    JSON.stringify(
      {
        version: 1,
        generator: plan.generator,
        dependencies: plan.dependencies,
        sources: plan.sources,
        files: hashes,
      },
      null,
      2,
    ) + '\n';
  return { files, manifest };
}

function outputRoot(directory: string) {
  return Effect.gen(function* () {
    const canonical = yield* realDirectory(directory);
    return canonical.endsWith(sep) ? canonical.slice(0, -1) : canonical;
  });
}

function check(plan: ArtifactInputs, directory: string) {
  return Effect.gen(function* () {
    const root = yield* outputRoot(directory);
    const expected = yield* Effect.try({ try: () => prepare(plan), catch: (error) => error });
    const old = yield* prior(root, plan.generator);
    const drift = new Set<string>();
    const manifestPath = yield* safePath(root, manifestName, false);
    const actualManifest = yield* readOptional(manifestPath);
    if (actualManifest !== expected.manifest) drift.add(manifestName);
    const names = new Set([...Object.keys(expected.files), ...Object.keys(old?.files ?? {})]);
    for (const name of names) {
      const path = yield* safePath(root, name, false);
      const actual = yield* readOptional(path);
      if (actual !== expected.files[name]) drift.add(name);
    }
    return [...drift].toSorted();
  });
}

function removeTemporary(path: string) {
  return attempt(() => unlink(path)).pipe(Effect.catchIf(missing, () => Effect.void));
}

function atomicWrite(path: string, content: string) {
  return Effect.gen(function* () {
    const temporary = join(dirname(path), `.tinfra-${randomUUID()}.tmp`);
    let closed = false;
    yield* Effect.acquireUseRelease(
      attempt(() => open(temporary, 'wx')),
      (file) =>
        Effect.gen(function* () {
          yield* attempt(() => file.writeFile(content));
          closed = true;
          yield* attempt(() => file.close());
          yield* attempt(() => rename(temporary, path));
        }),
      (file) =>
        (closed ? Effect.void : attempt(() => file.close())).pipe(
          Effect.onExit(() => removeTemporary(temporary)),
        ),
    );
  });
}

export function ensureOwned(
  root: string,
  names: ReadonlySet<string>,
  old: { readonly files: Readonly<Record<string, string>> } | undefined,
) {
  return Effect.gen(function* () {
    for (const name of names) {
      const path = yield* safePath(root, name, false);
      const actual = yield* readOptional(path);
      if (
        actual !== undefined &&
        (old?.files[name] === undefined || digest(actual) !== old.files[name])
      )
        yield* Effect.fail(new Error(`Refusing to overwrite unowned or modified file: ${name}`));
    }
  });
}

export function write(plan: ArtifactInputs, directory: string) {
  return Effect.gen(function* () {
    const root = yield* outputRoot(directory);
    const expected = yield* Effect.try({ try: () => prepare(plan), catch: (error) => error });
    const old = yield* prior(root, plan.generator);
    const names = new Set([...Object.keys(expected.files), ...Object.keys(old?.files ?? {})]);
    yield* ensureOwned(root, names, old);
    for (const name of names) {
      const path = yield* safePath(root, name, true);
      const content = expected.files[name];
      if (content === undefined) {
        if ((yield* readOptional(path)) !== undefined) yield* attempt(() => unlink(path));
        continue;
      }
      yield* atomicWrite(path, content);
    }
    const path = yield* safePath(root, manifestName, false);
    yield* atomicWrite(path, expected.manifest);
  });
}

export async function run<A>(effect: Effect.Effect<A, unknown>): Promise<A> {
  const result = await Effect.runPromise(Effect.result(effect));
  if (Result.isFailure(result)) throw result.failure;
  return result.success;
}

export function checkArtifacts(
  plan: ArtifactInputs,
  directory: string,
): Promise<readonly string[]> {
  return run(check(plan, directory));
}

export function writeArtifacts(plan: ArtifactInputs, directory: string): Promise<void> {
  return run(write(plan, directory));
}
