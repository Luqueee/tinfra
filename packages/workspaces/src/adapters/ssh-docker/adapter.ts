import type { WorkspaceRuntime } from '../../core/port';
import { start } from './instance';
import type { SshDockerOptions, SshDockerWorkspace } from './spec';

/**
 * Runs workspaces as containers on the Docker engine of a host reached over SSH. The container
 * publishes its port on the host's loopback and an SSH tunnel forwards it to a free local port,
 * so the endpoint is a plain loopback URL and nothing is exposed on the network.
 *
 * It needs only the `ssh` command and key-based access that works without prompts: the host is
 * whatever `ssh <host>` resolves, so an alias, user and jump host from your SSH configuration all
 * apply. The user on the host must be able to run `docker`.
 *
 * @param host - What `ssh` takes as a destination, for example `deploy@lab.example` or an alias.
 * @param options - The ssh executable.
 * @returns A runtime for {@link workspaces}.
 */
export function sshDocker(
  host: string,
  options: SshDockerOptions = {},
): WorkspaceRuntime<SshDockerWorkspace> {
  if (host === '' || host.startsWith('-')) throw new Error(`Invalid SSH host "${host}"`);
  const ssh = options.ssh ?? 'ssh';
  return {
    kind: 'ssh-docker',
    async connect() {
      return {
        close: async () => {},
        acquire: (spec, { signal }) => start(ssh, host, spec, signal),
      };
    },
  };
}
