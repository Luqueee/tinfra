import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importDescriptorSet, DescriptorImportError } from 'tinfra';
import { checkArtifacts, writeArtifacts, writeNewArtifacts, generateClients } from 'tinfra';
import { grpc, UnaryCallError } from 'tinfra';

const client = grpc.client({ baseUrl: 'http://localhost:5000', security: { kind: 'insecure' } });
await client[Symbol.asyncDispose]();
const unaryFailure = {
  status: { code: 3, message: 'invalid argument' },
  headers: {},
  trailers: {},
  error: new Error('invalid argument'),
};
assert.equal(new UnaryCallError(unaryFailure).result, unaryFailure);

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
  await writeArtifacts(rpcArtifacts, directory);
  assert.deepEqual(await checkArtifacts(rpcArtifacts, directory), []);
  const fresh = join(directory, 'fresh');
  await writeNewArtifacts(rpcArtifacts, fresh);
  assert.deepEqual(await checkArtifacts(rpcArtifacts, fresh), []);
  await assert.rejects(writeNewArtifacts(rpcArtifacts, fresh));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
