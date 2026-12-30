import { external } from '../../../src/infrastructure';
import type { Importer } from '../../../src/runtime';
import { expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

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
  await using run = await tinfra.use(importer).start(['db', 'cache']);
  expect(run.db.port).toBe('5432');
  expect(run.cache.host).toBe('127.0.0.1');
});
it('projects generator capabilities from importers and direct resources without acquiring them', () => {
  const generator = {
    id: 'types',
    kind: 'local',
    dependsOn: [],
    plan: async () => ({ outputs: [], stale: [], write: async () => [] }),
  };
  const project = tinfra.use({ ...importer, generator });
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
  expect(() => tinfra.bind('db', external({ url: 'x' })).use(importer)).toThrow(
    'Cannot import "db": it is already bound',
  );
});
