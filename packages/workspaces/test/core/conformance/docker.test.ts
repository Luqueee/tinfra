import { tinfra } from 'tinfra';
import { docker } from 'tinfra/engines';
import { expect, it, vi } from 'vitest';
import type { WorkspaceRuntime } from '../../../src';
import { runWorkspaceRuntimeConformance, workspaces } from '../../../src';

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
/** The reference runtime, noting in `calls`, in order, what it completed. */
function dockerRuntime(calls?: string[]): WorkspaceRuntime<DockerWorkspace> {
  return {
    kind: 'docker-reference',
    async connect() {
      calls?.push('connect');
      return {
        async close() {
          calls?.push('close');
        },
        async acquire({ image, command, port }, { signal }) {
          signal.throwIfAborted();
          const container = await containers.run(
            {
              image,
              command,
              ports: [port],
              labels: { 'tinfra.test': 'workspaces-reference' },
              // httpd runs as PID 1 and ignores TERM, so any grace would only be waited out.
              stopTimeoutMs: 0,
            },
            { signal },
          );
          calls?.push('acquire');
          return {
            ready: async () => ({ url: `http://${container.host}:${container.ports[port]}` }),
            async release() {
              await container.remove({ signal: AbortSignal.timeout(minute) });
              calls?.push('release');
            },
          };
        },
      };
    },
  };
}
const runtime = dockerRuntime();

const page = (text: string): DockerWorkspace => ({
  image: 'busybox:1.36',
  command: ['sh', '-c', `mkdir /www && echo ${text} > /www/index.html && httpd -f -p 8080 -h /www`],
  port: 8080,
});
const spec = page('ok');

const read = async (url: string) =>
  (await (await fetch(url, { signal: AbortSignal.timeout(5000) })).text()).trim();

it(
  'serves two workspaces over one runtime connection, closed after both are released',
  async () => {
    const calls: string[] = [];
    const sandbox = workspaces(dockerRuntime(calls));
    const project = tinfra.bind('uno', sandbox(page('uno'))).bind('dos', sandbox(page('dos')));
    const urls = await project.run({ needs: [] }, async (_, { get }) => {
      const uno = await get('uno');
      expect(await read(uno.url)).toBe('uno');
      const dos = await get('dos');
      expect([await read(uno.url), await read(dos.url)]).toEqual(['uno', 'dos']);
      expect(calls).toEqual(['connect', 'acquire', 'acquire']);
      return [uno.url, dos.url];
    });
    expect(calls).toEqual(['connect', 'acquire', 'acquire', 'release', 'release', 'close']);
    await Promise.all(urls.map((url) => expect(read(url)).rejects.toThrow()));
  },
  minute,
);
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
