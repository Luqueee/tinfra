import { createHash } from 'node:crypto';
import type { PortableRpcContract } from '../../../protocols/contracts/rpc';
import { Effect } from 'effect';
import type { ArtifactInputs } from '../../artifacts';
import { bindings } from './bindings';
import { generateDescriptors, orderedDescriptorSet } from './plugin';

export async function generateClients(
  contract: PortableRpcContract,
  descriptorBytes: Uint8Array,
): Promise<ArtifactInputs> {
  const digest = createHash('sha256').update(descriptorBytes).digest('hex');
  if (contract.sources.length !== 1 || contract.sources[0]?.sha256 !== digest)
    throw new Error('Descriptor bytes do not match contract provenance');
  const descriptors = orderedDescriptorSet(descriptorBytes);
  const files = await Effect.runPromise(generateDescriptors(descriptors));
  const reserved = ['index.js', 'index.d.ts', 'package.json'].find((name) =>
    Object.hasOwn(files, name),
  );
  if (reserved) throw new Error(`Generated descriptor conflicts with ${reserved}`);
  return {
    files: {
      ...files,
      ...bindings(contract, descriptors, files),
      // The modules load as ESM wherever the output is.
      'package.json': '{ "type": "module" }\n',
    },
    generator: 'tinfra-grpc-contract-1',
    dependencies: {
      '@bufbuild/protobuf': '2.10.2',
      '@bufbuild/protoc-gen-es': '2.10.2',
      '@grpc/grpc-js': '1.14.3',
    },
    sources: contract.sources,
  };
}
