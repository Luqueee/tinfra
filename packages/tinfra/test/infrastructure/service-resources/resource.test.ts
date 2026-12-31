import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ref } from '../../../src';
import type { ComponentRuntime } from '../../../src/infrastructure/components';
import { postgresDriver } from '../../../src/infrastructure/drivers';
import type { RelationalDriver } from '../../../src/runtime/databases';
import { componentOf } from '../../../src/infrastructure/service-resources';
import { tinfra } from '../../../src/runtime/environment';
import { declared, prepare, resource, root, stateDirectories, useCache } from './fixture';

useCache();

const json = async (url: string): Promise<unknown> => (await fetch(url)).json();
const refused = (url: string) => expect(fetch(url)).rejects.toThrow();

async function cached(): Promise<string> {
  const entries = await readdir(join(root, 'cache'), { recursive: true });
  const file = entries.find((path) => path.endsWith('engine.js'));
  if (!file) throw new Error('not cached');
  return readFile(join(root, 'cache', file), 'utf8');
}

describe.each<ComponentRuntime>(['node', 'bun'])('a component resource on %s', (runtime) => {
  it('is ready with its outputs, has only its own environment and is gone on release', async () => {
    const component = await prepare([runtime]);
    const before = await stateDirectories();
    const upstream = resource(component);
    const app = tinfra
      .bind('first', upstream)
      .bind(
        'second',
        resource(component, { inputs: { upstream: ref(upstream, 'url'), mode: 'x' } }),
      );
    let url = '';
    {
      await using scope = await app.start({ needs: ['second', 'first'] });
      url = scope.values.second.url;
      expect(scope.values.first.name).toBe('engine');
      const seen = await json(`${url}/`);
      expect(seen).toMatchObject({ inputs: { upstream: scope.values.first.url } });
      expect(seen).not.toHaveProperty('env.PATH');
    }
    await refused(url);
    expect(await stateDirectories()).toEqual(before);
  }, 30_000);

  it('gives each fresh test its own instance and leaves the cached files alone', async () => {
    const component = await prepare([runtime]);
    const app = tinfra.bind('engine', resource(component), { fresh: 'test' });
    await using session = await app.runtime.session(['engine']);
    const [one, two] = await Promise.all([session.test(['engine']), session.test(['engine'])]);
    const before = await cached();
    const [a, b] = [one.values.engine.url, two.values.engine.url];
    expect(a).not.toBe(b);
    await fetch(`${a}/set/key`);
    expect(await json(`${a}/get/key`)).toBe('GET');
    expect(await json(`${b}/get/key`)).toBeNull();
    await one.close();
    await refused(a);
    await two.close();
    expect(await cached()).toBe(before);
  }, 30_000);

  it('answers a synchronous command while the test blocks its event loop', async () => {
    const component = await prepare([runtime]);
    await using scope = await tinfra
      .bind('engine', resource(component))
      .start({ needs: ['engine'] });
    const script = `const r = await fetch(${JSON.stringify(scope.values.engine.url)}); process.exit(r.ok ? 0 : 1);`;
    expect(spawnSync(process.execPath, ['-e', script], { timeout: 10_000 }).status).toBe(0);
  }, 30_000);

  it('does not run a package the component lacks, even with a copy above the cache', async () => {
    const component = await prepare([runtime]);
    const app = tinfra.bind('engine', resource(component, { inputs: { mode: 'ghost' } }));
    await expect(app.start({ needs: ['engine'] })).rejects.toThrow('failed during ready');
    expect(existsSync(join(root, 'ran'))).toBe(false);
  }, 30_000);
});

describe('a component resource declaration', () => {
  it('is inspectable without fetching and names the invalid field', () => {
    const component = declared();
    const made = resource(component, { cwd: '/nowhere' });
    expect(made.config).toMatchObject({ name: 'engine', entry: 'engine.js', cwd: '/nowhere' });
    expect(componentOf(made)).toEqual({ component, cwd: '/nowhere' });
    expect(() => resource(component, { entry: 'nope.js' })).toThrow('"engine": entry:');
    expect(() => resource(component, { outputs: ['url', 'url'] })).toThrow('outputs: "url"');
    expect(() => resource(component, { inputs: { 'tinfra.port': '1' } })).toThrow('inputs:');
    expect(() => resource(component, { outputs: ['name'] })).toThrow('outputs:');
    expect(() =>
      resource(component, { outputs: ['name'], ready: { type: 'probe', probe: async () => true } }),
    ).not.toThrow();
  });

  it('offers what its drivers offer, and says only what its author said about its data', () => {
    const migrate = ['true'];
    const made = resource(declared(), { relationalDriver: postgresDriver, migrate });
    expect(made.schema).toBeDefined();
    expect(made.migrate).toBe(migrate);
    expect(made).not.toHaveProperty('data');
    expect(resource(declared(), { data: 'retained' }).data).toBe('retained');
  });
});

const unused = () => Promise.reject(new Error('not used'));

it('runs the synchronous migration against the component before its driver reads it', async () => {
  const component = await prepare();
  const schema = { notes: { columns: {}, primaryKey: [] } };
  const relationalDriver: RelationalDriver = {
    connect: async ({ url }) => {
      expect(await json(`${url}/get/migrated`)).toBe('GET');
      return {
        catalog: async () => schema,
        select: unused,
        count: unused,
        insert: unused,
        [Symbol.asyncDispose]: async () => {},
      };
    },
  };
  // A synchronous child of the migration: it connects while its parent is blocked.
  const script = `require('node:child_process').execFileSync(process.execPath, ['-e', 'fetch(process.env.DATABASE_URL + "/set/migrated")'])`;
  const migrate = [process.execPath, '-e', script];
  // The author vouches for it: every instance of the component starts with no data.
  const engine = resource(component, { relationalDriver, migrate, data: 'new' });
  const app = tinfra.bind('db', engine);
  const result = await app.introspect('db', { dir: join(root, 'schema') });
  expect(result.schema).toEqual(schema);
}, 30_000);
