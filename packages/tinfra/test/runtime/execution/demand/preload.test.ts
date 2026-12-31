import { describe, expect, it } from 'vitest';
import { onDemand } from '../../../../src/runtime/environment/core';
import { fromDefinition } from '../../../../src/runtime/environment/core/state';
import type { Resource } from '../../../../src/runtime/resources';

function resource(
  name: string,
  events: string[],
  rest: Partial<Resource> & { fail?: boolean } = {},
): Resource<{ url: string }> {
  const { fail = false, ...declared } = rest;
  return {
    kind: 'test',
    config: {},
    inputs: {},
    ...declared,
    provider: {
      kind: 'test',
      ownership: 'owned',
      outputs: ['url'],
      acquire: async () => {
        events.push(`acquire:${name}`);
        if (fail) throw new Error('cannot start');
        return { outputs: { url: name }, ready: async () => {}, release: async () => {} };
      },
    },
  };
}

/** An owner of `api`, which depends on a simulator that must be used and never was. */
function owner() {
  const events: string[] = [];
  const checked = () => {
    events.push('checked');
    return false;
  };
  const sim = resource('sim', events);
  const owned = onDemand({
    entries: new Map([
      ['sim', fromDefinition(sim, { expect: { used: checked } })],
      ['api', fromDefinition(resource('api', events, { dependsOn: [sim] }))],
      ['broken', fromDefinition(resource('broken', events, { fail: true }))],
      ['each', fromDefinition(resource('each', events), { fresh: 'test' })],
    ]),
    capabilities: {},
    generators: [],
  });
  return { owned, events };
}

const naming: unknown = expect.stringContaining('"sim"');
const unused = { code: 'expectation_failed', message: naming };

describe('preload', () => {
  it('does not check what nothing asked for', async () => {
    const { owned, events } = owner();
    await owned.preload(['api']);
    await owned.close({});
    expect(events).toEqual(['acquire:sim', 'acquire:api']);
  });

  it.each(['sim', 'api'])('checks it once "%s" is asked for, though it was up', async (name) => {
    const { owned, events } = owner();
    await owned.preload(['api']);
    await owned.get([name]);
    await owned.get([name]);
    await expect(owned.close({})).rejects.toMatchObject(unused);
    expect(events).toEqual(['acquire:sim', 'acquire:api', 'checked']);
  });

  it('does not count a request that failed', async () => {
    const { owned, events } = owner();
    await owned.preload(['sim']);
    await expect(owned.get(['api', 'broken'])).rejects.toThrow();
    await owned.close({});
    expect(events).not.toContain('checked');
  });

  it('opens once what is preloaded and asked for at the same time', async () => {
    const { owned, events } = owner();
    await Promise.all([owned.preload(['api']), owned.get(['api'])]);
    await expect(owned.close({})).rejects.toMatchObject(unused);
    expect(events).toEqual(['acquire:sim', 'acquire:api', 'checked']);
  });

  it.each([
    ['a name that is not bound', 'nope', 'unknown_binding'],
    ['a resource of each test', 'each', 'invalid_binding'],
  ])('refuses %s before acquiring', async (_why, name, code) => {
    const { owned, events } = owner();
    await expect(owned.preload(['sim', name])).rejects.toMatchObject({ code });
    await owned.close({});
    expect(events).toEqual([]);
  });
});
