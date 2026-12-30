import type { DescriptorImportOptions } from './import';

// The protobuf runtime loads when a descriptor set is read.
export async function importDescriptorSet(path: string, options: DescriptorImportOptions) {
  return (await import('./import')).importDescriptorSet(path, options);
}
