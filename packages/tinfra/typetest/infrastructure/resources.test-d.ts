import { expectTypeOf } from 'vitest';
import {
  defineContainerResource,
  mongo,
  postgres,
  redis,
} from '../../src/infrastructure/resources';
import type { ContainerResourceSpec } from '../../src/infrastructure/resources';
import { tinfra } from '../../src/runtime/environment';
import type { EndpointClientFactory } from '../../src/runtime/environment/clients';
import type { Isolation, Resource } from '../../src/runtime/resources';

type Outputs<R> = R extends Resource<infer O> ? keyof O : never;

// A database declares exactly these outputs, and its endpoint keeps the protocol.
const db = postgres({ database: 'shop', container: { image: 'postgres:16', port: 5433 } });
expectTypeOf<Outputs<typeof db>>().toEqualTypeOf<'url' | 'host' | 'port' | 'address'>();
expectTypeOf(db.config.endpoints?.url.protocol).toEqualTypeOf<'postgres' | undefined>();
expectTypeOf(await redis().store.client({})).not.toBeAny();

// Isolation is as static as the technology: present, or absent so `isolate` is a type error.
expectTypeOf(db.isolation).toEqualTypeOf<Isolation>();
expectTypeOf(redis().isolation).toEqualTypeOf<undefined>();
expectTypeOf(mongo().isolation).toEqualTypeOf<undefined>();
expectTypeOf(db.endpoints.url.protocol).toEqualTypeOf<'postgres'>();
expectTypeOf(db.provider.ownership).toEqualTypeOf<'owned'>();

// @ts-expect-error container settings are not options of the technology
postgres({ image: 'postgres:16' });
// @ts-expect-error a specialized resource does not run on the host network
redis({ container: { network: 'host' } });
// @ts-expect-error the probe belongs to the technology
mongo({ container: { ready: { type: 'tcp' } } });
// @ts-expect-error an image is not built here
mongo({ container: { build: { context: '.' } } });

// A technology of a third party keeps its own options and derived outputs.
const acme = defineContainerResource({
  name: 'acme',
  defaultImage: 'acme:1',
  defaultPort: 7000,
  protocol: 'acme',
  build: (_options: { readonly tenant?: string } | undefined, port) => ({
    ready: { type: 'exec', command: ['acme', 'ping', String(port)] },
    expose: { dsn: ({ host, port: published }) => `acme://${host}:${published}` },
  }),
});
const custom = acme({ tenant: 'a', container: { hostPort: 7001 } });
expectTypeOf<Outputs<typeof custom>>().toEqualTypeOf<'url' | 'dsn' | 'host' | 'port' | 'address'>();
expectTypeOf(custom.config.endpoints?.url.protocol).toEqualTypeOf<'acme' | undefined>();
// @ts-expect-error not an option of this technology
acme({ tennant: 'a' });
expectTypeOf(custom.isolation).toEqualTypeOf<undefined>();
expectTypeOf(custom.endpoints.url.protocol).toEqualTypeOf<'acme'>();

// @ts-expect-error a misspelled member of the spec is not silently dropped
defineContainerResource({ ...acme.spec, keyvalueDriver: {} });
defineContainerResource({
  name: 'typo',
  defaultImage: 'typo:1',
  defaultPort: 1,
  protocol: 'typo',
  // @ts-expect-error a misspelled member written in place
  isolaton: () => undefined,
  build: () => ({ ready: { type: 'tcp' }, expose: {} }),
});

// A third party that isolates keeps it, and a loosely typed spec leaves it to planning.
declare const isolation: Isolation;
declare const loose: ContainerResourceSpec<never, never, 'loose'>;
const copies = defineContainerResource({ ...acme.spec, isolation: () => isolation });
expectTypeOf(copies().isolation).toEqualTypeOf<Isolation>();
expectTypeOf(defineContainerResource(loose)().isolation).toEqualTypeOf<Isolation | undefined>();

// The same facts reach a binding: lifecycle and client endpoints, built in or third party.
declare const sql: EndpointClientFactory<{ query(): Promise<void> }, 'postgres', 'url'>;
declare const protocol: EndpointClientFactory<{ ping(): Promise<void> }, 'acme', 'url'>;
tinfra.bind('db', db, { isolate: 'test', client: sql });
tinfra.bind('copies', copies(), { isolate: 'suite', client: protocol });
// @ts-expect-error a cache has no private copies
tinfra.bind('cache', redis(), { isolate: 'test' });
// @ts-expect-error neither has this third party
tinfra.bind('acme', custom, { isolate: 'test' });
// @ts-expect-error a cache does not speak postgres
tinfra.bind('cache', redis(), { client: sql });
// @ts-expect-error nor does another technology
tinfra.bind('acme', custom, { client: sql });

// A generic helper infers from the factory of factories: its signature must not collapse to `never`.
declare function returned<F>(call: F): F extends (...args: never) => infer R ? R : never;
expectTypeOf(returned(defineContainerResource).spec.name).toEqualTypeOf<string>();
