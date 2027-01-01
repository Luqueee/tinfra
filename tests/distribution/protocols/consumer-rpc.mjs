import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { grpc, StreamCallError, UnaryCallError } from 'tinfra/protocols';
import { checkProjects } from 'tinfra/project';
import {
  importDescriptorSet,
  DescriptorImportError,
  artifacts,
  generateClients,
} from 'tinfra/codegen';

const client = grpc.client({ baseUrl: 'http://localhost:5000', security: { kind: 'insecure' } });
await client[Symbol.asyncDispose]();
const unaryFailure = {
  status: { code: 3, message: 'invalid argument' },
  headers: {},
  trailers: {},
  error: new Error('invalid argument'),
};
assert.equal(new UnaryCallError(unaryFailure).result, unaryFailure);
assert.equal(new StreamCallError({ code: 1, message: 'cancelled' }).status.code, 1);

const descriptor = fileURLToPath(new URL('../clients-tls/complete.pb', import.meta.url));
const descriptorRoot = fileURLToPath(new URL('../clients-tls/', import.meta.url));
const rpcContract = await importDescriptorSet(descriptor, {
  roots: [descriptorRoot],
  methods: ['fixture.Tree.Get'],
});
assert.equal(rpcContract.protocol, 'grpc');
await assert.rejects(
  importDescriptorSet(descriptor, { roots: [descriptorRoot], methods: ['fixture.Tree.Absent'] }),
  DescriptorImportError,
);
const services = rpcContract.services.map((service) => ({
  ...service,
  methods: service.methods.filter((method) => method.fullName === 'fixture.Tree.Get'),
}));
const rpcArtifacts = await generateClients({ ...rpcContract, services }, readFileSync(descriptor));
assert.match(rpcArtifacts.files['index.js'], /"fixture\.Tree"/);
const directory = mkdtempSync(join(tmpdir(), 'tinfra-rpc-consumer-'));
try {
  await artifacts.write(rpcArtifacts, directory);
  assert.deepEqual(await artifacts.check(rpcArtifacts, directory), []);
  const fresh = join(directory, 'fresh');
  await artifacts.writeNew(rpcArtifacts, fresh);
  assert.deepEqual(await artifacts.check(rpcArtifacts, fresh), []);
  await assert.rejects(artifacts.writeNew(rpcArtifacts, fresh));
} finally {
  rmSync(directory, { recursive: true, force: true });
}

// A project outside any build step: the installed CLI generates, the SDK agrees, the runtime runs it.
const installed = fileURLToPath(new URL('../', import.meta.url));
const project = mkdtempSync(join(installed, 'rpc-project-'));
const config = `import { tinfra } from 'tinfra';
import { grpc } from 'tinfra/protocols';
import { external } from 'tinfra/resources';
export default tinfra.bind('api', external({ url: process.env.PEER_URL ?? 'http://127.0.0.1:1' }, { endpoints: { url: { protocol: 'grpc' } } }), {
  source: { kind: 'descriptor', path: 'service.pb', methods: ['fixture.Tree.Get'] },
  client: grpc.bindGenerated({ service: 'fixture.Tree', security: { kind: 'insecure' } }),
}).value('unused', () => { throw new Error('not selected'); }, { scope: 'test' });
`;
const use = `import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { grpc } from 'tinfra/protocols';
import { contract } from './.tinfra/api/index.js';
import { Status } from './.tinfra/api/shared_pb.js';

const security = { kind: 'insecure' };
const service = contract['fixture.Tree'];
const echo = ({ status }) => ({ status });
const peer = await grpc.serve([grpc.handle(service.method.get, echo)]);
try {
  const url = peer.address;
  process.env.PEER_URL = url;
  await using direct = grpc.client({ baseUrl: url, security, service });
  assert.equal(Status.READY, 1);
  const reply = await direct.get.call({ status: Status.READY });
  assert.equal(reply.status, Status.READY);
  await using managed = await grpc.bind(service, { security })({ url });
  await managed.get.call({});
  const { project } = await import('./.tinfra/project.mjs');
  await using session = await project.runtime.session(['api']);
  await session.values.api.client.get.call({});
  assert.equal(peer.calls.length, 3);
  // The installed command selects the binding from the callback, with each runner.
  const runners = [
    ['vitest', 'tinfra/vitest', 'vitest'],
    ['node:test', 'tinfra/node-test', 'nodeTest'],
    ['bun:test', 'tinfra/bun-test', 'bunTest'],
  ];
  for (const [runner, from, adapter] of runners) {
    const file = './' + adapter + '.test.mjs';
    await writeFile(
      file,
      'import { ' + adapter + " } from '" + from + "';\\n" +
        "import { project } from './.tinfra/project.mjs';\\n" +
        'project.test(' + adapter + ")('calls', async ({ api }) => { await api.client.get.call({}); });\\n",
    );
    await promisify(execFile)(process.execPath, [process.argv[2], 'test', '--runner=' + runner, file]);
  }
  assert.equal(peer.calls.length, 6);
} finally {
  await peer.close();
}
`;
try {
  const run = promisify(execFile);
  writeFileSync(join(project, 'package.json'), '{"type":"module"}');
  copyFileSync(descriptor, join(project, 'service.pb'));
  writeFileSync(join(project, 'tinfra.config.ts'), config);
  writeFileSync(join(project, 'use.mjs'), use);
  // The installed CLI itself: the `tinfra` launcher would download the published one.
  const cli = join(installed, 'node_modules/@tinfra/cli/dist/commands/bin.js');
  await run(process.execPath, [cli, 'generate'], { cwd: project });
  assert.deepEqual(
    (await checkProjects({ cwd: project })).flatMap(({ stale }) => stale),
    [],
  );
  await run(process.execPath, ['use.mjs', cli], { cwd: project });
} finally {
  rmSync(project, { recursive: true, force: true });
}
