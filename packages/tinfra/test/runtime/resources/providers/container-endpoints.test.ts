import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import type { ContainerRuntime, ContainerSpec } from '../../../../src/runtime/resources/containers';
import { withSession } from '../../../../src/runtime/execution';
import { container } from '../../../../src/runtime/resources/providers';

function platform(ports: Readonly<Record<number, number>>) {
  const started: ContainerSpec[] = [];
  const runtime: ContainerRuntime = {
    async run(spec) {
      started.push(spec);
      return {
        id: 'c1',
        host: '127.0.0.1',
        ports,
        exec: async () => ({ exitCode: 0, stdout: '' }),
        logs: async () => '',
        remove: async () => {},
      };
    },
    build: async () => 'x',
    listByLabel: async () => [],
    list: async () => [],
    removeAll: async () => {},
  };
  return { runtime, started };
}

const exec = { type: 'exec', command: ['true'], timeoutMs: 1000 } as const;
const http = { protocol: 'http', port: 8080 } as const;
const grpc = { protocol: 'grpc', port: 50051 } as const;

// The types forbid these calls, so they go through `Reflect.apply`.
const call = (options: object) => () => {
  Reflect.apply(container, undefined, [{ image: 'x', ...options }]);
};

describe('container endpoints', () => {
  it('outputs one address per endpoint, written as its protocol takes it', async () => {
    const { runtime, started } = platform({ 8080: 49001, 50051: 49002 });
    const api = container({ image: 'x', endpoints: { url: http, inventory: grpc }, ready: exec });
    const outputs = await withSession({ api }, async (session) => session.outputs.api, {
      capabilities: { containers: runtime },
    });
    expect(outputs).toEqual({ url: 'http://127.0.0.1:49001', inventory: '127.0.0.1:49002' });
    expect(started[0]?.ports).toEqual([8080, 50051]);
    expect(started[0]?.hostPorts).toBeUndefined();
  });

  it('publishes a shared container port once, with the one host port asked for', async () => {
    const { runtime, started } = platform({ 8080: 18080 });
    const app = container({
      image: 'x',
      endpoints: { url: { ...http, hostPort: 18080 }, admin: { protocol: 'tcp', port: 8080 } },
      expose: { origin: ({ port }) => `origin:${port}` },
      ready: exec,
    });
    const outputs = await withSession({ app }, async (session) => session.outputs.app, {
      capabilities: { containers: runtime },
    });
    expect(started[0]).toMatchObject({ ports: [8080], hostPorts: { 8080: 18080 } });
    expect(outputs).toEqual({
      url: 'http://127.0.0.1:18080',
      admin: '127.0.0.1:18080',
      origin: 'origin:18080',
    });
  });

  it('has no outputs and publishes nothing without endpoints', async () => {
    const { runtime, started } = platform({});
    const job = container({ image: 'x', ready: exec });
    const outputs = await withSession({ job }, async (session) => session.outputs.job, {
      capabilities: { containers: runtime },
    });
    expect(outputs).toEqual({});
    expect(started[0]?.ports).toEqual([]);
  });

  it('probes the named HTTP endpoint and no other', async () => {
    const asked: string[] = [];
    const server = createServer((request, response) => {
      asked.push(request.url ?? '');
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('No server port');
    const { port } = address;
    const { runtime } = platform({ 8080: port, 50051: 1 });
    const api = container({
      image: 'x',
      endpoints: { inventory: grpc, url: http },
      ready: { type: 'http', path: '/health', endpoint: 'url', timeoutMs: 2000 },
    });
    try {
      await withSession({ api }, async () => {}, { capabilities: { containers: runtime } });
    } finally {
      server.close();
    }
    expect(asked).toEqual(['/health']);
  });
});

const declaring = (endpoints: object) => call({ endpoints, ready: exec });

/** What `container()` throws for options that the types forbid. */
function rejection(options: object): unknown {
  try {
    call(options)();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('container endpoint declarations', () => {
  it.each([
    ['"endpoints" must be an object', { endpoints: null }],
    ['"endpoints" must be an object', { endpoints: [http] }],
    ['Endpoint "url" must be an object', { endpoints: { url: null } }],
    ['"mounts" must be a list', { mounts: null }],
    ['"mounts" must be a list', { mounts: { type: 'volume', target: '/data' } }],
    ['"mounts" has the type', { mounts: [null] }],
    ['"expose" must be an object', { expose: null }],
    ['"expose" must be an object', { expose: [] }],
    ['"url" must be a function', { endpoints: { url: http }, expose: { url: 'x' } }],
    ['"capAdd" must be a list of strings', { capAdd: 'SYS_ADMIN' }],
    ['"image" must be a non-empty string', { image: null }],
    ['"ready" must be an object', { ready: null }],
    ['ready.command needs a program', { ready: { type: 'exec', command: [] } }],
    ['ready.type is', { ready: { type: 'ping' } }],
    ['local absolute path', { ready: { type: 'http', path: '//elsewhere' } }],
    ['stopTimeoutMs', { stopTimeoutMs: -1 }],
  ])('refuses as invalid_options: %s', (message, options) => {
    const error = rejection({ ready: exec, ...options });
    expect(error).toMatchObject({ code: 'invalid_options' });
    expect(String(error)).toContain(message);
  });

  it('never picks a port when several could be meant', () => {
    const two = { url: http, inventory: grpc };
    expect(call({ endpoints: two })).toThrow('name one in ready.endpoint');
    expect(call({ endpoints: two, ready: exec, expose: { dsn: () => 'x' } })).toThrow(
      'could come from several ports',
    );
    expect(call({})).toThrow('needs an endpoint');
    expect(call({ ready: exec, expose: { dsn: () => 'x' } })).toThrow('needs an endpoint');
    const probe = { type: 'http', path: '/' };
    expect(call({ endpoints: two, ready: { ...probe, endpoint: 'inventory' } })).toThrow(
      'does not speak HTTP',
    );
    expect(call({ endpoints: two, ready: { ...probe, endpoint: 'uri' } })).toThrow(
      'not a declared endpoint',
    );
    expect(call({ endpoints: { inventory: grpc }, ready: probe })).toThrow('needs an endpoint');
  });

  it('names the retired options without repeating their values', () => {
    const retired = { port: 5432, hostPort: 1, binds: { '/secret': '/x' }, volumes: ['/data'] };
    expect(call(retired)).toThrow(
      /^container\(\) does not take "port", "hostPort", "binds", "volumes"$/,
    );
  });

  it('rejects endpoints no engine should receive', () => {
    expect(declaring({ url: { port: 1 } })).toThrow('needs a protocol');
    expect(declaring({ url: { protocol: 'http', port: 0 } })).toThrow('from 1 to 65535');
    expect(declaring({ url: { ...http, hostPort: 1.5 } })).toThrow('from 1 to 65535');
    expect(declaring({ url: { ...http, host: 'x' } })).toThrow('does not take "host"');
    expect(declaring({ client: http })).toThrow('reserved');
    expect(declaring({ a: { ...http, hostPort: 1000 }, b: { ...http, hostPort: 1001 } })).toThrow(
      'different host ports',
    );
    expect(declaring({ a: { ...http, hostPort: 1000 }, b: { ...grpc, hostPort: 1000 } })).toThrow(
      'two container ports',
    );
  });
});
