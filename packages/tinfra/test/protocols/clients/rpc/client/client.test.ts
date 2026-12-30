import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { createServer as createProxy } from 'node:http';
import { basename, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createSecureServer, createServer } from 'node:http2';
import type { ServerHttp2Stream } from 'node:http2';
import { createFileRegistry, fromBinary } from '@bufbuild/protobuf';
import type { DescMethod, DescMethodUnary } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { expect, it } from 'vitest';
import { grpc } from '../../../../../src/protocols/clients/rpc';

const bytes = await readFile(
  new URL('../../../../sources/compiler/fixtures/descriptors/complete.pb', import.meta.url),
);
const registry = createFileRegistry(fromBinary(FileDescriptorSetSchema, bytes));
function isUnary(candidate: DescMethod): candidate is DescMethodUnary {
  return candidate.methodKind === 'unary';
}
function fixtureMethod() {
  const found = registry.getService('fixture.Tree')?.methods.find((item) => item.name === 'Get');
  if (!found || !isUnary(found)) throw new Error('Missing fixture method');
  return found;
}
const method = fixtureMethod();

async function server(mode: 'ok' | 'invalid' | 'failure' | 'failure-invalid' | 'slow') {
  const instance = createServer();
  instance.on('stream', (stream: ServerHttp2Stream, headers) => {
    if (mode !== 'slow') {
      expect(headers['request-evidence']).toBe('request');
      expect(headers['request-bin']).toBe('AP8=');
    }
    stream.on('error', () => {});
    const request: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => request.push(chunk));
    stream.on('end', () => {
      stream.respond(
        {
          ':status': 200,
          'content-type': 'application/grpc',
          'response-evidence': 'header',
          'response-bin': 'AP8=',
        },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () =>
        stream.sendTrailers({
          'grpc-status': mode.startsWith('failure') ? '3' : '0',
          'grpc-message': 'rejected',
          'trailer-evidence': 'trailer',
          'trailer-bin': 'AQI=',
        }),
      );
      if (mode === 'slow') return;
      const payload = mode.includes('invalid')
        ? Buffer.from([255])
        : Buffer.concat(request).subarray(5);
      const frame = Buffer.alloc(5);
      frame.writeUInt32BE(payload.length, 1);
      stream.write(Buffer.concat([frame, payload]));
      // A real delay proves decoding cannot outrun trailers arriving later.
      setTimeout(() => stream.end(), 20);
    });
  });
  const listening = once(instance, 'listening');
  instance.listen(0, '127.0.0.1');
  await listening;
  const address = instance.address();
  if (!address || typeof address === 'string') throw new Error('Missing server address');
  return { instance, url: `http://127.0.0.1:${address.port}` };
}

it.each(['ok', 'invalid', 'failure', 'failure-invalid'] as const)(
  'preserves %s status and evidence',
  async (mode) => {
    const peer = await server(mode);
    const client = grpc.client({ baseUrl: peer.url, security: { kind: 'insecure' } });
    try {
      const input = {
        value: -9223372036854775808n,
        limit: 18446744073709551615n,
        choice: { case: 'data' as const, value: Buffer.from([0, 255]) },
        status: 1,
      };
      const result = await client.bind(method).result(input, {
        metadata: { 'request-evidence': ['request'], 'request-bin': [new Uint8Array([0, 255])] },
      });
      expect(result.headers['response-evidence']).toEqual(['header']);
      expect(result.headers['response-bin']).toEqual([Buffer.from([0, 255])]);
      expect(result.trailers['trailer-evidence']).toEqual(['trailer']);
      expect(result.trailers['trailer-bin']).toEqual([Buffer.from([1, 2])]);
      expect(result.status.code).toBe(mode.startsWith('failure') ? 3 : 0);
      if (mode === 'ok' || mode === 'failure') expect(result.data).toMatchObject(input);
      if (mode !== 'ok') expect('error' in result).toBe(true);
      if (mode === 'failure-invalid' && 'error' in result)
        expect(result.decodeError).toBeInstanceOf(Error);
      if (mode === 'failure') {
        await expect(
          client.bind(method).call(input, {
            metadata: {
              'request-evidence': ['request'],
              'request-bin': [new Uint8Array([0, 255])],
            },
          }),
        ).rejects.toMatchObject({ result: { status: { code: 3 } } });
      }
      if (mode === 'ok') {
        const absent = await client.bind(method).result(
          {},
          {
            metadata: {
              'request-evidence': ['request'],
              'request-bin': [new Uint8Array([0, 255])],
            },
          },
        );
        expect(absent.data).toMatchObject({ choice: { case: undefined } });
        expect(absent.data).not.toHaveProperty('limit');
      }
    } finally {
      await client[Symbol.asyncDispose]();
      const closed = once(peer.instance, 'close');
      peer.instance.close();
      await closed;
    }
  },
);

