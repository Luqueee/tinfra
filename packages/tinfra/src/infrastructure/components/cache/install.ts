import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect } from 'effect';
import { componentError } from '../errors';
import { unpack } from '../format/archive';
import { fetchArtifact, stageInput } from '../format/fetch';
import { digest } from '../format/identity';
import { checkScripts } from '../format/imports';
import type { Limits } from '../format/paths';
import { attempt, fail, settled } from '../format/run';
import { serialize } from '../format/schemas';
import type { PackedDescriptor } from '../format/schemas';
import { checkFiles } from '../format/tree';
import type { ComponentEvent, ComponentSourceContext } from '../model';
import { entryPath, stagingPath, statusOf } from './store';
import type { Trusted } from './trusted';

export type Extra = Pick<ComponentEvent, 'file' | 'bytes'>;

export interface Installation {
  readonly root: string;
  readonly trusted: Trusted;
  readonly context: ComponentSourceContext;
  readonly limits: Limits;
  readonly emit: (type: ComponentEvent['type'], extra?: Extra) => void;
}

const inputConcurrency = 4;

function collector() {
  const chunks: Uint8Array[] = [];
  return { chunks, sink: async (chunk: Uint8Array) => void chunks.push(chunk) };
}

function storeFailure(component: string) {
  return { code: 'store_unavailable', reason: 'Cannot write to the store', component } as const;
}

function fillInputs(
  { trusted, context, emit }: Installation,
  inputs: Extract<Trusted, { kind: 'inputs' }>,
  directory: string,
) {
  const component = inputs.declared;
  return Effect.forEach(
    inputs.locked.inputs,
    (input) =>
      settled(storeFailure(trusted.id), (signal) => {
        emit('fetching', { file: input.from, bytes: input.size });
        return stageInput(context, { component, input, directory }, signal);
      }),
    { concurrency: inputConcurrency, discard: true },
  );
}

/** The archive bytes, checked against the descriptor. */
function download(installation: Installation, descriptor: PackedDescriptor) {
  const { trusted, context, limits, emit } = installation;
  const { file, size, sha256 } = descriptor.archive;
  const details = { component: trusted.id, file };
  return Effect.gen(function* () {
    if (size > limits.archiveBytes)
      return yield* fail('limit_exceeded', 'Component archive is too large', details);
    const exceeded = () =>
      componentError('archive_invalid', 'Archive does not match its descriptor', details);
    const { chunks, sink } = collector();
    yield* settled({ ...storeFailure(trusted.id), file }, (signal) => {
      emit('fetching', { file, bytes: size });
      const bound = { bytes: size, exceeded };
      return fetchArtifact(context, { component: trusted, from: file, bound, sink }, signal);
    });
    const bytes = Buffer.concat(chunks);
    if (bytes.length !== size || digest(bytes) !== sha256) return yield* Effect.fail(exceeded());
    return bytes;
  });
}

async function writeFiles(
  files: ReadonlyMap<string, Uint8Array>,
  directory: string,
  signal: AbortSignal,
) {
  for (const [path, content] of files) {
    signal.throwIfAborted();
    const target = join(directory, 'files', path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { flag: 'wx' });
  }
}

function fillArchive(installation: Installation, descriptor: PackedDescriptor, directory: string) {
  return Effect.gen(function* () {
    const bytes = yield* download(installation, descriptor);
    const { files } = yield* unpack(descriptor, bytes, installation.limits);
    yield* settled(storeFailure(installation.trusted.id), (signal) =>
      writeFiles(files, directory, signal),
    );
  });
}

/** Renames the staged tree into place; an entry already there is moved aside, never edited. */
async function publish(root: string, identity: string, staging: string) {
  const target = entryPath(root, identity);
  const previous = join(stagingPath(root), `${identity}-${randomUUID()}`);
  const replacing = (await statusOf(target)) !== undefined;
  if (replacing) await rename(target, previous);
  try {
    await rename(staging, target);
  } catch (error) {
    if (replacing) await rename(previous, target);
    throw error;
  }
  await rm(previous, { recursive: true, force: true });
}

/** Stages, verifies and publishes one entry. The caller holds its exclusive lock. */
export function install(installation: Installation) {
  const { root, trusted, emit } = installation;
  const { manifest, id } = trusted;
  const failure = storeFailure(id);
  const staging = join(stagingPath(root), `${manifest.identity}-${randomUUID()}`);
  const remove = Effect.promise(() => rm(staging, { recursive: true, force: true }));
  return Effect.gen(function* () {
    yield* attempt(failure, () => mkdir(join(staging, 'files'), { recursive: true, mode: 0o700 }));
    yield* trusted.kind === 'inputs'
      ? fillInputs(installation, trusted, staging)
      : fillArchive(installation, trusted.descriptor, staging);
    yield* settled(failure, async () => {
      await writeFile(join(staging, 'manifest.json'), serialize(manifest), { flag: 'wx' });
      await checkFiles(staging, manifest);
    });
    yield* checkScripts(staging, manifest);
    yield* Effect.uninterruptible(
      attempt(failure, () => publish(root, manifest.identity, staging)),
    );
    emit('installed');
  }).pipe(Effect.ensuring(remove));
}
