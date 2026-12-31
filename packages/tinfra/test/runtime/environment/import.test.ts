import { external } from '../../../src/infrastructure';
import type { Importer } from '../../../src/runtime';
import type { Resource } from '../../../src/runtime/resources';
import { expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';
import { selectedResources } from '../../../src/runtime/environment/core/state';

const importer = {
  resources: {
    db: external({ host: '127.0.0.1', port: '5432' }),
    cache: external({ host: '127.0.0.1' }),
  },
} satisfies Importer<{
  db: { host: string; port: string };
  cache: { host: string };
}>;

it('binds every imported resource under its name', async () => {
  await using lab = await tinfra.include(importer).start({ needs: ['db', 'cache'] });
  expect(lab.values.db.port).toBe('5432');
  expect(lab.values.cache.host).toBe('127.0.0.1');
});
it('projects generator capabilities from importers and direct resources without acquiring them', () => {
  const generator = {
    id: 'types',
    kind: 'local',
    dependsOn: [],
    plan: async () => ({ outputs: [], stale: [], write: async () => [] }),
  };
  const project = tinfra.include({ ...importer, generator });
  expect(project.generators()).toEqual([generator]);
  expect(
    tinfra.bind('direct', { ...external({ url: 'http://example.test' }), generator }).generators(),
  ).toEqual([generator]);
  expect(
    tinfra
      .include('child', project)
      .generators()
      .map(({ id }) => id),
  ).toEqual(['child:types']);
});

it('rejects an imported name that is already bound', () => {
  expect(() => tinfra.bind('db', external({ url: 'x' })).include(importer)).toThrow(
    'Cannot import "db": it is already bound',
  );
});

it('refuses anything but a plugin as a capability, as plain JavaScript can pass', () => {
  // @ts-expect-error -- an importer is not a plugin
  expect(() => tinfra.use(importer)).toThrow('include()');
  // @ts-expect-error -- nor is nothing
  expect(() => tinfra.use(null)).toThrow('include()');
  // @ts-expect-error -- and `with` asks for the same
  expect(() => tinfra.with({}, { plugins: [importer] })).toThrow('include()');
  // @ts-expect-error -- nothing included
  expect(() => tinfra.with({}, { plugins: [null] })).toThrow('include()');
});

it('refuses an importer without resources', () => {
  // @ts-expect-error -- resources are missing
  expect(() => tinfra.include({})).toThrow('include() takes an importer');
  // @ts-expect-error -- resources are null
  expect(() => tinfra.include({ resources: null })).toThrow('include() takes an importer');
});

/** A declaration of a local resource; planning it acquires nothing. */
const port: Resource<{ url: string }, undefined, { close(): void }> = {
  kind: 'port',
  config: undefined,
  inputs: {},
  provider: {
    kind: 'port',
    ownership: 'owned',
    local: true,
    outputs: ['url'],
    acquire: async () => ({
      outputs: { url: 'x' },
      view: { close: () => {} },
      ready: async () => {},
      release: async () => {},
    }),
  },
};

it('gives each test its own local resource unless the binding says otherwise', () => {
  const project = tinfra
    .bind('direct', port)
    .bind('made', () => port)
    .bind('shared', port, { fresh: 'suite' })
    .include('child', tinfra.bind('port', port))
    .include({ resources: { imported: port } });
  const scopes = Object.entries(selectedResources(project)).map(([name, { fresh }]) => [
    name,
    fresh,
  ]);
  expect(Object.fromEntries(scopes)).toEqual({
    direct: 'test',
    made: 'test',
    shared: 'suite',
    'child-port': 'test',
    imported: 'test',
  });
});

it('refuses a binding that would not hand out the view of a local resource', () => {
  const borrowed: typeof port = {
    ...port,
    provider: { ...port.provider, ownership: 'borrowed' },
  };
  expect(() => tinfra.bind('net', borrowed).missingBinaries()).toThrow('cannot be borrowed');
  expect(() => tinfra.bind('net', () => port, { isolate: 'test' }).missingBinaries()).toThrow(
    'use `fresh`',
  );
  expect(() =>
    // @ts-expect-error -- a local resource takes no client options
    tinfra.bind('net', port, { client: () => 1 }).missingBinaries(),
  ).toThrow('takes no client options');
});

it('keeps a binding local, or not, when it is redefined', () => {
  const plain = external({ url: 'x' });
  const local = tinfra.bind('net', () => port);
  // @ts-expect-error -- the replacement of a local resource hands out the same view
  expect(() => local.with({ net: plain }).missingBinaries()).toThrow('its replacement has to be');
  expect(() =>
    tinfra
      .bind('net', () => plain)
      .with({ net: () => port })
      .missingBinaries(),
  ).toThrow('its replacement cannot be');
});
