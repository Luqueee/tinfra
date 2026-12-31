import { expect, it } from 'vitest';
import {
  checkResourceSpec,
  defineContainerResource,
  postgres,
} from '../../../src/infrastructure/resources';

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
  const command = ['migrate', 'up'];
  expect(postgres({ migrate: command }).schema?.migrate).toEqual(command);
  expect(postgres().schema).not.toHaveProperty('migrate');
  expect(postgres().schema).toHaveProperty('client');
});

it('checks migration commands for introspectable specs', () => {
  expect(
    checkResourceSpec({
      ...base,
      relationalDriver: driver,
      build: (options: unknown, port: number) => ({ ...base.build(options, port), migrate: [] }),
    }),
  ).toContain('build().migrate must be a non-empty array of strings');
});
