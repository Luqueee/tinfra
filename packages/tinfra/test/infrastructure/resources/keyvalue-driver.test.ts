import { defineKeyValueDriver } from '../../../src/runtime/databases';
import { expect, it } from 'vitest';
import { checkResourceSpec, defineContainerResource } from '../../../src/infrastructure/resources';

const driver = defineKeyValueDriver({
  name: 'fake',
  connect: async () => null,
  close: async () => {},
  get: async () => undefined,
  set: async () => {},
  delete: async () => false,
  exists: async () => false,
  scan: async () => [],
  ttl: async () => -2,
});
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

it('offers a key-value client only when the spec has a key-value driver', () => {
  expect(defineContainerResource(base)()).not.toHaveProperty('store');
  expect(defineContainerResource({ ...base, keyValueDriver: driver })().store).toHaveProperty(
    'client',
  );
});

it('does not combine a relational and a key-value driver', () => {
  expect(
    checkResourceSpec({
      ...base,
      keyValueDriver: driver,
      relationalDriver: { connect: async () => Promise.reject(new Error('unused')) },
    }),
  ).toContain('A spec offers either relationalDriver or keyValueDriver, not both');
});
