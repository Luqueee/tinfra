import { expectTypeOf } from 'vitest';
import {
  defineContainerResource,
  mongo,
  postgres,
  redis,
} from '../../src/infrastructure/resources';
import type { Resource } from '../../src/runtime/resources';

type Outputs<R> = R extends Resource<infer O> ? keyof O : never;

// A database declares exactly these outputs, and its endpoint keeps the protocol.
const db = postgres({ database: 'shop', container: { image: 'postgres:16', port: 5433 } });
expectTypeOf<Outputs<typeof db>>().toEqualTypeOf<'url' | 'host' | 'port' | 'address'>();
expectTypeOf(db.config.endpoints?.url.protocol).toEqualTypeOf<'postgres' | undefined>();
expectTypeOf(await redis().store.client({})).not.toBeAny();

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
