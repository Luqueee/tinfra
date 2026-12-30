import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer as createProxy } from 'node:http';
import { createSecureServer } from 'node:http2';
import { connect } from 'node:net';
import { createFileRegistry, fromBinary } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { grpc } from 'tinfra/protocols';

const [descriptorPath, certPath, keyPath] = process.argv.slice(2);
const [descriptor, cert, key] = await Promise.all([
  readFile(descriptorPath),
  readFile(certPath),
  readFile(keyPath),
]);
const method = createFileRegistry(fromBinary(FileDescriptorSetSchema, descriptor))
  .getService('fixture.Tree')
  ?.methods.find((item) => item.name === 'Get');
assert.equal(method?.methodKind, 'unary');

const server = createSecureServer({ cert, key });
server.on('stream', (stream) => {
  const chunks = [];
  stream.on('data', (chunk) => chunks.push(chunk));
  stream.on('end', () => {
    stream.respond(
      { ':status': 200, 'content-type': 'application/grpc' },
      { waitForTrailers: true },
    );
    stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
    stream.end(Buffer.concat(chunks));
  });
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address !== 'string');
const target = `127.0.0.1:${address.port}`;
const proxy = createProxy();
const sockets = new Set();
let connects = 0;
proxy.on('connect', (request, socket, head) => {
  if (request.url !== target || request.headers['proxy-authorization'] !== 'Basic dXNlcjpwYXNz') {
    socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
    return;
  }
  connects++;
  const upstream = connect(address.port, '127.0.0.1', () => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  sockets.add(socket);
  sockets.add(upstream);
  socket.on('error', () => upstream.destroy());
  upstream.on('error', () => socket.destroy());
  socket.on('close', () => sockets.delete(socket));
  upstream.on('close', () => sockets.delete(upstream));
});
proxy.listen(0, '127.0.0.1');
await once(proxy, 'listening');
process.env.grpc_proxy = `http://user:pass@127.0.0.1:${proxy.address().port}`;
process.env.no_grpc_proxy = '';
process.env.no_proxy = '';
process.env.NO_PROXY = '';
const client = grpc.client({ baseUrl: `https://${target}`, security: { kind: 'tls', ca: cert } });
try {
  const result = await client.bind(method).call({ value: 7n }, { timeoutMs: 5000 });
  assert.equal(result.value, 7n);
  assert.ok(connects > 0, 'the authenticated CONNECT proxy must be used');
} finally {
  await client[Symbol.asyncDispose]();
  for (const socket of sockets) socket.destroy();
  await Promise.all([
    new Promise((resolve) => proxy.close(resolve)),
    new Promise((resolve) => server.close(resolve)),
  ]);
}
