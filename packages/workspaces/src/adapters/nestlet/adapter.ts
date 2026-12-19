import type { NestletClientOptions } from 'nestlet';
import type { WorkspaceRuntime } from '../../core/port';
import { loadSdk, resolveOptions } from './client';
import { startMachine } from './instance';
import type { NestletWorkspace } from './spec';

/**
 * Runs workspaces in Nestlet microVMs, as machines of its TypeScript client.
 *
 * Install `nestlet` 0.3.0 next to Tinfra; it is loaded only when a workspace starts. The host
 * must serve machines (its `system` configuration) and offer the `nat` and `tcp_forward`
 * capabilities; otherwise starting a workspace fails with {@link NestletCapabilityError}.
 *
 * @param source - A Nestlet host to launch or the socket of one that is already running, or
 * the path of a JSON file holding the host's `executable`, `assets`, `backend`, `images` and
 * `system`; the file is read when the first workspace starts, not when the project loads.
 * @returns A runtime for {@link workspaces}.
 */
export function nestlet(source: NestletClientOptions | string): WorkspaceRuntime<NestletWorkspace> {
  return {
    kind: 'nestlet',
    async connect() {
      const sdk = await loadSdk();
      const client = sdk.createNestletClient(await resolveOptions(source));
      return {
        // Closing the client destroys any machine it still owns.
        close: () => client.close(),
        acquire: (spec, { signal }) => startMachine(sdk, client.machines, spec, signal),
      };
    },
  };
}
