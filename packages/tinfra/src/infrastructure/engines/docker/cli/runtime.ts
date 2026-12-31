import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type {
  BuildOptions,
  BuildSpec,
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../../../../runtime/resources/containers';
import {
  bindString,
  buildFailure,
  failStart,
  imageTag,
  inspectedState,
  splitMounts,
  stopAndRemove,
  stopSeconds,
  untilGone,
  validateHostPorts,
} from '../../../../runtime/resources/containers';
import { checked, command, neverLaunched } from './adapter';

export interface CliRuntimeOptions {
  readonly binary?: string;
}

const missing = /no such (container|object)/i;

function refused({ code, stderr }: { readonly code: number; readonly stderr: string }) {
  return new Error(stderr || `Docker exited with code ${code}`);
}

async function exists(binary: string, id: string): Promise<boolean> {
  const result = await command(binary, ['container', 'inspect', '--format', '{{.Id}}', id]);
  if (result.code !== 0 && !missing.test(result.stderr)) throw refused(result);
  return result.code === 0;
}

/** Kills and removes; resolves once the container is gone, also when someone else removes it. */
async function remove(binary: string, id: string, signal?: AbortSignal): Promise<void> {
  const result = await command(binary, ['rm', '-f', '-v', id], signal);
  if (result.code === 0 || missing.test(result.stderr)) return;
  if (!result.stderr.includes('is already in progress')) throw refused(result);
  await untilGone(() => exists(binary, id), refused(result));
}

async function stop(binary: string, id: string, seconds: number, signal: AbortSignal) {
  const result = await command(binary, ['stop', '-t', String(seconds), id], signal);
  if (result.code !== 0 && !missing.test(result.stderr)) throw refused(result);
}

async function inspect(binary: string, id: string, signal: AbortSignal) {
  const args = ['container', 'inspect', '--format', '{{json .State}}', id];
  const result = await command(binary, args, signal);
  if (result.code === 0) return inspectedState(JSON.parse(result.stdout));
  if (missing.test(result.stderr)) return { running: false };
  throw refused(result);
}

/** The last start of the container, by the engine's clock, the one that stamps the log lines. */
async function sinceStarted(binary: string, id: string): Promise<string[]> {
  const args = ['container', 'inspect', '--format', '{{.State.StartedAt}}', id];
  const result = await command(binary, args);
  if (result.code !== 0) throw refused(result);
  return ['--since', result.stdout.trim()];
}

async function logs(binary: string, id: string, sinceStart = false) {
  const since = sinceStart ? await sinceStarted(binary, id) : [];
  const result = await command(binary, ['logs', ...since, id]);
  if (result.code !== 0) throw new Error(result.stderr || `Docker exited with code ${result.code}`);
  return result.stdout + result.stderr;
}

function flags(flag: string, entries: Record<string, string> | undefined, join: string): string[] {
  return Object.entries(entries ?? {}).flatMap(([key, value]) => [flag, `${key}${join}${value}`]);
}

function sandboxArguments(spec: ContainerSpec): string[] {
  const { binds, volumes } = splitMounts(spec);
  const args = [...binds.map(bindString), ...volumes].flatMap((mount) => ['-v', mount]);
  if (spec.network) args.push(`--network=${spec.network}`);
  for (const capability of spec.capDrop ?? []) args.push('--cap-drop', capability);
  for (const capability of spec.capAdd ?? []) args.push('--cap-add', capability);
  args.push('--stop-timeout', String(stopSeconds(spec.stopTimeoutMs)));
  return args;
}

function runArguments(spec: ContainerSpec, name: string): string[] {
  const args = ['run', '-d', `--pull=${spec.pull ?? 'missing'}`, '--name', name];
  if (spec.autoRemove) args.push('--rm');
  args.push(...flags('--label', spec.labels, '='));
  for (const port of spec.ports)
    args.push('-p', `127.0.0.1:${spec.hostPorts?.[port] ?? ''}:${port}`);
  args.push(...flags('-e', spec.env, '='));
  args.push(...sandboxArguments(spec));
  args.push(spec.image, ...(spec.command ?? []));
  return args;
}

async function mappedPorts(
  binary: string,
  id: string,
  ports: readonly number[],
  signal: AbortSignal,
): Promise<Record<number, number>> {
  const mapped: Record<number, number> = {};
  for (const port of ports) {
    const output = await checked(binary, ['port', id, `${port}/tcp`], signal);
    const match = /:(\d+)\s*$/.exec(output.trim());
    if (!match) throw new Error(`Invalid Docker port mapping: ${output}`);
    mapped[port] = Number(match[1]);
  }
  return mapped;
}

function running(
  binary: string,
  id: string,
  ports: Readonly<Record<number, number>>,
  seconds: number,
): RunningContainer {
  return {
    id,
    host: '127.0.0.1',
    ports,
    async exec(args, { signal }) {
      const result = await command(binary, ['exec', id, ...args], signal);
      if (result.code === 125 && /^(Error response from daemon:|docker:)/.test(result.stderr)) {
        throw new Error(result.stderr || `Docker exited with code ${result.code}`);
      }
      return { exitCode: result.code, stdout: result.stdout };
    },
    logs: (options) => logs(binary, id, options?.sinceStart),
    inspect: ({ signal }) => inspect(binary, id, signal),
    remove: ({ signal }) =>
      stopAndRemove(
        {
          stop: (cancel) => stop(binary, id, seconds, cancel),
          remove: () => remove(binary, id),
        },
        signal,
      ),
  };
}

function runFailure(spec: ContainerSpec, cause: unknown): Error {
  const ports = Object.values(spec.hostPorts ?? {});
  const detail = ports.length ? ` on host port(s) ${ports.join(', ')}` : '';
  return new Error(`Docker run failed for image ${spec.image}${detail}`, { cause });
}

async function run(
  binary: string,
  spec: ContainerSpec,
  signal: AbortSignal,
): Promise<RunningContainer> {
  signal.throwIfAborted();
  validateHostPorts(spec);
  const seconds = stopSeconds(spec.stopTimeoutMs);
  const name = `tinfra-${randomUUID()}`;
  let created = false;
  try {
    // Let Docker finish creating before cleanup, so abort cannot race daemon-side creation.
    const id = (await checked(binary, runArguments(spec, name))).trim();
    created = true;
    signal.throwIfAborted();
    const ports = await mappedPorts(binary, id, spec.ports, signal);
    signal.throwIfAborted();
    return running(binary, id, ports, seconds);
  } catch (error) {
    // A client that never ran created nothing: nothing to remove, nor to add to its error.
    if (!created && neverLaunched(error)) throw error;
    return failStart(signal.aborted ? signal.reason : runFailure(spec, error), () =>
      remove(binary, name),
    );
  }
}

async function build(binary: string, spec: BuildSpec, options: BuildOptions): Promise<string> {
  const { signal, onProgress } = options;
  signal.throwIfAborted();
  const context = resolve(spec.context);
  const tag = imageTag({ ...spec, context });
  const args = ['build', '--progress=plain', '-t', tag];
  if (spec.dockerfile !== undefined) args.push('-f', resolve(context, spec.dockerfile));
  if (spec.target !== undefined) args.push('--target', spec.target);
  args.push(...flags('--build-arg', spec.args, '='), context);
  const result = await command(binary, args, signal, onProgress);
  if (signal.aborted) throw signal.reason;
  if (result.code !== 0) throw buildFailure(tag, `${result.stdout}\n${result.stderr}`);
  return tag;
}

export function createCliRuntime(options: CliRuntimeOptions = {}): ContainerRuntime {
  const binary = options.binary ?? 'docker';
  return {
    run: (spec, { signal }) => run(binary, spec, signal),
    build: (spec, how) => build(binary, spec, how),
    async list(key) {
      const output = await checked(binary, [
        'ps',
        '-a',
        '--filter',
        `label=${key}`,
        '--format',
        `{{.ID}}\t{{.Label "${key}"}}`,
        '--no-trunc',
      ]);
      return output
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [id = '', ...value] = line.split('\t');
          return { id, value: value.join('\t') };
        });
    },
    async removeAll(ids, { signal }) {
      await Promise.all(ids.map((id) => remove(binary, id, signal)));
    },
    async listByLabel(label) {
      const output = await checked(binary, [
        'ps',
        '-a',
        '--filter',
        `label=${label.key}=${label.value}`,
        '--format',
        '{{.ID}}',
        '--no-trunc',
      ]);
      return output.split('\n').filter(Boolean);
    },
  };
}
