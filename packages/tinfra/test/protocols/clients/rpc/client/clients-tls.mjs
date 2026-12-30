import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createSecureServer, createServer } from 'node:http2';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileRegistry, fromBinary } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { grpc } from 'tinfra/protocols';

const registry = createFileRegistry(
  fromBinary(FileDescriptorSetSchema, await readFile('./clients-tls/complete.pb')),
);
const method = registry.getService('fixture.Tree')?.methods.find((item) => item.name === 'Get');
if (!method || method.methodKind !== 'unary') throw new Error('Missing fixture method');
const key = await readFile('./clients-tls/localhost-key.pem');

/** @param {import('node:http2').ServerHttp2Stream} stream */
function echoUnary(stream) {
  /** @type {Buffer[]} */
  const chunks = [];
  stream.on('error', () => {});
  stream.on('data', (chunk) => {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  });
  stream.on('end', () => {
    stream.respond(
      { ':status': 200, 'content-type': 'application/grpc' },
      { waitForTrailers: true },
    );
    stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
    stream.end(Buffer.concat(chunks));
  });
}

async function checkUnixSocket() {
  if (process.platform === 'win32') {
    assert.throws(
      () => grpc.client({ socketPath: '/private/rpc.sock', security: { kind: 'insecure' } }),
      /not supported on Windows/,
    );
    return;
  }
  const directory = await mkdtemp(join(tmpdir(), 'tinfra-rpc-socket-'));
  const socketPath = join(directory, 'rpc.sock');
  const server = createServer();
  server.on('stream', echoUnary);
  const listening = once(server, 'listening');
  server.listen(socketPath);
  await listening;
  const client = grpc.client({ socketPath, security: { kind: 'insecure' } });
  try {
    const result = await client.bind(method).call({ value: 42n }, { timeoutMs: 2_000 });
    assert.equal(result.value, 42n);
  } finally {
    await client[Symbol.asyncDispose]();
    const closed = once(server, 'close');
    server.close();
    await closed;
    await rm(directory, { recursive: true, force: true });
  }
}

await checkUnixSocket();

/** @param {{ fixture: string, target: string, valid: boolean, cert: Buffer, getAuthority: () => string | undefined, mutual: boolean }} options */
async function checkCase({ fixture, target, valid, cert, getAuthority, mutual }) {
  const client = grpc.client({
    baseUrl: `https://${target}`,
    security: { kind: 'tls', ca: cert, ...(mutual ? { cert, key } : {}) },
  });
  const untrusted = grpc.client({ baseUrl: `https://${target}`, security: { kind: 'tls' } });
  try {
    const result = await client.bind(method).result({ value: 7n }, { timeoutMs: 2000 });
    assert.equal(result.status.code === 0, valid, `${fixture} ${target}: ${result.status.message}`);
    if (valid) assert.equal(getAuthority(), target);
    assert.notEqual((await untrusted.bind(method).result({}, { timeoutMs: 2000 })).status.code, 0);
    if (mutual) await checkNoClientCert(target, cert);
  } finally {
    await client[Symbol.asyncDispose]();
    await untrusted[Symbol.asyncDispose]();
  }
}
/** @param {string} target @param {Buffer} cert */
async function checkNoClientCert(target, cert) {
  const client = grpc.client({ baseUrl: `https://${target}`, security: { kind: 'tls', ca: cert } });
  try {
    assert.notEqual((await client.bind(method).result({}, { timeoutMs: 2000 })).status.code, 0);
  } finally {
    await client[Symbol.asyncDispose]();
  }
}

/** @param {string} fixture @param {Array<[string, boolean]>} expectations @param {boolean} mutual */
async function checkFixture(fixture, expectations, mutual = false) {
  const cert = await readFile(`./clients-tls/${fixture}`);
  const server = createSecureServer({
    key,
    cert,
    ...(mutual ? { ca: cert, requestCert: true, rejectUnauthorized: true } : {}),
  });
  server.on('tlsClientError', () => {});
  /** @type {string | undefined} */
  let authority;
  server.on('stream', (stream, headers) => {
    authority = headers[':authority'];
    echoUnary(stream);
  });
  const listening = once(server, 'listening');
  server.listen(0, '::');
  await listening;
  try {
    for (const [host, valid] of expectations)
      await checkCase({
        fixture,
        target: `${host}:${server.address().port}`,
        valid,
        cert,
        getAuthority: () => authority,
        mutual,
      });
  } finally {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
}

for (const [fixture, expectations] of [
  [
    'dual-ip-cert.pem',
    [
      ['127.0.0.1', true],
      ['[::1]', true],
      ['localhost', true],
    ],
  ],
  [
    'wrong-ip-cert.pem',
    [
      ['127.0.0.1', false],
      ['[::1]', false],
      ['localhost', false],
    ],
  ],
  [
    'dns-only-cert.pem',
    [
      ['127.0.0.1', false],
      ['[::1]', false],
      ['localhost', true],
    ],
  ],
])
  await checkFixture(fixture, expectations);
await checkFixture(
  'dual-ip-cert.pem',
  [
    ['127.0.0.1', true],
    ['[::1]', true],
  ],
  true,
);
