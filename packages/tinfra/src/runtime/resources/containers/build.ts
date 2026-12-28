import { createHash } from 'node:crypto';

/** Where an image comes from when the project builds it instead of pulling it. */
export interface BuildSpec {
  /** Directory sent to the builder; the Dockerfile and what it copies are inside it. */
  readonly context: string;
  /** Dockerfile path, relative to `context`; defaults to `Dockerfile`. */
  readonly dockerfile?: string;
  /** Stage of a multi-stage Dockerfile to build; defaults to the last one. */
  readonly target?: string;
  /** Build arguments (`ARG`). */
  readonly args?: Readonly<Record<string, string>>;
}

/** How a build runs. */
export interface BuildOptions {
  /** Cancels the build. */
  readonly signal: AbortSignal;
  /** Called with each line the builder prints while it works (steps, output of commands). */
  readonly onProgress?: (line: string) => void;
}

/**
 * The image reference for a build: the same options give the same reference, so the builder's
 * layer cache applies from one session to the next.
 *
 * @param spec - The build; `context` should be an absolute path, so the reference does not depend on where Tinfra runs.
 * @returns A local reference such as `tinfra-build:3f2a9c0e1b7d4a58`.
 */
export function imageTag(spec: BuildSpec): string {
  const args = Object.entries(spec.args ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .toSorted();
  const key = JSON.stringify([spec.context, spec.dockerfile ?? null, spec.target ?? null, args]);
  return `tinfra-build:${createHash('sha256').update(key).digest('hex').slice(0, 16)}`;
}

/**
 * The error of a failed build, with the end of the builder's output, which is where the failing
 * step is.
 *
 * @param tag - The reference that was being built.
 * @param output - What the builder printed.
 * @param cause - The underlying error, if there is one.
 */
export function buildFailure(tag: string, output: string, cause?: unknown): Error {
  const tail = output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .slice(-20)
    .join('\n');
  return new Error(`Docker build failed for ${tag}\n${tail}`, cause === undefined ? {} : { cause });
}
