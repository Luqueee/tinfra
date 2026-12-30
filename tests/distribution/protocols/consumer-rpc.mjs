import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { grpc, StreamCallError, UnaryCallError } from 'tinfra/protocols';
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
assert.match(rpcArtifacts.files['client.ts'], /grpc\.client/);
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
