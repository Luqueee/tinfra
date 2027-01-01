import { expectTypeOf } from 'vitest';
import { external, postgres, service } from '../../../../src/infrastructure';
import { ref } from '../../../../src';
import { http as protocol } from '../../../../src/protocols/clients/http';
import { web } from '../../../../src/protocols/clients/web';
import type { WebDriver } from '../../../../src/protocols/clients/web';
import { tinfra } from '../../../../src/runtime/environment';
import type { ClientFactory } from '../../../../src/runtime/environment/clients';
import type { Resource } from '../../../../src/runtime/resources';

interface Orders {
  create(): string;
}

declare const http: ClientFactory<Orders> & { readonly endpoint: { readonly protocol: 'http' } };

const api = service({
  command: ['api'],
  listen: { env: 'PORT' },
  ready: { type: 'tcp' },
  endpoints: { url: { protocol: 'http' } },
});
const parent = tinfra
  .bind('db', postgres())
  .bind('api', api, { client: http, clients: { again: http } });
const endpoints = { url: { protocol: 'http' } } as const;
const borrowed = external({ url: 'http://127.0.0.1:8080' }, { endpoints });

// The child keeps the clients and takes the outputs of the replacement: no `log` any more.
const child = await parent.with({ api: borrowed }).start({ needs: ['api'] });
expectTypeOf(child.values.api.url).toEqualTypeOf<string>();
expectTypeOf(child.values.api.client).toEqualTypeOf<Orders>();
expectTypeOf(child.values.api.clients.again).toEqualTypeOf<Orders>();
expectTypeOf(child.values.api).not.toHaveProperty('log');
const original = await parent.start({ needs: ['api'] });
expectTypeOf(original.values.api.log).toEqualTypeOf<string>();

// The handles of later factories see the outputs of the replacement.
void parent.with({ api: borrowed }).bind('next', ({ api: replaced }) =>
  // @ts-expect-error -- the replacement has no `log`
  service({ command: ['n'], env: { L: ref(replaced, 'log') }, ready: { type: 'tcp' } }),
);

// A factory is checked like a resource, and a widened one is left to planning.
void parent.with({
  api: ({ db }) =>
    service({
      command: ['api'],
      env: { DB: ref(db, 'url') },
      listen: { env: 'PORT' },
      ready: { type: 'tcp' },
      endpoints,
    }),
});
declare const erased: Resource;
void parent.with({ api: erased });

// @ts-expect-error -- the replacement declares no endpoint
void parent.with({ api: external({ url: 'http://x' }) });
// @ts-expect-error -- another protocol
void parent.with({ api: external({ url: 'u' }, { endpoints: { url: { protocol: 'grpc' } } }) });
// @ts-expect-error -- the same check for a factory
void parent.with({ api: () => external({ url: 'u' }) });
// @ts-expect-error -- not a bound name
void parent.with({ missing: borrowed });

const contracted = tinfra.bind('api', api, { client: protocol.bindGenerated() });
void contracted.with({ api: borrowed });
// @ts-expect-error -- the generated client needs a `url`
void contracted.with({ api: external({ other: 'u' }) });

declare const driver: WebDriver<object>;
const browsed = tinfra.bind('site', api, { client: web.bind(driver) });
void browsed.with({ site: borrowed });
// @ts-expect-error -- a web client needs an `http` endpoint
void browsed.with({ site: external({ url: 'u' }, { endpoints: { url: { protocol: 'tcp' } } }) });
// @ts-expect-error -- nor can it do without one
void browsed.with({ site: external({ url: 'u' }) });

const isolated = tinfra.bind('db', postgres(), { isolate: 'test' });
void isolated.with({ db: postgres({ database: 'other' }) });
// @ts-expect-error -- a borrowed database cannot be copied, nor owned by the child
void isolated.with({ db: external({ url: 'postgres://x' }) });

const fresh = tinfra.bind('api', api, { fresh: 'test' });
// @ts-expect-error -- a borrowed target is never started again
void fresh.with({ api: external({ url: 'u' }) });
