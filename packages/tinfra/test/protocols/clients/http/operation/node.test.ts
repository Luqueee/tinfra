import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { basename, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { peer, reply } from './fixtures';

const run = promisify(execFile);
const workspace = fileURLToPath(new URL('../../../../../', import.meta.url));

const consumer = (baseUrl: string) => `
  const text = { '~standard': { version: 1, vendor: 't', validate: (value) =>
    typeof value === 'string' ? { value } : { issues: [{ message: 'no' }] } } };
  const operation = (path) => ({ method: 'GET', path, responses: { 200: text, 204: undefined } });
  const api = createOperationClient({ baseUrl: ${JSON.stringify(baseUrl)}, contract: {
    ok: operation('/ok'), empty: operation('/empty'), broken: operation('/broken'),
    other: operation('/other'), slow: operation('/slow'),
  } });
  const outcome = async (call) => {
    try { return await call; } catch (error) { return error.name + ': ' + error.message; }
  };
  const controller = new AbortController();
  const aborted = outcome(api.slow.call({ signal: controller.signal }));
  controller.abort(new Error('stop'));
  console.log(JSON.stringify([
    await outcome(api.ok.call()),
    (await api.empty.result()).status,
    await outcome(api.broken.call()),
    await outcome(api.other.result()),
    await aborted,
    await outcome(api.slow.call({ timeoutMs: 100 })),
  ]));
`;

const bundled = () =>
  run(
    'bun',
    [
      'build',
      './src/protocols/clients/http/client/index.ts',
      '--target=node',
      '--packages=external',
    ],
    { cwd: workspace },
  );

async function evaluate(runtime: 'node' | 'bun', script: string): Promise<unknown> {
  const { stdout } = await run(
    runtime,
    [...(runtime === 'node' ? ['--input-type=module'] : []), '--eval', script],
    {
      cwd: workspace,
      env: {
        ...process.env,
        // Under `bun test`, `node` on the PATH is Bun.
        PATH: process.env.PATH?.split(delimiter)
          .filter((entry) => !basename(entry).startsWith('bun-node-'))
          .join(delimiter),
      },
      timeout: 10_000,
    },
  );
  return JSON.parse(stdout);
}

const head = (status: number) => `HTTP/1.1 ${status} X\r\ncontent-length: 100\r\n\r\n"par`;

const unclassified = (status: number) => ({ kind: 'unclassified', label: `HTTP ${status}` });
const crashed = (status: number, failedDependency: boolean) => ({
  kind: 'crashed',
  failedDependency,
  label: `HTTP ${status}`,
});

/** Real sockets: each path ends its connection in one way. */
async function brokenPeer() {
  const server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', (data) => {
      const path = data.toString().split(' ')[1] ?? '';
      if (path === '/drop') socket.destroy();
      else if (path.startsWith('/cut/')) socket.end(head(Number(path.slice(5))));
      else if (path === '/stall') socket.write(head(500));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Missing peer address');
  return { url: `http://127.0.0.1:${address.port}`, close: () => server.close() };
}

async function closedUrl(): Promise<string> {
  const server = await brokenPeer();
  server.close();
  return server.url;
}

const failures = (url: string, closed: string) => `
  const responses = { 200: undefined, 500: undefined, 502: undefined };
  const operation = (path) => ({ method: 'GET', path, responses });
  const contract = { drop: operation('/drop'), cut: operation('/cut/200'),
    gateway: operation('/cut/502'), silent: operation('/silent'), stall: operation('/stall') };
  const api = createOperationClient({ baseUrl: ${JSON.stringify(url)}, contract });
  const gone = createOperationClient({ baseUrl: ${JSON.stringify(closed)}, contract });
  const outcome = async (call) => {
    try { await call; return 'resolved'; }
    catch (error) { return [error.name, ...(error.name === 'TransportError' ? [error.code, error.phase] : [error['~outcome']])]; }
  };
  const raw = await operationTransport(api).get('/cut/502');
  const results = [
    await outcome(gone.drop.call()),
    await outcome(operationTransport(gone).get('/drop')),
    await outcome(api.drop.call()),
    await outcome(operationTransport(api).get('/drop')),
    await outcome(api.cut.result()),
    await outcome(api.gateway.exchange()),
    raw.status,
    await raw.text().then(() => 'resolved', () => 'rejected'),
    await outcome(api.silent.call({ timeoutMs: 100 })),
    await outcome(operationTransport(api).get('/silent', { timeoutMs: 100 })),
  ];
  const stalled = await outcome(api.stall.call({ timeoutMs: 100 }));
  console.log(JSON.stringify([...results, stalled]));
  process.exit(0);
`;

it.each(['node', 'bun'] as const)(
  'tells a lost response from a broken one under %s',
  async (runtime) => {
    const server = await brokenPeer();
    try {
      const { stdout: bundle } = await bundled();
      const script = `${bundle}\n${failures(server.url, await closedUrl())}`;
      const refused = ['TransportError', 'connection_refused', 'connect'];
      const lost = ['TransportError', 'connection_lost', 'before_response'];
      const expired = ['TransportError', 'timeout', 'before_response'];
      expect(await evaluate(runtime, script)).toEqual([
        refused,
        refused,
        lost,
        lost,
        ['ResponseError', unclassified(200)],
        ['ResponseError', crashed(502, true)],
        502,
        'rejected',
        expired,
        expired,
        ['TimeoutError', crashed(500, false)],
      ]);
    } finally {
      server.close();
    }
  },
);

it('behaves the same under Node', async () => {
  const server = await peer((request, response) => {
    if (request.url === '/ok') return reply(response, 200, '"fine"');
    if (request.url === '/empty') return reply(response, 204);
    if (request.url === '/broken') return reply(response, 200, '"open');
    if (request.url === '/other') return reply(response, 409);
  });
  try {
    const { stdout: bundle } = await bundled();
    expect(await evaluate('node', `${bundle}\n${consumer(server.url)}`)).toEqual([
      'fine',
      204,
      'HttpResponseParseError: broken GET /broken: HTTP 200: HTTP response was not valid JSON',
      'HttpStatusError: other GET /other: expected HTTP 200 or 204, got 409',
      'Error: stop',
      'TransportError: slow GET /slow: transport timeout',
    ]);
  } finally {
    await server.close();
  }
});
