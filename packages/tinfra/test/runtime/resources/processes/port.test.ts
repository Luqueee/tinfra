import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';
import { withSession } from '../../../../src/runtime/execution';
import { ref } from '../../../../src/runtime/resources';
import { service } from '../../../../src/runtime/resources/processes';
import {
  fillPort,
  freePort,
  port as reservedPort,
  wantsPort,
} from '../../../../src/runtime/resources/processes/port';

describe('port placeholder', () => {
  it('is found in any string and replaced everywhere', () => {
    expect(wantsPort(['serve', '--port', '{port}'])).toBe(true);
    expect(wantsPort(['serve', '--port', '8080'])).toBe(false);
    expect(fillPort('127.0.0.1:{port}/{port}', 4321)).toBe('127.0.0.1:4321/4321');
  });

  it('hands out a loopback port that can be bound right away', async () => {
    const port = await freePort();
    await new Promise<void>((resolve, reject) => {
      const server = createServer().once('error', reject);
      server.listen(port, '127.0.0.1', () => server.close(() => resolve()));
    });
    expect(port).toBeGreaterThan(0);
  });
});

const listenOnPort = `
const http = require('node:http');
http.createServer((req, res) => res.end('port:' + process.env.PORT)).listen(Number(process.env.PORT), '127.0.0.1');
`;

describe('a reserved port', () => {
  it('is known before the service starts, and the service listens on it', async () => {
    const gatewayPort = reservedPort();
    const seen: string[] = [];
    // Needs the port but starts before the gateway: the circular case a fixed port used to solve.
    const config = service({
      command: [
        process.execPath,
        '-e',
        "console.log('GATEWAY_PORT=' + process.env.GATEWAY_PORT); setInterval(() => {}, 1000)",
      ],
      env: { GATEWAY_PORT: ref(gatewayPort, 'port') },
      ready: { type: 'started', settleMs: 200 },
      observe: { output: (line) => seen.push(line) },
    });
    const gateway = service({
      command: [process.execPath, '-e', listenOnPort],
      listen: { env: 'PORT', port: ref(gatewayPort, 'port') },
      ready: { type: 'http', path: '/', timeoutMs: 3000 },
    });
    await withSession({ gatewayPort, config, gateway }, async ({ outputs }) => {
      const reserved = outputs.gatewayPort?.port ?? '';
      expect(Number(reserved)).toBeGreaterThan(0);
      expect(seen).toEqual([`GATEWAY_PORT=${reserved}`]);
      expect(outputs.gateway?.url).toBe(`http://127.0.0.1:${reserved}`);
      expect(await (await fetch(outputs.gateway?.url ?? '')).text()).toBe(`port:${reserved}`);
    });
  });

  it('gives each resource its own port', async () => {
    await withSession({ a: reservedPort(), b: reservedPort() }, async ({ outputs }) => {
      expect(outputs.a?.port).not.toBe(outputs.b?.port);
    });
  });

  it('does not reach the service environment as a variable of its own', async () => {
    const reserved = reservedPort();
    const seen: string[] = [];
    const api = service({
      command: [
        process.execPath,
        '-e',
        `console.log(Object.keys(process.env).filter((k) => k.includes('tinfra')).join()); ${listenOnPort}`,
      ],
      // The same value twice is no conflict.
      env: { PORT: ref(reserved, 'port') },
      listen: { env: 'PORT', port: ref(reserved, 'port') },
      ready: { type: 'tcp', timeoutMs: 3000 },
      observe: { output: (line) => seen.push(line) },
    });
    await withSession({ reserved, api }, async () => {});
    expect(seen).toEqual(['']);
  });
});
