import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { Effect, Option, Schema } from 'effect';
import { createTempDirectory, exec } from '../process';

/** Bound of one toolchain check or step. */
const timeoutMs = 10 * 60_000;

const argv = Schema.NonEmptyArray(Schema.String);
const recipeSchema = Schema.Struct({
  toolchain: Schema.NonEmptyArray(Schema.Struct({ run: argv, prints: Schema.NonEmptyString })),
  env: Schema.Record(Schema.String, Schema.String),
  steps: Schema.NonEmptyArray(argv),
  output: Schema.String,
});
const decode = Schema.decodeUnknownSync(recipeSchema, { onExcessProperty: 'error' });
type Recipe = typeof recipeSchema.Type;

const plain = (part: string) => /^[\w.-]+$/.test(part) && part !== '.' && part !== '..';

/** `recipe.json` of the component in `directory`, or undefined when it has nothing to compile. */
async function readRecipe(directory: string): Promise<Recipe | undefined> {
  const file = Bun.file(join(directory, 'recipe.json'));
  if (!(await file.exists())) return undefined;
  try {
    const recipe = decode(await file.json());
    if (!recipe.output.split('/').every(plain))
      throw new Error('output must be a plain relative directory inside the component');
    return recipe;
  } catch (cause) {
    throw new Error(`Invalid ${join(directory, 'recipe.json')}: ${String(cause)}`, { cause });
  }
}

/** A temporary directory that goes with its scope, read-only caches of compilers included. */
export const temporary = (prefix: string) =>
  Effect.acquireRelease(
    Effect.promise(() => createTempDirectory(prefix)),
    (directory) =>
      Effect.promise(async () => {
        exec('chmod', ['-R', 'u+w', directory]);
        await rm(directory, { recursive: true, force: true });
      }),
  );

interface Command {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly env: Record<string, string>;
  readonly capture?: boolean;
}

/** Starts a command in its own process group, so that stopping it also stops what it started. */
function start({ argv: [executable = '', ...args], cwd, env, capture }: Command) {
  const child = spawn(executable, args, {
    cwd,
    env,
    detached: true,
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  const chunks: Buffer[] = [];
  child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk));
  // The lib target predates Promise.withResolvers.
  const exited = new Promise<string>((done) => {
    child.once('error', (error) => done(error.message));
    child.once('exit', (code, signal) =>
      done(code === 0 ? '' : `it ended with ${signal ?? `exit code ${code}`}`),
    );
  });
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  const stop = () => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
    } catch {
      // The group is already gone.
    }
    child.stdout?.destroy();
    return exited;
  };
  return {
    ended: capture ? closed.then(() => exited) : exited,
    stop,
    stdout: () => Buffer.concat(chunks).toString(),
  };
}

/** Runs one command to its end and returns its captured stdout. Nothing it started survives. */
const execute = (command: Command) =>
  Effect.scoped(
    Effect.gen(function* () {
      const running = yield* Effect.acquireRelease(
        Effect.sync(() => start(command)),
        (started) => Effect.promise(started.stop),
      );
      const ended = yield* Effect.promise(() => running.ended).pipe(
        Effect.timeoutOption(timeoutMs),
      );
      const reason = Option.getOrElse(ended, () => `it took more than ${timeoutMs} ms`);
      if (reason)
        return yield* Effect.fail(new Error(`"${command.argv.join(' ')}" failed: ${reason}`));
      return running.stdout();
    }),
  );

/** A copy of the sources with its own empty HOME and TMPDIR; the old output stays behind. */
async function copySources(directory: string, root: string, recipe: Recipe) {
  const source = join(root, 'source');
  const home = join(root, 'home');
  const tmp = join(root, 'tmp');
  await mkdir(home, { recursive: true });
  await mkdir(tmp, { recursive: true });
  const output = join(directory, recipe.output);
  await cp(directory, source, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (path) => path !== output,
  });
  const env = { PATH: Bun.env.PATH ?? '', ...recipe.env, HOME: home, TMPDIR: tmp };
  return { source, env };
}

