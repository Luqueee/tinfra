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
  buildFailure,
  imageTag,
  validateHostPorts,
} from '../../../../runtime/resources/containers';
import { checked, command } from './adapter';

export interface CliRuntimeOptions {
  readonly binary?: string;
}

async function remove(binary: string, id: string, signal?: AbortSignal): Promise<void> {
  const result = await command(binary, ['rm', '-f', '-v', id], signal);
  if (result.code !== 0 && !result.stderr.includes('No such container')) {
    throw new Error(result.stderr || `Docker exited with code ${result.code}`);
  }
}

function flags(flag: string, entries: Record<string, string> | undefined, join: string): string[] {
  return Object.entries(entries ?? {}).flatMap(([key, value]) => [flag, `${key}${join}${value}`]);
}

function sandboxArguments(spec: ContainerSpec): string[] {
  const args = (spec.volumes ?? []).flatMap((path) => ['-v', path]);
  if (spec.network) args.push(`--network=${spec.network}`);
  for (const capability of spec.capDrop ?? []) args.push('--cap-drop', capability);
  for (const capability of spec.capAdd ?? []) args.push('--cap-add', capability);
  if (spec.stopTimeout !== undefined) args.push('--stop-timeout', String(spec.stopTimeout));
  return args;
}

function runArguments(spec: ContainerSpec, name: string): string[] {
  const args = ['run', '-d', `--pull=${spec.pull ?? 'missing'}`, '--name', name];
  if (spec.autoRemove) args.push('--rm');
  args.push(...flags('--label', spec.labels, '='));
  for (const port of spec.ports)
    args.push('-p', `127.0.0.1:${spec.hostPorts?.[port] ?? ''}:${port}`);
  args.push(...flags('-e', spec.env, '='), ...flags('-v', spec.binds, ':'));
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
    async logs() {
      const result = await command(binary, ['logs', id]);
      if (result.code !== 0)
        throw new Error(result.stderr || `Docker exited with code ${result.code}`);
      return result.stdout + result.stderr;
    },
    async remove({ signal }) {
      await remove(binary, id, signal);
    },
  };
}

async function run(
  binary: string,
  spec: ContainerSpec,
  signal: AbortSignal,
): Promise<RunningContainer> {
  signal.throwIfAborted();
  validateHostPorts(spec);
  const name = `tinfra-${randomUUID()}`;
  try {
    // Let Docker finish creating before cleanup, so abort cannot race daemon-side creation.
    const id = (await checked(binary, runArguments(spec, name))).trim();
    signal.throwIfAborted();
    const ports = await mappedPorts(binary, id, spec.ports, signal);
    signal.throwIfAborted();
    return running(binary, id, ports);
  } catch (error) {
    await remove(binary, name);
    if (signal.aborted) throw signal.reason;
    const ports = Object.values(spec.hostPorts ?? {});
    const detail = ports.length ? ` on host port(s) ${ports.join(', ')}` : '';
    throw new Error(`Docker run failed for image ${spec.image}${detail}`, { cause: error });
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
