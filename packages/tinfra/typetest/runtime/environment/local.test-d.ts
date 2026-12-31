// A local resource hands the test its view; references and handles only see its string outputs.
import { expectTypeOf } from 'vitest';
import { ref } from '../../../src';
import { compose, external, service } from '../../../src/infrastructure';
import type { Importer } from '../../../src/runtime';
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
    ({ direct, made, plain: borrowed }) => {
      expectTypeOf(direct).toEqualTypeOf<Net>();
      expectTypeOf(made).toEqualTypeOf<Net>();
      expectTypeOf(borrowed).toEqualTypeOf<{ readonly url: string }>();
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

// A third-party importer keeps the view through references, factories and `get`.
declare const thirdParty: {
  readonly resources: { readonly edge: typeof net; readonly db: typeof plain };
};
const included = tinfra
  .include(thirdParty)
  .include({ resources: { literal: net } } satisfies Importer)
  .bind('api', ({ edge }) =>
    service({
      command: ['api'],
      env: { BILLING: ref(edge, 'billing') },
      ready: { type: 'http', path: '/' },
    }),
  )
  .value(
    'seen',
    ({ edge, literal, db }) => {
      expectTypeOf(edge).toEqualTypeOf<Net>();
      expectTypeOf(literal).toEqualTypeOf<Net>();
      expectTypeOf(db).toEqualTypeOf<{ readonly url: string }>();
      return 0;
    },
    { scope: 'test', needs: ['edge', 'literal', 'db'] },
  );

export async function asked() {
  await using lab = await included.start({ needs: ['edge'] });
  expectTypeOf(lab.values.edge).toEqualTypeOf<Net>();
  expectTypeOf(await lab.get('literal')).toEqualTypeOf<Net>();
}

type Infra = { db: { host: string; port: string } };
tinfra
  .include(compose<Infra>('./compose.yaml'))
  .bind('api', ({ db }) => {
    // @ts-expect-error -- an output the Compose service does not have
    ref(db, 'url');
    return service({
      command: ['api'],
      env: { PORT: ref(db, 'port') },
      ready: { type: 'http', path: '/' },
    });
  })
  .value(
    'address',
    ({ db }) => {
      expectTypeOf(db).toEqualTypeOf<Readonly<Infra['db']>>();
      return 0;
    },
    { scope: 'test', needs: ['db'] },
  );

declare const view: Net;
const lease = {
  outputs: { billing: '' },
  ready: async () => {},
  release: async () => {},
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
