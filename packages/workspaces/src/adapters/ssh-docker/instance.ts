import type { WorkspaceInstance } from '../../core/port';
import { discard } from '../../core/port';
import { openTunnel, remote } from './client';
import { label, removalMs } from './spec';
import type { SshDockerWorkspace } from './spec';

function containerArguments({ image, command = [], port, env = {} }: SshDockerWorkspace): string[] {
  const variables = Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  return [
    'docker',
    'run',
    '-d',
    '--rm',
    '--label',
    label,
    '-p',
    `127.0.0.1::${port}`,
    ...variables,
    image,
    ...command,
  ];
}

function remotePort(mapping: string): number {
  const match = /:(\d+)$/.exec(mapping.split('\n')[0] ?? '');
  if (!match?.[1]) throw new Error(`Docker reported an unexpected port mapping "${mapping}"`);
  return Number(match[1]);
}

export async function start(
  ssh: string,
  host: string,
  spec: SshDockerWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceInstance> {
  signal.throwIfAborted();
  const id = await remote(ssh, host, containerArguments(spec), signal);
  const remove = () =>
    remote(ssh, host, ['docker', 'rm', '-f', id], AbortSignal.timeout(removalMs));
  try {
    const mapping = await remote(ssh, host, ['docker', 'port', id, `${spec.port}/tcp`], signal);
    const tunnel = await openTunnel(ssh, host, remotePort(mapping));
    return {
      failed: tunnel.failed,
      ready: async () => ({ url: `http://127.0.0.1:${tunnel.port}` }),
      async release() {
        await tunnel.close();
        await remove();
      },
    };
  } catch (error) {
    throw await discard(
      error,
      remove,
      `Failed to start the workspace on "${host}" and to remove container ${id}`,
    );
  }
}
