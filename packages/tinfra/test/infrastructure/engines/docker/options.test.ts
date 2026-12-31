import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { createApiRuntime } from '../../../../src/infrastructure/engines/docker/api';
import { createCliRuntime } from '../../../../src/infrastructure/engines/docker/cli';
import { testcontainers } from '../../../../src/infrastructure/engines/testcontainers';
import { runContainerConformance } from '../../../../src/runtime/resources/containers';
import type { ContainerRuntime } from '../../../../src/runtime/resources/containers';
import { withSession } from '../../../../src/runtime/execution';
import { container } from '../../../../src/runtime/resources/providers';

/**
 * Needs a Docker engine on Linux. Every port is chosen by the test and no fixed port is used, so
 * it can run beside anything else on the machine.
 */
const image = 'busybox:1.36';
const minute = 60_000;
const run = promisify(execFile);

async function restart(id: string): Promise<void> {
  await run('docker', ['restart', '-t', '0', id]);
}

/** A runtime that remembers the ids it started, to inspect them from outside. */
function recording(runtime: ContainerRuntime): { runtime: ContainerRuntime; ids: string[] } {
  const ids: string[] = [];
  return {
    ids,
    runtime: {
      ...runtime,
      async run(spec, options) {
        const started = await runtime.run(spec, options);
        ids.push(started.id);
        return started;
      },
    },
  };
}

/** One field of `docker inspect`, through a Go template. */
async function inspect(id: string, template: string): Promise<string> {
  const { stdout } = await run('docker', ['inspect', '--format', template, id]);
  return stdout.trim();
}

function freePort(): Promise<number> {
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

const engines = [
  ['Docker API', () => createApiRuntime()],
  ['Docker CLI', () => createCliRuntime()],
  ['Testcontainers', () => testcontainers()],
] as const;

describe.each(engines)('container host options on the %s engine', (_name, create) => {
  it(
    'applies binds, anonymous volumes, capabilities and stop timeout, and leaves nothing behind',
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'tinfra-host-options-'));
      try {
        await writeFile(join(dir, 'seed'), 'seeded');
        const { runtime, ids } = recording(create());
        let volume = '';
        await withSession(
          {
            app: container({
              image,
              // Exits on the stop signal, so its removal does not wait out the grace.
              command: ['sh', '-c', 'trap "exit 0" TERM; while :; do sleep 0.1; done'],
              mounts: [
                { type: 'bind', source: join(dir, 'seed'), target: '/mnt/seed', readOnly: true },
                { type: 'volume', target: '/vol' },
              ],
              capDrop: ['ALL'],
              capAdd: ['NET_BIND_SERVICE'],
              stopTimeoutMs: 7_000,
              ready: { type: 'exec', command: ['true'], timeoutMs: minute },
            }),
          },
          async () => {
            const [id = ''] = ids;
            // The CLI stores capability names with their CAP_ prefix, the API as given.
            const added = await inspect(id, '{{json .HostConfig.CapAdd}}');
            expect(added.replaceAll('CAP_', '')).toBe('["NET_BIND_SERVICE"]');
            expect(await inspect(id, '{{json .HostConfig.CapDrop}}')).toBe('["ALL"]');
            expect(await inspect(id, '{{.HostConfig.NetworkMode}}')).not.toBe('host');
            expect(await inspect(id, '{{.Config.StopTimeout}}')).toBe('7');
            const mounts = await inspect(
              id,
              '{{range .Mounts}}{{.Destination}} {{.RW}} {{.Name}};{{end}}',
            );
            expect(mounts).toContain('/mnt/seed false ');
            const anonymous = /\/vol true ([^;]+);/.exec(mounts);
            expect(anonymous).not.toBeNull();
            volume = anonymous?.[1] ?? '';
            const read = await run('docker', ['exec', id, 'cat', '/mnt/seed']);
            expect(read.stdout).toBe('seeded');
            await expect(run('docker', ['exec', id, 'touch', '/mnt/seed'])).rejects.toThrow();
            // CapEff holds only the one added capability: NET_BIND_SERVICE is bit 10.
            const caps = await run('docker', ['exec', id, 'grep', 'CapEff', '/proc/self/status']);
            expect(caps.stdout.trim()).toMatch(/0*400$/);
          },
          { capabilities: { containers: runtime } },
        );
        expect(volume).not.toBe('');
        await expect(inspect(ids[0] ?? '', '{{.Id}}')).rejects.toThrow();
        await expect(run('docker', ['volume', 'inspect', volume])).rejects.toThrow();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    minute,
  );

  it(
    'runs on the host network and reports the port it listens on',
    async () => {
      const port = await freePort();
      const { runtime, ids } = recording(create());
      await withSession(
        {
          web: container({
            image,
            network: 'host',
            endpoints: { url: { protocol: 'http', port } },
            // `httpd` as the first process ignores the stop signal, and it holds nothing.
            stopTimeoutMs: 0,
            command: [
              'sh',
              '-c',
              `mkdir /www && echo hi > /www/index.html && httpd -f -p ${port} -h /www`,
            ],
            ready: { type: 'http', path: '/index.html', timeoutMs: minute },
          }),
        },
        async (session) => {
          expect(session.outputs.web?.url).toBe(`http://127.0.0.1:${port}`);
          const response = await fetch(`${session.outputs.web?.url}/index.html`);
          expect(await response.text()).toBe('hi\n');
          expect(await inspect(ids[0] ?? '', '{{.HostConfig.NetworkMode}}')).toBe('host');
        },
        { capabilities: { containers: runtime } },
      );
      await expect(inspect(ids[0] ?? '', '{{.Id}}')).rejects.toThrow();
    },
    minute,
  );
});

describe.each(engines)('container conformance on the %s engine', (_name, create) => {
  const runtime = create();
  for (const check of runContainerConformance(runtime, { image, restart }))
    it(check.name, () => check.run(), minute);
});
