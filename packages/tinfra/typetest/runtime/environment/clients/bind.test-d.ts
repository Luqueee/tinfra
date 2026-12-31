import { expectTypeOf } from 'vitest';

import { container, external, postgres, service } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';
import type { BindingOptions } from '../../../../src/runtime/environment/types';
import type {
  ClientFactory,
  EndpointClientFactory,
  Generated,
} from '../../../../src/runtime/environment/clients';
import type { Resource } from '../../../../src/runtime/resources';

interface Orders {
  create(): string;
}
interface Stats {
  calls(): number;
}
interface Stock {
  count(): number;
}

/** An HTTP factory that names no endpoint: it takes `url`. */
declare function http<Client>(): ClientFactory<Client> & {
  readonly endpoint: { readonly protocol: 'http' };
};
declare function httpAt<Client, const Name extends string>(
  name: Name,
): EndpointClientFactory<Client, 'http', Name> & {
  readonly endpoint: { readonly protocol: 'http'; readonly name: Name };
};
declare function grpcAt<Client, const Name extends string>(
  name: Name,
): ClientFactory<Client> & {
  readonly endpoint: { readonly protocol: 'grpc'; readonly name: Name };
};
/** C1 as a plain annotation: which endpoint it names is only known at planning. */
declare const widened: EndpointClientFactory<Orders, 'http'>;
declare const generated: Generated<Orders>;

const shop = container({
  image: 'shop:1.0',
  endpoints: {
    url: { protocol: 'http', port: 8080 },
    admin: { protocol: 'http', port: 8081 },
    inventory: { protocol: 'grpc', port: 50051 },
  },
  ready: { type: 'tcp', endpoint: 'url' },
});

// The primary and each alias infer their own client, whatever endpoint they use.
const named = await tinfra
  .bind('api', shop, {
    client: http<Orders>(),
    clients: {
      admin: httpAt<Stats, 'admin'>('admin'),
      stock: grpcAt<Stock, 'inventory'>('inventory'),
      plain: async ({ url }, { signal }) => {
        signal.throwIfAborted();
        return { address: url };
      },
    },
  })
  .start({ needs: ['api'] });
expectTypeOf(named.values.api.client).toEqualTypeOf<Orders>();
expectTypeOf(named.values.api.clients.admin).toEqualTypeOf<Stats>();
expectTypeOf(named.values.api.clients.stock).toEqualTypeOf<Stock>();
expectTypeOf(named.values.api.clients.plain).toEqualTypeOf<{ address: string | undefined }>();
expectTypeOf(named.values.api.clients).not.toHaveProperty('client');

// Neither field is fabricated.
const only = await tinfra
  .bind('api', shop, { clients: { admin: httpAt<Stats, 'admin'>('admin') } })
  .bind('other', shop, { client: widened })
  .bind('none', shop, { clients: {} })
  .start({ needs: ['api', 'other', 'none'] });
expectTypeOf(only.values.api).not.toHaveProperty('client');
expectTypeOf(only.values.other).not.toHaveProperty('clients');
expectTypeOf(only.values.other.client).toEqualTypeOf<Orders>();
expectTypeOf(only.values.none).not.toHaveProperty('clients');

// Aliases go next to any primary.
const legacy = await tinfra
  .bind('api', shop, { contract: generated, clients: { admin: httpAt<Stats, 'admin'>('admin') } })
  .start({ needs: ['api'] });
expectTypeOf(legacy.values.api.client).toEqualTypeOf<Orders>();
expectTypeOf(legacy.values.api.clients.admin).toEqualTypeOf<Stats>();

// A factory that is itself generic, like `webClient`, next to other binding options.
declare function web<Model extends string>(options: {
  readonly model: Model;
}): ClientFactory<{ open(): Model }>;
const sourced = await tinfra
  .bind('api', shop, {
    source: { kind: 'web', path: 'web-contract.json' },
    clientScope: 'test',
    client: web({ model: 'site' }),
  })
  .runtime.session(['api']);
const sourcedTest = await sourced.test(['api']);
expectTypeOf(sourcedTest.values.api.client).toEqualTypeOf<{ open(): 'site' }>();

