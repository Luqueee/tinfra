import { expectTypeOf } from 'vitest';
import { external, network } from '../../../src/infrastructure';
import type { Network, NetworkOptions } from '../../../src/infrastructure';
import { ref, template } from '../../../src';
import type { Resource } from '../../../src';
import { open } from '../../../src/runtime/environment';

const services = { bank: 'http://localhost:4001', mail: () => new Response() };

type Names = 'bank' | 'mail';
const declared = network({ services, ports: { bank: 4101 } });
expectTypeOf(declared).toEqualTypeOf<
  Resource<Record<Names, string>, NetworkOptions<Names>, Network<Names>>
>();
const net = await open(declared);
expectTypeOf(net).toExtend<Network<Names> & AsyncDisposable>();
expectTypeOf(net.url).toEqualTypeOf<Readonly<Record<'bank' | 'mail', string>>>();
// @ts-expect-error -- `ports` accepts only the declared names.
void network({ services, ports: { shop: 4101 } });
// @ts-expect-error -- a service is an address or a function that returns a response.
void network({ services: { bank: () => 'paid' } });
const empty = await open(network());
expectTypeOf<keyof typeof empty.url>().toBeNever();

// An upstream can be read from another resource, and other resources can read the local address.
const upstream = external({ url: 'http://localhost:4001' });
const read = network({
  services: { bank: ref(upstream, 'url'), v1: template`${ref(upstream, 'url')}/v1` },
});
void ref(read, 'v1');
// @ts-expect-error -- it gives only the addresses of the declared names.
void ref(read, 'shop');
