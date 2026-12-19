import type { WorkspaceRuntime } from '../../core/port';
import { loadSdk, removeSandbox } from './client';
import { start } from './instance';
import type { Remove } from './instance';
import type { MicrosandboxOptions, MicrosandboxWorkspace } from './spec';

/**
 * Runs workspaces as Microsandbox microVMs on this machine. The microVM boots an existing OCI
 * image and maps its port to a free host loopback port, so the endpoint is a plain loopback URL
 * and nothing is exposed on the network. There is no fallback to Docker or a local process.
 *
 * Install `microsandbox` 0.8.7 next to Tinfra; it is loaded only when a workspace starts. The
 * host needs hardware virtualization (`/dev/kvm` on Linux). Every microVM is named with the
 * `tinfra-` prefix, so any a crash leaves behind can be found.
 *
 * @param options - Removal timeout.
 * @returns A runtime for {@link workspaces}.
 */
export function microsandbox(
  options: MicrosandboxOptions = {},
): WorkspaceRuntime<MicrosandboxWorkspace> {
  const { removalTimeoutMs = 30_000 } = options;
  return {
    kind: 'microsandbox',
    async connect() {
      const sdk = await loadSdk();
      const remove: Remove = (name) => removeSandbox(sdk, name, removalTimeoutMs);
      return {
        close: async () => {},
        acquire: (spec, { signal }) => start(sdk, remove, spec, signal),
      };
    },
  };
}
