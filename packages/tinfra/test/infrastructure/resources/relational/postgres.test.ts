import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ResourceError, withSession } from '../../../../src/runtime/execution';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import { expect, it } from 'vitest';
import { postgres } from '../../../../src/infrastructure/resources';

async function start(options?: Parameters<typeof postgres>[0]) {
  const specs: ContainerSpec[] = [];
  const execs: (readonly string[])[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: Object.fromEntries(spec.ports.map((port) => [port, 49200])),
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
  const outputs = await withSession({ db: postgres(options) }, async (s) => s.outputs.db, {
    capabilities: { containers: runtime },
  });
  return { outputs, spec: specs[0], exec: execs[0] };
}

it('configures the server and builds a connection URL', async () => {
  const { outputs, spec } = await start({ user: 'app', password: 'p@ss/w:rd', database: 'shop' });
  expect(spec).toMatchObject({
    image: 'postgres:17',
    ports: [5432],
    env: { POSTGRES_USER: 'app', POSTGRES_PASSWORD: 'p@ss/w:rd', POSTGRES_DB: 'shop' },
  });
  expect(outputs?.url).toBe('postgres://app:p%40ss%2Fw%3Ard@127.0.0.1:49200/shop');
  expect(new URL(outputs?.url ?? '').password).toBe('p%40ss%2Fw%3Ard');
});

it('waits for TCP readiness, not for the init-phase socket server', async () => {
  const { exec } = await start();
  expect(exec).toEqual([
    'pg_isready',
    '-h',
    '127.0.0.1',
    '-p',
    '5432',
    '-U',
    'postgres',
    '-d',
    'app',
  ]);
});

it('lets the user choose the image, the container port, the host port and the environment', async () => {
  const { outputs, spec, exec } = await start({
    container: { image: 'postgres:16', port: 5433, hostPort: 40_000, env: { EXTRA: '1' } },
  });
  expect(spec).toMatchObject({
    image: 'postgres:16',
    ports: [5433],
    hostPorts: { 5433: 40_000 },
    env: { EXTRA: '1', POSTGRES_DB: 'app' },
  });
  expect(exec?.join(' ')).toContain('-p 5433');
  expect(outputs).toEqual({
    url: 'postgres://postgres:tinfra@127.0.0.1:49200/app',
    host: '127.0.0.1',
    port: '49200',
    address: '127.0.0.1:49200',
  });
});

async function startMigrating(options: Parameters<typeof postgres>[0]) {
  const order: string[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      order.push('run');
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: Object.fromEntries(spec.ports.map((port) => [port, 49200])),
        async exec() {
          order.push('ready');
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
  const outputs = await withSession({ db: postgres(options) }, async (s) => s.outputs.db, {
    capabilities: { containers: runtime },
  });
  return { outputs, order };
}

const writeEnv = (file: string) => [
  process.execPath,
  '-e',
  `require('node:fs').writeFileSync(${JSON.stringify(file)}, JSON.stringify(process.env))`,
];

it('migrates the server once it is ready, with the URL and its parts in the environment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-migrate-'));
  const file = join(dir, 'env.json');
  try {
    const { order } = await startMigrating({
      user: 'app',
      password: 'p@ss',
      database: 'shop',
      migrate: writeEnv(file),
    });
    expect(order).toEqual(['run', 'ready']);
    const env: unknown = JSON.parse(await readFile(file, 'utf8'));
    expect(env).toMatchObject({
      DATABASE_URL: 'postgres://app:p%40ss@127.0.0.1:49200/shop',
      DATABASE_HOST: '127.0.0.1',
      DATABASE_PORT: '49200',
      DATABASE_USER: 'app',
      DATABASE_PASSWORD: 'p@ss',
      DATABASE_NAME: 'shop',
      PGHOST: '127.0.0.1',
      PGPORT: '49200',
      PGUSER: 'app',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'shop',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('fails the resource when the migration fails', async () => {
  const failure: unknown = await startMigrating({
    migrate: [process.execPath, '-e', 'process.exit(5)'],
  }).catch((e: unknown) => e);
  if (!(failure instanceof ResourceError)) throw new Error('expected a ResourceError');
  expect(failure.id).toBe('db');
  expect(String(failure.cause)).toContain('exited with code 5');
});

const reused = { mounts: [{ type: 'bind' as const, source: '.', target: '/data' }] };

it('runs a plain command on no data that a writable host path may bring from before', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tinfra-migrate-'));
  const file = join(dir, 'env.json');
  try {
    await expect(startMigrating({ migrate: writeEnv(file), container: reused })).rejects.toThrow(
      "history: 'migrator'",
    );
    await expect(readFile(file, 'utf8')).rejects.toThrow();
    const migrate = { command: writeEnv(file), history: 'migrator' as const };
    await startMigrating({ migrate, container: reused });
    expect(await readFile(file, 'utf8')).toContain('DATABASE_URL');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
