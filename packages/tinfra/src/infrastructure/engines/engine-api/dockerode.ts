import { relative, resolve } from 'node:path';
import type { BuildOptions, BuildSpec } from '../../../runtime/resources/containers';
import { buildFailure } from '../../../runtime/resources/containers';
import { contextFiles } from './context';

/** The part of a Docker client that builds an image; Dockerode and Testcontainers' client have it. */
export interface BuildClient {
  buildImage(
    context: { readonly context: string; readonly src: string[] },
    options: object,
  ): Promise<NodeJS.ReadableStream>;
}

/** The `stream` text and the `error` of one JSON line a build prints. */
function parse(line: string): { readonly text?: string; readonly error?: string } {
  const value: unknown = JSON.parse(line);
  if (typeof value !== 'object' || value === null) return {};
  return {
    ...('stream' in value && typeof value.stream === 'string' ? { text: value.stream } : {}),
    ...('error' in value && typeof value.error === 'string' ? { error: value.error } : {}),
  };
}

/** Reads what a build prints, reporting each line of its `stream` text as it arrives. */
async function follow(
  stream: NodeJS.ReadableStream,
  onProgress: ((line: string) => void) | undefined,
): Promise<{ readonly text: string; readonly error?: string }> {
  let text = '';
  let error: string | undefined;
  let pending = '';
  const take = (line: string) => {
    if (line === '') return;
    const parsed = parse(line);
    text += parsed.text ?? '';
    error = parsed.error ?? error;
    for (const row of (parsed.text ?? '').split('\n')) if (row.trim() !== '') onProgress?.(row);
  };
  for await (const chunk of stream) {
    const lines = (pending + Buffer.from(chunk).toString()).split('\n');
    pending = lines.pop() ?? '';
    lines.forEach(take);
  }
  take(pending);
  return error === undefined ? { text } : { text, error };
}

function dockerfileIn(spec: BuildSpec): string | undefined {
  if (spec.dockerfile === undefined) return undefined;
  const inside = relative(spec.context, resolve(spec.context, spec.dockerfile));
  if (inside.startsWith('..'))
    throw new Error(`The Dockerfile ${spec.dockerfile} is outside the build context`);
  return inside;
}

/**
 * Builds a context under `tag` through the Docker API: sends the files `.dockerignore` keeps and
 * rejects with the end of the builder's output when the build fails.
 *
 * @param client - A Docker client.
 * @param spec - The build; `context` is absolute.
 * @param tag - The reference to build.
 * @param options - Cancellation and the progress callback.
 */
export async function buildWithClient(
  client: BuildClient,
  spec: BuildSpec,
  tag: string,
  options: BuildOptions,
): Promise<void> {
  const { signal, onProgress } = options;
  signal.throwIfAborted();
  const dockerfile = dockerfileIn(spec);
  const stream = await client.buildImage(
    { context: spec.context, src: await contextFiles(spec.context) },
    {
      t: tag,
      ...(dockerfile === undefined ? {} : { dockerfile }),
      ...(spec.target === undefined ? {} : { target: spec.target }),
      ...(spec.args === undefined ? {} : { buildargs: { ...spec.args } }),
      // The classic builder keeps the container of a failed step unless told to remove it.
      forcerm: true,
      abortSignal: signal,
    },
  );
  const { text, error } = await follow(stream, onProgress);
  signal.throwIfAborted();
  if (error !== undefined) throw buildFailure(tag, `${text}\n${error}`);
}