function checkToolchain(recipe: Recipe, cwd: string, env: Record<string, string>) {
  return Effect.gen(function* () {
    for (const { run, prints } of recipe.toolchain) {
      const found = yield* execute({ argv: run, cwd, env, capture: true });
      if (!found.split(/\s+/).includes(prints))
        yield* Effect.fail(
          new Error(
            `Wrong toolchain: "${run.join(' ')}" printed "${found.trim()}", the recipe wants ${prints}`,
          ),
        );
    }
  });
}

/** The files below `root`, which must hold nothing but files and directories. */
async function outputFiles(root: string): Promise<Set<string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(
    (cause: unknown) => {
      throw new Error('The steps did not write the output directory', { cause });
    },
  );
  const name = (entry: (typeof entries)[number]) =>
    relative(root, join(entry.parentPath, entry.name));
  const other = entries.find((entry) => !entry.isFile() && !entry.isDirectory());
  if (other) throw new Error(`The output "${name(other)}" is not a regular file`);
  return new Set(entries.filter((entry) => entry.isFile()).map(name));
}

/** The first file, by path, that the two outputs do not share byte for byte. */
async function difference(first: string, second: string): Promise<string | undefined> {
  const [one, two] = await Promise.all([outputFiles(first), outputFiles(second)]);
  for (const path of [...new Set([...one, ...two])].toSorted()) {
    if (!one.has(path) || !two.has(path)) return path;
    const bytes = await Bun.file(join(first, path)).bytes();
    if (Buffer.compare(bytes, await Bun.file(join(second, path)).bytes()) !== 0) return path;
  }
  return undefined;
}

/** Swaps the finished output in by renames, so that it is never half written. */
function replace(built: string, destination: string) {
  const staging = `${destination}.${randomUUID()}`;
  const previous = `${staging}.previous`;
  const swap = async () => {
    await cp(built, staging, { recursive: true });
    const had = await rename(destination, previous).then(
      () => true,
      (error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
        throw error;
      },
    );
    await rename(staging, destination).catch(async (error: unknown) => {
      if (had) await rename(previous, destination);
      throw error;
    });
    await rm(previous, { recursive: true, force: true });
  };
  return Effect.promise(swap).pipe(
    Effect.ensuring(Effect.promise(() => rm(staging, { recursive: true, force: true }))),
    Effect.uninterruptible,
  );
}

/** Builds twice from copies at different paths, and keeps the output only if both agree. */
function compileTwice(directory: string, recipe: Recipe) {
  return Effect.gen(function* () {
    const work = yield* temporary('tinfra-recipe-');
    const first = yield* Effect.promise(() => copySources(directory, join(work, 'a'), recipe));
    yield* checkToolchain(recipe, first.source, first.env);
    // A longer path, so that a path leaking into the output shows.
    const second = yield* Effect.promise(() =>
      copySources(directory, join(work, 'another-copy'), recipe),
    );
    for (const { source, env } of [first, second])
      for (const step of recipe.steps) yield* execute({ argv: step, cwd: source, env });
    const built = join(first.source, recipe.output);
    const differs = yield* Effect.promise(() =>
      difference(built, join(second.source, recipe.output)),
    );
    if (differs !== undefined)
      yield* Effect.fail(
        new Error(
          `The recipe is not reproducible: "${join(recipe.output, differs)}" differs between two builds`,
        ),
      );
    yield* replace(built, join(directory, recipe.output));
  });
}

/** Runs the recipe of the component in `directory`, if it has one. */
export async function compile(directory: string, signal?: AbortSignal): Promise<void> {
  const root = resolve(directory);
  const recipe = await readRecipe(root);
  if (!recipe) return;
  await Effect.runPromise(Effect.scoped(compileTwice(root, recipe)), signal ? { signal } : {});
}
