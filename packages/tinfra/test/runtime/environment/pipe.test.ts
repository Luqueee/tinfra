import { describe, expect, it } from 'vitest';
import { external } from '../../../src/infrastructure';
import { tinfra } from '../../../src/runtime/environment';
import type { Bindings, Tinfra } from '../../../src/runtime/environment';

const withDb = <B extends Bindings>(t: Tinfra<B>) => t.bind('db', external({ url: 'u' }));

describe('Tinfra.pipe', () => {
  it('returns what the function returns, calling it once with the same instance', () => {
    const seen: unknown[] = [];
    const result = tinfra.pipe((self) => {
      seen.push(self);
      return 42;
    });
    expect(result).toBe(42);
    expect(seen).toEqual([tinfra]);
    expect(seen[0]).toBe(tinfra);
  });

  it('does not change the description it is called on', () => {
    const base = tinfra.bind('a', external({ url: 'a' }));
    const before = base.sources();
    base.pipe(withDb);
    expect(base.sources()).toEqual(before);
    expect(Object.keys(base)).toEqual([]);
  });

  it('propagates a throw from the function unchanged', () => {
    const failure = new Error('boom');
    expect(() =>
      tinfra.pipe(() => {
        throw failure;
      }),
    ).toThrow(failure);
  });

  it('lets a later bind see the bindings of a derived stack', async () => {
    const seen: string[] = [];
    const t = tinfra
      .pipe(withDb)
      .pipe((project) => project.bind('cache', external({ url: 'c' })))
      .pipe((project) =>
        project.bind('api', (handles) => {
          seen.push(...Object.keys(handles));
          return external({ url: 'a' });
        }),
      );
    await using env = await t.start({ needs: ['api'] });
    expect(env).toBeDefined();
    expect(seen.toSorted()).toEqual(['cache', 'db']);
  });

  it('keeps the redefinition rules of bind: a name cannot be bound twice', () => {
    expect(() => tinfra.pipe(withDb).pipe(withDb)).toThrow(/db/);
  });
});
