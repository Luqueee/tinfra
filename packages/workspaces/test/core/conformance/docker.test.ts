import { docker } from 'tinfra/engines';
import { expect, it, vi } from 'vitest';
import type { WorkspaceRuntime } from '../../../src';
import { runWorkspaceRuntimeConformance } from '../../../src';

/**
 * A second implementation of the runtime port, over a real Docker engine, so it needs Docker.
 * Unlike Nestlet it forwards the port to a loopback address, cannot report a later failure, and
 * starts from an image reference: passing the same suite is what shows the port is not shaped
 * after one runtime. It lives in the tests on purpose; it is not part of the package.
 */
interface DockerWorkspace {
  readonly image: string;
  readonly command: readonly string[];
  readonly port: number;
}

const minute = 60_000;
const containers = docker();
const runtime: WorkspaceRuntime<DockerWorkspace> = {
  kind: 'docker-reference',
  async connect() {
    return {
      close: async () => {},
      async acquire({ image, command, port }, { signal }) {
        signal.throwIfAborted();
        const container = await containers.run(
          { image, command, ports: [port], labels: { 'tinfra.test': 'workspaces-reference' } },
          { signal },
        );
        return {
          ready: async () => ({ url: `http://${container.host}:${container.ports[port]}` }),
          release: () => container.remove({ signal: AbortSignal.timeout(minute) }),
        };
      },
    };
  },
};

const spec: DockerWorkspace = {
  image: 'busybox:1.36',
  command: ['sh', '-c', 'mkdir /www && echo ok > /www/index.html && httpd -f -p 8080 -h /www'],
  port: 8080,
};
for (const check of runWorkspaceRuntimeConformance(runtime, { spec }))
  it(check.name, () => check.run(), minute);

it(
  'serves the HTTP service the endpoint points at',
  async () => {
    const connection = await runtime.connect();
    const instance = await connection.acquire(spec, { signal: AbortSignal.timeout(minute) });
    try {
      const { url } = await instance.ready({ signal: AbortSignal.timeout(minute) });
      await vi.waitFor(
        async () => {
          expect((await fetch(url)).status).toBe(200);
        },
        { timeout: minute, interval: 250 },
      );
    } finally {
      await instance.release();
      await connection.close();
    }
  },
  minute,
);
