import { spawn } from 'node:child_process';
import { Data, Effect } from 'effect';
import { ownerLabel } from '../../../../runtime/resources/containers';
import type { Topology } from '../../../../sources/compose/topology';
import { processLabel } from '../../docker/reaper';

export class ComposeCommandError extends Data.TaggedError('ComposeCommandError')<{
  readonly message: string;
}> {}

export function argumentsFor(
  project: string,
  files: readonly string[],
  action: readonly string[],
): string[] {
  return ['compose', '-p', project, ...files.flatMap((file) => ['-f', file]), ...action];
}

/** What the labels of a stack say; `reaper` is the id it watches, when one runs. */
export interface Marks {
  readonly session: string;
  readonly owner: string;
  readonly reaper: string | undefined;
}

export function override(topology: Topology, { session, owner, reaper }: Marks): string {
  const network = { 'tinfra.session': session, ...(reaper ? { [processLabel]: reaper } : {}) };
  const labels = JSON.stringify({ ...network, [ownerLabel]: owner });
  // JSON is YAML and quotes names and labels safely; the tag replaces pinned host ports.
  const services = Object.values(topology.services).map(
    ({ name, ports }) =>
      `  ${JSON.stringify(name)}:\n    labels: ${labels}\n${ports.length ? `    ports: !override ${JSON.stringify(ports.map(String))}\n` : ''}`,
  );
  return `services:\n${services.join('')}networks:\n  default:\n    labels: ${JSON.stringify(network)}\n`;
}

export function portNumber(value: string, service: string, port: number): string {
  const match = /:(\d+)\s*$/.exec(value);
  if (!match?.[1])
    throw new Error(`Compose service ${service} port ${port}: invalid published address`);
  return match[1];
}

/** The variables that choose the Docker daemon. */
export const daemonKeys = ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG'] as const;

/** The environment of `docker compose`: the Docker of this process, unless the stack sets its own. */
export function composeEnv(topology: Topology) {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...Object.fromEntries(daemonKeys.map((key) => [key, process.env[key]])),
    ...topology.env,
  };
}

export function command(args: readonly string[], topology: Topology) {
  return Effect.tryPromise({
    try: (signal) =>
      new Promise<string>((resolve, reject) => {
        const child = spawn('docker', args, { env: composeEnv(topology), signal });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (data: Buffer) => {
          stdout += data.toString();
        });
        child.stderr.on('data', (data: Buffer) => {
          stderr = (stderr + data.toString()).slice(-8192);
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code === 0) return resolve(stdout);
          const secrets = [
            ...Object.values(topology.env),
            ...Object.values(topology.services).flatMap((service) =>
              Object.values(service.environment),
            ),
          ];
          for (const secret of secrets)
            if (secret) stderr = stderr.replaceAll(secret, '[redacted]');
          reject(
            new Error(
              `docker ${args.filter((arg) => !arg.includes('/')).join(' ')} failed (${code}): ${stderr.split('\n').slice(-12).join('\n')}`,
            ),
          );
        });
      }),
    catch: (error) =>
      new ComposeCommandError({ message: error instanceof Error ? error.message : String(error) }),
  });
}
