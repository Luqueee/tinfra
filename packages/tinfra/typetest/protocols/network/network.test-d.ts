import { expectTypeOf } from 'vitest';
import { external, network } from '../../../src/infrastructure';
import type { Network, NetworkOptions } from '../../../src/infrastructure';
import { ref, template } from '../../../src';
import type { Resource, SurvivalReport } from '../../../src';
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
expectTypeOf((await open(network())).url).toEqualTypeOf<Readonly<Record<never, string>>>();

// An upstream can be read from another resource, and other resources can read the local address.
const upstream = external({ url: 'http://localhost:4001' });
const read = network({
  services: { bank: ref(upstream, 'url'), v1: template`${ref(upstream, 'url')}/v1` },
});
void ref(read, 'v1');
// @ts-expect-error -- it gives only the addresses of the declared names.
void ref(read, 'shop');

// `run` and `check` receive the example.
const report = await net.survives({
  example: { total: 4200 },
  changes: 20,
  seed: 1,
  run: (id, order) => {
    expectTypeOf(id).toEqualTypeOf<string>();
    expectTypeOf(order).toEqualTypeOf<{ total: number }>();
  },
  check: (_, order) => {
    expectTypeOf(order).toEqualTypeOf<{ total: number }>();
  },
});
expectTypeOf(report).toEqualTypeOf<SurvivalReport>();
expectTypeOf(report.durationMs).toEqualTypeOf<number>();
expectTypeOf(report).not.toHaveProperty('seconds');

// Or each variant.
await net.survives({
  variants: { card: { total: 1 }, voucher: { total: 2 } },
  run: (_, order) => {
    expectTypeOf(order).toEqualTypeOf<{ total: number }>();
  },
  check: () => {},
});

// Or what `given` returns.
await net.survives({
  example: { total: 4200 },
  given: async (id, order) => {
    expectTypeOf(order).toEqualTypeOf<{ total: number }>();
    return { cart: `${id}-${order.total}` };
  },
  run: (_, cart) => {
    expectTypeOf(cart).toEqualTypeOf<{ cart: string }>();
  },
  check: (_, cart) => {
    expectTypeOf(cart).toEqualTypeOf<{ cart: string }>();
  },
});

// Or nothing.
await net.survives({
  run: (_, nothing) => {
    expectTypeOf(nothing).toEqualTypeOf<undefined>();
  },
  check: () => {},
});

// @ts-expect-error -- a scenario needs something that must be true in the end.
void net.survives({ run: () => {} });

// `check` can be a function that already exists, with or without `given`.
const check = (_: string, total: number) => total > 0;
await net.survives({ example: 1, run: () => {}, check });
await net.survives({
  example: { total: 1 },
  given: (_, { total }) => total,
  run: (_, total) => {
    expectTypeOf(total).toEqualTypeOf<number>();
  },
  check,
});
// @ts-expect-error -- `given` returns a text, and `check` expects a number.
void net.survives({ example: 1, given: () => 'text', run: () => {}, check });

// @ts-expect-error -- the example is a text.
await net.survives({
  example: 'text',
  run: (_, total: number) => total,
  check: () => {},
});