// `clientScope` covers the primary and the aliases as one group.
const perTest = tinfra.bind('api', shop, {
  client: http<Orders>(),
  clients: { admin: httpAt<Stats, 'admin'>('admin') },
  clientScope: 'test',
});
const session = await perTest.runtime.session(['api']);
expectTypeOf(session.values.api).not.toHaveProperty('client');
expectTypeOf(session.values.api).not.toHaveProperty('clients');
const attempt = await session.test(['api']);
expectTypeOf(attempt.values.api.client).toEqualTypeOf<Orders>();
expectTypeOf(attempt.values.api.clients.admin).toEqualTypeOf<Stats>();

// A resource whose facts were widened away is left to planning.
declare const erased: Resource;
void tinfra.bind('api', erased, {
  client: http(),
  clients: { stock: grpcAt('inventory') },
  isolate: 'test',
});

const gRpcUrl = external({ url: 'u' }, { endpoints: { url: { protocol: 'grpc' } } });
// @ts-expect-error -- the default `url` does not speak http
void tinfra.bind('api', gRpcUrl, { client: http<Orders>() });
// @ts-expect-error -- a borrowed string without metadata proves no protocol
void tinfra.bind('api', external({ url: 'http://x' }), { client: http<Orders>() });
const admin = external({ admin: 'a' }, { endpoints: { admin: { protocol: 'http' } } });
// @ts-expect-error -- no `url`, and another compatible endpoint is never guessed
void tinfra.bind('api', admin, { client: http<Orders>() });
const silent = service({ command: ['api'], ready: { type: 'http', path: '/' } });
// @ts-expect-error -- a service that declares no endpoints offers none
void tinfra.bind('api', silent, { client: http<Orders>() });
// @ts-expect-error -- unknown name
void tinfra.bind('api', shop, { clients: { ops: httpAt('missing') } });
// @ts-expect-error -- the named endpoint speaks another protocol
void tinfra.bind('api', shop, { client: httpAt<Orders, 'inventory'>('inventory') });

// Options taken out of the call are checked like the literal ones.
const extracted = { clients: { ops: httpAt<Stats, 'inventory'>('inventory') } };
// @ts-expect-error -- still the wrong protocol
void tinfra.bind('api', shop, extracted);
const primary = { client: grpcAt<Stock, 'url'>('url') };
// @ts-expect-error -- still the wrong protocol
void tinfra.bind('api', shop, primary);

// @ts-expect-error -- `client` is what the test receives
void tinfra.bind('api', external({ client: 'c' }));
// @ts-expect-error -- so is `clients`
void tinfra.bind('api', external({ clients: 'c' }));
// @ts-expect-error -- not an option
void tinfra.bind('api', shop, { clinets: {} });
// @ts-expect-error -- one primary client
void tinfra.bind('api', shop, { client: http(), contract: generated });
// @ts-expect-error -- one primary client
void tinfra.bind('db', postgres(), { store: true, schema: { tables: {} } });
// @ts-expect-error -- credentials authenticate the client of a contract
void tinfra.bind('api', shop, { credentials: { bearer: 't' } });
// @ts-expect-error -- a contract needs a `url`
void tinfra.bind('api', admin, { contract: generated });
// @ts-expect-error -- there is no client to build per test
void tinfra.bind('api', shop, { clientScope: 'test' });

// Lifetimes: what the types can prove.
void tinfra.bind('db', postgres(), { isolate: 'test', keep: 'on-failure' });
void tinfra.bind('api', silent, { fresh: 'test' });
declare const options: BindingOptions;
void tinfra.bind('db', postgres(), options);
// @ts-expect-error -- `fresh` and `isolate` are alternatives
void tinfra.bind('db', postgres(), { isolate: 'test', fresh: 'test' });
// @ts-expect-error -- only a private copy can be kept
void tinfra.bind('db', postgres(), { keep: 'on-failure' });
// @ts-expect-error -- a generic container has nothing that isolates it
void tinfra.bind('api', shop, { isolate: 'test' });
// @ts-expect-error -- nor does a service
void tinfra.bind('api', silent, { isolate: 'suite' });
// @ts-expect-error -- a borrowed target is never copied
void tinfra.bind('api', admin, { isolate: 'test' });
// @ts-expect-error -- nor started again
void tinfra.bind('api', admin, { fresh: 'test' });

// The disposer only consumes the value the factory built.
void tinfra.value('count', () => 1, {
  scope: 'test',
  dispose: (value) => {
    expectTypeOf(value).toEqualTypeOf<number>();
  },
});
void tinfra.value('count', () => 1, {
  scope: 'test',
  // @ts-expect-error -- the value is a number
  dispose: (value: string) => value,
});
