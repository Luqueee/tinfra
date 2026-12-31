// A local resource hands the test its view; references and handles only see its string outputs.
import { expectTypeOf } from 'vitest';
import { ref } from '../../../src';
import { external, service } from '../../../src/infrastructure';
import { tinfra } from '../../../src/runtime/environment';
import type { Resource } from '../../../src/runtime/resources';
import type { ViewOf } from '../../../src/runtime/environment/types';

interface Net {
  readonly url: { readonly billing: string };
  close(): Promise<void>;
}
declare const net: Resource<{ billing: string }, { readonly seed: number }, Net>;
const plain = external({ url: '' });

expectTypeOf<ViewOf<typeof net>>().toEqualTypeOf<Net>();
expectTypeOf<ViewOf<typeof plain>>().toEqualTypeOf<{ readonly url: string }>();
// A local resource is still a resource.
export const anyResource: Resource = net;

const project = tinfra
  .bind('direct', net)
  .bind('made', () => net)
  .bind('plain', plain)
  .bind('api', ({ direct, made }) =>
    service({
      command: ['api'],
      env: { BILLING: ref(direct, 'billing'), OTHER: ref(made, 'billing') },
      ready: { type: 'http', path: '/' },
    }),
  )
  .value(
    'seen',
    ({ direct, made, plain }) => {
      expectTypeOf(direct).toEqualTypeOf<Net>();
      expectTypeOf(made).toEqualTypeOf<Net>();
      expectTypeOf(plain).toEqualTypeOf<{ readonly url: string }>();
      return 0;
    },
    { scope: 'test', needs: ['direct', 'made', 'plain'] },
  );

tinfra.bind('direct', net).bind('api', ({ direct }) => {
  // @ts-expect-error -- the view is not an output: only its strings can be referenced
  ref(direct, 'close');
  return plain;
});

project.with({ direct: net, made: () => net });
// @ts-expect-error -- the replacement of a local resource hands out the same view
project.with({ direct: external({ billing: '' }) });

// @ts-expect-error -- a local resource takes no client options
tinfra.bind('net', net, { client: () => 1 });
// @ts-expect-error -- nor a schema
tinfra.bind('net', net, { schema: { tables: {} } });

declare const view: Net;
const lease = {
  outputs: { billing: '' },
  ready: async () => { },
  release: async () => { },
};
const base = { kind: 'net', ownership: 'owned', outputs: ['billing'] } as const;
type Local = Resource<{ billing: string }, undefined, Net>['provider'];

export const declared: Local = {
  ...base,
  local: true,
  acquire: async () => ({ ...lease, view }),
};
// @ts-expect-error -- a declared view needs a provider marked local
export const unmarked: Local = { ...base, acquire: async () => ({ ...lease, view }) };
export const empty: Local = {
  ...base,
  local: true,
  // @ts-expect-error -- and a lease that carries it
  acquire: async () => lease,
};
