import { expect, it } from 'vitest';
import {
  checkResourceSpec,
  defineContainerResource,
  mysql,
  postgres,
} from '../../../src/infrastructure/resources';
import type { ContainerOverrides } from '../../../src/infrastructure/resources';
import { relationalSchemaSource } from '../../../src/runtime/databases';
import type { DatabasePreparation } from '../../../src/runtime/databases';
import { relationalIsolation } from '../../../src/runtime/resources/providers/isolation';
import { mysqlIsolation, postgresIsolation } from '../../../src/infrastructure/drivers';

const driver = {
  connect: async () => {
    throw new Error('unused');
  },
};
const base = {
  name: 'probe',
  defaultImage: 'probe:1',
  defaultPort: 1234,
  protocol: 'probe',
  build: (_options: unknown, port: number) => ({
    ready: { type: 'exec' as const, command: ['ping', String(port)] },
    expose: { url: () => 'probe://x' },
  }),
};

it('only adds schema when introspection is supported', async () => {
  expect(defineContainerResource(base)()).not.toHaveProperty('schema');
  const schema = defineContainerResource({ ...base, relationalDriver: driver })().schema;
  expect(schema).toHaveProperty('introspect');
  expect(schema).toHaveProperty('client');
  expect(postgres().schema).toHaveProperty('client');
});

const command = ['migrate', 'up'];
const owned = { command, history: 'migrator' } as const;

it('declares the migration on the resource, exactly as written and with nothing run by the container', () => {
  const plain = postgres({ migrate: command });
  expect(plain.migrate).toBe(command);
  expect(plain.config).not.toHaveProperty('afterReady');
  expect(mysql({ migrate: owned }).migrate).toBe(owned);
  expect(postgres()).not.toHaveProperty('migrate');
});

const storageOf = (mounts: NonNullable<ContainerOverrides['mounts']>) =>
  postgres({ container: { mounts } }).data;

it('knows a stock database is new unless a writable host path is mounted', () => {
  const bind = { type: 'bind', source: './seed', target: '/seed' } as const;
  expect(postgres().data).toBe('new');
  expect(mysql().data).toBe('new');
  expect(storageOf([{ type: 'volume', target: '/var/lib/postgresql/data' }])).toBe('new');
  expect(storageOf([{ ...bind, readOnly: true }])).toBe('new');
  expect(storageOf([bind])).toBeUndefined();
  expect(
    storageOf([
      { ...bind, readOnly: true },
      { ...bind, target: '/scratch' },
    ]),
  ).toBeUndefined();
});

/** A technology of an author whose `build` says `data`, or nothing about it. */
const authored = (data?: 'new' | 'retained') =>
  defineContainerResource({
    ...base,
    build: (options: unknown, port: number) => ({
      ...base.build(options, port),
      ...(data === undefined ? {} : { data }),
    }),
  });

it('takes the word of the author of another technology, but not over a writable host path', () => {
  const writable = {
    container: { mounts: [{ type: 'bind' as const, source: '.', target: '/d' }] },
  };
  expect(authored()()).not.toHaveProperty('data');
  expect(authored('new')().data).toBe('new');
  expect(authored('new')(writable).data).toBeUndefined();
  expect(authored('retained')(writable).data).toBe('retained');
});

const legacy = (name: 'migrateOn' | 'migrateOnStart') => ({ [name]: true, migrate: command });

it('refuses the removed start-up options instead of dropping the migration', () => {
  expect(() => postgres(legacy('migrateOn'))).toThrow('migrateOn was removed');
  expect(() => mysql(legacy('migrateOn'))).toThrow('migrateOn was removed');
  const spec = {
    ...base,
    build: (options: unknown, port: number) => ({
      ...base.build(options, port),
      ...legacy('migrateOnStart'),
    }),
  };
  expect(() => defineContainerResource(spec)()).toThrow('no migrateOnStart');
});

it.each([
  ['relationalSchemaSource', relationalSchemaSource, [driver, { migrate: command }]],
  ['relationalIsolation', relationalIsolation, [{}, command]],
  ['postgresIsolation', postgresIsolation, [command]],
  ['mysqlIsolation', mysqlIsolation, [command]],
])('refuses a migration still given to %s instead of dropping it', async (name, helper, args) => {
  const call = async (): Promise<unknown> => Reflect.apply(helper, undefined, args);
  await expect(call()).rejects.toMatchObject({
    code: 'invalid_options',
    message: `${name} takes no migration command any more: declare it as \`migrate\` on the resource`,
  });
});

const checked = (migrate: NonNullable<DatabasePreparation['migrate']>) =>
  checkResourceSpec({
    ...base,
    relationalDriver: driver,
    build: (options: unknown, port: number) => ({ ...base.build(options, port), migrate }),
  });

it('checks migration commands for introspectable specs', () => {
  const violation = 'build().migrate must be a non-empty array of strings, or { command, history }';
  expect(checked([])).toContain(violation);
  expect(checked({ command: [], history: 'migrator' })).toContain(violation);
  expect(checked(owned)).toEqual([]);
});