it('requires explicit security compatible with the endpoint and complete client credentials', () => {
  expect(() =>
    grpc.client({ baseUrl: 'https://localhost:5000', security: { kind: 'insecure' } }),
  ).toThrow();
  expect(() =>
    grpc.client({ baseUrl: 'http://localhost:5000', security: { kind: 'tls' } }),
  ).toThrow();
  expect(() =>
    grpc.client({
      baseUrl: 'https://localhost:5000',
      security: { kind: 'tls', cert: 'certificate' },
    }),
  ).toThrow();
  expect(() =>
    grpc.client({ baseUrl: 'https://user:secret@localhost:5000', security: { kind: 'tls' } }),
  ).toThrow();
});

const rpcWorkspace = fileURLToPath(new URL('../../../../..', import.meta.url));
let endpointBundle: Promise<string> | undefined;
function bundleEndpointFixture(): Promise<string> {
  return (endpointBundle ??= promisify(execFile)(
    'bun',
    [
      'build',
      './src/protocols/clients/rpc/client/create.ts',
      '--target=node',
      '--packages=external',
    ],
    { cwd: rpcWorkspace },
  ).then(({ stdout }) => stdout));
}

it.each([
  ['http://localhost', 'insecure', 'localhost:80'],
  ['http://localhost:80', 'insecure', 'localhost:80'],
  ['http://127.0.0.1', 'insecure', '127.0.0.1:80'],
  ['http://[::1]', 'insecure', '::1:80'],
  ['http://[::1]:8080', 'insecure', '::1:8080'],
  ['https://localhost', 'tls', 'localhost:443'],
  ['https://localhost:443', 'tls', 'localhost:443'],
  ['https://127.0.0.1:8443', 'tls', '127.0.0.1:8443'],
  ['https://[::1]', 'tls', '::1:443'],
  ['https://[::1]:8443', 'tls', '::1:8443'],
] as const)('uses the effective port for %s', async (baseUrl, kind, target) => {
  const targets: string[] = [];
  const proxy = createProxy();
  proxy.on('connect', (request, socket) => {
    targets.push(request.url ?? '');
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
  });
  const listening = once(proxy, 'listening');
  proxy.listen(0, '127.0.0.1');
  await listening;
  const address = proxy.address();
  if (!address || typeof address === 'string') throw new Error('Missing proxy address');
  try {
    const bundle = await bundleEndpointFixture();
    const script = `
      ${bundle}
      import { readFile } from 'node:fs/promises';
      import { createFileRegistry, fromBinary as decodeDescriptor } from '@bufbuild/protobuf';
      import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
      const bytes = await readFile(new URL(${JSON.stringify(new URL('../../../../sources/compiler/fixtures/descriptors/complete.pb', import.meta.url).href)}));
      const method = createFileRegistry(decodeDescriptor(FileDescriptorSetSchema, bytes))
        .getService('fixture.Tree').methods.find(item => item.name === 'Get');
      const probe = client({ baseUrl: ${JSON.stringify(baseUrl)}, security: { kind: ${JSON.stringify(kind)} } });
      try {
        console.error(JSON.stringify((await probe.bind(method).result({}, { timeoutMs: 500 })).status));
      } finally {
        await probe[Symbol.asyncDispose]();
      }
    `;
    const { stderr } = await promisify(execFile)(
      'node',
      ['--input-type=module', '--eval', script],
      {
        cwd: rpcWorkspace,
        env: {
          ...process.env,
          PATH: process.env.PATH?.split(delimiter)
            .filter((entry) => !basename(entry).startsWith('bun-node-'))
            .join(delimiter),
          grpc_proxy: `http://127.0.0.1:${address.port}`,
          no_grpc_proxy: '',
          no_proxy: '',
        },
        timeout: 5000,
      },
    );
    expect(targets.length, stderr).toBeGreaterThan(0);
    expect(targets.every((value) => value === target)).toBe(true);
  } finally {
    const closed = once(proxy, 'close');
    proxy.close();
    await closed;
  }
});

it('cancels, expires and closes the channel', async () => {
  const peer = await server('slow');
  const client = grpc.client({ baseUrl: peer.url, security: { kind: 'insecure' } });
  try {
    const unary = client.bind(method);
    const controller = new AbortController();
    const pending = unary.result({}, { signal: controller.signal });
    controller.abort();
    expect((await pending).status.code).toBe(1);
    expect((await unary.result({}, { timeoutMs: 20 })).status.code).toBe(4);
    await client[Symbol.asyncDispose]();
    await expect(unary.result({})).rejects.toThrow('disposed');
    await expect(unary.call({})).rejects.toThrow('disposed');
  } finally {
    await client[Symbol.asyncDispose]();
    await new Promise<void>((resolve) => peer.instance.close(() => resolve()));
  }
});

