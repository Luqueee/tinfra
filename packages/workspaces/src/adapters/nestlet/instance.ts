import type { WorkspaceInstance } from '../../core/port';
import { requireCapabilities } from './client';
import type { Machine, Machines, Sdk } from './client';
import type { NestletWorkspace } from './spec';

async function runWorkload(
  machine: Machine,
  { argv, env = {} }: NestletWorkspace,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted();
  const workload = await machine.startWorkload({
    ...(argv?.length ? { argv } : { imageDefault: true }),
    env: Object.entries(env).map(([key, value]) => ({ key, value })),
  });
  if (workload.state === 'failed' || workload.state === 'exited')
    throw new Error(
      `Nestlet workload ${workload.state}: ${workload.failure ?? `exit ${workload.exit?.code}`}`,
    );
}

export async function startMachine(
  { Network }: Sdk,
  machines: Machines,
  spec: NestletWorkspace,
  signal: AbortSignal,
): Promise<WorkspaceInstance> {
  await requireCapabilities(machines);
  signal.throwIfAborted();
  // The machine lives as long as the client is open; there is no lease to renew.
  const machine = await machines.createMachine({
    configuredImageId: spec.imageId,
    network: Network.nat(),
    guestTcpPort: spec.guestTcpPort,
  });
  try {
    await runWorkload(machine, spec, signal);
  } catch (error) {
    await machine.destroy();
    throw error;
  }
  return {
    release: () => machine.destroy(),
    async ready() {
      const { forward } = machine;
      if (!forward) throw new Error('Nestlet published no forward for the workspace');
      return { url: `http://${forward.address}:${forward.port}` };
    },
  };
}
