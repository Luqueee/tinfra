import { mkdir, readdir, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cache } from '../../../../src/infrastructure/components';
import { code, inStore, locked, overwrite, project, store, useStore } from './fixture';

const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
const age = (identity: string) => utimes(inStore('locks', identity), old, old);

async function installed(target?: string) {
  const { cwd, demo } = await locked(target ? { target } : {});
  const [result] = await cache.pull({ cwd, components: [demo] });
  if (!result) throw new Error('nothing pulled');
  return result;
}

useStore();

describe('the store operations', () => {
  it('list and verify create nothing', async () => {
    await expect(cache.list()).resolves.toEqual([]);
    await expect(cache.verify()).resolves.toEqual([]);
    expect(await readdir(store)).toEqual([]);
  });

  it('list entries and report the invalid ones', async () => {
    const good = await installed();
    const bad = await installed('linux-x64');
    await overwrite(bad.directory);
    const listed = await cache.list();
    expect(listed.map((entry) => entry.identity).toSorted()).toEqual(
      [good.identity, bad.identity].toSorted(),
    );
    expect(listed[0]).toMatchObject({ id: 'demo', version: '1.0.0', files: 3 });
    expect(listed[0]?.lastUsed).toBeInstanceOf(Date);
    const checks = await cache.verify();
    expect(checks.find((check) => check.identity === good.identity)?.valid).toBe(true);
    expect(checks.find((check) => check.identity === bad.identity)).toMatchObject({
      valid: false,
      reason: expect.stringContaining('lib/b.js') as unknown,
    });
  });

  it('removes exactly one entry, and names every match otherwise', async () => {
    const first = await installed();
    const second = await installed('linux-x64');
    await expect(cache.remove({ component: 'demo@1.0.0' })).rejects.toEqual(
      code('entry_ambiguous', {
        matches: [first.identity, second.identity].toSorted(),
      }),
    );
    await expect(cache.remove({ component: 'demo@2.0.0' })).rejects.toEqual(code('entry_missing'));
    await expect(cache.remove({ component: first.identity.slice(0, 7) })).rejects.toEqual(
      code('entry_missing'),
    );
    await expect(cache.remove({ component: first.identity.slice(0, 12) })).resolves.toEqual({
      removed: [first.identity],
      skipped: [],
    });
    expect((await cache.list()).map((entry) => entry.identity)).toEqual([second.identity]);
  });

  it('prunes old entries and abandoned staging, never following links', async () => {
    const stale = await installed();
    const fresh = await installed('linux-x64');
    const unknown = 'a'.repeat(64);
    const outside = await project({ keep: 'x' });
    await mkdir(inStore(unknown));
    await mkdir(inStore('staging', `${stale.identity}-left`), { recursive: true });
    await symlink(outside, inStore('staging', `${stale.identity}-left`, 'out'));
    await writeFile(join(outside, 'other'), 'y');
    await age(stale.identity);
    await expect(cache.prune({ olderThanDays: 5 })).resolves.toEqual({
      removed: [stale.identity],
      skipped: [{ identity: unknown, reason: 'unknown-use' }],
    });
    expect(await readdir(inStore('staging'))).toEqual([]);
    expect(await readdir(outside)).toContain('keep');
    expect((await cache.list()).map((entry) => entry.identity).toSorted()).toEqual(
      [fresh.identity, unknown].toSorted(),
    );
    await age(unknown);
    await expect(cache.prune({ olderThanDays: 5 })).resolves.toMatchObject({ removed: [unknown] });
  });
});
