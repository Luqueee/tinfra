import { randomUUID } from 'node:crypto';
import type { WorkspaceInstance } from '../../core/port';
import { discard } from '../../core/port';
import { openTunnel, remote } from './client';
import { label, removalMs } from './spec';
import type { SshDockerWorkspace } from './spec';

function createArguments(container: string, spec: SshDockerWorkspace): string[] {
  const { image, command = [], port, env = {} } = spec;
  const variables = Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  return [
    'docker',
    'create',
    '--name',
    container,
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

/** Removes a container; one that was never created, or is already gone, counts as removed. */
async function removeContainer(ssh: string, host: string, container: string): Promise<void> {
  try {
    await remote(ssh, host, ['docker', 'rm', '-f', container], AbortSignal.timeout(removalMs));
  } catch (error) {
    // Only older Docker clients fail for a missing container.
    if (!(error instanceof Error && error.message.includes('No such container'))) throw error;
  }
}

export async function start(
  ssh: string,
  host: string,
  spec: SshDockerWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceInstance> {
  signal.throwIfAborted();
  // Named here, so the container can be removed even if ssh never answers.
  const name = `tinfra-${randomUUID()}`;
  const remove = () => removeContainer(ssh, host, name);
  try {
    // Not `run`: a cancelled pull may still leave a stopped, labelled container, never a service.
    await remote(ssh, host, createArguments(name, spec), signal);
    await remote(ssh, host, ['docker', 'start', name], signal);
    const mapping = await remote(ssh, host, ['docker', 'port', name, `${spec.port}/tcp`], signal);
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
      `Failed to start the workspace on "${host}" and to remove container ${name}`,
    );
  }
}