it.each(['localhost', '127.0.0.1'])(
  'uses explicit TLS trust for %s and rejects an untrusted certificate',
  async (host) => {
    const cert = await readFile(new URL('../fixtures/localhost-cert.pem', import.meta.url));
    const key = await readFile(new URL('../fixtures/localhost-key.pem', import.meta.url));
    const instance = createSecureServer({ cert, key });
    instance.on('tlsClientError', () => {});
    instance.on('stream', (stream: ServerHttp2Stream) => {
      const request: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => request.push(chunk));
      stream.on('end', () => {
        stream.respond(
          { ':status': 200, 'content-type': 'application/grpc' },
          { waitForTrailers: true },
        );
        stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
        stream.end(Buffer.concat(request));
      });
      stream.on('error', () => {});
    });
    const listening = once(instance, 'listening');
    instance.listen(0, '127.0.0.1');
    await listening;
    const address = instance.address();
    if (!address || typeof address === 'string') throw new Error('Missing TLS server address');
    const baseUrl = `https://${host}:${address.port}`;
    const trusted = grpc.client({ baseUrl, security: { kind: 'tls', ca: cert } });
    const untrusted = grpc.client({ baseUrl, security: { kind: 'tls' } });
    try {
      expect(await trusted.bind(method).call({ value: 7n }, { timeoutMs: 1000 })).toMatchObject({
        value: 7n,
      });
      expect((await untrusted.bind(method).result({}, { timeoutMs: 1000 })).status.code).not.toBe(
        0,
      );
    } finally {
      await trusted[Symbol.asyncDispose]();
      await untrusted[Symbol.asyncDispose]();
      const closed = once(instance, 'close');
      instance.close();
      await closed;
    }
  },
);

it('rejects a trusted certificate without the target IP subjectAltName', async () => {
  const cert = await readFile(new URL('../fixtures/dns-only-cert.pem', import.meta.url));
  const key = await readFile(new URL('../fixtures/localhost-key.pem', import.meta.url));
  const instance = createSecureServer({ cert, key });
  instance.on('tlsClientError', () => {});
  instance.on('stream', (stream: ServerHttp2Stream) => {
    const request: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => request.push(chunk));
    stream.on('end', () => {
      stream.respond(
        { ':status': 200, 'content-type': 'application/grpc' },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
      stream.end(Buffer.concat(request));
    });
    stream.on('error', () => {});
  });
  const listening = once(instance, 'listening');
  instance.listen(0, '127.0.0.1');
  await listening;
  const address = instance.address();
  if (!address || typeof address === 'string') throw new Error('Missing TLS server address');
  const client = grpc.client({
    baseUrl: `https://127.0.0.1:${address.port}`,
    security: { kind: 'tls', ca: cert },
  });
  try {
    const result = await client.bind(method).result({}, { timeoutMs: 1000 });
    expect(result.status.code).not.toBe(0);
    expect(result.status.message).toMatch(/altname|certificate/i);
  } finally {
    await client[Symbol.asyncDispose]();
    const closed = once(instance, 'close');
    instance.close();
    await closed;
  }
});

it.each([
  ['127.0.0.1', 'dual-ip-cert.pem', true],
  ['[::1]', 'dual-ip-cert.pem', true],
  ['127.0.0.1', 'wrong-ip-cert.pem', false],
  ['[::1]', 'wrong-ip-cert.pem', false],
  ['[::1]', 'dns-only-cert.pem', false],
] as const)('verifies %s against %s', async (host, fixture, matches) => {
  const cert = await readFile(new URL(`../fixtures/${fixture}`, import.meta.url));
  const key = await readFile(new URL('../fixtures/localhost-key.pem', import.meta.url));
  const instance = createSecureServer({ cert, key });
  instance.on('tlsClientError', () => {});
  let authority: string | undefined;
  instance.on('stream', (stream: ServerHttp2Stream, headers) => {
    authority = headers[':authority'];
    const request: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => request.push(chunk));
    stream.on('end', () => {
      stream.respond(
        { ':status': 200, 'content-type': 'application/grpc' },
        { waitForTrailers: true },
      );
      stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
      stream.end(Buffer.concat(request));
    });
    stream.on('error', () => {});
  });
  const listening = once(instance, 'listening');
  instance.listen(0, '::');
  await listening;
  const address = instance.address();
  if (!address || typeof address === 'string') throw new Error('Missing TLS server address');
  const target = `${host}:${address.port}`;
  const client = grpc.client({ baseUrl: `https://${target}`, security: { kind: 'tls', ca: cert } });
  const untrusted = grpc.client({ baseUrl: `https://${target}`, security: { kind: 'tls' } });
  try {
    const result = await client.bind(method).result({ value: 7n }, { timeoutMs: 1000 });
    expect(result.status.code === 0).toBe(matches);
    if (matches) expect(authority).toBe(target);
    expect((await untrusted.bind(method).result({}, { timeoutMs: 1000 })).status.code).not.toBe(0);
  } finally {
    await client[Symbol.asyncDispose]();
    await untrusted[Symbol.asyncDispose]();
    const closed = once(instance, 'close');
    instance.close();
    await closed;
  }
});
