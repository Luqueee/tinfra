import { execFile } from 'node:child_process';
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

it('behaves the same under Node', async () => {
  const server = await peer((request, response) => {
    if (request.url === '/ok') return reply(response, 200, '"fine"');
    if (request.url === '/empty') return reply(response, 204);
    if (request.url === '/broken') return reply(response, 200, '"open');
    if (request.url === '/other') return reply(response, 409);
  });
  try {
    const { stdout: bundle } = await run(
      'bun',
      [
        'build',
        './src/protocols/clients/http/client/index.ts',
        '--target=node',
        '--packages=external',
      ],
      { cwd: workspace },
    );
    const { stdout } = await run(
      'node',
      ['--input-type=module', '--eval', `${bundle}\n${consumer(server.url)}`],
      {
        cwd: workspace,
        env: {
          ...process.env,
          PATH: process.env.PATH?.split(delimiter)
            .filter((entry) => !basename(entry).startsWith('bun-node-'))
            .join(delimiter),
        },
        timeout: 10_000,
      },
    );
    expect(JSON.parse(stdout)).toEqual([
      'fine',
      204,
      'HttpResponseParseError: broken GET /broken: HTTP 200: HTTP response was not valid JSON',
      'HttpStatusError: other GET /other: expected HTTP 200 or 204, got 409',
      'Error: stop',
      'TimeoutError: The operation was aborted due to timeout',
    ]);
  } finally {
    await server.close();
  }
});
