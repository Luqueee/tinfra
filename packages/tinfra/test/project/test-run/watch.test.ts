import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, it, onTestFinished } from 'vitest';

const document = (path: string) =>
  JSON.stringify({
    openapi: '3.1.0',
    info: { title: 'api', version: '1' },
    paths: { [path]: { get: { operationId: 'ping', responses: { 204: { description: 'ok' } } } } },
  });

const config = (url: string) => `import { tinfra } from 'tinfra';
import { http } from 'tinfra/protocols';
import { external } from 'tinfra/resources';
export default tinfra.bind('api', external({ url: '${url}' }, { endpoints: { url: { protocol: 'http' } } }), {
  client: http.bindGenerated(),
  source: { kind: 'openapi', files: ['api.json'] },
});
`;

const test = `import { appendFileSync } from 'node:fs';
import { vitest } from 'tinfra/vitest';
import { project } from './.tinfra/project.mjs';
project.test(vitest)('pings', async ({ api }) => {
  appendFileSync('workers', process.pid + '\\n');
  await api.client.ping.call({});
});
`;

// A watcher that stays alive, changes the document, generates and runs the same file again.
const watch = `import { writeFile } from 'node:fs/promises';
import { generateProjects } from 'tinfra/project';
import { createVitest } from 'vitest/node';
const cwd = process.cwd();
const runner = await createVitest('test', { root: cwd, watch: true, config: false });
await runner.start();
await writeFile('api.json', process.argv[2]);
await generateProjects({ cwd });
await runner.rerunTestSpecifications(await runner.globTestSpecifications());
const failed = runner.state.getTestModules().some((module) => module.state() !== 'passed');
await runner.close();
process.exit(failed ? 1 : 0);
`;

it('uses the regenerated contract in the fresh worker of a watch rerun', async () => {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url ?? '');
    response.writeHead(204).end();
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  if (typeof address !== 'object' || !address) throw new Error('Missing address');
  const cwd = await mkdtemp(resolve('.tinfra-watch-'));
  onTestFinished(async () => {
    server.close();
    await rm(cwd, { recursive: true, force: true });
  });
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'tinfra.config.ts'), config(`http://127.0.0.1:${address.port}`));
  await writeFile(join(cwd, 'api.json'), document('/first'));
  await writeFile(join(cwd, 'ping.test.mjs'), test);
  await writeFile(join(cwd, 'watch.mjs'), watch);
  await writeFile(
    join(cwd, 'generate.mjs'),
    `import { generateProjects } from 'tinfra/project';\nawait generateProjects({ cwd: process.cwd() });\n`,
  );

  const run = (...args: string[]) => promisify(execFile)('node', args, { cwd, timeout: 40_000 });
  await run('generate.mjs');
  await run('watch.mjs', document('/second'));

  expect(paths).toEqual(['/first', '/second']);
  expect(new Set((await readFile(join(cwd, 'workers'), 'utf8')).trim().split('\n')).size).toBe(2);
}, 60_000);
