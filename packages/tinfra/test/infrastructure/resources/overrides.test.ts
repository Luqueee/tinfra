import type { ContainerOptions } from '../../../src/runtime/resources/providers';
import { expect, it } from 'vitest';
import {
  defineContainerResource,
  dragonfly,
  mongo,
  mysql,
  postgres,
  redis,
  valkey,
} from '../../../src/infrastructure/resources';
import { ref } from '../../../src/runtime/resources';

/** What a call from JavaScript does: no type stops it. */
const unchecked = (factory: (options?: never) => unknown, options: object) => (): unknown =>
  Reflect.apply(factory, undefined, [options]);

const message = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
};

it('refuses the retired flat overrides instead of running the default image', () => {
  expect(unchecked(postgres, { image: 'postgres:16', port: 5433 })).toThrow(
    'postgres(): move image, port into "container"',
  );
  expect(unchecked(redis, { volumes: ['/data'] })).toThrow('volumes');
});

it('refuses what it cannot honour inside container', () => {
  expect(unchecked(redis, { container: { network: 'host', binds: {} } })).toThrow(
    'unsupported in "container": network, binds',
  );
  expect(unchecked(mongo, { container: { ready: { type: 'tcp' } } })).toThrow('ready.type');
});

it('refuses an environment that contradicts the credentials, without printing a value', () => {
  const wrong = message(() =>
    postgres({ password: 'real-one', container: { env: { POSTGRES_PASSWORD: 'other-one' } } }),
  );
  expect(wrong).toContain('POSTGRES_PASSWORD');
  expect(wrong).not.toContain('real-one');
  expect(wrong).not.toContain('other-one');
  const borrowed = ref(redis(), 'url');
  expect(() => mysql({ container: { env: { MYSQL_DATABASE: borrowed } } })).toThrow(
    'MYSQL_DATABASE',
  );
  expect(() => mongo({ container: { env: { MONGO_INITDB_ROOT_USERNAME: 'x' } } })).toThrow(
    'MONGO_INITDB_ROOT_USERNAME',
  );
  expect(() => postgres({ container: { env: { PGPORT: '6000' } } })).toThrow('PGPORT');
  expect(() => dragonfly({ container: { env: { DFLY_requirepass: 'x' } } })).toThrow('DFLY');
});

it('keeps an equal value and unrelated settings', () => {
  const db = postgres({
    password: 'pw',
    container: { env: { POSTGRES_PASSWORD: 'pw', TZ: 'UTC' } },
  });
  expect(db.config.env).toMatchObject({ POSTGRES_PASSWORD: 'pw', TZ: 'UTC' });
});

it('does not let a command drop the password of a Redis server', () => {
  expect(() => redis({ password: 'pw', container: { command: ['redis-server'] } })).toThrow(
    'container.command',
  );
  expect(redis({ container: { command: ['redis-server'] } }).config.command).toEqual([
    'redis-server',
  ]);
});

it('keeps the endpoint, its protocol and the mounts in the declaration', () => {
  const mounts = [{ type: 'volume', target: '/var/lib/postgresql/data' }] as const;
  const db = postgres({ container: { port: 5433, mounts } });
  expect(db.config.endpoints).toEqual({ url: { protocol: 'postgres', port: 5433 } });
  expect(db.config.mounts).toEqual(mounts);
});

it('gives a technology of a third party the same rules and its own outputs', () => {
  const acme = defineContainerResource({
    name: 'acme',
    defaultImage: 'acme:1',
    defaultPort: 7000,
    protocol: 'http',
    protectedEnv: ['ACME_TOKEN'],
    build: (_options: { readonly tenant?: string } | undefined, port: number) => ({
      ready: { type: 'exec', command: ['acme', 'ping', String(port)] },
      expose: { dsn: ({ host, port: published }) => `acme://${host}:${published}` },
    }),
  });
  const resource = acme({ container: { port: 7100 } });
  expect(resource.config.ready).toEqual({ type: 'exec', command: ['acme', 'ping', '7100'] });
  expect(Object.keys(resource.config.expose ?? {}).toSorted()).toEqual([
    'address',
    'dsn',
    'host',
    'port',
  ]);
  expect(() => acme({ container: { env: { ACME_TOKEN: 'x' } } })).toThrow('ACME_TOKEN');
});

type Placed = (options: { readonly container: { readonly port: number } }) => {
  readonly config: Pick<ContainerOptions, 'ready' | 'endpoints'>;
};

it.each(
  Object.entries<Placed>({
    postgres,
    mysql,
    mongo: (options) => mongo(options),
    redis,
    valkey,
    dragonfly,
  }),
)('probes %s on the container port the user chose', (_name, resource) => {
  const { ready, endpoints } = resource({ container: { port: 6111 } }).config;
  expect(endpoints?.['url']?.port).toBe(6111);
  const command = ready && 'type' in ready && ready.type === 'exec' ? ready.command : [];
  expect(command.join(' ')).toContain('6111');
});
