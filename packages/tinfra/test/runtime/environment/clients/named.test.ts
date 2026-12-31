import { expect, it } from 'vitest';
import { external } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';

/** A resource with an HTTP `url` and a gRPC `inventory` endpoint that records its lifetime. */
function api(events: string[]) {
  return {
    kind: 'fake',
    config: {},
    inputs: {},
    endpoints: { url: { protocol: 'http' }, inventory: { protocol: 'grpc' } },
    provider: {
      kind: 'fake',
      ownership: 'owned' as const,
      outputs: ['url', 'inventory'],
      acquire: async () => {
        events.push('acquire');
        return {
          outputs: { url: 'http://api', inventory: 'api:50051' },
          ready: async () => {},
          release: async () => void events.push('release'),
        };
      },
    },
  };
}

/** A factory of a client that records when it is made and closed. */
function recorded(events: string[], name: string) {
  return async ({ url }: Readonly<Record<string, string>>) => {
    events.push(`open:${name}`);
    return { url, [Symbol.asyncDispose]: async () => void events.push(`close:${name}`) };
  };
}

/** A factory with whatever a third party states as its endpoint. */
function withEndpoint(endpoint: unknown) {
  return Object.assign(async () => 'made', { endpoint });
}

function needs<const Protocol extends string>(protocol: Protocol, name?: string) {
  return Object.assign(async () => protocol, {
    endpoint: { protocol, ...(name === undefined ? {} : { name }) },
  });
}

it('gives the primary client and each alias, and closes them all before the resource', async () => {
  const events: string[] = [];
  const project = tinfra.bind('api', api(events), {
    client: recorded(events, 'main'),
    clients: { url: recorded(events, 'url'), audit: recorded(events, 'audit') },
  });
  const env = await project.start({ needs: ['api'] });
  expect(env.values.api.client.url).toBe('http://api');
  expect(Object.keys(env.values.api.clients)).toEqual(['url', 'audit']);
  expect(env.values.api.url).toBe('http://api');
  await env[Symbol.asyncDispose]();
  expect(events.slice(0, 4)).toEqual(['acquire', 'open:main', 'open:url', 'open:audit']);
  expect(events.slice(4, 7).toSorted()).toEqual(['close:audit', 'close:main', 'close:url']);
  expect(events.slice(7)).toEqual(['release']);
});

it('adds no client or clients that the binding did not ask for', async () => {
  const named = tinfra.bind('api', api([]), { clients: { admin: recorded([], 'admin') } });
  await using first = await named.start({ needs: ['api'] });
  expect(Object.keys(first.values.api).toSorted()).toEqual(['clients', 'inventory', 'url']);
  const plain = tinfra.bind('api', api([]), { clients: {} });
  await using second = await plain.start({ needs: ['api'] });
  expect(Object.keys(second.values.api).toSorted()).toEqual(['inventory', 'url']);
});

it('closes the clients already made when a later factory fails, then releases', async () => {
  const events: string[] = [];
  const project = tinfra.bind('api', api(events), {
    client: recorded(events, 'main'),
    clients: {
      broken: async () => {
        throw new Error('factory failed');
      },
      never: recorded(events, 'never'),
    },
  });
  await expect(project.start({ needs: ['api'] })).rejects.toThrow('factory failed');
  expect(events).toEqual(['acquire', 'open:main', 'close:main', 'release']);
});

it('closes the clients already made when the start is cancelled during a later one', async () => {
  const events: string[] = [];
  const controller = new AbortController();
  const project = tinfra.bind('api', api(events), {
    client: recorded(events, 'main'),
    clientScope: 'test',
    clients: {
      slow: (_outputs, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          controller.abort(new Error('cancelled'));
        }),
    },
  });
  await expect(project.start({ needs: ['api'], signal: controller.signal })).rejects.toThrow(
    'cancelled',
  );
  expect(events).toEqual(['acquire', 'open:main', 'close:main', 'release']);
});

it('makes every client of a test-scoped binding once per test', async () => {
  const events: string[] = [];
  const project = tinfra.bind('api', api(events), {
    clientScope: 'test',
    client: recorded(events, 'main'),
    clients: { admin: recorded(events, 'admin') },
  });
  const session = await project.runtime.session(['api']);
  expect(Object.keys(session.values.api).toSorted()).toEqual(['inventory', 'url']);
  const first = await session.test(['api']);
  const second = await session.test(['api']);
  expect(first.values.api.clients.admin).not.toBe(second.values.api.clients.admin);
  await first.close();
  expect(events.filter((event) => event.startsWith('close')).toSorted()).toEqual([
    'close:admin',
    'close:main',
  ]);
  await second.close();
  await session.close();
  expect(events.filter((event) => event.startsWith('close'))).toHaveLength(4);
  expect(events.at(-1)).toBe('release');
});

it('makes the clients of an isolated binding from its copy and closes them before it', async () => {
  const events: string[] = [];
  const copies = {
    prepare: async () => ({ outputs: {}, release: async () => {} }),
    fork: async () => ({
      outputs: { url: 'http://copy', inventory: 'copy:50051' },
      release: async () => void events.push('release:copy'),
    }),
  };
  const project = tinfra.bind(
    'api',
    { ...api(events), isolation: copies },
    {
      isolate: 'test',
      client: recorded(events, 'main'),
      clients: { admin: recorded(events, 'admin') },
    },
  );
  const env = await project.start({ needs: ['api'] });
  expect(env.values.api.client.url).toBe('http://copy');
  expect(env.values.api.clients.admin.url).toBe('http://copy');
  await env[Symbol.asyncDispose]();
  expect(events.indexOf('release:copy')).toBeGreaterThan(events.indexOf('close:main'));
  expect(events.indexOf('release:copy')).toBeGreaterThan(events.indexOf('close:admin'));
});

