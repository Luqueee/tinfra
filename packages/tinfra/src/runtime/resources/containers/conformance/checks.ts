import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type {
  ContainerConformanceCheck,
  ContainerRuntime,
  ContainerSpec,
  RunningContainer,
} from '../model';

export function abortCheck(runtime: ContainerRuntime, image: string): ContainerConformanceCheck {
  return {
    name: 'aborted run leaves no labeled container',
    async run() {
      const label = { key: 'tinfra.conformance', value: randomUUID() };
      const controller = new AbortController();
      const pending = runtime.run(
        { image, labels: { [label.key]: label.value }, ports: [], command: ['sleep', '60'] },
        { signal: controller.signal },
      );
      controller.abort(new Error('conformance abort'));
      let succeeded = false;
      try {
        const container = await pending;
        succeeded = true;
        await container.remove({ signal: new AbortController().signal });
      } catch {
        /* expected cancellation */
      }
      if (succeeded) throw new Error('Aborted run resolved');
      if ((await runtime.listByLabel(label)).length !== 0)
        throw new Error('Aborted run leaked a labeled container');
    },
  };
}

export function neverPullCheck(runtime: ContainerRuntime): ContainerConformanceCheck {
  return {
    name: 'never pull rejects missing image',
    async run() {
      const image = `tinfra-missing:${randomUUID()}`;
      let error: unknown;
      try {
        const container = await runtime.run(
          { image, pull: 'never', ports: [], labels: {} },
          { signal: new AbortController().signal },
        );
        await container.remove({ signal: new AbortController().signal });
      } catch (cause) {
        error = cause;
      }
      if (!(error instanceof Error) || !error.message.includes(image))
        throw new Error(`Expected missing image ${image} in error`);
    },
  };
}

async function withRunning(
  runtime: ContainerRuntime,
  spec: ContainerSpec,
  use: (container: RunningContainer, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const signal = new AbortController().signal;
  const container = await runtime.run(spec, { signal });
  try {
    await use(container, signal);
  } finally {
    await container.remove({ signal });
  }
}

/** A cap-less, volume-less container that stays up; each option under test is added to it. */
function sleeping(image: string, options: Partial<ContainerSpec>): ContainerSpec {
  const stubborn = { command: ['sleep', '60'], stopTimeoutMs: 0 };
  return { image, labels: {}, ports: [], ...stubborn, ...options };
}

function expectedCapabilities(effective: string): boolean {
  // NET_BIND_SERVICE is bit 10: the only capability left after dropping ALL and adding it.
  return /^CapEff:\s*0*400$/m.test(effective);
}

/**
 * Observes `mounts`, `capDrop` and `capAdd` from inside the container, because a runtime
 * that ignores them still starts the container.
 */
export function hostOptionsCheck(runtime: ContainerRuntime, image: string) {
  return {
    name: 'binds, anonymous volumes and capabilities',
    async run() {
      const dir = await mkdtemp(join(tmpdir(), 'tinfra-conformance-'));
      try {
        const content = randomUUID();
        const seed = join(dir, 'seed');
        await writeFile(seed, content);
        const spec = sleeping(image, {
          mounts: [
            { type: 'bind', source: seed, target: '/mnt/seed', readOnly: true },
            { type: 'bind', source: seed, target: '/mnt/again' },
            { type: 'volume', target: '/vol' },
          ],
          capDrop: ['ALL'],
          capAdd: ['NET_BIND_SERVICE'],
        });
        await withRunning(runtime, spec, async (container, signal) => {
          const run = (command: string[]) => container.exec(command, { signal });
          if ((await run(['cat', '/mnt/seed'])).stdout !== content)
            throw new Error('A bind did not show the host file');
          if ((await run(['cat', '/mnt/again'])).stdout !== content)
            throw new Error('A second bind of the same source did not show the host file');
          if ((await run(['sh', '-c', 'echo changed > /mnt/seed'])).exitCode === 0)
            throw new Error('A read-only bind was writable');
          if ((await run(['cat', '/mnt/seed'])).stdout !== content)
            throw new Error('A read-only bind was changed');
          if ((await run(['grep', ' /vol ', '/proc/mounts'])).exitCode !== 0)
            throw new Error('An anonymous volume was not mounted');
          const effective = (await run(['grep', 'CapEff', '/proc/self/status'])).stdout;
          if (!expectedCapabilities(effective))
            throw new Error(`Expected only NET_BIND_SERVICE, got ${effective.trim()}`);
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  } satisfies ContainerConformanceCheck;
}

function freeHostPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') return reject(new Error('No port'));
      server.close(() => resolve(address.port));
    });
  });
}

/** Whether the server on `port` is the container's: it serves the token only that run wrote. */
async function serves(host: string, port: number, token: string): Promise<boolean> {
  try {
    const response = await fetch(`http://${host}:${port}/token`, {
      signal: AbortSignal.timeout(1000),
    });
    return (await response.text()).trim() === token;
  } catch {
    return false;
  }
}

// Another process may take the free port between the probe and the container; only the token proves it.
async function servesWithin(host: string, port: number, token: string, ms: number) {
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(100))
    if (await serves(host, port, token)) return true;
  return false;
}

/** A runtime must refuse ports on the host network before it creates anything. */
async function rejectsPublishedPorts(runtime: ContainerRuntime, image: string): Promise<void> {
  const label = { key: 'tinfra.conformance', value: randomUUID() };
  const signal = new AbortController().signal;
  const spec = sleeping(image, {
    network: 'host',
    ports: [8080],
    labels: { [label.key]: label.value },
  });
  try {
    await (await runtime.run(spec, { signal })).remove({ signal });
  } catch {
    if ((await runtime.listByLabel(label)).length !== 0)
      throw new Error('Refusing ports on the host network left a container');
    return;
  }
  throw new Error('Ports on the host network were accepted');
}

/** The host network is observed from outside: a server in the container answers on a host port. */
export function hostNetworkCheck(runtime: ContainerRuntime, image: string) {
  return {
    name: 'host network',
    async run() {
      await rejectsPublishedPorts(runtime, image);
      const port = await freeHostPort();
      const token = randomUUID();
      const spec = sleeping(image, {
        network: 'host',
        command: [
          'sh',
          '-c',
          `mkdir -p /tmp/tinfra-www && echo ${token} > /tmp/tinfra-www/token && exec httpd -f -p ${port} -h /tmp/tinfra-www`,
        ],
      });
      await withRunning(runtime, spec, async (container) => {
        if (Object.keys(container.ports).length !== 0)
          throw new Error('The host network published ports');
        if (!(await servesWithin(container.host, port, token, 10_000)))
          throw new Error(
            `Nothing answered on host port ${port}: the container was not on the host network`,
          );
      });
    },
  } satisfies ContainerConformanceCheck;
}
