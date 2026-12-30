import { expectTypeOf } from 'vitest';
import type { RpcScalarType } from '../../../src/protocols/contracts/rpc/model';
import type { PortableRpcContract } from 'tinfra/codegen';
import { importDescriptorSet } from '../../../src/sources';

expectTypeOf(importDescriptorSet('service.pb', { roots: ['.'] })).toEqualTypeOf<
  Promise<PortableRpcContract>
>();
expectTypeOf<RpcScalarType>().toMatchTypeOf<string>();
// @ts-expect-error roots are mandatory
expectTypeOf(() => importDescriptorSet('service.pb', {}));
// @ts-expect-error methods are fully qualified names, not descriptor objects
expectTypeOf(() => importDescriptorSet('service.pb', { roots: ['.'], methods: [123] }));
