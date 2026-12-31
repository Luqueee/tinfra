import { deepStrictEqual, ok, rejects } from 'node:assert/strict';
import type { KeyValueDriver } from '../driver';
import type { KeyValueConformanceOptions } from './model';
import { check, connected } from './connected';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function values(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('stores and reads values of any shape', () =>
      connected(driver, options, async (connection, key) => {
        for (const [index, value] of ['', 'ñ ✓ 日本', 'a\nb\r\n', 'x'.repeat(10_000)].entries()) {
          await connection.set(key(`v${index}`), value, {});
          deepStrictEqual(await connection.get(key(`v${index}`)), value);
        }
      }),
    ),
    check('reports a missing key as undefined and overwrites an existing one', () =>
      connected(driver, options, async (connection, key) => {
        deepStrictEqual(await connection.get(key('missing')), undefined);
        deepStrictEqual(await connection.exists(key('missing')), false);
        await connection.set(key('a'), '1', {});
        await connection.set(key('a'), '2', {});
        deepStrictEqual(await connection.get(key('a')), '2');
        deepStrictEqual(await connection.exists(key('a')), true);
      }),
    ),
    check('deletes a key and says whether it existed', () =>
      connected(driver, options, async (connection, key) => {
        await connection.set(key('a'), '1', {});
        deepStrictEqual(await connection.delete(key('a')), true);
        deepStrictEqual(await connection.delete(key('a')), false);
        deepStrictEqual(await connection.get(key('a')), undefined);
      }),
    ),
    check('scans the keys that match a pattern', () =>
      connected(driver, options, async (connection, key) => {
        for (const name of ['a:1', 'a:2', 'b:1']) await connection.set(key(name), 'x', {});
        deepStrictEqual((await connection.scan(key('a:*'))).toSorted(), [key('a:1'), key('a:2')]);
        deepStrictEqual(await connection.scan(key('none:*')), []);
      }),
    ),
    check('stops a scan at its limit', () =>
      connected(driver, options, async (connection, key) => {
        for (const name of ['1', '2', '3', '4']) await connection.set(key(`l:${name}`), 'x', {});
        deepStrictEqual((await connection.scan(key('l:*'), 2)).length, 2);
        deepStrictEqual((await connection.scan(key('l:*'), 10)).length, 4);
      }),
    ),
  ];
}

export function lifetimes(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('keeps a lifetime in milliseconds, -1 without one and -2 without the key', () =>
      connected(driver, options, async (connection, key) => {
        // Rounded to whole seconds either way, what is left would fall outside this range.
        await connection.set(key('a'), '1', { ttlMs: 100_999 });
        const left = await connection.ttl(key('a'));
        ok(left > 100_000 && left <= 100_999, `Unexpected ttl ${String(left)}`);
        await connection.set(key('a'), '1', {});
        deepStrictEqual(await connection.ttl(key('a')), -1);
        deepStrictEqual(await connection.ttl(key('missing')), -2);
      }),
    ),
    check('expires a key after its lifetime', () =>
      connected(driver, options, async (connection, key) => {
        await connection.set(key('a'), '1', { ttlMs: 100 });
        await wait(300);
        deepStrictEqual(await connection.get(key('a')), undefined);
      }),
    ),
  ];
}

export function numbered(driver: KeyValueDriver, options: KeyValueConformanceOptions) {
  return [
    check('keeps the keys of each numbered database apart', () =>
      connected(driver, options, async (connection, key) => {
        await using other = await driver.connect(options.outputs, {
          signal: new AbortController().signal,
        });
        if (!other.select) throw new Error('The driver has no select');
        await other.select(1);
        try {
          await other.set(key('db'), 'one', {});
          deepStrictEqual(await connection.get(key('db')), undefined);
          deepStrictEqual(await other.get(key('db')), 'one');
          await rejects(other.select(1_000_000));
        } finally {
          await other.delete(key('db'));
        }
      }),
    ),
  ];
}
