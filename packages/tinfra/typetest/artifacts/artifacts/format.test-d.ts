import type { GeneratedModule } from '../../../src/artifacts/artifacts';

// A generated contract module and a generated database schema declare the same thing.
declare const contract: GeneratedModule & { readonly operations: readonly string[] };
declare const schema: GeneratedModule & { readonly tables: readonly string[] };

function load(module: GeneratedModule): number {
  return module.format;
}
load(contract);
load(schema);

// @ts-expect-error -- code of an earlier version declares no format
load({ operations: [] });
// @ts-expect-error -- and no other format is read
load({ format: 0 });
