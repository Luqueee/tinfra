import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createFileRegistry, fromBinary } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { expect, it } from 'vitest';
import { checkProjects, generateProjects } from '../../../src/project/generation/generate';
import { grpc } from '../../../src/protocols/clients/rpc';

const run = promisify(execFile);
const fixtures = new URL('../../sources/compiler/fixtures/descriptors/', import.meta.url);
const channel = 'fixture.streaming.Channel';

// Plain JavaScript in a `.ts` file: the same lines are type-checked and then run by Node as they are.
const usage = `import { grpc } from 'tinfra/protocols';
import { project } from './.tinfra/project.mjs';

await using session = await project.runtime.session(['api']);
const client = session.values.api.client;
const got = [];
const unary = await client.unary.result({ requestId: 'unary', sequence: 1n });
got.push(unary.expectCode(grpc.status.OK).data.requestId);
for await (const reply of client.watch.open({ requestId: 'watch' })) got.push(reply.requestId);
const upload = client.upload.open();
await upload.send({ requestId: 'upload' });
got.push((await upload.finish()).requestId);
const work = client.work.open();
await work.send({ requestId: 'work' });
await work.end();
for await (const reply of work) got.push(reply.requestId);
(await work.done).expectCode(grpc.status.OK);
console.log(got.join());
`;

const runners = [
  { flag: 'vitest', member: 'vitest', entry: 'tinfra/vitest' },
  { flag: 'node:test', member: 'nodeTest', entry: 'tinfra/node-test' },
  { flag: 'bun:test', member: 'bunTest', entry: 'tinfra/bun-test' },
];

const invalid = usage.concat(`
// @ts-expect-error sequence is uint64
await client.unary.call({ sequence: 1 });
// @ts-expect-error there is no such field
await client.unary.call({ missing: true });
// @ts-expect-error a unary method has no open()
client.unary.open({});
// @ts-expect-error a streaming method has no call()
await client.work.call({});
// @ts-expect-error a status other than OK promises no message
const name: string = (await client.unary.result({})).expectCode(grpc.status.NOT_FOUND).data.requestId;
// @ts-expect-error nor does a status that was not asserted
const other: string = unary.data.requestId;
void name;
void other;
`);

const suite = (member: string, entry: string, root: string) =>
  [
    `import { ${member} } from '${entry}';`,
    `import { project } from './${root}/project.mjs';`,
    `project.test(${member})('calls the generated client', async ({ api }) => {`,
    "  const reply = await api.client.unary.call({ requestId: 'in-runner' });",
    "  if (reply.requestId !== 'in-runner') throw new Error('wrong reply');",
    '});',
  ].join('\n');

// Rejects with the output of a failing run.
const tinfraTest = (cwd: string, args: readonly string[]) =>
  run('node', [resolve('packages/cli/dist/commands/bin.js'), 'test', ...args], {
    cwd,
    env: { ...process.env, CI: 'true', NO_COLOR: '1' },
  });

const config = (url: string) => `import { tinfra } from 'tinfra';
import { grpc } from 'tinfra/protocols';
import { external } from 'tinfra/resources';
export default tinfra.bind(
  'api',
  external({ url: '${url}' }, { endpoints: { url: { protocol: 'grpc' } } }),
  {
    source: { kind: 'descriptor', path: 'service.pb' },
    client: grpc.bindGenerated({ service: '${channel}', security: { kind: 'insecure' } }),
  },
);
`;

const name = (method: string) => `${channel}/${method}`;

function server() {
  const set = fromBinary(FileDescriptorSetSchema, descriptor);
  const registry = createFileRegistry(set);
  type Ping = { requestId: string };
  const echo = (ping: Ping) => ({ requestId: ping.requestId });
  return grpc.serve([
    grpc.handle(grpc.unary<Ping, Ping>(registry, name('Unary')), echo),
    grpc.handle(grpc.serverStream<Ping, Ping>(registry, name('Watch')), (ping, stream) =>
      stream.send(echo(ping)),
    ),
    grpc.handle(grpc.clientStream<Ping, Ping>(registry, name('Upload')), async (pings) => {
      let last = { requestId: '' };
      for await (const ping of pings) last = echo(ping);
      return last;
    }),
    grpc.handle(grpc.bidiStream<Ping, Ping>(registry, name('Work')), async (pings, stream) => {
      for await (const ping of pings) await stream.send(echo(ping));
    }),
  ]);
}