it.each([
  ['the endpoint speaks another protocol', needs('grpc', 'url'), 'declares it as http'],
  ['it has no endpoint of that name', needs('http', 'admin'), 'no endpoint with that name'],
  ['the default url speaks another protocol', needs('grpc'), 'the grpc endpoint "url"'],
])('refuses a client before acquiring anything when %s', async (_why, factory, message) => {
  const events: string[] = [];
  const primary = tinfra.bind('api', api(events), { client: factory });
  await expect(primary.start({ needs: ['api'] })).rejects.toThrow(message);
  const alias = tinfra.bind('api', api(events), { clients: { admin: factory } });
  await expect(alias.start({ needs: ['api'] })).rejects.toThrow('client "admin"');
  expect(events).toEqual([]);
});

it('takes a named endpoint and rechecks it on the replacement of with()', async () => {
  const events: string[] = [];
  const project = tinfra.bind('api', api(events), {
    clients: { stock: needs('grpc', 'inventory') },
  });
  await using env = await project.start({ needs: ['api'] });
  expect(env.values.api.clients.stock).toBe('grpc');
  const bare = project.with({ api: external({ url: 'http://x', inventory: 'x:1' }) });
  await expect(bare.start({ needs: ['api'] })).rejects.toThrow('no endpoint with that name');
  const declared = project.with({
    api: external(
      { url: 'http://x', inventory: 'x:1' },
      { endpoints: { inventory: { protocol: 'grpc' } } },
    ),
  });
  await using borrowed = await declared.start({ needs: ['api'] });
  expect(borrowed.values.api.clients.stock).toBe('grpc');
  expect(events).toEqual(['acquire']);
});

it.each(['client', 'clients'])('reserves the output name %s', async (name) => {
  const project = tinfra.bind('api', external({ [name]: 'x' }));
  await expect(project.start({ needs: ['api'] })).rejects.toThrow('reserved name');
});

it.each([
  ['a null map', null, 'map output names'],
  ['a list', [], 'map output names'],
  ['a name that is no output', { 'http://u:secret@h': { protocol: 'http' } }, 'one of its outputs'],
  ['a null endpoint', { url: null }, 'endpoint "url" needs a protocol'],
  ['an address as protocol', { url: { protocol: 'http://u:secret@h' } }, 'needs a protocol'],
])('refuses endpoint metadata with %s before acquiring', async (_why, endpoints, message) => {
  const events: string[] = [];
  const resource = api(events);
  Reflect.set(resource, 'endpoints', endpoints);
  const project = tinfra.bind('api', resource);
  const error: unknown = await project.start({ needs: ['api'] }).catch((thrown: unknown) => thrown);
  expect(error).toMatchObject({ code: 'invalid_binding' });
  expect(String(error)).toContain(message);
  expect(String(error)).not.toContain('secret');
  expect(events).toEqual([]);
});

/** What binding with `options` throws, as plain JavaScript can write them. */
function refusalOf(options: unknown): unknown {
  try {
    Reflect.apply(tinfra.bind.bind(tinfra), undefined, ['api', api([]), options]);
  } catch (error) {
    return error;
  }
  return undefined;
}

it.each([
  ['a client that is no function', { client: 'http' }],
  ['a null client', { client: null }],
  ['a list of clients', { clients: [] }],
  ['an alias without a factory', { clients: { admin: 1 } }],
  ['an empty alias', { clients: { '': needs('http') } }],
  ['a null endpoint name', { client: withEndpoint({ protocol: 'http', name: null }) }],
  ['an empty endpoint name', { client: withEndpoint({ protocol: 'http', name: '' }) }],
  ['an address as protocol', { client: withEndpoint({ protocol: 'http://u:secret@h' }) }],
])('refuses %s when it is bound', (_why, options) => {
  const error = refusalOf(options);
  expect(error).toMatchObject({ code: 'invalid_binding' });
  expect(String(error)).not.toContain('secret');
});

it('keeps the aliases of an included project', async () => {
  const events: string[] = [];
  const child = tinfra.bind('api', api(events), {
    clients: { admin: recorded(events, 'admin') },
  });
  await using env = await tinfra.include('shop', child).start({ needs: ['shop-api'] });
  expect(env.values['shop-api'].clients.admin.url).toBe('http://api');
});

const bound = (alias: string) =>
  tinfra.bind('api', api([]), { clients: { [alias]: recorded([], alias) } });

it('refuses two compositions that end in one name, and keeps the aliases of the first', async () => {
  const project = tinfra.include('shop', tinfra.include('admin', bound('first')));
  expect(() => project.include('shop-admin', bound('second'))).toThrow('"shop-admin-api"');
  await using env = await project.start({ needs: ['shop-admin-api'] });
  expect(Object.keys(env.values['shop-admin-api'].clients)).toEqual(['first']);
});
