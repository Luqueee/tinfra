import { chmod, readdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cache,
  components,
  localFiles,
  type ComponentEvent,
} from '../../../../src/infrastructure/components';
import {
  code,
  component,
  inStore,
  locked,
  offlineSource,
  overwrite,
  packed,
  sources,
  store,
  types,
  useStore,
} from './fixture';

useStore();

describe('cache.pull', () => {
  it('installs once, then answers from the store without the source', async () => {
    const { cwd, demo, fetched } = await locked();
    const events: ComponentEvent[] = [];
    const [first] = await cache.pull({ cwd, components: [demo], onEvent: (e) => events.push(e) });
    expect(first).toMatchObject({ id: 'demo', version: '1.0.0', cached: false, files: 3 });
    expect(first?.directory).toBe(inStore(first?.identity ?? ''));
    for (const [path, content] of Object.entries(sources))
      expect(await readFile(join(first?.directory ?? '', 'files', path), 'utf8')).toBe(content);
    expect(types(events)).toEqual(['fetching', 'fetching', 'fetching', 'installed']);
    expect(fetched.toSorted()).toEqual(Object.keys(sources).toSorted());

    const [second] = await cache.pull({ cwd, components: [demo] });
    expect(second).toMatchObject({ cached: true, identity: first?.identity });
    expect(fetched).toHaveLength(3);
  });

  it('shares the entry between sources and ids with the same identity', async () => {
    const { cwd, demo } = await locked();
    const [first] = await cache.pull({ cwd, components: [demo] });
    const other = await locked();
    const [second] = await cache.pull({ cwd: other.cwd, components: [other.demo] });
    expect(second).toMatchObject({ cached: true, directory: first?.directory });
    expect(other.fetched).toEqual([]);
  });

  it('installs a descriptor from its archive, with no lock', async () => {
    const { demo, fetched } = await packed();
    const empty = store;
    const [result] = await cache.pull({ cwd: empty, components: [demo] });
    expect(result).toMatchObject({ cached: false, files: 3 });
    expect(fetched).toEqual(['demo-1.0.0.tgz']);
    await expect(components.build({ cwd: empty, components: [demo] })).rejects.toEqual(
      code('declaration-invalid'),
    );
    const renamed = { ...demo, id: 'other' };
    await expect(cache.pull({ components: [renamed] })).rejects.toEqual(
      code('declaration-invalid'),
    );
  });

  it('rejects wrong bytes and leaves nothing behind', async () => {
    const { cwd, demo } = await locked();
    const wrong = component(
      {},
      localFiles(await locked({}, { ...sources, 'lib/b.js': 'x' }).then((p) => p.cwd)),
    );
    await expect(cache.pull({ cwd, components: [wrong] })).rejects.toEqual(code('lock-drift'));
    expect(await readdir(inStore('staging'))).toEqual([]);
    await expect(readdir(inStore())).resolves.not.toContainEqual(
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );
    const archive = await packed();
    const source = {
      fetch: async () => new Response('not the archive').body ?? new ReadableStream(),
    };
    const forged = { ...archive.demo, source };
    await expect(cache.pull({ components: [forged] })).rejects.toEqual(code('archive-invalid'));
    await expect(cache.pull({ cwd, components: [demo] })).resolves.toHaveLength(1);
  });

  it('repairs a corrupt entry online and reports it offline', async () => {
    const { cwd, demo, fetched } = await locked();
    const [first] = await cache.pull({ cwd, components: [demo] });
    const directory = first?.directory ?? '';
    await overwrite(directory);
    await expect(cache.pull({ cwd, components: [demo], offline: true })).rejects.toEqual(
      code('file-mismatch', { component: 'demo', file: 'lib/b.js' }),
    );
    const [repaired] = await cache.pull({ cwd, components: [demo] });
    expect(repaired).toMatchObject({ cached: false });
    expect(fetched).toHaveLength(6);
    await symlink('LICENSE', join(directory, 'files', 'extra'));
    await expect(cache.pull({ cwd, components: [demo] })).resolves.toMatchObject([
      { cached: false },
    ]);
  });
});

describe('offline', () => {
  it('only calls local sources', async () => {
    const { cwd } = await locked();
    const remote = component({}, offlineSource);
    await expect(cache.pull({ cwd, components: [remote], offline: true })).rejects.toEqual(
      code('offline-missing', { component: 'demo' }),
    );
    process.env['TINFRA_OFFLINE'] = '1';
    await expect(components.lock({ cwd, components: [remote] })).rejects.toEqual(
      code('offline-missing'),
    );
    await expect(components.build({ cwd, components: [remote] })).rejects.toEqual(
      code('offline-missing'),
    );
    await expect(cache.pull({ cwd, components: [component()] })).resolves.toMatchObject([
      { cached: false },
    ]);
    await expect(cache.pull({ cwd, components: [remote] })).resolves.toMatchObject([
      { cached: true },
    ]);
  });
});

describe('the store location', () => {
  it('must be absolute', async () => {
    const { cwd, demo, fetched } = await locked();
    process.env['TINFRA_CACHE_DIR'] = 'relative';
    await expect(cache.pull({ cwd, components: [demo] })).rejects.toEqual(
      code('store-unavailable'),
    );
    await expect(cache.list()).rejects.toEqual(code('store-unavailable'));
    expect(fetched).toEqual([]);
    expect(await readdir(cwd)).not.toContain('relative');
  });

  it('serves verified hits when read-only, and cannot install', async () => {
    const { cwd, demo } = await locked();
    await cache.pull({ cwd, components: [demo] });
    const other = await locked({ target: 'linux-x64' });
    const directories = [inStore(), inStore('locks'), inStore('staging')];
    const [lock] = await readdir(inStore('locks'));
    await chmod(inStore('locks', lock ?? ''), 0o400);
    for (const directory of directories) await chmod(directory, 0o500);
    try {
      await expect(cache.pull({ cwd, components: [demo] })).resolves.toMatchObject([
        { cached: true },
      ]);
      await expect(cache.pull({ cwd: other.cwd, components: [other.demo] })).rejects.toEqual(
        code('store-unavailable'),
      );
    } finally {
      for (const directory of directories) await chmod(directory, 0o700);
    }
  });
});
