import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunnerConformanceOptions } from '../../types';

/** Starts once for each host or file that asks for it, and says so. */
const server = `import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
appendFileSync('log', 'started\\n');
const server = createServer((_, response) => response.end(String(process.pid)));
server.listen(0, '127.0.0.1', () =>
  console.log('TINFRA_READY http://127.0.0.1:' + server.address().port));
`;

/** The project that the host and every test file load: one shared service and two values. */
const project = (cwd: string) => `import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
export const mark = (...words) =>
  appendFileSync(new URL('./log', import.meta.url), words.join(' ') + '\\n');
const shared = service({
  command: [process.execPath, 'server.mjs'],
  cwd: ${JSON.stringify(cwd)},
  ready: { type: 'http', path: '/' },
});
const own = () => {
  const id = randomUUID();
  mark('built', id);
  return { id, [Symbol.asyncDispose]: async () => mark('released', id) };
};
const stuck = () => ({
  [Symbol.asyncDispose]: async () => {
    throw new Error('This release fails on purpose');
  },
});
export default tinfra
  .bind('shared', shared)
  .value('own', own, { scope: 'suite' })
  .value('stuck', stuck, { scope: 'suite' });
`;

/** The run host, in its own process: it writes its connection and closes when its input ends. */
const host = `import project from './project.mjs';
const opened = await project.runtime.host(['shared']);
process.stdout.write(opened.connection + '\\n');
process.stdin.resume().once('end', () => opened.close());
`;

/** Writes the project into `cwd`, with a test file per body, and answers the files. */
export async function writeSuite(
  cwd: string,
  { from, name }: RunnerConformanceOptions['adapter'],
  bodies: readonly string[],
): Promise<string[]> {
  await writeFile(join(cwd, 'package.json'), '{"type":"module"}');
  await writeFile(join(cwd, 'server.mjs'), server);
  await writeFile(join(cwd, 'project.mjs'), project(cwd));
  await writeFile(join(cwd, 'host.mjs'), host);
  await appendFile(join(cwd, 'log'), '');
  const files = bodies.map((_, index) => join(cwd, `conformance-${index}.test.mjs`));
  const head = `import { ${name} as adapter } from ${JSON.stringify(from)};
import project, { mark } from './project.mjs';
const test = project.test(adapter);
`;
  await Promise.all(files.map((file, index) => writeFile(file, head + bodies[index])));
  return files;
}
