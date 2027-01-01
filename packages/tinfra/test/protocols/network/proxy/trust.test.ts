import { execFile } from 'node:child_process';
import { connect } from 'node:net';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { through, upstream } from './peers';

const path = (file: string) => fileURLToPath(new URL(file, import.meta.url));

it('forwards to an https service whose certificate it verifies', async () => {
  const bank = await upstream((request, response) => request.pipe(response), true);

  const { stdout } = await promisify(execFile)(process.execPath, [path('trusting.mjs'), bank.url], {
    env: {
      ...process.env,
      NODE_TLS_REJECT_UNAUTHORIZED: '1',
      NODE_EXTRA_CA_CERTS: path('../../clients/rpc/fixtures/localhost-cert.pem'),
    },
  });

  expect(stdout).toBe('200 secret');
});

it('refuses to open a tunnel', async () => {
  const { url } = await through(() => new Response('ok'));
  const socket = connect(Number(new URL(url).port), '127.0.0.1');
  socket.write('CONNECT example.test:443 HTTP/1.1\r\nHost: example.test:443\r\n\r\n');

  const reply = await text(socket);

  expect(reply).toMatch(/^HTTP\/1\.1 501 /);
  expect(reply).toContain('Service "bank": the network does not carry connect');
});
