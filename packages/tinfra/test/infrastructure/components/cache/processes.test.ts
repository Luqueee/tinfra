import { readdir, readFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cache } from '../../../../src/infrastructure/components';
import {
  code,
  component,
  deferred,
  inStore,
  locked,
  overwrite,
  sources,
  useStore,
} from './fixture';
import { child, server } from './processes';

const artifacts = Object.keys(sources).toSorted();
const timeout = 60_000;

async function started(action: string, cwd: string, url: string) {
  const running = child(action, cwd, url);
  await running.line('ready');
  running.tell();
  return running;
}

useStore();

describe('processes sharing the store', () => {
  it('fetch each artifact once between eight cold starts', { timeout }, async () => {
    const { cwd } = await locked();
    const contended = deferred();
    const { url, requests } = await server(cwd, () => contended.promise.then(() => true));
    const children = Array.from({ length: 8 }, () => child('pull', cwd, url));
    await Promise.all(children.map((running) => running.line('ready')));
    for (const running of children) running.tell();
    // Seven are locked out while the eighth is still downloading.
    let blocked = 0;
    for (const running of children)
      void running.line('waiting').then(
        () => ++blocked === 7 && contended.resolve(),
        () => {},
      );
    const results = await Promise.all(children.map((running) => running.line('result ')));
    expect(await Promise.all(children.map((running) => running.exit))).toEqual(Array(8).fill(0));
    expect(requests.toSorted()).toEqual(artifacts);
    expect(results.filter((line) => line.includes('"cached":false'))).toHaveLength(1);
  });

  it('recover from a writer killed during staging', { timeout }, async () => {
    const { cwd } = await locked();
    const asked = deferred();
    const stuck = await server(cwd, async () => {
      asked.resolve();
      return false;
    });
    const writer = await started('pull', cwd, stuck.url);
    await asked.promise;
    writer.kill();
    expect(await writer.exit).toBe('SIGKILL');
    expect(await readdir(inStore('staging'))).toHaveLength(1);
    await expect(cache.pull({ cwd, components: [component()] })).resolves.toMatchObject([
      { cached: false },
    ]);
    await cache.prune({ olderThanDays: 1 });
    expect(await readdir(inStore('staging'))).toEqual([]);
  });

  it('recover from a writer killed right after publishing', { timeout }, async () => {
    const { cwd, demo, fetched } = await locked();
    const { url } = await server(cwd);
    const writer = await started('die-after-publish', cwd, url);
    expect(await writer.exit).toBe('SIGKILL');
    await expect(cache.pull({ cwd, components: [demo] })).resolves.toMatchObject([
      { cached: true },
    ]);
    expect(fetched).toEqual([]);
  });

  it('keep an entry another process holds: no prune, remove or repair', { timeout }, async () => {
    const { cwd, demo } = await locked();
    const { url } = await server(cwd);
    const reader = await started('hold', cwd, url);
    await reader.line('held');
    const [entry] = await cache.list();
    const identity = entry?.identity ?? '';
    const old = new Date(0);
    await utimes(inStore('locks', identity), old, old);
    const busy = { removed: [], skipped: [{ identity, reason: 'in-use' }] };
    await expect(cache.prune({ olderThanDays: 1 })).resolves.toEqual(busy);
    await expect(cache.remove({ component: identity })).resolves.toEqual(busy);

    await overwrite(inStore(identity));
    const blocked = deferred();
    const repair = cache.pull({
      cwd,
      components: [demo],
      onEvent: (event) => event.type === 'waiting' && blocked.resolve(),
    });
    await blocked.promise;
    // Fenced: the writer changes nothing while the reader holds the entry.
    const file = join(inStore(identity), 'files', 'lib', 'b.js');
    expect(await readFile(file, 'utf8')).toBe('tampered\n');
    reader.tell('release');
    await expect(repair).resolves.toMatchObject([{ cached: false }]);
    expect(await readFile(file, 'utf8')).toBe(sources['lib/b.js']);
    await reader.exit;
    await utimes(inStore('locks', identity), old, old);
    await expect(cache.prune({ olderThanDays: 1 })).resolves.toMatchObject({ removed: [identity] });
    await expect(cache.remove({ component: identity })).rejects.toEqual(code('entry_missing'));
  });
});
