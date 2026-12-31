import { withSession } from '../../../../src/runtime/execution';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import { expect, it } from 'vitest';
import { mysql } from '../../../../src/infrastructure/resources';

async function start(options?: Parameters<typeof mysql>[0]) {
  const specs: ContainerSpec[] = [];
  const execs: (readonly string[])[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: Object.fromEntries(spec.ports.map((port) => [port, 49300])),
        async exec(command) {
          execs.push(command);
          return { exitCode: 0, stdout: '' };
        },
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'built',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  const outputs = await withSession({ db: mysql(options) }, async (s) => s.outputs.db, {
    capabilities: { containers: runtime },
  });
  return { outputs, spec: specs[0], exec: execs[0] };
}

it('configures the server and builds a connection URL for root', async () => {
  const { outputs, spec } = await start({ password: 'p@ss/w:rd', database: 'shop' });
  expect(spec).toMatchObject({
    image: 'mysql:8.4',
    ports: [3306],
    env: { MYSQL_ROOT_PASSWORD: 'p@ss/w:rd', MYSQL_DATABASE: 'shop' },
  });
  expect(outputs?.url).toBe('mysql://root:p%40ss%2Fw%3Ard@127.0.0.1:49300/shop');
  expect(new URL(outputs?.url ?? '').password).toBe('p%40ss%2Fw%3Ard');
});

it('waits for TCP readiness, not for the init-phase socket server', async () => {
  const { exec } = await start();
  expect(exec).toEqual([
    'mysqladmin',
    'ping',
    '-h',
    '127.0.0.1',
    '-P',
    '3306',
    '-u',
    'root',
    '-ptinfra',
    '--silent',
  ]);
});

it('lets the user choose the image, the container port, the host port and the environment', async () => {
  const { spec, exec } = await start({
    container: { image: 'mysql:9', port: 3307, hostPort: 40_001, env: { EXTRA: '1' } },
  });
  expect(spec).toMatchObject({
    image: 'mysql:9',
    ports: [3307],
    hostPorts: { 3307: 40_001 },
    env: { EXTRA: '1', MYSQL_DATABASE: 'app', MYSQL_ROOT_PASSWORD: 'tinfra' },
  });
  expect(exec?.join(' ')).toContain('-P 3307');
});
