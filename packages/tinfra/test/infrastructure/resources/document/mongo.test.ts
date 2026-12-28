import { expect, it } from 'vitest';
import { mongo } from '../../../../src/infrastructure/resources';
import { withSession } from '../../../../src/runtime/execution';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';

async function start(options?: Parameters<typeof mongo>[0]) {
  const specs: ContainerSpec[] = [];
  const execs: (readonly string[])[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      specs.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports: { 27017: 49300 },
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
  const outputs = await withSession({ db: mongo(options) }, async (s) => s.outputs.db, {
    capabilities: { containers: runtime },
  });
  return { outputs, spec: specs[0], exec: execs[0] };
}

it('starts mongo:7 open on loopback and asks the address the real server binds', async () => {
  const open = await start();
  expect(open.spec).toMatchObject({ image: 'mongo:7', ports: [27017] });
  expect(open.outputs?.url).toBe('mongodb://127.0.0.1:49300/');
  expect(open.exec?.join(' ')).toContain('hostname -i');
  expect(open.exec?.join(' ')).not.toContain('-u');
});

it('creates the root user, authenticates the probe with it and encodes the URL', async () => {
  const locked = await start({ username: 'ro ot', password: 'p@ss/word' });
  expect(locked.spec?.env).toMatchObject({
    MONGO_INITDB_ROOT_USERNAME: 'ro ot',
    MONGO_INITDB_ROOT_PASSWORD: 'p@ss/word',
  });
  expect(locked.exec?.join(' ')).toContain('--authenticationDatabase admin');
  expect(locked.outputs?.url).toBe(
    'mongodb://ro%20ot:p%40ss%2Fword@127.0.0.1:49300/?authSource=admin',
  );
});

it('refuses a user without a password and the other way round', () => {
  expect(() => mongo({ username: 'root' })).toThrow('together');
  expect(() => mongo({ password: 'x' })).toThrow('together');
});