const descriptor = await readFile(new URL('streaming.pb', fixtures));

it(
  'generates ESM that the project view types and Node runs as it is',
  { timeout: 60_000 },
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'tinfra-grpc-'));
    await using peer = await server();
    try {
      await writeProject(cwd, {
        'tinfra.config.ts': config(peer.address),
        'use.ts': invalid,
        'run.mjs': usage,
      });

      // Before generation the configuration already type-checks: it imports nothing generated.
      await typecheck(cwd, 'tinfra.config.ts');
      await generateProjects({ cwd });
      expect((await checkProjects({ cwd })).flatMap(({ stale }) => stale)).toEqual([]);
      await typecheck(cwd, 'use.ts');
      const ran = await run('node', ['run.mjs'], { cwd });
      expect(ran.stdout).toBe('unary,watch,upload,work\n');
      for (const { flag, member, entry } of runners) {
        const file = `${member}.test.mjs`;
        await writeFile(join(cwd, file), suite(member, entry, '.tinfra'));
        await tinfraTest(cwd, [`--runner=${flag}`, file]);
      }
      expect(peer.calls.filter(({ method }) => method.endsWith('/Unary'))).toHaveLength(4);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

async function writeProject(cwd: string, files: Readonly<Record<string, string>>) {
  await mkdir(join(cwd, 'node_modules'));
  const linked = [
    ['node_modules/vitest', 'vitest'],
    ['packages/tinfra', 'tinfra'],
    ['packages/tinfra/node_modules/@bufbuild', '@bufbuild'],
  ] as const;
  for (const [from, link] of linked)
    await symlink(resolve(from), join(cwd, 'node_modules', link), 'dir');
  const all = { 'package.json': '{"type":"module"}', 'service.pb': descriptor, ...files };
  for (const [file, content] of Object.entries(all)) await writeFile(join(cwd, file), content);
}

// A second binding whose OpenAPI document does not exist.
const broken = (url: string) =>
  config(url)
    .replace('import { grpc }', 'import { grpc, http }')
    .replace(
      '\n);\n',
      `\n).bind('billing', external({ url: 'http://127.0.0.1:1' }, { endpoints: { url: { protocol: 'http' } } }), {
  source: { kind: 'openapi', files: ['missing.yaml'] },
  client: http.bindGenerated(),
});\n`,
    );

it(
  'generates, checks and runs one gRPC binding in another root, next to a missing HTTP source',
  { timeout: 60_000 },
  async () => {
    const cwd = await mkdtemp(join(tmpdir(), 'tinfra-grpc-'));
    await using peer = await server();
    try {
      const test = suite('vitest', 'tinfra/vitest', 'other');
      await writeProject(cwd, { 'tinfra.config.ts': broken(peer.address), 'use.test.mjs': test });
      const selected = { cwd, project: 'api', output: 'other' };

      // The whole project needs every source.
      await expect(generateProjects({ cwd, output: 'other' })).rejects.toThrow('missing.yaml');
      await generateProjects(selected);
      expect((await checkProjects(selected)).flatMap(({ stale }) => stale)).toEqual([]);
      await expect(checkProjects({ cwd, output: 'other' })).rejects.toThrow('missing.yaml');
      await expect(access(join(cwd, '.tinfra'))).rejects.toThrow('ENOENT');

      await typecheck(cwd, 'tinfra.config.ts');
      await tinfraTest(cwd, ['--output', 'other', '--only=api', 'use.test.mjs']);
      expect(peer.calls.map(({ method }) => method)).toEqual([`${channel}/Unary`]);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  },
);

async function typecheck(cwd: string, file: string) {
  const flags = '--noEmit --strict --target es2022 --module nodenext --types node';
  const checked = await run(
    resolve('node_modules/.bin/tsc'),
    [...flags.split(' '), '--typeRoots', resolve('node_modules/@types'), file],
    { cwd },
  ).then(
    ({ stdout, stderr }) => stdout + stderr,
    (error: Error & { stdout?: string }) => error.stdout || error.message,
  );
  expect(checked).toBe('');
}
