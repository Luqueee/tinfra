import { ref } from '../../../src';
import type { Ref, Resource } from '../../../src';
import { describe, expect, it } from 'vitest';
import { tinfra } from '../../../src/runtime/environment';

type Outputs = { url: string; seen: string };

/** A resource whose `seen` output echoes the inputs it received. */
function echo(name: string, inputs: Record<string, string | Ref> = {}): Resource<Outputs> {
  return {
    kind: 'echo',
    config: {},
    inputs,
    provider: {
      kind: 'echo',
      ownership: 'owned',
      outputs: ['url', 'seen'],
      async acquire(_config, received) {
        return {
          outputs: { url: `url:${name}`, seen: Object.values(received).join(',') },
          ready: async () => {},
          release: async () => {},
        };
      },
    },
  };
}

const project = (name: string) =>
  tinfra
    .bind('db', echo(`${name}-db`))
    .bind('api', ({ db }) => echo(`${name}-api`, { DB: ref(db, 'url') }));

describe('include', () => {
  it('gives two projects with the same names their own prefix, and their references follow', async () => {
    const both = tinfra.include('billing', project('billing')).include('web', project('web'));
    {
      await using env = await both.start({ needs: ['billing-api', 'web-api'] });
      expect(env.values['billing-api'].seen).toBe('url:billing-db');
      expect(env.values['web-api'].seen).toBe('url:web-db');
    }
  });

  it('leaves the project working on its own', async () => {
    const alone = project('billing');
    tinfra.include('billing', alone);
    await using env = await alone.start({ needs: ['api'] });
    expect(env.values.api.seen).toBe('url:billing-db');
  });

  it('passes the values a value binding needs under their prefixed names', async () => {
    const withValue = project('p').value('label', ({ api }) => `got ${api.url}`, {
      scope: 'session',
      needs: ['api'],
    });
    await using env = await tinfra.include('p', withValue).start({ needs: ['p-label'] });
    expect(env.values['p-label']).toBe('got url:p-api');
  });

  it('rejects a clash after prefixing, naming both names', () => {
    const taken = tinfra.bind('a-api', echo('x'));
    expect(() => taken.include('a', project('a'))).toThrow(/"api" of "a" as "a-api"/);
  });

  it('rejects a prefix that is not a valid name', () => {
    expect(() => tinfra.include('Bad_Prefix', project('a'))).toThrow('Prefix "Bad_Prefix"');
  });
});
