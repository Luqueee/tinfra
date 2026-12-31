import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { external } from '../../../../src/runtime/resources/providers';
import { handle, ref } from '../../../../src/runtime/resources';
import type { Lease } from '../../../../src/runtime/resources';

describe('external', () => {
  it('hands out its outputs and has nothing to release', async () => {
    const resource = external({ url: 'postgres://staging/app' });
    expect(resource.provider.ownership).toBe('borrowed');
    const outputs = await withSession({ db: resource }, async (session) => session.outputs.db);
    expect(outputs).toEqual({ url: 'postgres://staging/app' });
  });

  it('is found by the name it is bound to', async () => {
    const consumer = {
      kind: 'probe',
      inputs: { URL: ref(handle<{ url: string }>('db'), 'url') },
      config: {},
      provider: {
        kind: 'probe',
        ownership: 'owned' as const,
        outputs: ['seen'],
        async acquire(_config: object, inputs: Readonly<Record<string, string>>) {
          const lease: Lease<{ seen: string }> = {
            outputs: { seen: inputs.URL ?? '' },
            ready: async () => {},
            release: async () => {},
          };
          return lease;
        },
      },
    };
    const seen = async (url: string) =>
      withSession({ db: external({ url }), api: consumer }, async (s) => s.outputs.api?.seen);
    expect(await seen('postgres://one')).toBe('postgres://one');
    expect(await seen('postgres://two')).toBe('postgres://two');
  });

  it('keeps what is spoken at its outputs, and nothing when it is not said', () => {
    const endpoints = { url: { protocol: 'http' } } as const;
    expect(external({ url: 'x' }, { endpoints }).endpoints).toBe(endpoints);
    expect(external({ url: 'http://x' }).endpoints).toEqual({});
  });

  it.each<[string, object]>([
    ['another name', { endpoints: { admin: { protocol: 'http' } } }],
    ['an endpoint that is not an object', { endpoints: { url: 'http' } }],
    ['a port', { endpoints: { url: { protocol: 'http', port: 1 } } }],
    ['a protocol in upper case', { endpoints: { url: { protocol: 'HTTP' } } }],
    ['a list', { endpoints: [] }],
    ['an unknown option', { protocol: 'http' }],
  ])('rejects %s without repeating a value', (_, options) => {
    let thrown: unknown;
    try {
      Reflect.apply(external, undefined, [{ url: 'secret://token' }, options]);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'invalid_options' });
    expect(String(thrown)).not.toContain('secret');
  });
});
