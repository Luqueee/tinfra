import { describe, expect, it } from 'vitest';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import { withSession } from '../../../../src/runtime/execution';
import { container, external } from '../../../../src/runtime/resources/providers';
import { ref, template } from '../../../../src/runtime/resources';
import type { Environment } from '../../../../src/runtime/resources';

/** A runtime that publishes every container on loopback and records what it was asked to run. */
function fake() {
  const specs: ContainerSpec[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      return {
        id: `c${specs.length}`,
        host: '127.0.0.1',
        ports: { 80: 49000 + specs.length },
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  const run = (environment: Environment) =>
    withSession(environment, async () => 'ran', { capabilities: { containers: runtime } });
  return { specs, run };
}

const web = (env: Parameters<typeof container>[0]['env'], network?: 'host') =>
  container({
    image: 'web',
    ...(network ? { network } : {}),
    endpoints: { url: { protocol: 'http', port: 80 } },
    env: env ?? {},
    ready: { type: 'exec', command: ['true'] },
  });

const local = external({
  url: 'postgres://user:secret@localhost:5432/app',
  v6: 'http://[::1]:3000',
  port: '3000',
});
const remote = external({ url: 'postgres://db.internal:5432/app' });

describe('what a container on a bridged network may be given', () => {
  const bridged = web({});

  it.each([
    ['a reference', local, ref(local, 'url')],
    ['a template', local, template`${ref(local, 'url')}?sslmode=disable`],
    ['an IPv6 address', local, ref(local, 'v6')],
    ['a bridged container', bridged, ref(bridged, 'url')],
  ])('refuses a loopback address of another resource through %s', async (_, db, value) => {
    const { specs, run } = fake();
    await expect(run({ db, api: web({ DATABASE_URL: value }) })).rejects.toMatchObject({
      id: 'api',
      cause: { code: 'unreachable_address' },
    });
    await expect(run({ db, api: web({ DATABASE_URL: value }) })).rejects.toSatisfy((error: Error) =>
      String(error.cause).includes('Binding "api", env "DATABASE_URL"'),
    );
    expect(specs.filter((spec) => spec.env?.['DATABASE_URL'] !== undefined)).toEqual([]);
  });

  it('passes on literals, ports, and addresses of other hosts', async () => {
    const { specs, run } = fake();
    await run({
      local,
      remote,
      api: web({
        PUBLIC_URL: 'http://localhost:8080',
        ORIGIN: template`http://127.0.0.1:${ref(local, 'port')}`,
        DATABASE_URL: ref(remote, 'url'),
      }),
    });
    expect(specs[0]?.env).toEqual({
      PUBLIC_URL: 'http://localhost:8080',
      ORIGIN: 'http://127.0.0.1:3000',
      DATABASE_URL: 'postgres://db.internal:5432/app',
    });
  });

  it('lets a container on the network of the host have the address', async () => {
    const { specs, run } = fake();
    await run({ local, api: web({ DATABASE_URL: ref(local, 'url') }, 'host') });
    expect(specs[0]?.env?.['DATABASE_URL']).toBe('postgres://user:secret@localhost:5432/app');
  });
});
